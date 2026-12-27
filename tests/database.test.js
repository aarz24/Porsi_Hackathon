import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createAgent } from '../docs/core/agent.js';
import { openDatabase } from '../server/database.js';

function temporaryFile(t) {
  const path = join(tmpdir(), 'porsi-' + randomUUID() + '.sqlite');
  t.after(() => {
    for (const suffix of ['', '-wal', '-shm']) rmSync(path + suffix, { force: true });
  });
  return path;
}

function state(journal, change = () => {}) {
  const storage = {
    getItem: () => journal,
    setItem(key, value) { journal = value; },
  };
  const agent = createAgent({ storage });
  assert.equal(agent.warning, '');
  change(agent);
  return { journal, history: agent.history, blocked: !agent.current };
}

test('named SQLite shifts survive closing the last connection and remain independent', t => {
  const file = temporaryFile(t);
  const first = openDatabase(file);
  let shift, other, updated;
  try {
    assert.deepEqual(first.list(), []);
    shift = first.create('  Cikini Café  ', state());
    other = first.create("Dewi's pickup", state());
    assert.notEqual(shift.id, other.id);
    assert.equal(shift.name, 'Cikini Café');
    assert.equal(shift.revision, 1);
    assert.equal(new Date(shift.updatedAt).toISOString(), shift.updatedAt);
    updated = first.update(shift.id, 1, journal => state(journal, agent => {
      agent.cancel('one', 'raka');
      agent.cancel('two', 'bimo');
    }));
  } finally { first.close(); }
  const reopened = openDatabase(file);
  try {
    assert.deepEqual(reopened.get(shift.id), updated);
    assert.deepEqual(reopened.get(other.id), other);
    const summary = ({ id, name, revision, updatedAt }, matched) =>
      ({ id, name, revision, updatedAt, matched, offered: 148, blocked: false });
    assert.deepEqual(reopened.list(), [summary(updated, 88), summary(other, 148)]);
    const restored = reopened.update(shift.id, updated.revision, journal => state(journal, agent => agent.undo()));
    assert.equal(restored.revision, 3);
    assert.equal(reopened.list()[0].matched, 148);
    assert.equal(reopened.get(other.id).journal, other.journal);
  } finally { reopened.close(); }
});

test('v1 databases migrate without losing or inventing shift history', t => {
  const file = temporaryFile(t);
  const first = openDatabase(file);
  const saved = first.create('Before teams', state(undefined, a=>a.cancel('one','raka')));
  first.close();
  // Recreate the previous schema in this disposable fixture.
  const old = new DatabaseSync(file);
  old.exec('DROP TABLE auth_invites; DROP TABLE auth_sessions; DROP TABLE auth_users; DROP TABLE shift_activity; PRAGMA user_version = 1');
  old.close();
  const migrated = openDatabase(file);
  try {
    assert.deepEqual(migrated.get(saved.id),saved);
    assert.equal(migrated.accounts.enabled(),false);
    assert.deepEqual(migrated.activity(saved.id),[]);
    migrated.update(saved.id,1,journal=>state(journal,a=>a.undo()),'undo');
    assert.equal(migrated.activity(saved.id)[0].action,'undo');
  } finally { migrated.close(); }
});

test('stale revisions are rejected before applying an edit through another connection', t => {
  const file = temporaryFile(t);
  const a = openDatabase(file);
  const b = openDatabase(file);
  try {
    const initial = a.create('Jakarta', state());
    const snapshot = b.get(initial.id);
    const committed = a.update(initial.id, initial.revision, journal =>
      state(journal, agent => agent.cancel('first', 'raka')));
    let called = false;
    assert.throws(() => b.update(snapshot.id, snapshot.revision, () => { called = true; }), { status: 409 });
    assert.equal(called, false);
    assert.deepEqual(b.get(initial.id), committed);
    b.update(initial.id, committed.revision, journal => state(journal, agent => agent.cancel('second', 'bimo')));
    assert.equal(a.list()[0].matched, 88);
  } finally { a.close(); b.close(); }
});

test('invalid names and missing shifts are rejected, while SQL punctuation stays literal', () => {
  const db = openDatabase(':memory:');
  try {
    for (const value of [null, 4, '', ' \n ', 'a'.repeat(61), 'A\0B', 'a\nb', '\ud800']) {
      assert.throws(() => db.create(value, state()), { status: 400 });
    }
    const name = "Meal '); DROP TABLE shifts; --";
    const shift = db.create(name, state());
    assert.equal(db.get(shift.id).name, name);
    assert.throws(() => db.get("' OR 1=1 --"), { status: 404 });
    assert.throws(() => db.update('nonexistent', 1, () => state()), { status: 404 });
    assert.equal(db.create('🍚'.repeat(60), state()).name.length, 120);
    assert.equal(db.list().length, 2);
  } finally { db.close(); }
});

