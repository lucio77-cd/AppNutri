// shared/pwa.js
//
// Torna o AppNutri instalável: registra o service worker e oferece a instalação.
//  - Android, Windows (Chrome/Edge) e Mac (Chrome/Edge): botão "Instalar" usando o
//    aviso nativo do navegador (beforeinstallprompt);
//  - iPhone/iPad (Safari): não existe aviso nativo, então mostramos o passo a passo
//    "Compartilhar → Adicionar à Tela de Início".
// Se já estiver instalado (modo standalone), não mostra nada.

const CHAVE_DISPENSAR = "appnutri.pwa.dispensado";
const DIAS_SILENCIO = 14;

function emModoApp() {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.matchMedia("(display-mode: window-controls-overlay)").matches
    || window.navigator.standalone === true;
}

function dispensadoRecentemente() {
  try {
    const t = Number(localStorage.getItem(CHAVE_DISPENSAR));
    return t && Date.now() - t < DIAS_SILENCIO * 86400000;
  } catch (_) { return false; }
}

function dispensar() {
  try { localStorage.setItem(CHAVE_DISPENSAR, String(Date.now())); } catch (_) {}
}

function ehIOS() {
  const ua = navigator.userAgent || "";
  // iPadOS 13+ se apresenta como Mac com tela sensível ao toque
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function mostrarBanner({ texto, botao, aoClicar }) {
  if (document.getElementById("bannerPwa")) return;
  const caixa = document.createElement("div");
  caixa.id = "bannerPwa";
  caixa.className = "pwa-banner";
  caixa.setAttribute("role", "region");
  caixa.setAttribute("aria-label", "Instalar aplicativo");
  const p = document.createElement("p");
  p.textContent = texto;
  caixa.appendChild(p);
  const acoes = document.createElement("div");
  acoes.className = "pwa-banner-acoes";
  if (botao) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pwa-banner-instalar";
    b.textContent = botao;
    b.addEventListener("click", async () => { await aoClicar(); caixa.remove(); });
    acoes.appendChild(b);
  }
  const fechar = document.createElement("button");
  fechar.type = "button";
  fechar.className = "pwa-banner-fechar";
  fechar.textContent = botao ? "Agora não" : "Entendi";
  fechar.addEventListener("click", () => { dispensar(); caixa.remove(); });
  acoes.appendChild(fechar);
  caixa.appendChild(acoes);
  document.body.appendChild(caixa);
}

export function iniciarPwa() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("Service worker não registrado:", e));
    });
  }
  if (emModoApp()) return;

  let aviso = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    aviso = e;
    window.__instalarApp = async () => { aviso.prompt(); await aviso.userChoice; aviso = null; };
    window.dispatchEvent(new Event("appnutri:instalavel"));
    if (dispensadoRecentemente()) return;
    mostrarBanner({
      texto: "Instale o AppNutri neste aparelho para abrir direto, sem digitar o endereço.",
      botao: "Instalar",
      aoClicar: window.__instalarApp,
    });
  });
  window.addEventListener("appinstalled", () => {
    const b = document.getElementById("bannerPwa");
    if (b) b.remove();
    dispensar();
  });

  if (ehIOS() && !dispensadoRecentemente()) {
    // No iPhone/iPad a instalação é manual, pelo botão Compartilhar do Safari.
    mostrarBanner({
      texto: "Para instalar no iPhone/iPad: toque em Compartilhar (quadrado com seta) e depois em “Adicionar à Tela de Início”.",
      botao: null,
    });
  }
}

iniciarPwa();
