// Hunt Log service worker: keeps the app itself on the phone so the field log opens with no signal.
const VERSION = 'huntlog-v4';
const SHELL = ['./', './index.html', './app.js?v=2026-12-12.3', './core.js?v=2026-12-12.3', './config.js', './vendor/supabase.js',
  './vendor/mapbox-gl.js', './vendor/mapbox-gl.css', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-180.png'];
self.addEventListener('install', e => {
  // cache:'reload' skips the browser's HTTP cache so a new version never installs stale files
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isFont) return; // Supabase and Mapbox go straight to the network
  // Serve the saved copy right away, refresh it in the background when online.
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(req, {ignoreSearch: sameOrigin && url.pathname.endsWith('/')});
    const net = fetch(sameOrigin ? new Request(req, {cache: 'no-cache'}) : req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const res = await net;
    if (res) return res;
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
    return Response.error();
  }));
});
