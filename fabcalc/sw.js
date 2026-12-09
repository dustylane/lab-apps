/* FabCalc offline cache (only active when hosted over http/https). Bump VERSION when files change. */
var VERSION = 'fabcalc-v2';
var FILES = ['./', './index.html', './css/app.css', './icon.svg', './manifest.webmanifest',
  './js/core/units.js', './js/core/catalog.js', './js/core/model.js', './js/core/cutopt.js', './js/core/lighting.js', './js/core/roofing.js', './js/core/pricing.js', './js/core/templates.js',
  './js/ui/render.js', './js/ui/app.js'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
// network-first so updates show up; cache is the offline fallback
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(function (r) { var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put(e.request, copy); }); return r; }).catch(function () { return caches.match(e.request); }));
});
