// Acha as bolinhas pintadas no mapa. Usado no servidor (PDF do grupo) e na
// tela do Ler mapa. Só conta com os pontos da imagem.
export interface Foto {
  largura: number;
  altura: number;
  /** RGB, 3 bytes por ponto. */
  rgb: Uint8Array | Uint8ClampedArray;
}
export type CorBolinhaPdf = "vendido" | "disponivel" | "reservado";
export interface Bolinha {
  x: number;
  y: number;
  cor: CorBolinhaPdf;
}

function classeDoPonto(r: number, g: number, b: number): 0 | 1 | 2 | 3 | 4 {
  if (r > 185 && g < 75 && b < 85) return 1; // vermelho
  if (b > 190 && r < 85 && g < 145) return 2; // azul
  if (g > 165 && r < 75 && b < 125) return 3; // verde da bolinha
  if (r > 215 && g > 135 && g < 205 && b < 70) return 4; // amarelo
  return 0;
}

/** Manchas de cor cheia, redondas e do mesmo tamanho = bolinhas. */
export const acharBolinhas = (f: Foto): Bolinha[] => acharBolinhasComRaio(f).bolinhas;
/** Também diz o raio da parte colorida, em pontos da imagem. */
export function acharBolinhasComRaio(f: Foto): { bolinhas: Bolinha[]; raio: number } {
  const { largura: W, altura: H, rgb } = f;
  const cls = new Uint8Array(W * H);
  for (let i = 0; i < cls.length; i++) {
    cls[i] = classeDoPonto(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  }
  const pilha = new Int32Array(W * H);
  const achadas: Array<Bolinha & { area: number }> = [];
  for (let s = 0; s < cls.length; s++) {
    const c = cls[s];
    if (!c) continue;
    let topo = 0;
    pilha[topo++] = s;
    cls[s] = 0;
    let area = 0, sx = 0, sy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (topo) {
      const p = pilha[--topo];
      const x = p % W;
      const y = (p - x) / W;
      area++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const abrir = (q: number) => {
        if (cls[q] === c) {
          cls[q] = 0;
          pilha[topo++] = q;
        }
      };
      if (x > 0) abrir(p - 1);
      if (x < W - 1) abrir(p + 1);
      if (y > 0) abrir(p - W);
      if (y < H - 1) abrir(p + W);
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (area < 40 || w / h > 1.3 || h / w > 1.3 || area / (w * h) < 0.65) continue;
    achadas.push({
      x: sx / area / W,
      y: sy / area / H,
      cor: c === 1 ? "vendido" : c === 4 ? "reservado" : "disponivel",
      area,
    });
  }
  if (achadas.length < 5) return { bolinhas: [], raio: 0 };
  const areas = achadas.map((a) => a.area).sort((a, b) => a - b);
  const meio = areas[areas.length >> 1];
  const bolinhas = achadas
    .filter((a) => a.area > meio * 0.7 && a.area < meio * 1.35)
    .map(({ x, y, cor }) => ({ x, y, cor }));
  return { bolinhas, raio: Math.sqrt(meio / Math.PI) };
}
