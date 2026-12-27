import test from 'node:test';
import assert from 'node:assert/strict';
import { createShift } from '../docs/data/shift.js';
import { nearestFirst, optimize } from '../docs/core/planner.js';
import { verifyPlan } from '../docs/core/verify.js';

function run(shift) {
  const input = structuredClone(shift);
  const baseline = nearestFirst(shift);
  const plan = optimize(shift);
  assert.deepEqual(shift, input);
  const check = verifyPlan(shift, plan, baseline);
  assert.ok(check.ok, check.errors.join('\n'));
  return { plan, baseline };
}

function cancel(...ids) {
  const shift = createShift();
  for (const driver of shift.drivers) {
    if (ids.includes(driver.id)) driver.available = false;
  }
  return shift;
}

// Index by pickup so the test does not depend on rendering order.
function byPickup(plan) {
  return Object.fromEntries(plan.routes.map(route => [
    route.donorId,
    [route.driverId, route.receiverId, route.meals, route.pickup, route.delivery],
  ]));
}

test('fresh shift covers all three active offers and leaves Dewi free', () => {
  const { plan } = run(createShift());
  assert.equal(plan.offered, 148);
  assert.equal(plan.matched, 148);
  assert.equal(plan.minutes, 56);
  assert.deepEqual(plan.unmatched, []);
  assert.deepEqual(byPickup(plan), {
    menteng: ['sari', 'melati', 40, 966, 978],
    cikini: ['raka', 'dapur', 60, 969, 983],
    senen: ['bimo', 'pelita', 48, 963, 975],
  });
});

test('nearest-first leaves 28 meals at Cikini on the same shift', () => {
  const { baseline, plan } = run(createShift());
  assert.equal(baseline.matched, 120);
  assert.equal(plan.matched - baseline.matched, 28);
  assert.deepEqual(baseline.unmatched, [{ donorId: 'cikini', meals: 28 }]);
  assert.deepEqual(byPickup(baseline), {
    menteng: ['raka', 'melati', 40, 964, 976],
    senen: ['bimo', 'pelita', 48, 963, 975],
    cikini: ['dewi', 'bale', 32, 974, 984],
  });
});

test('cancelling Raka without reassigning leaves the two surviving routes at 88', () => {
  const { plan } = run(createShift());
  const routes = plan.routes.filter(r => r.driverId !== 'raka');
  const surviving = {
    routes,
    matched: routes.reduce((sum, r) => sum + r.meals, 0),
    minutes: routes.reduce((sum, r) => sum + r.duration, 0),
    offered: plan.offered,
    unmatched: [{ donorId: 'cikini', meals: 60 }],
  };
  assert.equal(surviving.matched, 88);
  const check = verifyPlan(cancel('raka'), surviving);
  assert.ok(check.ok, check.errors.join('\n'));
});

test('replanning moves Bimo to Cikini and Dewi to Senen, recovering 60', () => {
  const { plan } = run(cancel('raka'));
  assert.equal(plan.matched, 148);
  assert.equal(plan.minutes, 65);
  assert.deepEqual(byPickup(plan), {
    menteng: ['sari', 'melati', 40, 966, 978],
    cikini: ['bimo', 'dapur', 60, 971, 985],
    senen: ['dewi', 'pelita', 48, 970, 982],
  });
});

test('without Raka and Bimo the remaining capacity is 88 meals', () => {
  const { plan } = run(cancel('raka', 'bimo'));
  assert.equal(plan.matched, 88);
  assert.equal(plan.offered - plan.matched, 60);
  assert.deepEqual(plan.unmatched, [{ donorId: 'cikini', meals: 60 }]);
});

test('fresh shift with Aula TIM covers all four offers', () => {
  const shift = createShift();
  shift.donors.find(d => d.id === 'tim').active = true;
  const { plan } = run(shift);
  assert.equal(plan.offered, 178);
  assert.equal(plan.matched, 178);
  assert.deepEqual(byPickup(plan).tim, ['dewi', 'bale', 30, 977, 990]);
  assert.equal(createShift().donors.find(d => d.id === 'tim').active, false);
});

test('no available drivers leaves all three active offers uncovered', () => {
  const { plan, baseline } = run(cancel('raka', 'sari', 'bimo', 'dewi'));
  for (const result of [plan, baseline]) {
    assert.equal(result.matched, 0);
    assert.equal(result.offered, 148);
    assert.deepEqual(result.routes, []);
    assert.deepEqual(Object.fromEntries(result.unmatched.map(u => [u.donorId, u.meals])),
      { menteng: 40, cikini: 60, senen: 48 });
  }
});
