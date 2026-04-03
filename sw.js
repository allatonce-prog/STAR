// ============================================================
// STERLEIGH POS - Service Worker v2.0
// ============================================================
const CACHE_NAME = 'sterleigh-pos-v2';

// Only cache static CSS/JS assets — NEVER cache HTML pages
// (HTML pages contain auth redirects that must run fresh every time)
const STATIC_ASSETS = [
  '/css/main.css',
  '/js/config.js',
  '/js/auth.js',
  '/js/db.js',
  '/js/utils.js',
  '/pages/cashier/cashier.js',
  '/pages/admin/admin.js',
  '/pages/superadmin/superadmin.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(STATIC_ASSETS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  // Delete ALL old caches on activation
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.map(k => caches.delete(k)))
  ).then(() => caches.open(CACHE_NAME)));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = e.request.url;
  const isNavigation = e.request.mode === 'navigate';

  // NEVER intercept: navigation (HTML pages), Firebase, or googleapis
  if (isNavigation) return;
  if (url.includes('firebase') || url.includes('firestore') || url.includes('googleapis')) return;
  if (url.endsWith('.html')) return;

  // Cache-first for CSS/JS only
  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(res => {
        if (!res || res.status !== 200 || res.type !== 'basic') return res;
        const clone = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(e.request, clone));
        return res;
      }).catch(() => cached);
    })
  );
});
