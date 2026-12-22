// App files: network first, saved copy when offline. Surah data has its version in the URL, so a saved copy never goes stale.
const SHELL = ["./", "index.html", "app.css", "state.js", "app.js", "account.js", "manifest.webmanifest", "icon.svg", "fonts/indopak-nastaleeq.woff2", "data/index.json"];
self.addEventListener("install", e => e.waitUntil(caches.open("shell").then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (url.pathname.startsWith("/api/")) return;      // account data is never cached
  const fixed = url.searchParams.has("v") || url.pathname.endsWith(".woff2");
  const key = fixed ? e.request : url.origin + url.pathname;      // app.css?b=1 and app.css?b=2 are the same saved file
  e.respondWith((async () => {
    const cache = await caches.open(url.searchParams.has("v") ? "data" : "shell");
    const save = async () => {
      // "no-cache": always ask whether the file changed, so an update never mixes old and new app files
      const r = await (fixed ? fetch(e.request) : fetch(e.request, { cache: "no-cache" }));
      if (r.ok) e.waitUntil(cache.put(key, r.clone()));
      return r;
    };
    if (fixed) return await cache.match(e.request) || save();
    try { return await save(); }
    catch (err) { const hit = await cache.match(key); if (hit) return hit; throw err; }
  })());
});
