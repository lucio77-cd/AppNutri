// node --test tests/agenda-util.test.js  (sem emulador)
const { test, describe, before } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
const { pathToFileURL } = require("node:url");
let U;
before(async () => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ag-")), "agenda.mjs");
  fs.copyFileSync(path.join(__dirname, "../shared/agenda-util.js"), tmp);
  U = await import(pathToFileURL(tmp).href);
});
const ag = (o) => ({ id: o.id || Math.random().toString(36).slice(2), status: "agendada", duracaoMin: 60, hora: "09:00", clienteId: "c1", ...o });
const AGORA = new Date(2026, 11, 28, 10, 30); // 28/12/2026 10:30 (local)

describe("próxima consulta derivada da agenda", () => {
  test("pega a próxima agendada de hoje em diante", () => {
    const itens = [ag({ data: "2027-01-10" }), ag({ data: "2026-12-30" }), ag({ data: "2026-12-29", status: "cancelada" })];
    assert.equal(U.calcularProximaConsulta(itens, "2026-12-28"), "2026-12-30");
  });
  test("realizada, cancelada e faltou não contam; sem nenhuma, devolve null", () => {
    const itens = [ag({ data: "2026-12-30", status: "realizada" }), ag({ data: "2026-12-31", status: "faltou" })];
    assert.equal(U.calcularProximaConsulta(itens, "2026-12-28"), null);
    assert.equal(U.calcularProximaConsulta([], "2026-12-28"), null);
  });
  test("sem futura, mantém a vencida mais recente (gera o alerta de atraso)", () => {
    const itens = [ag({ data: "2026-12-20" }), ag({ data: "2026-12-25" })];
    assert.equal(U.calcularProximaConsulta(itens, "2026-12-28"), "2026-12-25");
    assert.equal(U.calcularProximaConsulta([...itens, ag({ data: "2027-01-02" })], "2026-12-28"), "2027-01-02");
  });
  test("consulta de hoje conta como próxima", () => {
    assert.equal(U.calcularProximaConsulta([ag({ data: "2026-12-28", hora: "07:00" })], "2026-12-28"), "2026-12-28");
  });
});

describe("vencidas", () => {
  test("só agendada que já terminou", () => {
    assert.equal(U.consultaVencida(ag({ data: "2026-12-27" }), AGORA), true);
    assert.equal(U.consultaVencida(ag({ data: "2026-12-28", hora: "09:00" }), AGORA), true); // terminou 10:00
    assert.equal(U.consultaVencida(ag({ data: "2026-12-28", hora: "10:00" }), AGORA), false); // em andamento
    assert.equal(U.consultaVencida(ag({ data: "2026-12-29" }), AGORA), false);
    assert.equal(U.consultaVencida(ag({ data: "2026-12-20", status: "realizada" }), AGORA), false);
  });
});

describe("conflitos e horários livres", () => {
  const dia = [ag({ id: "a", data: "2026-12-29", hora: "09:00" }), ag({ id: "b", data: "2026-12-29", hora: "14:00", duracaoMin: 30 }), ag({ id: "c", data: "2026-12-29", hora: "11:00", status: "cancelada" })];
  test("detecta sobreposição, ignora canceladas, a própria consulta e horário encostado", () => {
    assert.deepEqual(U.conflitos(dia, { data: "2026-12-29", hora: "09:30", duracaoMin: 60 }).map((x) => x.id), ["a"]);
    assert.equal(U.conflitos(dia, { data: "2026-12-29", hora: "10:00", duracaoMin: 60 }).length, 0); // começa quando a outra termina
    assert.equal(U.conflitos(dia, { data: "2026-12-29", hora: "11:00", duracaoMin: 60 }).length, 0); // cancelada libera
    assert.equal(U.conflitos(dia, { data: "2026-12-29", hora: "09:00", duracaoMin: 60 }, "a").length, 0);
  });
  test("faixas livres do expediente 08–18 (mínimo 30 min)", () => {
    assert.deepEqual(U.horariosLivres(dia), [{ de: "08:00", ate: "09:00" }, { de: "10:00", ate: "14:00" }, { de: "14:30", ate: "18:00" }]);
    assert.deepEqual(U.horariosLivres([]), [{ de: "08:00", ate: "18:00" }]);
  });
});

describe("filtros", () => {
  const lista = [
    ag({ id: "hoje", data: "2026-12-28", hora: "15:00" }), ag({ id: "d3", data: "2026-12-31" }), ag({ id: "d10", data: "2027-01-06", clienteId: "c2" }),
    ag({ id: "d40", data: "2027-02-10" }), ag({ id: "venc", data: "2026-12-20" }), ag({ id: "real", data: "2026-12-10", status: "realizada" }),
  ];
  const ids = (f) => U.filtrarAgenda(lista, f, "2026-12-28", AGORA).map((a) => a.id);
  test("períodos", () => {
    assert.deepEqual(ids({ periodo: "hoje" }), ["hoje"]);
    assert.deepEqual(ids({ periodo: "7" }), ["hoje", "d3"]);
    assert.deepEqual(ids({ periodo: "30" }), ["hoje", "d3", "d10"]);
    assert.deepEqual(ids({ periodo: "tudo" }), ["real", "venc", "hoje", "d3", "d10", "d40"]);
  });
  test("status, cliente, dia e sem desfecho", () => {
    assert.deepEqual(ids({ periodo: "tudo", status: "realizada" }), ["real"]);
    assert.deepEqual(ids({ periodo: "tudo", clienteId: "c2" }), ["d10"]);
    assert.deepEqual(ids({ periodo: "7", dia: "2026-12-31" }), ["d3"]);
    assert.deepEqual(ids({ periodo: "hoje", status: "sem_desfecho" }), ["venc"]); // período não se aplica às vencidas
  });
});

describe("visão panorâmica", () => {
  test("resumo por dia conta só quem ocupa horário e marca vencidas", () => {
    const r = U.resumoPorDia([ag({ data: "2026-12-29" }), ag({ data: "2026-12-29", hora: "11:00", status: "cancelada" }), ag({ data: "2026-12-27" })], AGORA);
    assert.deepEqual(r.get("2026-12-29"), { total: 1, minutos: 60, vencidas: 0 });
    assert.equal(r.get("2026-12-27").vencidas, 1);
  });
  test("semanas começam na segunda e marcam os dias dentro do período", () => {
    const s = U.montarSemanas("2026-12-28", "2027-01-03"); // segunda a domingo
    assert.equal(s.length, 1); assert.equal(s[0][0].data, "2026-12-28"); assert.ok(s[0].every((d) => d.dentro));
    const t = U.montarSemanas("2026-12-30", "2027-01-05"); // quarta a terça
    assert.equal(t.length, 2); assert.equal(t[0][0].data, "2026-12-28"); assert.equal(t[0][0].dentro, false); assert.equal(t[0][2].dentro, true);
  });
  test("somarDias atravessa mês e ano", () => { assert.equal(U.somarDias("2026-12-31", 1), "2027-01-01"); });
});
