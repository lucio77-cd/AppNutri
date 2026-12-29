// tests/rules.test.js
//
// Testes das regras do Firestore (firestore.rules) contra o emulador.
// Rodar com:  cd tests && npm install && npm test
// (precisa de Java instalado; o `npm test` sobe o emulador sozinho.)

const { test, describe, before, beforeEach, after } = require("node:test");
const fs = require("node:fs");
const firebase = require("firebase/compat/app");
require("firebase/compat/firestore"); // para FieldValue.serverTimestamp() (regra exige em == request.time)
const path = require("node:path");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");

const UID_NUTRI = "oQWDo74A4cfvAlp1PfLVChRlSd02"; // o mesmo de firestore.rules
const HOJE = "2026-12-12";

let env;

// Contextos autenticados
const nutri = () => env.authenticatedContext(UID_NUTRI).firestore();
const cliente = (uid) => env.authenticatedContext(uid).firestore();
const anonimo = () => env.unauthenticatedContext().firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-appnutri",
    firestore: { rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8") },
  });
});

after(async () => {
  await env.cleanup();
});

// Dados de partida (gravados com as regras desligadas)
//   c1 cli1: ativo, consentimento ok, SEM acompanhamento diário
//   c2 cli2: ativo, consentimento ok, COM acompanhamento diário
//   c3 cli3: suspenso (ativo=false)
//   c4 cli4: ativo, SEM consentimento
//   c5 cli5: ativo, consentimento ok, anamnese já REVISADA
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const base = { ativo: true, acompanhaDiario: false, primeiroAcessoConcluido: false, objetivo: "x", nome: "N" };
    await db.doc("clientes/c1").set({ ...base, authUid: "cli1" });
    await db.doc("clientes/c2").set({ ...base, authUid: "cli2", acompanhaDiario: true });
    await db.doc("clientes/c3").set({ ...base, authUid: "cli3", ativo: false });
    await db.doc("clientes/c4").set({ ...base, authUid: "cli4" });
    await db.doc("clientes/c5").set({ ...base, authUid: "cli5" });
    for (const id of ["c1", "c2", "c3", "c5"]) {
      await db.doc(`clientes/${id}/consentimentos/v1`).set({ texto: "t", versao: 1, aceitoEm: new Date(), revogadoEm: null });
    }
    await db.doc("clientes/c5/anamneseInicial/inicial").set({ status: "revisada", respostasEstruturadas: {} });
    await db.doc("clientes/c1/anamneseInicial/inicial").set({ status: "rascunho", respostasEstruturadas: {} });
    await db.doc("clientes/c1/sessoes/s1").set({ observacoes: "segredo clínico" });
    await db.doc("clientes/c1/observacoesNutri/o1").set({ texto: "privado" });
    await db.doc("clientes/c1/cardapios/k1").set({ status: "vigente" });
    await db.doc("config/nutricionista").set({ x: 1 });
  });
});

describe("clientes: leitura", () => {
  test("anônimo não lê cadastro", async () => {
    await assertFails(anonimo().doc("clientes/c1").get());
  });
  test("nutricionista lê qualquer cadastro", async () => {
    await assertSucceeds(nutri().doc("clientes/c1").get());
    await assertSucceeds(nutri().doc("clientes/c3").get());
  });
  test("cliente lê o próprio cadastro", async () => {
    await assertSucceeds(cliente("cli1").doc("clientes/c1").get());
  });
  test("cliente não lê o cadastro de outro cliente", async () => {
    await assertFails(cliente("cli1").doc("clientes/c2").get());
  });
  test("cliente suspenso não lê nem o próprio cadastro", async () => {
    await assertFails(cliente("cli3").doc("clientes/c3").get());
  });
  test("cliente só consegue listar com filtro do próprio uid (e ativo)", async () => {
    const db = cliente("cli1");
    await assertSucceeds(db.collection("clientes").where("authUid", "==", "cli1").where("ativo", "==", true).get());
    await assertFails(db.collection("clientes").get()); // lista aberta: negado
  });
});

