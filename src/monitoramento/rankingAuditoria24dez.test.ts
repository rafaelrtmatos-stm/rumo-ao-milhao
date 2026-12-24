// ─────────────────────────────────────────────────────────────────────────────
// AUDITORIA DO PAINEL (24/12/2026) — RANKING × GRUPOS × RETRATO CONGELADO
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/rankingAuditoria24dez.test.ts
//
// Os prints do Rafael (00:28/00:31 de 24/12): Realiza Alenquer
// com 0 marcações, Monte Alegre com 15 (última 11:38) e um
// ranking só com Max (8 aguardando) e Rafael (3) — quando o dia
// teve 57 itens de marcação de 5 corretores. A auditoria provou
// número a número: a tela era um RETRATO DAS 11:38 (o app abriu
// de manhã e nada recarregou em ~13h — janela do período
// congelada na montagem + intervalo suspenso pelo iOS sem
// recarga ao voltar). Este teste amarra as correções:
//
//   A. janela viva — coberto em periodo.test.ts; aqui fica a
//      asserção estrutural de que o Painel injeta o tick.
//   B. recarga ao voltar + carimbo "Atualizado às" — asserções
//      estruturais no Painel.
//   C. ranking pelo ciclo + chaves traduzidas — comportamental,
//      sobre as 27 mensagens REAIS de 23/12 (a mesma fixture da
//      reconciliação) e os status REAIS do cadastro conferidos
//      lote a lote no banco em 24/12 ~00:40.
//
// ⚠️ DANIEL: 13, NÃO 11 — e a diferença está PROVADA abaixo.
// A reconciliação das 21:00 leu o cadastro ANTES da rodada do
// mapa das 21:09: nela, Q7 L5/L6 constavam VENDIDOS e saíam do
// "aguardando" (13 − 2 = 11). Às 21:14:52Z essa rodada gravou
// nas bolinhas Q7 L1–6 o flip pra RESERVADO com origem
// "excecao_hoje" e a observação "ordem do Rafael, 21:09" — a
// exceção dele: marcação de hoje fica AMARELA mesmo que o mapa
// de hoje pinte de vermelho. No banco ATUAL, Q7 L5/L6 são
// reservado nas DUAS listas: estão aguardando POR DESENHO da
// exceção, e o ranking correto sobre o banco atual é 13.
// O contrafactual na seção 4 reproduz o 11 com o retrato das
// 21:10 — a fórmula é a mesma; o que mudou foi o DADO, por
// ordem do próprio Rafael depois da foto da reconciliação.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  expandirItensDaMarcacao,
  chaveLote,
  normalizarTexto,
} from "./motor";
import { traduzirChavePaes } from "../../server/monitoramentoTraducaoPaes";
import { estadoCicloTerminal } from "./reservas";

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

