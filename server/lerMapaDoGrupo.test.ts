// npx tsx server/lerMapaDoGrupo.test.ts — o PDF do grupo em qualquer posição e
// o mapa do sistema inteiro, cortado ou girado (31/12/2026), com bolinhas reais.
import fs from "node:fs";
import { girarPonto, lerMapaDoGrupo, type Giro } from "./lerMapaDoGrupo.js";
import { juntarCortes, pontosCortados, pontosNoOriginal, voltarAoOriginal } from "../src/lib/bolinhaMapa.js";
const ok = (c: unknown, t: string, d?: unknown) => { if (!c) { console.error("FALHOU", t, d ?? ""); process.exit(1); } console.log("ok", t); };
const abrir = (n: string) => fs.readFileSync(new URL(`./fixtures/${n}.txt`, import.meta.url), "utf8").trim().split(" ").map((s) => s.split(":"));
const COR: any = { v: "vendido", d: "disponivel", r: "reservado" }, giros: Giro[] = [0, 90, 180, 270];
const pontosDe = (n: string) => abrir(`${n}.pontos`).map(([quadra, lote, x, y, status]) => ({ quadra, lote, xPercent: Number(x), yPercent: Number(y), status }));
const W = 4096, H = 2897, HW = H / W, corte = { x: 5, y: 4, width: 80, height: 90 };
const girado = (ps: any[], g: Giro) => ps.map((p) => { const q = girarPonto({ x: p.xPercent / 100, y: p.yPercent / 100 }, g); return { ...p, xPercent: q.x * 100, yPercent: q.y * 100 }; });
const original = (giro: Giro) => ({ url: "https://x/o.jpg", w: W, h: H, giro });

for (const [n, id, lotes] of [["mararu-ville", "1780067816277", 376], ["mararu-ville-2", "1789054959355", 421], ["bela-vista", "dev-1788722022617", 636]] as const) {
  const b = abrir(`${n}.bolinhas`).map(([x, y, c]) => ({ x: Number(x) / 1e5, y: Number(y) / 1e5, cor: COR[c] })), pts = pontosDe(n);
  const certo = new Map(lerMapaDoGrupo(id, { mapaPontos: pts }, b, HW).lido.lotes.map((l) => [`${l.quadra}-${l.lote}`, l.cor]));
  const bate = giros.every((g) => { const r = lerMapaDoGrupo(id, { mapaPontos: pts }, b.map((p) => girarPonto(p, g)), g % 180 ? 1 / HW : HW).lido; return r.lotes.length === lotes && r.lotes.every((l) => certo.get(`${l.quadra}-${l.lote}`) === l.cor); });
  ok(certo.size === lotes && bate, `${n}: PDF em pé, deitado e de cabeça para baixo lê os ${lotes} lotes iguais`);
}

// Sem gabarito, pelas posições do cadastro (Jardim Cipoal).
{
  const pts = pontosDe("jardim-cipoal"), cor = new Map(pts.map((p) => [`${p.quadra}-${p.lote}`, p.status])), b = pts.map((p) => ({ x: p.xPercent / 100, y: p.yPercent / 100, cor: p.status as any }));
  const certo = (dev: any, g: Giro) => { const r = lerMapaDoGrupo("sem-gabarito", dev, b.map((p) => girarPonto(p, g)), g % 180 ? 1 / HW : HW).lido; return r.lotes.length === pts.length && r.lotes.every((l) => cor.get(`${l.quadra}-${l.lote}`) === l.cor); };
  ok(giros.every((g) => certo({ mapaPontos: pontosCortados(pts, corte), mapaCrop: corte, mapaOriginal: original(0) }, g)), "mapa cortado no sistema: lê igual em qualquer posição");
  ok(giros.every((g) => certo({ mapaPontos: pontosCortados(girado(pts, g), corte), mapaCrop: corte, mapaOriginal: original(g) }, 0)), "mapa girado e cortado no sistema: lê igual");
}

// Quadras todas iguais: de cabeça para baixo encaixa do mesmo jeito.
{
  const pts = Array.from({ length: 6 }, (_, q) => Array.from({ length: 20 }, (_, l) => ({ quadra: String(q + 1), lote: String(l + 1), xPercent: 10 + q * 15 + (l % 2) * 5, yPercent: 10 + Math.floor(l / 2) * 8.888889, status: (q * 7 + l * 3) % 5 === 0 ? "vendido" : "disponivel" }))).flat();
  const cor = new Map(pts.map((p) => [`${p.quadra}-${p.lote}`, p.status])), b = pts.map((p) => ({ x: p.xPercent / 100, y: p.yPercent / 100, cor: p.status as any }));
  const v = lerMapaDoGrupo("igual", { mapaPontos: pts }, b.map((p) => girarPonto(p, 180)), HW);
  ok(v.giro === 180 && v.lido.lotes.every((l) => cor.get(`${l.quadra}-${l.lote}`) === l.cor), "quadras iguais: as cores dizem que o PDF está de cabeça para baixo");
  const livre = pts.map((p) => ({ ...p, status: "disponivel" })), n = lerMapaDoGrupo("igual", { mapaPontos: livre }, b, HW).lido;
  ok(!n.ok && !n.lotes.length && /mais de uma posição/.test(n.motivo || "") || n.lotes.every((l) => cor.get(`${l.quadra}-${l.lote}`) === l.cor), "sem vendas para comparar: não troca lote", n.motivo);
}

// Voltar ao original
{
  const pts: any[] = pontosDe("jardim-cipoal").map((p, i): any => (i ? p : { ...p, leitura: { x: p.xPercent + 1, y: p.yPercent, px: p.xPercent, py: p.yPercent } })), perto = (a: any, b: any) => Math.abs(a - b) < 0.001;
  const igual = (a: any[], b: any[]) => a.every((p, i) => perto(p.xPercent, b[i].xPercent) && perto(p.yPercent, b[i].yPercent));
  for (const g of giros) {
    const c2 = { x: 10, y: 20, width: 70, height: 60 }, duas = pontosCortados(pontosCortados(girado(pts, g), corte), c2), total = juntarCortes(corte, c2);
    ok(igual(pontosNoOriginal(duas, total, g), pts), `girado ${g} e cortado duas vezes: as bolinhas voltam ao lugar`);
  }
  const c = pontosCortados(pts, corte), l = pontosNoOriginal(c, corte)[0].leitura as any;
  ok(perto(l.x, pts[0].xPercent + 1) && perto(l.px, pts[0].xPercent), "o lugar de leitura acompanha o corte e a volta");
  const vendeu = c.map((p, i) => (i === 3 ? { ...p, status: "vendido" } : p));
  const dev = { nome: "X", mapaCrop: corte, mapaRecortado: true, mapaMarkerSizePercent: 90, mapaMarkerReferenceWidth: 794, mapaOriginal: { ...original(0), ref: 1123, sz: 70, enq: { xMin: 1, xMax: 9, yMin: 1, yMax: 9 } } }, v = voltarAoOriginal(dev, vendeu);
  ok(igual(v.mapaPontos, pts) && v.mapaPontos[3].status === "vendido" && v.mapaImagemUrl === "https://x/o.jpg" && v.mapaMarkerSizePercent === 70 && v.mapaEnquadramento.xMin === 1 && v.mapaOriginal === null && v.mapaCrop === null, "volta a imagem, o tamanho e a área; a venda de agora continua");
  ok(voltarAoOriginal({ mapaCrop: corte }, c) === null, "sem cópia guardada não mexe em nada");
}
