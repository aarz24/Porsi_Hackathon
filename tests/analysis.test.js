import assert from 'node:assert/strict';
import test from 'node:test';
import { createShift } from '../docs/data/shift.js';
import { nearestFirst, optimize } from '../docs/core/planner.js';
import { verifyPlan } from '../docs/core/verify.js';
import { analyzeRisk, recommend, sensitivity, simulate, shortageLimits } from '../docs/core/analysis.js';

const cancel = target => ({ type: 'driver', target, fields: { available: false } });
const late = minutes => ({ type: 'driver', target: 'bimo', fields: { readyAt: 960 + minutes } });
const deadline = (type, target, minute) => ({ type, target, fields: { deadline: 960 + minute } });

test('individual pickup ceilings distinguish a binding load from competing assignments', () => {
  const { shift, plan } = simulate(createShift(), [cancel('raka'), cancel('bimo')]);
  const original = structuredClone(shift);
  const { carrying, receiving, pickups } = shortageLimits(shift, plan);
  assert.equal(carrying, 88);
  assert.equal(receiving, 180);
  assert.equal(pickups.length, 1);
  assert.equal(pickups[0].limit, 'load');
  assert.equal(pickups[0].available, 48);
  assert.equal(pickups[0].assigned, 0);
  assert.equal(pickups[0].best.driverId, 'dewi');
  assert.deepEqual(shift, original);
  shift.drivers.find(d => d.id === 'dewi').capacity = 60;
  const now = shortageLimits(shift, optimize(shift));
  assert.equal(now.pickups[0].donorId, 'senen');
  assert.equal(now.pickups[0].limit, 'shared');
  assert.equal(now.pickups[0].available, 48);
});

test('pickup limits distinguish no driver, no receiver, and each missed window', () => {
  const shift = createShift();
  const reason = () => shortageLimits(shift, optimize(shift)).pickups[0].limit;
  shift.receivers.forEach(r => { r.deadline = 960; });
  assert.equal(reason(), 'delivery');
  shift.donors.forEach(d => { d.deadline = 960; });
  assert.equal(reason(), 'pickup');
  shift.receivers.forEach(r => { r.active = false; });
  assert.equal(reason(), 'receivers');
  shift.drivers.forEach(d => { d.available = false; });
  assert.equal(reason(), 'drivers');
});

test('risk reports distinct pickup and receiver margins', () => {
  const result = simulate(createShift(), [deadline('receiver', 'melati', 19)]);
  const menteng = result.risk.routes.find(r => r.donorId === 'menteng');
  assert.equal(menteng.pickupBuffer, 5);
  assert.equal(menteng.deliveryBuffer, 1);
  assert.equal(result.risk.buffer, 1);
});

test('empty plans have no buffer, no false demand and no pointless interventions', () => {
  const shift = createShift();
  shift.donors.forEach(d => { d.active = false; });
  const plan = optimize(shift);
  assert.deepEqual(analyzeRisk(shift, plan), { buffer: null, routes: [] });
  assert.deepEqual(recommend(shift, plan), []);
  assert.ok(sensitivity(shift, plan).every(point => point.matched === 0 && point.frozen === 0));
});

test('batch simulation works on an independent shift and can activate an extra donor', () => {
  const source = createShift();
  const edits = [cancel('raka'), late(10), { type: 'donor', target: 'tim', fields: { active: true } }];
  const snapshot = structuredClone(edits);
  const preview = simulate(source, edits);
  assert.equal(preview.plan.offered, 178);
  assert.equal(preview.plan.matched, 136);
  assert.equal(verifyPlan(preview.shift, preview.plan, preview.baseline).ok, true);
  preview.shift.drivers[0].capacity = 1;
  assert.deepEqual(source, createShift());
  assert.deepEqual(edits, snapshot);
});

test('bad fields cannot introduce invalid or custom scenario data', () => {
  const shift = createShift();
  for (const edit of [
    late(-1), late(480), late(0.5), cancel('unknown'),
    { type: 'driver', target: 'bimo', fields: { available: 1 } },
    { type: 'driver', target: 'bimo', fields: { capacity: 0 } },
    { type: 'donor', target: 'cikini', fields: { meals: 501 } },
    { type: 'donor', target: 'cikini', fields: { meals: '42' } },
    { type: 'receiver', target: 'dapur', fields: { active: 'false' } },
    { type: 'receiver', target: 'dapur', fields: { name: 'other' } },
    { type: 'receiver', target: 'dapur', fields: {} },
    { type: 'toDonor', target: 'bimo', fields: { cikini: 1 } },
  ]) assert.throws(() => simulate(shift, [cancel('raka'), edit]), /scenario/);
  assert.deepEqual(shift, createShift());
});

test('preview rejects a malformed source even when an edit would produce valid routes', () => {
  const shift = createShift();
  shift.drivers[0].capacity = 0;
  assert.throws(() => simulate(shift, [cancel('raka')]), /driver/i);
});

test('Bimo readiness at +9, +10, +12 and +13 has two distinct coverage cliffs', () => {
  const shift = createShift();
  const after = simulate(shift, [cancel('raka')]);
  const curve = sensitivity(after.shift, after.plan, 'bimo');
  assert.equal(curve.length, 31);
  for (const point of curve) {
    const { delay, matched, frozen } = point;
    assert.equal(matched, delay <= 9 ? 148 : delay <= 12 ? 136 : 88);
    assert.equal(frozen, delay <= 9 ? 148 : 88);
    assert.equal(matched, simulate(shift, [cancel('raka'), late(delay)]).plan.matched);
  }
});

