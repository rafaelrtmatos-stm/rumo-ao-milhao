// Rodar com: npx tsx src/monitoramento/marcarTexto.test.ts
import assert from "node:assert/strict";
import { conferirLote, nomeDoCorretor, textosDaMarcacao, tituloMapa } from "./marcarTexto";

assert.equal(tituloMapa("PAES DE CARVALHO 2ª ETAPA"), "Paes de Carvalho, 2ª etapa");
assert.equal(tituloMapa("PAES DE CARVALHO 2ª ETAPA", true), "Paes de Carvalho");
assert.equal(tituloMapa("MARARU VILLE 2"), "Mararu Ville 2");
assert.equal(tituloMapa("Chácara Cumaru"), "Chácara Cumaru");
assert.equal(nomeDoCorretor("Max igor | Corretor especializado"), "Max Igor");
assert.equal(nomeDoCorretor("Rafael Tavares Corretor"), "Rafael Tavares");

const t = textosDaMarcacao([{ quadra: "11", lote: "9" }, { quadra: "2", lote: "3" }, { quadra: "11", lote: "8" }], "Paes de Carvalho", "venda", "Rafael Tavares");
assert.deepEqual(t.map((x) => x.texto), [
  "Lote 3\nQuadra 2\nPaes de Carvalho\nVendido\nRafael Tavares",
  "Lote 8 e 9\nQuadra 11\nPaes de Carvalho\nVendido\nRafael Tavares",
]);

const agora = Date.parse("2026-12-26T00:00:00Z");
const sit = (s: any, jid: string, fim = "2026-12-26T10:00:00Z") => ({ s, corretor: jid === "eu" ? "Rafael Tavares" : "Daniel Andrade", jid, em: "2026-12-25T10:00:00Z", fim });
const ctx: any = {
  eu: { nome: "Rafael Tavares", jid: "eu" }, grupos: [], reservadosPorMim: { d: ["1-7", "1-8"] },
  situacao: { d: { "1-1": sit("contando", "eu"), "1-2": sit("contando", "x"), "1-3": sit("vencida", "eu"), "1-4": sit("vencida", "x"), "1-5": sit("contando", "x", "2026-12-25T23:00:00Z"), "1-6": sit("vendido", "x") } },
};
const tipo = (lote: string, status = "reservado") => conferirLote({ quadra: "1", lote, status }, "d", ctx, agora).tipo;
assert.equal(tipo("1"), "meu");
assert.equal(tipo("2"), "outro");
assert.equal(tipo("3"), "vencidaMinha");
assert.equal(tipo("4"), "vencida");
assert.equal(tipo("5"), "vencida"); // passou do prazo com a tela aberta
assert.equal(tipo("6", "vendido"), "vendido");
assert.equal(tipo("7"), "meu"); // está no Mapa de reservas dele
assert.equal(tipo("9"), "outro"); // reservado sem dono conhecido
assert.equal(tipo("9", "disponivel"), "livre");
assert.equal(tipo("1", "vendido"), "vendido");
console.log("TUDO VERDE");
