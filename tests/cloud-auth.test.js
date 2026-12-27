import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuth } from '../cloud/auth.js';

const config = { url: 'https://project.supabase.co/', key: 'sb_publishable_fixture' };
const user = { id: 'alice', email: 'alice@example.org' };
const pair = { access_token: 'header.payload.signature', refresh_token: 'refresh_123', expires_in: 3600, user };
const current = { ...user, accessToken: pair.access_token };
const password = 'My new password phrase';
const cookie = '__Host-porsi-access=old; __Host-porsi-refresh=previous';
const rejected = (status = 400) => Response.json({ message: 'private detail' }, { status });
const hasStatus = status => error => error.status === status && !error.message.includes('private detail');

function fixture(replies, secure = true) {
  const calls = [];
  const writes = [];
  async function request(url, options) {
    calls.push({ url, ...options, body: options.body && JSON.parse(options.body) });
    const next = replies.shift();
    if (next instanceof Error) throw next;
    if (next instanceof Response) return next;
    return Response.json(next);
  }
  const auth = createAuth({ ...config, secure, fetch: request });
  return { auth, calls, writes, set: values => writes.push(values) };
}

test('cloud auth accepts only publishable keys and an HTTPS project origin', () => {
  for (const key of [undefined, 'sb_secret_test', 'eyJ.service.token', 'sb_publishable_x\r\ny']) {
    assert.throws(() => createAuth({ ...config, key }), hasStatus(503));
  }
  for (const url of ['http://example.org', 'https://key@example.org', 'https://example.org/auth/v1', '']) {
    assert.throws(() => createAuth({ ...config, url }), hasStatus(503));
  }
});

test('login verifies the grant and writes two host-only secure cookies', async () => {
  const { auth, calls, writes, set } = fixture([pair, { ...user, user_metadata: { role: 'owner' } }]);
  assert.deepEqual(await auth.login(' Alice@Example.Org ', password, set), current);
  assert.equal(calls[0].url, config.url + 'auth/v1/token?grant_type=password');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.deepEqual(calls[0].body, { email: user.email, password });
  assert.equal(calls[1].url, config.url + 'auth/v1/user');
  assert.equal(calls[1].method, 'GET');
  assert.equal(calls[1].headers.Authorization, 'Bearer ' + pair.access_token);
  for (const call of calls) {
    assert.equal(call.headers.apikey, config.key);
    assert.equal(call.cache, 'no-store');
    assert.equal(call.redirect, 'error');
    assert.ok(call.signal instanceof AbortSignal);
  }
  const flags = '; Path=/; HttpOnly; SameSite=Lax; Secure';
  assert.deepEqual(writes, [[
    '__Host-porsi-access=' + pair.access_token + '; Max-Age=3600' + flags,
    '__Host-porsi-refresh=' + pair.refresh_token + '; Max-Age=604800' + flags,
  ]]);
});

test('each request checks the user again and ignores lookalike and duplicate cookies', async () => {
  const { auth, calls, writes, set } = fixture([user, user]);
  for (const raw of [undefined, 'porsi-access=not-secure', '__Host-porsi-access=x; __Host-porsi-access=y',
    '__Host-porsi-access=bad\r\ninjected']) {
    assert.equal(await auth.session(raw, set), null);
  }
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await auth.session('unrelated=z; ' + cookie, set), { ...user, accessToken: 'old' });
  }
  assert.deepEqual(calls.map(call => call.headers.Authorization), ['Bearer old', 'Bearer old']);
  assert.deepEqual(writes, []);
});

test('expired or absent access tokens trigger rotation and revalidation before writing cookies', async () => {
  for (const expired of [true, false]) {
    const replies = expired ? [rejected(403), pair, user] : [pair, user];
    const { auth, calls, writes, set } = fixture(replies);
    const raw = expired ? cookie : '__Host-porsi-refresh=previous';
    assert.deepEqual(await auth.session(raw, set), current);
    const refresh = calls.at(-2);
    assert.equal(refresh.url, config.url + 'auth/v1/token?grant_type=refresh_token');
    assert.deepEqual(refresh.body, { refresh_token: 'previous' });
    assert.equal(refresh.headers.Authorization, undefined);
    assert.equal(calls.at(-1).headers.Authorization, 'Bearer ' + pair.access_token);
    assert.equal(writes.length, 1);
    assert.ok(writes[0][1].includes(pair.refresh_token));
  }
});

test('rejected refresh or invalid refreshed user clears both cookies', async () => {
  for (const replies of [[rejected(401), rejected()], [rejected(401), pair, rejected(403)]]) {
    const { auth, writes, set } = fixture(replies);
    assert.equal(await auth.session(cookie, set), null);
    assert.equal(writes[0].length, 2);
    for (const value of writes[0]) assert.match(value, /=; Max-Age=0;/);
  }
});

