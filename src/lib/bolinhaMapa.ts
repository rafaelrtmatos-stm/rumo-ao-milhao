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

/** Os lotes de AGORA (situação, venda, reserva) nas posições da imagem
 *  original. O backup guarda a situação do dia do corte: usar os pontos dele
 *  devolvia lote vendido para disponível. */
export function pontosNoOriginal<T extends { xPercent: number; yPercent: number }>(atuais: T[], corte: AreaCorte | null | undefined): T[] {
  if (!corte || !(corte.width > 0 && corte.height > 0)) return atuais;
  const f = (n: number) => Number(n.toFixed(4));
  return atuais.map((p) => ({ ...p, xPercent: f(corte.x + (Number(p.xPercent) * corte.width) / 100), yPercent: f(corte.y + (Number(p.yPercent) * corte.height) / 100) }));
}
