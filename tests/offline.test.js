import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { enableUpdates } from '../docs/pwa.js';

const scope = 'https://example.test/docs/';
const source = readFileSync(new URL('../docs/sw.js', import.meta.url), 'utf8');

// Exercise the shipped worker without a network or a persistent browser cache.
async function install() {
  const handlers = {};
  const stored = new Map();
  const deleted = [];
  const calls = { claimed: 0, activated: 0 };
  let current;
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        assert.equal(request.cache, 'reload');
        assert.ok(request.url.startsWith(scope));
        stored.set(request.url, request.url.slice(scope.length));
      }
    },
    async match(key) { return stored.get(key); },
  };
  const self = {
    registration: { scope },
    addEventListener(type, fn) { handlers[type] = fn; },
    clients: { async claim() { calls.claimed++; } },
    async skipWaiting() { calls.activated++; },
  };
  const caches = {
    async open(name) { current ??= name; assert.equal(name, current); return cache; },
    async keys() { return [current, 'porsi:' + scope + ':old', 'porsi:' + scope + 'sub/:old', 'unrelated']; },
    async delete(name) { deleted.push(name); },
  };
  runInNewContext(source, { self, caches, URL, Request }, { filename: 'docs/sw.js' });

  function send(type, props = {}) {
    let result;
    handlers[type]({
      ...props,
      waitUntil(promise) { result = promise; },
      respondWith(promise) { result = promise; },
    });
    return result;
  }

  await send('install');
  // Supply the raw URL to preserve a fragment exactly as on a browser reload.
  const get = (path, method = 'GET') =>
    send('fetch', { request: { method, url: new URL(path, scope).href } });
  return { send, get, stored, deleted, calls };
}

test('install includes the offline shell, planner, worker, styles, icons and fonts', async () => {
  const { stored } = await install();
  for (const name of ['index.html', 'app.js', 'core/analysis.js', 'core/planner.js', 'worker.js',
    'styles.css', 'workspace.css', 'inbox.css', 'lab.css', 'preview.js', 'delay-plot.js', 'delay-plot.css', 'insights.css',
    'review.js', 'review.css', 'compare.css', 'manifest.webmanifest', 'porsi.jpg',
    'fonts/dm-sans.woff2', 'fonts/plus-jakarta-sans.woff2']) {
    assert.ok(stored.has(scope + name), name);
  }
  assert.ok(!stored.has(scope + 'sw.js'));
});

test('installed and portable editions share the supplied JPEG and the bundle embeds it once', () => {
  const manifest = JSON.parse(readFileSync(new URL('../docs/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.ok(manifest.icons.some(icon => icon.src === './porsi.jpg' &&
    icon.sizes === '2048x2048' && icon.type === 'image/jpeg'));
  const logo = readFileSync(new URL('../docs/porsi.jpg', import.meta.url)).toString('base64');
  const html = readFileSync(new URL('../Porsi.html', import.meta.url), 'utf8');
  assert.ok(html.includes('href="data:image/jpeg;base64,' + logo + '"'));
  assert.equal(html.split(logo).length, 2);
  assert.ok(!html.includes('./porsi.jpg'));
});

test('offline reload normalizes query and fragment on root, index and asset requests', async () => {
  const { get } = await install();
  for (const path of ['', '#dispatch', '?query', '?query#dispatch', 'index.html?x=1#network']) {
    assert.equal(await get(path), 'index.html', path);
  }
  assert.equal(await get('worker.js?revision=next'), 'worker.js');
  assert.equal(await get('core/planner.js'), 'core/planner.js');
});

test('unrelated and non-GET requests pass through without a response', async () => {
  const { get } = await install();
  for (const path of ['unlisted', '../app.js', 'https://another.test/docs/worker.js']) {
    assert.equal(get(path), undefined);
  }
  assert.equal(get('index.html', 'POST'), undefined);
});

test('only an explicit update activates the waiting worker and cleanup stays inside its scope', async () => {
  const { send, calls, deleted } = await install();
  await send('message', { data: 'unrelated' });
  assert.deepEqual(calls, { claimed: 0, activated: 0 });
  await send('message', { data: 'activate' });
  assert.equal(calls.activated, 1);
  await send('activate');
  assert.equal(calls.claimed, 1);
  assert.deepEqual(deleted, ['porsi:' + scope + ':old']);
});

test('a waiting update leaves the active shift open until the user chooses to reload', async () => {
  const service = new EventTarget();
  const registration = new EventTarget();
  const messages = [];
  let reloads = 0;
  let apply;
  registration.waiting = { postMessage: msg => messages.push(msg) };
  service.controller = {};
  service.register = async () => registration;
  // Keep the mock page isolated from the Node globals used by the other tests.
  const page = {
    navigator: { serviceWorker: service },
    window: { isSecureContext: true },
    document: { documentElement: { hasAttribute: () => false } },
    location: { protocol: 'https:', reload: () => reloads++ },
  };
  const enable = runInNewContext('(' + enableUpdates.toString() + ')', page);
  enable(callback => { apply = callback; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof apply, 'function');
  service.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 0);
  assert.deepEqual(messages, []);
  apply();
  apply();
  assert.deepEqual(messages, ['activate']);
  service.dispatchEvent(new Event('controllerchange'));
  assert.equal(reloads, 1);
});
