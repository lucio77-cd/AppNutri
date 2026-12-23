// shared/nutri-app.js
//
// Estrutura comum das telas da nutricionista: confere o login (só o UID dela
// entra), desenha o menu e liga o botão "Sair".

import { observarLogin, logout } from "./auth.js";
import { UID_NUTRICIONISTA } from "./firebase-config.js";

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
      <button type="button" class="sair" id="btnSair">Sair</button>
    </div>`;
  document.getElementById("btnSair").addEventListener("click", async () => {
    await logout();
    window.location.href = "/nutri/login.html";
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
