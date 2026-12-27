import { nearestFirst, optimize } from './planner.js';
import { verifyPlan } from './verify.js';

export function analyzeRisk(shift, plan) {
  const routes = plan.routes.map(({ driverId, donorId, receiverId, pickup, delivery }) => {
    const pickupBuffer = shift.donors.find(d => d.id === donorId).deadline - pickup;
    const deliveryBuffer = shift.receivers.find(r => r.id === receiverId).deadline - delivery;
    return { driverId, donorId, pickupBuffer, deliveryBuffer, buffer: Math.min(pickupBuffer, deliveryBuffer) };
  });
  return { routes, buffer: routes.length ? Math.min(...routes.map(r => r.buffer)) : null };
}

const editable = {
  driver: ['available', 'capacity', 'readyAt'],
  donor: ['active', 'meals', 'deadline'],
  receiver: ['active', 'capacity', 'deadline'],
};

// Limit previews to the same inputs available to a coordinator. Neither the
// source network nor the verified journal is ever written during analysis.
export function simulate(shift, changes, options = {}) {
  const draft = structuredClone(shift);
  for (const { type, target, fields } of changes) {
    const entity = Object.hasOwn(editable, type) && draft[type + 's'].find(item => item.id === target);
    if (!entity || !fields || !Object.keys(fields).length) throw new Error('Invalid scenario edit');
    for (const [field, value] of Object.entries(fields)) {
      if (!editable[type].includes(field)) throw new Error('Unknown scenario field');
      const valid = field === 'active' || field === 'available' ? typeof value === 'boolean'
        : field === 'readyAt' || field === 'deadline' ?
          Number.isInteger(value) && value >= draft.start && value < 1440
          : Number.isInteger(value) && value >= 1 && value <= 500;
      if (!valid) throw new Error('Invalid scenario value');
      entity[field] = value;
    }
  }
  const baseline = nearestFirst(draft);
  const plan = optimize(draft, options);
  const check = verifyPlan(draft, plan, baseline, options);
  if (!check.ok) throw new Error(check.errors.join(' '));
  return { shift: draft, plan, baseline, risk: analyzeRisk(draft, plan) };
}

// Compare reallocation with a frozen set of commitments. If a trip misses
// either deadline, its entire load leaves the frozen on-time total.
export function sensitivity(shift, plan, driverId = 'all', options = {}) {
  if (driverId !== 'all' && !shift.drivers.some(d => d.id === driverId)) {
    throw new Error('Unknown driver');
  }
  const affected = id => driverId === 'all' || driverId === id;
  const drivers = shift.drivers.filter(d => d.available && affected(d.id));
  const { routes } = analyzeRisk(shift, plan);
  return Array.from({ length: 31 }, (_, delay) => {
    const changes = drivers.map(driver => {
      const readyAt = (driver.readyAt ?? shift.start) + delay;
      const fields = readyAt < 1440 ? { readyAt } : { available: false };
      return { type: 'driver', target: driver.id, fields };
    });
    const frozen = routes.reduce((sum, route, index) => {
      if (affected(route.driverId) && route.buffer < delay) return sum;
      return sum + plan.routes[index].meals;
    }, 0);
    const preview = simulate(shift, changes, { previous: plan, ...options });
    return { delay, matched: preview.plan.matched, frozen };
  });
}

// Isolate each missed pickup to separate a single-trip limit from competition
// for the same resources. These independent maxima cannot be added together.
export function shortageLimits(shift, plan) {
  const drivers = shift.drivers.filter(d => d.available);
  const receivers = shift.receivers.filter(r => r.active);
  const capacity = items => items.reduce((sum, item) => sum + item.capacity, 0);
  const carrying = capacity(drivers);
  const receiving = capacity(receivers);
  const pickups = plan.unmatched.map(({ donorId, meals }) => {
    const donor = shift.donors.find(d => d.id === donorId);
    const exclude = shift.donors.filter(d => d.active && d.id !== donorId)
      .map(d => ({ type: 'donor', target: d.id, fields: { active: false } }));
    const isolated = simulate(shift, exclude).plan;
    const best = isolated.routes[0];
    const assigned = donor.meals - meals;
    const available = isolated.matched;
    let limit = 'shared';
    if (!drivers.length) limit = 'drivers';
    else if (!receivers.length) limit = 'receivers';
    else if (!best) {
      const canPickUp = drivers.some(driver => {
        const inbound = shift.toDonor[driver.id]?.[donorId];
        return Number.isInteger(inbound) && (driver.readyAt ?? shift.start) + inbound <= donor.deadline;
      });
      limit = canPickUp ? 'delivery' : 'pickup';
    } else if (available < donor.meals) limit = 'load';
    return { donorId, assigned, available, limit, best };
  });
  return { carrying, receiving, pickups };
}

export function recommend(shift, plan, options = {}) {
  if (plan.matched === plan.offered) return [];
  const policy = { previous: plan, ...options };
  // A fallback may be below the optimum already. Don't attribute that gap
  // to an intervention when the same result was possible with no changes.
  if (simulate(shift, [], policy).plan.matched !== plan.matched) return [];
  const choices = [];

  function investigate(type, item, kind, limit, edit) {
    if (limit < 1) return;
    const evaluate = amount => {
      const change = { type, target: item.id, fields: edit(amount) };
      const { matched, minutes } = simulate(shift, [change], policy).plan;
      return { ...change, kind, amount, matched, minutes, gain: matched - plan.matched };
    };
    // Relaxing a single constraint never reduces the maximum meal count.
    // Find the smallest integer change yielding the peak improvement.
    let best = evaluate(limit);
    if (best.gain <= 0) return;
    let low = 1;
    while (low < best.amount) {
      const mid = Math.floor((low + best.amount) / 2);
      const candidate = evaluate(mid);
      if (candidate.gain === best.gain) best = candidate;
      else low = mid + 1;
    }
    choices.push(best);
  }

  function raiseCapacity(type, item) {
    investigate(type, item, 'capacity', 500 - item.capacity, n => ({ capacity: item.capacity + n }));
  }
  function extendDeadline(type, item) {
    investigate(type, item, 'deadline', 1439 - item.deadline, n => ({ deadline: item.deadline + n }));
  }
  for (const driver of shift.drivers) {
    if (!driver.available) {
      investigate('driver', driver, 'return', 1, () => ({ available: true }));
      continue;
    }
    const readyAt = driver.readyAt ?? shift.start;
    investigate('driver', driver, 'earlier', readyAt - shift.start, n => ({ readyAt: readyAt - n }));
    raiseCapacity('driver', driver);
  }
  for (const donor of shift.donors) {
    if (donor.active) extendDeadline('donor', donor);
  }
  for (const receiver of shift.receivers) {
    if (!receiver.active) continue;
    raiseCapacity('receiver', receiver);
    extendDeadline('receiver', receiver);
  }
  return choices.sort((a, b) => b.gain - a.gain || a.amount - b.amount ||
    a.minutes - b.minutes || a.target.localeCompare(b.target, 'en') || a.kind.localeCompare(b.kind, 'en'));
}
