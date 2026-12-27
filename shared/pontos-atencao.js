// shared/pontos-atencao.js
//
// Pontos de atenção da anamnese — APOIO À LEITURA da nutricionista.
// Não é diagnóstico, não gera pontuação de triagem e a cliente nunca vê isto.
//
// Módulo puro (sem Firebase): recebe `respostasEstruturadas` e devolve os pontos.
// As regras comparam o TEXTO EXATO das opções do formulário (cliente/inicio.html).
// O teste tests/pontos-atencao.test.js garante que cada texto usado aqui ainda
// existe no formulário.
//
// >>> REGRAS A VALIDAR COM A NUTRICIONISTA <<<  Os cortes abaixo são hipóteses.
// Ao mudar qualquer regra, aumente VERSAO_REGRAS (a decisão registra a versão).

export const VERSAO_REGRAS = 1;
export const REGRAS_A_VALIDAR = true;

export const NIVEIS = {
  observar: "Observar",
  conversar: "Conversar na consulta",
  priorizar: "Priorizar",
};
const ORDEM = { observar: 1, conversar: 2, priorizar: 3 };

// ---------- utilitários ----------

function comoLista(resposta) {
  if (resposta == null) return [];
  return Array.isArray(resposta) ? resposta.map(String) : [String(resposta)];
}

// Procura, em `id`, qualquer uma das `opcoes`. Devolve a evidência ou null.
function sinal(r, id, opcoes, extra = {}) {
  const item = r[id];
  if (!item) return null;
  const achadas = comoLista(item.resposta).filter((x) => opcoes.includes(x));
  if (!achadas.length) return null;
  return {
    id,
    pergunta: item.pergunta || id,
    resposta: achadas.join(", "),
    nivel: extra.nivel || "observar",
    peso: extra.peso === "opcoes" ? achadas.length : 1,
  };
}

function resp(r, id) {
  return r[id] ? comoLista(r[id].resposta) : [];
}
function tem(r, id, ...opcoes) {
  return resp(r, id).some((x) => opcoes.includes(x));
}
function evidenciaDe(r, id, rotuloExtra) {
  const item = r[id];
  return {
    id,
    pergunta: (item && item.pergunta) || id,
    resposta: resp(r, id).join(", ") + (rotuloExtra ? " (" + rotuloExtra + ")" : ""),
    nivel: "priorizar",
    peso: 1,
  };
}

// ---------- definição dos pontos ----------

