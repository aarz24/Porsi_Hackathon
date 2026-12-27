import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudHandler } from '../cloud/handler.js';
import { openRecord } from '../docs/core/commands.js';
import entry from '../api/porsi.js';

const env = {
  VERCEL_ENV: 'production', PORSI_ORIGIN: 'https://dispatch.example.org',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test',
};
const account = { id: 'a1c949ab-065c-4efc-adc0-209b03c12688', email: 'test@example.org' };
const member = { user_id: account.id, username: 'planner', role: 'member' };
const grant = { user: account, access_token: 'access.test', refresh_token: 'refresh.test', expires_in: 3600 };
const cookie = '__Host-porsi-access=access.test';
const id = '0c52b160-3c6c-4fbb-b27d-2f65694b5846';
const row = {
  id, name: 'Jakarta', revision: 1, journal: openRecord().snapshot().journal,
  matched: 148, offered: 148, blocked: false, updated_at: new Date().toISOString(),
};
const route = 'shifts/' + id;
const edit = { revision: 1, command: { op: 'cancel', id: 'event1', target: 'raka' } };

function createFixture(replies = [], overrides = {}) {
  const calls = [];
  const fetch = async (url, options) => {
    const body = options.body && JSON.parse(options.body);
    calls.push({ url, ...options, body });
    const next = replies.shift();
    if (next instanceof Error) throw next;
    if (next instanceof Response) return next;
    return Response.json(typeof next === 'function' ? next(body) : next);
  };
  const handle = createCloudHandler({ env: { ...env, ...overrides }, fetch });
  async function call(route, body, extra = {}) {
    const request = new Request(env.PORSI_ORIGIN + '/api/porsi?route=' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie, origin: env.PORSI_ORIGIN, 'content-type': 'application/json', ...extra },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const response = await handle(request);
    assert.match(response.headers.get('Cache-Control'), /no-store/);
    const text = await response.text();
    assert.doesNotMatch(text, /sb_secret_|access\.test|refresh\.test|private detail|test@example\.org/);
    return { status: response.status, data: JSON.parse(text), cookies: response.headers.getSetCookie() };
  }
  return { calls, call };
}

test('cloud entry fails closed on missing, malformed and preview configuration', async () => {
  assert.equal(typeof entry.fetch, 'function');
  for (const override of [
    { SUPABASE_SECRET_KEY: undefined }, { SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_SECRET_KEY },
    { SUPABASE_URL: 'https://example.org' }, { PORSI_ORIGIN: 'http://example.org' }, { VERCEL_ENV: 'preview' },
  ]) {
    const { calls, call } = createFixture([], override);
    assert.equal((await call('auth/session')).status, 503);
    assert.equal(calls.length, 0);
  }
});

