// ─────────────────────────────────────────────────────────────────────────────
// RECONCILIAÇÃO DO PAINEL (23/12/2026, depois dos prints das
// 20:52): os números da página têm que fechar com o banco.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/reconciliacao23dez.test.ts
//
// As 27 mensagens abaixo são as REAIS de hoje (texto, chave
// gravada no resultado, empreendimento, corretor, hora) —
// extraídas de mon_mensagens em 23/12/2026 ~21:00. Sobre elas:
//   · a expansão por lote (expandirItensDaMarcacao) tem que dar
//     57 itens / 55 únicos — a contagem que o Rafael fez na mão
//     às 17:42 (24 mensagens · 51 lotes · 50 únicos até então,
//     sem a marcação das 10:54 e sem as 2 do Rafael Sousa);
//   · o cruzamento com o cadastro (lotesInfo) tem que achar o
//     Paes na 2ª ETAPA pelo fallback de nome — na 1ª etapa
//     nenhuma chave de hoje existe;
//   · confirmadas = 0 é VERDADE (mapas vigentes são de HOJE;
//     mapa do mesmo dia não confirma);
//   · reservas correndo = 55 (venda + marcação, por lote);
//   · duplicidade entre corretores = 0 (verdade conferida).
// E as asserções estruturais amarram as correções no Painel.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import {
  expandirItensDaMarcacao,
  chaveLote,
  normalizarTexto,
} from "./motor";
import { classificarReservaCiclo, reservaCorrendo } from "./reservas";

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
 {
  "t": "Lote 57\nQuadra 2\nCumaru\nVendido",
  "c": "2-57",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T11:24:46+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 05\nQuadra 03\nCumaru \nVendido",
  "c": "3-5",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T11:27:03+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 14 \nQuadra 03\nCumaru \nVendido",
  "c": "3-14",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T12:42:56+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 13 \nQuadra 03 \nCumaru \nVendido",
  "c": "3-13",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T12:44:09+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 15,16,17 quadra 3\nChácara cumaru vendido",
  "c": "3-15",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Rafael Tavares",
  "em": "2026-12-23T13:05:08+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 60, 59, 58, 57\nChácara cumaru \nVendido",
  "c": "2-60",
  "e": "Chácara Cumaru",
  "tipo": "marcacao",
  "por": "Max igor",
  "em": "2026-12-23T13:54:27+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 56, 55,54, 53 \nQuadra 02 \nCumaru \nVendido",
  "c": "2-56",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T14:38:19+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 7 quadra 2\nVendido \nCumaru",
  "c": "2-7",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T15:14:28+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 52, 51, 50\nQuadra 2 \nCumaru \nVendido",
  "c": "2-52",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T16:17:43+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 48,47\nQuadra 2\nCumaru \nVendido",
  "c": "2-48",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T16:18:09+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 14 quadra 8\nJardim Alenquer vendido",
  "c": "8-14",
  "e": "Jardim Alenquer",
  "tipo": "venda",
  "por": "Rafael Tavares",
  "em": "2026-12-23T16:18:24+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 46 , 45, 44 \nQuadra 2\nCumaru \nVendido",
  "c": "2-46",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T16:25:17+00:00",
  "g": "MA"
 },
 {
  "t": "Lotes 01,02\nQuadra 40 \nVendido \nEmpreendimento Paes de Carvalho",
  "c": "40-1",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "João 3.16",
  "em": "2026-12-23T17:08:18+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 18,19,20\nQuadra 3\nVendido \nCumaru",
  "c": "3-18",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T17:14:22+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 4/5/6\nQuadra 8 \nVendido\nPaes de Carvalho",
  "c": "8-4",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Daniel Andrade",
  "em": "2026-12-23T17:18:42+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 9 Quadra 40\nPaes de Carvalho vendido",
  "c": "40-9",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Rafael Tavares",
  "em": "2026-12-23T17:32:26+00:00",
  "g": "AL"
 },
 {
  "t": "Lotes 1/2/3/4/5/6\nQuadra 7\nPaes de Carvalho \nVendidos",
  "c": "7-1",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Daniel Andrade",
  "em": "2026-12-23T17:51:43+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 11 Quadra 12 vendido\nPaes de carvalho",
  "c": "12-11",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Rafael Tavares",
  "em": "2026-12-23T18:01:51+00:00",
  "g": "AL"
 },
 {
  "t": "Lotes 17/18/19/20\nQuadra 8\nPaes de Carvalho \nVendidos",
  "c": "8-17",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Daniel Andrade",
  "em": "2026-12-23T18:20:18+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 7,8 \nQuadra 41 vendido \nPaes de Carvalho",
  "c": "41-7",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Rafael Tavares",
  "em": "2026-12-23T18:22:30+00:00",
  "g": "AL"
 },
 {
  "t": "Lotes 20,19,18\nQuadra 40\nVendido \nEmpreendimento Paes de Carvalho",
  "c": "40-20",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "João 3.16",
  "em": "2026-12-23T18:43:43+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 18 \nQuadra 01\nCumaru vendido",
  "c": "1-18",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T19:13:49+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 19, 20 \nQuadra 01\nCumaru\nVendido",
  "c": "1-19",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T19:14:09+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 54\nQuadra 2 \nCumaru \nVendido",
  "c": "2-54",
  "e": "Chácara Cumaru",
  "tipo": "venda",
  "por": "Max igor",
  "em": "2026-12-23T19:28:08+00:00",
  "g": "MA"
 },
 {
  "t": "Lote 16 Quadra 8\nPaes de Carvalho vendido",
  "c": "8-16",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Rafael Tavares",
  "em": "2026-12-23T20:04:07+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 20 Quadra 09 \nVendido \nPães de carvalho",
  "c": "9-20",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Rafael Sousa",
  "em": "2026-12-23T21:33:00+00:00",
  "g": "AL"
 },
 {
  "t": "Lote 08 Quadra 40 \nVendido \nPaes de carvalho",
  "c": "40-8",
  "e": "PAES DE CARVALHO",
  "tipo": "venda",
  "por": "Rafael Sousa",
  "em": "2026-12-23T22:00:24+00:00",
  "g": "AL"
 }
]
;

