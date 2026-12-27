import { createShift } from '../data/shift.js';
import { nearestFirst, optimize } from './planner.js';
import { verifyPlan } from './verify.js';

const eventFields = {
  driver: { available: 'flag', capacity: 'load', readyAt: 'clock' },
  donor: { active: 'flag', meals: 'load', deadline: 'clock' },
  receiver: { active: 'flag', capacity: 'load', deadline: 'clock' },
};
const valid = {
  flag: n => typeof n === 'boolean',
  load: n => Number.isInteger(n) && n >= 1 && n <= 500,
  clock: n => Number.isInteger(n) && n >= 960 && n <= 1439,
};
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
const requireValid = (condition, reason) => {
  if (!condition) throw new Error(reason);
};
const sources = ['network', 'message', 'test', 'simulation', 'restore'];
const registry = createShift();

export function normalizeEvent(input) {
  const { id, type, target, fields, source, model } = input ?? {};
  requireValid(validId(id), 'Invalid event ID');
  requireValid(typeof type === 'string' && Object.hasOwn(eventFields, type), 'Unknown event type');
  requireValid(sources.includes(source), 'Unknown source');
  requireValid(registry[type + 's'].some(item => item.id === target), 'Unknown target');
  const rules = eventFields[type];
  requireValid(fields && Object.keys(fields).length, 'Missing fields');
  const clean = {};
  for (const [name, value] of Object.entries(fields)) {
    requireValid(Object.hasOwn(rules, name) && valid[rules[name]](value), 'Invalid field ' + name);
    clean[name] = value;
  }
  const event = { id, type, target, fields: clean, source };
  if (source === 'message') {
    requireValid(['offer', 'request', 'cancel', 'available', 'delay', 'other', null].includes(model?.label)
      && Number.isFinite(model.margin) && model.margin >= 0, 'Invalid model result');
    event.model = { label: model.label, margin: model.margin };
  }
  return event;
}

// Repeated absolute assignments are harmless. Conflicting updates cannot be
// resolved by input order, so expose both rows to the reviewer.
export function conflicts(changes) {
  const result = changes.map(() => []);
  for (let i = 0; i < changes.length; i++) {
    const left = changes[i];
    if (!left?.target) continue;
    for (let j = i + 1; j < changes.length; j++) {
      const right = changes[j];
      if (right?.type !== left.type || right.target !== left.target) continue;
      for (const [field, value] of Object.entries(left.fields)) {
        if (Object.hasOwn(right.fields, field) && right.fields[field] !== value) {
          result[i].push({ index: j, field });
          result[j].push({ index: i, field });
        }
      }
    }
  }
  return result;
}

export function transaction(id, source, changes, strategy, restoredFrom = null) {
  requireValid(validId(id), 'Invalid event ID');
  requireValid([...sources, 'strategy'].includes(source), 'Unknown source');
  requireValid(['efficient', 'stable', 'resilient'].includes(strategy), 'Unknown strategy');
  requireValid(Array.isArray(changes) && (changes.length || ['strategy', 'restore'].includes(source)),
    'No changes to apply');
  requireValid(source !== 'message' || changes.length <= 5, 'Review up to five messages');
  requireValid(source === 'restore' ? validId(restoredFrom) : restoredFrom === null, 'Invalid restore source');
  const events = changes.map(change => normalizeEvent({ ...change, id, source }));
  requireValid(!conflicts(events).some(row => row.length), 'Conflicting changes. Choose one value for each field.');
  return { id, source, strategy, restoredFrom, events };
}

export function applyChanges(before, events) {
  const shift = structuredClone(before);
  for (const event of events) {
    const target = shift[event.type + 's'].find(item => item.id === event.target);
    Object.assign(target, event.fields);
  }
  return shift;
}

export function applyEvent(before, event) {
  return applyChanges(before, [event]);
}

