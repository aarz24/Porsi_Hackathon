import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { createHttpServer } from '../server/http.js';

async function start(t, handle = () => ({ ok: true })) {
  const server = createHttpServer(handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const { port } = server.address();
  const base = 'http://127.0.0.1:' + port;
  function send(path, { method = 'GET', headers = {}, chunks = [] } = {}) {
    return new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path, method, headers }, res => {
        const parts = [];
        res.on('data', part => parts.push(part));
        res.on('error', reject);
        res.on('end', () => resolve({
          status: res.statusCode, headers: res.headers, body: Buffer.concat(parts).toString(),
        }));
      });
      req.on('error', reject);
      for (const chunk of chunks) req.write(chunk);
      req.end();
    });
  }
  return { send, base, port };
}

test('SQLite mode is injected only in the app shell and all public assets are served', async t => {
  const { send } = await start(t);
  const home = await send('/');
  assert.equal(home.status, 200);
  const navigation = {headers:{'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'}};
  assert.equal((await send('/', navigation)).status, 200);
  assert.equal((await send('/api/shifts', navigation)).status, 403);
  assert.equal(home.body, (await send('/index.html?refresh=1')).body);
  assert.match(home.body, /<meta name="porsi-storage" content="sqlite">/);
  assert.match(home.body, /<link rel="icon" type="image\/jpeg" href="\.\/porsi\.jpg">/);
  const logo = await send('/porsi.jpg', { method: 'HEAD' });
  assert.equal(logo.status, 200);
  assert.equal(logo.headers['content-type'], 'image/jpeg');
  assert.match(home.headers['content-type'], /^text\/html/);
  assert.match(home.headers['content-security-policy'], /frame-ancestors 'none'/);
  const script = await send('/sw.js');
  assert.match(script.headers['content-type'], /^text\/javascript/);
  assert.equal(script.headers['cache-control'], 'no-store');
  const assets = JSON.parse(script.body.match(/^const ASSETS = (.+);$/m)[1]);
  for (const name of assets) {
    const response = await send('/' + name, { method: 'HEAD' });
    assert.equal(response.status, 200, name);
    assert.ok(Number(response.headers['content-length']) > 0, name);
    assert.equal(response.body, '');
    assert.notEqual(response.headers['content-type'], undefined);
  }
  for (const name of ['/README.md', '/server/http.js', '/package.json', '/data/porsi.sqlite']) {
    assert.equal((await send(name)).status, 404, name);
  }
});

test('the JSON boundary preserves UTF-8 and status codes without caching API responses', async t => {
  const { send, base, port } = await start(t, (method, path, body) => {
    if (path === '/api/conflict') throw Object.assign(new Error('Revision changed'), { status: 409 });
    if (path === '/api/error') throw new Error('internal database path');
    return { method, path, body };
  });
  const path = '/api/shifts';
  const headers = { Origin: base, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json; charset=UTF-8' };
  const body = { name: 'Cikini Café' };
  const result = await send(path, { method: 'POST', headers, chunks: [JSON.stringify(body)] });
  assert.equal(result.status, 200);
  assert.deepEqual(JSON.parse(result.body), { method: 'POST', path, body });
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.match(result.headers['content-type'], /^application\/json/);
  const read = await send(path + '?reload=1', { headers: { Host: 'localhost:' + port } });
  assert.deepEqual(JSON.parse(read.body), { method: 'GET', path });
  const conflict = await send('/api/conflict');
  assert.equal(conflict.status, 409);
  assert.equal(JSON.parse(conflict.body).error, 'Revision changed');
  const failure = await send('/api/error');
  assert.equal(failure.status, 500);
  assert.doesNotMatch(failure.body, /database path/);
});

test('requests from other origins and unsupported methods stop before dispatch', async t => {
  let count = 0;
  const { send } = await start(t, () => ({ count: ++count }));
  for (const headers of [
    { Host: 'example.test' }, { Host: 'localhost' }, { Origin: 'https://example.test' },
    { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' },
  ]) {
    const response = await send('/api/shifts', { headers });
    assert.equal(response.status, 403);
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  }
  for (const method of ['DELETE', 'PATCH', 'OPTIONS']) {
    const result = await send('/api/shifts', { method });
    assert.equal(result.status, 405);
    assert.equal(result.headers.allow, 'GET, POST');
  }
  assert.equal((await send('/', { method: 'POST' })).status, 405);
  assert.equal(count, 0);
});

test('the API rejects invalid input and bounds both fixed and chunked POST bodies by byte count', async t => {
  let count = 0;
  const { send } = await start(t, () => ({ count: ++count }));
  const post = (chunks, headers = {}) => send('/api/shifts', {
    method: 'POST', chunks, headers: { 'Content-Type': 'application/json', ...headers },
  });
  assert.equal((await post(['{}'], { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(['{'])).status, 400);
  assert.equal((await post([Buffer.from([34, 255, 34])])).status, 400);
  const over = '"' + 'é'.repeat(32768) + '"';
  assert.equal((await post([over], { 'Content-Length': Buffer.byteLength(over) })).status, 413);
  assert.equal((await post([over.slice(0, 100), over.slice(100)])).status, 413);
  assert.equal(count, 0);
  assert.equal((await post(['"' + 'é'.repeat(32767) + '"'])).status, 200);
  assert.equal(count, 1);
});
