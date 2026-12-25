const FILES = ['./', 'index.html', 'style.css', 'config.js', 'app.js', 'manifest.json'];
self.addEventListener('install', (e) => e.waitUntil(caches.open('campuspulse-v4').then((c) => c.addAll(FILES))));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
