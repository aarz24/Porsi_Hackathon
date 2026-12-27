import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { openRecord } from '../docs/core/commands.js';

// Disposable PostgreSQL with the Supabase roles and the subset of Auth used by
// the migration. No project credentials, network or existing database needed.
const db = new PGlite();
const owner = randomUUID(), member = randomUUID(), guest = randomUUID();
const migration = await readFile(new URL('../supabase/migrations/001_porsi.sql', import.meta.url), 'utf8');
const tables = ['porsi_members', 'porsi_shifts', 'porsi_activity'];
const rows = async (sql, params) => (await db.query(sql, params)).rows;

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  await db.exec(migration);
});
after(() => db.close());

beforeEach(async () => {
  await db.exec('reset role; truncate auth.users, public.porsi_shifts cascade;');
  await db.query('insert into auth.users values ($1), ($2), ($3)', [owner, member, guest]);
  await db.query(`insert into public.porsi_members (user_id, username, role)
    values ($1, 'owner', 'owner'), ($2, 'member-2', 'member')`, [owner, member]);
});

async function authenticate(id) {
  await db.exec('set role authenticated');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
}

function snapshot(record) {
  const { journal, history, blocked } = record.snapshot();
  const { matched, offered } = history.at(-1).plan;
  return { journal, matched, offered, blocked };
}
const initial = snapshot(openRecord());

async function commit(options = {}) {
  const { actor = owner, id = null, expected = 0, name = id ? null : 'Jakarta',
    action = id ? 'edit' : 'create', journal, matched, offered, blocked } = { ...initial, ...options };
  const [row] = await rows(`select public.porsi_commit(
    p_actor => $1, p_id => $2, p_expected => $3, p_name => $4, p_journal => $5,
    p_matched => $6, p_offered => $7, p_blocked => $8, p_action => $9) as saved`,
  [actor, id, expected, name, journal, matched, offered, blocked, action]);
  return row.saved;
}

test('only an administrator can add members, with at most one owner and normalized names', async () => {
  assert.deepEqual(await rows('select user_id from porsi_members where user_id = $1', [guest]), []);
  const add = (name, role = 'member') => db.query('insert into porsi_members values ($1,$2,$3)', [guest, name, role]);
  await assert.rejects(add('admin', 'owner'), { code: '23505' });
  await assert.rejects(add('owner'), { code: '23505' });
  await assert.rejects(add('admin', 'admin'), { code: '23514' });
  for (const name of ['ab', 'a'.repeat(33), 'A-B', 'ñow', 'two words']) {
    await assert.rejects(add(name), { code: '23514' });
  }
  await authenticate(guest);
  await assert.rejects(add('guest'), { code: '42501' });
  await db.exec('set role service_role');
  await assert.rejects(add('guest'), { code: '42501' });
  await assert.rejects(commit({ actor: guest }), { code: 'PT403' });
  assert.deepEqual(await rows('select * from porsi_shifts'), []);
});

test('rerunning the migration preserves shifts and restricts reads and writes under broad defaults', async () => {
  await db.exec('set role service_role');
  const { id } = await commit();
  await db.exec('reset role');
  await db.exec(migration);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const table of tables) {
      const [rights] = await rows(`select
        has_table_privilege($1::name, $2::text, 'select') as readable,
        has_table_privilege($1::name, $2::text, 'insert, update, delete, truncate, references, trigger') as writable`,
      [role, table]);
      assert.deepEqual(rights, { readable: role !== 'anon', writable: false }, role + ' on ' + table);
    }
  }
  await db.exec('set role anon');
  await assert.rejects(commit(), { code: '42501' });
  await authenticate(guest);
  for (const table of tables) assert.deepEqual(await rows('select * from ' + table), []);
  await authenticate(member);
  await assert.rejects(commit({ actor: member }), { code: '42501' });
  assert.deepEqual(await rows('select username from porsi_members'), [{ username: 'member-2' }]);
  assert.deepEqual(await rows('select id from porsi_shifts'), [{ id }]);
  assert.deepEqual(await rows('select shift_id from porsi_activity'), [{ shift_id: id }]);
  await db.exec('reset role');
  await db.query('delete from auth.users where id = $1', [member]);
  await authenticate(member);
  for (const table of tables) assert.deepEqual(await rows('select * from ' + table), []);
  await db.exec('set role service_role');
  assert.deepEqual(await rows('select username from porsi_members'), [{ username: 'owner' }]);
  await assert.rejects(commit({ actor: member, id, expected: 1 }), { code: 'PT403' });
});

