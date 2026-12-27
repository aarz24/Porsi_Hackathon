import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../docs/core/agent.js';
import { analyzeRisk, sensitivity } from '../docs/core/analysis.js';
import { insights } from '../docs/insights.js';
import { comparison, delayLimit } from '../docs/lab.js';
import { explainReassignment } from '../docs/views.js';
import { buffer, margin, routeMap, timeline, visualization } from '../docs/routes.js';
import { setLanguage } from '../docs/ui.js';

const fresh = () => createAgent({ storage: null });

test('replacement explanation follows the affected trips and capacity limits', () => {
  const agent = fresh();
  assert.equal(explainReassignment(agent.current), '');
  agent.cancel('cancel', 'raka');
  const first = agent.current;
  assert.match(explainReassignment(first), /Dewi can carry 48 meals. Bimo takes 60 meals from Cikini Café, and Dewi takes 48 from Senen Market/);
  first.shift.drivers.find(d => d.id === 'dewi').capacity = 60;
  assert.equal(explainReassignment(first), '');
  agent.cancel('second', 'bimo');
  assert.equal(explainReassignment(agent.current), '');
});

test('departure advice derives the last safe minute from actual coverage losses', () => {
  const agent = fresh();
  agent.cancel('cancel', 'raka');
  const {shift, plan} = agent.current;
  const bimo = shift.drivers.find(d => d.id === 'bimo');
  const rows = sensitivity(shift, plan, bimo.id);
  assert.match(delayLimit(rows, bimo), /16:09 WIB.*12 meals/);
  assert.match(delayLimit(rows), /\+9 min.*12 meals/);
  assert.match(delayLimit(rows.map(row => ({...row, matched:148}))), /30-minute test/);
});
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('every schematic route is keyboard reachable and names its real stops and quantity', () => {
  const { shift, plan } = fresh().current;
  const html = routeMap(shift, plan);
  assert.equal(html.match(/data-map=/g).length, plan.routes.length);
  for (const r of plan.routes) {
    const driver = shift.drivers.find(x => x.id === r.driverId);
    const donor = shift.donors.find(x => x.id === r.donorId);
    const receiver = shift.receivers.find(x => x.id === r.receiverId);
    assert.ok(html.includes('tabindex="0" data-map="' + driver.id + '"'));
    assert.ok(html.includes(driver.name + ' · ' + donor.name + ' → ' + receiver.name + ' · ' + r.meals + ' meals'));
  }
});

test('before and current views keep the right drivers after cancellation', () => {
  const a = fresh();
  const prior = a.current;
  a.cancel('test', 'raka');
  const before = visualization(a.current, 'map', prior, true);
  const after = visualization(a.current, 'map', prior, false);
  assert.match(before, /data-map="raka"/);
  assert.doesNotMatch(before, /data-map="dewi"/);
  assert.match(after, /data-map="dewi"/);
  assert.doesNotMatch(after, /data-map="raka"/);
  assert.match(before, /data-before="true"/);
  assert.match(after, /data-before="false"/);
});

