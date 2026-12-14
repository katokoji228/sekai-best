const PREFIX = "sekai-best-pwa-";
const CACHE = `${PREFIX}v4`;
const FILES = ["./", "./index.html", "./style.css", "./app.js", "./distribution-history.js", "./manifest.webmanifest", "./icon.svg"];
const appFiles = new Set(FILES.map(file => new URL(file, self.registration.scope).href));

self.addEventListener("install", event => {
  const requests = [...appFiles].map(url => new Request(url, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key))
  )));
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  url.search = "";
  if (event.request.method !== "GET" || !appFiles.has(url.href)) return;
  event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(url.href)) || fetch(event.request)));
});
