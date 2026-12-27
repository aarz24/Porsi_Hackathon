import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { dispatch } from '../docs/views.js';
import { setLanguage } from '../docs/ui.js';

const start = () => createAgent({ storage: null });
const tickets = html => html.match(/<(?:button|section) class="order [^>]+>[\s\S]*?<\/(?:button|section)>/g) ?? [];
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('Dispatch shows active offers as clickable driver tickets in pickup order', () => {
  const html = dispatch(start().current);
  const slips = tickets(html);
  assert.equal(slips.length, 3);
  assert.equal(html.match(/id="matched"/g).length, 1);
  assert.match(text(html), /All 148 meals have a ride\./);
  assert.doesNotMatch(html, /id="unmatched"|class="metrics"|class="tablehead"/);
  assert.ok(slips[0].includes('data-driver="bimo"'));
  assert.match(text(slips[0]), /Bimo Senen Market 48 meals Pickup 16:03 Handoff Pos Pelita Arrival 16:15 Driver brief/);
  assert.match(text(slips[1]), /Sari Menteng Hall 40 meals/);
  assert.match(text(slips[2]), /Raka Cikini Café 60 meals/);
  assert.equal(html.match(/data-action="csv"/g).length, 1);
  assert.equal(html.match(/data-action="compare"/g).length, 1);
});

test('unassigned offers lead the queue and never open invalid driver briefs', () => {
  const a = start();
  a.cancel('first', 'raka');
  const changed = tickets(dispatch(a.current));
  assert.ok(changed.some(row => row.includes('data-driver="bimo"') && row.includes('Was Raka')));
  a.cancel('second', 'bimo');
  const html = dispatch(a.current);
  const slips = tickets(html);
  assert.equal(slips.length, 3);
  assert.match(slips[0], /class="order unassigned"/);
  assert.match(text(slips[0]), /Unassigned Cikini Café 60 meals Pickup By 16:20/);
  assert.doesNotMatch(slips[0], /data-driver|Driver brief|Dapur Kita/);
  assert.match(text(html), /60 meals need a driver\./);
  assert.match(text(html), /88 of 148 meals assigned/);
  assert.equal(html.match(/id="matched"/g).length, 1);
  assert.equal(html.match(/id="unmatched"/g).length, 1);
  assert.equal(html.match(/data-recovery=/g).length, 2);
});

test('one partial ticket identifies the covered and outstanding portions', () => {
  const a = start();
  a.edit({ id: 'larger', type: 'donor', target: 'cikini', fields: { meals: 61 } });
  const html = dispatch(a.current);
  const slips = tickets(html);
  assert.equal(slips.length, 3);
  assert.match(text(html), /1 meal is unassigned\./);
  assert.doesNotMatch(text(html), /needs a driver/);
  assert.match(slips[0], /class="order route partial/);
  assert.match(text(slips[0]), /Cikini Café 60 \/ 61 meals 1 meal unassigned/);
  assert.match(slips[0], /data-driver="raka"/);
  assert.match(text(html), /148 of 149 meals assigned/);
});

test('the ticket queue includes a fourth pickup and clears on an empty shift', () => {
  const a = start();
  a.edit({ id: 'extra', type: 'donor', target: 'tim', fields: { active: true } });
  const four = tickets(dispatch(a.current));
  assert.equal(four.length, 4);
  assert.ok(four.some(row => row.includes('Aula TIM')));
  a.applyBatch('empty', a.current.shift.donors.map(d => ({
    type: 'donor', target: d.id, fields: { active: false },
  })));
  const html = dispatch(a.current);
  assert.deepEqual(tickets(html), []);
  assert.match(text(html), /No active pickups\./);
  assert.match(text(html), /0 meals assigned/);
  assert.doesNotMatch(html, /100% assigned|NaN|undefined|data-driver=/);
});

test('Indonesian tickets and shortage labels use the current shift without changing it', t => {
  const a = start();
  a.cancel('first', 'raka');
  a.cancel('second', 'bimo');
  const run = a.current;
  setLanguage('id');
  t.after(() => setLanguage('en'));
  const html = dispatch(run);
  const [open, assigned] = tickets(html);
  assert.match(text(html), /60 porsi perlu pengemudi/);
  assert.match(text(open), /Belum ditugaskan Cikini Café 60 porsi Jemput Batas 16:20/);
  assert.match(text(assigned), /Tujuan Rumah Melati Tiba 16:18 Instruksi pengemudi/);
  assert.match(text(html), /Catatan sif/);
  assert.deepEqual(run, a.current);
});
