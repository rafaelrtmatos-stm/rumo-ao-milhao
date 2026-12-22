// ─────────────────────────────────────────────────────────────────────────────
// Testes do MODO COLAR (colarConversa.ts): parser dos formatos de cópia
// do WhatsApp + interpretação (marcações, duplicidade conta-uma-vez,
// linha não entendida, grupo multi → revisão).
// Rodar com:  npx tsx src/monitoramento/colarConversa.test.ts
// Cenário principal = o da PRÉVIA aprovada pelo Rafael (22/12/2026).
// ─────────────────────────────────────────────────────────────────────────────

import {
  analisarConversaColada,
  interpretarColagem,
} from "./colarConversa.js";
import { VINCULO_MULTI } from "./motor.js";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

const GRUPO = "120363000000000001@g.us";
const CTX_PAES = { modo: "unico" as const, empreendimento: "PAES DE CARVALHO" };

// ── 1) O cenário da prévia aprovada ─────────────────────────────────────────
const previa = `[07:12] Daniel Andrade: Q31 L5 vendido
[07:13] Rafael Sousa: Q10 L2 vendido
[07:15] Daniel Andrade: Q31 L5 vendido de novo
[07:16] Max Igor: Q22 L8 meu
[07:18] João 3.16: aquele da esquina foi embora
[07:20] Daniel Andrade: Q14 L6 vendido`;

const an1 = analisarConversaColada(previa, GRUPO);
teste("prévia: 6 mensagens lidas", an1.mensagens.length === 6, `=${an1.mensagens.length}`);
teste(
  "prévia: remetente e texto da 1ª",
  an1.mensagens[0].remetenteNome === "Daniel Andrade" &&
    an1.mensagens[0].texto.includes("Q31 L5")
);
teste(
  "prévia: horário preservado",
  an1.mensagens[0].dataHora instanceof Date &&
    (an1.mensagens[0].dataHora as Date).getHours() === 7 &&
    (an1.mensagens[0].dataHora as Date).getMinutes() === 12
);

const int1 = interpretarColagem(an1.mensagens, CTX_PAES);
teste(
  "prévia: 4 marcações contam (Q31L5, Q10L2, Q22L8, Q14L6)",
  int1.marcacoes.length === 4,
  `=${int1.marcacoes.length} ${JSON.stringify(int1.marcacoes.map((m) => m.chave))}`
);
teste(
  "prévia: duplicidade do Q31 L5 detectada (conta 1×, pela primeira)",
  int1.duplicidades.length === 1 &&
    int1.duplicidades[0].chave.endsWith("31-5") &&
    int1.duplicidades[0].repetidas.length === 1,
  JSON.stringify(int1.duplicidades.map((d) => d.chave))
);
teste(
  "prévia: a primeira marcação do Q31 L5 é a das 07:12",
  int1.duplicidades.length === 1 &&
    (int1.duplicidades[0].primeira.dataHora as Date).getMinutes() === 12
);
teste(
  "prévia: 1 linha não entendida (a da esquina), sem marcar nada nela",
  int1.naoEntendidas.length === 1 &&
    int1.naoEntendidas[0].remetenteNome === "João 3.16" &&
    int1.naoEntendidas[0].texto.includes("esquina"),
  JSON.stringify(int1.naoEntendidas)
);
teste(
  "prévia: corretores certos nas marcações",
  int1.marcacoes.some((m) => m.chave === "10-2" && m.corretorNome === "Rafael Sousa") &&
    int1.marcacoes.some((m) => m.chave === "22-8" && m.corretorNome === "Max Igor")
);

// ── 2) Formatos de cópia/exportação ─────────────────────────────────────────
const ios = `[07:12, 22/12/2026] Daniel Andrade: Q31 L5 vendido`;
const anIos = analisarConversaColada(ios, GRUPO);
teste(
  "formato iOS [hora, data]: 1 mensagem com a data certa",
  anIos.mensagens.length === 1 &&
    (anIos.mensagens[0].dataHora as Date).getDate() === 22 &&
    (anIos.mensagens[0].dataHora as Date).getMonth() === 11
);

