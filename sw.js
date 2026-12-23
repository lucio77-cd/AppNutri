// sw.js — service worker do AppNutri.
//
// Objetivo: o app abrir mesmo sem internet (casca do app) e atualizar sozinho
// a cada deploy. Estratégia:
//  - páginas, CSS e JS do próprio site: REDE PRIMEIRO (sempre a versão nova quando
//    online) e, sem rede, a última cópia guardada;
//  - bibliotecas do Firebase (gstatic, versão fixa na URL): cache primeiro;
//  - /api e qualquer outro domínio (Firestore, Auth): nunca passam pelo cache,
//    então dados de clientes não ficam guardados pelo service worker.

const VERSAO = "appnutri-v1";
const CASCA = `${VERSAO}-casca`;
const BIBLIOTECAS = `${VERSAO}-libs`;
const OFFLINE = "/offline.html";

self.addEventListener("install", (evento) => {
  evento.waitUntil(caches.open(CASCA).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((nomes) => Promise.all(nomes.filter((n) => !n.startsWith(VERSAO)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evento) => {
  const req = evento.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith("/api/")) return; // nunca guardar respostas da API
    evento.respondWith(redePrimeiro(req));
    return;
  }
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    evento.respondWith(cachePrimeiro(req));
  }
  // demais origens (Firestore, Auth...): comportamento normal do navegador
});

async function redePrimeiro(req) {
  const cache = await caches.open(CASCA);
  try {
    const resposta = await fetch(req);
    if (resposta.ok && resposta.type === "basic") cache.put(req, resposta.clone());
    return resposta;
  } catch (_) {
    const guardada = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
    if (guardada) return guardada;
    if (req.mode === "navigate") return (await cache.match(OFFLINE)) || Response.error();
    return Response.error();
  }
}

async function cachePrimeiro(req) {
  const cache = await caches.open(BIBLIOTECAS);
  const guardada = await cache.match(req);
  if (guardada) return guardada;
  const resposta = await fetch(req);
  if (resposta.ok) cache.put(req, resposta.clone());
  return resposta;
}
