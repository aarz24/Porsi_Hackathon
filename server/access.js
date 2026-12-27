function reject(status, message) {
  throw Object.assign(new Error(message), { status });
}

// Bound both per-name failures and aggregate expensive requests, including
// callers who never establish a session. Use fixed windows and no IP headers.
function limiter() {
  const counts = new Map();
  let attempts = 0;
  let until = 0;
  return name => {
    const now = Date.now();
    if (now >= until) {
      counts.clear();
      attempts = 0;
      until = now + 60000;
    }
    const key = typeof name === 'string' ? name.trim().slice(0,32).toLowerCase() : '';
    if (attempts >= 40 || counts.get(key) >= 8) reject(429, 'Try again in one minute.');
    attempts++;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
}

export function withAccess(handle, accounts) {
  const limit = limiter();
  return async function authorized(method, path, data, request) {
    const { token, secure, setToken } = request;
    const active = accounts.enabled();
    if (secure && !active) reject(403, 'Set up the owner on this computer first.');
    const user = active ? accounts.user(token) : null;
    if (method === 'GET' && path === '/api/auth/session') return { active, user };
    if (!path.startsWith('/api/auth/')) {
      if (active && !user) reject(401, 'Sign in to continue.');
      return handle(method, path, data, user);
    }
    if (method === 'GET' && path === '/api/auth/team') return accounts.team(token);
    if (method !== 'POST') reject(404, 'Unknown account action.');
    if (!data || typeof data !== 'object' || Array.isArray(data)) reject(400, 'Invalid request.');
    const { username, password, code, memberId, currentPassword } = data;
    const signIn = async result => {
      const created = await result;
      if (token && created.token !== token) accounts.logout(token);
      setToken(created.token);
      return { user: created.user };
    };
    switch (path) {
      case '/api/auth/setup':
        if (secure || active) reject(403, 'Setup unavailable.');
        limit(username);
        return signIn(accounts.setup(username, password));
      case '/api/auth/login':
        limit(username);
        return signIn(accounts.login(username, password));
      case '/api/auth/join':
        if (!active) reject(403, 'Create an owner first.');
        limit(username);
        return signIn(accounts.join(username, password, code));
      case '/api/auth/logout':
        accounts.logout(token);
        setToken(null);
        return { ok: true };
      case '/api/auth/password':
        if (!user) reject(401, 'Sign in to continue.');
        limit(user.username);
        return signIn(accounts.password(token, currentPassword, password));
      case '/api/auth/invite': return accounts.invite(token);
      case '/api/auth/clear-invites': return accounts.clearInvites(token);
      case '/api/auth/revoke': return accounts.revoke(token, memberId);
      default: reject(404, 'Unknown account action.');
    }
  };
}
