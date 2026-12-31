// npx tsx src/lib/espacoLivre.test.ts
import { espacosLivres, type Imagem } from "./espacoLivre.js";
import { chave, comEspacoLivre, juntar, marcarDuvidas, numeracaoTrocada, pedacosParaReler, type LoteMapa } from "./mapaLimpo.js";
const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };
// Quatro lotes deitados de 140 x 46, divisa branca, número e m² pretos.
const W = 170, H = 200, rgba = new Uint8ClampedArray(W * H * 4).fill(255);
const pinta = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba.set([...c, 255], (y * W + x) * 4); };
const lotes = [0, 1, 2, 3].map((n) => { const y = 5 + n * 48; pinta(10, y, 150, y + 45, [73, 204, 147]); pinta(25, y + 14, 45, y + 30, [20, 20, 160]); pinta(55, y + 16, 100, y + 26, [240, 250, 240]); return { x: 35, y: y + 22 }; });
const img: Imagem = { largura: W, altura: H, rgba };
const r = await espacosLivres(img, lotes, 15);
ok(r.lugares.every((l) => !!l) && r.raio <= 15, "acha lugar nos quatro lotes", r);
ok(r.lugares.every((l, n) => {
  const y = 5 + n * 48, R = r.raio, fora = (a: number, b: number, c: number, d: number) => Math.hypot(Math.max(a - l!.x, 0, l!.x - c), Math.max(b - l!.y, 0, l!.y - d)) >= R * 0.95;
  return fora(25, y + 14, 45, y + 30) && fora(55, y + 16, 100, y + 26) && l!.x - R >= 9 && l!.x + R <= 151 && l!.y - R >= y - 1 && l!.y + R <= y + 46;
}), "a bolinha não cobre número nem m² e fica dentro do lote", r.lugares);
// Alinhadas: as quatro na mesma reta, com o mesmo espaço entre elas.
const [l0, , , l3] = r.lugares as { x: number; y: number }[];
ok(r.lugares.every((l, n) => Math.abs(l!.x - (l0.x + ((l3.x - l0.x) * n) / 3)) < 1.5 && Math.abs(l!.y - (l0.y + ((l3.y - l0.y) * n) / 3)) < 1.5), "a fila fica numa linha só", r.lugares);
const liso = new Uint8ClampedArray(W * H * 4).fill(120);
ok((await espacosLivres({ largura: W, altura: H, rgba: liso }, lotes, 15)).lugares.every((l) => l === null), "sem divisa de lote, não inventa lugar");
// Lote estreito colado num vizinho maior: a bolinha não pode pular a divisa.
const est = new Uint8ClampedArray(170 * 90 * 4).fill(255), tinta = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) est.set([...c, 255], (y * 170 + x) * 4); };
tinta(10, 4, 150, 32, [73, 204, 147]); tinta(10, 36, 150, 84, [73, 204, 147]); tinta(25, 10, 45, 26, [20, 20, 160]); tinta(25, 50, 45, 66, [20, 20, 160]);
const e2 = await espacosLivres({ largura: 170, altura: 90, rgba: est }, [{ x: 35, y: 20 }, { x: 35, y: 58 }], 12);
ok(e2.lugares[0] && e2.lugares[0].y < 32 && e2.lugares[1] && e2.lugares[1].y > 36, "lote estreito: a bolinha fica no próprio lote", e2);
// Numeração pulada uma casa (caso Bela Vista).
const L = (l: number, x: number): LoteMapa => ({ id: l, q: "2", l: String(l), x, y: 0.5, duvida: "" });
const planta = [1, 2, 3, 4].map((n) => L(n, n * 0.02)), P = (l: number, x: number) => ({ quadra: "2", lote: String(l), xPercent: x * 100, yPercent: 50.5 });
ok(numeracaoTrocada([P(1, 0.04), P(2, 0.06), P(3, 0.08), P(4, 0.02)], planta, 0.7).map((t) => `${t.de}>${t.para}`).join() === "2-1>2-2,2-2>2-3,2-3>2-4,2-4>2-1", "vê a numeração trocada");
ok(!numeracaoTrocada(planta.map((l) => P(Number(l.l), l.x + 0.004)), planta, 0.7).length, "numeração certa não acusa");
// Segunda leitura.
const comFalta = marcarDuvidas([L(1, 0.3), L(2, 0.32), L(4, 0.36), { ...L(9, 0.8), q: "" }]), ped = pedacosParaReler(comFalta, 0.7);
const dentro = (x: number) => ped.some((p) => x > p.x && x < p.x + p.w && 0.5 > p.y && 0.5 < p.y + p.h);
ok(ped.length === 2 && dentro(0.34) && dentro(0.8), "relê o que falta e o que ficou sem quadra", ped);
ok(!pedacosParaReler(planta, 0.7).length, "sem dúvida, não gasta outra leitura");
ok(juntar([{ corte: { x: 0, y: 0, w: 1, h: 1 }, lotes: [{ q: "2", l: "1", x: 0.3, y: 0.5 }] }, { corte: ped[0], lotes: [{ q: "2", l: "1", x: (0.3 - ped[0].x) / ped[0].w, y: (0.5 - ped[0].y) / ped[0].h }] }], 0.7).length === 1, "a segunda leitura não duplica lote");
// O lugar da leitura do PDF fica guardado, mesmo arrumando duas vezes.
const p0 = [{ quadra: "1", lote: "1", xPercent: 10, yPercent: 20, status: "vendido" }], p1 = comEspacoLivre(p0, () => ({ x: 0.12, y: 0.2 }), p0), p2 = comEspacoLivre(p1, () => ({ x: 0.13, y: 0.2 }), p1);
ok(p2[0].xPercent === 13 && p2[0].leitura.x === 10 && p2[0].leitura.px === 13 && p2[0].status === "vendido", "guarda o lugar de antes e a situação", p2);
ok(chave("01", "2") === "1-2", "chave");
