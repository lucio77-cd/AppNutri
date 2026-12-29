// Executa functions/index.js de verdade, com o firebase-admin trocado por um simulado.
const Module = require("module");
const assert = require("node:assert/strict");
const NUTRI = "oQWDo74A4cfvAlp1PfLVChRlSd02";

let st; // estado do simulado
function reset(opts = {}) {
  st = { users: new Map(), docs: new Map(), createCalls: 0, deleted: [], forceCollisions: opts.forceCollisions || 0,
         failSet: !!opts.failSet, seq: 0 };
}
const erro = (code) => Object.assign(new Error(code), { code });

const admin = {
  initializeApp() {},
  auth: () => ({
    async createUser({ email, password }) {
      st.createCalls++;
      if (st.createCalls <= st.forceCollisions || st.users.has(email)) throw erro("auth/email-already-exists");
      const uid = "uid" + ++st.seq; st.users.set(email, { uid, password }); return { uid };
    },
    async deleteUser(uid) { st.deleted.push(uid); for (const [e, u] of st.users) if (u.uid === uid) st.users.delete(e); },
    async revokeRefreshTokens(uid) { st.revoked = (st.revoked||[]).concat(uid); },
    async updateUser(uid, { password, disabled }) {
      for (const u of st.users.values()) if (u.uid === uid) { if (password !== undefined) u.password = password; if (disabled !== undefined) u.disabled = disabled; return {}; }
      throw erro("auth/user-not-found");
    },
    async getUserByEmail(email) { const u = st.users.get(email); if (!u) throw erro("auth/user-not-found"); return { uid: u.uid }; },
  }),
  firestore: Object.assign(() => ({
    batch: () => { const ops = []; return { delete: (r) => ops.push(r), async commit() { ops.forEach((r) => r.del()); } }; },
    async recursiveDelete(ref) { ref.del(); st.recursivo = (st.recursivo || []).concat(ref.id); },
    collection: (nomeCol) => ({
      async add(v) { (st.top = st.top || []).push({ col: nomeCol, ...v }); },
      where: (campo, _op, valor) => ({ async get() {
        const lista = (st.extra || []).filter((e) => e.col === nomeCol && e[campo] === valor);
        return { docs: lista.map((e) => ({ ref: { del: () => { st.extra.splice(st.extra.indexOf(e), 1); } } })) };
      } }),
      doc: (id) => { const _id = id || "doc" + ++st.seq; return {
      id: _id, del() { st.docs.delete(_id); },
      async set(v) { if (st.failSet) throw new Error("firestore down"); st.docs.set(_id, { ...v }); },
      async get() { const v = st.docs.get(_id); return { exists: !!v, data: () => v }; },
      async update(v) { Object.assign(st.docs.get(_id), v); },
      collection: () => ({ async add(v) { (st.audit = st.audit || []).push({ cid: _id, ...v }); } }),
    }; } }),
  }), { FieldValue: { serverTimestamp: () => "TS", delete: () => "DEL" } }),
};
const orig = Module._load;
Module._load = function (req, ...r) { return req === "firebase-admin" ? admin : orig.call(this, req, ...r); };

const fns = require("../api/_lib/servico.js");
const run = (f, auth, data) => fns[f]({ auth, data });
const comoNutri = { uid: NUTRI };
const rejeita = async (p, code) => { try { await p; } catch (e) { assert.equal(e.code, code, `esperava ${code}, veio ${e.code}`); return; } assert.fail("não rejeitou"); };

const casos = [];
const t = (nome, fn) => casos.push([nome, fn]);

