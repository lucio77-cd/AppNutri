// Roda com: node --test tests/pontos-atencao.test.js   (não precisa de emulador)
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const os = require("node:os");

const RAIZ = path.join(__dirname, "..");
let M;
async function modulo() {
  if (M) return M;
  // o módulo é ESM com extensão .js: copia para .mjs temporário para importar no Node.
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "pa-")), "pontos.mjs");
  fs.copyFileSync(path.join(RAIZ, "shared/pontos-atencao.js"), tmp);
  M = await import(pathToFileURL(tmp).href);
  return M;
}
const R = (obj) => Object.fromEntries(Object.entries(obj).map(([id, resposta]) => [id, { categoria: "x", pergunta: "P " + id, resposta }]));

describe("regras", () => {
  test("sem respostas ou sem sinais: nada aparece (sem chute)", async () => {
    const m = await modulo();
    assert.deepEqual(m.calcularPontos({}), []);
    assert.deepEqual(m.calcularPontos(R({ frutas: "1 vez por dia", agua: "Mais de 2 litros", estresse: "Baixo" })), []);
  });

  test("clínico: priorizar só por regra objetiva (renal, diabetes+glicemia, alergia diagnosticada)", async () => {
    const m = await modulo();
    const renal = m.calcularPontos(R({ condicoes: ["Doença renal"] })).find((p) => p.id === "clinico");
    assert.equal(renal.nivel, "priorizar");
    const diab = m.calcularPontos(R({ condicoes: ["Diabetes"], medicamentos: "Sim, diariamente", medicamentosTipo: ["Para diabetes ou glicemia"] })).find((p) => p.id === "clinico");
    assert.equal(diab.nivel, "priorizar");
    const diabSemRemedio = m.calcularPontos(R({ condicoes: ["Diabetes"] })).find((p) => p.id === "clinico");
    assert.equal(diabSemRemedio.nivel, "conversar");
    const alergia = m.calcularPontos(R({ alergias: "Alergia diagnosticada" })).find((p) => p.id === "clinico");
    assert.equal(alergia.nivel, "priorizar");
    const suspeita = m.calcularPontos(R({ alergias: "Tenho suspeita, sem diagnóstico" })).find((p) => p.id === "clinico");
    assert.equal(suspeita.nivel, "conversar");
  });

  test("nenhum outro ponto chega a 'priorizar', mesmo com todos os sinais", async () => {
    const m = await modulo();
    const tudo = R({
      ultraprocessados: "Todos ou quase todos os dias", frutas: "Nunca ou quase nunca", vegetais: "Raramente", agua: "Menos de 500 ml",
      trabalho: "Trabalho noturno", sono: "Menos de 5 horas", estresse: "Muito alto", barreiras: ["Falta de tempo", "Custo dos alimentos", "Questões emocionais"],
      emocaoComida: "Quase sempre", perdaControle: "Frequentemente", intestino: "Prisão de ventre frequente",
      digestao: ["Gases", "Dor abdominal", "Náusea"], orcamento: "Muito limitado", acesso: "Tenho dificuldade de acesso ou transporte",
    });
    m.calcularPontos(tudo).filter((p) => p.id !== "clinico").forEach((p) => assert.notEqual(p.nivel, "priorizar", p.id));
  });

  test("padrão alimentar: 1–2 sinais observar; 3 ou mais conversar", async () => {
    const m = await modulo();
    const um = m.calcularPontos(R({ frutas: "Raramente", agua: "500 ml a 1 litro" })).find((p) => p.id === "padrao");
    assert.equal(um.nivel, "observar");
    const tres = m.calcularPontos(R({ frutas: "Raramente", agua: "Menos de 500 ml", ultraprocessados: "3 a 5 dias por semana" })).find((p) => p.id === "padrao");
    assert.equal(tres.nivel, "conversar");
    assert.equal(tres.evidencias.length, 3);
  });

  test("'Prefiro conversar' vira sinal de conversar, nunca de problema; 'Prefiro não responder' não conta", async () => {
    const m = await modulo();
    const d = m.calcularPontos(R({ intestino: "Prefiro conversar na consulta" })).find((p) => p.id === "digestivo");
    assert.equal(d.nivel, "conversar");
    const rel = m.calcularPontos(R({ perdaControle: "Prefiro conversar em particular" })).find((p) => p.id === "relacao");
    assert.equal(rel.nivel, "conversar");
    assert.equal(rel.rotuloNivel, "Conversar com cuidado");
    assert.equal(m.calcularPontos(R({ orcamento: "Prefiro não responder" })).length, 0);
  });

  test("relação com a comida: rótulo 'com cuidado' só no nível conversar; observar segue 'Observar'", async () => {
    const m = await modulo();
    const o = m.calcularPontos(R({ barreiras: ["Questões emocionais"] })).find((p) => p.id === "relacao");
    assert.equal(o.nivel, "observar"); assert.equal(o.rotuloNivel, "Observar");
  });

  test("evidências trazem a pergunta e a resposta exatas; PES é rascunho neutro", async () => {
    const m = await modulo();
    const p = m.calcularPontos(R({ estresse: "Alto", sono: "Menos de 5 horas", trabalho: "Trabalho noturno" })).find((x) => x.id === "rotina");
    assert.equal(p.nivel, "conversar");
    assert.ok(p.evidencias.some((e) => e.id === "sono" && e.resposta === "Menos de 5 horas"));
    assert.match(p.rascunhoPES, /Relacionado a: \(preencher\)/);
    assert.ok(p.perguntas.length >= 2 && p.perguntas.length <= 4);
  });

  test("assinatura muda quando a resposta muda (base do 'ignorado só volta se mudar')", async () => {
    const m = await modulo();
    const a = m.calcularPontos(R({ frutas: "Raramente" })).find((p) => p.id === "padrao").assinatura;
    const igual = m.calcularPontos(R({ frutas: "Raramente", cafe: "Todos ou quase todos os dias" })).find((p) => p.id === "padrao").assinatura;
    const outra = m.calcularPontos(R({ frutas: "Nunca ou quase nunca" })).find((p) => p.id === "padrao").assinatura;
    assert.equal(a, igual); // resposta que não dispara nada não altera a assinatura
    assert.notEqual(a, outra);
  });

  test("ordenação: priorizar > conversar > observar; preferências saem separadas", async () => {
    const m = await modulo();
    const lista = m.calcularPontos(R({ frutas: "Raramente", intestino: "Prisão de ventre frequente", orcamento: "Muito limitado", condicoes: ["Doença renal"] }));
    assert.deepEqual(lista.map((p) => p.id + ":" + p.nivel), ["clinico:priorizar", "acesso:conversar", "padrao:observar", "digestivo:observar"]);
    assert.equal(lista[0].id, "clinico");
    const pref = m.preferenciasAcompanhamento(R({ prontidao: "Quero começar aos poucos", prazo: "Não", temas: ["Digestão e intestino"] }));
    assert.deepEqual(pref.map((x) => x.rotulo), ["Preparo para mudar", "Temas que quer conversar"]);
  });
});

