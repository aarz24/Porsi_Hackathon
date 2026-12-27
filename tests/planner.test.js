import assert from 'node:assert/strict';
import test from 'node:test';
import { nearestFirst, optimize } from '../docs/core/planner.js';
import { createShift } from '../docs/data/shift.js';

function tightShift() {
  return {
    start: 960,
    loading: 3,
    drivers: [{ id: 'a', capacity: 12, available: true }],
    donors: [{ id: 'x', meals: 11, deadline: 967, active: true }],
    receivers: [{ id: 'm', capacity: 10, deadline: 979, active: true }],
    toDonor: { a: { x: 7 } },
    toReceiver: { x: { m: 9 } },
  };
}

for (const plan of [nearestFirst, optimize]) {
  test(`${plan.name} accepts equality at both deadlines and loads exactly once`, () => {
    const result = plan(tightShift());
    assert.deepEqual(result.routes, [{
      driverId: 'a', donorId: 'x', receiverId: 'm', meals: 10,
      pickup: 967, delivery: 979, duration: 19,
    }]);
    assert.equal(result.minutes, 19);
    assert.equal(result.offered, 11);
    assert.equal(result.matched, 10);
    assert.deepEqual(result.unmatched, [{ donorId: 'x', meals: 1 }]);
  });

  test(`${plan.name} rejects late arrivals and unavailable travel legs`, () => {
    for (const [reason, change] of [
      ['pickup-late', s => s.donors[0].deadline--],
      ['delivery-late', s => s.receivers[0].deadline--],
      ['missing-inbound', s => delete s.toDonor.a],
      ['missing-outbound', s => delete s.toReceiver.x.m],
      ['missing-inbound', s => { s.toDonor.a.x = null; }],
      ['missing-outbound', s => { s.toReceiver.x.m = -1; }],
    ]) {
      const shift = tightShift();
      change(shift);
      const result = plan(shift);
      assert.deepEqual(result.routes, []);
      assert.equal(result.matched, 0);
      assert.deepEqual(result.unmatched, [{ donorId: 'x', meals: 11 }]);
      assert.equal(result.diagnostics.rejected[0].reason, reason);
    }
  });

  test(`${plan.name} shares a receiver and never assigns a zero load`, () => {
    const shift = tightShift();
    for (const id of ['b', 'c']) {
      shift.drivers.push({ ...shift.drivers[0], id });
      shift.donors.push({ ...shift.donors[0], id });
      shift.toDonor[id] = { [id]: 7 };
      shift.toReceiver[id] = { m: 9 };
    }
    shift.receivers[0].capacity = 15;
    const result = plan(shift);
    assert.equal(result.matched, 15);
    assert.equal(result.minutes, 38);
    assert.deepEqual(result.routes.map(r => r.meals), [11, 4]);
    assert.equal(result.unmatched.reduce((sum, u) => sum + u.meals, 0), 18);
  });

  test(`${plan.name} does not mutate inputs and ignores registration order`, () => {
    const shift = createShift();
    const original = structuredClone(shift);
    const result = plan(shift);
    assert.deepEqual(shift, original);
    assert.equal(result.diagnostics.evaluated, 48);
    assert.equal(result.diagnostics.feasible + result.diagnostics.rejected.length, 48);
    shift.donors.reverse();
    shift.drivers.reverse();
    shift.receivers.reverse();
    assert.deepEqual(plan(shift).routes, result.routes);
  });

  test(`${plan.name} breaks distance ties by ID and ignores inactive sites`, () => {
    const shift = tightShift();
    shift.drivers.unshift({ ...shift.drivers[0], id: 'b' });
    shift.toDonor.b = { x: 7 };
    shift.receivers.unshift({ ...shift.receivers[0], id: 'n' });
    shift.toReceiver.x.n = 9;
    const route = plan(shift).routes[0];
    assert.equal(route.driverId, 'a');
    assert.equal(route.receiverId, 'm');
    shift.receivers[1].active = false;
    assert.equal(plan(shift).routes[0].receiverId, 'n');
    shift.donors[0].active = false;
    assert.equal(plan(shift).offered, 0);
    assert.deepEqual(plan(shift).unmatched, []);
  });
}

test('nearest-first uses deadline, then donor ID, then shortest feasible legs', () => {
  const shift = tightShift();
  shift.donors.push({ ...shift.donors[0], id: 'y', deadline: 966 });
  shift.toDonor.a = { x: 6, y: 6 };
  shift.toReceiver.y = { m: 8, n: 7, p: 6 };
  shift.receivers.push(
    { ...shift.receivers[0], id: 'n', capacity: 3 },
    { ...shift.receivers[0], id: 'p', deadline: 974 },
  );
  const [route] = nearestFirst(shift).routes;
  assert.equal(route.donorId, 'y');
  assert.equal(route.receiverId, 'n');
  assert.equal(route.meals, 3);
  shift.donors[0].deadline = 966;
  shift.donors.reverse();
  assert.equal(nearestFirst(shift).routes[0].donorId, 'x');
});

test('optimizer can skip an earlier pickup for more meals, then fewer minutes', () => {
  const shift = tightShift();
  shift.donors[0].meals = 5;
  shift.donors.push({ ...shift.donors[0], id: 'y', deadline: 968, meals: 10 });
  shift.toDonor.a.y = 8;
  shift.toReceiver.y = { m: 8 };
  assert.equal(nearestFirst(shift).matched, 5);
  assert.equal(optimize(shift).matched, 10);

  shift.donors[1].meals = 5;
  shift.toReceiver.y.m = 7;
  assert.equal(optimize(shift).routes[0].donorId, 'y');
  assert.equal(optimize(shift).minutes, 18);
});
