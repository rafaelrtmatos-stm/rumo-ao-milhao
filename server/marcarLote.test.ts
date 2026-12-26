// Rodar com: npx tsx server/marcarLote.test.ts
import assert from "node:assert/strict";
import { chaveDoLote, empreendimentoDoArquivo, nomeDaMarcacao, situacaoDosLotes } from "./marcarLote.js";

const p = (q: number, l: number, status = "disponivel") => ({ quadra: String(q), lote: String(l), status });
const emp = (id: string, nome: string, mapaPontos: any[] = []) => ({ id, data: { nome, mapaPontos } });
const L = [
  emp("p1", "PAES DE CARVALHO", [p(13, 1, "vendido")]),
  emp("p2", "PAES DE CARVALHO 2ª ETAPA", [p(13, 1, "vendido"), p(7, 1)]),
  emp("m1", "MARARU VILLE"), emp("m2", "MARARU VILLE 2"), emp("bv", "Bela Vista do Mararu"),
  emp("t1", "TAPAJÓS I"), emp("t2", "TAPAJOS 2"), emp("fl", "Flor de Lótus"), emp("rv", "Rosa dos Ventos"),
  emp("sb", "São Braz"), emp("bs", "BOM SOSSEGO"), emp("sm", "Santa Maria Florestal"), emp("cc", "Chácara Cumaru"),
  emp("cu", "Cumaru"), emp("sf", "São Francisco do Carapanari"),
];
const arq = (n: string) => empreendimentoDoArquivo(n, L)?.id ?? null;
assert.equal(arq("paes_de_carvalho_mapa_lotes_24-12-2026_12h50.pdf"), "p2");
assert.equal(arq("mararu_2_etapa_mapa_lotes_21-12-2026_11h26.pdf"), "m2");
assert.equal(arq("mararu_1_etapa_mapa_lotes_10-12-2026_17h06.pdf"), "m1");
assert.equal(arq("bela_vista_do_mararu_mapa_lotes_22-12-2026_16h41.pdf"), "bv");
assert.equal(arq("tapajos_3_mapa_lotes_03-12-2026_16h57.pdf"), null);
assert.equal(arq("tapajos_2_mapa_lotes_07-12-2026_08h37.pdf"), "t2");
assert.equal(arq("rosa_de_saron_mapa_lotes_11-11-2026_09h09.pdf"), null);
assert.equal(arq("tipizal_mapa_lotes_29-08-2026_10h01.pdf"), null);
assert.equal(arq("visoes_de_aguias_mapa_lotes_18-11-2026_14h42.pdf"), null);
assert.equal(arq("BOM VIVER ATUALIZADO.pdf"), null);
assert.equal(arq("sao_bras_mapa_lotes_18-11-2026_16h18.pdf"), "sb");
assert.equal(arq("sao_francisco_mapa_lotes_16-06-2026_09h22.pdf"), "sf");
assert.equal(arq("Sta Maria Florestal - Mapa Atualizado 🗺️📍🌳 2.pdf"), null);
assert.equal(arq("chacara_cumaru_mapa_lotes_24-12-2026_09h03.pdf"), "cc");
assert.equal(arq("cumaru_mapa_lotes_22-12-2026_16h42.pdf"), "cu");
assert.equal(arq("Preço - Paes de Carvalho (1).pdf"), null);

assert.equal(nomeDaMarcacao(L[1], L), "PAES DE CARVALHO");
assert.equal(nomeDaMarcacao(L[3], L), "MARARU VILLE 2");

const m = (id: string, lote: number, quem: string, em: string, estado = "aguardando_confirmacao", data = {}) => ({
  id, empreendimento_id: "PAES DE CARVALHO", quadra: "7", lote, corretor_nome: quem, corretor_jid: quem, estado, ocorrida_em: em, data,
});
const s = situacaoDosLotes(
  [
    m("a", 1, "Ana", "2026-12-25T10:00:00Z"),
    m("b", 1, "Beto", "2026-12-25T12:00:00Z"),
    m("c", 2, "Ana", "2026-12-24T01:00:00Z", "liberada", { encerradaPor: "prazo_vencido" }),
    m("d", 3, "Ana", "2026-12-25T10:00:00Z", "liberada", { liberadaPor: "x" }),
    m("e", 4, "Ana", "2026-12-24T01:00:00Z", "liberada", { encerradaPor: "prazo_vencido" }),
    m("f", 4, "Beto", "2026-12-25T12:00:00Z"),
  ],
  L,
  new Date("2026-12-25T20:00:00Z")
).p2;
assert.deepEqual([s["7-1"].s, s["7-1"].corretor], ["contando", "Ana"]);
assert.deepEqual([s["7-2"].s, s["7-2"].corretor], ["vencida", "Ana"]);
assert.equal(s["7-3"], undefined);
assert.deepEqual([s["7-4"].s, s["7-4"].corretor], ["contando", "Beto"]);
assert.equal(chaveDoLote("07", " 1"), "7-1");
console.log("TUDO VERDE");