test('timeline includes delay-adjusted readiness, three minutes of loading and both deadlines', () => {
  const a = fresh();
  a.cancel('test', 'raka');
  a.edit({ id: 'delay', type: 'driver', target: 'bimo', fields: { readyAt: 969 } });
  const { shift, plan } = a.current;
  const html = timeline(shift, plan);
  assert.match(html, /Bimo · 16:09 → 16:34/);
  assert.match(html, /Loading · 3 min/);
  assert.match(html, /Cikini Café 16:20 \/ 16:20 · Dapur Kita 16:34 \/ 16:45/);
  assert.equal(buffer(shift, plan), 0);
  const risk = analyzeRisk(shift, plan);
  assert.deepEqual(plan.routes.map(r => margin(shift, r)), risk.routes.map(r => r.buffer));
  assert.match(insights(a.history), /in-full">0 min/);
});

test('no assigned trips have no minimum buffer, no phantom routes and no invalid chart values', () => {
  const a = fresh();
  a.applyBatch('off', a.current.shift.drivers.map(({id}) =>
    ({type:'driver',target:id,fields:{available:false}})));
  const { shift, plan } = a.current;
  assert.equal(buffer(shift, plan), null);
  assert.doesNotMatch(visualization(a.current), /data-map=/);
  const html = insights(a.history);
  assert.match(html, /No assigned trips/);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
});

test('comparison preserves the active plan and exposes the verified resilience tradeoff', () => {
  const a = fresh();
  const changes = [{type:'donor', target:'menteng', fields:{deadline:969}}];
  const current = a.current;
  const fast = comparison(current, changes, 'efficient').chosen;
  const robust = comparison(current, changes, 'resilient').chosen;
  assert.deepEqual([fast.plan.matched, fast.plan.minutes, fast.risk.buffer], [148, 56, 3]);
  assert.deepEqual([robust.plan.matched, robust.plan.minutes, robust.risk.buffer], [148, 63, 5]);
  assert.deepEqual(current, a.current);
  assert.equal(a.history.length, 1);
});

test('coverage trends are latest first, with separate advantage and cancellation recovery', () => {
  const a = fresh();
  a.cancel('first', 'raka');
  const html = insights(a.history);
  assert.ok(html.indexOf('data-replay="1"') < html.indexOf('data-replay="0"'));
  assert.match(text(html), /\+28 meals vs. nearest-first/);
  assert.match(text(html), /Unchanged assignments 88 → after replanning 148 meals/);
  assert.match(text(html), /60 meals recovered/);
  a.cancel('second', 'bimo');
  const changed = text(insights(a.history));
  assert.match(changed, /0 meals recovered/);
  assert.doesNotMatch(changed, /60 meals recovered/);
  assert.match(changed, /Cikini Café 60 meals · 1 \/ 3/);
});

test('active pickups are the denominator for the historical shortage frequency', () => {
  const a = fresh();
  assert.doesNotMatch(insights(a.history), /Aula TIM/);
  a.edit({ id:'late', type:'donor', target:'tim', fields:{ active:true, deadline:960 } });
  assert.match(text(insights(a.history)), /Aula TIM 30 meals · 1 \/ 1/);
  a.edit({ id:'deactivated', type:'donor', target:'tim', fields:{ active:false } });
  assert.match(text(insights(a.history)), /Aula TIM Inactive · 1 \/ 1/);
});

test('zero offered meals leaves percentages undefined without rendering invalid chart widths', () => {
  const a = fresh();
  a.applyBatch('off', a.current.shift.donors.map(({id}) =>
    ({type:'donor',target:id,fields:{active:false}})));
  const html = insights(a.history);
  assert.match(html, /No active offers/);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  assert.match(html, /stroke-dasharray="0 100"/);
});

test('fallback insights label the baseline and suppress any comparison gain', () => {
  const a = createAgent({storage:null, solver:()=>{ throw Error('Failed search'); }});
  const html = text(insights(a.history));
  assert.match(html, /Fallback plan/);
  assert.match(html, /Using verified nearest-first/);
  assert.doesNotMatch(html, /vs. nearest-first|meals recovered/);
});

test('Indonesian insights and timelines translate controls and labels without modifying data', () => {
  const a = fresh();
  const before = a.history;
  setLanguage('id');
  try {
    const html = insights(before);
    assert.match(html, /Cakupan terakhir/);
    assert.match(html, /Kapasitas penerima/);
    assert.match(html, /Kapasitas pengemudi/);
    assert.match(visualization(a.current, 'timeline'), /Memuat/);
    assert.match(visualization(a.current, 'map'), /Skema ilustratif/);
    assert.deepEqual(a.history,before);
  } finally {
    setLanguage('en');
  }
});

test('empty history and a 30-run journal expose only existing replay indices', () => {
  assert.match(insights([]), /No verified runs yet/);
  const a = fresh();
  for (let i = 0; i < 32; i++) {
    a.edit({id: 'change'+i, type:'driver',target:'sari',fields:{capacity:40+i}});
  }
  const indices = Array.from(insights(a.history).matchAll(/data-replay="(\d+)"/g), m=>Number(m[1]));
  assert.deepEqual(indices, Array.from({length:30}, (_, i)=>29-i));
});