test('cloud rejects cross-origin requests, duplicate routes and malformed bodies before authentication', async () => {
  const { calls, call } = createFixture();
  for (const headers of [{ origin: 'null' }, { origin: '' }, { origin: 'https://other.example.org' },
    { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) {
    assert.equal((await call(route, edit, headers)).status, 403);
  }
  assert.equal((await call('auth/session&route=auth/login')).status, 404);
  assert.equal((await call(route, edit, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call(route, 'x'.repeat(65537))).status, 413);
  for (const raw of ['{', 'null', '[]', 'false']) assert.equal((await call(route, raw)).status, 400);
  assert.equal(calls.length, 0);
});

test('no account, unapproved account and removed member cannot access data', async () => {
  const { calls, call } = createFixture([grant, account, [], account, [], account, []]);
  assert.deepEqual((await call('auth/session', undefined, { cookie: '' })).data, { active: true, user: null });
  assert.equal((await call('shifts', undefined, { cookie: '' })).status, 401);
  const login = await call('auth/login', { email: account.email, password: 'test password' });
  assert.equal(login.status, 403);
  assert.deepEqual(login.cookies, []);
  assert.equal((await call(route, edit)).status, 403);
  assert.equal((await call('auth/session')).data.user, null);
  assert.ok(calls.every(r => !r.url.includes('porsi_shifts') && !r.url.includes('rpc/')));
});

test('login returns the membership only and keeps the session in secure cookies', async () => {
  const { call, calls } = createFixture([grant, account, [member]]);
  const reply = await call('auth/login', { email: account.email, password: 'test password', role: 'owner' });
  assert.deepEqual(reply.data, { ok: true, user: { id: account.id, username: 'planner', role: 'member' } });
  assert.equal(reply.cookies.length, 2);
  assert.ok(reply.cookies.every(v => v.startsWith('__Host-') && v.includes('HttpOnly') && v.includes('Secure')));
  assert.match(calls[2].url, /porsi_members\?select=user_id,username,role&user_id=eq\./);
});

test('cloud reads are scoped to the user and project only browser fields', async () => {
  const activity = { revision: 1, username: 'planner', action: 'create', updated_at: row.updated_at };
  const { call, calls } = createFixture([account, [member], [row], account, [member], [row],
    account, [member], [activity], account, [member], [], account, [member], [{ ...row, journal: '{}' }]]);
  const list = await call('shifts');
  assert.equal(list.data.shifts[0].updatedAt, row.updated_at);
  assert.ok(!('journal' in list.data.shifts[0]));
  assert.equal((await call(route)).data.journal, row.journal);
  assert.equal((await call(route + '/activity')).data.entries[0].action, 'create');
  assert.equal((await call(route)).status, 404);
  assert.equal((await call(route)).status, 422);
  assert.ok(calls.every(r => r.headers.apikey === env.SUPABASE_PUBLISHABLE_KEY &&
    r.headers.Authorization === 'Bearer access.test' && r.redirect === 'error'));
});

test('cloud freshness polling fetches only the selected shift revision', async () => {
  const { call, calls } = createFixture([account, [member], [row]]);
  assert.deepEqual((await call(route + '/revision')).data, { revision: 1 });
  assert.ok(calls[2].url.endsWith('/porsi_shifts?select=revision&id=eq.' + id + '&limit=1'));
});

test('server recomputes commands and sends the privileged key only to the fixed commit RPC', async () => {
  const { call, calls } = createFixture([account, [member], row, account, [member], [row],
    input => ({ ...row, revision: 2, journal: input.p_journal })]);
  assert.equal((await call('shifts', { name: ' Jakarta ' })).status, 200);
  assert.equal(calls[2].body.p_name, 'Jakarta');
  assert.equal(calls[2].body.p_id, null);
  assert.equal(calls[2].body.p_expected, 0);
  const result = await call(route, edit);
  assert.equal(result.status, 200);
  assert.equal(openRecord(result.data.journal).agent.current.recovered, 60);
  const commits = calls.filter(r => r.headers.apikey === env.SUPABASE_SECRET_KEY);
  assert.equal(commits.length, 2);
  assert.ok(commits.every(r => r.url === env.SUPABASE_URL + '/rest/v1/rpc/porsi_commit' &&
    r.method === 'POST' && !r.headers.Authorization && r.body.p_actor === account.id));
  assert.equal(commits[1].body.p_expected, 1);
  assert.equal(commits[1].body.p_action, 'cancel');
  assert.equal(commits[1].body.p_matched, 148);
  assert.equal(commits[1].body.p_journal, result.data.journal);
});

test('cloud rejects supplied state, tampered commands and stale revisions before writes', async () => {
  for (const [path, body, status] of [
    ['shifts', { name: 'draft', journal: '{}' }, 400], ['shifts', { name: '  ' }, 400],
    [route, { ...edit, p_actor: account.id }, 400], [route, { ...edit, revision: 2 }, 409],
    [route, { ...edit, command: { ...edit.command, plan: {} } }, 400],
    ['shifts/not-a-uuid', edit, 404], ['auth/setup', {}, 404],
  ]) {
    const { call, calls } = createFixture([account, [member], [row]]);
    assert.equal((await call(path, body)).status, status);
    assert.ok(calls.every(r => r.method === 'GET'));
  }
});

test('SQL conflict and revocation are preserved while upstream errors stay private', async () => {
  for (const [status, code, expected] of [[409, 'PT409', 409], [403, 'PT403', 403],
    [404, 'PGRST202', 502], [500, 'XX000', 502]]) {
    const response = Response.json({ code, message: 'private detail' }, { status });
    const { call } = createFixture([account, [member], [row], response]);
    assert.equal((await call(route, edit)).status, expected);
  }
  const { call } = createFixture([account, new Error('private detail')]);
  assert.equal((await call('shifts')).status, 502);
});
