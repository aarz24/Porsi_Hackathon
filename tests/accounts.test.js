import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { accountSchema, createAccounts } from '../server/accounts.js';

const phrase = 'Fictional volunteer shift';
const status = code => error => error.status === code;

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(accountSchema);
  return { db, accounts: createAccounts(db) };
}

test('setup is atomic, validates names and passwords, and issues a seven-day session', async t => {
  const { db, accounts } = fixture(t);
  assert.equal(accounts.enabled(), false);
  assert.equal(accounts.user(undefined), null);
  for (const invalid of ['ab', 'x'.repeat(33), 'x y', 'Dewí', null]) {
    await assert.rejects(accounts.setup(invalid, phrase), status(400));
  }
  for (const invalid of ['x'.repeat(14), 'x'.repeat(129), '🍎'.repeat(14), null]) {
    await assert.rejects(accounts.setup('owner',invalid), status(400));
  }
  const before = Date.now();
  const claims = await Promise.allSettled([
    accounts.setup(' First ', phrase), accounts.setup('SECOND', phrase),
  ]);
  assert.equal(claims.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(claims.find(item => item.status === 'rejected').reason.status, 409);
  const { user, token } = claims.find(item => item.status === 'fulfilled').value;
  assert.equal(accounts.enabled(), true);
  assert.equal(user.role, 'owner');
  assert.equal(user.username, user.username.toLowerCase().trim());
  assert.deepEqual(Object.keys(user).sort(), ['id','role','username']);
  assert.deepEqual(createAccounts(db).user(token), user);
  const saved = db.prepare('SELECT * FROM auth_sessions').get();
  assert.equal(saved.token_hash.length, 32);
  assert.notEqual(Buffer.from(saved.token_hash).toString('base64url'),token);
  assert.ok(saved.expires_at >= before + 7 * 86400000 && saved.expires_at <= Date.now() + 7 * 86400000);
  db.exec('UPDATE auth_sessions SET expires_at=0');
  assert.equal(accounts.user(token), null);
  assert.throws(() => accounts.team(token), status(401));
  await assert.rejects(accounts.setup('again', phrase),status(409));
});

test('one-use invitations survive a failed registration, expire and can be invalidated', async t => {
  const { accounts, db } = fixture(t);
  const { token } = await accounts.setup('owner',phrase);
  const before = Date.now();
  const {code,expiresAt} = accounts.invite(token);
  assert.ok(Date.parse(expiresAt) >= before + 86400000 && Date.parse(expiresAt) <= Date.now()+86400000);
  const row = db.prepare('SELECT * FROM auth_invites').get();
  assert.notEqual(Buffer.from(row.code_hash).toString('base64url'), code);
  assert.equal(accounts.team(token).pending, 1);
  await assert.rejects(accounts.join('OWNER', phrase, code), status(409));
  const claims = await Promise.allSettled([
    accounts.join('member_one', phrase, code), accounts.join('member-two', phrase, code)
  ]);
  assert.equal(claims.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(claims.find(item => item.status === 'rejected').reason.status, 400);
  assert.equal(accounts.team(token).pending, 0);
  await assert.rejects(accounts.join('replay', phrase, code), status(400));
  const expired = accounts.invite(token);
  db.exec('UPDATE auth_invites SET expires_at=0');
  await assert.rejects(accounts.join('late', phrase, expired.code), status(400));
  assert.equal(accounts.team(token).pending, 0);
  const cleared = accounts.invite(token);
  const pending = accounts.join('pending', phrase, cleared.code);
  accounts.clearInvites(token);
  await assert.rejects(pending, status(400));
  assert.equal(accounts.team(token).members.length, 2);
});

test('member cannot manage the team and revocation removes every session and pending login', async t => {
  const { accounts, db } = fixture(t);
  const owner = await accounts.setup('owner', phrase);
  const invite = accounts.invite(owner.token);
  const member = await accounts.join(' Member.Two ',phrase,invite.code);
  assert.equal(member.user.username,'member.two');
  assert.equal(member.user.role,'member');
  const second = await accounts.login('MEMBER.TWO',phrase);
  assert.notEqual(second.token,member.token);
  assert.throws(() => accounts.revoke(owner.token,owner.user.id),status(400));
  assert.throws(() => accounts.team(member.token),status(403));
  assert.throws(() => accounts.invite(member.token),status(403));
  assert.throws(() => accounts.revoke(member.token,owner.user.id),status(403));
  assert.throws(() => accounts.clearInvites(member.token),status(403));
  assert.deepEqual(accounts.team(owner.token).members, [owner.user, member.user]);
  const credentials = db.prepare('SELECT salt, password_hash FROM auth_users').all();
  assert.notDeepEqual(credentials[0].salt,credentials[1].salt);
  assert.notDeepEqual(credentials[0].password_hash,credentials[1].password_hash);
  const pending = accounts.login(member.user.username, phrase);
  accounts.revoke(owner.token,member.user.id);
  await assert.rejects(pending,status(401));
  assert.equal(accounts.user(member.token),null);
  assert.equal(accounts.user(second.token),null);
  assert.deepEqual(accounts.user(owner.token),owner.user);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM auth_sessions').get().count,1);
});

test('changing a password rotates sessions and logout cancels an in-flight password change', async t => {
  const { accounts } = fixture(t);
  const owner = await accounts.setup('owner',phrase);
  const other = await accounts.login('owner',phrase);
  const replacement = '  A new coordinator phrase  ';
  await assert.rejects(accounts.password(other.token, replacement, 'valid new phrase'),status(401));
  const changed = await accounts.password(owner.token, phrase, replacement);
  assert.equal(accounts.user(owner.token),null);
  assert.equal(accounts.user(other.token),null);
  assert.deepEqual(accounts.user(changed.token),owner.user);
  await assert.rejects(accounts.login('owner',phrase),status(401));
  await assert.rejects(accounts.login('owner',replacement.trim()),status(401));
  const pending = accounts.password(changed.token, replacement, phrase);
  accounts.logout(changed.token);
  await assert.rejects(pending,status(401));
  const session = await accounts.login('owner',replacement);
  assert.deepEqual(session.user,owner.user);
  accounts.logout(session.token);
  assert.equal(accounts.user(session.token),null);
});

test('unknown names and wrong passwords share an error, with bounded concurrent hashing', async t => {
  const { accounts } = fixture(t);
  await accounts.setup('owner',phrase);
  const attempts = await Promise.allSettled([
    accounts.login('missing',phrase),
    accounts.login('owner','different fake user password'),
    accounts.login('owner',phrase),
  ]);
  assert.deepEqual(attempts.map(attempt => attempt.reason.status),[401,401,429]);
  assert.equal(attempts[0].reason.message, attempts[1].reason.message);
  assert.equal((await accounts.login('owner',phrase)).user.role,'owner');
});
