import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { optimize } from '../docs/core/planner.js';
import { setLanguage } from '../docs/ui.js';
import { networkChange, planReview, cancellationReview, projectChange, projectRestore, runComparison } from '../docs/review.js';

const fresh = () => createAgent({storage:null});
const text = html => html.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();

test('network saves only changed fields and skips a no-op, even when the values are false', () => {
  const agent=fresh();
  agent.cancel('first','raka');
  const run=agent.current;
  const fields={available:false,capacity:60,readyAt:960};
  assert.equal(networkChange(run,'driver','raka',fields),null);
  const change=networkChange(run,'driver','bimo',fields);
  assert.deepEqual(change,{type:'driver',target:'bimo',fields:{available:false}});
  const projected=projectChange(run,[change]);
  const html=text(planReview(run,projected));
  assert.match(html,/148 → 88 \/ 148 meals/);
  assert.match(html,/60 unmatched/);
  assert.match(html,/Bimo · Availability Available → Unavailable/);
  assert.doesNotMatch(html,/Bimo · Capacity/);
  assert.deepEqual(agent.current,run);
  agent.edit({...change,id:'save'});
  assert.deepEqual(agent.current.plan,projected.plan);
  assert.deepEqual(agent.current.shift,projected.shift);
});

test('only changed pickup values get a highlight, including time-only shifts', () => {
  const run=fresh().current;
  const later=projectChange(run,[{type:'driver',target:'sari',fields:{readyAt:961}}]);
  const html=planReview(run,later);
  assert.deepEqual([...html.matchAll(/<mark>(.*?)<\/mark>/g)].map(m=>m[1]),['16:07 → 16:19']);
  assert.match(text(runComparison(run,later,0,1)),/0 assignment changes.*16:07 → 16:19/);
  assert.doesNotMatch(planReview(run,run),/<mark>/);
});

test('cancellation distinguishes surviving and recovered meals without touching the journal', () => {
  const agent=fresh();
  const before=agent.history;
  const view=text(cancellationReview(agent.current,'raka'));
  assert.match(view,/88 meals.*recovers 60 meals/);
  assert.match(view,/56 min → 65 min/);
  assert.doesNotMatch(view,/\+28|nearest-first/i);
  assert.deepEqual(agent.history,before);
  agent.cancel('first','raka');
  const second=text(cancellationReview(agent.current,'bimo'));
  assert.match(second,/60 unmatched/);
  assert.match(second,/148 → 88/);
});

test('restore previews use the saved Stable assignments independently of the comparison target', () => {
  const agent=fresh();
  agent.applyBatch('buffer',[{type:'donor',target:'menteng',fields:{deadline:969}}],'resilient');
  agent.applyBatch('stable',[],'stable');
  agent.applyBatch('fast',[],'efficient');
  const target=agent.replay(2);
  const current=agent.current;
  const other=agent.replay(0);
  const comparison=text(runComparison(target,other,2,0));
  assert.match(comparison,/#3 → #1/);
  const review=projectRestore(target);
  assert.equal(review.plan.minutes,63);
  assert.match(text(planReview(current,review)),/56 min → 63 min/);
  assert.deepEqual(agent.current,current);
  assert.equal(agent.history.length,4);
  agent.restore('restored',2);
  assert.equal(agent.current.strategy,'stable');
  assert.deepEqual(agent.current.plan,review.plan);
});

test('a stored fallback is recalculated on restore', () => {
  let failed=true;
  const agent=createAgent({storage:null,solver:(s,opts)=>{
    if(failed)throw new Error('Unavailable');
    return optimize(s,opts);
  }});
  const target=agent.current;
  assert.equal(target.fallback,true);
  assert.equal(target.plan.matched,120);
  failed=false;
  agent.cancel('cancel',target.plan.routes[0].driverId);
  const preview=projectRestore(target);
  assert.equal(preview.plan.matched,148);
  agent.restore('again',0);
  assert.deepEqual(agent.current.plan,preview.plan);
});

test('the bilingual review distinguishes a smaller offer from additional coverage', t => {
  t.after(()=>setLanguage('en'));
  const agent=fresh();
  const before=agent.current;
  const after=projectChange(before,[{type:'donor',target:'cikini',fields:{active:false}}]);
  const view=text(planReview(before,after,{fold:true}));
  assert.match(view,/Meals offered · 148 → 88/);
  assert.match(view,/Inactive/);
  setLanguage('id');
  const localized=text(planReview(before,after));
  assert.match(localized,/Porsi ditawarkan · 148 → 88/);
  assert.match(localized,/Nonaktif/);
  assert.doesNotMatch(localized,/Current|Preview|undefined|NaN/);
});

test('an empty preview has no phantom route or missing time values', () => {
  const before=fresh().current;
  const after=projectChange(before,before.shift.donors.map(d=>({type:'donor',target:d.id,fields:{active:false}})));
  const html=text(planReview(before,after));
  assert.match(html,/No offers/);
  assert.match(html,/5 min → —/);
  assert.doesNotMatch(html,/NaN|undefined|Infinity/);
});
