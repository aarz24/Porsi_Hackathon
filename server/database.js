import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { accountSchema, createAccounts } from './accounts.js';
import { activitySchema, createActivity } from './activity.js';

// The serialized journal is the replay source. Its relational projection is
// replaced in the same transaction, including when undo or reset drops runs.
const migrations = [`
  CREATE TABLE shifts (
    sequence INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    revision INTEGER NOT NULL CHECK(revision > 0),
    updated_at TEXT NOT NULL,
    blocked INTEGER NOT NULL CHECK(blocked IN (0, 1)),
    journal TEXT NOT NULL CHECK(json_valid(journal))
  ) STRICT;

  CREATE TABLE drivers (
    shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    available INTEGER NOT NULL CHECK(available IN (0, 1)),
    capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 500),
    ready_at INTEGER NOT NULL CHECK(ready_at BETWEEN 960 AND 1439),
    PRIMARY KEY (shift_id, id)
  ) STRICT;

  CREATE TABLE pickups (
    shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0, 1)),
    meals INTEGER NOT NULL CHECK(meals BETWEEN 1 AND 500),
    deadline INTEGER NOT NULL CHECK(deadline BETWEEN 960 AND 1439),
    PRIMARY KEY (shift_id, id)
  ) STRICT;

  CREATE TABLE receivers (
    shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    name TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0, 1)),
    capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 500),
    deadline INTEGER NOT NULL CHECK(deadline BETWEEN 960 AND 1439),
    PRIMARY KEY (shift_id, id)
  ) STRICT;

  CREATE TABLE runs (
    shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
    run_no INTEGER NOT NULL CHECK(run_no > 0),
    event_id TEXT,
    source TEXT NOT NULL,
    strategy TEXT NOT NULL,
    restored_from TEXT,
    offered INTEGER NOT NULL CHECK(offered >= 0),
    matched INTEGER NOT NULL CHECK(matched BETWEEN 0 AND offered),
    minutes INTEGER NOT NULL CHECK(minutes >= 0),
    baseline_matched INTEGER NOT NULL CHECK(baseline_matched BETWEEN 0 AND offered),
    fallback INTEGER NOT NULL CHECK(fallback IN (0, 1)),
    PRIMARY KEY (shift_id, run_no),
    UNIQUE (shift_id, event_id)
  ) STRICT;

  CREATE TABLE events (
    shift_id TEXT NOT NULL,
    run_no INTEGER NOT NULL,
    position INTEGER NOT NULL CHECK(position > 0),
    type TEXT NOT NULL CHECK(type IN ('driver','donor','receiver')),
    target_id TEXT NOT NULL,
    available INTEGER CHECK(available IN (0, 1)),
    ready_at INTEGER CHECK(ready_at BETWEEN 960 AND 1439),
    capacity INTEGER CHECK(capacity BETWEEN 1 AND 500),
    active INTEGER CHECK(active IN (0, 1)),
    meals INTEGER CHECK(meals BETWEEN 1 AND 500),
    deadline INTEGER CHECK(deadline BETWEEN 960 AND 1439),
    model_label TEXT,
    model_margin REAL CHECK(model_margin >= 0),
    PRIMARY KEY (shift_id, run_no, position),
    FOREIGN KEY (shift_id, run_no) REFERENCES runs(shift_id, run_no) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE assignments (
    shift_id TEXT NOT NULL,
    run_no INTEGER NOT NULL,
    driver_id TEXT NOT NULL,
    pickup_id TEXT NOT NULL,
    receiver_id TEXT NOT NULL,
    meals INTEGER NOT NULL CHECK(meals BETWEEN 1 AND 500),
    pickup_at INTEGER NOT NULL CHECK(pickup_at BETWEEN 960 AND 1439),
    delivery_at INTEGER NOT NULL CHECK(delivery_at BETWEEN pickup_at AND 1439),
    duration INTEGER NOT NULL CHECK(duration >= 0),
    PRIMARY KEY (shift_id, run_no, driver_id),
    UNIQUE (shift_id, run_no, pickup_id),
    FOREIGN KEY (shift_id, run_no) REFERENCES runs(shift_id, run_no) ON DELETE CASCADE,
    FOREIGN KEY (shift_id, driver_id) REFERENCES drivers(shift_id, id),
    FOREIGN KEY (shift_id, pickup_id) REFERENCES pickups(shift_id, id),
    FOREIGN KEY (shift_id, receiver_id) REFERENCES receivers(shift_id, id)
  ) STRICT;

  PRAGMA user_version = 1;
`, accountSchema + '\n' + activitySchema + '\nPRAGMA user_version = 2;'];

