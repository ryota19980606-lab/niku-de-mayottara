const CACHE_PREFIX = "niku-de-mayottara-";
const CACHE_NAME = CACHE_PREFIX + "v4";
const STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/icon.svg",
  "/youtube-avatar.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(precacheAppShell().then(() => self.skipWaiting()));
});

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(STATIC_ASSETS);

  const indexResponse = await fetch("/index.html", { cache: "no-store" });
  if (!indexResponse.ok) throw Error("App shell unavailable");
  await cacheAppShell(cache, indexResponse);
}

async function cacheAppShell(cache, response) {
  const html = await response.clone().text();
  const assets = Array.from(
    html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
    (match) => new URL(match[1], self.location.origin),
  )
    .filter((url) => url.origin === self.location.origin)
    .map((url) => url.pathname);
  if (!assets.some((path) => path.endsWith(".js"))) return;
  const missing = await Promise.all(
    assets.map(async (path) => ((await cache.match(path)) ? null : path)),
  );
  await cache.addAll(missing.filter(Boolean));
  await cache.put("/index.html", response);
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key.startsWith(CACHE_PREFIX))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/"))
    return;

  if (event.request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(event.request));
    return;
  }

  event.respondWith(cachedAsset(event.request));
});

async function cachedAsset(request) {
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  const cached = await cache?.match(request).catch(() => null);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (cache && response.ok)
      await cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch {
    return Response.error();
  }
}

async function networkFirstNavigation(request) {
  try {
    const response = await fetch(request, { cache: "no-store" });
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME).catch(() => null);
      await (cache && cacheAppShell(cache, response.clone()).catch(() => {}));
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME).catch(() => null);
    return (
      (await cache?.match("/index.html").catch(() => null)) || Response.error()
    );
  }
}
