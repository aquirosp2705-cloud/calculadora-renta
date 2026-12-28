/* Guarda la calculadora en el teléfono o la tableta para que abra también sin internet. No guarda ni envía datos de nadie.
   Al publicar una versión nueva, VERSION cambia aquí y en los «?v=» de index.html: se instala completa y reemplaza a la anterior. */
"use strict";
const VERSION = "2.2", CAJA = "renta-" + VERSION, V = "?v=" + VERSION, ESPERA = 3500;
const ARCHIVOS = ["./", "estilo.css" + V, "calculo.js" + V, "informe.js" + V, "pantalla.js" + V, "tablas.json", "manifest.webmanifest", "iconos/icono-180.png", "iconos/icono-192.png", "iconos/icono-512.png"];
const guardado = que => caches.open(CAJA).then(c => c.match(que));
const deLaRed = url => new Promise((ok, mal) => {        // con la red lenta o sin ella, se usa lo guardado
  const t = setTimeout(() => mal(new Error("red lenta")), ESPERA);
  fetch(url, {cache:"no-cache"}).then(r => { clearTimeout(t); if (r.ok) ok(r); else mal(new Error("respuesta " + r.status)); }, e => { clearTimeout(t); mal(e); });
});
self.addEventListener("install", e => e.waitUntil(caches.open(CAJA).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, {cache:"reload"})))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith("renta-") && k !== CAJA).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (e.request.mode === "navigate") e.respondWith(deLaRed(u.href).catch(async () => (await guardado("./")) || Response.error()));
  else if (u.pathname.endsWith("/tablas.json")) e.respondWith(deLaRed(u.href).then(async r => { const c = await caches.open(CAJA); await c.put("tablas.json", r.clone()); return r; }).catch(async () => (await guardado("tablas.json")) || Response.error()));
  else e.respondWith(guardado(e.request).then(r => r || fetch(e.request)));
});
