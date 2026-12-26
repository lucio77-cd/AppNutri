// api/_lib/servico.js
//
// Operações administrativas do AppNutri, executadas no SERVIDOR (funções
// serverless da Vercel em /api, com o Admin SDK) e não no navegador. Assim:
//  - o cadastro público (signUp) do Firebase Auth pode ficar DESLIGADO;
//  - conta + documento do cliente são criados juntos, com desfazimento se algo falhar;
//  - código e senha vêm de um gerador criptográfico;
//  - a nutricionista consegue gerar uma nova senha para quem perdeu a dela;
//  - suspender/arquivar desativa o login do cliente de verdade.
//
// Não precisa do plano Blaze do Firebase: só de uma chave de serviço guardada
// nas variáveis de ambiente da Vercel (ver README).

const admin = require("firebase-admin");
const crypto = require("crypto");

// Mesmo UID usado em shared/firebase-config.js e firestore.rules.
const UID_NUTRICIONISTA = "Tzcb9pugJvN57n5YI1TUQ5zRu4h1";

// Sem caracteres ambíguos (0/O, 1/I/L).
const ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function sorteio(tamanho) {
  let out = "";
  for (let i = 0; i < tamanho; i++) out += ALFABETO[crypto.randomInt(ALFABETO.length)];
  return out;
}

const gerarCodigo = () => sorteio(6);
const gerarSenha = () => sorteio(10);

function codigoParaEmail(codigo) {
  return `${codigo.toLowerCase()}@clientes.appnutri.local`;
}

class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function exigirNutricionista(request) {
  if (!request.auth || request.auth.uid !== UID_NUTRICIONISTA) {
    throw new ApiError("permission-denied", "Apenas a nutricionista pode executar esta ação.");
  }
}

function texto(valor, max) {
  return String(valor ?? "").trim().slice(0, max);
}

