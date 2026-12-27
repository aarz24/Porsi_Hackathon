import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgent, openAgent } from '../docs/core/agent.js';
import { nearestFirst, optimize } from '../docs/core/planner.js';
import { conflicts, journalKey } from '../docs/core/state.js';

const cancellation = 'Raka, maaf motor mogok. Aku nggak bisa ikut antar.';
const available = 'Raka here. I can drive again.';
const donation = 'Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.';
const driver = (target, fields) => ({ type: 'driver', target, fields });
const delay = readyAt => driver('bimo', { readyAt });
const cancel = driver('raka', { available: false });
const tighterPickup = { type: 'donor', target: 'menteng', fields: { deadline: 969 } };

function store() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
    read() { return JSON.parse(this.getItem(journalKey)); },
    write(record) { this.setItem(journalKey, JSON.stringify(record)); },
  };
}

function legacySnapshot(storage) {
  const old = storage.read();
  old.version = 1;
  for (const run of old.runs) {
    run.network.driver.forEach(row => row.pop());
    run.event = run.events[0] ?? null;
    for (const key of ['events', 'source', 'id', 'strategy', 'restoredFrom']) delete run[key];
  }
  if (old.context) old.context.network.driver.forEach(row => row.pop());
  return old;
}

test('a mixed disruption applies once, uses real departure times and undoes together', () => {
  const storage = store();
  const agent = createAgent({ storage });
  const before = agent.current;
  assert.ok(agent.applyBatch('combined', [cancel, delay(970)], 'efficient'));
  const run = agent.current;
  assert.equal(run.plan.matched, 136);
  assert.equal(run.events.length, 2);
  assert.equal(run.source, 'simulation');
  assert.equal(run.surviving, null);
  assert.equal(run.recovered, null);
  assert.equal(agent.history.length, 2);
  assert.match(agent.brief('bimo'), /Depart at 16:10.*\n.*Senen Market 16:13/);
  assert.match(agent.brief('bimo', 'id'), /Berangkat pukul 16:10.*\nAmbil di Senen Market 16:13/);
  assert.equal(agent.brief('raka'), null);
  const reloaded = createAgent({ storage });
  assert.deepEqual(reloaded.current, run);
  assert.ok(reloaded.undo());
  assert.deepEqual(reloaded.current, before);
  assert.throws(() => reloaded.cancel('combined', 'sari'), /Duplicate event ID/);
});

test('driver readiness accepts whole minutes within the shift and rejects other values', () => {
  const agent = createAgent({ storage: store() });
  for (const invalid of [959, 1440, -1, NaN, 970.5, '970', null]) {
    assert.throws(() => agent.applyBatch('delay', [cancel, delay(invalid)]), /readyAt/);
  }
  assert.equal(agent.history.length, 1);
  agent.applyBatch('late', [delay(1439)]);
  assert.equal(agent.brief('bimo'), null);
  agent.applyBatch('ontime', [delay(960)]);
  assert.ok(agent.brief('bimo'));
});

test('strategy changes work without a network edit and survive refresh', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.applyBatch('tight', [tighterPickup]);
  assert.equal(agent.current.plan.minutes, 56);
  agent.applyBatch('slack', [], 'resilient');
  const resilient = agent.current;
  assert.equal(resilient.source, 'strategy');
  assert.equal(resilient.event, null);
  assert.equal(resilient.plan.matched, 148);
  assert.equal(resilient.plan.minutes, 63);
  agent.applyBatch('lock', [], 'stable');
  assert.deepEqual(agent.current.plan.routes, resilient.plan.routes);
  const copy = createAgent({ storage });
  assert.deepEqual(copy.history, agent.history);
  copy.edit({ id: 'network', ...delay(961) });
  assert.equal(copy.current.strategy, 'stable');
  copy.reset();
  assert.equal(copy.current.strategy, 'efficient');
});

test('strategy-only changes reject malformed IDs, missing or unknown policies', () => {
  const agent = createAgent({ storage: store() });
  assert.throws(() => agent.applyBatch('../x', [], 'stable'), /Invalid event ID/);
  assert.throws(() => agent.applyBatch('empty', []), /No changes/);
  assert.throws(() => agent.applyBatch('bad', [cancel], 'quickest'), /strategy/);
  assert.equal(agent.history.length, 1);
});