describe("clientes: escrita", () => {
  test("cliente NÃO cria nem apaga cadastros", async () => {
    await assertFails(cliente("cli1").doc("clientes/novo").set({ authUid: "cli1", ativo: true }));
    await assertFails(cliente("cli1").doc("clientes/c1").delete());
  });
  test("nutricionista cria, edita e apaga", async () => {
    await assertSucceeds(nutri().doc("clientes/novo").set({ nome: "X", authUid: null, ativo: true }));
    await assertSucceeds(nutri().doc("clientes/c1").update({ objetivo: "novo", acompanhaDiario: true }));
    await assertSucceeds(nutri().doc("clientes/c4").delete());
  });
  test("cliente marca primeiroAcessoConcluido = true", async () => {
    await assertSucceeds(cliente("cli1").doc("clientes/c1").update({ primeiroAcessoConcluido: true }));
  });
  test("cliente NÃO volta primeiroAcessoConcluido para false", async () => {
    await assertSucceeds(cliente("cli1").doc("clientes/c1").update({ primeiroAcessoConcluido: true }));
    await assertFails(cliente("cli1").doc("clientes/c1").update({ primeiroAcessoConcluido: false }));
  });
  test("cliente NÃO liga acompanhaDiario sozinho", async () => {
    await assertFails(cliente("cli1").doc("clientes/c1").update({ acompanhaDiario: true }));
  });
  test("cliente NÃO altera campos clínicos nem de vínculo", async () => {
    const ref = () => cliente("cli1").doc("clientes/c1");
    await assertFails(ref().update({ objetivo: "hack" }));
    await assertFails(ref().update({ authUid: "outro" }));
    await assertFails(ref().update({ ativo: false }));
    await assertFails(ref().update({ codigo: "ABC123" }));
  });
  test("cliente SEM consentimento não consegue editar o cadastro", async () => {
    await assertFails(cliente("cli4").doc("clientes/c4").update({ primeiroAcessoConcluido: true }));
  });
  test("cliente não edita o cadastro de outro cliente", async () => {
    await assertFails(cliente("cli1").doc("clientes/c2").update({ primeiroAcessoConcluido: true }));
  });
});

describe("dados só da nutricionista", () => {
  test("sessões: cliente não lê nem escreve; nutricionista sim", async () => {
    await assertFails(cliente("cli1").doc("clientes/c1/sessoes/s1").get());
    await assertFails(cliente("cli1").doc("clientes/c1/sessoes/s2").set({ x: 1 }));
    await assertSucceeds(nutri().doc("clientes/c1/sessoes/s1").get());
    await assertSucceeds(nutri().doc("clientes/c1/sessoes/s2").set({ x: 1 }));
  });
  test("caderno profissional: cliente não lê nem escreve; nutricionista sim", async () => {
    await assertFails(cliente("cli1").doc("clientes/c1/observacoesNutri/o1").get());
    await assertFails(cliente("cli1").doc("clientes/c1/observacoesNutri/o2").set({ texto: "x" }));
    await assertSucceeds(nutri().doc("clientes/c1/observacoesNutri/o1").get());
    await assertSucceeds(nutri().doc("clientes/c1/observacoesNutri/o2").set({ texto: "x" }));
  });
  test("config e modelos de cardápio: só a nutricionista", async () => {
    await assertFails(cliente("cli1").doc("config/nutricionista").get());
    await assertFails(anonimo().doc("config/nutricionista").get());
    await assertSucceeds(nutri().doc("config/nutricionista").get());
    await assertSucceeds(nutri().doc("config/modelosCardapio/itens/m1").set({ nome: "m" }));
    await assertFails(cliente("cli1").doc("config/modelosCardapio/itens/m1").get());
  });
  test("cardápio: cliente lê o seu e não escreve; nutricionista escreve", async () => {
    await assertSucceeds(cliente("cli1").doc("clientes/c1/cardapios/k1").get());
    await assertFails(cliente("cli2").doc("clientes/c1/cardapios/k1").get());
    await assertFails(cliente("cli1").doc("clientes/c1/cardapios/k1").update({ status: "encerrado" }));
    await assertSucceeds(nutri().doc("clientes/c1/cardapios/k2").set({ status: "vigente" }));
  });
});

