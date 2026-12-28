// shared/agenda-util.js
// Regras da Agenda sem Firebase: próxima consulta do cliente, consultas vencidas,
// conflitos de horário, horários livres, filtros e a grade da visão panorâmica.
// Datas são strings "AAAA-MM-DD" e horas "HH:MM" (sem fuso, como gravadas na agenda).

export const EXPEDIENTE = { inicio: "08:00", fim: "18:00" }; // base dos "horários livres"
const OCUPAM_HORARIO = ["agendada", "realizada"]; // cancelada e faltou liberam o horário

const minutos = (hhmm) => {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const hhmm = (min) => String(Math.floor(min / 60)).padStart(2, "0") + ":" + String(min % 60).padStart(2, "0");
const duracao = (a) => Number(a.duracaoMin) > 0 ? Number(a.duracaoMin) : 60;
const chave = (a) => `${a.data} ${a.hora || "00:00"}`;

export function somarDias(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diaDaSemana(iso) { // 0 = domingo
  return new Date(iso + "T00:00:00Z").getUTCDay();
}

export function horaFim(a) { return hhmm(Math.min(24 * 60 - 1, minutos(a.hora) + duracao(a))); }

// Passou do horário final e continua "agendada": falta registrar o desfecho.
export function consultaVencida(a, agora = new Date()) {
  if (!a || a.status !== "agendada" || !a.data) return false;
  const [ano, mes, dia] = a.data.split("-").map(Number);
  const [h, m] = String(a.hora || "00:00").split(":").map(Number);
  const fim = new Date(ano, mes - 1, dia, h || 0, (m || 0) + duracao(a));
  return fim.getTime() <= agora.getTime();
}

// Valor do campo cliente.proximaConsulta derivado da agenda:
// a próxima consulta agendada de hoje em diante; se não houver, a mais recente que
// ficou para trás (gera o alerta "Consulta atrasada"); senão null.
export function calcularProximaConsulta(itensDoCliente, hojeISO) {
  const abertas = (itensDoCliente || []).filter((a) => a.status === "agendada" && a.data);
  const futuras = abertas.filter((a) => a.data >= hojeISO).sort((a, b) => chave(a).localeCompare(chave(b)));
  if (futuras.length) return futuras[0].data;
  const passadas = abertas.sort((a, b) => chave(b).localeCompare(chave(a)));
  return passadas.length ? passadas[0].data : null;
}

// Consultas que ocupam o mesmo horário (ignora a própria, ao editar).
export function conflitos(agenda, candidato, ignorarId = null) {
  const ini = minutos(candidato.hora), fim = ini + duracao(candidato);
  return agenda.filter((a) => a.id !== ignorarId && a.data === candidato.data && OCUPAM_HORARIO.includes(a.status)
    && minutos(a.hora) < fim && ini < minutos(a.hora) + duracao(a));
}

// Faixas livres no expediente, com pelo menos `minimo` minutos.
export function horariosLivres(itensDoDia, { inicio = EXPEDIENTE.inicio, fim = EXPEDIENTE.fim, minimo = 30 } = {}) {
  const blocos = itensDoDia.filter((a) => OCUPAM_HORARIO.includes(a.status))
    .map((a) => [minutos(a.hora), minutos(a.hora) + duracao(a)]).sort((x, y) => x[0] - y[0]);
  const livres = [];
  let cursor = minutos(inicio);
  const limite = minutos(fim);
  for (const [i, f] of blocos) {
    if (i - cursor >= minimo) livres.push({ de: hhmm(cursor), ate: hhmm(Math.min(i, limite)) });
    cursor = Math.max(cursor, f);
  }
  if (limite - cursor >= minimo) livres.push({ de: hhmm(cursor), ate: hhmm(limite) });
  return livres.filter((l) => minutos(l.ate) > minutos(l.de));
}

// ---------- filtros ----------

// Lista (e não objeto) para manter a ordem: chaves numéricas de objeto vão sempre para o início.
export const PERIODOS = [["hoje", "Hoje", "Hoje"], ["7", "7 dias", "Próximos 7 dias"], ["30", "30 dias", "Próximos 30 dias"], ["tudo", "Tudo", "Todas as consultas"]];

export function intervaloDoPeriodo(periodo, hojeISO) {
  if (periodo === "hoje") return { de: hojeISO, ate: hojeISO };
  if (periodo === "7") return { de: hojeISO, ate: somarDias(hojeISO, 6) };
  if (periodo === "30") return { de: hojeISO, ate: somarDias(hojeISO, 29) };
  return null;
}

// status: "todos" | agendada | realizada | cancelada | faltou | "sem_desfecho" (vencidas)
export function filtrarAgenda(agenda, { periodo = "7", status = "todos", clienteId = "", dia = "" } = {}, hojeISO, agora = new Date()) {
  const faixa = intervaloDoPeriodo(periodo, hojeISO);
  return agenda.filter((a) => {
    if (clienteId && a.clienteId !== clienteId) return false;
    if (status === "sem_desfecho") { if (!consultaVencida(a, agora)) return false; }
    else if (status !== "todos" && a.status !== status) return false;
    if (dia) return a.data === dia;
    if (status === "sem_desfecho") return true; // vencidas ficam no passado: o período não se aplica
    return !faixa || (a.data >= faixa.de && a.data <= faixa.ate);
  }).sort((a, b) => chave(a).localeCompare(chave(b)));
}

// ---------- visão panorâmica ----------

export function resumoPorDia(agenda, agora = new Date()) {
  const mapa = new Map();
  for (const a of agenda) {
    if (!a.data) continue;
    const r = mapa.get(a.data) || { total: 0, minutos: 0, vencidas: 0 };
    if (OCUPAM_HORARIO.includes(a.status)) { r.total += 1; r.minutos += duracao(a); }
    if (consultaVencida(a, agora)) r.vencidas += 1;
    mapa.set(a.data, r);
  }
  return mapa;
}

// Semanas (segunda a domingo) que cobrem o intervalo. `dentro` marca os dias do período.
export function montarSemanas(de, ate) {
  const atrasoSegunda = (diaDaSemana(de) + 6) % 7;
  let atual = somarDias(de, -atrasoSegunda);
  const semanas = [];
  while (atual <= ate) {
    const semana = [];
    for (let i = 0; i < 7; i++) { semana.push({ data: atual, dentro: atual >= de && atual <= ate }); atual = somarDias(atual, 1); }
    semanas.push(semana);
  }
  return semanas;
}
