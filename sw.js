/* ROMNIFLUX service worker: keeps the installed app fresh online and usable offline.
   Only same-origin app files are cached; Firebase and relay traffic passes through untouched. */
const CACHE = 'romniflux-shell-v105';
const ASSETS = [
  './', './index.html', './companion.html', './display.html', './manifest.webmanifest',
  './src/main.js', './src/engine/season.js', './src/engine/backdrops.js?v=1', './src/engine/countboard.js?v=2', './src/engine/third.js?v=1', './src/engine/stinger.js?v=1',
  './src/hymnbook.js',
  './src/engine/hymnboard.js',
  './src/engine/compositor.js', './src/engine/audio-desk.js', './src/engine/recorder.js', './src/engine/media.js', './src/engine/captions.js', './src/engine/ptz.js', './src/engine/autoframe.js', './src/engine/slideshow.js',
  './src/net/companion.js', './src/net/display.js', './src/net/whip.js', './src/net/remote.js', './remote.html',
  './vendor/qrcode.js', './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('romniflux-shell-') && k !== CACHE).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'reload' }).then(r => {
      if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