describe("anamnese inicial", () => {
  const valida = (status = "rascunho") => ({
    versaoFormulario: 2,
    respostasEstruturadas: { a: { categoria: "c", pergunta: "p", resposta: "r" } },
    etapaAtual: 1,
    atualizadoEm: new Date(),
    status,
  });
  const ref = (uid, id) => cliente(uid).doc(`clientes/${id}/anamneseInicial/inicial`);

  test("cliente cria rascunho e envia (create e update com os campos do formulário)", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("clientes/c2/anamneseInicial/inicial").delete());
    await assertSucceeds(ref("cli2", "c2").set(valida("rascunho")));
    await assertSucceeds(ref("cli2", "c2").set(valida("enviada"), { merge: true }));
  });
  test("cliente NÃO grava campo inventado", async () => {
    await assertFails(ref("cli1", "c1").set({ ...valida(), campoExtra: "x" }, { merge: true }));
  });
  test("cliente NÃO marca como revisada", async () => {
    await assertFails(ref("cli1", "c1").set(valida("revisada"), { merge: true }));
  });
  test("cliente NÃO edita depois de revisada", async () => {
    await assertFails(ref("cli5", "c5").set(valida("enviada"), { merge: true }));
  });
  test("cliente não lê nem edita a anamnese de outro", async () => {
    await assertFails(ref("cli2", "c1").get());
    await assertFails(ref("cli2", "c1").set(valida(), { merge: true }));
  });
  test("nutricionista marca como revisada, mas não altera as respostas", async () => {
    const r = nutri().doc("clientes/c1/anamneseInicial/inicial");
    await assertSucceeds(r.update({ status: "revisada", revisadaEm: new Date() }));
    await assertFails(r.update({ respostasEstruturadas: { alterada: { resposta: "x" } } }));
  });
  test("ninguém apaga a anamnese", async () => {
    await assertFails(nutri().doc("clientes/c1/anamneseInicial/inicial").delete());
    await assertFails(ref("cli1", "c1").delete());
  });
});

describe("check-ins diários", () => {
  const ci = (extra = {}) => ({ data: HOJE, refeicoes: [], peso: 70.5, sintomas: { fome: 3 }, atualizadoEm: new Date(), ...extra });
  const ref = (uid, id, dia = HOJE) => cliente(uid).doc(`clientes/${id}/checkins/${dia}`);

  test("cliente com acompanhamento diário ligado grava o do dia", async () => {
    await assertSucceeds(ref("cli2", "c2").set(ci()));
    await assertSucceeds(ref("cli2", "c2").set({ peso: 71 }, { merge: true }));
  });
  test("cliente com acompanhamento DESLIGADO não grava", async () => {
    await assertFails(ref("cli1", "c1").set(ci()));
  });
  test("cliente não grava no check-in de outro", async () => {
    await assertFails(ref("cli2", "c1").set(ci()));
  });
  test("campo `data` precisa ser igual ao id do documento", async () => {
    await assertFails(ref("cli2", "c2").set(ci({ data: "2020-01-01" })));
  });
  test("campo inventado é recusado", async () => {
    await assertFails(ref("cli2", "c2").set(ci({ extra: 1 })));
  });
  test("peso: aceita vazio/null e valor plausível; recusa absurdo, negativo ou texto", async () => {
    await assertSucceeds(ref("cli2", "c2").set(ci({ peso: null })));
    await assertFails(ref("cli2", "c2").set(ci({ peso: 600 })));
    await assertFails(ref("cli2", "c2").set(ci({ peso: -5 })));
    await assertFails(ref("cli2", "c2").set(ci({ peso: "pesado" })));
  });
  test("leitura: nutricionista e dono sim; outro cliente não", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`clientes/c2/checkins/${HOJE}`).set(ci()));
    await assertSucceeds(nutri().doc(`clientes/c2/checkins/${HOJE}`).get());
    await assertSucceeds(ref("cli2", "c2").get());
    await assertFails(ref("cli1", "c2").get());
  });
  test("ninguém apaga check-in", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`clientes/c2/checkins/${HOJE}`).set(ci()));
    await assertFails(ref("cli2", "c2").delete());
    await assertFails(nutri().doc(`clientes/c2/checkins/${HOJE}`).delete());
  });
});

