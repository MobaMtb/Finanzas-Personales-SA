// Service worker de Finanzas: permite instalar la app y que abra aunque la señal esté mala.
// Los datos (Supabase) NO se guardan aquí: siempre van directo a internet.
const CACHE = "finanzas-v3";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon-192.png"])));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  // Solo archivos de la propia app (nada de Supabase ni Google Fonts)
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  // Páginas: primero internet (para tener siempre la última versión); si no hay, la guardada
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(CACHE).then((c) => c.put("/", copia));
          }
          return res;
        })
        .catch(() => caches.match("/"))
    );
    return;
  }

  // JS, CSS e íconos: primero lo guardado (Vite les pone un hash en el nombre, así que no quedan viejos)
  e.respondWith(
    caches.match(req).then((guardado) =>
      guardado ||
      fetch(req).then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copia));
        }
        return res;
      })
    )
  );
});
