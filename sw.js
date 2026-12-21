// App files: network first, saved copy when offline. Surah data has its version in the URL, so a saved copy never goes stale.
const SHELL = ["./", "index.html", "app.css", "state.js", "app.js", "account.js", "manifest.webmanifest", "icon.svg", "fonts/indopak-nastaleeq.woff2", "data/index.json"];
self.addEventListener("install", e => e.waitUntil(caches.open("shell").then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (url.pathname.startsWith("/api/")) return;      // account data is never cached
  const fixed = url.searchParams.has("v") || url.pathname.endsWith(".woff2");
  e.respondWith((async () => {
    const cache = await caches.open(url.searchParams.has("v") ? "data" : "shell");
    const save = async () => {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(cache.put(e.request, r.clone()));
      return r;
    };
    if (fixed) return await cache.match(e.request) || save();
    try { return await save(); }
    catch (err) { const hit = await cache.match(e.request); if (hit) return hit; throw err; }
  })());
});
