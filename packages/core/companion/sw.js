const name = 'huandeng-tablet-companion-v2';
const files = ['./', './index.html', './app.js', './geometry.js'];
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(name)
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.delete('huandeng-tablet-companion-v1'),
      caches.delete('huandeng-tablet-autosync-v1'),
      caches.delete('huandeng-tablet-paired-v1'),
    ]),
  ),
);
self.addEventListener('fetch', (e) => {
  if (
    e.request.method !== 'GET' ||
    e.request.headers.has('Authorization') ||
    !files.some((file) => new URL(file, self.location.href).href === e.request.url)
  )
    return;
  e.respondWith(
    caches
      .open(name)
      .then((c) => c.match(e.request))
      .then((cached) => cached || fetch(e.request)),
  );
});
