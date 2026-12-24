// ─────────────────────────────────────────────────────────────────────────────
// TRADUÇÃO DE CHAVES DO PAES (auditoria 24/12/2026)
//
// Rodar: ./node_modules/.bin/tsx server/monitoramentoTraducaoPaes.test.ts
//
// Marcação de grupo anterior à renumeração (23/12 22:07) traz a
// numeração ANTIGA; o cadastro vive na IMPRESSA (+ correções da
// arte em Q8–Q11). Sem traduzir, o cruzamento lê o lote errado.
// ─────────────────────────────────────────────────────────────────────────────

import {
  CORTE_RENUMERACAO_PAES_MS,
  TRADUCAO_CHAVES_PAES,
  traduzirChavePaes,
} from "./monitoramentoTraducaoPaes";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

const ANTES = "2026-12-23T18:01:51.000Z"; // marcação real das 15:01 local
const DEPOIS = "2026-12-24T15:00:00.000Z"; // depois do corte
const PAES = "PAES DE CARVALHO";

// 1) Os casos reais das marcações de 23/12.
ok(
  traduzirChavePaes(PAES, "12", "11", ANTES).chave === "12-18",
  "1. Rafael Q12 L11 (antigo) → impresso 18"
);
ok(
  traduzirChavePaes(PAES, "8", "16", ANTES).chave === "8-18",
  "1. Rafael Q8 L16 (antigo) → impresso 18"
);
ok(
  traduzirChavePaes(PAES, "8", "19", ANTES).chave === "8-13",
  "1. Daniel Q8 L19 (antigo) → 21 na renumeração → 13 na arte"
);
ok(
  traduzirChavePaes(PAES, "8", "20", ANTES).chave === "8-14",
  "1. Daniel Q8 L20 (antigo) → 22 na renumeração → 14 na arte"
);
ok(
  traduzirChavePaes(PAES, "9", "20", ANTES).chave === "9-13",
  "1. Sousa Q9 L20 (antigo) → 22 na renumeração → 13 na arte"
);
ok(
  traduzirChavePaes(PAES, "12", "8", ANTES).chave === "12-15",
  "1. Q12 L8 (antigo, o da revisão) → impresso 15"
);

// 2) Identidade onde a numeração não mudou.
ok(
  traduzirChavePaes(PAES, "40", "9", ANTES).chave === "40-9",
  "2. Q40 L9: identidade (leste sem troca nessa faixa)"
);
ok(
  traduzirChavePaes(PAES, "7", "5", ANTES).chave === "7-5",
  "2. Q7 L5: identidade (quadra já estava nos impressos)"
);
ok(
  traduzirChavePaes(PAES, "41", "7", ANTES).chave === "41-7",
  "2. Q41 L7: identidade"
);

// 3) Escopo: outro empreendimento e marcação nova NÃO traduzem.
ok(
  traduzirChavePaes("Chácara Cumaru", "12", "11", ANTES).chave === "12-11",
  "3. Cumaru não traduz (não é Paes)"
);
ok(
  traduzirChavePaes("Jardim Alenquer", "8", "16", ANTES).chave === "8-16",
  "3. Jardim Alenquer não traduz"
);
ok(
  traduzirChavePaes(PAES, "12", "11", DEPOIS).chave === "12-11",
  "3. marcação DEPOIS do corte já nasce impressa — não traduz"
);
ok(
  traduzirChavePaes(PAES, "12", "11", new Date(CORTE_RENUMERACAO_PAES_MS).toISOString()).chave ===
    "12-11",
  "3. no instante do corte já vale a numeração nova"
);

// 4) O nome estendido do cadastro também é Paes.
ok(
  traduzirChavePaes("PAES DE CARVALHO 2ª ETAPA", "12", "11", ANTES).chave === "12-18",
  "4. nome estendido (2ª ETAPA) também traduz"
);
ok(
  traduzirChavePaes("Paes de Carvalho", "8", "19", ANTES).chave === "8-13",
  "4. caixa mista no nome também traduz"
);

// 5) A tabela é a composição esperada: 110 trocas.
ok(
  Object.keys(TRADUCAO_CHAVES_PAES).length === 110,
  `5. tabela com 110 chaves que mudam (veio ${Object.keys(TRADUCAO_CHAVES_PAES).length})`
);

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da tradução passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
