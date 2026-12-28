// shared/nutri-db.js
//
// Dados exclusivos da nutricionista: perfil/configurações, financeiro e agenda.
// (Clientes, cardápios etc. continuam em shared/db.js.)

import { db, UID_NUTRICIONISTA } from "./firebase-config.js";
import {
  collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  query, where, orderBy, limit, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

// ---------------- Perfil e configurações ----------------
// Um único documento: config/nutricionista.

export const CONFIG_PADRAO = {
  perfil: { nome: "", crn: "", email: "", telefone: "", endereco: "", chavePix: "" },
  precos: { consulta: 0, retorno: 0 },
  planos: [], // [{ id, nome, valor }]
  diasSemCheckin: 2,
};

export async function obterConfig() {
  const snap = await getDoc(doc(db, "config", "nutricionista"));
  const d = snap.exists() ? snap.data() : {};
  return {
    perfil: { ...CONFIG_PADRAO.perfil, ...(d.perfil || {}) },
    precos: { ...CONFIG_PADRAO.precos, ...(d.precos || {}) },
    planos: Array.isArray(d.planos) ? d.planos : [],
    diasSemCheckin: Number.isFinite(d.diasSemCheckin) ? d.diasSemCheckin : CONFIG_PADRAO.diasSemCheckin,
  };
}

// Grava só as chaves informadas (merge): perfil, precos, planos, diasSemCheckin.
export async function salvarConfig(parcial) {
  await setDoc(doc(db, "config", "nutricionista"), { ...parcial, atualizadoEm: serverTimestamp() }, { merge: true });
}

// Dados que os clientes podem ler: só nome, CRN e telefone profissional.
export async function salvarContatoPublico({ nome, crn, telefone }) {
  await setDoc(doc(db, "config", "publico"), { nome: nome || "", crn: crn || "", telefone: telefone || "", atualizadoEm: serverTimestamp() });
}

// ---------------- Financeiro ----------------
// financeiro/{id}: { clienteId, clienteNome, descricao, tipo, valor, vencimento "AAAA-MM-DD",
//                    status "pendente"|"pago", pagoEm "AAAA-MM-DD"|null, forma|null }

export const FORMAS_PAGAMENTO = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão", transferencia: "Transferência", outro: "Outro" };
export const TIPOS_COBRANCA = { consulta: "Consulta", retorno: "Retorno", pacote: "Plano/pacote", outro: "Outro" };

export async function listarLancamentos(max = 1000) {
  const snap = await getDocs(query(collection(db, "financeiro"), orderBy("vencimento", "desc"), limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function criarLancamento(dados) {
  const pago = dados.status === "pago";
  const ref = await addDoc(collection(db, "financeiro"), {
    clienteId: dados.clienteId || null,
    clienteNome: dados.clienteNome || "",
    descricao: dados.descricao || "",
    tipo: dados.tipo || "outro",
    valor: dados.valor,
    vencimento: dados.vencimento,
    status: pago ? "pago" : "pendente",
    pagoEm: pago ? dados.pagoEm : null,
    forma: pago ? dados.forma || "pix" : null,
    criadoEm: serverTimestamp(),
  });
  return ref.id;
}

export async function marcarPago(id, pagoEm, forma) {
  await updateDoc(doc(db, "financeiro", id), { status: "pago", pagoEm, forma, atualizadoEm: serverTimestamp() });
}

export async function desfazerPagamento(id) {
  await updateDoc(doc(db, "financeiro", id), { status: "pendente", pagoEm: null, forma: null, atualizadoEm: serverTimestamp() });
}

export async function excluirLancamento(id) {
  await deleteDoc(doc(db, "financeiro", id));
}

// ---------------- Agenda ----------------
// agenda/{id}: { clienteId, clienteNome, data "AAAA-MM-DD", hora "HH:MM", duracaoMin,
//                tipo "primeira"|"retorno"|"outro", status "agendada"|"realizada"|"cancelada"|"faltou", obs }

export const TIPOS_CONSULTA = { primeira: "Primeira consulta", retorno: "Retorno", outro: "Outro" };
export const STATUS_AGENDA = { agendada: "Agendada", realizada: "Realizada", cancelada: "Cancelada", faltou: "Faltou" };

export async function listarAgenda(max = 1000) {
  const snap = await getDocs(query(collection(db, "agenda"), orderBy("data", "desc"), limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function criarCompromisso(dados) {
  const ref = await addDoc(collection(db, "agenda"), {
    clienteId: dados.clienteId || null,
    clienteNome: dados.clienteNome || "",
    data: dados.data,
    hora: dados.hora,
    duracaoMin: dados.duracaoMin || 60,
    tipo: dados.tipo || "retorno",
    status: "agendada",
    obs: dados.obs || "",
    criadoEm: serverTimestamp(),
  });
  return ref.id;
}

export async function atualizarCompromisso(id, campos) {
  await updateDoc(doc(db, "agenda", id), { ...campos, atualizadoEm: serverTimestamp() });
}

export async function excluirCompromisso(id) {
  await deleteDoc(doc(db, "agenda", id));
}

// Consultas de um cliente (a ficha usa para saber se a próxima consulta é controlada pela Agenda).
export async function listarAgendaDoCliente(clienteId) {
  const snap = await getDocs(query(collection(db, "agenda"), where("clienteId", "==", clienteId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// A Agenda é quem define cliente.proximaConsulta (alertas e listas leem esse campo).
export async function definirProximaConsulta(clienteId, dataISO) {
  await updateDoc(doc(db, "clientes", clienteId), { proximaConsulta: dataISO || null });
}

// ---------------- Modelos de cardápio (gerenciar) ----------------
export async function excluirModeloCardapio(id) {
  await deleteDoc(doc(db, "config", "modelosCardapio", "itens", id));
}

// ---------------- Pontos de atenção da anamnese ----------------
// Guarda SÓ a decisão da nutricionista (clientes/{id}/pontosAtencao/{pontoId}).
// As respostas não são copiadas: os pontos são recalculados na hora (shared/pontos-atencao.js).

export async function listarDecisoesPontos(clienteId) {
  const snap = await getDocs(collection(db, "clientes", clienteId, "pontosAtencao"));
  const mapa = {};
  snap.docs.forEach((d) => { mapa[d.id] = d.data(); });
  return mapa;
}

// decisao: "confirmado" | "editado" | "ignorado" | "reaberto"
export async function salvarDecisaoPonto(clienteId, pontoId, { decisao, frase, assinatura, versaoRegras }) {
  await setDoc(doc(db, "clientes", clienteId, "pontosAtencao", pontoId), {
    decisao,
    frase: String(frase || "").slice(0, 600),
    assinatura: String(assinatura || "").slice(0, 1000),
    versaoRegras,
    por: UID_NUTRICIONISTA,
    em: serverTimestamp(),
  });
}

// ---------------- Exportação completa (cópia de segurança) ----------------
function simplificar(v) {
  if (v && typeof v.toDate === "function") return v.toDate().toISOString();
  if (Array.isArray(v)) return v.map(simplificar);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, simplificar(x)]));
  return v;
}

async function lerColecao(...caminho) {
  const snap = await getDocs(collection(db, ...caminho));
  return snap.docs.map((d) => ({ id: d.id, ...simplificar(d.data()) }));
}

// Cópia dos dados de UM cliente (direito de acesso/portabilidade, LGPD art. 18).
export async function exportarCliente(clienteId) {
  const snap = await getDoc(doc(db, "clientes", clienteId));
  if (!snap.exists()) throw new Error("Cliente não encontrado.");
  const dados = { id: snap.id, ...simplificar(snap.data()) };
  const sub = ["anamneseInicial", "sessoes", "cardapios", "checkins", "observacoesNutri", "consentimentos", "pontosAtencao"];
  for (const nome of sub) {
    try { dados[nome] = await lerColecao("clientes", clienteId, nome); } catch (_) { dados[nome] = []; }
  }
  const filtrar = async (colecao) => {
    const q = query(collection(db, colecao), where("clienteId", "==", clienteId));
    return (await getDocs(q)).docs.map((d) => ({ id: d.id, ...simplificar(d.data()) }));
  };
  return {
    exportadoEm: new Date().toISOString(),
    cliente: dados,
    financeiro: await filtrar("financeiro").catch(() => []),
    agenda: await filtrar("agenda").catch(() => []),
  };
}

// Junta tudo o que a nutricionista pode ver num único objeto JSON.
export async function exportarTudo() {
  const clientes = await lerColecao("clientes");
  const sub = ["anamneseInicial", "sessoes", "cardapios", "checkins", "observacoesNutri", "consentimentos", "pontosAtencao", "auditLog"];
  for (const c of clientes) {
    for (const nome of sub) {
      try { c[nome] = await lerColecao("clientes", c.id, nome); } catch (_) { c[nome] = []; }
    }
  }
  const cfg = await getDoc(doc(db, "config", "nutricionista"));
  return {
    exportadoEm: new Date().toISOString(),
    config: cfg.exists() ? simplificar(cfg.data()) : null,
    modelosCardapio: await lerColecao("config", "modelosCardapio", "itens").catch(() => []),
    clientes,
    financeiro: await lerColecao("financeiro").catch(() => []),
    agenda: await lerColecao("agenda").catch(() => []),
  };
}
