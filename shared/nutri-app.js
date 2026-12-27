// shared/nutri-app.js
//
// Estrutura comum das telas da nutricionista: confere o login (só o UID dela
// entra), desenha o menu e liga o botão "Sair".

import { observarLogin, logout } from "./auth.js";
import { UID_NUTRICIONISTA } from "./firebase-config.js";
import { listarTodosClientes } from "./db.js";

const ITENS = [
  { id: "inicio", rotulo: "Início", href: "/nutri/dashboard.html" },
  { id: "clientes", rotulo: "Clientes", href: "/nutri/clientes.html" },
  { id: "agenda", rotulo: "Agenda", href: "/nutri/agenda.html" },
  { id: "financeiro", rotulo: "Financeiro", href: "/nutri/financeiro.html" },
  { id: "perfil", rotulo: "Meu perfil", href: "/nutri/perfil.html" },
  { id: "config", rotulo: "Configurações", href: "/nutri/configuracoes.html" },
];

export function desenharMenu(ativo) {
  const alvo = document.getElementById("menuNutri");
  if (!alvo) return;
  alvo.innerHTML = `
    <div class="menu-nutri-interno">
      <strong class="menu-marca">AppNutri</strong>
      <nav class="menu-links" aria-label="Menu principal">
        ${ITENS.map((i) => `<a href="${i.href}" class="${i.id === ativo ? "ativo" : ""}"${i.id === ativo ? ' aria-current="page"' : ""}>${i.rotulo}</a>`).join("")}
      </nav>
      ${document.getElementById("busca") ? "" : `<div class="busca-global" role="search">
        <input type="search" id="buscaGlobal" placeholder="Buscar cliente ( / )" aria-label="Buscar cliente" autocomplete="off"
          role="combobox" aria-expanded="false" aria-controls="buscaGlobalLista" aria-autocomplete="list">
        <ul id="buscaGlobalLista" class="busca-global-lista escondido" role="listbox"></ul>
      </div>`}
      <button type="button" class="sair" id="btnSair">Sair</button>
    </div>`;
  document.getElementById("btnSair").addEventListener("click", async () => {
    await logout();
    window.location.href = "/nutri/login.html";
  });
  ligarBuscaGlobal();
  ligarAtalhoBusca();
}

// ---------- Busca de cliente em qualquer página ----------
// A lista é lida uma vez, quando a nutricionista começa a buscar, e fica só na memória da página.
let clientesBusca = null;
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

async function garantirClientes() {
  if (clientesBusca) return clientesBusca;
  try {
    clientesBusca = (await listarTodosClientes()).filter((c) => c.statusAcompanhamento !== "excluido");
  } catch (e) {
    console.warn("Busca de clientes indisponível:", e); // tenta de novo no próximo foco
  }
  return clientesBusca || [];
}

export function filtrarClientes(lista, texto, max = 8) {
  const q = semAcento(texto).trim();
  if (!q) return [];
  return lista.filter((c) => semAcento((c.nome || "") + " " + (c.objetivo || "")).includes(q)).slice(0, max);
}

function ligarBuscaGlobal() {
  const campo = document.getElementById("buscaGlobal");
  const lista = document.getElementById("buscaGlobalLista");
  if (!campo || !lista) return;
  let itens = [], ativo = 0;

  const fechar = () => { lista.classList.add("escondido"); campo.setAttribute("aria-expanded", "false"); };
  const marcar = () => lista.querySelectorAll("[role=option]").forEach((li, i) => li.classList.toggle("ativo", i === ativo));
  const desenhar = () => {
    lista.replaceChildren();
    if (!campo.value.trim()) return fechar();
    if (!itens.length) {
      const vazio = document.createElement("li");
      vazio.className = "vazio"; vazio.textContent = "Nenhum cliente encontrado";
      lista.appendChild(vazio);
    }
    itens.forEach((c) => {
      const li = document.createElement("li"); li.setAttribute("role", "option");
      const a = document.createElement("a"); a.href = "/nutri/cliente.html?id=" + encodeURIComponent(c.id);
      const nome = document.createElement("strong"); nome.textContent = c.nome || "Sem nome";
      const sub = document.createElement("span"); sub.textContent = c.objetivo || "Sem objetivo definido";
      a.append(nome, sub); li.appendChild(a); lista.appendChild(li);
    });
    lista.classList.remove("escondido"); campo.setAttribute("aria-expanded", "true");
    ativo = 0; marcar();
  };

  campo.addEventListener("focus", () => { garantirClientes(); });
  campo.addEventListener("input", async () => {
    const todos = await garantirClientes();
    itens = filtrarClientes(todos, campo.value);
    desenhar();
  });
  campo.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!itens.length) return;
      e.preventDefault();
      ativo = (ativo + (e.key === "ArrowDown" ? 1 : itens.length - 1)) % itens.length; marcar();
    } else if (e.key === "Enter") {
      if (itens[ativo]) { e.preventDefault(); window.location.href = "/nutri/cliente.html?id=" + encodeURIComponent(itens[ativo].id); }
    } else if (e.key === "Escape") {
      campo.value = ""; itens = []; fechar(); campo.blur();
    }
  });
  campo.addEventListener("blur", () => setTimeout(fechar, 150));
}

// "/" ou Ctrl+K (⌘K) levam direto à busca (na lista de Clientes, ao campo da própria página, que já tem a sua).
function ligarAtalhoBusca() {
  document.addEventListener("keydown", (e) => {
    const alvo = document.getElementById("busca") || document.getElementById("buscaGlobal");
    if (!alvo) return;
    const digitando = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target && e.target.isContentEditable);
    const atalho = (e.key === "/" && !digitando && !e.ctrlKey && !e.metaKey && !e.altKey)
      || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k");
    if (atalho) { e.preventDefault(); alvo.focus(); alvo.select && alvo.select(); }
  });
}

// `ativo`: id do item do menu. `aoEntrar(user)` roda uma vez, já validado.
export function iniciarPaginaNutri(ativo, aoEntrar) {
  desenharMenu(ativo);
  let iniciou = false;
  observarLogin(async (user) => {
    if (!user) {
      window.location.href = "/nutri/login.html";
    } else if (user.uid !== UID_NUTRICIONISTA) {
      await logout(); // não é a nutricionista (ex.: um cliente)
      window.location.href = "/nutri/login.html";
    } else if (!iniciou) {
      iniciou = true;
      aoEntrar(user);
    }
  });
}
