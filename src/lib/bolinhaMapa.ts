import { recorteDosLotes } from "./recorteMapa.js";
// TAMANHO DA BOLINHA (pedido do Rafael, 31/12/2026: "não são fixas"): uma
// conta só para a tela e o PDF de Empreendimentos e do Mapa por corretor.
// Antes eram quatro. A regra é a da aba Empreendimentos.

/** Sem calibração: 0,7 × distância mediana ao lote vizinho, em fração da
 *  largura do mapa (o eixo y é corrigido por altura/largura). */
export function diametroDerivadoMapa(pontos: any[], aspectoHW: number): number {
  const pts = (pontos || [])
    .map((p) => [Number(p?.xPercent) / 100, (Number(p?.yPercent) / 100) * aspectoHW])
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (pts.length < 2) return 0.005;
  const ds = pts.map((a, i) => {
    let m = Infinity;
    pts.forEach((b, j) => { if (j !== i) m = Math.min(m, Math.hypot(a[0] - b[0], a[1] - b[1])); });
    return m;
  }).sort((a, b) => a - b);
  return Math.max(0.001, 0.7 * ds[Math.floor(ds.length / 2)]);
}

/** Diâmetro total (com o anel) como fração da largura do mapa. `pct` troca
 *  o tamanho gravado pelo que está sendo ajustado na tela. */
export function diametroDaBolinha(dev: any, pontos: any[], aspectoHW: number, pct?: number): number {
  const gravado = Number(dev?.mapaMarkerSizePercent), ref = Number(dev?.mapaMarkerReferenceWidth);
  if (!(gravado > 0 && ref > 0)) return diametroDerivadoMapa(pontos, aspectoHW);
  return (10 * (Math.max(40, Math.min(220, Number(pct) || gravado)) / 100)) / Math.max(320, ref);
}

export interface AreaCorte { x: number; y: number; width: number; height: number }

/** Recortar a imagem não pode mudar a bolinha em relação ao lote nem deixar
 *  o site enquadrando a área antiga. `de` é o cadastro no espaço da imagem
 *  que está sendo cortada; `refNova` é a largura de referência gravada. */
export function ajustesDoCorte(de: any, corte: AreaCorte, refNova: number): { mapaMarkerSizePercent?: number; mapaEnquadramento?: any } {
  const r: { mapaMarkerSizePercent?: number; mapaEnquadramento?: any } = {};
  if (Number(de?.mapaMarkerSizePercent) > 0 && Number(de?.mapaMarkerReferenceWidth) > 0) {
    const d = diametroDaBolinha(de, [], 1) / (corte.width / 100);
    r.mapaMarkerSizePercent = Math.max(40, Math.min(220, Math.round(d * refNova * 100) / 10));
  }
  const q = de?.mapaEnquadramento;
  if (q && [q.xMin, q.xMax, q.yMin, q.yMax].every((n: any) => Number.isFinite(Number(n)))) {
    const f = (n: any, ini: number, tam: number) => Math.round(Math.max(0, Math.min(100, ((Number(n) - ini) / tam) * 100)) * 100) / 100;
    const e = { xMin: f(q.xMin, corte.x, corte.width), xMax: f(q.xMax, corte.x, corte.width), yMin: f(q.yMin, corte.y, corte.height), yMax: f(q.yMax, corte.y, corte.height) };
    // Corte fora da área antiga: enquadra a imagem nova inteira.
    r.mapaEnquadramento = e.xMax - e.xMin > 5 && e.yMax - e.yMin > 5 ? e : { xMin: 0, xMax: 100, yMin: 0, yMax: 100 };
  }
  return r;
}

/** CÓPIA ORIGINAL (31/12/2026: "sempre fica uma cópia original"). Fica no
 *  cadastro enquanto o mapa estiver cortado ou girado. É leve de propósito:
 *  o antigo mapaOriginalBackup não vinha na lista e sumia ao reabrir. */
export interface MapaOriginal {
  url: string; w: number; h: number;
  /** Quanto o original girou (sentido horário) ANTES do corte. */
  giro: 0 | 90 | 180 | 270;
  orientacao?: string; ref?: number; sz?: number; enq?: any;
}
type Ponto = { xPercent: number; yPercent: number; leitura?: any };

