// npm run build refreshes the asset list and version together.
const VERSION = 'e3017ca56f2eda11677c';
const ASSETS = ["app.js","art.js","compare.css","core/agent.js","core/analysis.js","core/commands.js","core/intake.js","core/persistence.js","core/planner.js","core/state.js","core/verify.js","data/shift.js","data/utterances.js","database.js","delay-plot.css","delay-plot.js","fonts/dm-sans-LICENSE.txt","fonts/dm-sans.woff2","fonts/plus-jakarta-sans-LICENSE.txt","fonts/plus-jakarta-sans.woff2","icons/maskable-512.png","icons/porsi-192.png","icons/porsi-512.png","inbox.css","inbox.js","index.html","insights.css","insights.js","lab.css","lab.js","manifest.webmanifest","porsi.jpg","porsi.svg","preview.js","pwa.js","review.css","review.js","routes.js","scooter.svg","styles.css","team.js","ui.js","views.js","worker.js","workspace.css"];

const scope = self.registration.scope;
const prefix = 'porsi:' + scope + ':';
const current = prefix + VERSION;
const urls = new Set(ASSETS.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  // Cache.addAll is atomic. An interrupted update leaves the active cache intact.
  event.waitUntil(caches.open(current).then(cache =>
    cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('message', event => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== current) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  const key = url.href === scope ? new URL('index.html', scope).href : url.href;
  if (!urls.has(key)) return;
  event.respondWith(caches.open(current)
    .then(cache => cache.match(key))
    .then(hit => hit || fetch(event.request)));
});