describe("consentimento LGPD", () => {
  const ref = (uid, id) => cliente(uid).doc(`clientes/${id}/consentimentos/v1`);
  const aceite = () => ({ texto: "texto completo", versao: 1, aceitoEm: new Date(), revogadoEm: null });

  test("fluxo: aceitar -> revogar -> aceitar de novo", async () => {
    await assertSucceeds(ref("cli4", "c4").set(aceite())); // primeiro aceite (create)
    await assertSucceeds(ref("cli4", "c4").update({ revogadoEm: new Date() })); // revoga
    await assertSucceeds(ref("cli4", "c4").set(aceite())); // re-aceite após revogar
  });
  test("não dá para criar já revogado", async () => {
    await assertFails(ref("cli4", "c4").set({ ...aceite(), revogadoEm: new Date() }));
  });
  test("re-aceitar com o consentimento ainda ativo é recusado", async () => {
    await assertFails(ref("cli1", "c1").set(aceite()));
  });
  test("não dá para reescrever o texto aceito sem revogar", async () => {
    await assertFails(ref("cli1", "c1").update({ texto: "outro texto" }));
  });
  test("cliente não mexe no consentimento de outro, nem apaga", async () => {
    await assertFails(ref("cli2", "c1").update({ revogadoEm: new Date() }));
    await assertFails(ref("cli1", "c1").delete());
  });
  test("nutricionista lê o consentimento", async () => {
    await assertSucceeds(nutri().doc("clientes/c1/consentimentos/v1").get());
  });
});

describe("pontos de atenção da anamnese (decisões da nutricionista)", () => {
  const valido = () => ({ decisao: "confirmado", frase: "texto", assinatura: "conversar|frutas=Raramente", versaoRegras: 1, por: UID_NUTRI, em: firebase.firestore.FieldValue.serverTimestamp() });
  test("só a nutricionista lê e grava, com campos válidos", async () => {
    await assertSucceeds(nutri().doc("clientes/c1/pontosAtencao/padrao").set(valido()));
    await assertSucceeds(nutri().doc("clientes/c1/pontosAtencao/padrao").get());
    await assertSucceeds(nutri().doc("clientes/c1/pontosAtencao/padrao").set({ ...valido(), decisao: "ignorado" }));
  });
  test("cliente (dona do cadastro) não lê nem grava", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("clientes/c1/pontosAtencao/padrao").set({ decisao: "confirmado" }));
    await assertFails(cliente("cli1").doc("clientes/c1/pontosAtencao/padrao").get());
    await assertFails(cliente("cli1").doc("clientes/c1/pontosAtencao/rotina").set(valido()));
    await assertFails(anonimo().doc("clientes/c1/pontosAtencao/padrao").get());
  });
  test("rejeita decisão inválida, campo extra, ponto desconhecido, 'por' de outra pessoa e exclusão", async () => {
    await assertFails(nutri().doc("clientes/c1/pontosAtencao/padrao").set({ ...valido(), decisao: "talvez" }));
    await assertFails(nutri().doc("clientes/c1/pontosAtencao/padrao").set({ ...valido(), extra: 1 }));
    await assertFails(nutri().doc("clientes/c1/pontosAtencao/inventado").set(valido()));
    await assertFails(nutri().doc("clientes/c1/pontosAtencao/padrao").set({ ...valido(), por: "outra" }));
    await assertFails(nutri().doc("clientes/c1/pontosAtencao/padrao").set({ ...valido(), frase: "x".repeat(601) }));
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("clientes/c1/pontosAtencao/padrao").set({ decisao: "confirmado" }));
    await assertFails(nutri().doc("clientes/c1/pontosAtencao/padrao").delete());
  });
});

describe("registro de exclusões definitivas", () => {
  test("só a nutricionista lê; ninguém grava pelo navegador", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("auditExclusoes/e1").set({ clienteId: "c1" }));
    await assertSucceeds(nutri().doc("auditExclusoes/e1").get());
    await assertFails(cliente("cli1").doc("auditExclusoes/e1").get());
    await assertFails(nutri().doc("auditExclusoes/e2").set({ clienteId: "c2" }));
    await assertFails(nutri().doc("auditExclusoes/e1").delete());
  });
});

