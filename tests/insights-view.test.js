import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { insights } from '../docs/insights.js';
import { setLanguage } from '../docs/ui.js';

test('deadline links open the right brief and name the stop with the least time left', () => {
  const agent = createAgent({ storage: null });
  const rows = () => [...insights(agent.history).matchAll(/data-driver="([^"]+)">([\s\S]*?)<\/button>/g)]
    .map(([, id, html]) => [id, html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()]);
  assert.deepEqual(rows()[0], ['sari', 'Sari · Menteng Hall 5 min']);
  agent.edit({ id: 'tighter', type: 'receiver', target: 'dapur', fields: { deadline: 983 } });
  assert.deepEqual(rows()[0], ['raka', 'Raka · Dapur Kita 0 min']);
  agent.cancel('cancel', 'raka');
  assert.deepEqual(rows().map(([id]) => id).sort(), agent.current.plan.routes.map(r => r.driverId).sort());
});

test('the plate and the comparison use the current plan, including after a partial match', () => {
  const agent = createAgent({ storage: null });
  agent.cancel('first', 'raka');
  agent.cancel('second', 'bimo');
  const { matched, offered } = agent.current.plan;
  assert.ok(matched > 0 && matched < offered);
  setLanguage('id');
  try {
    const html = insights(agent.history);
    assert.ok(html.includes(`stroke-dasharray="${100 * matched / offered} 100"`));
    assert.ok(html.includes(`${offered - matched} belum teralokasi`));
    assert.match(html, /data-action="compare"[^]*?Bandingkan/);
  } finally {
    setLanguage('en');
  }
});

test('stress test uses the first minute past the tightest deadline, within the 30 minute range', () => {
  const agent = createAgent({ storage: null });
  const action = () => insights(agent.history).match(/data-try="driver\/(\w+)" data-late="(\d+)"/)?.slice(1);
  assert.deepEqual(action(), ['sari', '6']);
  agent.edit({ id: 'tight', type: 'receiver', target: 'dapur', fields: { deadline: 983 } });
  assert.deepEqual(action(), ['raka', '1']);
  const { donors, receivers } = agent.current.shift;
  agent.applyBatch('relax', [
    ...donors.map(({ id }) => ({ type: 'donor', target: id, fields: { deadline: 1080 } })),
    ...receivers.map(({ id }) => ({ type: 'receiver', target: id, fields: { deadline: 1080 } }))
  ]);
  assert.equal(action(), undefined);
  const { donorId, pickup, driverId } = agent.current.plan.routes[0];
  agent.edit({ id: 'limit', type: 'donor', target: donorId, fields: { deadline: pickup + 29 } });
  assert.deepEqual(action(), [driverId, '30']);
});

test('only current shortages offer a pickup simulation, even after previous misses', () => {
  const agent = createAgent({ storage: null });
  const links = () => [...insights(agent.history).matchAll(/data-try="donor\/(\w+)"/g)].map(m => m[1]);
  assert.deepEqual(links(), []);
  agent.cancel('first', 'raka');
  agent.cancel('second', 'bimo');
  assert.deepEqual(links(), ['cikini']);
  agent.edit({ id: 'inactive', type: 'donor', target: 'cikini', fields: { active: false } });
  assert.deepEqual(links(), []);
  agent.applyBatch('off', ['sari', 'dewi'].map(target => ({ type: 'driver', target, fields: { available: false } })));
  assert.deepEqual(links().sort(), ['menteng', 'senen']);
  assert.doesNotMatch(insights(agent.history), /data-late=/);
});

test('capacity simulations include unavailable drivers and inactive receivers without editing a shift', t => {
  t.after(() => setLanguage('en'));
  const agent = createAgent({ storage: null });
  agent.cancel('no-raka', 'raka');
  agent.edit({ id: 'closed', type: 'receiver', target: 'bale', fields: { active: false } });
  const before = agent.history;
  setLanguage('id');
  const html = insights(before);
  assert.match(html, /data-try="driver\/raka"\s+aria-label="Raka · Tidak tersedia · Coba perubahan di Simulasi"/);
  assert.match(html, /data-try="receiver\/bale"\s+aria-label="Bale Harapan · Nonaktif · Coba perubahan di Simulasi"/);
  assert.match(html, /Uji jika Sari terlambat 6 menit/);
  assert.deepEqual(before, agent.history);
});
