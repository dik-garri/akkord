// Офлайн-кэш: при изменении файлов увеличить VERSION
const VERSION = 'akkord-v2';
const ASSETS = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/chords.js', 'js/tuner.js',
  'data/songs.js', 'data/chord-shapes.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Свои файлы: сначала кэш, в фоне обновляем. Чужие (аудио/PDF) — только сеть.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const key = url.pathname.endsWith('/') ? './' : e.request;
      const hit = await cache.match(key, { ignoreSearch: true });
      const net = fetch(e.request).then((res) => {
        if (res.ok) cache.put(key, res.clone());
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
