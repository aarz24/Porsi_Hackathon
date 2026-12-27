import { createShift } from '../data/shift.js';
import { verifyPlan } from './verify.js';
import { nearestFirst, optimize } from './planner.js';
import { interpret } from './intake.js';
import { applyChanges, changesBetween, conflicts, limit, transaction, openJournal } from './state.js';
import { browserStorage, openStorage } from './persistence.js';

function differences(previous, plan) {
  if (!previous) return [];
  const before = new Map(previous.routes.map(route => [route.donorId, route]));
  const after = new Map(plan.routes.map(route => [route.donorId, route]));
  const changes = [];
  for (const donorId of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(donorId) ?? null;
    const to = after.get(donorId) ?? null;
    if (!from || !to || ['driverId', 'receiverId', 'meals', 'pickup', 'delivery'].some(k => from[k] !== to[k])) {
      changes.push({ donorId, from, to });
    }
  }
  return changes;
}

function solveWave(shift, update, previous, solver, greedy, reference) {
  const baseline = greedy(structuredClone(shift));
  const baselineCheck = verifyPlan(shift, baseline);
  if (!baselineCheck.ok) throw new Error(baselineCheck.errors.join(' '));
  const options = { strategy: update?.strategy ?? 'efficient', previous: reference ?? previous?.plan };
  let plan = baseline;
  let fallback = true;
  try {
    const attempt = solver(structuredClone(shift), structuredClone(options));
    const check = verifyPlan(shift, attempt, baseline, options);
    if (check.ok) {
      plan = attempt;
      fallback = false;
    }
  } catch {
    // Only the independently checked baseline may replace a failed search.
  }
  return describeRun(shift, update, previous, plan, baseline, fallback);
}

function describeRun(shift, update, previous, plan, baseline, fallback) {
  const changes = differences(previous?.plan, plan);
  const { id = null, source = 'initial', strategy = 'efficient', events = [], restoredFrom = null } = update ?? {};
  // Comparing surviving routes is meaningful only for pure cancellations.
  // A simultaneous capacity or deadline change may invalidate other routes.
  const cancelled = new Set(events.filter(e => e.type === 'driver' && e.fields.available === false)
    .map(e => e.target));
  const cancellation = source !== 'restore' && cancelled.size &&
    events.every(e => cancelled.has(e.target) && e.type === 'driver') &&
    previous?.shift.drivers.some(d => d.available && cancelled.has(d.id));
  const surviving = cancellation ? previous.plan.routes.filter(r => !cancelled.has(r.driverId))
    .reduce((sum, r) => sum + r.meals, 0) : null;
  return {
    shift, id, source, strategy, events, event: events[0] ?? null, restoredFrom,
    plan, baseline, changes, fallback, surviving,
    verified: true,
    label: fallback ? 'Fallback plan' : 'Verified plan',
    advantage: fallback ? null : plan.matched - baseline.matched,
    recovered: surviving === null ? null : plan.matched - surviving,
  };
}

function describe(shift, route, lang) {
  const find = (list, id) => list.find(entity => entity.id === id);
  const driver = find(shift.drivers, route.driverId);
  const pickup = find(shift.donors, route.donorId);
  const delivery = find(shift.receivers, route.receiverId);
  const time = n => [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':');
  const departure = time(driver.readyAt ?? shift.start);
  if (lang === 'id') return [
    'Porsi • Simulasi pengantaran • WIB',
    driver.name + ' — ' + route.meals + ' porsi. Berangkat pukul ' + departure + '.',
    'Ambil di ' + pickup.name + ' ' + time(route.pickup) + ' (maks. ' + time(pickup.deadline) + ').',
    'Antar ke ' + delivery.name + ' ' + time(route.delivery) + ' (maks. ' + time(delivery.deadline) + ').',
  ].join('\n');
  return [
    'Porsi • Simulated shift • WIB',
    driver.name + ' — ' + route.meals + ' meals. Depart at ' + departure + '.',
    'Pickup at ' + pickup.name + ' ' + time(route.pickup) + ' (by ' + time(pickup.deadline) + ').',
    'Deliver to ' + delivery.name + ' ' + time(route.delivery) + ' (by ' + time(delivery.deadline) + ').',
  ].join('\n');
}

function messageChange(review, correction) {
  if (!review.proposed) throw new Error('No message update to confirm');
  if (!review.ready && !correction) throw new Error('Manual correction required');
  const { type, target, fields = {} } = correction ?? review.proposed;
  let confirmed;
  if (type === 'driver') {
    confirmed = {};
    for (const name of ['available', 'readyAt']) {
      if (Object.hasOwn(fields, name)) confirmed[name] = fields[name];
    }
    if (!Object.keys(confirmed).length) throw new Error('Missing message fields');
  } else {
    const count = type === 'donor' ? 'meals' : 'capacity';
    if (!Object.hasOwn(fields, count) || !Object.hasOwn(fields, 'deadline')) throw new Error('Missing message fields');
    confirmed = { [count]: fields[count], deadline: fields.deadline, active: true };
  }
  return { type, target, fields: confirmed, model: review.model };
}

