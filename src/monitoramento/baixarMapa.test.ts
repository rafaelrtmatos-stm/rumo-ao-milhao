import { ehPaisagem } from "./baixarMapa.js";
const casos: [number, number, boolean][] = [[6621, 1650, true], [1000, 1000, false], [2339, 3307, false], [1001, 1000, true]];
for (const [l, a, esperado] of casos) {
  if (ehPaisagem(l, a) !== esperado) { console.error("FALHOU", l, a); process.exit(1); }
  console.log("ok", l, a, esperado ? "paisagem" : "retrato");
}
