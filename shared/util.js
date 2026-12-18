// shared/util.js
//
// Pequenas funções de apoio usadas nas telas da nutricionista.

export function escaparHtml(valor) {
  const mapa = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(valor ?? "").replace(/[&<>"']/g, (c) => mapa[c]);
}

const doisDigitos = (n) => String(n).padStart(2, "0");

// "AAAA-MM-DD" da data local (não UTC).
export function hojeISO(data = new Date()) {
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}`;
}

// "AAAA-MM" da data local.
export function mesISO(data = new Date()) {
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}`;
}

// Soma `n` meses a "AAAA-MM" (n pode ser negativo).
export function somarMes(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + n, 1);
  return mesISO(d);
}

export function nomeDoMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  const nome = new Date(a, m - 1, 1).toLocaleDateString("pt-BR", { month: "long" });
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${a}`;
}

// "AAAA-MM-DD" -> "dd/mm/aaaa"
export function formatarDataISO(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function formatarMoeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// Converte "1.234,56", "150" ou "150,5" em número (NaN se inválido).
export function lerValor(texto) {
  const limpo = String(texto ?? "").trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  return limpo === "" ? NaN : Number(limpo);
}

// Dias entre hoje e "AAAA-MM-DD" (negativo = no passado).
export function diasAte(iso) {
  const alvo = new Date(`${iso}T00:00:00`);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.round((alvo - hoje) / 86400000);
}

export function somenteDigitos(texto) {
  return String(texto ?? "").replace(/\D/g, "");
}

// Link do WhatsApp com mensagem pronta (telefone brasileiro, com ou sem DDI).
export function linkWhatsapp(telefone, mensagem) {
  let n = somenteDigitos(telefone);
  if (n.length < 10) return null;
  if (!n.startsWith("55")) n = "55" + n;
  return `https://wa.me/${n}?text=${encodeURIComponent(mensagem || "")}`;
}

// Baixa um texto como arquivo (CSV, JSON...).
export function baixarArquivo(nome, conteudo, tipo = "text/plain") {
  const blob = new Blob([conteudo], { type: `${tipo};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Célula de CSV segura (aspas, separador e proteção contra fórmulas do Excel).
export function celulaCsv(valor) {
  let s = String(valor ?? "");
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
}
