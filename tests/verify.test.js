import assert from 'node:assert/strict';
import test from 'node:test';
import { createShift } from '../docs/data/shift.js';
import { verifyPlan } from '../docs/core/verify.js';

// Both drivers deliver to the same receiver. Each donor has meals left over.
function partialPlan() {
  return {
    routes: [
      { driverId: 'sari', donorId: 'menteng', receiverId: 'melati',
        meals: 24, pickup: 966, delivery: 978, duration: 18 },
      { driverId: 'raka', donorId: 'cikini', receiverId: 'melati',
        meals: 16, pickup: 969, delivery: 990, duration: 30 },
    ],
    matched: 40,
    minutes: 48,
    offered: 148,
    unmatched: [
      { donorId: 'menteng', meals: 16 },
      { donorId: 'cikini', meals: 44 },
      { donorId: 'senen', meals: 48 },
    ],
  };
}

function expectFailure(shift, plan, reason, baseline) {
  const result = verifyPlan(shift, plan, baseline);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), reason);
}

test('shared receiver at capacity, partial loads and exact deadlines are valid', () => {
  const shift = createShift();
  const donor = shift.donors.find(d => d.id === 'menteng');
  const receiver = shift.receivers.find(r => r.id === 'melati');
  donor.deadline = 966;
  receiver.deadline = 990;
  const plan = partialPlan();
  assert.deepEqual(verifyPlan(shift, plan), { ok: true, errors: [] });
  donor.deadline--;
  expectFailure(shift, plan, /pickup deadline/i);
  donor.deadline++;
  receiver.deadline--;
  expectFailure(shift, plan, /delivery deadline/i);
});

test('recalculate arrivals from both tables including loading once', () => {
  const shift = createShift();
  const plan = partialPlan();
  plan.routes[0].pickup++;
  expectFailure(shift, plan, /pickup time/i);
  plan.routes[0].pickup--;
  plan.routes[0].delivery -= 3;
  expectFailure(shift, plan, /delivery time/i);
  plan.routes[0].delivery += 3;
  plan.routes[0].duration++;
  expectFailure(shift, plan, /duration/i);
  delete shift.toDonor.sari;
  expectFailure(shift, partialPlan(), /travel/i);
  shift.toDonor.sari = { menteng: 6 };
  shift.toReceiver.menteng.melati = null;
  expectFailure(shift, partialPlan(), /travel/i);
});

test('a driver may be assigned once and a pickup may be visited once', () => {
  const plan = partialPlan();
  Object.assign(plan.routes[0], { driverId: 'raka', pickup: 964, delivery: 976, duration: 16 });
  plan.minutes = 46;
  expectFailure(createShift(), plan, /duplicate driver/i);
  const repeated = partialPlan();
  Object.assign(repeated.routes[1], { donorId: 'menteng', pickup: 964, delivery: 976, duration: 16 });
  repeated.minutes = 34;
  repeated.unmatched = [{ donorId: 'cikini', meals: 60 }, { donorId: 'senen', meals: 48 }];
  expectFailure(createShift(), repeated, /duplicate donor/i);
});

test('check all three capacity limits, including cumulative receiving space', () => {
  const shift = createShift();
  shift.drivers.find(d => d.id === 'sari').capacity = 23;
  shift.donors.find(d => d.id === 'cikini').meals = 15;
  shift.receivers.find(r => r.id === 'melati').capacity = 39;
  const { ok, errors } = verifyPlan(shift, partialPlan());
  assert.equal(ok, false);
  for (const reason of [/driver capacity/i, /donor offer/i, /receiver capacity/i]) {
    assert.match(errors.join('\n'), reason);
  }
});

test('inactive participants and unknown IDs cannot be assigned', () => {
  for (const [group, id, field] of [
    ['drivers', 'sari', 'available'], ['donors', 'menteng', 'active'], ['receivers', 'melati', 'active'],
  ]) {
    const shift = createShift();
    const personOrSite = shift[group].find(entry => entry.id === id);
    personOrSite[field] = false;
    expectFailure(shift, partialPlan(), new RegExp(id));
    personOrSite.id = 'other';
    expectFailure(shift, partialPlan(), new RegExp(id));
  }
});

test('reject zero, negative, nonnumeric or fractional route loads', () => {
  for (const meals of [0, -1, '24', 1.5, NaN]) {
    const plan = partialPlan();
    plan.routes[0].meals = meals;
    expectFailure(createShift(), plan, /meals/i);
  }
});

test('reported totals and each donor balance must match the routes', () => {
  for (const key of ['minutes', 'matched', 'offered']) {
    const plan = partialPlan();
    plan[key]++;
    expectFailure(createShift(), plan, new RegExp(key, 'i'));
  }
  const plan = partialPlan();
  plan.unmatched[0].meals--;
  plan.unmatched[1].meals++;
  expectFailure(createShift(), plan, /unmatched/i);
  for (const extra of [{ donorId: 'senen', meals: 48 }, { donorId: 'tim', meals: 0 }]) {
    const changed = partialPlan();
    changed.unmatched.push(extra);
    expectFailure(createShift(), changed, /unmatched/i);
  }
});

test('verify baseline independently and reject worse meal or time scores', () => {
  const shift = createShift();
  const baseline = partialPlan();
  const worse = partialPlan();
  worse.routes[0].meals--;
  worse.unmatched[0].meals++;
  worse.matched--;
  assert.equal(verifyPlan(shift, worse).ok, true);
  expectFailure(shift, worse, /baseline/i, baseline);
  const slower = partialPlan();
  Object.assign(slower.routes[0], { receiverId: 'dapur', delivery: 992, duration: 32 });
  slower.minutes = 62;
  assert.equal(verifyPlan(shift, slower).ok, true);
  expectFailure(shift, slower, /baseline/i, baseline);
  assert.equal(verifyPlan(shift, partialPlan(), baseline).ok, true);
  baseline.routes[0].delivery++;
  expectFailure(shift, partialPlan(), /baseline.*delivery time/i, baseline);
});

test('malformed plans produce verification errors', () => {
  for (const plan of [null, {}, { ...partialPlan(), routes: [null] }, { ...partialPlan(), unmatched: [null] }]) {
    expectFailure(createShift(), plan, /route|plan|unmatched/i);
  }
});
