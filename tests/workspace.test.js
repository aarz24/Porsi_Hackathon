import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { network, logView } from '../docs/views.js';
import { setLanguage } from '../docs/ui.js';

const fresh = () => createAgent({ storage: null });

test('only assigned travel times open briefs and each driver has both legs', () => {
  const agent = fresh();
  for (const id of [null, 'raka', 'bimo', 'dewi', 'sari']) {
    if (id) agent.cancel('cancel-' + id, id);
    const { shift, plan } = agent.current;
    const html = network(shift, plan);
    const buttons = [...html.matchAll(/class="trip-time" data-driver="(\w+)"[^>]*>(\d+)<\/button>/g)];
    assert.equal(buttons.length, plan.routes.length * 2);
    assert.equal(html.includes('Select a marked time'), !!plan.routes.length);
    assert.equal(html.match(/data-edit=/g).length, 12);
    for (const { driverId, donorId, receiverId } of plan.routes) {
      const legs = buttons.filter(m => m[1] === driverId).map(m => Number(m[2]));
      assert.deepEqual(legs, [shift.toDonor[driverId][donorId], shift.toReceiver[donorId][receiverId]]);
    }
  }
});

test('inactive sites stay editable and no travel estimate is fabricated', () => {
  const { shift } = fresh().current;
  delete shift.toDonor.sari.tim;
  const html = network(shift);
  assert.match(html, /data-edit="donor" data-id="tim"[^>]*Inactive/);
  assert.match(html, /<td>—<\/td>/);
  assert.doesNotMatch(html, /data-driver=|Standby|undefined/);
});

test('journal shows coverage changes, newest first, without assuming a missing prior run', () => {
  const agent = fresh();
  agent.cancel('r','raka');
  agent.cancel('b','bimo');
  agent.restore('restore',0);
  const history = agent.history;
  const html = logView(history, false);
  assert.deepEqual([...html.matchAll(/data-replay="(\d+)"/g)].map(m => m[1]), ['3','2','1','0']);
  assert.equal(html.match(/is-current/g).length, 1);
  assert.match(html, /\+60 meals vs\. #3/);
  assert.match(html, /-60 meals vs\. #2/);
  assert.match(html, /Same number matched/);
  assert.doesNotMatch(logView(history.slice(-1), true), /journal-delta|is-current/);
  assert.match(logView([], true), /No verified runs/);
});

test('time-only edits are visible in both languages, with matching run numbers', t => {
  t.after(() => setLanguage('en'));
  const agent = fresh();
  agent.edit({ id: 'late', type: 'driver', target: 'sari', fields: { readyAt: 961 } });
  const { shift, plan } = agent.current;
  for (const lang of ['en', 'id']) {
    setLanguage(lang);
    const entry = logView(agent.history, false).split('</article>')[0];
    assert.match(entry, /16:06 → 16:18/);
    assert.match(entry, /16:07 → 16:19/);
    assert.ok(entry.includes(lang === 'en' ? 'Inspect run #2' : 'Periksa rencana #2'));
    assert.ok(network(shift, plan).includes(lang === 'en' ? 'Driver brief · Sari' : 'Instruksi pengemudi · Sari'));
  }
});