// ── 1) Expansão por lote: mensagens → lotes ───────────────────
type Item = {
  emp: string;
  chave: string;
  quadra: string;
  lote: string;
  tipo: string;
  por: string;
  em: string;
  g: string;
};
const itens: Item[] = [];
for (const m of MSGS) {
  for (const it of expandirItensDaMarcacao(m.t, m.c)) {
    itens.push({
      emp: m.e,
      chave: it.chave,
      quadra: it.quadra,
      lote: it.lote,
      tipo: m.tipo,
      por: m.por,
      em: m.em,
      g: m.g,
    });
  }
}
ok(itens.length === 57, `1. expansão: 57 itens de marcação (veio ${itens.length})`);
const unicos = new Set(itens.map((i) => `${i.emp}|${i.chave}`));
ok(unicos.size === 55, `1. expansão: 55 lotes únicos (veio ${unicos.size})`);
const porCorretor: Record<string, number> = {};
for (const i of itens) porCorretor[i.por] = (porCorretor[i.por] || 0) + 1;
ok(porCorretor["Max igor"] === 28, `1. Max Igor: 28 itens (veio ${porCorretor["Max igor"]})`);
ok(porCorretor["Rafael Tavares"] === 9, `1. Rafael Tavares: 9 itens (veio ${porCorretor["Rafael Tavares"]})`);
ok(porCorretor["Daniel Andrade"] === 13, `1. Daniel Andrade: 13 itens (veio ${porCorretor["Daniel Andrade"]})`);
ok(porCorretor["João 3.16"] === 5, `1. João 3.16: 5 itens (veio ${porCorretor["João 3.16"]})`);
ok(porCorretor["Rafael Sousa"] === 2, `1. Rafael Sousa: 2 itens (veio ${porCorretor["Rafael Sousa"]})`);
ok(itens.filter((i) => i.tipo === "venda").length === 53, "1. 53 itens de venda");
ok(itens.filter((i) => i.tipo === "marcacao").length === 4, "1. 4 itens de marcação (reserva das 10:54)");
const contagem = new Map<string, number>();
for (const i of itens) {
  const k = `${i.emp}|${i.chave}`;
  contagem.set(k, (contagem.get(k) || 0) + 1);
}
const repetidos = [...contagem.entries()].filter(([, n]) => n > 1).map(([k]) => k).sort();
ok(
  JSON.stringify(repetidos) === JSON.stringify(["Chácara Cumaru|2-54", "Chácara Cumaru|2-57"]),
  `1. repetições internas: Cumaru 2-54 e 2-57 (veio ${repetidos.join(", ")})`
);