test('network, history, confirmed fields and selected routes are relational and consistent', t => {
  const file = temporaryFile(t);
  const db = openDatabase(file);
  const sql = new DatabaseSync(file, { readOnly: true });
  try {
    const initial = db.create('Sif Jakarta', state());
    const updated = db.update(initial.id, 1, journal => state(journal, agent => {
      const reviews = agent.reviewBatch([
        'Raka, maaf motor mogok. Aku nggak bisa ikut antar.',
        'Masih ada 30 nasi kotak di Aula TIM. Bisa diambil sebelum 16.30.',
      ]);
      assert.ok(reviews.every(review => review.ready));
      agent.confirmBatch('batch');
    }));
    assert.equal(updated.journal.includes('motor mogok'), false);
    assert.equal(sql.prepare('PRAGMA user_version').get().user_version, 2);
    assert.equal(sql.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(sql.prepare("SELECT available FROM drivers WHERE id='raka'").get().available, 0);
    assert.equal(sql.prepare("SELECT active FROM pickups WHERE id='tim'").get().active, 1);
    assert.equal(sql.prepare('SELECT SUM(capacity) AS total FROM receivers').get().total, 180);
    assert.deepEqual(sql.prepare('SELECT * FROM events ORDER BY position').all()
      .map(e => [e.target_id, e.available, e.meals, e.deadline, e.model_label]),
      [['raka', 0, null, null, 'cancel'], ['tim', null, 30, 990, 'offer']]);
    const rows = sql.prepare(`
      SELECT r.run_no, r.offered, r.matched, SUM(a.meals) AS total
      FROM runs r JOIN assignments a USING(shift_id, run_no)
      GROUP BY r.shift_id, r.run_no ORDER BY r.run_no`).all();
    assert.deepEqual(rows.map(r => [r.run_no, r.offered, r.matched, r.total]), [[1,148,148,148], [2,178,148,148]]);
    db.update(initial.id, 2, journal => state(journal, agent => agent.reset()));
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM events').get().n, 0);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 1);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM assignments').get().n, 3);
    assert.equal(sql.prepare("SELECT available FROM drivers WHERE id='raka'").get().available, 1);
  } finally { sql.close(); db.close(); }
});

test('a failed mutation or projection rolls back both the journal and all child rows', t => {
  const file = temporaryFile(t);
  const db = openDatabase(file);
  const sql = new DatabaseSync(file, { readOnly: true });
  try {
    const saved = db.create('Morning', state());
    assert.throws(() => db.update(saved.id, 1, () => { throw Error('Edit failed'); }), /Edit failed/);
    const malformed = state(saved.journal, a => a.cancel('first', 'raka'));
    malformed.history.at(-1).plan.routes[0].driverId = 'missing';
    assert.throws(() => db.update(saved.id, 1, () => malformed), /FOREIGN KEY/);
    assert.throws(() => db.create('Broken', malformed), /FOREIGN KEY/);
    assert.deepEqual(db.get(saved.id), saved);
    assert.equal(db.list().length, 1);
    assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM assignments').get().n, 3);
    assert.equal(sql.prepare("SELECT available FROM drivers WHERE id='raka'").get().available, 1);
    assert.equal(db.update(saved.id, 1, journal => state(journal)).revision, 2);
  } finally { sql.close(); db.close(); }
});

test('projection follows the bounded journal after history pruning', t => {
  const file = temporaryFile(t);
  const db = openDatabase(file);
  const sql = new DatabaseSync(file, { readOnly: true });
  try {
    const created = db.create('Long run', state(undefined, agent => {
      for (let i = 1; i <= 32; i++) {
        agent.edit({ id: 'edit' + i, type: 'driver', target: 'sari', fields: { capacity: 40 + i } });
      }
    }));
    const rows = sql.prepare('SELECT * FROM runs ORDER BY run_no').all();
    assert.equal(rows.length, 30);
    assert.equal(rows[0].event_id, 'edit3');
    assert.equal(rows.at(-1).run_no, 30);
    assert.equal(rows.at(-1).event_id, 'edit32');
    assert.equal(state(created.journal).history.length, 30);
  } finally { sql.close(); db.close(); }
});

test('reopening preserves damaged journal data and rejects unknown schema versions', t => {
  const file = temporaryFile(t);
  const first = openDatabase(file);
  let saved;
  try { saved = first.create('Test', state()); }
  finally { first.close(); }
  const raw = new DatabaseSync(file);
  try { raw.prepare('UPDATE shifts SET journal = ? WHERE id = ?').run('{}', saved.id); }
  finally { raw.close(); }
  const reopened = openDatabase(file);
  try { assert.equal(reopened.get(saved.id).journal, '{}'); }
  finally { reopened.close(); }
  const future = new DatabaseSync(file);
  try { future.exec('PRAGMA user_version = 999'); }
  finally { future.close(); }
  assert.throws(() => openDatabase(file), /Unsupported Porsi database version/);
  const check = new DatabaseSync(file, { readOnly: true });
  try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 999); }
  finally { check.close(); }
});
