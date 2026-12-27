import assert from 'node:assert/strict';
import test from 'node:test';
import { createAgent } from '../docs/core/agent.js';
import { optimize, nearestFirst } from '../docs/core/planner.js';

function memory() {
  return {
    getItem() { return this.value ?? null; },
    setItem(key, value) { this.value = value; },
  };
}
const cancelText = 'Raka, maaf motor mogok. Aku nggak bisa ikut antar.';
const change = (id, available) => ({ id, type: 'driver', target: 'raka', fields: { available } });

test('reload rechecks the saved shift even when new plans cannot be computed', () => {
  const storage = memory();
  const fail = () => { throw new Error('Service unavailable'); };
  const original = createAgent({ storage });
  original.cancel('cancel-raka', 'raka');
  const restored = createAgent({ storage, solver: fail, greedy: fail });
  assert.deepEqual(restored.current, original.current);
  assert.equal(restored.brief('raka'), null);
  assert.equal(restored.warning, '');
  assert.equal(restored.edit(change('attempt', true)), false);
  const blocked = createAgent({ storage, solver: fail, greedy: fail });
  assert.equal(blocked.current, null);
  assert.deepEqual(blocked.history, original.history);
  assert.throws(() => blocked.brief('raka'), /blocked/);
  assert.ok(blocked.undo());
  assert.deepEqual(blocked.current, original.current);
});

test('the oldest retained cancellation keeps its before and after values on reload and undo', () => {
  const storage = memory();
  const agent = createAgent({ storage });
  agent.cancel('cancel-raka', 'raka');
  const cancellation = agent.current;
  for (let i = 0; i < 29; i++) agent.edit(change('later-' + i, false));
  const restored = createAgent({ storage });
  assert.deepEqual(restored.history[0], cancellation);
  for (let i = 0; i < 29; i++) assert.ok(restored.undo());
  assert.deepEqual(createAgent({ storage }).current, cancellation);
  assert.equal(restored.canUndo, false);
  const damaged = JSON.parse(storage.value);
  damaged.context.plan.routes[0].pickup++;
  storage.value = JSON.stringify(damaged);
  assert.match(createAgent({ storage }).warning, /Damaged/);
});

test('preview, discard, confirmation, changes, verified briefs and undo after reload', () => {
  const storage = memory();
  const agent = createAgent({ storage });
  const initial = agent.current;
  const serialized = storage.value;
  agent.review(cancelText);
  agent.discard();
  assert.throws(() => agent.confirm('x'), /No message/);
  const review = agent.review(cancelText);
  review.proposed.target = 'sari';
  assert.deepEqual(agent.current, initial);
  assert.equal(storage.value, serialized);
  assert.ok(agent.confirm('c1'));
  const run = agent.current;
  assert.equal(run.plan.matched, 148);
  assert.equal(run.surviving, 88);
  assert.equal(run.recovered, 60);
  assert.equal(run.changes.length, 2);
  assert.equal(agent.brief('raka'), null);
  assert.match(agent.brief('bimo'), /Cikini Café 16:11.*\n.*Dapur Kita 16:25/);
  const reloaded = createAgent({ storage });
  assert.deepEqual(reloaded.current, run);
  assert.ok(reloaded.undo());
  assert.deepEqual(reloaded.current, initial);
  assert.equal(createAgent({ storage }).canUndo, false);
});

test('a corrected ambiguous offer is absolute and contains no raw transcript', () => {
  const storage = memory();
  const agent = createAgent({ storage });
  const review = agent.review('Ada 20 atau 30 nasi kotak di Aula TIM sebelum 16.30. <img data-private>');
  assert.equal(review.ready, false);
  assert.throws(() => agent.confirm('unclear'), /correction/);
  assert.equal(agent.current.plan.offered, 148);
  const corrected = { type: 'donor', target: 'tim', fields: { meals: 30, deadline: 990 } };
  agent.confirm('clarified', corrected);
  assert.equal(agent.current.plan.matched, 178);
  assert.deepEqual(agent.current.event.model, review.model);
  assert.equal(storage.value.includes('data-private'), false);
  agent.review('Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.');
  agent.confirm('again');
  assert.equal(agent.current.plan.offered, 178);
});

test('an unrelated message cannot create an event or reuse an earlier review', () => {
  const agent = createAgent({ storage: memory() });
  agent.review(cancelText);
  agent.review('Thanks for the update everyone.');
  assert.throws(() => agent.confirm('x'), /No message/);
  assert.equal(agent.history.length, 1);
  agent.review(cancelText);
  agent.edit(change('separate', true));
  assert.throws(() => agent.confirm('x'), /No message/);
});

