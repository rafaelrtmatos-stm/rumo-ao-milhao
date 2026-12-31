// npx tsx server/desenhoNovoMapa.test.ts — mesmo mapa, outro desenho
// (31/12/2026), com os lotes reais do Jardim Cipoal.
import fs from "node:fs";
import { avisosDeMapa } from "./avisoMapa.js";
import { desenhoMudou, lerPeloDesenho, type Bolinha } from "./mapaBolinhas.js";
const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };
const P = fs.readFileSync(new URL("./fixtures/jardim-cipoal.pontos.txt", import.meta.url), "utf8").trim().split(" ").map((s) => { const [quadra, lote, x, y, cor] = s.split(":"); return { quadra, lote, x: Number(x) / 100, y: Number(y) / 100, cor: cor as Bolinha["cor"] }; });
const HW = 2893 / 4096, aviso = (d: any, incertos: string[] = [], dec = {}) => avisosDeMapa([{ id: "g:1", jid: "g", em: "", emp: "e", nome: "Mapa", erro: "", mudanca: null, novosLotes: null, novos: 0, incertos, desenho: d }], dec).pendencias;
const ler = (pdf: typeof P, sis: typeof P, T = (p: { x: number; y: number }) => p) => {
  const b = pdf.map((p) => ({ ...T(p), cor: p.cor })), r = lerPeloDesenho(b, sis, HW), cor = new Map(P.map((p) => [`${p.quadra}-${p.lote}`, p.cor]));
  return { r, errados: r.lotes.filter((l) => cor.get(`${l.quadra}-${l.lote}`) !== l.cor).length, d: desenhoMudou(r, HW) };
};
const sem = (...q: string[]) => P.filter((p) => !q.includes(p.quadra)), menor = (p: { x: number; y: number }) => ({ x: p.x * 0.8 + 0.1, y: p.y * 0.8 + 0.1 });
const a = ler(sem("A", "B"), P, menor);
ok(a.r.ok && a.r.lotes.length === 427 && !a.errados && a.d?.sumiram.map((s) => `${s.quadra}${s.lotes}`).join() === "A13,B22", "duas quadras da ponta sumiram, em outro recorte: lê o resto e aponta as duas", a.d);
const t = aviso(a.d, a.r.incertos.map((i) => `${i.quadra}-${i.lote}`));
ok(t.length === 1 && t[0].titulo === "As quadras A e B sumiram do mapa novo (35 lotes)" && /Nada foi apagado/.test(t[0].detalhe), "um aviso só, com o nome das quadras", t);
ok(aviso(a.d, [], { [t[0].id]: 1 }).length === 0, "resolvido não volta no próximo PDF igual");
const n = ler(P, sem("A"));
ok(n.r.ok && n.r.lotes.length === 449 && !n.errados && n.d?.novas === 13 && n.d.perto === "B", "quadra nova: lê as outras e conta as bolinhas que entraram", n.d);
ok(/^Entraram 13 bolinhas novas perto da quadra B/.test(aviso(n.d)[0].titulo), "aviso da quadra nova");
ok(ler(P, P).d === null && !aviso(null).length, "mesmo desenho não avisa nada");
ok(!ler(sem("A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"), P).r.ok, "menos da metade do mapa: não lê");
const igual = Array.from({ length: 10 }, (_, q) => Array.from({ length: 12 }, (_, l) => ({ quadra: String(q + 1), lote: String(l + 1), x: 0.05 + q * 0.09 + (l % 2) * 0.03, y: 0.1 + Math.floor(l / 2) * 0.03, cor: "vendido" as const }))).flat();
ok(!lerPeloDesenho(igual.filter((p) => p.quadra !== "1").map((p) => ({ x: p.x - 0.05, y: p.y, cor: p.cor })), igual, HW).ok, "quadras todas iguais: na dúvida de qual é qual, não lê");
const larga = ler(P, P.map((p) => ({ ...p, x: p.x * 0.97 + ("ABCDEFGHI".indexOf(p.quadra) + 1) * 0.0012 })));
ok(larga.r.ok && !larga.errados && !larga.d?.sumiram.length, "rua mais larga: a quadra andou, mas não diz que ela sumiu", larga.d);
