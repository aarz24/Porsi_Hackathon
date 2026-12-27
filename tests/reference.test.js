import assert from 'node:assert/strict';
import test from 'node:test';
import { optimize, nearestFirst } from '../docs/core/planner.js';
import { verifyPlan } from '../docs/core/verify.js';

function score(shift, routes, strategy, previous) {
  const matched = routes.reduce((sum, route) => sum + route.meals, 0);
  const minutes = routes.reduce((sum, route) => sum + route.minutes, 0);
  let penalty = 0;
  if (strategy === 'resilient' && routes.length) {
    penalty = -Math.min(...routes.map(r => Math.min(
      r.donor.deadline - r.pickup, r.receiver.deadline - r.delivery)));
  }
  if (strategy === 'stable') {
    for (const donor of shift.donors) {
      const old = previous.routes.find(r => r.donorId === donor.id);
      const trip = routes.find(r => r.donor === donor);
      if (old?.driverId !== trip?.driverId || old?.receiverId !== trip?.receiver.id) penalty++;
    }
  }
  return { matched, penalty, minutes };
}

// Enumerate the Cartesian product of each driver's options. Check conflicts
// only on complete plans, without the planner's donor ordering or pruning.
function exhaustiveScore(shift, strategy, previous) {
  let plans = [[]];
  for (const driver of shift.drivers) {
    if (!driver.available) continue;
    const options = [];
    const start = driver.readyAt ?? shift.start;
    for (const donor of shift.donors) {
      const inbound = shift.toDonor[driver.id]?.[donor.id];
      if (!donor.active || inbound == null || inbound > donor.deadline - start) continue;
      for (const receiver of shift.receivers) {
        const outbound = shift.toReceiver[donor.id]?.[receiver.id];
        if (!receiver.active || outbound == null) continue;
        const minutes = inbound + shift.loading + outbound;
        if (minutes > receiver.deadline - start) continue;
        for (let meals = 1; meals <= driver.capacity && meals <= donor.meals; meals++) {
          options.push({ donor, receiver, meals, minutes, driverId: driver.id,
            pickup: start + inbound, delivery: start + minutes });
        }
      }
    }
    // Keeping each original plan also tries leaving this driver idle.
    plans = plans.concat(plans.flatMap(plan => options.map(route => [...plan, route])));
  }

  const valid = [];
  for (const plan of plans) {
    if (new Set(plan.map(route => route.donor)).size < plan.length) continue;
    const overfilled = shift.receivers.some(receiver => {
      const delivered = plan.filter(route => route.receiver === receiver)
        .reduce((total, route) => total + route.meals, 0);
      return delivered > receiver.capacity;
    });
    if (overfilled) continue;
    valid.push(score(shift, plan, strategy, previous));
  }
  return valid.sort((a, b) => b.matched - a.matched || a.penalty - b.penalty || a.minutes - b.minutes)[0];
}

function tinyShift(seed) {
  function roll(sides) {
    seed = (seed * 48271) % 2147483647;
    return 1 + (seed % sides);
  }
  const start = 960;
  const drivers = ['a', 'b', 'c'].map(id => ({
    id, available: roll(5) > 1, capacity: roll(3),
  }));
  const donors = ['p', 'q', 'r'].map(id => ({
    id, active: roll(6) > 1, meals: roll(3), deadline: start + roll(6),
  }));
  const receivers = ['x', 'y'].map(id => ({
    id, active: roll(6) > 1, capacity: roll(5), deadline: start + 5 + roll(7),
  }));
  function travel(from, to) {
    const matrix = {};
    for (const source of from) {
      matrix[source.id] = {};
      for (const target of to) {
        if (roll(8) > 1) matrix[source.id][target.id] = roll(4);
      }
    }
    return matrix;
  }
  return {
    start, loading: 3, drivers, donors, receivers,
    toDonor: travel(drivers, donors), toReceiver: travel(donors, receivers),
  };
}

function checkScore(shift, label, strategy = 'efficient', previous) {
  const expected = exhaustiveScore(shift, strategy, previous);
  const options = { strategy, previous };
  const plan = optimize(shift, options);
  const check = verifyPlan(shift, plan, nearestFirst(shift), options);
  assert.ok(check.ok, [label, ...check.errors].join(' '));
  const actual = score(shift, plan.routes.map(r => ({
    ...r, donor: shift.donors.find(d => d.id === r.donorId),
    receiver: shift.receivers.find(item => item.id === r.receiverId), minutes: r.duration,
  })), strategy, previous);
  assert.deepEqual(actual, expected, label);
  return { matched: expected.matched, minutes: expected.minutes };
}

for (const strategy of ['efficient', 'resilient', 'stable']) {
  test(`${strategy} matches exhaustive objectives for 500 shifts with every integer load`, () => {
    for (let seed = 1; seed <= 500; seed++) {
      const shift = tinyShift(seed);
      const previous = nearestFirst(shift);
      // Retain the original 64 cases verbatim. Delays on the remaining
      // cases can invalidate earlier commitments and expose strategy ties.
      if (seed > 64) shift.drivers[seed % 3].readyAt = shift.start + 1 + seed % 4;
      checkScore(shift, `${strategy} tiny shift seed ${seed}`, strategy, previous);
    }
  });
}

test('exhaustive checks cover shared space, exact deadlines and missing legs', () => {
  const shift = {
    start: 960, loading: 3,
    drivers: ['a', 'b'].map(id => ({ id, available: true, capacity: 2 })),
    donors: ['p', 'q'].map(id => ({ id, active: true, meals: 3, deadline: 962 })),
    receivers: [{ id: 'x', active: true, capacity: 3, deadline: 968 }],
    toDonor: { a: { p: 2 }, b: { q: 2 } },
    toReceiver: { p: { x: 3 }, q: { x: 3 } },
  };
  assert.deepEqual(checkScore(shift), { matched: 3, minutes: 16 });
  delete shift.toReceiver.p.x;
  assert.deepEqual(checkScore(shift), { matched: 2, minutes: 8 });
  shift.receivers[0].deadline--;
  assert.deepEqual(checkScore(shift), { matched: 0, minutes: 0 });
});

test('Stable keeps feasible shared commitments when the receiver shrinks', () => {
  const shift = {
    start: 960, loading: 3,
    drivers: ['a', 'b'].map(id => ({ id, available: true, capacity: 3 })),
    donors: ['p', 'q'].map(id => ({ id, active: true, meals: 3, deadline: 962 })),
    receivers: [{ id: 'x', active: true, capacity: 6, deadline: 968 }],
    toDonor: { a: { p: 2 }, b: { q: 2 } },
    toReceiver: { p: { x: 3 }, q: { x: 3 } },
  };
  const previous = nearestFirst(shift);
  assert.deepEqual(previous.routes.map(r => r.meals), [3, 3]);
  for (const capacity of [3, 1, 2, 4, 5, 6]) {
    shift.receivers[0].capacity = capacity;
    const expected = checkScore(shift, 'Capacity ' + capacity, 'stable', previous);
    assert.equal(expected.matched, capacity);
    assert.equal(expected.minutes, capacity === 1 ? 8 : 16);
    const plan = optimize(shift, { strategy: 'stable', previous });
    const first = Math.max(1, Math.min(3, capacity - 1));
    assert.deepEqual(plan.routes.map(r => r.meals), capacity === 1 ? [1] : [first, capacity - first]);
  }
  assert.deepEqual(previous.routes.map(r => r.meals), [3, 3]);
});
