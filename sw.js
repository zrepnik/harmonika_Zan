/* Service worker: aplikacija deluje tudi brez interneta.
   Ob vsaki spremembi datotek povečaj VERSION, da se telefon posodobi. */
const VERSION = 'repertoar-v6';
const ASSETS = [
  './',
  'index.html',
  'css/styles.css',
  'js/youtube.js',
  'js/audio.js',
  'js/analiza.js',
  'js/vendor/signalsmith-stretch.js',
  'js/app.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Lastne datoteke: najprej omrežje (da dobiš posodobitve), ob napaki predpomnilnik
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
    );
    return;
  }

});
