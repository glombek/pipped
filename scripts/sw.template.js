// Filled in by scripts/service-worker.ts.
const SHELL = 'pipped-app-__VERSION__';
const FILES = __FILES__;
const base = new URL(self.registration.scope);

self.addEventListener('install', (event) => {
  // `reload` skips the browser's own cache, so a new version never saves an old file.
  const requests = FILES.map((file) => new Request(new URL(file, base), { cache: 'reload' }));
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Only old copies of the app. Challenges and, later, the engine live in caches of their own.
      for (const name of await caches.keys()) {
        if (name.startsWith('pipped-app-') && name !== SHELL) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// The page asks for this once the player agrees, never in the middle of a round.
self.addEventListener('message', (event) => {
  if (event.data === 'update') self.skipWaiting();
});

/** The saved file for an address. The query only matters to the page, so it is ignored. */
function fileFor(url) {
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return undefined;
  const path = url.pathname.slice(base.pathname.length);
  return [path || 'index.html', `${path}.html`].find((file) => FILES.includes(file));
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const file = fileFor(new URL(event.request.url));
  if (!file) return; // Challenges are saved by the page itself.
  event.respondWith(
    caches
      .open(SHELL)
      .then((cache) => cache.match(new URL(file, base).href))
      .then((saved) => saved ?? fetch(event.request)),
  );
});
