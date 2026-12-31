/* Caches app files only. Your financial data lives in IndexedDB and is never put in this cache.
   Change VERSION whenever you upload new files. */
const VERSION = 'expense-v1';
const FILES = ['./', 'index.html', 'offline.html', 'app.css', 'core.js', 'db.js', 'app.js', 'manifest.json',
  'bootstrap.min.css', 'bootstrap.bundle.min.js', 'bootstrap-icons.min.css', 'bootstrap-icons.woff2', 'chart.umd.js',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('expense-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache =>
    (await cache.match(req, { ignoreSearch: true })) ||
    fetch(req).catch(() => req.mode === 'navigate' ? cache.match('offline.html') : Response.error())));
});
