// shared/db.js
//
// Todas as leituras e escritas no Firestore passam por aqui. Se um dia a
// estrutura de dados mudar, você corrige num lugar só, não em cada página.

import { db, auth } from "./firebase-config.js";
import {
  collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, writeBatch,
  query, where, orderBy, limit, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

// ============================================================
// API DO SERVIDOR (/api, funções serverless da Vercel)
// ============================================================
// Operações que exigem o Admin SDK (criar login, trocar senha, desativar conta).
// O servidor confere o token de login e só aceita a nutricionista.
async function chamarApi(caminho, corpo) {
  const usuario = auth.currentUser;
  if (!usuario) throw new Error("Faça login novamente.");
  let resposta;
  try {
    resposta = await fetch(`/api/${caminho}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${await usuario.getIdToken()}`,
      },
      body: JSON.stringify(corpo || {}),
    });
  } catch (_) {
    throw new Error("Sem conexão com o servidor. Verifique a internet e tente de novo.");
  }
  let dados = null;
  try { dados = await resposta.json(); } catch (_) {}
  if (!resposta.ok) {
    const erro = new Error((dados && dados.error && dados.error.message) || "Não foi possível concluir a operação.");
    erro.code = dados && dados.error && dados.error.code;
    throw erro;
  }
  return dados;
}

// ============================================================
// CLIENTES
// ============================================================

// Cria o cliente E o acesso dele (código + senha) em uma única chamada.
// Use no botão "+ Novo cliente" do Dashboard.
// Retorna { clienteId, codigo, senha } — a senha só existe neste retorno,
// nunca é salva no Firestore. Mostre na tela para a nutricionista copiar.
//
// Tudo acontece no servidor (/api/criar-cliente): conta de login + documento
// são criados juntos e, se algo falhar, nada fica pela metade.
export async function cadastrarNovoCliente({ nome, dataNascimento, contato, objetivo }) {
  return chamarApi("criar-cliente", { nome, dataNascimento, contato, objetivo }); // { clienteId, codigo, senha }
}

// Gera uma NOVA senha para o cliente (perdeu a senha) e repara cadastros
// antigos que ficaram sem conta de login. Retorna { codigo, senha }.
export async function redefinirSenhaCliente(clienteId) {
  return chamarApi("redefinir-senha-cliente", { clienteId });
}