test('a sensitivity sweep starts from the currently selected departure', () => {
  const result = simulate(createShift(), [cancel('raka'), late(9)]);
  const curve = sensitivity(result.shift, result.plan, 'bimo');
  assert.equal(curve[0].matched, 148);
  assert.equal(curve[1].matched, 136);
  assert.equal(curve[4].matched, 88);
  assert.equal(result.shift.drivers.find(d => d.id === 'bimo').readyAt, 969);
});

test('resilience buys time against a shift-wide delay with fixed assignments', () => {
  const edit = deadline('donor', 'menteng', 9);
  const quick = simulate(createShift(), [edit]);
  const robust = simulate(createShift(), [edit], { strategy: 'resilient' });
  const a = sensitivity(quick.shift, quick.plan);
  const b = sensitivity(robust.shift, robust.plan, 'all', { strategy: 'resilient' });
  assert.equal(a[3].frozen, 148);
  assert.equal(a[5].frozen, 108);
  assert.equal(b[5].frozen, 148);
  assert.equal(b[6].matched, 108);
  assert.equal(b[6].frozen, 60);
  assert.deepEqual(a.map(p => p.matched), b.map(p => p.matched));
});

test('an unavailable driver contributes no sensitivity and an unknown one is rejected', () => {
  const { shift, plan } = simulate(createShift(), [cancel('raka')]);
  assert.ok(sensitivity(shift, plan, 'raka').every(p => p.matched === 148 && p.frozen === 148));
  assert.throws(() => sensitivity(shift, plan, 'nobody'), /driver/);
});

test('a delay beyond midnight does not create a route on the following day', () => {
  const { shift, plan } = simulate(createShift(), [late(479)]);
  const curve = sensitivity(shift, plan, 'bimo');
  assert.ok(curve.every(p => p.matched === plan.matched));
});

test('an exact one-minute earlier departure or deadline extension can restore full coverage', () => {
  const { shift, plan } = simulate(createShift(), [cancel('raka'), late(10)]);
  const original = structuredClone(shift);
  const ideas = recommend(shift, plan);
  assert.equal(ideas.length, 4);
  assert.ok(ideas.every(r => r.gain === 12));
  assert.deepEqual(ideas.find(r => r.kind === 'earlier').fields, { readyAt: 969 });
  assert.deepEqual(ideas.find(r => r.kind === 'deadline').fields, { deadline: 981 });
  assert.deepEqual(ideas.find(r => r.kind === 'capacity').fields, { capacity: 60 });
  assert.equal(ideas[0].kind, 'return');
  assert.equal(ideas.at(-1).amount, 12);
  assert.deepEqual(shift, original);
});

test('receiver capacity suggestions use the smallest sufficient increase', () => {
  const edit = { type: 'receiver', target: 'dapur', fields: { capacity: 57 } };
  const { shift, plan } = simulate(createShift(), [edit]);
  const proposal = recommend(shift, plan).find(r => r.target === 'dapur' && r.kind === 'capacity');
  assert.equal(proposal.amount, 3);
  assert.deepEqual(proposal.fields, { capacity: 60 });
  assert.equal(proposal.gain, 3);
});

test('a receiving deadline can be the only obstacle to a full load', () => {
  const { shift, plan } = simulate(createShift(), [deadline('receiver', 'dapur', 22)]);
  const proposal = recommend(shift, plan).find(r => r.target === 'dapur' && r.kind === 'deadline');
  assert.equal(proposal.amount, 1);
  assert.equal(proposal.matched, 148);
});

test('no drivers yields only verified return scenarios in descending order of gain', () => {
  const shift = createShift();
  shift.drivers.forEach(d => { d.available = false; });
  const ideas = recommend(shift, optimize(shift));
  assert.deepEqual(ideas.map(r => r.gain), [60, 60, 48, 40]);
  assert.ok(ideas.every(r => r.kind === 'return'));
  assert.ok(shift.drivers.every(d => !d.available));
});

test('a baseline gap is never sold as the benefit of a hypothetical intervention', () => {
  const shift = createShift();
  assert.deepEqual(recommend(shift, nearestFirst(shift)), []);
  assert.deepEqual(recommend(shift, optimize(shift)), []);
});

for (const strategy of ['efficient', 'resilient', 'stable']) {
  test(`${strategy} recommendations reproduce their gain on an entirely fresh run`, () => {
    const shift = createShift();
    const previous = optimize(shift);
    const options = { strategy, previous };
    const changes = [cancel('raka'), late(13)];
    const draft = simulate(shift, changes, options);
    const ideas = recommend(draft.shift, draft.plan, options);
    assert.ok(ideas.length > 1);
    for (const proposal of ideas) {
      const replay = simulate(createShift(), [...changes, proposal], options);
      assert.equal(replay.plan.matched, draft.plan.matched + proposal.gain);
      assert.equal(replay.plan.minutes, proposal.minutes);
      assert.ok(proposal.gain > 0);
      assert.equal(verifyPlan(replay.shift, replay.plan, replay.baseline, options).ok, true);
    }
    assert.equal(draft.plan.matched, 88);
    assert.equal(previous.matched, 148);
  });
}
