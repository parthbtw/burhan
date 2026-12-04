// Burhan Verify service worker: the offline shell for the installed app (decision D-01).
// Scope: /verify. It never caches what a person checks: API calls are not stored, with one exception,
// the public Seal keys, which are needed to verify a sealed document offline.
// A service worker cannot read the app's translation files, so the offline page carries its own
// short text in both languages.

const VERSION = "burhan-verify-v2";
const PAGES = `${VERSION}-pages`;
const ASSETS = `${VERSION}-assets`;
const KEYS = `${VERSION}-keys`;
const JWKS_PATH = "/api/seal/jwks";

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Burhan</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: #f2e6df; color: #121214; font: 16px/1.5 system-ui, sans-serif; }
  main { max-width: 360px; margin: 16px; padding: 24px; border: 1px solid #e6e3ec; border-radius: 16px; background: #ffffff; }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0 0 16px; color: #55565f; }
  a { display: inline-block; padding: 12px 20px; border-radius: 999px; background: #121214; color: #ffffff; text-decoration: none; }
  section + section { margin-top: 24px; padding-top: 24px; border-top: 1px solid #eeecf2; }
</style>
</head>
<body>
<main>
  <section>
    <h1>You are offline</h1>
    <p>Burhan needs a connection to check a message. Nothing you typed was sent.</p>
    <a href="/verify">Try again</a>
  </section>
  <section dir="rtl" lang="ar">
    <h1>أنت غير متصل بالإنترنت</h1>
    <p>يحتاج برهان إلى اتصال للتحقق من رسالة. لم يُرسل شيء مما كتبته.</p>
    <a href="/verify">حاول مرة أخرى</a>
  </section>
</main>
</body>
</html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => !name.startsWith(VERSION)).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: cacheName === PAGES });
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Public Seal keys: fresh when online, the last copy when offline.
  if (url.pathname === JWKS_PATH) {
    event.respondWith(networkFirst(request, KEYS));
    return;
  }
  // Every other API call goes straight to the network and is never stored.
  if (url.pathname.startsWith("/api/")) return;

  // Screens: fresh when online, the last copy of that screen when offline, else the offline page.
  if (request.mode === "navigate") {
    event.respondWith(
      networkFirst(request, PAGES).catch(
        () => new Response(OFFLINE_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } }),
      ),
    );
    return;
  }

  // Built files and icons have their content in their name, so a stored copy never goes stale.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(request, ASSETS));
  }
});
