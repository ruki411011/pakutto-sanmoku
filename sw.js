// 電波がなくても遊べるように、ゲームのファイルを端末に保存する
const ASSETS = [
  './', 'style.css', 'app.js', 'rules.js', 'ai.js', 'ai-worker.js',
  'room.js', 'net.js', 'peerjs.min.js',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
];
const CACHE = 'pakutto-v3';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// まず新しいものを取りに行き、つながらないときだけ保存した分を使う
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(
    // 端末に残った古いファイルを使わないよう、毎回サーバーに確かめる
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});