// ── Fixture: as 27 mensagens reais de 23/12 (idem reconciliação) ──
type MsgReal = {
  t: string;
  c: string;
  e: string;
  tipo: "venda" | "marcacao";
  por: string;
  em: string;
  g: "MA" | "AL";
};
const MSGS: MsgReal[] = [
  { t: "Lote 57\nQuadra 2\nCumaru\nVendido", c: "2-57", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T11:24:46+00:00", g: "MA" },
  { t: "Lote 05\nQuadra 03\nCumaru \nVendido", c: "3-5", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T11:27:03+00:00", g: "MA" },
  { t: "Lote 14 \nQuadra 03\nCumaru \nVendido", c: "3-14", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T12:42:56+00:00", g: "MA" },
  { t: "Lote 13 \nQuadra 03 \nCumaru \nVendido", c: "3-13", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T12:44:09+00:00", g: "MA" },
  { t: "Lote 15,16,17 quadra 3\nChácara cumaru vendido", c: "3-15", e: "Chácara Cumaru", tipo: "venda", por: "Rafael Tavares", em: "2026-12-23T13:05:08+00:00", g: "MA" },
  { t: "Lote 60, 59, 58, 57\nChácara cumaru \nVendido", c: "2-60", e: "Chácara Cumaru", tipo: "marcacao", por: "Max igor", em: "2026-12-23T13:54:27+00:00", g: "MA" },
  { t: "Lote 56, 55,54, 53 \nQuadra 02 \nCumaru \nVendido", c: "2-56", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T14:38:19+00:00", g: "MA" },
  { t: "Lote 7 quadra 2\nVendido \nCumaru", c: "2-7", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T15:14:28+00:00", g: "MA" },
  { t: "Lote 52, 51, 50\nQuadra 2 \nCumaru \nVendido", c: "2-52", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T16:17:43+00:00", g: "MA" },
  { t: "Lote 48,47\nQuadra 2\nCumaru \nVendido", c: "2-48", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T16:18:09+00:00", g: "MA" },
  { t: "Lote 14 quadra 8\nJardim Alenquer vendido", c: "8-14", e: "Jardim Alenquer", tipo: "venda", por: "Rafael Tavares", em: "2026-12-23T16:18:24+00:00", g: "AL" },
  { t: "Lote 46 , 45, 44 \nQuadra 2\nCumaru \nVendido", c: "2-46", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T16:25:17+00:00", g: "MA" },
  { t: "Lotes 01,02\nQuadra 40 \nVendido \nEmpreendimento Paes de Carvalho", c: "40-1", e: "PAES DE CARVALHO", tipo: "venda", por: "João 3.16", em: "2026-12-23T17:08:18+00:00", g: "AL" },
  { t: "Lote 18,19,20\nQuadra 3\nVendido \nCumaru", c: "3-18", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T17:14:22+00:00", g: "MA" },
  { t: "Lote 4/5/6\nQuadra 8 \nVendido\nPaes de Carvalho", c: "8-4", e: "PAES DE CARVALHO", tipo: "venda", por: "Daniel Andrade", em: "2026-12-23T17:18:42+00:00", g: "AL" },
  { t: "Lote 9 Quadra 40\nPaes de Carvalho vendido", c: "40-9", e: "PAES DE CARVALHO", tipo: "venda", por: "Rafael Tavares", em: "2026-12-23T17:32:26+00:00", g: "AL" },
  { t: "Lotes 1/2/3/4/5/6\nQuadra 7\nPaes de Carvalho \nVendidos", c: "7-1", e: "PAES DE CARVALHO", tipo: "venda", por: "Daniel Andrade", em: "2026-12-23T17:51:43+00:00", g: "AL" },
  { t: "Lote 11 Quadra 12 vendido\nPaes de carvalho", c: "12-11", e: "PAES DE CARVALHO", tipo: "venda", por: "Rafael Tavares", em: "2026-12-23T18:01:51+00:00", g: "AL" },
  { t: "Lotes 17/18/19/20\nQuadra 8\nPaes de Carvalho \nVendidos", c: "8-17", e: "PAES DE CARVALHO", tipo: "venda", por: "Daniel Andrade", em: "2026-12-23T18:20:18+00:00", g: "AL" },
  { t: "Lote 7,8 \nQuadra 41 vendido \nPaes de Carvalho", c: "41-7", e: "PAES DE CARVALHO", tipo: "venda", por: "Rafael Tavares", em: "2026-12-23T18:22:30+00:00", g: "AL" },
  { t: "Lotes 20,19,18\nQuadra 40\nVendido \nEmpreendimento Paes de Carvalho", c: "40-20", e: "PAES DE CARVALHO", tipo: "venda", por: "João 3.16", em: "2026-12-23T18:43:43+00:00", g: "AL" },
  { t: "Lote 18 \nQuadra 01\nCumaru vendido", c: "1-18", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T19:13:49+00:00", g: "MA" },
  { t: "Lote 19, 20 \nQuadra 01\nCumaru\nVendido", c: "1-19", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T19:14:09+00:00", g: "MA" },
  { t: "Lote 54\nQuadra 2 \nCumaru \nVendido", c: "2-54", e: "Chácara Cumaru", tipo: "venda", por: "Max igor", em: "2026-12-23T19:28:08+00:00", g: "MA" },
  { t: "Lote 16 Quadra 8\nPaes de Carvalho vendido", c: "8-16", e: "PAES DE CARVALHO", tipo: "venda", por: "Rafael Tavares", em: "2026-12-23T20:04:07+00:00", g: "AL" },
  { t: "Lote 20 Quadra 09 \nVendido \nPães de carvalho", c: "9-20", e: "PAES DE CARVALHO", tipo: "venda", por: "Rafael Sousa", em: "2026-12-23T21:33:00+00:00", g: "AL" },
  { t: "Lote 08 Quadra 40 \nVendido \nPaes de carvalho", c: "40-8", e: "PAES DE CARVALHO", tipo: "venda", por: "Rafael Sousa", em: "2026-12-23T22:00:24+00:00", g: "AL" },
];

// ── Cadastro ATUAL (24/12 ~00:40, mapaPontos — lotesInfo idêntico
// nas quadras conferidas): só os lotes das marcações + os vizinhos
// que provam a leitura errada sem tradução. Ausente = disponivel
// (Cumaru, conferido lote a lote) ou sem-mapa — os dois ≠ vendido.
const CADASTRO_ATUAL: Record<string, Record<string, string>> = {
  "Chácara Cumaru": {
    "2-55": "reservado", "2-56": "reservado",
    "3-15": "reservado", "3-16": "reservado", "3-17": "reservado",
  },
  "PAES DE CARVALHO": {},
  "PAES DE CARVALHO 2ª ETAPA": {
    "7-1": "reservado", "7-2": "reservado", "7-3": "reservado",
    "7-4": "reservado", "7-5": "reservado", "7-6": "reservado",
    "7-7": "vendido", "7-8": "vendido", "7-9": "vendido", "7-10": "vendido",
    "7-11": "disponivel", "7-12": "disponivel",
    "8-4": "reservado", "8-5": "reservado", "8-6": "reservado",
    "8-13": "reservado", "8-14": "reservado", "8-16": "disponivel",
    "8-17": "disponivel", "8-18": "reservado", "8-19": "reservado",
    "8-20": "reservado",
    "9-13": "reservado", "9-20": "disponivel",
    "12-11": "disponivel", "12-18": "reservado",
    "40-1": "reservado", "40-2": "reservado", "40-8": "reservado",
    "40-9": "reservado", "40-18": "reservado", "40-19": "reservado",
    "40-20": "reservado",
    "41-7": "reservado", "41-8": "reservado",
  },
  "Jardim Alenquer": { "8-14": "reservado" },
};

// Retrato das 21:10 de 23/12 (o da reconciliação, pré-exceção).
const RETRATO_2110: Record<string, Record<string, string>> = {
  "Chácara Cumaru": {
    "2-56": "reservado", "2-57": "reservado", "2-58": "reservado",
    "2-59": "reservado", "2-60": "reservado", "3-5": "reservado",
    "3-13": "reservado", "3-14": "reservado", "3-15": "reservado",
    "3-16": "reservado", "3-17": "reservado",
  },
  "PAES DE CARVALHO": {},
  "PAES DE CARVALHO 2ª ETAPA": {
    "7-5": "vendido", "7-6": "vendido",
    "7-1": "disponivel", "7-2": "disponivel", "7-3": "disponivel", "7-4": "disponivel",
    "8-4": "reservado", "8-5": "reservado", "8-6": "reservado",
    "8-17": "reservado", "8-18": "reservado", "8-19": "reservado", "8-20": "reservado",
    "8-16": "disponivel", "9-20": "disponivel",
    "12-11": "reservado",
    "40-1": "reservado", "40-2": "reservado", "40-8": "disponivel",
    "40-9": "reservado", "40-18": "reservado", "40-19": "reservado", "40-20": "reservado",
    "41-7": "reservado", "41-8": "reservado",
  },
  "Jardim Alenquer": { "8-14": "reservado" },
};

// Espelho do resolvedor do Painel (infoDoLote): nome exato
// primeiro; sem a chave, o mapa "filho" (nome estendido).
function statusEm(
  mapas: Record<string, Record<string, string>>,
  emp: string,
  quadra: string,
  lote: string
): string {
  const chave = chaveLote(quadra, lote);
  const base = normalizarTexto(emp);
  for (const [nome, mapa] of Object.entries(mapas)) {
    if (normalizarTexto(nome) === base && mapa[chave]) return mapa[chave];
  }
  for (const [nome, mapa] of Object.entries(mapas)) {
    const n = normalizarTexto(nome);
    if (n !== base && n.startsWith(base + " ") && mapa[chave]) return mapa[chave];
  }
  return "sem-mapa";
}

// Pipeline do GET /painel: expande por lote e (opcional) traduz.
type Item = {
  emp: string; chave: string; quadra: string; lote: string;
  tipo: string; por: string; em: string; g: string;
};
function montarItens(traduzir: boolean): Item[] {
  const itens: Item[] = [];
  for (const m of MSGS) {
    for (const it of expandirItensDaMarcacao(m.t, m.c)) {
      const tr = traduzir
        ? traduzirChavePaes(m.e, it.quadra, it.lote, m.em)
        : { quadra: it.quadra, lote: it.lote, chave: it.chave };
      itens.push({
        emp: m.e, chave: tr.chave, quadra: tr.quadra, lote: tr.lote,
        tipo: m.tipo, por: m.por, em: m.em, g: m.g,
      });
    }
  }
  return itens;
}

// A fórmula do ranking (a do Painel depois da correção): venda,
// ciclo não encerrado (sem estado gravado = não encerrado) e o
// lote ainda não vendido no mapa atual.
function aguardandoPorCorretor(
  itens: Item[],
  mapas: Record<string, Record<string, string>>
): Record<string, number> {
  const por: Record<string, number> = {};
  for (const i of itens) {
    if (i.tipo !== "venda") continue;
    if (estadoCicloTerminal(undefined)) continue;
    if (statusEm(mapas, i.emp, i.quadra, i.lote) === "vendido") continue;
    por[i.por] = (por[i.por] || 0) + 1;
  }
  return por;
}

// ── 1) Expansão e grupos (o que a tela devia ter mostrado) ────
const itens = montarItens(true);
ok(itens.length === 57, `1. expansão: 57 itens (veio ${itens.length})`);
ok(
  itens.filter((i) => i.g === "AL").length === 26,
  `1. Realiza Alenquer: 26 itens no período (veio ${itens.filter((i) => i.g === "AL").length})`
);
ok(
  itens.filter((i) => i.g === "MA").length === 31,
  `1. Realiza Monte Alegre: 31 itens no período (veio ${itens.filter((i) => i.g === "MA").length})`
);
const ultimaDe = (g: string) =>
  itens.filter((i) => i.g === g).map((i) => i.em).sort().slice(-1)[0];
ok(ultimaDe("AL") === "2026-12-23T22:00:24+00:00", "1. Alenquer: última marcação 19:00 local");
ok(ultimaDe("MA") === "2026-12-23T19:28:08+00:00", "1. Monte Alegre: última marcação 16:28 local");

// O RETRATO CONGELADO das 11:38 explica os prints ao pé da letra:
const corte1138 = "2026-12-23T14:38:59+00:00"; // 11:38 America/Santarem (a msg é 11:38:19)
const retrato = itens.filter((i) => i.em <= corte1138);
ok(
  retrato.filter((i) => i.g === "AL").length === 0,
  "1. retrato 11:38: Alenquer 0 (a 1ª marcação dele foi 13:18) — o 0 do print"
);
ok(
  retrato.filter((i) => i.g === "MA").length === 15,
  "1. retrato 11:38: Monte Alegre 15 — o 15 do print"
);

// ── 2) Ranking sobre o banco ATUAL (com tradução) ─────────────
const rankAtual = aguardandoPorCorretor(itens, CADASTRO_ATUAL);
ok(rankAtual["Max igor"] === 24, `2. Max aguardando: 24 (veio ${rankAtual["Max igor"]})`);
ok(
  rankAtual["Daniel Andrade"] === 13,
  `2. Daniel aguardando: 13 no banco atual (veio ${rankAtual["Daniel Andrade"]}) — ver a nota da exceção no cabeçalho`
);
ok(rankAtual["Rafael Tavares"] === 9, `2. Rafael aguardando: 9 (veio ${rankAtual["Rafael Tavares"]})`);
ok(rankAtual["João 3.16"] === 5, `2. João aguardando: 5 (veio ${rankAtual["João 3.16"]})`);
ok(rankAtual["Rafael Sousa"] === 2, `2. Sousa aguardando: 2 (veio ${rankAtual["Rafael Sousa"]})`);
ok(
  Object.keys(rankAtual).length === 5,
  "2. ranking lista os 5 corretores que marcaram (ninguém some)"
);

// ── 3) A tradução muda a LEITURA do lote certo ────────────────
const itemDaniel817 = itens.find(
  (i) => i.por === "Daniel Andrade" && i.em === "2026-12-23T18:20:18+00:00" && i.lote === "19"
);
ok(
  !!itemDaniel817 && itemDaniel817.chave === "8-19",
  "3. Daniel 'Lote 17' da Q8 (antigo) vira a chave atual 8-19"
);
ok(
  statusEm(CADASTRO_ATUAL, "PAES DE CARVALHO", "8", "17") === "disponivel" &&
    statusEm(CADASTRO_ATUAL, "PAES DE CARVALHO", "8", "19") === "reservado",
  "3. sem tradução lia o lote 17 (disponivel, de outro); com tradução lê o 19 (reservado, o dele)"
);
const itemRafael1211 = itens.find((i) => i.por === "Rafael Tavares" && i.chave === "12-18");
ok(
  !!itemRafael1211 &&
    statusEm(CADASTRO_ATUAL, itemRafael1211.emp, itemRafael1211.quadra, itemRafael1211.lote) === "reservado",
  "3. Rafael Q12: antigo 11 → atual 18, reservado (o lote dele)"
);
const itemSousa920 = itens.find((i) => i.por === "Rafael Sousa" && i.chave === "9-13");
ok(
  !!itemSousa920 &&
    statusEm(CADASTRO_ATUAL, itemSousa920.emp, itemSousa920.quadra, itemSousa920.lote) === "reservado",
  "3. Sousa Q9: antigo 20 → atual 13, reservado (o lote dele)"
);

// ── 4) Contrafactual: o 11 da reconciliação era o RETRATO ─────
// Mesma fórmula, sem tradução, sobre o retrato das 21:10 (chaves
// antigas × status da época): sai a linha da reconciliação
// inteira — provando que a diferença pro 13 é o flip da exceção
// das 21:14 sobre Q7 L5/L6, não a fórmula.
const rank2110 = aguardandoPorCorretor(montarItens(false), RETRATO_2110);
ok(
  rank2110["Max igor"] === 24 &&
    rank2110["Daniel Andrade"] === 11 &&
    rank2110["Rafael Tavares"] === 9 &&
    rank2110["João 3.16"] === 5 &&
    rank2110["Rafael Sousa"] === 2,
  `4. retrato 21:10 reproduz a reconciliação (24/11/9/5/2) — veio ${JSON.stringify(rank2110)}`
);

// ── 5) Estrutura: as correções A e B estão no código ──────────
const aqui = dirname(fileURLToPath(import.meta.url));
const painel = readFileSync(join(aqui, "PainelMonitoramento.tsx"), "utf8");
const webhook = readFileSync(
  join(aqui, "..", "..", "server", "monitoramentoWebhook.ts"),
  "utf8"
);
ok(
  painel.includes("limitesPeriodo(periodo, periodoDe, periodoAte, agora)"),
  "5. A: o Painel injeta o tick `agora` nos limites do período"
);
ok(
  painel.includes("periodoDe, periodoAte, agora]"),
  "5. A: o useMemo dos limites depende do tick (janela viva)"
);
ok(
  painel.includes('document.addEventListener("visibilitychange"'),
  "5. B: recarrega quando a aba volta a ficar visível"
);
ok(
  painel.includes('window.addEventListener("focus"'),
  "5. B: recarrega quando a janela ganha foco"
);
ok(
  painel.includes("setUltimaAtualizacao(Date.now())") &&
    painel.includes("Atualizado às"),
  "5. B: carimbo 'Atualizado às' do último carregamento bom"
);
ok(
  painel.includes("estadoCicloTerminal(m.estadoCiclo)"),
  "5. C: o aguardando do ranking lê o estado do ciclo"
);
ok(
  webhook.includes("traduzirChavePaes") && webhook.includes("m.estadoCiclo = est"),
  "5. C: o GET /painel traduz as chaves do Paes e anexa o estadoCiclo de mon_marcacoes"
);

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da auditoria passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
