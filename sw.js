/* All-Home Service Worker — network-first (immer frisch, offline Fallback) */
var CACHE = "allhome-shell-v74";
/* Gleiche Domain wie AllTrack: der Cache-Speicher ist geteilt, aufgeräumt wird nur der eigene */
var PREFIX = "allhome-shell-";

self.addEventListener("install", function (e) {
  /* index.html und die Skripte, die sie nennt (app.js, lib/), jeweils mit Prüfsumme: danach startet die App auch ohne Netz */
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return fetch(new Request("./index.html", { cache: "reload" })).then(function (r) {
      if (!r.ok) throw new Error("index.html " + r.status);
      return c.put("./index.html", r.clone()).then(function () { return r.text(); });
    }).then(function (h) {
      var l = [];
      h.replace(/<script src="([^"]+)" integrity="([^"]+)"/g, function (m, src, sri) { l.push(new Request(src, { integrity: sri })); return m; });
      return c.addAll(l);
    });
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin !== location.origin) return; /* Supabase & CDNs nie anfassen */
  /* Programm und Bibliothek ändern mit dem Inhalt auch ihre Adresse: aus dem Speicher, ohne das Netz zu fragen.
     Vom Netz geholt wird mit der Prüfsumme der Seite – eine falsche Fassung kommt so nie in den Speicher. */
  if (e.request.integrity) {
    e.respondWith(caches.match(e.request).then(function (m) {
      return m || fetch(e.request).then(function (resp) {
        if (resp.ok) { var copy = resp.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
        return resp;
      });
    }));
    return;
  }
  /* Die Seite selbst (und .json) immer beim Server nachfragen: GitHub Pages erlaubt sonst 10 Minuten
     Zwischenspeicher – die App zeigte dann nach einem Update noch die alte Fassung. Unverändert = kurze 304-Antwort. */
  var frisch = e.request.mode === "navigate" || /\/(index\.html)?$/.test(url.pathname) || /\.json$/.test(url.pathname);
  e.respondWith(
    fetch(frisch ? new Request(e.request, { cache: "no-cache" }) : e.request).then(function (resp) {
      /* Nur gute Antworten merken – eine Fehlerseite darf die letzte gute Fassung nicht überschreiben */
      if (resp.ok) {
        var copy = resp.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return resp;
    }).catch(function () {
      /* Nur Seitenaufrufe fallen auf die App zurück – für Daten und Bilder wäre die HTML-Seite eine falsche Antwort */
      return caches.match(e.request).then(function (m) { return m || (e.request.mode === "navigate" ? caches.match("./index.html") : Response.error()); });
    })
  );
});
