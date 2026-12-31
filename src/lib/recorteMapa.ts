// Parte do mapa que tem lote cadastrado (pedido do Rafael, 25/12/2026: na
// 2ª etapa do Paes, não mostrar a área vazia antes das quadras). A folga
// cobre a borda dos lotes, que passa um pouco das bolinhas.
export function recorteDosLotes(
  pontos: { xPercent?: any; yPercent?: any }[] | null | undefined,
): { xMin: number; xMax: number; yMin: number; yMax: number } | null {
  const xs: number[] = [], ys: number[] = [];
  for (const p of pontos || []) {
    const x = Number(p?.xPercent), y = Number(p?.yPercent);
    if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 2) return null;
  const f = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 100) / 100;
  const r = { xMin: f(Math.min(...xs) - 1.3), xMax: f(Math.max(...xs) + 1.3), yMin: f(Math.min(...ys) - 4), yMax: f(Math.max(...ys) + 4) };
  return r.xMax - r.xMin > 5 && r.yMax - r.yMin > 5 ? r : null;
}

/** Paes 2ª e 3ª Etapa: a planta tem uma área grande sem lote. A tela e o
 *  PDF mostram só as quadras; a imagem gravada não muda. */
const SO_OS_LOTES = ["1798049392345", "dev-1798582151105"];
export const areaVisivel = (dev: any, pontos: any[]) =>
  SO_OS_LOTES.includes(String(dev?.id ?? "")) && !dev?.mapaRecortado ? recorteDosLotes(pontos) : null;
