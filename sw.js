// 앱 화면 파일만 저장합니다. 구글 지도와 가게 정보는 저장하지 않습니다.
const CACHE = 'matzip-v1';
const FILES = ['./', 'style.css', 'app.js', 'logic.js', 'google.js', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  // 같은 github.io 주소를 쓰는 다른 앱의 저장 파일은 건드리지 않습니다.
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('matzip-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).catch(async () => (await (await caches.open(CACHE)).match(e.request, { ignoreSearch: true })) || Response.error()));
});
