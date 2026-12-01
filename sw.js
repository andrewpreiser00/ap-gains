/*
  AP Gains: offline support.

  After the first load every app file is kept on the phone, so the app opens
  with no signal. Each file is served from the phone straight away, and when
  there is signal a fresh copy is fetched quietly for the next launch.
  Your saved workouts are not stored here; they live in the browser's own
  storage and are never touched by this file.
*/
var CACHE = 'ap-gains-files-v2';

var FILES = [
  './',
  'index.html',
  'styles.css',
  'program.js',
  'reader.js',
  'store.js',
  'app.js',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/favicon-32.png'
];

// Fetch every app file fresh and keep it.
function fillCache() {
  return caches.open(CACHE).then(function (cache) {
    return Promise.all(FILES.map(function (file) {
      return fetch(new Request(file, { cache: 'reload' })).then(function (res) {
        if (!res || !res.ok) throw new Error('Could not fetch ' + file);
        return cache.put(file, res);
      });
    }));
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(fillCache().then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE && key.indexOf('ap-gains-files-') === 0) return caches.delete(key);
        return null;
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Opening the app (any address inside it) always gets the app page.
  var key = req.mode === 'navigate' ? './' : req;

  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(key, { ignoreSearch: true }).then(function (hit) {
        var fresh = fetch(req.mode === 'navigate' ? new Request('./', { cache: 'no-cache' }) : new Request(req.url, { cache: 'no-cache' }))
          .then(function (res) {
            if (res && res.ok && !res.redirected) cache.put(key, res.clone());
            return res;
          });
        if (hit) {
          // Serve from the phone now, update quietly in the background.
          event.waitUntil(fresh.catch(function () { return null; }));
          return hit;
        }
        return fresh.catch(function () {
          return new Response('AP Gains is offline and this file is not saved on the phone yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        });
      });
    })
  );
});

// Settings > "Check for update" asks for a full refresh of the saved files.
self.addEventListener('message', function (event) {
  if (!event.data || event.data.type !== 'refresh') return;
  var port = event.ports && event.ports[0];
  var done = fillCache().then(
    function () { if (port) port.postMessage({ ok: true }); },
    function () { if (port) port.postMessage({ ok: false }); }
  );
  if (event.waitUntil) event.waitUntil(done);
});
