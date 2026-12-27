import { Buffer } from 'node:buffer';

function failure(status, message) {
  return Object.assign(new Error(message), { status });
}

const unavailable = () => failure(503, 'Sign-in service unavailable. Try again shortly.');
const credentials = () => failure(401, 'Invalid email or password.');
const validToken = value => typeof value === 'string' && /^[A-Za-z0-9._~-]{1,3900}$/.test(value);

function normalizeEmail(input) {
  if (typeof input !== 'string' || input.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(input.trim())) {
    throw failure(400, 'Enter a valid email address.');
  }
  return input.trim().toLowerCase();
}

function checkPassword(password) {
  // Supabase accepts at most 72 UTF-8 bytes. Check before consuming a one-use link.
  if (typeof password !== 'string' || !password.isWellFormed() ||
      Buffer.byteLength(password) > 72 || [...password].length < 15) {
    throw failure(400, 'Use at least 15 characters and at most 72 UTF-8 bytes.');
  }
}

function readCookie(header, name) {
  if (typeof header !== 'string') return null;
  const prefix = name + '=';
  const matches = header.split(';').map(part => part.trim()).filter(part => part.startsWith(prefix));
  const value = matches.length === 1 && matches[0].slice(prefix.length);
  return validToken(value) ? value : null;
}

export function createAuth({ url, key, fetch: request = globalThis.fetch, secure = true }) {
  if (!URL.canParse(url) || typeof key !== 'string' || !/^sb_publishable_[\w-]+$/.test(key)) {
    throw failure(503, 'Check the Supabase URL and publishable key.');
  }
  const base = new URL(url);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' ||
      base.search || base.hash) throw failure(503, 'Use the HTTPS Supabase project URL.');

  const prefix = secure ? '__Host-porsi-' : 'porsi-';
  function cookies(pair) {
    const flags = '; Path=/; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
    const cookie = (name, value, age) => prefix + name + '=' + value + '; Max-Age=' + age + flags;
    return [
      cookie('access', pair?.access_token ?? '', pair ? pair.expires_in : 0),
      cookie('refresh', pair?.refresh_token ?? '', pair ? 7 * 86400 : 0),
    ];
  }

  // Never forward upstream errors, redirects, or credentials to the browser.
  async function call(path, { method = 'POST', body, token } = {}) {
    let response;
    try {
      response = await request(base.origin + '/auth/v1/' + path, {
        method, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: {
          apikey: key,
          ...(body && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw unavailable();
    }
    if (response.status === 429) throw failure(429, 'Too many attempts. Try again later.');
    if ([400, 401, 403, 422].includes(response.status)) return null;
    if (!response.ok) throw unavailable();
    if (response.status === 204) return {};
    try {
      const data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw unavailable();
      return data;
    } catch {
      throw unavailable();
    }
  }

  async function user(accessToken) {
    const data = await call('user', { method: 'GET', token: accessToken });
    if (!data) return null;
    if (typeof data.id !== 'string' || !data.id || typeof data.email !== 'string' || !data.email) {
      throw unavailable();
    }
    return { id: data.id, email: data.email, accessToken };
  }

  async function verify(pair) {
    if (!pair) return null;
    if (!validToken(pair.access_token) || !validToken(pair.refresh_token) ||
        !Number.isSafeInteger(pair.expires_in) || pair.expires_in <= 0) throw unavailable();
    const current = await user(pair.access_token);
    if (current && pair.user?.id && current.id !== pair.user.id) throw unavailable();
    return current;
  }

  async function session(header, setCookies) {
    const access = readCookie(header, prefix + 'access');
    const refresh = readCookie(header, prefix + 'refresh');
    if (access) {
      const current = await user(access);
      if (current) return current;
    }
    if (refresh) {
      const pair = await call('token?grant_type=refresh_token', { body: { refresh_token: refresh } });
      const current = await verify(pair);
      if (current) {
        setCookies(cookies(pair));
        return current;
      }
    }
    if (access || refresh) setCookies(cookies(null));
    return null;
  }

  async function signIn(email, password) {
    if (typeof password !== 'string' || !password || password.length > 256) throw credentials();
    const pair = await call('token?grant_type=password', { body: { email: normalizeEmail(email), password } });
    const current = await verify(pair);
    if (!current) throw credentials();
    return { current, pair };
  }

  async function change(current, pair, body, setCookies) {
    const updated = await call('user', { method: 'PUT', token: current.accessToken, body });
    if (!updated) throw failure(400, 'Password change failed. Choose a different password and try again.');
    if (updated.id !== current.id) throw unavailable();
    setCookies(cookies(pair));
    return current;
  }

  return {
    session,
    async login(email, password, setCookies) {
      const { current, pair } = await signIn(email, password);
      setCookies(cookies(pair));
      return current;
    },
    async logout(header, setCookies) {
      try {
        const current = await session(header, () => {});
        if (current) await call('logout?scope=local', { token: current.accessToken });
      } finally {
        setCookies(cookies(null));
      }
    },
    async forgot(email) {
      // A per-address cooldown must not disclose whether the address has an account.
      const body = { email: normalizeEmail(email) };
      try {
        await call('recover', { body });
      } catch (error) {
        if (error.status !== 429) throw error;
      }
    },
    async recover(tokenHash, password, setCookies) {
      checkPassword(password);
      const invalid = () => failure(400, 'Invalid or expired password reset link.');
      if (!validToken(tokenHash)) throw invalid();
      // Only the verified recovery grant can authorize this update. Ignore browser sessions.
      const pair = await call('verify', { body: { type: 'recovery', token_hash: tokenHash } });
      const current = await verify(pair);
      if (!current) throw invalid();
      return change(current, pair, { password }, setCookies);
    },
    async password(active, currentPassword, password, setCookies) {
      if (!active) throw failure(401, 'Sign in to continue.');
      checkPassword(password);
      const { current, pair } = await signIn(active.email, currentPassword);
      if (current.id !== active.id) throw credentials();
      return change(current, pair, { password, current_password: currentPassword }, setCookies);
    },
  };
}
