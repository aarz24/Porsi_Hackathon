import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../docs/views.js';
import { createAgent } from '../docs/core/agent.js';
import { setLanguage } from '../docs/ui.js';

const readable=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();

test('the comparison lines up pickup loads, arrival times and the baseline shortfall', () => {
  const run=createAgent({storage:null}).current;
  const before=structuredClone(run);
  const html=compare(run);
  const rows=html.split('<tr class="compare-pickup">').slice(1).map(readable);
  assert.equal(rows.length,3);
  assert.match(readable(html),/\+28 meals with Porsi.*3 min loading per trip.*148 \/ 148 meals 56 min.*120 \/ 148 meals 55 min/);
  assert.match(rows[2],/Cikini Café.*Porsi \+28 meals.*Raka → Dapur Kita 16:09 → 16:23.*32 meals Dewi → Bale Harapan 16:14 → 16:24 28 unmatched/);
  assert.doesNotMatch(html,/Aula TIM|compare-recovery/);
  assert.deepEqual(run,before);
});

test('cancellation recovery uses the surviving routes separately from the nearest-first gain', () => {
  const agent=createAgent({storage:null});
  agent.cancel('a','raka');
  assert.match(readable(compare(agent.current)),/\+28 meals with Porsi.*Without replanning · 88 meals → after replanning · 148 meals/);
  agent.cancel('b','bimo');
  const tied=compare(agent.current);
  assert.match(tied,/Same meal count/);
  assert.equal(tied.match(/60 unmatched/g).length,2);
  assert.doesNotMatch(tied,/compare-delta/);
});

test('a fallback comparison labels both plans accurately and claims no gain', () => {
  const run=createAgent({storage:null,solver:()=>{throw Error('Failed search');}}).current;
  const html=compare(run);
  assert.match(html,/Verified fallback/);
  assert.match(html,/Fallback plan/);
  assert.equal(html.match(/120 \/ 148 meals/g).length,2);
  assert.doesNotMatch(html,/with Porsi|compare-delta/);
});

test('Indonesian comparison handles an empty wave without phantom trips', t => {
  t.after(()=>setLanguage('en'));
  const agent=createAgent({storage:null});
  setLanguage('id');
  assert.match(readable(compare(agent.current)),/\+28 porsi dengan Porsi.*Terdekat dahulu.*28 belum terjadwal/);
  agent.applyBatch('empty',agent.current.shift.donors.filter(d=>d.active).map(d=>({
    type:'donor',target:d.id,fields:{active:false}
  })));
  const html=compare(agent.current);
  assert.match(html,/Tidak ada tawaran aktif/);
  assert.equal(html.match(/0 \/ 0 porsi/g).length,2);
  assert.doesNotMatch(html,/compare-pickup|undefined|NaN|Nearest-first/);
});