const PONTOS = [
  {
    id: "clinico",
    nome: "Clínico que pede atenção",
    perguntas: [
      "Fez exames recentemente? Tem acompanhamento médico?",
      "Pode trazer a lista de medicamentos com as doses?",
      "Se houver alergia: já teve reação com sintomas graves?",
    ],
    avaliar(r) {
      const s = [];
      const add = (x) => x && s.push(x);
      add(sinal(r, "condicoes", [
        "Diabetes", "Pré-diabetes ou resistência à insulina", "Pressão alta",
        "Colesterol ou triglicerídeos elevados", "Doença renal", "Doença do fígado",
        "Doença da tireoide", "Doença gastrointestinal", "Anemia ou deficiência nutricional",
        "Doença cardiovascular", "Outra condição para conversar na consulta",
      ], { nivel: "conversar" }));
      add(sinal(r, "medicamentos", ["Sim, diariamente"], { nivel: "conversar" }));
      add(sinal(r, "medicamentos", ["Sim, ocasionalmente"], { nivel: "observar" }));
      add(sinal(r, "medicamentosTipo", ["Prefiro revisar na consulta"], { nivel: "conversar" }));
      add(sinal(r, "suplementosTipo", ["Produtos para emagrecimento", "Fitoterápicos ou chás concentrados"], { nivel: "conversar" }));
      add(sinal(r, "alergias", ["Alergia diagnosticada", "Intolerância diagnosticada", "Tenho suspeita, sem diagnóstico"], { nivel: "conversar" }));
      // Regras objetivas de prioridade (únicas em que "Priorizar" é permitido):
      if (tem(r, "condicoes", "Doença renal")) add(evidenciaDe(r, "condicoes", "doença renal"));
      if (tem(r, "condicoes", "Diabetes") && tem(r, "medicamentosTipo", "Para diabetes ou glicemia")) {
        add(evidenciaDe(r, "medicamentosTipo", "diabetes + medicamento para glicemia"));
      }
      if (tem(r, "alergias", "Alergia diagnosticada")) add(evidenciaDe(r, "alergias", "alergia diagnosticada"));
      return { sinais: s };
    },
  },
  {
    id: "padrao",
    nome: "Padrão alimentar",
    perguntas: [
      "Como é um dia alimentar habitual, do café da manhã à ceia?",
      "Em que momentos entram os ultraprocessados?",
      "O que seria mais fácil trocar primeiro?",
    ],
    conversarComContagem: 3,
    avaliar(r) {
      const s = [
        sinal(r, "ultraprocessados", ["Todos ou quase todos os dias", "3 a 5 dias por semana"]),
        sinal(r, "frutas", ["Raramente", "Nunca ou quase nunca"]),
        sinal(r, "vegetais", ["Raramente", "Nunca ou quase nunca"]),
        sinal(r, "leguminosas", ["Raramente", "Não costumo comer"]),
        sinal(r, "agua", ["Menos de 500 ml", "500 ml a 1 litro"]),
        sinal(r, "bebidas", ["Refrigerante comum", "Suco industrializado", "Bebida alcoólica"]),
        sinal(r, "cafe", ["Raramente ou nunca"]),
      ];
      return { sinais: s.filter(Boolean) };
    },
  },
  {
    id: "rotina",
    nome: "Rotina apertada",
    perguntas: [
      "Quais são os horários reais de trabalho e de refeições?",
      "Levar marmita é possível? Em quais dias?",
      "Quem cozinha nos dias mais difíceis?",
    ],
    conversarComContagem: 3,
    avaliar(r) {
      const s = [
        sinal(r, "trabalho", ["Turnos alternados", "Trabalho noturno", "Escala de plantão"]),
        sinal(r, "localRefeicoes", ["Restaurante ou refeitório", "Lanchonete ou fast-food", "Na rua, entre compromissos"]),
        sinal(r, "preparo", ["Compro comida pronta"]),
        sinal(r, "sono", ["Menos de 5 horas", "5 a 6 horas"]),
        sinal(r, "sonoQualidade", ["Ruim", "Muito ruim"]),
        sinal(r, "estresse", ["Alto", "Muito alto"]),
        sinal(r, "barreiras", ["Falta de tempo", "Cansaço", "Rotina imprevisível"]),
      ];
      return { sinais: s.filter(Boolean) };
    },
  },
  {
    id: "relacao",
    nome: "Relação com a comida",
    cuidado: true, // o rótulo do nível vira "Conversar com cuidado"
    perguntas: [
      "Em que momentos isso costuma acontecer?",
      "O que ajuda e o que piora?",
      "Já teve acompanhamento psicológico? Gostaria de conversar sobre isso?",
    ],
    avaliar(r) {
      const s = [
        sinal(r, "emocaoComida", ["Frequentemente", "Quase sempre", "Prefiro conversar em particular"], { nivel: "conversar" }),
        sinal(r, "perdaControle", ["Às vezes", "Frequentemente", "Prefiro conversar em particular"], { nivel: "conversar" }),
        sinal(r, "saciedade", ["Quase todos os dias", "Prefiro conversar em particular"], { nivel: "conversar" }),
        sinal(r, "objetivos", ["Melhorar minha relação com a comida"], { nivel: "conversar" }),
        sinal(r, "dificuldades", ["Ansiedade ou estresse"], { nivel: "observar" }),
        sinal(r, "barreiras", ["Questões emocionais"], { nivel: "observar" }),
      ];
      return { sinais: s.filter(Boolean) };
    },
  },
  {
    id: "digestivo",
    nome: "Digestivo",
    perguntas: [
      "Desde quando acontece?",
      "Percebe relação com algum alimento específico?",
      "Já fez exames ou investigação médica?",
    ],
    conversarComContagem: 2,
    avaliar(r) {
      const s = [
        sinal(r, "intestino", ["Prisão de ventre frequente", "Fezes frequentemente soltas", "Alterna entre prisão de ventre e fezes soltas"]),
        sinal(r, "intestino", ["Prefiro conversar na consulta"], { nivel: "conversar" }),
        sinal(r, "digestao", ["Inchaço abdominal", "Gases", "Azia ou refluxo", "Dor abdominal", "Náusea", "Diarreia", "Prisão de ventre"], { peso: "opcoes" }),
        sinal(r, "digestao", ["Prefiro conversar na consulta"], { nivel: "conversar" }),
      ];
      return { sinais: s.filter(Boolean) };
    },
  },
  {
    id: "acesso",
    nome: "Acesso e orçamento",
    perguntas: [
      "Onde costuma comprar os alimentos?",
      "O que mais pesa no orçamento da alimentação?",
      "Quais alimentos acessíveis a pessoa gosta?",
    ],
    conversarComContagem: 3,
    avaliar(r) {
      const s = [
        sinal(r, "orcamento", ["Muito limitado"], { nivel: "conversar" }),
        sinal(r, "orcamento", ["Limitado"], { nivel: "observar" }),
        sinal(r, "acesso", ["Tenho dificuldade de acesso ou transporte", "Prefiro conversar na consulta"], { nivel: "conversar" }),
        sinal(r, "acesso", ["Sim, mas depende do preço"], { nivel: "observar" }),
        sinal(r, "cozinha", ["Quase não tenho estrutura para cozinhar"], { nivel: "observar" }),
        sinal(r, "barreiras", ["Custo dos alimentos"], { nivel: "observar" }),
      ];
      return { sinais: s.filter(Boolean) };
    },
  },
];