// Trilha de auditoria: clientes/{id}/auditLog (só o Admin SDK escreve aqui;
// a leitura é da nutricionista, pelas regras). Falha de log nunca derruba a ação.
async function registrarAuditoria(clienteId, acao, detalhes) {
  try {
    await admin.firestore().collection("clientes").doc(clienteId).collection("auditLog").add({
      acao,
      detalhes: detalhes || null,
      por: UID_NUTRICIONISTA,
      em: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error("Falha ao registrar auditoria", acao, err);
  }
}

// Cria a conta de login tentando códigos até achar um livre.
async function criarContaComCodigoLivre(senha) {
  for (let tentativa = 0; tentativa < 8; tentativa++) {
    const codigo = gerarCodigo();
    try {
      const user = await admin.auth().createUser({
        email: codigoParaEmail(codigo),
        password: senha,
      });
      return { codigo, uid: user.uid };
    } catch (err) {
      if (err.code === "auth/email-already-exists") continue; // colisão de código
      throw err;
    }
  }
  throw new ApiError("resource-exhausted", "Não foi possível gerar um código de acesso livre. Tente de novo.");
}

// ------------------------------------------------------------
// criarCliente: conta de login + documento do cliente, juntos.
// Retorna { clienteId, codigo, senha } — a senha não é guardada em lugar nenhum.
// ------------------------------------------------------------
async function criarCliente(request) {
  exigirNutricionista(request);

  const d = request.data || {};
  const nome = texto(d.nome, 120);
  if (!nome) throw new ApiError("invalid-argument", "Informe o nome do cliente.");

  const senha = gerarSenha();
  const { codigo, uid } = await criarContaComCodigoLivre(senha);

  try {
    const ref = admin.firestore().collection("clientes").doc();
    await ref.set({
      nome,
      dataNascimento: texto(d.dataNascimento, 10) || null,
      contato: { telefone: texto(d.contato && d.contato.telefone, 40) },
      objetivo: texto(d.objetivo, 200),
      codigo,
      authUid: uid,
      acompanhaDiario: true,
      primeiroAcessoConcluido: false,
      ativo: true,
      statusAcompanhamento: "ativo",
      criadoEm: admin.firestore.FieldValue.serverTimestamp(),
    });
    await registrarAuditoria(ref.id, "cliente_criado", null);
    return { clienteId: ref.id, codigo, senha };
  } catch (err) {
    // Desfaz a conta para não sobrar login sem cadastro.
    await admin.auth().deleteUser(uid).catch(() => {});
    console.error("Falha ao gravar o cliente; conta desfeita.", err);
    throw new ApiError("internal", "Não foi possível criar o cliente. Nada foi salvo.");
  }
}

// ------------------------------------------------------------
// redefinirSenhaCliente: gera uma senha nova para o cliente.
// Também repara cadastros antigos "órfãos" (sem conta de login).
// Retorna { codigo, senha }.
// ------------------------------------------------------------
async function redefinirSenhaCliente(request) {
  exigirNutricionista(request);

  const clienteId = texto(request.data && request.data.clienteId, 128);
  if (!clienteId) throw new ApiError("invalid-argument", "Cliente não informado.");

  const ref = admin.firestore().collection("clientes").doc(clienteId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("not-found", "Cliente não encontrado.");
  const cliente = snap.data();

  const senha = gerarSenha();

  if (cliente.authUid) {
    try {
      await admin.auth().updateUser(cliente.authUid, { password: senha });
      // Derruba sessões abertas com a senha antiga (ex.: celular perdido).
      await admin.auth().revokeRefreshTokens(cliente.authUid);
      await registrarAuditoria(clienteId, "senha_redefinida", null);
      return { codigo: cliente.codigo, senha };
    } catch (err) {
      if (err.code !== "auth/user-not-found") throw err;
      // Conta sumiu do Auth: cai no reparo abaixo.
    }
  }

  // Cadastro sem conta de login (falha do fluxo antigo): cria a conta agora.
  let uid;
  let codigo = cliente.codigo;
  if (codigo) {
    try {
      uid = (await admin.auth().createUser({ email: codigoParaEmail(codigo), password: senha })).uid;
    } catch (err) {
      if (err.code === "auth/email-already-exists") {
        // A conta existe mas não estava vinculada: vincula e troca a senha.
        const existente = await admin.auth().getUserByEmail(codigoParaEmail(codigo));
        uid = existente.uid;
        await admin.auth().updateUser(uid, { password: senha });
      } else {
        throw err;
      }
    }
  } else {
    const criada = await criarContaComCodigoLivre(senha);
    uid = criada.uid;
    codigo = criada.codigo;
  }
  await ref.update({ authUid: uid, codigo });
  await registrarAuditoria(clienteId, "senha_redefinida", { contaReparada: true });
  return { codigo, senha };
}

// ------------------------------------------------------------
// definirStatusCliente: ativo | suspenso | excluido (arquivado).
// Além do cadastro, DESATIVA a conta de login quando o cliente não está ativo
// e derruba as sessões abertas; reativa ao voltar para "ativo".
// ------------------------------------------------------------
async function definirStatusCliente(request) {
  exigirNutricionista(request);

  const clienteId = texto(request.data && request.data.clienteId, 128);
  const status = texto(request.data && request.data.status, 20);
  if (!clienteId) throw new ApiError("invalid-argument", "Cliente não informado.");
  if (!["ativo", "suspenso", "excluido"].includes(status)) {
    throw new ApiError("invalid-argument", "Status inválido.");
  }

  const ref = admin.firestore().collection("clientes").doc(clienteId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("not-found", "Cliente não encontrado.");
  const cliente = snap.data();
  const FieldValue = admin.firestore.FieldValue;

  const dados = {
    ativo: status === "ativo",
    statusAcompanhamento: status,
    statusAtualizadoEm: FieldValue.serverTimestamp(),
  };
  if (status === "excluido") dados.arquivadoEm = FieldValue.serverTimestamp();
  else dados.arquivadoEm = FieldValue.delete();

  // Primeiro a conta de login (se falhar, nada mudou); depois o cadastro.
  if (cliente.authUid) {
    try {
      await admin.auth().updateUser(cliente.authUid, { disabled: status !== "ativo" });
      if (status !== "ativo") await admin.auth().revokeRefreshTokens(cliente.authUid);
    } catch (err) {
      if (err.code !== "auth/user-not-found") throw err;
      // Cadastro órfão: sem conta para desativar; segue só com o cadastro.
    }
  }
  await ref.update(dados);
  await registrarAuditoria(clienteId, "status_alterado", { de: cliente.statusAcompanhamento || null, para: status });
  return { ok: true };
}

// Exclusão definitiva (LGPD): só para cadastros já arquivados e com o nome digitado
// como confirmação. Apaga login, cadastro com todo o histórico e os lançamentos
// financeiros/agenda ligados ao cliente. Deixa apenas um registro mínimo, sem dados
// pessoais, em auditExclusoes (prova de que o pedido foi atendido).
async function excluirCliente(request) {
  exigirNutricionista(request);
  const dados = request.data || {};
  const clienteId = texto(dados.clienteId, 128);
  const confirmacao = texto(dados.confirmacao, 200);
  if (!clienteId || clienteId.includes("/")) throw new ApiError("invalid-argument", "Cliente inválido.");

  const db = admin.firestore();
  const ref = db.collection("clientes").doc(clienteId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("not-found", "Cliente não encontrado.");
  const cliente = snap.data();

  if (cliente.statusAcompanhamento !== "excluido") {
    throw new ApiError("invalid-argument", "Arquive o cadastro antes de excluir definitivamente.");
  }
  const norm = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (!confirmacao || norm(confirmacao) !== norm(cliente.nome)) {
    throw new ApiError("invalid-argument", "O nome digitado não confere com o do cadastro.");
  }

  if (cliente.authUid) {
    try {
      await admin.auth().deleteUser(cliente.authUid);
    } catch (err) {
      if (err.code !== "auth/user-not-found") throw err;
    }
  }

  for (const colecao of ["financeiro", "agenda"]) {
    const ligados = await db.collection(colecao).where("clienteId", "==", clienteId).get();
    for (let i = 0; i < ligados.docs.length; i += 400) {
      const lote = db.batch();
      ligados.docs.slice(i, i + 400).forEach((d) => lote.delete(d.ref));
      await lote.commit();
    }
  }
  await db.recursiveDelete(ref);

  await db.collection("auditExclusoes").add({
    clienteId,
    excluidoEm: admin.firestore.FieldValue.serverTimestamp(),
    por: UID_NUTRICIONISTA,
  });
  return { ok: true };
}

module.exports = { ApiError, UID_NUTRICIONISTA, criarCliente, redefinirSenhaCliente, definirStatusCliente, excluirCliente };