describe("trilha de auditoria", () => {
  test("ninguém grava pelo navegador (só o servidor /api); ninguém edita ou apaga", async () => {
    await assertFails(cliente("cli1").doc("clientes/c1/auditLog/l1").set({ acao: "x" }));
    await assertFails(nutri().doc("clientes/c1/auditLog/l2").set({ acao: "y" }));
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("clientes/c1/auditLog/l1").set({ acao: "x" }));
    await assertFails(nutri().doc("clientes/c1/auditLog/l1").update({ acao: "z" }));
    await assertFails(nutri().doc("clientes/c1/auditLog/l1").delete());
  });
  test("só a nutricionista lê o log", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("clientes/c1/auditLog/l1").set({ acao: "x" }));
    await assertSucceeds(nutri().doc("clientes/c1/auditLog/l1").get());
    await assertFails(cliente("cli1").doc("clientes/c1/auditLog/l1").get());
  });
});

describe("financeiro e agenda (só a nutricionista)", () => {
  const lanc = { clienteNome: "A", valor: 150, vencimento: "2026-12-20", status: "pendente", pagoEm: null };
  const comp = { clienteNome: "A", data: "2026-12-20", hora: "09:00", status: "agendada" };

  test("nutricionista cria, lê, atualiza e apaga lançamentos", async () => {
    await assertSucceeds(nutri().doc("financeiro/l1").set(lanc));
    await assertSucceeds(nutri().doc("financeiro/l1").get());
    await assertSucceeds(nutri().doc("financeiro/l1").update({ status: "pago", pagoEm: "2026-12-21" }));
    await assertSucceeds(nutri().doc("financeiro/l1").delete());
  });
  test("cliente e visitante não acessam o financeiro", async () => {
    await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("financeiro/l1").set(lanc));
    await assertFails(cliente("cli1").doc("financeiro/l1").get());
    await assertFails(cliente("cli1").doc("financeiro/l2").set(lanc));
    await assertFails(env.unauthenticatedContext().firestore().doc("financeiro/l1").get());
  });
  test("lançamento inválido é recusado (valor, status, data)", async () => {
    await assertFails(nutri().doc("financeiro/x").set({ ...lanc, valor: 0 }));
    await assertFails(nutri().doc("financeiro/x").set({ ...lanc, valor: "150" }));
    await assertFails(nutri().doc("financeiro/x").set({ ...lanc, status: "talvez" }));
    await assertFails(nutri().doc("financeiro/x").set({ ...lanc, vencimento: "20/12/2026" }));
  });
  test("agenda: só a nutricionista; status e data válidos", async () => {
    await assertSucceeds(nutri().doc("agenda/a1").set(comp));
    await assertSucceeds(nutri().doc("agenda/a1").update({ status: "realizada" }));
    await assertFails(nutri().doc("agenda/a2").set({ ...comp, status: "sumiu" }));
    await assertFails(nutri().doc("agenda/a2").set({ ...comp, data: "amanhã" }));
    await assertFails(cliente("cli1").doc("agenda/a1").get());
    await assertFails(cliente("cli1").doc("agenda/a3").set(comp));
  });
  test("contato público (nome, CRN, telefone): clientes leem, só a nutricionista grava", async () => {
    await assertSucceeds(nutri().doc("config/publico").set({ nome: "N", telefone: "49999999999" }));
    await assertSucceeds(cliente("cli1").doc("config/publico").get());
    await assertFails(cliente("cli1").doc("config/publico").set({ nome: "X" }));
    await assertFails(env.unauthenticatedContext().firestore().doc("config/publico").get());
  });
  test("configuração da nutricionista: só ela lê e grava", async () => {
    await assertSucceeds(nutri().doc("config/nutricionista").set({ perfil: { nome: "N" } }, { merge: true }));
    await assertFails(cliente("cli1").doc("config/nutricionista").get());
  });
});
