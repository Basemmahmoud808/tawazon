/* ═══════════════════════════════════════════════════════════════════════════
   توازن — Service Worker
   يتيح العمل بدون إنترنت ويخزن الموارد الأساسية في الـ Cache
   ═══════════════════════════════════════════════════════════════════════════ */

const CACHE_NAME = "tawazon-v3";

const CORE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
];

// ─── Install: تخزين الموارد الأساسية ─────────────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(CORE_ASSETS).catch(() => Promise.resolve());
    })
  );
  self.skipWaiting();
});

// ─── Activate: حذف الـ Cache القديمة ─────────────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// ─── Fetch: Network First مع تجاهل Firebase والـ APIs الخارجية ───────────────
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  if (
    url.hostname.includes("firebaseapp.com") ||
    url.hostname.includes("firebaseio.com") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("google.com") ||
    url.hostname.includes("gstatic.com") ||
    url.hostname.includes("ipify.org") ||
    url.hostname.includes("ipapi.co") ||
    url.hostname.includes("aladhan.com") ||
    url.hostname.includes("alquran.cloud") ||
    url.hostname.includes("framerusercontent.com")
  ) {
    return;
  }

  // Always check the network freshly for navigation requests so new builds load cleanly
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request, { cache: "no-cache" })
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/index.html", clone));
          }
          return response;
        })
        .catch(() => caches.match("/index.html").then((c) => c || new Response("غير متاح offline", { status: 503 })))
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === "basic") {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || new Response("غير متاح offline", { status: 503 }))
      )
  );
});