const android = `[22/12/2026 07:13:05] Rafael Sousa: Q10 L2 vendido`;
const anAnd = analisarConversaColada(android, GRUPO);
teste(
  "formato Android [data hora]: 1 mensagem",
  anAnd.mensagens.length === 1 && anAnd.mensagens[0].remetenteNome === "Rafael Sousa"
);

const exportTxt = `22/12/2026 07:12 - Daniel Andrade: Q31 L5 vendido
22/12/2026 07:13 - Rafael Sousa: Q10 L2 vendido`;
const anExp = analisarConversaColada(exportTxt, GRUPO);
teste("formato exportação .txt: 2 mensagens", anExp.mensagens.length === 2);

const semHora = `Daniel Andrade: Q31 L5 vendido
Max Igor: Q22 L8 meu`;
const anSem = analisarConversaColada(semHora, GRUPO);
teste("formato simples Nome: texto: 2 mensagens", anSem.mensagens.length === 2);

// ── 3) Mensagem de várias linhas + linha de sistema + órfã ──────────────────
const multi = `[08:00] Daniel Andrade: Q31 L5 vendido
pra Cristiane, entrada paga
[08:01] Daniel Andrade saiu do grupo
[08:02] Max Igor: Q22 L8 meu`;
const anMulti = analisarConversaColada(multi, GRUPO);
teste(
  "multilinha: continuação entra na mesma mensagem",
  anMulti.mensagens.length === 2 && anMulti.mensagens[0].texto.includes("entrada paga"),
  JSON.stringify(anMulti.mensagens.map((m) => m.texto))
);
teste("linha de sistema ignorada (não vira mensagem)", anMulti.linhasSistema === 1);

const orfa = analisarConversaColada("isto aqui não é mensagem de ninguém", GRUPO);
teste(
  "linha solta sem cabeçalho vai pra órfãs",
  orfa.mensagens.length === 0 && orfa.linhasOrfas.length === 1
);

// ── 4) Determinismo do ID (colar 2× = mesmos ids → dedup) ──────────────────
const anA = analisarConversaColada(previa, GRUPO);
const anB = analisarConversaColada(previa, GRUPO);
teste(
  "ids determinísticos: colar a mesma conversa gera os mesmos ids",
  anA.mensagens.every((m, i) => m.id === anB.mensagens[i].id)
);

// ── 5) Grupo MULTI: sem nome do empreendimento → revisão, nada marcado ─────
const multiTxt = `[09:00] Daniel Andrade: Q31 L5 vendido
[09:05] Daniel Andrade: Paes de Carvalho Q10 L2 vendido`;
const anM = analisarConversaColada(multiTxt, GRUPO);
const intM = interpretarColagem(anM.mensagens, {
  modo: "multi",
  empreendimentosConhecidos: ["PAES DE CARVALHO", "MARARU VILLE"],
});
teste(
  "multi: mensagem sem empreendimento vai pra revisão",
  intM.revisao.length === 1 && intM.revisao[0].motivo === "sem_empreendimento_identificado",
  JSON.stringify(intM.revisao)
);
teste(
  "multi: mensagem com o nome marca naquele empreendimento",
  intM.marcacoes.length === 1 && intM.marcacoes[0].empreendimento === "PAES DE CARVALHO",
  JSON.stringify(intM.marcacoes.map((m) => [m.chave, m.empreendimento]))
);
teste(
  "multi: a de revisão NÃO entra nas não-entendidas (é revisão, não erro de leitura)",
  intM.naoEntendidas.length === 0
);

// ── 6) Consulta não é erro ──────────────────────────────────────────────────
const consulta = `[10:00] Kari: alguém sabe se o Q10 L2 tá livre?`;
const anC = analisarConversaColada(consulta, GRUPO);
const intC = interpretarColagem(anC.mensagens, CTX_PAES);
teste(
  "consulta não vira marcação nem não-entendida",
  intC.marcacoes.length === 0 && intC.naoEntendidas.length === 0 && intC.consultas >= 0,
  JSON.stringify({ m: intC.marcacoes.length, n: intC.naoEntendidas, c: intC.consultas })
);

// ── 7) Vínculo multi constante (sanidade) ───────────────────────────────────
teste("VINCULO_MULTI é o marcador esperado", VINCULO_MULTI === "__MULTI__");

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