test('the RPC preserves replay bytes, attributes activity and rejects stale or malformed writes', async () => {
  await db.exec('set role service_role');
  const first = await commit({ name: '  Jakarta  ' });
  assert.equal(first.name, 'Jakarta');
  assert.equal(first.revision, 1);
  assert.equal(first.journal, initial.journal);
  const record = openRecord(first.journal);
  record.agent.cancel('first', 'raka');
  const change = snapshot(record);
  const input = { id: first.id, expected: 1, actor: member, action: 'cancel', ...change };
  const saved = await commit(input);
  assert.equal(saved.revision, 2);
  assert.deepEqual(snapshot(openRecord(saved.journal)), change);
  assert.equal(saved.matched, change.matched);
  assert.equal(saved.offered, change.offered);
  assert.equal(saved.blocked, change.blocked);
  await assert.rejects(commit(input), { code: 'PT409' });
  await assert.rejects(commit({ ...input, id: randomUUID() }), { code: 'PT404' });
  for (const invalid of [
    { action: 'edit' }, { expected: 1 }, { name: null }, { name: ' ' }, { name: 'a\nb' }, { name: 'x'.repeat(61) },
    { matched: 1, offered: 0 }, { blocked: null }, { journal: 'invalid' }, { journal: '[]' },
    { id: first.id, expected: 2, action: 'create' }, { id: first.id, expected: 2, name: 'rename' },
    { id: first.id, expected: 2, action: 'private notes' }, { id: first.id, expected: null },
  ]) await assert.rejects(commit(invalid), { code: 'PT400' });
  assert.deepEqual(await rows('select revision, journal from porsi_shifts'), [{ revision: 2, journal: change.journal }]);
  assert.deepEqual(await rows('select action, username, to_jsonb(updated_at) as stamp from porsi_activity order by revision'), [
    { action: 'create', username: 'owner', stamp: first.updated_at },
    { action: 'cancel', username: 'member-2', stamp: saved.updated_at },
  ]);
});

test('activity retention and reset are per shift and roll back with the shift on an audit failure', async () => {
  await db.exec('set role service_role');
  const { id } = await commit();
  const other = await commit({ name: 'Evening' });
  const actions = ['edit', 'cancel', 'message', 'simulate', 'restore', 'undo'];
  for (let expected = 1; expected < 33; expected++) {
    await commit({ id, expected, action: actions[expected % actions.length] });
  }
  const activity = () => rows('select revision, action from porsi_activity where shift_id = $1 order by revision', [id]);
  const retained = await activity();
  assert.equal(retained.length, 30);
  assert.equal(retained[0].revision, 4);
  const reset = { id, expected: 33, action: 'reset' };
  await db.exec(`reset role;
    alter table porsi_activity add constraint fail_reset check (action <> 'reset');
    set role service_role;`);
  await assert.rejects(commit(reset), { code: 'PT400' });
  assert.deepEqual(await activity(), retained);
  await db.exec('reset role; alter table porsi_activity drop constraint fail_reset; set role service_role;');
  assert.equal((await commit(reset)).revision, 34);
  assert.deepEqual(await activity(), [{ revision: 34, action: 'reset' }]);
  assert.deepEqual(await rows('select revision from porsi_activity where shift_id = $1', [other.id]), [{ revision: 1 }]);
});
