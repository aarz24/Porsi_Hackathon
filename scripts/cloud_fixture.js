// Loopback-only browser fixture. Use the production handler, store and migration
// with one disposable Auth account and a narrow in-process PostgREST substitute.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { createCloudHandler } from '../cloud/handler.js';

const env = {
  PORSI_ORIGIN: 'https://porsi.test',
  SUPABASE_URL: 'https://fixture.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testing',
  SUPABASE_SECRET_KEY: 'sb_secret_testing',
};
const user = { id: randomUUID(), email: 'owner@example.invalid' };
let password = process.env.PORSI_TEST_PASSWORD;
let recovery = process.env.PORSI_TEST_RECOVERY;
if (!password || !recovery) throw Error('Launch this fixture with scripts/cloud_browser.py');

const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select '${user.id}'::uuid
  $$;
  grant usage on schema auth to authenticated;
`);
await db.exec(await readFile(new URL('../supabase/migrations/001_porsi.sql', import.meta.url), 'utf8'));
await db.query('insert into auth.users values ($1)', [user.id]);
await db.query("insert into porsi_members values ($1, 'local.owner', 'owner')", [user.id]);
await db.exec('set role authenticated');

let access;
const denied = () => new Response(null, { status: 401 });
function signIn() {
  access = randomUUID();
  return Response.json({ access_token: access, refresh_token: randomUUID(), expires_in: 3600, user });
}

async function supabase(url, options) {
  const { origin, pathname, searchParams } = new URL(url);
  const { headers, method } = options;
  const body = options.body && JSON.parse(options.body);
  if (origin !== env.SUPABASE_URL) throw Error('Unexpected fixture endpoint');
  if (pathname === '/rest/v1/rpc/porsi_commit') {
    if (method !== 'POST' || headers.apikey !== env.SUPABASE_SECRET_KEY) return denied();
    return db.transaction(async tx => {
      await tx.exec('set local role service_role');
      const result = await tx.query('select porsi_commit($1,$2,$3,$4,$5,$6,$7,$8,$9) as saved',
        [body.p_actor, body.p_id, body.p_expected, body.p_name, body.p_journal,
          body.p_matched, body.p_offered, body.p_blocked, body.p_action]);
      return Response.json(result.rows[0].saved);
    });
  }
  if (headers.apikey !== env.SUPABASE_PUBLISHABLE_KEY) return denied();
  if (pathname === '/auth/v1/token' && searchParams.get('grant_type') === 'password') {
    return body.email === user.email && body.password === password ? signIn() : denied();
  }
  if (pathname === '/auth/v1/recover' && body.email === user.email) return Response.json({});
  if (pathname === '/auth/v1/verify' && body.type === 'recovery' && recovery && body.token_hash === recovery) {
    recovery = null;
    return signIn();
  }
  if (!access || headers.Authorization !== 'Bearer ' + access) return denied();
  switch (pathname) {
    case '/auth/v1/user':
      if (method === 'PUT') password = body.password;
      return Response.json(user);
    case '/auth/v1/logout':
      access = null;
      return new Response(null, { status: 204 });
    case '/rest/v1/porsi_members':
      return Response.json((await db.query('select * from porsi_members')).rows);
    case '/rest/v1/porsi_shifts': {
      const id = searchParams.get('id')?.slice(3);
      const rows = id ? await db.query('select * from porsi_shifts where id = $1', [id])
        : await db.query('select id,name,revision,updated_at,matched,offered,blocked from porsi_shifts order by created_at,id');
      return Response.json(rows.rows);
    }
    case '/rest/v1/porsi_activity':
      return Response.json((await db.query('select * from porsi_activity where shift_id = $1 order by revision desc limit 30',
        [searchParams.get('shift_id').slice(3)])).rows);
    default:
      throw Error('Unknown fixture route ' + pathname);
  }
}

const handle = createCloudHandler({ env, fetch: supabase });
const server = createServer(async (req, res) => {
  try {
    const local = '127.0.0.1:' + server.address().port;
    if (req.headers.host !== local || !req.url.startsWith('/api/porsi?') ||
        (req.headers.origin && req.headers.origin !== 'http://' + local)) {
      res.writeHead(403).end();
      return;
    }
    // Simulate HTTPS termination at the edge. Preserve the browser's cookies
    // and return each Set-Cookie header independently.
    const headers = new Headers(req.headers);
    headers.set('host', new URL(env.PORSI_ORIGIN).host);
    if (headers.has('origin')) headers.set('origin', env.PORSI_ORIGIN);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await handle(new Request(env.PORSI_ORIGIN + req.url, {
      headers, method: req.method, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }));
    for (const [key, value] of response.headers) if (key !== 'set-cookie') res.setHeader(key, value);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) res.setHeader('Set-Cookie', cookies);
    res.writeHead(response.status).end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error.message);
    res.writeHead(500).end();
  }
});
server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));
