/* ============================================================
   نجم الجملة - Service Worker (الإصدار 3.0)
   وظيفته: تخزين ملفات التطبيق ليعمل بدون إنترنت
   ============================================================ */

// 1. اسم الكاش (إذا قمت بتحديث التطبيق لاحقاً، قم بتغيير الرقم من v3 إلى v4)
const CACHE_VERSION = 'najm-v3.0';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const CDN_CACHE = `${CACHE_VERSION}-cdn`;

// 2. الملفات الأساسية التي يجب تخزينها فوراً عند تثبيت التطبيق
const CORE_FILES = [
    './',
    './index.html',
    './manifest.json',
    './icon-192.png',
    './icon-512.png'
];

// 3. المكتبات الخارجية (سنحاول تحميلها مسبقاً لتسريع التطبيق)
const CDN_FILES = [
    'https://cdn.tailwindcss.com',
    'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css',
    'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800;900&display=swap'
];

// ============================================================
// خطوة التثبيت (Install): يتم تنزيل الملفات وتخزينها
// ============================================================
self.addEventListener('install', (event) => {
    console.log('[SW] جاري تثبيت Service Worker...');
    
    event.waitUntil(
        // تخزين الملفات الأساسية
        caches.open(STATIC_CACHE).then((cache) => {
            console.log('[SW] تخزين الملفات الأساسية');
            return cache.addAll(CORE_FILES);
        }).then(() => {
            // محاولة تخزين مكتبات CDN (لا نوقف التثبيت إذا فشل أحدها)
            return caches.open(CDN_CACHE).then((cache) => {
                return Promise.allSettled(
                    CDN_FILES.map(url => 
                        cache.add(url).catch(err => console.log('[SW] فشل تخزين:', url))
                    )
                );
            });
        }).then(() => {
            console.log('[SW] ✅ اكتمل التثبيت بنجاح');
            // تفعيل الـ Service Worker فوراً بدون انتظار إغلاق التطبيق
            return self.skipWaiting();
        })
    );
});

// ============================================================
// خطوة التنشيط (Activate): حذف الكاش القديم عند التحديث
// ============================================================
self.addEventListener('activate', (event) => {
    console.log('[SW] جاري تنشيط Service Worker...');
    
    event.waitUntil(
        caches.keys().then((cacheNames) => {
            return Promise.all(
                cacheNames.map((cacheName) => {
                    // إذا كان اسم الكاش لا يطابق النسخة الحالية، قم بحذفه
                    if (cacheName !== STATIC_CACHE && cacheName !== CDN_CACHE) {
                        console.log('[SW] حذف الكاش القديم:', cacheName);
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => {
            console.log('[SW] ✅ التنشيط جاهز');
            // السيطرة على جميع الصفحات المفتوحة فوراً
            return self.clients.claim();
        })
    );
});

// ============================================================
// خطوة جلب البيانات (Fetch): كيف يتعامل التطبيق مع الطلبات
// ============================================================
self.addEventListener('fetch', (event) => {
    const request = event.request;

    // تجاهل الطلبات التي ليست من نوع GET (مثل طلبات POST)
    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    // تجاهل روابط المتصفح الداخلية
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // --------------------------------------------------------
    // الحالة 1: طلبات التنقل (فتح الصفحات والروابط الداخلية)
    // --------------------------------------------------------
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    // إذا كان هناك إنترنت، جلب الصفحة وتحديث الكاش
                    const clone = response.clone();
                    caches.open(STATIC_CACHE).then(cache => cache.put(request, clone));
                    return response;
                })
                .catch(() => {
                    // إذا كان هناك انقطاع في الإنترنت، استخدم النسخة المخزنة
                    return caches.match(request).then(cached => {
                        if (cached) return cached;
                        return caches.match('./index.html');
                    });
                })
        );
        return;
    }

    // --------------------------------------------------------
    // الحالة 2: الملفات الأخرى (الصور، الخطوط، مكتبات CDN)
    // --------------------------------------------------------
    event.respondWith(
        caches.match(request).then((cachedResponse) => {
            // إذا كانت الملف موجود في الكاش، استخدمه فوراً (للسرعة)
            if (cachedResponse) {
                // تحديث الملف في الخلفية إذا كان هناك إنترنت (Stale-While-Revalidate)
                fetch(request).then((networkResponse) => {
                    if (networkResponse && networkResponse.status === 200) {
                        caches.open(CDN_CACHE).then(cache => cache.put(request, networkResponse));
                    }
                }).catch(() => { /* تجاهل خطأ الاتصال بالإنترنت */ });

                return cachedResponse;
            }

            // إذا لم يكن موجوداً في الكاش، اجلبه من الإنترنت وخزنه
            return fetch(request).then((networkResponse) => {
                // لا تقم بتخزين الاستجابات غير الناجحة
                if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic' && networkResponse.type !== 'cors') {
                    return networkResponse;
                }

                const responseToCache = networkResponse.clone();
                const cacheName = url.origin.includes(location.origin) ? STATIC_CACHE : CDN_CACHE;
                
                caches.open(cacheName).then((cache) => {
                    cache.put(request, responseToCache);
                });

                return networkResponse;
            }).catch(() => {
                // إذا فشل الاتصال وكان الطلب لصورة، أعرض أيقونة التطبيق كبديل
                if (request.destination === 'image') {
                    return caches.match('./icon-192.png');
                }
            });
        })
    );
});

// ============================================================
// استقبال رسائل من التطبيق (لتحديث الـ SW فوراً)
// ============================================================
self.addEventListener('message', (event) => {
    if (event.data === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});