t("definirStatusCliente: suspender desativa login, derruba sessões e audita; reativar religa", async () => {
  reset(); const r = await run("criarCliente", comoNutri, { nome: "Ana" });
  const id = [...st.docs.keys()][0]; const email = r.codigo.toLowerCase() + "@clientes.appnutri.local";
  await run("definirStatusCliente", comoNutri, { clienteId: id, status: "suspenso" });
  assert.equal(st.users.get(email).disabled, true); assert.equal(st.docs.get(id).ativo, false);
  assert.equal(st.docs.get(id).statusAcompanhamento, "suspenso"); assert.ok(st.revoked.length >= 1);
  await run("definirStatusCliente", comoNutri, { clienteId: id, status: "excluido" });
  assert.equal(st.docs.get(id).arquivadoEm, "TS");
  await run("definirStatusCliente", comoNutri, { clienteId: id, status: "ativo" });
  assert.equal(st.users.get(email).disabled, false); assert.equal(st.docs.get(id).ativo, true);
  assert.equal(st.docs.get(id).arquivadoEm, "DEL");
  const acoes = st.audit.map((a) => a.acao); assert.deepEqual(acoes, ["cliente_criado", "status_alterado", "status_alterado", "status_alterado"]);
});
t("definirStatusCliente: validações", async () => {
  reset(); await rejeita(run("definirStatusCliente", { uid: "x" }, { clienteId: "a", status: "ativo" }), "permission-denied");
  await rejeita(run("definirStatusCliente", comoNutri, { clienteId: "a", status: "ativo" }), "not-found");
  await rejeita(run("definirStatusCliente", comoNutri, { clienteId: "a", status: "foo" }), "invalid-argument");
  await rejeita(run("definirStatusCliente", comoNutri, { status: "ativo" }), "invalid-argument");
});
t("redefinirSenha registra auditoria", async () => {
  reset(); await run("criarCliente", comoNutri, { nome: "Bia" }); const id = [...st.docs.keys()][0];
  await run("redefinirSenhaCliente", comoNutri, { clienteId: id });
  assert.equal(st.audit.at(-1).acao, "senha_redefinida");
});
t("sem login / outra conta: permission-denied", async () => {
  reset(); await rejeita(run("criarCliente", null, { nome: "A" }), "permission-denied");
  await rejeita(run("criarCliente", { uid: "outro" }, { nome: "A" }), "permission-denied");
  await rejeita(run("redefinirSenhaCliente", { uid: "outro" }, { clienteId: "x" }), "permission-denied");
});
t("nome vazio: invalid-argument (nada criado)", async () => {
  reset(); await rejeita(run("criarCliente", comoNutri, { nome: "   " }), "invalid-argument"); assert.equal(st.users.size, 0);
});
t("criarCliente: conta + cadastro vinculados, código/senha no formato", async () => {
  reset(); const r = await run("criarCliente", comoNutri, { nome: "Maria", contato: { telefone: "119" }, objetivo: "x" });
  assert.match(r.codigo, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/); assert.match(r.senha, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{10}$/);
  const u = st.users.get(r.codigo.toLowerCase() + "@clientes.appnutri.local"); assert.ok(u); assert.equal(u.password, r.senha);
  const d = st.docs.get(r.clienteId); assert.equal(d.authUid, u.uid); assert.equal(d.codigo, r.codigo);
  assert.equal(d.ativo, true); assert.equal(d.primeiroAcessoConcluido, false); assert.equal(d.acompanhaDiario, true);
  assert.equal(d.contato.telefone, "119"); assert.equal(JSON.stringify(d).includes(r.senha), false, "senha não pode ser gravada");
});
t("colisão de código: tenta de novo até achar um livre", async () => {
  reset({ forceCollisions: 3 }); const r = await run("criarCliente", comoNutri, { nome: "M" }); assert.equal(st.createCalls, 4); assert.ok(r.clienteId);
});
t("8 colisões seguidas: resource-exhausted e nada fica pela metade", async () => {
  reset({ forceCollisions: 99 }); await rejeita(run("criarCliente", comoNutri, { nome: "M" }), "resource-exhausted");
  assert.equal(st.docs.size, 0); assert.equal(st.createCalls, 8);
});
t("falha ao gravar o cadastro: a conta é desfeita (sem login órfão)", async () => {
  reset({ failSet: true }); await rejeita(run("criarCliente", comoNutri, { nome: "M" }), "internal");
  assert.equal(st.users.size, 0); assert.equal(st.deleted.length, 1); assert.equal(st.docs.size, 0);
});
t("entradas longas são cortadas (nome 120)", async () => {
  reset(); const r = await run("criarCliente", comoNutri, { nome: "x".repeat(500) }); assert.equal(st.docs.get(r.clienteId).nome.length, 120);
});
t("redefinir: troca a senha da conta existente, mantém o código", async () => {
  reset(); const c = await run("criarCliente", comoNutri, { nome: "M" });
  const r = await run("redefinirSenhaCliente", comoNutri, { clienteId: c.clienteId });
  assert.equal(r.codigo, c.codigo); assert.notEqual(r.senha, c.senha);
  assert.equal(st.users.get(c.codigo.toLowerCase() + "@clientes.appnutri.local").password, r.senha);
});
t("redefinir: cliente inexistente → not-found; sem id → invalid-argument", async () => {
  reset(); await rejeita(run("redefinirSenhaCliente", comoNutri, { clienteId: "nao" }), "not-found");
  await rejeita(run("redefinirSenhaCliente", comoNutri, {}), "invalid-argument");
});
t("redefinir: repara cadastro órfão (authUid nulo) criando a conta com o código antigo", async () => {
  reset(); st.docs.set("velho", { nome: "V", codigo: "Tzcb9p", authUid: null });
  const r = await run("redefinirSenhaCliente", comoNutri, { clienteId: "velho" });
  assert.equal(r.codigo, "Tzcb9p"); const u = st.users.get("tzcb9p@clientes.appnutri.local"); assert.ok(u); assert.equal(st.docs.get("velho").authUid, u.uid);
});
t("redefinir: órfão cuja conta já existe no Auth → vincula e troca a senha", async () => {
  reset(); st.users.set("abc123@clientes.appnutri.local", { uid: "uidX", password: "antiga" });
  st.docs.set("velho", { nome: "V", codigo: "ABC123", authUid: null });
  const r = await run("redefinirSenhaCliente", comoNutri, { clienteId: "velho" });
  assert.equal(st.docs.get("velho").authUid, "uidX"); assert.equal(st.users.get("abc123@clientes.appnutri.local").password, r.senha);
});
t("redefinir: authUid aponta para conta que sumiu → recria", async () => {
  reset(); st.docs.set("c", { nome: "V", codigo: "ZZZ999", authUid: "fantasma" });
  await run("redefinirSenhaCliente", comoNutri, { clienteId: "c" }); assert.ok(st.users.get("zzz999@clientes.appnutri.local"));
  assert.notEqual(st.docs.get("c").authUid, "fantasma");
});
t("redefinir: cadastro sem código algum → gera código novo e grava", async () => {
  reset(); st.docs.set("c", { nome: "V", authUid: null });
  const r = await run("redefinirSenhaCliente", comoNutri, { clienteId: "c" }); assert.match(r.codigo, /^[A-Z2-9]{6}$/); assert.equal(st.docs.get("c").codigo, r.codigo);
});

