import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

export const accountSchema = `
  CREATE TABLE IF NOT EXISTS auth_users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role IN ('owner','member')),
    salt BLOB NOT NULL CHECK(length(salt) = 16),
    password_hash BLOB NOT NULL CHECK(length(password_hash) = 32)
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS auth_single_owner ON auth_users(role) WHERE role = 'owner';
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash BLOB PRIMARY KEY CHECK(length(token_hash) = 32),
    user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS auth_session_user ON auth_sessions(user_id);
  CREATE TABLE IF NOT EXISTS auth_invites (
    code_hash BLOB PRIMARY KEY CHECK(length(code_hash) = 32),
    expires_at INTEGER NOT NULL
  ) STRICT;
`;

const day = 86400000;
const derive = promisify(scrypt);
const dummySalt = randomBytes(16);
const dummyHash = randomBytes(32);
const randomToken = () => randomBytes(32).toString('base64url');
const validToken = token => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
const digest = token => createHash('sha256').update(token).digest();
const credentialsError = () => failure(401, 'Invalid username or password.');
const inviteError = () => failure(400, 'Invalid or expired invitation.');
const sessionError = () => failure(401, 'Please sign in again.');
let activeHashes = 0;

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

function normalize(input) {
  if (typeof input !== 'string' || !/^[A-Za-z0-9._-]{3,32}$/.test(input.trim())) return null;
  return input.trim().toLowerCase();
}

function validPassword(input) {
  if (typeof input !== 'string' || input.length > 256 || !input.isWellFormed()) return false;
  const length = [...input].length;
  return length >= 15 && length <= 128;
}

// Limit total memory across requests, including concurrent users of different
// connections. Each scrypt computation uses about 128 MiB.
async function hash(password, salt) {
  if (activeHashes >= 2) throw failure(429, 'Please try again shortly.');
  activeHashes++;
  try {
    return await derive(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
  } finally {
    activeHashes--;
  }
}

async function newCredentials(password) {
  if (!validPassword(password)) throw failure(400, 'Use a password of 15–128 characters.');
  const salt = randomBytes(16);
  return { salt, passwordHash: await hash(password, salt) };
}

async function verify(account, password) {
  if (!validPassword(password)) throw credentialsError();
  // Unknown names take the same slow verification path and return the same error.
  const candidate = await hash(password, account?.salt ?? dummySalt);
  if (!timingSafeEqual(candidate, account?.password_hash ?? dummyHash) || !account) {
    throw credentialsError();
  }
}

export function createAccounts(db) {
  db.exec(accountSchema);
  const exists = db.prepare('SELECT 1 FROM auth_users LIMIT 1');
  const byName = db.prepare('SELECT * FROM auth_users WHERE username = ?');
  const insert = db.prepare('INSERT INTO auth_users(id, username, role, salt, password_hash) VALUES (?, ?, ?, ?, ?)');
  const update = db.prepare('UPDATE auth_users SET salt = ?, password_hash = ? WHERE id = ? AND password_hash = ?');
  const list = db.prepare("SELECT id, username, role FROM auth_users ORDER BY role = 'owner' DESC, username");
  const remove = db.prepare("DELETE FROM auth_users WHERE id = ? AND role = 'member'");
  const lookup = db.prepare(`
    SELECT u.id, u.username, u.role FROM auth_sessions s JOIN auth_users u ON s.user_id = u.id
    WHERE s.token_hash = ? AND s.expires_at > ?`);
  const start = db.prepare('INSERT INTO auth_sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)');
  const end = db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?');
  const endAll = db.prepare('DELETE FROM auth_sessions WHERE user_id = ?');
  const prune = db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?');
  const issue = db.prepare('INSERT INTO auth_invites(code_hash, expires_at) VALUES (?, ?)');
  const valid = db.prepare('SELECT 1 FROM auth_invites WHERE code_hash = ? AND expires_at > ?');
  const consume = db.prepare('DELETE FROM auth_invites WHERE code_hash = ? AND expires_at > ?');
  const pending = db.prepare('SELECT COUNT(*) AS count FROM auth_invites WHERE expires_at > ?');
  const clear = db.prepare('DELETE FROM auth_invites');
  const expire = db.prepare('DELETE FROM auth_invites WHERE expires_at <= ?');

  // Hashing never holds a database lock. Recheck mutable preconditions inside
  // the transaction after every asynchronous operation.
  function write(work) {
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

  function enabled() { return Boolean(exists.get()); }

  function user(token) {
    if (!validToken(token)) return null;
    const row = lookup.get(digest(token), Date.now());
    return row ? { ...row } : null;
  }

  function requireUser(token) {
    const current = user(token);
    if (!current) throw sessionError();
    return current;
  }

  function requireOwner(token) {
    if (requireUser(token).role !== 'owner') throw failure(403, 'Owner access required.');
  }

  function session({ id, username, role }) {
    const token = randomToken();
    const now = Date.now();
    prune.run(now);
    start.run(digest(token), id, now + 7 * day);
    return { token, user: { id, username, role } };
  }

  async function register(role, input, password, code) {
    const username = normalize(input);
    if (!username) throw failure(400, 'Use 3–32 letters, digits, dots, hyphens or underscores.');
    const checkOwner = () => {
      if (enabled()) throw failure(409, 'An owner already exists.');
    };
    if (role === 'owner') checkOwner();
    else if (!validToken(code) || !valid.get(digest(code), Date.now())) throw inviteError();

    const { salt, passwordHash } = await newCredentials(password);
    return write(() => {
      if (role === 'owner') checkOwner();
      else if (!consume.run(digest(code), Date.now()).changes) throw inviteError();
      if (byName.get(username)) throw failure(409, 'Username already taken.');
      const id = randomUUID();
      insert.run(id, username, role, salt, passwordHash);
      return session({ id, username, role });
    });
  }

  return {
    enabled, user,
    setup: (username, password) => register('owner', username, password),
    join: (username, password, code) => register('member', username, password, code),
    async login(input, password) {
      const username = normalize(input);
      const original = byName.get(username);
      await verify(original, password);
      return write(() => {
        const current = byName.get(username);
        if (current?.id !== original.id || !timingSafeEqual(current.password_hash, original.password_hash)) {
          throw credentialsError();
        }
        return session(current);
      });
    },
    logout(token) {
      if (validToken(token)) end.run(digest(token));
      return { ok: true };
    },
    async password(token, currentPassword, newPassword) {
      const current = requireUser(token);
      const original = byName.get(current.username);
      await verify(original, currentPassword);
      const { salt, passwordHash } = await newCredentials(newPassword);
      return write(() => {
        if (requireUser(token).id !== current.id ||
            !update.run(salt, passwordHash, current.id, original.password_hash).changes) throw sessionError();
        endAll.run(current.id);
        return session(current);
      });
    },
    invite(token) {
      return write(() => {
        requireOwner(token);
        const code = randomToken();
        const now = Date.now();
        expire.run(now);
        issue.run(digest(code), now + day);
        return { code, expiresAt: new Date(now + day).toISOString() };
      });
    },
    team(token) {
      requireOwner(token);
      return { members: list.all().map(row => ({ ...row })), pending: pending.get(Date.now()).count };
    },
    revoke(token, memberId) {
      return write(() => {
        requireOwner(token);
        if (typeof memberId !== 'string' || !remove.run(memberId).changes) {
          throw failure(400, 'Choose an existing team member.');
        }
        return { ok: true };
      });
    },
    clearInvites(token) {
      return write(() => {
        requireOwner(token);
        clear.run();
        return { ok: true };
      });
    },
  };
}