test('replay is detached, and restoration creates an independently undoable event', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.applyBatch('earlier', [tighterPickup], 'resilient');
  agent.applyBatch('keep', [], 'stable');
  const saved = agent.current;
  agent.applyBatch('change', [cancel, delay(970)], 'efficient');
  const newer = agent.current;
  const snapshot = agent.replay(2);
  snapshot.shift.drivers[0].capacity = 1;
  snapshot.plan.routes.length = 0;
  assert.deepEqual(agent.current, newer);
  assert.deepEqual(agent.replay(2), saved);
  assert.equal(agent.brief('raka'), null);
  assert.ok(agent.restore('restored', 2));
  assert.equal(agent.history.length, 5);
  assert.equal(agent.current.strategy, 'stable');
  assert.equal(agent.current.restoredFrom, 'keep');
  assert.equal(agent.current.source, 'restore');
  assert.deepEqual(agent.current.shift, saved.shift);
  assert.deepEqual(agent.current.plan.routes, saved.plan.routes);
  const reloaded = createAgent({ storage });
  assert.deepEqual(reloaded.history, agent.history);
  assert.ok(reloaded.undo());
  assert.deepEqual(reloaded.current, newer);
  reloaded.restore('original', 0);
  assert.equal(reloaded.current.restoredFrom, 'initial');
  assert.deepEqual(reloaded.current.shift, reloaded.replay(0).shift);
});

test('replay and restore reject invalid or fractional history offsets', () => {
  const agent = createAgent({ storage: store() });
  for (const index of [-1, 0.2, 1, null, '0']) {
    assert.throws(() => agent.replay(index), /Unknown run/);
    assert.throws(() => agent.restore('restore', index), /Unknown run/);
  }
  assert.equal(agent.history.length, 1);
});

test('a restored Stable plan is rechecked against its saved target, not its own assignments', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.applyBatch('robust', [tighterPickup], 'resilient');
  agent.applyBatch('keep', [], 'stable');
  agent.applyBatch('fast', [], 'efficient');
  agent.restore('restored', 2);
  agent.applyBatch('later', [], 'stable');
  const good = storage.read();
  assert.equal(good.runs[3].plan.minutes, 56);
  assert.equal(good.runs[4].plan.minutes, 63);
  assert.deepEqual(createAgent({ storage }).history, agent.history);
  for (const mutate of [
    runs => { runs[4].plan = runs[3].plan; }, // Feasible, but drops the saved commitments.
    runs => { runs[4].restoredFrom = 'fast'; },
    runs => { runs[4].restoredFrom = 'restored'; },
    runs => { runs[4].restoredFrom = 'later'; },
    runs => { runs[4].restoredFrom = 'initial'; },
  ]) {
    const bad = structuredClone(good);
    mutate(bad.runs);
    storage.write(bad);
    assert.match(createAgent({ storage }).warning, /Damaged/);
  }
});

test('a pruned Stable restoration survives until its comparison context goes missing', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.applyBatch('robust', [tighterPickup], 'resilient');
  agent.applyBatch('keep', [], 'stable');
  agent.applyBatch('fast', [], 'efficient');
  agent.restore('restored', 2);
  for (let i = 0; i < 29; i++) agent.applyBatch('next-' + i, [], 'efficient');
  assert.equal(agent.history.length, 30);
  assert.equal(agent.history[0].restoredFrom, 'keep');
  assert.equal(agent.history[0].plan.minutes, 63);
  assert.deepEqual(createAgent({ storage }).history, agent.history);
  const bad = storage.read();
  bad.context = null;
  storage.write(bad);
  assert.match(createAgent({ storage }).warning, /Damaged/);
});

test('a damage warning survives initial recovery and clears after a successful action', () => {
  for (const action of [agent => agent.reset(), agent => agent.cancel('skip', 'raka')]) {
    const storage = store();
    storage.setItem(journalKey, 'broken');
    const agent = createAgent({ storage });
    assert.match(agent.warning, /Damaged/);
    agent.review(cancellation);
    assert.match(agent.getWarning('id'), /rusak/);
    action(agent);
    assert.equal(agent.warning, '');
    assert.equal(agent.getWarning('id'), '');
    assert.deepEqual(createAgent({ storage }).history, agent.history);
  }
});