test('cancellation, repeated absolute edit, second cancellation, and restoration', () => {
  const agent = createAgent({ storage: memory() });
  agent.cancel('one', 'raka');
  const replanned = agent.current.plan;
  agent.edit(change('two', false));
  assert.deepEqual(agent.current.plan, replanned);
  assert.equal(agent.current.recovered, null);
  agent.cancel('three', 'bimo');
  assert.equal(agent.current.plan.matched, 88);
  agent.undo();
  agent.review('Raka here. I can drive again.');
  agent.confirm('four');
  assert.ok(agent.brief('raka'));
});

test('invalid edits and duplicate IDs cannot alter history', () => {
  const agent = createAgent({ storage: memory() });
  agent.edit(change('evt', false));
  const runs = agent.history;
  for (const input of [
    change('evt', true), change('new', 'false'), { ...change('new', true), target: 'unknown' },
    { ...change('new', true), fields: { capacity: 501 } },
    { ...change('new', true), fields: { meals: 30 } },
    { id: 'new', type: 'donor', target: 'tim', fields: { deadline: 959 } },
    { id: 'new', type: 'receiver', target: 'dapur', fields: { capacity: -1 } },
  ]) assert.throws(() => agent.edit(input));
  assert.deepEqual(agent.history, runs);
});

test('history cap, duplicate protection after pruning, undo and reset persist', () => {
  const storage = memory();
  const agent = createAgent({ storage });
  for (let i = 0; i < 31; i++) agent.edit(change('edit-' + i, i % 2 === 0));
  assert.equal(agent.history.length, 30);
  const reloaded = createAgent({ storage });
  assert.equal(reloaded.history.length, 30);
  assert.throws(() => reloaded.edit(change('edit-0', false)), /Duplicate/);
  reloaded.undo();
  assert.deepEqual(reloaded.current, agent.history.at(-2));
  reloaded.reset();
  assert.equal(createAgent({ storage }).history.length, 1);
  assert.equal(reloaded.canUndo, false);
});

test('forged routes and corrupt or unsupported snapshots trigger a safe reset', () => {
  const storage = memory();
  createAgent({ storage }).cancel('evt', 'raka');
  const forged = JSON.parse(storage.value);
  forged.runs[1].plan.routes[0].delivery++;
  const swapped = JSON.parse(storage.value);
  swapped.runs[0].plan = swapped.runs[0].baseline;
  for (const value of ['{', '{"version":99}', JSON.stringify(forged), JSON.stringify(swapped)]) {
    storage.value = value;
    const agent = createAgent({ storage });
    assert.match(agent.warning, /Damaged/);
    assert.equal(agent.canUndo, false);
    assert.ok(agent.brief('raka'));
  }
});

test('storage access and quota failures leave a working in-memory plan', () => {
  const denied = () => { throw new Error('Storage denied'); };
  const agent = createAgent({ storage: { getItem: denied, setItem: denied } });
  agent.edit(change('first', false));
  assert.equal(agent.brief('raka'), null);
  assert.match(agent.warning, /Reloading/);
  assert.ok(agent.undo());
  assert.ok(agent.brief('raka'));
});

test('throwing or corrupt search uses only a verified labeled fallback', () => {
  for (const solver of [() => { throw new Error('failed'); }, () => null,
    shift => ({ ...optimize(shift), matched: 200 })]) {
    const storage = memory();
    const agent = createAgent({ storage, solver });
    assert.equal(agent.current.label, 'Fallback plan');
    assert.equal(agent.current.advantage, null);
    assert.equal(agent.current.plan.matched, 120);
    assert.deepEqual(createAgent({ storage }).current, agent.current);
  }
});

test('invalid baseline blocks stale dispatch until undo even after reload', () => {
  const storage = memory();
  let fail = false;
  const corrupt = policy => shift => {
    const plan = policy(shift);
    if (fail) plan.routes[0].meals++;
    return plan;
  };
  const agent = createAgent({ storage, solver: corrupt(optimize), greedy: corrupt(nearestFirst) });
  fail = true;
  assert.equal(agent.edit(change('blocked', false)), false);
  for (const instance of [agent, createAgent({ storage })]) {
    assert.equal(instance.current, null);
    assert.match(instance.warning, /blocked/);
    assert.equal(instance.history.length, 1);
    assert.throws(() => instance.brief('raka'), /blocked/);
    assert.ok(instance.undo());
    assert.ok(instance.brief('raka'));
  }
});