t("excluirCliente: exige arquivado + nome; apaga tudo e deixa só registro mínimo", async () => {
  reset(); const r = await run("criarCliente", comoNutri, { nome: "Ana Souza" });
  const id = [...st.docs.keys()][0]; const email = r.codigo.toLowerCase() + "@clientes.appnutri.local";
  st.extra = [{ col: "financeiro", clienteId: id }, { col: "agenda", clienteId: id }, { col: "agenda", clienteId: "outro" }];
  await rejeita(run("excluirCliente", { uid: "x" }, { clienteId: id, confirmacao: "Ana Souza" }), "permission-denied");
  await rejeita(run("excluirCliente", comoNutri, { clienteId: id, confirmacao: "Ana Souza" }), "invalid-argument"); // não arquivado
  await run("definirStatusCliente", comoNutri, { clienteId: id, status: "excluido" });
  await rejeita(run("excluirCliente", comoNutri, { clienteId: id, confirmacao: "Outra Pessoa" }), "invalid-argument");
  await rejeita(run("excluirCliente", comoNutri, { clienteId: "nao-existe", confirmacao: "x" }), "not-found");
  assert.ok(st.docs.has(id)); assert.ok(st.users.has(email));
  await run("excluirCliente", comoNutri, { clienteId: id, confirmacao: "  ana   souza " });
  assert.ok(!st.docs.has(id)); assert.ok(!st.users.has(email));
  assert.deepEqual(st.recursivo, [id]);
  assert.equal(st.extra.length, 1); assert.equal(st.extra[0].clienteId, "outro");
  assert.equal(st.top.length, 1); assert.equal(st.top[0].col, "auditExclusoes"); assert.equal(st.top[0].clienteId, id);
  assert.ok(!JSON.stringify(st.top).includes("Ana"));
});

(async () => {
  let ok = 0; const falhas = [];
  for (const [nome, fn] of casos) { try { await fn(); ok++; console.log("ok   -", nome); } catch (e) { falhas.push(nome); console.log("FALHA-", nome, "\n       ", e.message.split("\n")[0]); } }
  console.log(`\n${ok}/${casos.length} passaram`); process.exit(falhas.length ? 1 : 0);
})();
