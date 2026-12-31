// npx tsx src/lib/casarCadastro.test.ts — lotes reais do Jardim Cipoal.
import fs from "node:fs";
import { casarComCadastro, palpite } from "./casarCadastro.js";
const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };
const P = fs.readFileSync(new URL("../../server/fixtures/jardim-cipoal.pontos.txt", import.meta.url), "utf8").trim().split(" ").map((s) => { const [q, l, x, y] = s.split(":"); return { q, l, x: Number(x) / 100, y: Number(y) / 100 }; });
const HW = 2893 / 4096, novos = new Set(["D-12", "H-36", "O-5"]), nome = (p: { q: string; l: string }) => `${p.q}-${p.l}`;
const cad = P.filter((p) => !novos.has(nome(p)));
const testar = (T: (p: { x: number; y: number }) => { x: number; y: number }, tira = 0) => {
  const b = P.filter((_, i) => !tira || i % tira).map((p) => ({ ...p, ...T(p) })), r = casarComCadastro(b, cad, HW);
  const errados = r.de.filter((k, i) => k >= 0 && nome(cad[k]) !== nome(b[i]) && !r.longe.has(i)).length;
  return { b, r, errados, casados: r.de.filter((k) => k >= 0).length };
};
const a = testar((p) => ({ x: p.x * 0.8 + 0.1, y: p.y * 0.7 + 0.12 }));
ok(a.errados === 0 && a.casados === 459, "outro recorte do mesmo mapa: casa os 459 do cadastro", a.casados);
const nomes = a.r.de.map((k) => (k < 0 ? null : cad[k]));
ok(a.r.de.every((k, i) => { if (k >= 0) return true; const g = palpite(i, a.b, nomes, HW); return g && nome(g) === nome(a.b[i]); }), "as 3 novas saem com o palpite certo");
const o = testar((p) => ({ x: p.x + 0.006 * Math.sin(p.y * 6), y: p.y + 0.006 * Math.cos(p.x * 7) }));
ok(o.errados === 0, "desenho torto: nenhum lote trocado sem aviso", o.errados);
const f = testar((p) => p, 10);
ok(f.errados === 0 && f.r.sobra.length > 30, "bolinhas faltando: o lote do sistema fica na lista", f.r.sobra.length);
ok(casarComCadastro(P, cad.slice(0, 5), HW).parte === 0, "cadastro vazio ou pequeno: não tenta casar");
