// npx tsx src/lib/filasMapa.test.ts — mapa real do Jardim Cipoal (29/12/2026),
// com a IA errando de propósito.
import fs from "node:fs";
import { folhas, lerPelasFilas, melhorTrecho, paraReler } from "./filasMapa.js";
const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };
const pts = fs.readFileSync(new URL("../../server/fixtures/jardim-cipoal.pontos.txt", import.meta.url), "utf8").trim().split(" ").map((s) => { const [q, l, x, y] = s.split(":"); return { q, l: Number(l), x: Number(x) / 100, y: Number(y) / 100 }; });
const HW = 2893 / 4096;
const nota = (lido: (number | null)[]) => {
  let certos = 0, semAviso = 0, avisados = 0;
  const qs = lerPelasFilas(pts, lido, HW);
  for (const q of qs) {
    const c = new Map<string, number>(); for (const o of q.itens) c.set(pts[o.i].q, (c.get(pts[o.i].q) || 0) + 1);
    const dono = [...c].sort((a, b) => b[1] - a[1])[0][0];
    for (const o of q.itens) if (q.ver.includes(o.i)) avisados++; else if (pts[o.i].q === dono && pts[o.i].l === o.n) certos++; else semAviso++;
  }
  return { qs, certos, semAviso, avisados };
};
const t = melhorTrecho([0, 1, 2, 3, 4], [18, 19, 79, 21, 22]);
ok(t.ini === 18 && t.itens.length === 5 && t.certos === 4, "18, 19, 79, 21, 22: o 79 vira 20", t);
const limpo = nota(pts.map((p) => p.l));
ok(limpo.qs.length === 17 && limpo.semAviso === 0 && limpo.certos === 459, "lido certo: 17 quadras; só a J 39 a 41, do outro lado da rua, pede conferência", { ...limpo, qs: 0 });
let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
const erra = (p: { l: number }, e: number) => { const r = R(); return r < e * 0.3 ? null : r < e * 0.6 ? p.l + 1 : r < e ? 1 + Math.floor(R() * 40) : p.l; };
let ruins = 0, bons = 0;
for (let k = 0; k < 8; k++) {
  const lido = pts.map((p) => erra(p, 0.1)), a = nota(lido), l2 = [...lido];
  for (const i of paraReler(a.qs, lido)) l2[i] = erra(pts[i], 0.1);
  const b = nota(l2); ruins += b.semAviso; bons += b.certos;
}
ok(ruins <= 4 && bons / 8 > 400, "IA errando 10%: quase nada passa errado sem aviso", { ruins, media: bons / 8 });
const f = folhas(pts, HW);
ok(f.every((x) => x.itens.length <= 24) && f.flatMap((x) => x.itens).sort((a, b) => a - b).every((v, i) => v === i) && f.flatMap((x) => x.itens).length === 462, "cada bolinha vai em uma folha só");
