/* ============================================================
   نجم الجملة - Service Worker v2.0.1
   يوفّر العمل بدون إنترنت عبر تخزين ذكي تلقائي
   ============================================================ */

const CACHE_VERSION = 'najm-v2.0.1';
const CORE_CACHE = `${CACHE_VERSION}-core`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

// الملفات الأساسية (تُخزن عند التثبيت)
const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './icon.svg'
];

// مصادر CDN المطلوبة للعمل بدون إنترنت
const RUNTIME_ASSETS = [
    'https://cdn.tailwindcss.com',
    'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css',
    'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&display=swap'
];

// ============ Install ============
self.addEventListener('install', (event) => {
    console.log('[SW] Installing v2.0.1...');
    event.waitUntil(
        caches.open(CORE_CACHE)
            .then(cache => Promise.allSettled(
                CORE_ASSETS.map(url =>
                    cache.add(url).catch(e => console.warn('[SW] Skip:', url, e.message))
                )
            ))
            .then(() => caches.open(RUNTIME_CACHE))
            .then(cache => Promise.allSettled(
                RUNTIME_ASSETS.map(url =>
                    cache.add(url).catch(e => console.warn('[SW] CDN skip:', url))
                )
            ))
            .then(() => {
                console.log('[SW] Installed');
                return self.skipWaiting();
            })
    );
});

// ============ Activate ============
self.addEventListener('activate', (event) => {
    console.log('[SW] Activating...');
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key => !key.startsWith(CACHE_VERSION))
                    .map(key => {
                        console.log('[SW] Deleting old cache:', key);
                        return caches.delete(key);
                    })
            ))
            .then(() => {
                console.log('[SW] Activated');
                return self.clients.claim();
            })
    );
});

// ============ Fetch ============
self.addEventListener('fetch', (event) => {
    const { request } = event;

    // تجاهل غير GET
    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    // تجاهل protocols غير مدعومة
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // ====== 1. طلبات التنقل (فتح التطبيق) ======
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then(response => {
                    if (response.ok) {
                        const clone = response.clone();
                        caches.open(CORE_CACHE).then(c => c.put('./index.html', clone));
                    }
                    return response;
                })
                .catch(() => caches.match('./index.html'))
        );
        return;
    }

    // ====== 2. الباقي: Cache-First مع Runtime Fill ======
    event.respondWith(
        caches.match(request).then(cached => {
            if (cached) return cached;

            return fetch(request)
                .then(response => {
                    if (!response || !response.ok) return response;

                    // خزّن في Runtime Cache
                    if (response.type === 'basic' || response.type === 'cors') {
                        const clone = response.clone();
                        caches.open(RUNTIME_CACHE).then(c => c.put(request, clone));
                    }
                    return response;
                })
                .catch(err => {
                    console.warn('[SW] Fetch failed (offline):', request.url);

                    // fallback للصور
                    if (request.destination === 'image') {
                        return caches.match('./icon.svg');
                    }
                    throw err;
                });
        })
    );
});

// ============ Messages ============
self.addEventListener('message', (event) => {
    if (event.data === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    if (event.data === 'CLEAR_CACHE') {
        caches.keys().then(keys => keys.forEach(k => caches.delete(k)));
    }
});

// ============ Background Sync (اختياري) ============
self.addEventListener('sync', (event) => {
    console.log('[SW] Background sync:', event.tag);
});