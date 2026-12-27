import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { simulate } from '../docs/core/analysis.js';
import { pendingEdits, pickupComparison } from '../docs/preview.js';
import { setLanguage } from '../docs/ui.js';

const fresh=()=>createAgent({storage:null}).current;

test('pending fields and the delay have independent reversible IDs', () => {
  const {shift}=fresh();
  const draft=structuredClone(shift);
  draft.drivers.find(d=>d.id==='bimo').capacity=52;
  Object.assign(draft.donors.find(d=>d.id==='tim'),{active:true,meals:42});
  const before=structuredClone(draft);
  const html=pendingEdits(shift,draft,'bimo',10);
  const ids=Array.from(html.matchAll(/data-revert="([^"]+)"/g),m=>m[1]);
  assert.deepEqual(ids.sort(),['delay','donor/tim/active','donor/tim/meals','driver/bimo/capacity']);
  assert.match(html,/60 meals.*52 meals/);
  assert.match(html,/30 meals.*42 meals/);
  assert.match(html,/\+10 min/);
  assert.deepEqual(draft,before);
  assert.equal(pendingEdits(shift,shift,'all',0),'');
});

test('the first pickup is the one with meals still unassigned, even with a partial route', () => {
  const run=fresh();
  const later=simulate(run.shift,[
    {type:'driver',target:'raka',fields:{available:false}},
    {type:'driver',target:'bimo',fields:{readyAt:970}}
  ]);
  const html=pickupComparison(run,later);
  assert.equal(later.plan.matched,136);
  assert.ok(html.indexOf('Cikini Café')<html.indexOf('Menteng Hall'));
  assert.match(html,/12 unmatched/);
  assert.match(html,/60 \/ 60 meals.*Raka → Dapur Kita/);
  assert.match(html,/48 \/ 60 meals.*Dewi → Dapur Kita/);
  assert.equal(run.plan.matched,148);
});

test('pickup comparison distinguishes withdrawal, missing assignments and activation', t => {
  const run=fresh();
  const none=simulate(run.shift,run.shift.donors.map(d=>({type:'donor',target:d.id,fields:{active:false}})));
  assert.equal(pickupComparison(none,none),'');
  const withdrawal=pickupComparison(run,none);
  assert.equal(withdrawal.match(/Inactive/g).length,3);
  assert.doesNotMatch(withdrawal,/unmatched|Aula TIM/);
  const closed=simulate(run.shift,run.shift.drivers.map(d=>({type:'driver',target:d.id,fields:{available:false}})));
  assert.match(pickupComparison(none,closed),/0 \/ 60 meals.*Unassigned/);
  t.after(()=>setLanguage('en'));
  setLanguage('id');
  const localized=pickupComparison(none,closed);
  assert.match(localized,/60 belum terjadwal/);
  assert.match(localized,/Nonaktif/);
  assert.match(pendingEdits(run.shift,run.shift,'all',6),/Semua pengemudi tersedia/);
});
