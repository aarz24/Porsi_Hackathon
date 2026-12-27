import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { activitySchema, createActivity } from '../server/activity.js';

const stamp = '2026-12-27T16:00:00.000Z';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE shifts (id TEXT PRIMARY KEY);
    INSERT INTO shifts VALUES ('a'), ('b');
    ${activitySchema}
  `);
  return { db, ...createActivity(db) };
}

test('activity returns only the action, revision, authenticated name and timestamp', t => {
  const { db, record, list } = fixture(t);
  assert.deepEqual(list('a'), []);
  record('a', 1, 'create', null, stamp);
  record('a', 2, 'message', 'admin_1', stamp);
  record('a', 3, 'undo', 'driver.one', stamp);
  assert.deepEqual(list('a'), [
    { revision: 3, action: 'undo', username: 'driver.one', updatedAt: stamp },
    { revision: 2, action: 'message', username: 'admin_1', updatedAt: stamp },
    { revision: 1, action: 'create', username: null, updatedAt: stamp },
  ]);
  assert.throws(() => record('a', 3, 'reset', null, stamp));
  assert.throws(() => record('a', 4, 'a free-text note', null, stamp));
  assert.throws(() => record('a', 4, 'edit', 'not a username', stamp));
  assert.throws(() => record('a', 4, 'edit', null, 'not a timestamp'));
  assert.throws(() => record('missing', 1, 'create', null, stamp));
  assert.equal(list('a').length, 3);
  db.exec("DELETE FROM shifts WHERE id = 'a'");
  assert.deepEqual(list('a'), []);
});

test('the 30-revision cap and reset affect only the selected shift', t => {
  const { db, record, list } = fixture(t);
  record('b', 1, 'create', 'owner', stamp);
  for (let revision = 10; revision < 45; revision++) {
    const action = ['cancel', 'simulate', 'restore', 'edit'][revision % 4];
    record('a', revision, action, 'member-1', stamp);
  }
  assert.deepEqual(list('a').map(row => row.revision), Array.from({length: 30}, (_, i) => 44 - i));
  assert.equal(db.prepare('SELECT count(*) AS n FROM shift_activity').get().n, 31);
  const previous = list('a');
  db.exec('BEGIN IMMEDIATE');
  record('a', 45, 'reset', 'owner', stamp);
  assert.deepEqual(list('a').map(row => row.action), ['reset']);
  db.exec('ROLLBACK');
  assert.deepEqual(list('a'), previous);
  record('a', 45, 'reset', 'owner', stamp);
  assert.deepEqual(list('a'), [{ revision: 45, action: 'reset', username: 'owner', updatedAt: stamp }]);
  assert.deepEqual(list('b'), [{ revision: 1, action: 'create', username: 'owner', updatedAt: stamp }]);
});