test('batch review is a preview, while confirmation runs the planner exactly once', () => {
  const storage = store();
  let calls = 0;
  const agent = createAgent({ storage, solver(shift, options) { calls++; return optimize(shift, options); } });
  const prev = storage.getItem(journalKey);
  const proposals = agent.reviewBatch([cancellation, donation]);
  assert.equal(storage.getItem(journalKey), prev);
  assert.equal(calls, 1);
  proposals[0].proposed.target = 'sari';
  agent.confirmBatch('inbox');
  const run = agent.current;
  assert.equal(calls, 2);
  assert.equal(run.events.length, 2);
  assert.equal(run.source, 'message');
  assert.equal(run.events[0].target, 'raka');
  assert.equal(run.events[1].target, 'tim');
  assert.equal(run.plan.offered, 178);
  assert.equal(agent.brief('raka'), null);
  for (const text of [cancellation, donation]) assert.equal(storage.getItem(journalKey).includes(text), false);
  assert.equal(agent.history.length, 2);
  assert.throws(() => agent.confirmBatch('again'), /No message/);
  agent.undo();
  assert.equal(agent.current.plan.offered, 148);
  assert.ok(agent.brief('raka'));
});

test('contradictory messages flag both rows and cannot silently overwrite fields', () => {
  const agent = createAgent({ storage: store() });
  const [first, second] = agent.reviewBatch([cancellation, available]);
  assert.deepEqual(first.conflicts, [{ index: 1, field: 'available' }]);
  assert.deepEqual(second.conflicts, [{ index: 0, field: 'available' }]);
  assert.throws(() => agent.confirmBatch('conflict'), /Conflicting/);
  assert.equal(agent.history.length, 1);
  assert.ok(agent.confirmBatch('resolved', [undefined, null]));
  assert.equal(agent.current.events.length, 1);
  assert.equal(agent.brief('raka'), null);
});

test('skipped rows retain original positions and identical assignments are idempotent', () => {
  assert.deepEqual(conflicts([delay(970), null, delay(965)]), [
    [{ index: 2, field: 'readyAt' }], [], [{ index: 0, field: 'readyAt' }],
  ]);
  const agent = createAgent({ storage: store() });
  agent.reviewBatch([donation, donation, 'Thanks for the update everyone.']);
  assert.throws(() => agent.confirmBatch('bad'), /No message/);
  agent.confirmBatch('accepted', [undefined, undefined, null]);
  assert.equal(agent.current.plan.offered, 178);
  assert.equal(agent.history.length, 2);
});

test('a correction can introduce conflicts and must be checked before any edits', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.reviewBatch([donation, cancellation]);
  const snapshot = storage.getItem(journalKey);
  assert.throws(() => agent.confirmBatch('bad', [delay(970), delay(971)]), /Conflicting/);
  assert.throws(() => agent.confirmBatch('bad', [delay(970), delay(1712)]), /readyAt/);
  assert.throws(() => agent.confirmBatch('bad', [null, null]), /No changes/);
  assert.throws(() => agent.confirmBatch('bad', [cancel]), /decision/);
  assert.equal(storage.getItem(journalKey), snapshot);
  agent.confirmBatch('corrected', [delay(970), cancel]);
  assert.equal(agent.current.plan.matched, 136);
});

test('batch size is bounded and invalid intake cannot accidentally retain pending updates', () => {
  const agent = createAgent({ storage: store() });
  for (const invalid of [[], Array(6).fill(cancellation), [cancellation, '  '], null]) {
    agent.review(cancellation);
    assert.throws(() => agent.reviewBatch(invalid));
    assert.throws(() => agent.confirm('stale'), /No message/);
  }
  agent.reviewBatch(Array(5).fill(cancellation));
  assert.throws(() => agent.confirm('one'), /No message/);
  agent.confirmBatch('five');
  assert.equal(agent.current.events.length, 5);
  assert.equal(agent.current.surviving, 88);
});

test('edits, strategy changes, restore, undo and reset each invalidate message previews', () => {
  const agent = createAgent({ storage: store() });
  for (const action of [
    () => agent.edit({ id: 'edit', ...delay(964) }),
    () => agent.applyBatch('strategy', [], 'stable'),
    () => agent.restore('restore', 0),
    () => agent.undo(),
    () => agent.reset(),
  ]) {
    agent.reviewBatch([cancellation, donation]);
    action();
    assert.throws(() => agent.confirmBatch('stale'), /No message/);
  }
});