// Lista todos os cadastros para a gestão da nutricionista, inclusive suspensos/arquivados.
export async function listarTodosClientes() {
  const q = query(collection(db, "clientes"), orderBy("nome"));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Suspende ou retoma o acompanhamento sem apagar o histórico clínico.
// Mudança de status passa pelo servidor: ele também desativa/reativa a
// conta de login do cliente (e derruba sessões) e registra na trilha de auditoria.
async function definirStatus(clienteId, status) {
  await chamarApi("definir-status-cliente", { clienteId, status });
}

export async function alterarStatusCliente(clienteId, status) {
  if (!["ativo", "suspenso"].includes(status)) {
    throw new Error("Status de acompanhamento inválido.");
  }
  await definirStatus(clienteId, status);
}

// "Excluir" na interface significa arquivar: preserva prontuário e histórico.
export async function arquivarCliente(clienteId) {
  await definirStatus(clienteId, "excluido");
}

// Exclusão definitiva e irreversível (só cadastros arquivados). O servidor confere o nome digitado.
export async function excluirClienteDefinitivo(clienteId, confirmacao) {
  await chamarApi("excluir-cliente", { clienteId, confirmacao });
}

// Busca um cliente específico — para abrir a página dele.
export async function obterCliente(clienteId) {
  const snap = await getDoc(doc(db, "clientes", clienteId));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// Atualiza campos do cadastro (nome, contato, etc.)
export async function atualizarCliente(clienteId, campos) {
  await updateDoc(doc(db, "clientes", clienteId), campos);
}

// ============================================================
// ANAMNESE INICIAL (preenchida pelo próprio cliente)
// ============================================================

// Cliente salva/atualiza a própria anamnese, no primeiro acesso.
export async function salvarAnamneseInicial(clienteId, dados, status = "enviada") {
  if (!["rascunho", "enviada"].includes(status)) {
    throw new Error("Status de anamnese inválido.");
  }
  const ref = doc(db, "clientes", clienteId, "anamneseInicial", "inicial");
  await setDoc(ref, { ...dados, status }, { merge: true });
}

// Nutricionista busca a anamnese para revisar antes/durante a consulta.
export async function obterAnamneseInicial(clienteId) {
  const ref = doc(db, "clientes", clienteId, "anamneseInicial", "inicial");
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data() : null;
}

// Nutricionista marca como revisada — depois disso o cliente não edita mais.
export async function marcarAnamneseRevisada(clienteId) {
  const ref = doc(db, "clientes", clienteId, "anamneseInicial", "inicial");
  await updateDoc(ref, { status: "revisada", revisadaEm: serverTimestamp() });
}

// ============================================================
// SESSÕES (consultas — só a nutricionista usa)
// ============================================================

// Cria uma nova sessão (consulta). `diagnosticos` pode vir como [] (opcional).
export async function criarSessao(clienteId, dadosSessao) {
  const ref = await addDoc(
    collection(db, "clientes", clienteId, "sessoes"),
    {
      ...dadosSessao,
      registro: { dataRealDoLancamento: serverTimestamp(), editadoEm: null },
    }
  );
  return ref.id;
}

// Lista sessões em ordem cronológica reversa — para o Histórico.
export async function listarSessoes(clienteId) {
  const q = query(
    collection(db, "clientes", clienteId, "sessoes"),
    orderBy("data", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ============================================================
// CARDÁPIOS
// ============================================================

// Cria um cardápio novo e encerra o(s) anterior(es) que ainda estiverem
// "vigente". Use sempre esta função (nunca criar cardápio direto),
// para nunca ficar com dois vigentes ao mesmo tempo.
//
// Encerrar os antigos e criar o novo acontece num único batch: ou tudo
// é gravado, ou nada é (nunca fica o cliente sem cardápio).
export async function criarCardapio(clienteId, dadosCardapio) {
  const colecao = collection(db, "clientes", clienteId, "cardapios");
  const snapVigentes = await getDocs(query(colecao, where("status", "==", "vigente")));

  const batch = writeBatch(db);
  snapVigentes.docs.forEach((d) => batch.update(d.ref, { status: "encerrado" }));

  const novoRef = doc(colecao); // id gerado no cliente, gravado pelo batch
  batch.set(novoRef, { ...dadosCardapio, status: "vigente" });

  await batch.commit();
  return novoRef.id;
}

// Busca o cardápio vigente do cliente — usado na Home do dia dele
// e no resumo da nutricionista. Se por algum motivo houver mais de um
// vigente (dados antigos), usa o de início mais recente, de forma estável.
export async function obterCardapioVigente(clienteId) {
  const q = query(
    collection(db, "clientes", clienteId, "cardapios"),
    where("status", "==", "vigente")
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;

  const milissegundos = (v) => (v && v.toMillis ? v.toMillis() : v ? new Date(v).getTime() || 0 : 0);
  const docs = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => milissegundos(b.dataInicio) - milissegundos(a.dataInicio) || b.id.localeCompare(a.id));
  return docs[0];
}

// Lista todos os cardápios (para o histórico, mais antigos por último).
export async function listarCardapios(clienteId) {
  const q = query(
    collection(db, "clientes", clienteId, "cardapios"),
    orderBy("dataInicio", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ============================================================
// MODELOS DE CARDÁPIO (biblioteca reaproveitável da nutricionista)
// ============================================================

export async function salvarModeloCardapio(dadosModelo) {
  const ref = await addDoc(collection(db, "config", "modelosCardapio", "itens"), {
    ...dadosModelo,
    criadoEm: serverTimestamp(),
  });
  return ref.id;
}

export async function listarModelosCardapio() {
  const snap = await getDocs(collection(db, "config", "modelosCardapio", "itens"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ============================================================
// CHECK-INS DIÁRIOS (cliente)
// ============================================================

// Salva/atualiza o check-in do dia. `data` no formato "2026-09-30".
// `dadosParciais` pode conter só o que mudou (ex: só uma refeição marcada),
// graças ao merge:true — não precisa reenviar o dia inteiro a cada toque.
export async function salvarCheckin(clienteId, data, dadosParciais) {
  const ref = doc(db, "clientes", clienteId, "checkins", data);
  await setDoc(
    ref,
    { data, ...dadosParciais, atualizadoEm: serverTimestamp() },
    { merge: true }
  );
}

export async function obterCheckin(clienteId, data) {
  const ref = doc(db, "clientes", clienteId, "checkins", data);
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data() : null;
}

// Busca os últimos N check-ins — para o Resumo/Dashboard.
export async function listarUltimosCheckins(clienteId, quantidade = 7) {
  const q = query(
    collection(db, "clientes", clienteId, "checkins"),
    orderBy("data", "desc"),
    limit(quantidade)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ============================================================
// OBSERVAÇÕES PROFISSIONAIS — acesso exclusivo da nutricionista
// ============================================================

export async function criarObservacaoNutri(clienteId, dados) {
  const texto = String(dados.texto || "").trim();
  if (!texto) throw new Error("A anotação não pode ficar vazia.");
  if (!["observacao", "pergunta", "acompanhar"].includes(dados.tipo)) {
    throw new Error("Tipo de observação inválido.");
  }
  const ref = await addDoc(collection(db, "clientes", clienteId, "observacoesNutri"), {
    tipo: dados.tipo,
    assunto: String(dados.assunto || "").trim(),
    texto,
    status: "aberta",
    criadoEm: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
  });
  return ref.id;
}

export async function listarObservacoesNutri(clienteId) {
  const q = query(
    collection(db, "clientes", clienteId, "observacoesNutri"),
    orderBy("criadoEm", "desc"),
    limit(100)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function atualizarStatusObservacaoNutri(clienteId, observacaoId, status) {
  if (!["aberta", "concluida"].includes(status)) {
    throw new Error("Status da observação inválido.");
  }
  await updateDoc(doc(db, "clientes", clienteId, "observacoesNutri", observacaoId), {
    status,
    atualizadoEm: serverTimestamp(),
  });
}

// ============================================================
// CONSENTIMENTO LGPD
// ============================================================

// Guarda o TEXTO completo que a pessoa leu e aceitou (não só um rótulo de versão),
// para a trilha de consentimento da LGPD. Funciona no primeiro aceite e também
// no re-aceite depois de uma revogação (as regras permitem os dois casos).
export async function aceitarConsentimento(clienteId, textoAceito, versao = 1) {
  const ref = doc(db, "clientes", clienteId, "consentimentos", "v1");
  await setDoc(ref, {
    texto: textoAceito,
    versao,
    aceitoEm: serverTimestamp(),
    revogadoEm: null,
  });
}

export async function revogarConsentimento(clienteId) {
  const ref = doc(db, "clientes", clienteId, "consentimentos", "v1");
  await updateDoc(ref, { revogadoEm: serverTimestamp() });
}

export async function obterConsentimento(clienteId) {
  const ref = doc(db, "clientes", clienteId, "consentimentos", "v1");
  const snap = await getDoc(ref);
  return snap.exists() ? snap.data() : null;
}

// Nome, CRN e telefone da nutricionista, publicados por ela para os clientes (config/publico).
export async function obterContatoNutri() {
  const snap = await getDoc(doc(db, "config", "publico"));
  return snap.exists() ? snap.data() : null;
}