function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function migrate(db) {
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  transaction(db, () => {
    const { user_version: version } = db.prepare('PRAGMA user_version').get();
    if (version < 0 || version > migrations.length) throw new Error('Unsupported Porsi database version');
    for (const migration of migrations.slice(version)) db.exec(migration);
  });
}

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function repository(db) {
  const activity = createActivity(db);
  const read = db.prepare('SELECT id, name, revision, updated_at AS updatedAt, journal FROM shifts WHERE id = ?');
  const summaries = db.prepare(`
    SELECT s.id, s.name, s.revision, s.updated_at AS updatedAt, r.matched, r.offered, s.blocked
    FROM shifts s JOIN runs r ON r.shift_id = s.id
      AND r.run_no = (SELECT MAX(run_no) FROM runs WHERE shift_id = s.id)
    ORDER BY s.sequence`);
  const insert = db.prepare(`
    INSERT INTO shifts (id, name, revision, updated_at, blocked, journal)
    VALUES (?, ?, 1, ?, ?, ?)`);
  const replace = db.prepare(`
    UPDATE shifts SET revision = revision + 1, updated_at = ?, blocked = ?, journal = ?
    WHERE id = ?`);
  const clear = [
    db.prepare('DELETE FROM runs WHERE shift_id = ?'),
    db.prepare('DELETE FROM drivers WHERE shift_id = ?'),
    db.prepare('DELETE FROM pickups WHERE shift_id = ?'),
    db.prepare('DELETE FROM receivers WHERE shift_id = ?'),
  ];
  const driver = db.prepare('INSERT INTO drivers VALUES (?, ?, ?, ?, ?, ?)');
  const pickup = db.prepare('INSERT INTO pickups VALUES (?, ?, ?, ?, ?, ?)');
  const receiver = db.prepare('INSERT INTO receivers VALUES (?, ?, ?, ?, ?, ?)');
  const run = db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const event = db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const assignment = db.prepare('INSERT INTO assignments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');

  function project(id, history) {
    // Retained history is bounded. A complete refresh also handles pruning
    // the first run, which renumbers every subsequent run in the UI.
    const network = history.at(-1).shift;
    for (const d of network.drivers) driver.run(id, d.id, d.name, Number(d.available), d.capacity, d.readyAt);
    for (const p of network.donors) pickup.run(id, p.id, p.name, Number(p.active), p.meals, p.deadline);
    for (const r of network.receivers) receiver.run(id, r.id, r.name, Number(r.active), r.capacity, r.deadline);
    for (const [index, entry] of history.entries()) {
      const n = index + 1;
      const { plan, baseline, events } = entry;
      run.run(id, n, entry.id, entry.source, entry.strategy, entry.restoredFrom,
        plan.offered, plan.matched, plan.minutes, baseline.matched, Number(entry.fallback));
      for (const [i, { type, target, fields, model }] of events.entries()) {
        event.run(id, n, i + 1, type, target,
          fields.available == null ? null : Number(fields.available), fields.readyAt ?? null,
          fields.capacity ?? null, fields.active == null ? null : Number(fields.active),
          fields.meals ?? null, fields.deadline ?? null, model?.label ?? null, model?.margin ?? null);
      }
      for (const route of plan.routes) {
        assignment.run(id, n, route.driverId, route.donorId, route.receiverId, route.meals,
          route.pickup, route.delivery, route.duration);
      }
    }
  }

  function get(id) {
    const shift = typeof id === 'string' && read.get(id);
    if (!shift) throw failure(404, 'Shift not found');
    return { ...shift };
  }

  function create(name, state, username = null) {
    const title = typeof name === 'string' ? name.trim() : '';
    if (!title || [...title].length > 60 || /[\u0000-\u001f\u007f]/u.test(title) || !title.isWellFormed()) {
      throw failure(400, 'Enter a shift name of 1–60 characters');
    }
    return transaction(db, () => {
      const id = randomUUID();
      insert.run(id, title, new Date().toISOString(), Number(state.blocked), state.journal);
      project(id, state.history);
      const row = get(id);
      activity.record(id, row.revision, 'create', username, row.updatedAt);
      return row;
    });
  }

  function update(id, expectedRevision, transform, action = 'edit', username = null) {
    // Acquire the write lock before reading the revision. A stale client
    // never runs its transform, even through a second database connection.
    return transaction(db, () => {
      const old = get(id);
      if (old.revision !== expectedRevision) throw failure(409, 'Shift has changed');
      const state = transform(old.journal);
      replace.run(new Date().toISOString(), Number(state.blocked), state.journal, id);
      for (const statement of clear) statement.run(id);
      project(id, state.history);
      const row = get(id);
      activity.record(id, row.revision, action, username, row.updatedAt);
      return row;
    });
  }

  return {
    accounts: createAccounts(db),
    activity: id => activity.list(id),
    close: () => db.close(),
    list: () => summaries.all().map(row => ({ ...row, blocked: Boolean(row.blocked) })),
    get, create, update,
  };
}

export function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  try {
    migrate(db);
    return repository(db);
  } catch (error) {
    db.close();
    throw error;
  }
}
