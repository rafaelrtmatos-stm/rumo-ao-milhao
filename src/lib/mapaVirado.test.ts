// MAPA VIRADO (31/12/2026, Céu Azul 1): sistema em pé, PDF deitado, bolinha na
// outra ponta em lote comprido e o lote 25 da Q1 faltando no cadastro.
import assert from "node:assert/strict";
import fs from "node:fs";
import { acertarNumeros, casarGirando } from "./casarCadastro";
import { naoReconheceu, nomeDeQuadra } from "./mapaLimpo";
const L = fs.readFileSync("server/fixtures/ceu-azul-deitado.txt", "utf8").split("\n").map((l) => l.split(" ")).filter((l) => /^[cb]$/.test(l[0]));
const ler = (t: string) => L.filter((l) => l[0] === t).map(([, k, x, y]) => ({ k, q: k.split("-")[0], l: k.split("-")[1], x: +x, y: +y }));
const cad = ler("c"), bol = ler("b"), prop = 1654 / 2339;
for (const g of [0, 90, 180, 270]) {
  const b = bol.map((o) => (g === 90 ? { ...o, x: 1 - o.y, y: o.x } : g === 180 ? { ...o, x: 1 - o.x, y: 1 - o.y } : g === 270 ? { ...o, x: o.y, y: 1 - o.x } : o)), h = g % 180 ? 1 / prop : prop;
  const c = casarGirando(b, cad, h), ver = new Set(c.de.flatMap((k, i) => (k < 0 || c.longe.has(i) ? [i] : [])));
  assert.equal(c.giro, (270 + g) % 360);
  c.de.forEach((k, i) => { if (!ver.has(i)) assert.equal(cad[k].k, b[i].k); });
  assert.ok(ver.size < 90);
  const s = acertarNumeros(b, c.de.map((k) => (k < 0 ? null : cad[k])), ver, b.map((o, i) => (ver.has(i) ? +o.l : null)), h);
  s.forEach((o, i) => assert.equal(`${o.q}-${o.l}`, b[i].k));
  assert.equal(s.filter((o) => o.era || o.novo).length, 5);
}
console.log("ok mapa virado: acha a posição e nenhum lote passa trocado sem aviso");
assert.equal(nomeDeQuadra("10,00", new Set()), ""); assert.equal(nomeDeQuadra("175", new Set(["1"])), ""); assert.equal(nomeDeQuadra("175", new Set(["175"])), "175"); assert.equal(nomeDeQuadra("A1", new Set()), "A1");
assert.ok(naoReconheceu(cad.map((c) => ({ quadra: c.q, lote: c.l })), [])); assert.ok(!naoReconheceu([], []));
console.log("ok medida não vira quadra e leitura que não bate não salva");