test('failures are sanitized and transient errors do not rotate or erase valid cookies', async () => {
  for (const reply of [new Error('private detail'), rejected(503), new Response('private detail'), {}]) {
    const { auth, calls, writes, set } = fixture([reply]);
    await assert.rejects(auth.session(cookie, set), hasStatus(503));
    assert.equal(calls.length, 1);
    assert.deepEqual(writes, []);
  }
  const { auth, writes, set } = fixture([rejected(), rejected(429), { ...pair, refresh_token: 'a; Domain=bad' }]);
  for (const status of [401, 429, 503]) {
    await assert.rejects(auth.login(user.email, password, set), hasStatus(status));
  }
  assert.deepEqual(writes, []);
});

test('logout revokes this session only, and always removes browser credentials', async () => {
  const { auth, calls, writes, set } = fixture([pair, user, new Response(null, { status: 204 }), rejected(503)]);
  await auth.logout('__Host-porsi-refresh=previous', set);
  assert.equal(calls[2].url, config.url + 'auth/v1/logout?scope=local');
  assert.equal(calls[2].headers.Authorization, 'Bearer ' + pair.access_token);
  await assert.rejects(auth.logout(cookie, set), hasStatus(503));
  assert.equal(writes.length, 2);
  for (const values of writes) {
    assert.equal(values.length, 2);
    for (const value of values) assert.match(value, /=; Max-Age=0;/);
  }
});

test('forgot only sends the email and does not reveal account-specific rejection or cooldown', async () => {
  const { auth, calls } = fixture([{}, rejected(422), rejected(429)]);
  for (let i = 0; i < 3; i++) assert.equal(await auth.forgot(user.email), undefined);
  for (const call of calls) {
    assert.equal(call.url, config.url + 'auth/v1/recover');
    assert.deepEqual(call.body, { email: user.email });
    assert.equal(call.headers.Authorization, undefined);
  }
  await assert.rejects(auth.forgot('bad-address'), hasStatus(400));
  assert.equal(calls.length, 3);
});

test('recovery verifies only the email recovery hash and updates using that grant', async () => {
  const { auth, calls, writes, set } = fixture([pair, user, user]);
  for (const value of ['short', 'x'.repeat(73), '🍎'.repeat(19), null]) {
    await assert.rejects(auth.recover('email-hash', value, set), hasStatus(400));
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await auth.recover('email-hash', password, set), current);
  assert.equal(calls[0].url, config.url + 'auth/v1/verify');
  assert.deepEqual(calls[0].body, { type: 'recovery', token_hash: 'email-hash' });
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.deepEqual(calls.slice(1).map(call => call.method), ['GET', 'PUT']);
  assert.equal(calls[2].url, config.url + 'auth/v1/user');
  assert.equal(calls[2].headers.Authorization, 'Bearer ' + pair.access_token);
  assert.deepEqual(calls[2].body, { password });
  assert.equal(writes.length, 1);
});

test('recovery refuses expired grants and inconsistent identities, never sets cookies on failure', async () => {
  const other = { ...user, id: 'bob' };
  for (const [replies, status, count] of [
    [[rejected()], 400, 1], [[pair, other], 503, 2], [[pair, user, rejected()], 400, 3],
    [[pair, user, other], 503, 3],
  ]) {
    const { auth, calls, writes, set } = fixture(replies);
    await assert.rejects(auth.recover('email-hash', password, set), hasStatus(status));
    assert.equal(calls.length, count);
    assert.deepEqual(writes, []);
  }
});

test('password change reauthenticates the same account before changing and replacing the session', async () => {
  const { auth, calls, writes, set } = fixture([rejected(), pair, user, pair, user, user], false);
  await assert.rejects(auth.password(null, 'old', password, set), hasStatus(401));
  await assert.rejects(auth.password(current, 'wrong', password, set), hasStatus(401));
  await assert.rejects(auth.password({ ...current, id: 'bob' }, 'old', password, set), hasStatus(401));
  assert.equal(calls.length, 3);
  assert.deepEqual(writes, []);
  assert.deepEqual(await auth.password({ ...current, accessToken: 'old-token' }, 'old', password, set), current);
  assert.deepEqual(calls[3].body, { email: user.email, password: 'old' });
  assert.deepEqual(calls[5].body, { current_password: 'old', password });
  assert.equal(calls[5].headers.Authorization, 'Bearer ' + pair.access_token);
  assert.match(writes[0][0], /^porsi-access=/);
  assert.doesNotMatch(writes[0][0], /Secure/);
});