// ── 2) Grupos: contagem e última marcação ─────────────────────
const grupoMA = itens.filter((i) => i.g === "MA");
const grupoAL = itens.filter((i) => i.g === "AL");
ok(grupoMA.length === 31, `2. Realiza Monte Alegre: 31 marcações (veio ${grupoMA.length})`);
ok(grupoAL.length === 26, `2. Realiza Alenquer: 26 marcações (veio ${grupoAL.length})`);
const ultima = (arr: Item[]) => arr.map((i) => i.em).sort().slice(-1)[0];
ok(ultima(grupoMA) === "2026-12-23T19:28:08+00:00", "2. Monte Alegre: última marcação 16:28 local (a das 17:33 é sem marcação)");
ok(ultima(grupoAL) === "2026-12-23T22:00:24+00:00", "2. Alenquer: última marcação 19:00 local");

// ── 3) Cruzamento com o cadastro (lotesInfo) + fallback ───────
// Status REAIS conferidos no cadastro em 23/12 ~21:10.
const MAPAS: Record<string, Record<string, string>> = {
  "Chácara Cumaru": {
    "2-56": "reservado", "2-57": "reservado", "2-58": "reservado",
    "2-59": "reservado", "2-60": "reservado", "3-5": "reservado",
    "3-13": "reservado", "3-14": "reservado", "3-15": "reservado",
    "3-16": "reservado", "3-17": "reservado",
  },
  "PAES DE CARVALHO": {}, // 1ª etapa: NENHUMA chave de hoje existe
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
// primeiro; sem a chave, o mapa "filho" (nome estendido) que a
// contenha.
function statusDe(emp: string, quadra: string, lote: string): string {
  const chave = chaveLote(quadra, lote);
  const base = normalizarTexto(emp);
  const direto = MAPAS[Object.keys(MAPAS).find((n) => normalizarTexto(n) === base) || ""];
  if (direto && direto[chave]) return direto[chave];
  for (const [nome, mapa] of Object.entries(MAPAS)) {
    if (normalizarTexto(nome) !== base && normalizarTexto(nome).startsWith(base + " ")) {
      if (mapa[chave]) return mapa[chave];
    }
  }
  return "sem-mapa";
}
ok(statusDe("PAES DE CARVALHO", "7", "5") === "vendido", "3. fallback acha a 2ª etapa: Q7 L5 vendido no mapa");
ok(statusDe("PAES DE CARVALHO", "8", "16") === "disponivel", "3. fallback: Q8 L16 disponível (marcação das 17:04 ainda não desceu)");
ok(statusDe("Chácara Cumaru", "2", "56") === "reservado", "3. Cumaru Q2 L56 reservado (amarelo manual)");
ok(statusDe("Jardim Alenquer", "8", "14") === "reservado", "3. Jardim Alenquer Q8 L14 reservado");
const vendas = itens.filter((i) => i.tipo === "venda");
const vendidosNoMapa = vendas.filter(
  (i) => statusDe(i.emp, i.quadra, i.lote) === "vendido"
);
ok(
  vendidosNoMapa.length === 2 &&
    vendidosNoMapa.every((i) => i.por === "Daniel Andrade"),
  `3. vendidos JÁ no mapa de hoje: 2 (Q7 L5/L6 do Daniel) — veio ${vendidosNoMapa.length}`
);
// Mapas vigentes de HOJE (Paes 17:55, Cumaru 17:32): pela regra,
// mapa do mesmo dia NÃO confirma → confirmadas = 0 (verdade).
const MAPA_VIGENTE: Record<string, string> = {
  "Chácara Cumaru": "2026-12-23T20:32:00.000Z",
  "PAES DE CARVALHO": "2026-12-23T20:55:00.000Z",
};
const confirmadas = vendas.filter((i) => {
  if (statusDe(i.emp, i.quadra, i.lote) !== "vendido") return false;
  const mapa = MAPA_VIGENTE[i.emp];
  if (!mapa) return false;
  return mapa.slice(0, 10) !== i.em.slice(0, 10); // dia posterior
});
ok(confirmadas.length === 0, "3. confirmadas hoje = 0 (verdade pela regra do mapa de dia posterior)");
const aguardando = vendas.length - confirmadas.length - vendidosNoMapa.length;
ok(aguardando === 51, `3. aguardando mapa: 51 itens de venda (veio ${aguardando})`);

// ── 4) Reservas correndo (venda + marcação, por lote) ─────────
const AGORA = new Date("2026-12-23T23:52:59.000Z").getTime(); // 20:52 local
const PRAZO = 24 * 3600_000;
const porChave = new Map<string, Item>();
for (const i of itens) {
  const k = `${normalizarTexto(i.emp)}|${i.chave}`;
  const atual = porChave.get(k);
  if (!atual || i.em < atual.em) porChave.set(k, i);
}
let correndo = 0;
let emNegociacao = 0;
let ativas = 0;
const correndoPor: Record<string, number> = {};
for (const i of porChave.values()) {
  const criadaMs = new Date(i.em).getTime();
  const estado = classificarReservaCiclo({
    criadaEmMs: criadaMs,
    expiraEmMs: criadaMs + PRAZO,
    agoraMs: AGORA,
    statusMapa: null,
    ultimoMapaEmMs: MAPA_VIGENTE[i.emp]
      ? new Date(MAPA_VIGENTE[i.emp]).getTime()
      : null,
    liberadaManualmente: false,
    vendaDepois: false,
  });
  if (reservaCorrendo(estado)) {
    correndo++;
    correndoPor[i.por] = (correndoPor[i.por] || 0) + 1;
    if (estado === "em_negociacao") emNegociacao++;
    else ativas++;
  }
}
ok(porChave.size === 55, `4. reservas únicas: 55 (veio ${porChave.size})`);
ok(correndo === 55, `4. correndo: 55 (veio ${correndo})`);
ok(emNegociacao === 52 && ativas === 3, `4. 52 em negociação + 3 ativas (veio ${emNegociacao}+${ativas})`);
ok(
  correndoPor["Max igor"] === 26 && correndoPor["Daniel Andrade"] === 13 &&
    correndoPor["Rafael Tavares"] === 9 && correndoPor["João 3.16"] === 5 &&
    correndoPor["Rafael Sousa"] === 2,
  `4. correndo por corretor: Max 26 · Daniel 13 · Rafael 9 · João 5 · Sousa 2 (veio ${JSON.stringify(correndoPor)})`
);

// ── 5) Duplicidade entre corretores: zero VERDADEIRO ──────────
const corretoresPorLote = new Map<string, Set<string>>();
for (const i of itens) {
  const k = `${normalizarTexto(i.emp)}|${i.chave}`;
  if (!corretoresPorLote.has(k)) corretoresPorLote.set(k, new Set());
  corretoresPorLote.get(k)!.add(normalizarTexto(i.por));
}
const dupDoisCorretores = [...corretoresPorLote.values()].filter((s) => s.size > 1).length;
ok(dupDoisCorretores === 0, "5. nenhum lote com 2 corretores — 'nenhuma duplicidade' é verdade");

// ── 6) Estrutura: as correções estão no código ────────────────
const aqui = dirname(fileURLToPath(import.meta.url));
const painel = readFileSync(join(aqui, "PainelMonitoramento.tsx"), "utf8");
const agente = readFileSync(join(aqui, "agente.ts"), "utf8");
const webhook = readFileSync(join(aqui, "..", "..", "server", "monitoramentoWebhook.ts"), "utf8");
const persistencia = readFileSync(join(aqui, "..", "..", "server", "monitoramentoPersistencia.ts"), "utf8");
ok(painel.includes("infoDoLote"), "6. Painel resolve o lote com fallback de mapa (infoDoLote)");
ok(painel.includes("nome.startsWith"), "6. fallback procura o mapa de nome estendido (2ª etapa)");
ok(webhook.includes("expandirItensDaMarcacao"), "6. GET /painel expande os lotes da mensagem");
ok(persistencia.includes("expandirItensDaMarcacao"), "6. derivação pras mon_* expande os lotes");
ok(painel.includes("tipoOrigem: m.tipo"), "6. reservas do ciclo nascem de venda E de marcação");
ok(!painel.includes('if (m.tipo !== "marcacao") continue;'), "6. a trava 'só marcação vira reserva' saiu");
ok(painel.includes('r.tipoOrigem === "venda"'), "6. venda não se autoconfirma no ciclo (guarda do vendaDepois)");
ok(painel.includes("aguardando o mapa de amanhã"), "6. seção de confirmados explica o zero em vez de secar");
ok(painel.includes("flex-col items-stretch"), "6. linha da reserva empilha no celular (layout do print)");
ok(agente.includes("aguardando a leitura das bolinhas pelo agente"), "6. histórico nomeia a etapa do agente na leitura do mapa");

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da reconciliação passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
