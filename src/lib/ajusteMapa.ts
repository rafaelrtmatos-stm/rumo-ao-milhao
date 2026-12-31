// Cortar e girar o mapa antes de ler as bolinhas (pedido do Rafael, 31/12/2026).
// Só as contas, sem tela, para dar pra testar.
export interface Corte { x: number; y: number; w: number; h: number } // de 0 a 1, no mapa já girado
export type Giro = 0 | 90 | 180 | 270;
export const INTEIRO: Corte = { x: 0, y: 0, w: 1, h: 1 };
export const girar = (g: Giro, por: 90 | -90) => (((g + por + 360) % 360) as Giro);
/** O corte acompanha o desenho quando o mapa gira. */
export const girarCorte = (c: Corte, por: 90 | -90): Corte =>
  por === 90 ? { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w } : { x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w };
export const semAjuste = (g: Giro, c: Corte) => g === 0 && c.x < 0.002 && c.y < 0.002 && c.w > 0.996 && c.h > 0.996;

const MIN = 0.08, entre = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Puxa um canto ("nw"), um lado ("e") ou a moldura toda ("move"). */
export function puxar(c: Corte, pega: string, dx: number, dy: number): Corte {
  if (pega === "move") return { ...c, x: entre(c.x + dx, 0, 1 - c.w), y: entre(c.y + dy, 0, 1 - c.h) };
  let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
  if (pega.includes("w")) x0 = entre(x0 + dx, 0, x1 - MIN);
  if (pega.includes("e")) x1 = entre(x1 + dx, x0 + MIN, 1);
  if (pega.includes("n")) y0 = entre(y0 + dy, 0, y1 - MIN);
  if (pega.includes("s")) y1 = entre(y1 + dy, y0 + MIN, 1);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** Tamanho da imagem final, sem passar do que o iPhone aguenta. */
export function tamanhoFinal(W: number, H: number, g: Giro, c: Corte, areaMax = 16e6) {
  const deitou = g % 180 !== 0, w = (deitou ? H : W) * c.w, h = (deitou ? W : H) * c.h, k = Math.min(1, Math.sqrt(areaMax / (w * h)));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), k };
}