export const IDS_PONTOS = PONTOS.map((p) => p.id);

// ---------- cálculo ----------

function nivelDoPonto(ponto, sinais) {
  let nivel = sinais.reduce((m, x) => (ORDEM[x.nivel] > ORDEM[m] ? x.nivel : m), "observar");
  const total = sinais.reduce((n, x) => n + x.peso, 0);
  if (ponto.conversarComContagem && total >= ponto.conversarComContagem && ORDEM[nivel] < ORDEM.conversar) {
    nivel = "conversar";
  }
  // "Priorizar" só existe no ponto Clínico, por regra objetiva.
  if (ponto.id !== "clinico" && nivel === "priorizar") nivel = "conversar";
  return nivel;
}

// Resumo (hash) das respostas que dispararam o ponto: muda quando elas mudam.
// Guardamos só o hash, para a decisão não copiar as respostas de saúde da cliente.
function hash53(texto) { // cyrb53: não criptográfico, basta para detectar mudança
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function assinaturaDe(nivel, evidencias) {
  const partes = evidencias.map((e) => e.id + "=" + e.resposta).sort();
  return nivel + ":" + hash53(partes.join("|"));
}

// Rascunho neutro (a nutricionista edita ou apaga). Não conclui nada.
export function rascunhoPES(nome, evidencias) {
  const ev = evidencias.map((e) => e.pergunta + " " + e.resposta).join("; ");
  return "Ponto a avaliar: " + nome + ".\nRelacionado a: (preencher).\nEvidenciado por: " + ev + ".";
}

export function rotuloNivel(ponto, nivel) {
  if (ponto.cuidado && nivel === "conversar") return "Conversar com cuidado";
  return NIVEIS[nivel];
}

// Devolve os pontos que aparecem, do mais alto nível para o mais baixo.
export function calcularPontos(respostasEstruturadas) {
  const r = respostasEstruturadas || {};
  if (!Object.keys(r).length) return [];
  const saida = [];
  for (const ponto of PONTOS) {
    const { sinais } = ponto.avaliar(r);
    if (!sinais.length) continue; // sem sinal, sem chute: o ponto não aparece
    // Mescla evidências repetidas da mesma pergunta (ex.: duas regras olhando 'barreiras').
    const porId = new Map();
    sinais.forEach((x) => {
      const antes = porId.get(x.id);
      porId.set(x.id, antes ? { ...antes, resposta: antes.resposta + ", " + x.resposta } : { ...x });
    });
    const evidencias = [...porId.values()].map(({ id, pergunta, resposta }) => ({ id, pergunta, resposta }));
    const nivel = nivelDoPonto(ponto, sinais);
    saida.push({
      id: ponto.id,
      nome: ponto.nome,
      nivel,
      rotuloNivel: rotuloNivel(ponto, nivel),
      evidencias,
      perguntas: ponto.perguntas,
      rascunhoPES: rascunhoPES(ponto.nome, evidencias),
      assinatura: assinaturaDe(nivel, evidencias),
    });
  }
  return saida.sort((a, b) => ORDEM[b.nivel] - ORDEM[a.nivel]);
}

// Preferências de acompanhamento: orientam o tom, não são pontos de atenção.
export function preferenciasAcompanhamento(respostasEstruturadas) {
  const r = respostasEstruturadas || {};
  const itens = [
    ["Preparo para mudar", "prontidao"],
    ["Acompanhamento que parece mais útil", "orientacoes"],
    ["Temas que quer conversar", "temas"],
  ];
  const saida = [];
  itens.forEach(([rotulo, id]) => {
    const v = resp(r, id);
    if (v.length) saida.push({ rotulo, valor: v.join(", ") });
  });
  const prazo = resp(r, "prazo");
  if (prazo.length && prazo[0] !== "Não") saida.push({ rotulo: "Prazo ou evento", valor: prazo.join(", ") });
  return saida;
}