describe("consistência com o formulário (cliente/inicio.html)", () => {
  test("todo id de pergunta e todo texto de opção usado nas regras existe no formulário", () => {
    const form = fs.readFileSync(path.join(RAIZ, "cliente/inicio.html"), "utf8");
    const fonte = fs.readFileSync(path.join(RAIZ, "shared/pontos-atencao.js"), "utf8");
    // Mapa id -> texto do bloco da pergunta no formulário.
    const blocos = {};
    for (const m of form.matchAll(/\{id:"(\w+)",pergunta:"[^"]*"[^\n]*/g)) blocos[m[1]] = m[0];
    const usos = [];
    for (const m of fonte.matchAll(/sinal\(r, "(\w+)", \[([^\]]*)\]/g)) usos.push([m[1], m[2]]);
    for (const m of fonte.matchAll(/tem\(r, "(\w+)", ([^)]*)\)/g)) usos.push([m[1], m[2]]);
    for (const m of fonte.matchAll(/evidenciaDe\(r, "(\w+)"/g)) usos.push([m[1], ""]);
    for (const m of fonte.matchAll(/resp\(r, "(\w+)"\)/g)) usos.push([m[1], ""]);
    assert.ok(usos.length > 30, "poucos usos encontrados: " + usos.length);
    const faltando = [];
    for (const [id, lista] of usos) {
      if (!blocos[id]) { faltando.push("pergunta " + id); continue; }
      for (const o of lista.matchAll(/"([^"]+)"/g)) {
        if (!blocos[id].includes('"' + o[1] + '"')) faltando.push(id + ' → "' + o[1] + '"');
      }
    }
    assert.deepEqual(faltando, []);
  });
});
