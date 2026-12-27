import assert from 'node:assert/strict';
import test from 'node:test';
import { createShift } from '../docs/data/shift.js';
import { optimize, nearestFirst, assignmentChanges } from '../docs/core/planner.js';
import { verifyPlan } from '../docs/core/verify.js';
import { analyzeRisk } from '../docs/core/analysis.js';

const strategies = ['efficient', 'resilient', 'stable'];
function earlyPickup() {
  const shift = createShift();
  shift.donors.find(d => d.id === 'menteng').deadline = 969;
  return shift;
}

test('resilient trades seven additional driver minutes for two minutes of minimum margin', () => {
  const shift = earlyPickup();
  const efficient = optimize(shift);
  const resilient = optimize(shift, { strategy: 'resilient' });
  assert.equal(efficient.matched, 148);
  assert.equal(resilient.matched, 148);
  assert.equal(efficient.minutes, 56);
  assert.equal(resilient.minutes, 63);
  assert.equal(analyzeRisk(shift, efficient).buffer, 3);
  assert.equal(analyzeRisk(shift, resilient).buffer, 5);
  assert.deepEqual(resilient.routes.map(r => r.driverId), ['raka', 'dewi', 'bimo']);
});

test('stable retains the previous plan even when a quicker plan exists', () => {
  const shift = earlyPickup();
  const previous = optimize(shift, { strategy: 'resilient' });
  const stable = optimize(shift, { strategy: 'stable', previous });
  assert.equal(assignmentChanges(previous, stable), 0);
  assert.equal(assignmentChanges(previous, optimize(shift)), 3);
  assert.deepEqual(stable.routes, previous.routes);
});

test('stable falls back to efficiency if there was no prior assignment', () => {
  const shift = earlyPickup();
  assert.deepEqual(optimize(shift, { strategy: 'stable' }).routes, optimize(shift).routes);
});

test('commitment counts track both endpoints and count each pickup once', () => {
  const plan = optimize(createShift());
  const copy = structuredClone(plan);
  copy.routes[0].meals--;
  copy.routes[0].pickup++;
  assert.equal(assignmentChanges(plan, copy), 0);
  copy.routes[0].receiverId = 'other';
  assert.equal(assignmentChanges(plan, copy), 1);
  copy.routes[0].driverId = 'other';
  assert.equal(assignmentChanges(plan, copy), 1);
  copy.routes.pop();
  assert.equal(assignmentChanges(plan, copy), 2);
  assert.equal(assignmentChanges(copy, plan), 2);
});

test('nearest first uses driving distance among feasible arrivals after a late start', () => {
  const shift = createShift();
  const driver = shift.drivers.find(d => d.id === 'raka');
  driver.readyAt = 967;
  const first = nearestFirst(shift).routes[0];
  assert.equal(first.driverId, 'raka');
  assert.equal(first.pickup, 971);
  assert.equal(first.delivery, 983);
  assert.equal(first.duration, 16);
  driver.readyAt++;
  assert.equal(nearestFirst(shift).routes[0].driverId, 'sari');
});

for (const strategy of strategies) {
  test(`${strategy} excludes waiting from travel time and accepts exact pickup equality`, () => {
    const shift = createShift();
    const previous = optimize(shift);
    shift.drivers.find(d => d.id === 'raka').available = false;
    shift.drivers.find(d => d.id === 'bimo').readyAt = 969;
    const options = { strategy, previous };
    const plan = optimize(shift, options);
    const bimo = plan.routes.find(r => r.driverId === 'bimo');
    assert.equal(bimo.pickup, 980);
    assert.equal(bimo.delivery, 994);
    assert.equal(bimo.duration, 25);
    assert.equal(plan.minutes, 65);
    assert.equal(plan.matched, 148);
    assert.equal(verifyPlan(shift, plan, nearestFirst(shift), options).ok, true);
  });

  test(`${strategy} preserves coverage despite changes to the network`, () => {
    const shift = createShift();
    const previous = optimize(shift);
    shift.donors.find(d => d.id === 'tim').active = true;
    const plan = optimize(shift, { strategy, previous });
    assert.equal(plan.matched, 178);
    assert.deepEqual(plan.unmatched, []);
    assert.ok(assignmentChanges(previous, plan) > 0);
  });

  test(`${strategy} is deterministic with reversed registry order`, () => {
    const shift = earlyPickup();
    const options = { strategy, previous: nearestFirst(shift) };
    const first = optimize(shift, options);
    for (const collection of [shift.donors, shift.drivers, shift.receivers]) collection.reverse();
    assert.deepEqual(optimize(shift, options).routes, first.routes);
  });
}

test('verifier compares plans by the selected objective and ignores claimed metadata', () => {
  const shift = earlyPickup();
  const quick = optimize(shift);
  const robust = optimize(shift, { strategy: 'resilient' });
  quick.buffer = 999;
  const resilient = { strategy: 'resilient' };
  const stable = { strategy: 'stable', previous: robust };
  assert.equal(verifyPlan(shift, quick, robust, resilient).ok, false);
  assert.equal(verifyPlan(shift, robust, quick, resilient).ok, true);
  assert.equal(verifyPlan(shift, quick, robust, stable).ok, false);
  assert.equal(verifyPlan(shift, robust, quick, stable).ok, true);
  assert.equal(verifyPlan(shift, quick, robust).ok, true);
  assert.equal(verifyPlan(shift, robust, quick).ok, false);
});

test('unknown strategies are rejected by planner and verifier', () => {
  const shift = createShift();
  const options = { strategy: 'mystery' };
  assert.throws(() => optimize(shift, options), /strategy/);
  assert.equal(verifyPlan(shift, optimize(shift), null, options).ok, false);
});

test('readiness is independently verified, including standby drivers', () => {
  const shift = createShift();
  const plan = optimize(shift);
  for (const invalid of [null, '960', NaN, 959, 960.5, 1440]) {
    shift.drivers.find(d => d.id === 'dewi').readyAt = invalid;
    assert.equal(verifyPlan(shift, plan).ok, false);
  }
  shift.drivers.find(d => d.id === 'dewi').readyAt = 960;
  shift.drivers.find(d => d.id === 'sari').readyAt = 961;
  assert.equal(verifyPlan(shift, plan).ok, false);
  const adjusted = optimize(shift);
  assert.equal(verifyPlan(shift, adjusted).ok, true);
  adjusted.routes[0].duration++;
  adjusted.minutes++;
  assert.equal(verifyPlan(shift, adjusted).ok, false);
});