export function createAgent({ storage = browserStorage(), solver = optimize, greedy = nearestFirst } = {}) {
  const solve = (shift, update, previous, reference) => solveWave(shift, update, previous, solver, greedy, reference);
  const journal = openJournal(storage, describeRun);
  const saved = journal.load();
  const seen = saved?.seen ?? new Set();
  let runs = saved?.runs ?? [];
  let before = saved?.before ?? null;
  let blocked = saved?.blocked ?? false;
  let pending = null;
  const latest = () => runs.at(-1);
  const save = () => journal.save(runs, blocked, seen, before);
  function reset() {
    pending = null;
    try {
      runs = [solve(createShift(), null)];
      before = null;
      seen.clear();
      blocked = false;
    } catch {
      blocked = true;
    }
    save();
  }
  if (!runs.length) reset();

  function commit(id, source, changes, strategy = latest()?.strategy, restored = null) {
    if (seen.has(id)) throw new Error('Duplicate event ID');
    if (blocked) throw new Error('No verified plan. Undo or reset first.');
    const update = transaction(id, source, changes, strategy, restored ? restored.id ?? 'initial' : null);
    const shift = applyChanges(latest().shift, update.events);
    pending = null;
    try {
      const next = solve(shift, update, latest(), restored?.plan);
      if (runs.length === limit) before = { shift: runs[0].shift, plan: runs[0].plan };
      runs = [...runs, next].slice(-limit);
      seen.add(id);
      journal.clearDamage();
    } catch {
      blocked = true;
    }
    save();
    return !blocked;
  }

  function reviewBatch(texts) {
    pending = null;
    if (blocked) throw new Error('Dispatch blocked');
    if (!Array.isArray(texts) || !texts.length || texts.length > 5) throw new Error('Review one to five messages');
    if (texts.some(text => typeof text !== 'string' || !text.trim())) throw new Error('Empty message');
    pending = texts.map(text => interpret(text, latest().shift));
    const warnings = conflicts(pending.map(row => row.proposed));
    pending.forEach((row, i) => { row.conflicts = warnings[i]; });
    return structuredClone(pending);
  }

  // Build a command containing only the approved fields and classifier
  // summaries. The original messages and highlighted spans never leave intake.
  function prepareBatch(corrections) {
    if (!pending) throw new Error('No message update to confirm');
    if (corrections !== undefined && (!Array.isArray(corrections) || corrections.length !== pending.length)) {
      throw new Error('Provide a decision for each message');
    }
    const changes = [];
    pending.forEach((review, i) => {
      const correction = corrections?.[i];
      if (correction !== null) changes.push(messageChange(review, correction));
    });
    return structuredClone(changes);
  }

  function confirmBatch(id, corrections) {
    return commit(id, 'message', prepareBatch(corrections));
  }

  function replay(index) {
    if (!Number.isInteger(index) || !runs[index]) throw new Error('Unknown run');
    return structuredClone(runs[index]);
  }

  function getWarning(lang = 'en') {
    const failed = lang === 'id' ? 'Verifikasi gagal. Pengiriman diblokir. Urungkan atau atur ulang.'
      : 'Verification failed. Dispatch is blocked. Undo or reset.';
    return [blocked && failed, journal.warning(lang)].filter(Boolean).join(' ');
  }

  return {
    get current() { return blocked ? null : structuredClone(latest()); },
    get history() { return structuredClone(runs); },
    get canUndo() { return runs.length > 1 || (blocked && runs.length > 0); },
    get storageMode() { return journal.mode; },
    get warning() { return getWarning(); },
    getWarning,
    flush() { return storage?.flush?.() ?? Promise.resolve(); },
    close() { storage?.close?.(); },
    brief(driverId, lang = 'en') {
      if (blocked) throw new Error('Dispatch blocked');
      const route = latest().plan.routes.find(r => r.driverId === driverId);
      return route ? describe(latest().shift, route, lang) : null;
    },
    reviewBatch,
    review(text) { return reviewBatch([text])[0]; },
    discard() { pending = null; },
    prepareBatch,
    applyReviewed(id, changes) {
      return commit(id, 'message', changes.map(change =>
        messageChange({ proposed: change, model: change.model }, change)));
    },
    confirmBatch,
    confirm(id, correction) {
      if (pending?.length !== 1) throw new Error('No message update to confirm');
      return confirmBatch(id, [correction]);
    },
    edit(change) {
      return commit(change.id, 'network', [change]);
    },
    applyBatch(id, changes, strategy) {
      if (!Array.isArray(changes) || (!changes.length && !strategy)) throw new Error('No changes to apply');
      return commit(id, changes.length ? 'simulation' : 'strategy', changes, strategy);
    },
    cancel(id, target) {
      if (!latest()?.plan.routes.some(route => route.driverId === target)) throw new Error('Choose an assigned driver');
      return commit(id, 'test', [{ target, type: 'driver', fields: { available: false } }]);
    },
    replay,
    restore(id, index) {
      const run = replay(index);
      return commit(id, 'restore', changesBetween(latest().shift, run.shift), run.strategy, run);
    },
    undo() {
      pending = null;
      if (blocked && runs.length) blocked = false;
      else if (runs.length > 1) runs.pop();
      else return false;
      save();
      return true;
    },
    reset() {
      reset();
      if (!blocked) journal.clearDamage();
    },
  };
}

export const openAgent = async ({ storage = browserStorage(), indexedDB, ...options } = {}) => {
  const persistent = await openStorage(storage, indexedDB);
  const agent = createAgent({ ...options, storage: persistent });
  await agent.flush();
  return agent;
};
