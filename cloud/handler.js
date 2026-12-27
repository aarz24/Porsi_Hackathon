import { createAuth } from './auth.js';
import { createStore } from './store.js';

const limit = 65536;
const errors = {
  400: 'Invalid request.', 401: 'Sign in to continue.', 403: 'Access denied.',
  404: 'Not found.', 405: 'Unsupported method.', 409: 'Shift has changed.',
  413: 'Request too large.', 415: 'JSON required.', 422: 'Unreadable shift.',
  429: 'Try again later.', 502: 'Cloud request failed.', 503: 'Cloud service unavailable.',
};

function fail(status) {
  throw Object.assign(new Error(errors[status]), { status });
}

function config(env) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_SECRET_KEY: secret, PORSI_ORIGIN: origin } = env;
  if ((env.VERCEL_ENV && env.VERCEL_ENV !== 'production') ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) ||
      !/^sb_publishable_[\w-]+$/.test(key) || !/^sb_secret_[\w-]+$/.test(secret) ||
      !URL.canParse(origin) || new URL(origin).origin !== origin ||
      !origin.startsWith('https://')) fail(503);
  return { url, key, secret, origin };
}

async function parseBody(request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') fail(415);
  if (Number(request.headers.get('content-length')) > limit) fail(413);
  if (!request.body) fail(400);
  const reader = request.body.getReader();
  const buffer = new Uint8Array(limit);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > limit) {
      await reader.cancel();
      fail(413);
    }
    buffer.set(value, offset);
    offset += value.length;
  }
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset)));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Invalid JSON. */ }
  fail(400);
}

async function dispatch(request, options, setCookies) {
  const { origin, url, key, fetch } = options;
  const { method, headers } = request;
  const target = new URL(request.url);
  const source = headers.get('origin');
  if (target.origin !== origin || (source !== null && source !== origin) ||
      (method === 'POST' && source !== origin) ||
      ['cross-site','same-site'].includes(headers.get('sec-fetch-site'))) fail(403);
  if (!['GET','POST'].includes(method)) fail(405);
  const routes = target.searchParams.getAll('route');
  if (routes.length !== 1) fail(404);
  const [route] = routes;
  const body = method === 'POST' ? await parseBody(request) : null;
  const auth = createAuth({ url, key, fetch });
  const store = createStore(options);
  const cookies = headers.get('cookie') ?? '';

  if (method === 'POST' && route === 'auth/logout') {
    await auth.logout(cookies, setCookies);
    return { ok: true };
  }
  if (method === 'POST' && route === 'auth/forgot') {
    await auth.forgot(body.email);
    return { ok: true };
  }
  if (method === 'POST' && ['auth/login','auth/recover'].includes(route)) {
    // Don't issue a browser session to an unapproved Supabase account.
    let pending;
    const stage = values => { pending = values; };
    const session = route === 'auth/login'
      ? await auth.login(body.email, body.password, stage)
      : await auth.recover(body.tokenHash, body.password, stage);
    const user = await store.member(session);
    if (!user) fail(403);
    setCookies(pending);
    return { ok: true, user };
  }

  const session = await auth.session(cookies, setCookies);
  const user = session && await store.member(session);
  if (method === 'GET' && route === 'auth/session') return { active: true, user };
  if (!session) fail(401);
  if (!user) fail(403);
  if (method === 'POST' && route === 'auth/password') {
    await auth.password(session, body.currentPassword, body.password, setCookies);
    return { ok: true, user };
  }
  return store.shifts(session, method, route, body);
}

export function createCloudHandler({ env = process.env, fetch = globalThis.fetch } = {}) {
  return async request => {
    const headers = new Headers({
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    });
    let status = 200, data, cookies = [];
    try {
      data = await dispatch(request, { ...config(env), fetch }, values => { cookies = values; });
    } catch (error) {
      status = Number.isInteger(error?.status) && Object.hasOwn(errors, error.status) ? error.status : 502;
      data = { error: errors[status] };
    }
    for (const cookie of cookies) headers.append('Set-Cookie', cookie);
    return Response.json(data, { status, headers });
  };
}
