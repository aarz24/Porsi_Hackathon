import { t, esc, meals, minutes, entity, policy } from './ui.js';
import { simulate, analyzeRisk } from './core/analysis.js';
import { changesBetween } from './core/state.js';
import { assignmentChanges } from './core/planner.js';
import { fieldLabel, valueLabel, pickupComparison } from './preview.js';

// Send only fields that actually change. The same object drives the preview
// and the Network command, so a no-op cannot consume a saved run.
export function networkChange(run,type,target,values) {
  const item=entity(run.shift,type,target);
  const fields=Object.fromEntries(Object.entries(values).filter(([key,value])=>item[key]!==value));
  return Object.keys(fields).length?{type,target,fields}:null;
}

export function projectChange(run,changes) {
  return simulate(run.shift,changes,{strategy:run.strategy,previous:run.plan});
}

// Stable restores use the selected run's commitments, even if the inspector
// is comparing it with a different run. Re-solve a saved fallback as well.
export function projectRestore(target) {
  const {shift,plan,strategy}=target;
  return {...simulate(shift,[],{strategy,previous:plan}),strategy};
}

function fieldsChanged(before,after) {
  const rows=changesBetween(before.shift,after.shift).flatMap(({type,target,fields})=>{
    const item=entity(before.shift,type,target);
    return Object.entries(fields).map(([key,value])=>`<li>
      <span><b>${esc(item.name)}</b> · ${fieldLabel(key)}</span>
      <span>${valueLabel(key,item[key])} → <b>${valueLabel(key,value)}</b></span>
    </li>`);
  });
  if(after.strategy&&after.strategy!==before.strategy){
    rows.unshift(`<li><b>${t('Strategy','Strategi')}</b><span>${policy(before.strategy)} → <b>${policy(after.strategy)}</b></span></li>`);
  }
  return rows.length?`<ul class="review-fields">${rows.join('')}</ul>`:'';
}

function summary(before,after) {
  const a=before.plan, b=after.plan;
  const unassigned=b.offered-b.matched;
  const buffer=run=>minutes((run.risk??analyzeRisk(run.shift,run.plan)).buffer);
  const stamp=!b.offered?t('No offers','Tanpa tawaran'):unassigned?
    unassigned+t(' unmatched',' belum terjadwal'):t('All matched','Semua terjadwal');
  const offered=a.offered===b.offered?'':`<p class="offer-change">${t('Meals offered','Porsi ditawarkan')} · ${a.offered} → ${b.offered}</p>`;
  return `<div class="review-summary">
    <div class="review-tally">
      <div><div class="kicker">${t('Matched meals','Porsi terjadwal')}</div>
        <p>${a.matched} → <strong>${b.matched}</strong> <span>/ ${meals(b.offered)}</span></p>${offered}
      </div>
      <b class="kicker review-stamp${unassigned?' short':''}">${stamp}</b>
    </div>
    <dl>
      <div><dt>${t('Drive & load','Jalan & muat')}</dt><dd>${minutes(a.minutes)} → ${minutes(b.minutes)}</dd></div>
      <div><dt>${t('Tightest buffer','Sisa waktu minimum')}</dt><dd>${buffer(before)} → ${buffer(after)}</dd></div>
      <div><dt>${t('Strategy','Strategi')}</dt><dd>${after.fallback?t('Fallback','Cadangan'):policy(after.strategy??before.strategy)}</dd></div>
    </dl>
  </div>`;
}

export function planReview(before,after,{fields=true,fold=false,from,to}={}) {
  const pickups=pickupComparison(before,after,from,to);
  const table=fold&&pickups?
    `<details class="review-breakdown"><summary>${t('Compare pickups','Bandingkan penjemputan')}</summary>${pickups}</details>`:pickups;
  return `<div class="plan-review">${summary(before,after)}${fields?fieldsChanged(before,after):''}${table}</div>`;
}

export function cancellationReview(run,id) {
  const route=run.plan.routes.find(r=>r.driverId===id);
  const preview=projectChange(run,[{type:'driver',target:id,fields:{available:false}}]);
  const surviving=run.plan.matched-route.meals;
  const recovered=preview.plan.matched-surviving;
  const result=recovered>0?
    t(`Replanning recovers ${meals(recovered)}.`,`Penjadwalan ulang memulihkan ${meals(recovered)}.`):
    t('Replanning cannot cover any more meals.','Penjadwalan ulang tidak menambah porsi terjadwal.');
  return `<p class="review-recovery">${t(`The remaining routes cover ${meals(surviving)} before replanning.`,
      `Rute awal pengemudi lain mencakup ${meals(surviving)}.`)} <b>${result}</b></p>${planReview(run,preview,{fields:false})}`;
}

export function runComparison(run,other,i,j) {
  const changed=assignmentChanges(run.plan,other.plan);
  const delta=value=>(value>0?'+':'')+value;
  return `<p id="run-difference" role="status"><b>#${i+1} → #${j+1}</b>
    · ${delta(other.plan.matched-run.plan.matched)} ${t('matched','terjadwal')}
    · ${delta(other.plan.minutes-run.plan.minutes)} ${t('driver min','mnt perjalanan')}
    · ${changed} ${t(changed===1?'assignment change':'assignment changes','perubahan penugasan')}</p>
    ${planReview(run,other,{from:`#${i+1}`,to:`#${j+1}`})}`;
}
