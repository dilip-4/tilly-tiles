/**
 * Offline support. The build fills in `__PRECACHE__` with every file of the
 * app (code, physics WebAssembly, icons) and `__VERSION__` with a hash of
 * them, so each release gets its own cache and old ones are cleaned up.
 * Nothing is ever fetched from another site.
 */
declare const self: ServiceWorkerGlobalScope;
declare const __PRECACHE__: string[];
declare const __VERSION__: string;

const CACHE = `tilly-${__VERSION__}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(__PRECACHE__)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tilly-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** The page asks the new version to take over (only between plays). */
self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting') void self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // The server's answers, and the pages that aren't the game, always come from the network.
  const path = new URL(req.url).pathname.slice(new URL(self.registration.scope).pathname.length);
  if (/^(api\/|admin\b|privacy\b)/.test(path)) return;
  // Pages: the cached app shell (works with no network at all). Kept as './', not './index.html': some
  // hosts redirect that one, and a browser won't open a page from a redirected copy.
  if (req.mode === 'navigate') {
    e.respondWith(caches.match('./', { ignoreSearch: true, ignoreVary: true }).then((r) => r ?? fetch(req)));
    return;
  }
  // Files: cache first; anything new gets stored for next time.
  e.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ??
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
export {}; // a module, so `self` above is this worker
