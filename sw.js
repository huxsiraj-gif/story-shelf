const CACHE = "story-shelf-v122";
const SHELL = ["./", "./index.html", "./app.js", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png", "./install-qr.svg", "./brand/background.jpg", "./brand/splash-art.svg", "./fonts/ThaanaNoor-Regular.woff2", "./fonts/ThaanaNoor-Bold.woff2", "./fonts/NotoSansThaana-Regular.woff2", "./fonts/NotoSansThaana-Bold.woff2", "./fonts/Outfit-600.woff2", "./fonts/Outfit-700.woff2", "./fonts/Barlow-600.woff2", "./fonts/Barlow-700.woff2", "./lib/pdf.min.mjs", "./lib/pdf.worker.min.mjs"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("story-shelf") && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Network first so updates show up; the saved copy is used when offline.
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  // Pages and the scripts and data that must match them are always checked with the server (GitHub tells browsers to reuse them for 10 minutes),
  // so a new version shows up the next time the app opens.
  const page = req.mode === "navigate" || /(\/|\.html|\.m?js|\.json|\.css)$/.test(new URL(req.url).pathname);
  e.respondWith(fetch(page ? new Request(req.url, { cache: "no-cache", credentials: "same-origin" }) : req).then(res => { const c = res.clone(); caches.open(CACHE).then(k => k.put(req, c)); return res; })
    .catch(() => caches.match(req).then(r => r || caches.match("./index.html"))));
});