export function changesBetween(before, after) {
  const result = [];
  for (const [type, fields] of Object.entries(eventFields)) {
    const previous = before[type + 's'];
    after[type + 's'].forEach((entry, index) => {
      const changed = Object.keys(fields).filter(key => previous[index][key] !== entry[key]);
      if (changed.length) result.push({
        type, target: entry.id, fields: Object.fromEntries(changed.map(key => [key, entry[key]])),
      });
    });
  }
  return result;
}

// Only editable network values, normalized events, and verified route data
// enter the journal. Never persist pasted messages or editable travel tables.
export const journalKey = 'porsi.wave';
export const limit = 30;
const version = 2;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function snapshot(shift) {
  const data = {};
  for (const [role, rules] of Object.entries(eventFields)) {
    data[role] = shift[role + 's'].map(item => Object.keys(rules).map(k => item[k]));
  }
  return data;
}

function restore(data) {
  const shift = createShift();
  for (const [role, rules] of Object.entries(eventFields)) {
    shift[role + 's'].forEach((item, i) => {
      Object.keys(rules).forEach((k, j) => {
        const value = data[role][i][j];
        requireValid(valid[rules[k]](value), 'Invalid stored network');
        item[k] = value;
      });
    });
  }
  requireValid(same(data, snapshot(shift)), 'Unexpected snapshot data');
  return shift;
}

function packPlan(plan) {
  const { routes, matched, offered, unmatched, minutes } = plan;
  return {
    routes: routes.map(({ driverId, donorId, receiverId, pickup, delivery, duration, meals }) =>
      ({ driverId, donorId, receiverId, pickup, delivery, duration, meals })),
    matched, offered,
    unmatched: unmatched.map(({ donorId, meals }) => ({ donorId, meals })),
    minutes,
  };
}

function packRun({ shift, id, source, strategy, restoredFrom, events, plan, baseline, fallback }) {
  return { network: snapshot(shift), id, source, strategy, restoredFrom, events,
    plan: packPlan(plan), baseline: packPlan(baseline), fallback };
}

function migrate(data) {
  // v1 used one event per run, a fixed efficient policy and a shared start.
  function upgradeNetwork(network) {
    for (const row of network.driver) {
      requireValid(row.length === 2, 'Invalid v1 driver');
      row.push(registry.start);
    }
  }
  if (data.context) upgradeNetwork(data.context.network);
  data.runs = data.runs.map(({ network, event, plan, baseline, fallback }) => {
    upgradeNetwork(network);
    requireValid(event === null || validId(event.id), 'Invalid v1 event');
    return { network, id: event?.id ?? null, source: event?.source ?? 'initial',
      strategy: 'efficient', restoredFrom: null, events: event ? [event] : [], plan, baseline, fallback };
  });
  data.version = version;
}

// A stored result must still match a fresh deterministic solve and an
// independent validation. A transient search outage alone does not invalidate
// saved assignments that still pass every constraint and objective check.
function replay(record, shift, update, previous, describeRun, reference) {
  const baseline = nearestFirst(shift);
  const options = { strategy: record.strategy, previous: reference ?? previous?.plan };
  requireValid(typeof record.fallback === 'boolean' && verifyPlan(shift, record.plan, baseline, options).ok,
    'Invalid cached plan');
  let plan = baseline;
  if (!record.fallback) {
    try {
      plan = optimize(shift, options);
      requireValid(verifyPlan(shift, plan, baseline, options).ok, 'Search failed');
    } catch {
      const diagnostics = { ...baseline.diagnostics, visited: null, pruned: null };
      plan = { ...packPlan(record.plan), diagnostics };
    }
  }
  const run = describeRun(shift, update, previous, plan, baseline, record.fallback);
  requireValid(same(record, packRun(run)), 'Inconsistent cached result');
  return run;
}