test('failed verification blocks all batch changes, restoration and old briefs', () => {
  const storage = store();
  let broken = false;
  const agent = createAgent({ storage, greedy: shift => broken ? null : nearestFirst(shift) });
  const start = agent.current;
  agent.reviewBatch([cancellation, donation]);
  broken = true;
  assert.equal(agent.confirmBatch('rejected'), false);
  assert.equal(agent.current, null);
  assert.deepEqual(agent.history, [start]);
  assert.throws(() => agent.restore('restore', 0), /Undo/);
  assert.throws(() => agent.brief('raka', 'id'), /blocked/);
  assert.match(agent.getWarning('id'), /diblokir/);
  const reloaded = createAgent({ storage });
  assert.equal(reloaded.current, null);
  reloaded.undo();
  assert.deepEqual(reloaded.current, start);
});

test('v1 journal migration preserves edits, cancellations, order, undo and used IDs', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.cancel('missing', 'raka');
  agent.review(donation);
  agent.confirm('offer');
  storage.write(legacySnapshot(storage));
  const migrated = createAgent({ storage });
  assert.equal(migrated.warning, '');
  assert.equal(storage.read().version, 2);
  assert.deepEqual(migrated.history, agent.history);
  assert.ok(migrated.current.shift.drivers.every(d => d.readyAt === 960));
  migrated.undo();
  assert.throws(() => migrated.cancel('offer', 'bimo'), /Duplicate/);
  assert.equal(migrated.brief('raka'), null);
  assert.deepEqual(createAgent({ storage }).current, agent.replay(1));
});

test('v1 migration retains pruned comparison context and duplicate protection', () => {
  const storage = store();
  const agent = createAgent({ storage });
  for (let i = 0; i < 36; i++) agent.edit({ id: 'edit-' + i, ...driver('raka', { available: i % 2 === 1 }) });
  storage.write(legacySnapshot(storage));
  const migrated = createAgent({ storage });
  assert.equal(migrated.history.length, 30);
  assert.deepEqual(migrated.history, agent.history);
  assert.throws(() => migrated.edit({ id: 'edit-1', ...cancel }), /Duplicate/);
});

test('v1 or v2 journal corruption is detected before dispatch can use the data', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.cancel('missing', 'raka');
  const good = storage.read();
  for (const mutate of [
    data => { data.runs[1].strategy = 'unknown'; },
    data => { data.runs[1].events[0].fields.available = true; },
    data => { data.runs[1].events[0].fields.readyAt = 966; },
    data => { data.runs[1].network.driver[1][2] = 1500; },
    data => { data.runs[1].events[0].raw = 'untrusted'; },
    data => { data.runs[1].baseline.matched++; },
  ]) {
    const bad = structuredClone(good);
    mutate(bad);
    storage.write(bad);
    const reset = createAgent({ storage });
    assert.match(reset.getWarning('id'), /rusak/);
    assert.equal(reset.history.length, 1);
  }
  storage.write(good);
  const legacy = legacySnapshot(storage);
  legacy.runs[1].network.driver[0].pop();
  storage.write(legacy);
  assert.match(createAgent({ storage }).warning, /Damaged/);
});

test('pruning with stable and restored plans preserves exact results across reloads', () => {
  const storage = store();
  const agent = createAgent({ storage });
  agent.applyBatch('early', [tighterPickup], 'resilient');
  agent.applyBatch('keep', [], 'stable');
  for (let i = 0; i < 42; i++) {
    if (i % 7 === 0) agent.restore('restore-' + i, 2);
    else agent.applyBatch('shift-' + i, [delay(960 + i % 15)], ['stable', 'resilient', 'efficient'][i % 3]);
  }
  const restored = createAgent({ storage });
  assert.equal(restored.warning, '');
  assert.deepEqual(restored.history, agent.history);
});

test('IndexedDB unavailability falls back to validated local snapshots, then memory', async () => {
  const storage = store();
  const local = await openAgent({ indexedDB: null, storage });
  assert.equal(local.storageMode, 'localStorage');
  local.cancel('raka', 'raka');
  await local.flush();
  const restored = await openAgent({ indexedDB: null, storage });
  assert.deepEqual(restored.current, local.current);
  const volatile = await openAgent({ indexedDB: null, storage: null });
  assert.equal(volatile.storageMode, 'memory');
  assert.match(volatile.getWarning('id'), /Penyimpanan/);
  volatile.applyBatch('temporary', [cancel, delay(970)], 'resilient');
  assert.equal(volatile.current.plan.matched, 136);
  assert.ok(volatile.undo());
});