/** Move a bolinha e, junto, o lugar que só a leitura do PDF usa. */
function mover<T extends Ponto>(p: T, f: (x: number, y: number) => [number, number]): T {
  const n = (v: number) => Number(v.toFixed(4)), [a, b] = f(Number(p.xPercent), Number(p.yPercent)), xPercent = n(a), yPercent = n(b), l = p.leitura;
  if (!l || Math.abs(l.px - p.xPercent) > 0.001 || Math.abs(l.py - p.yPercent) > 0.001) return { ...p, xPercent, yPercent };
  const [x, y] = f(Number(l.x), Number(l.y));
  return { ...p, xPercent, yPercent, leitura: { ...l, x: n(x), y: n(y), px: xPercent, py: yPercent } };
}
export const pontosCortados = <T extends Ponto>(ps: T[], c: AreaCorte): T[] =>
  ps.map((p) => mover(p, (x, y) => [((x - c.x) / c.width) * 100, ((y - c.y) / c.height) * 100]));

/** Os lotes de AGORA (situação, venda, reserva) nas posições da imagem
 *  original: desfaz o corte e depois o giro. */
export function pontosNoOriginal<T extends Ponto>(atuais: T[], corte: AreaCorte | null | undefined, giro: number = 0): T[] {
  const c = corte && corte.width > 0 && corte.height > 0 ? corte : { x: 0, y: 0, width: 100, height: 100 };
  return atuais.map((p) => mover(p, (x0, y0) => {
    const x = c.x + (x0 * c.width) / 100, y = c.y + (y0 * c.height) / 100;
    return giro === 90 ? [y, 100 - x] : giro === 180 ? [100 - x, 100 - y] : giro === 270 ? [100 - y, x] : [x, y];
  }));
}
/** Corte feito em cima de um mapa que já estava cortado. */
export const juntarCortes = (a: AreaCorte | null | undefined, b: AreaCorte): AreaCorte =>
  a ? { x: a.x + (b.x * a.width) / 100, y: a.y + (b.y * a.height) / 100, width: (a.width * b.width) / 100, height: (a.height * b.height) / 100 } : b;

/** O cadastro de volta ao original, com as vendas e reservas de agora. */
export function voltarAoOriginal(dev: any, pontos: any[]): any {
  const o: MapaOriginal | null = dev?.mapaOriginal;
  if (!o?.url) return null;
  const c: AreaCorte = dev.mapaCrop || { x: 0, y: 0, width: 100, height: 100 }, ref = o.ref || (o.w > o.h ? 1123 : 794);
  let sz = o.sz;
  // Mapa que já entrou girado: a bolinha guarda o tamanho em relação ao lote.
  if (!sz && Number(dev.mapaMarkerSizePercent) > 0 && Number(dev.mapaMarkerReferenceWidth) > 0) {
    const larguraAgora = ((o.giro % 180 ? o.h : o.w) * c.width) / 100;
    sz = Math.max(40, Math.min(220, Math.round((diametroDaBolinha(dev, [], 1) * larguraAgora * ref * 100) / o.w) / 10));
  }
  const volta = pontosNoOriginal(pontos, c, o.giro);
  return {
    ...dev,
    mapaImagemUrl: o.url, mapaImagemBase64: "", mapaImagemLeveBase64: "", mapaImagemMedResBase64: "", mapaImagemHighResBase64: "",
    mapaImagemNaturalWidth: o.w, mapaImagemNaturalHeight: o.h, mapaOrientacao: o.orientacao || (o.w > o.h ? "landscape" : "portrait"),
    mapaMarkerReferenceWidth: ref, ...(sz ? { mapaMarkerSizePercent: sz } : {}), mapaEnquadramento: o.enq !== undefined ? o.enq : dev.mapaEnquadramento ? recorteDosLotes(volta) : null,
    mapaRecortado: false, mapaCrop: null, mapaOriginal: null, mapaPontos: volta,
  };
}

/** Os pontos e a proporção (altura/largura) em que o PDF do grupo é
 *  comparado: sempre os do original, mesmo com o mapa cortado ou girado. */
export function cadastroParaLeitura(dev: any): { pontos: any[]; proporcao: number | null } {
  const pontos: any[] = Array.isArray(dev?.mapaPontos) ? dev.mapaPontos : [], o: MapaOriginal | null = dev?.mapaOriginal;
  const hw = (w: any, h: any) => (Number(w) > 0 && Number(h) > 0 ? Number(h) / Number(w) : null);
  return o?.url ? { pontos: pontosNoOriginal(pontos, dev.mapaCrop, o.giro), proporcao: hw(o.w, o.h) } : { pontos, proporcao: hw(dev?.mapaImagemNaturalWidth, dev?.mapaImagemNaturalHeight) };
}