export function openJournal(storage, describeRun) {
  let damaged = false;
  let volatile = !storage;
  function save(runs, blocked, seen, before) {
    if (!storage) return;
    try {
      const context = before && { network: snapshot(before.shift), plan: packPlan(before.plan) };
      storage.setItem(journalKey, JSON.stringify({ version, blocked, seen: [...seen], runs: runs.map(packRun), context }));
    } catch {
      volatile = true;
      // Avoid silently reopening an older plan after a quota error.
      try { storage.removeItem(journalKey); } catch { /* No durable storage. */ }
    }
  }

  function load() {
    let raw;
    try { raw = storage?.getItem(journalKey); } catch { volatile = true; }
    if (raw == null) return null;
    try {
      const data = JSON.parse(raw);
      const migrated = data.version === 1;
      requireValid(typeof data.blocked === 'boolean' && Array.isArray(data.runs)
        && data.runs.length >= 1 && data.runs.length <= limit, 'Invalid journal');
      if (migrated) migrate(data);
      requireValid(data.version === version, 'Unsupported journal');
      const runs = [];
      const ids = new Set();
      requireValid(Array.isArray(data.seen) && data.seen.every(validId), 'Invalid ID list');
      const seen = new Set(data.seen);
      requireValid(seen.size === data.seen.length, 'Duplicate ID in journal');
      const firstId = data.runs[0].id;
      let before = null;
      if (data.context != null) {
        const shift = restore(data.context.network);
        const plan = data.context.plan;
        requireValid(verifyPlan(shift, plan).ok && same(plan, packPlan(plan)), 'Invalid comparison context');
        before = { shift, plan };
      }
      requireValid((firstId === null) === (before === null), 'Missing history context');
      for (const record of data.runs) {
        const shift = restore(record.network);
        const previous = runs.at(-1) ?? before;
        let update = null;
        let reference;
        if (record.id === null) {
          requireValid(!previous && same(shift, createShift()), 'Invalid initial run');
        } else {
          update = transaction(record.id, record.source, record.events, record.strategy, record.restoredFrom);
          requireValid(seen.has(update.id) && !ids.has(update.id), 'Invalid history');
          ids.add(update.id);
          requireValid(same(shift, applyChanges(previous?.shift ?? shift, update.events)), 'Inconsistent history');
          if (update.source === 'restore') {
            const id = update.restoredFrom;
            const target = runs.find(run => run.id === id);
            if (id === 'initial' && update.strategy === 'efficient' && same(shift, registry)) {
              // The original network is known even after its run is pruned.
              reference = runs.find(run => run.id === null)?.plan;
            } else if (target) {
              requireValid(target.strategy === update.strategy && same(shift, target.shift),
                'Inconsistent restore target');
              reference = target.plan;
            } else {
              // A pruned source must precede the oldest retained event. Its
              // assignments are gone, so recheck the saved commitments against
              // the network, baseline and a fresh solve using those commitments.
              requireValid(before && seen.has(id) && data.seen.indexOf(id) < data.seen.indexOf(firstId),
                'Unknown restore target');
              reference = record.plan;
            }
          }
        }
        runs.push(replay(record, shift, update, previous, describeRun, reference));
      }
      if (migrated || storage.needsMigration) save(runs, data.blocked, seen, before);
      return { runs, blocked: data.blocked, seen, before };
    } catch {
      damaged = true;
      return null;
    }
  }

  return {
    save, load,
    clearDamage() { damaged = false; },
    get mode() { return volatile ? 'memory' : storage.mode ?? 'localStorage'; },
    warning(lang) {
      if (damaged) return lang === 'id' ? 'Data tersimpan rusak. Simulasi awal dipulihkan.'
        : 'Damaged saved shift. Restored the original simulation.';
      if (this.mode === 'memory') return lang === 'id' ? 'Penyimpanan tidak tersedia. Perubahan dapat hilang saat dimuat ulang.'
        : 'Storage unavailable. Reloading may lose changes.';
      return '';
    },
  };
}
