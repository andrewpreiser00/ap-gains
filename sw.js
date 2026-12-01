/*
  AP Gains: offline support.

  After the first load every app file is kept on the phone, so the app opens
  with no signal. Each file is served from the phone straight away, and when
  there is signal a fresh copy is fetched quietly for the next launch.
  Your saved workouts are not stored here; they live in the browser's own
  storage and are never touched by this file.
*/
var CACHE = 'ap-gains-files-v4';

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
  var isNav = req.mode === 'navigate';
  var key = isNav ? './' : req;
  var isIcon = url.pathname.indexOf('/icons/') >= 0;

  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(key, { ignoreSearch: true }).then(function (hit) {
        var fresh = fetch(isNav ? new Request('./', { cache: 'no-cache' }) : new Request(req.url, { cache: 'no-cache' }))
          .then(function (res) {
            if (res && res.ok && !res.redirected) cache.put(key, res.clone());
            return res;
          });

        if (isIcon && hit) {
          event.waitUntil(fresh.catch(function () { return null; }));
          return hit;
        }

        // For app code & HTML: try network first (1.5s cap) so updates land immediately,
        // falling back to the cached copy when offline or on slow gym signal.
        var fallback = function () {
          if (hit) return hit;
          return new Response('AP Gains is offline and this file is not saved on the phone yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        };
        if (!hit) return fresh.catch(fallback);

        return new Promise(function (resolve) {
          var settled = false;
          var timer = setTimeout(function () {
            if (!settled) { settled = true; resolve(hit); }
          }, 1500);

          fresh.then(function (res) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(res && res.ok ? res : hit);
            }
          }, function () {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(hit);
            }
          });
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
