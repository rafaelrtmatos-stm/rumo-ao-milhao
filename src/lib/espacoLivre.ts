// Bolinha no espaço livre do lote (30/12/2026): mede o desenho e escolhe o
// lugar onde a bolinha não cobre o número, os m² nem as medidas. Sem tela,
// para dar pra testar. Trabalha em pixels da imagem inteira.
export interface Imagem { largura: number; altura: number; rgba: Uint8ClampedArray | Uint8Array }
export interface Lugar { x: number; y: number; folga: number; deitado: boolean } // folga = raio que cabe sem encostar
/** Para onde a bolinha vai em relação ao número, no lote deitado e no em pé. */
export type Jeito = Record<"deitado" | "empe", { x: number; y: number }>;

/** Distância típica entre bolinhas vizinhas. */
export function espacamento(pts: { x: number; y: number }[]): number {
  const d = pts.map((a) => Math.min(...pts.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y)))).filter(Number.isFinite).sort((a, b) => a - b);
  return d[Math.floor(d.length / 3)] || 40;
}

/** O melhor lugar de um lote, ou null se o desenho não deixa medir. */
export function lugarNoLote(img: Imagem, cx: number, cy: number, passo: number, raio: number, jeito?: Jeito): Lugar | null {
  const m = Math.round(passo * 4), x0 = Math.max(0, Math.round(cx) - m), y0 = Math.max(0, Math.round(cy) - m);
  const x1 = Math.min(img.largura, Math.round(cx) + m), y1 = Math.min(img.altura, Math.round(cy) + m), w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) return null;
  const px = (x: number, y: number) => ((y + y0) * img.largura + x + x0) * 4, D = img.rgba;
  // Cor do lote: a mais comum em volta do número.
  const conta = new Map<number, [number, number, number, number]>(), perto = Math.max(4, Math.round(passo * 0.45));
  const X = Math.round(cx) - x0, Y = Math.round(cy) - y0;
  for (let y = Math.max(0, Y - perto); y <= Math.min(h - 1, Y + perto); y++) for (let x = Math.max(0, X - perto); x <= Math.min(w - 1, X + perto); x++) {
    const i = px(x, y), k = ((D[i] >> 4) << 8) | ((D[i + 1] >> 4) << 4) | (D[i + 2] >> 4), v = conta.get(k) || [0, 0, 0, 0];
    v[0]++; v[1] += D[i]; v[2] += D[i + 1]; v[3] += D[i + 2]; conta.set(k, v);
  }
  let top = [0, 0, 0, 0];
  for (const v of conta.values()) if (v[0] > top[0]) top = v;
  const cor = [top[1] / top[0], top[2] / top[0], top[3] / top[0]];
  const igual = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = px(x, y);
    if (Math.abs(D[i] - cor[0]) < 32 && Math.abs(D[i + 1] - cor[1]) < 32 && Math.abs(D[i + 2] - cor[2]) < 32) igual[y * w + x] = 1;
  }
  // Só o que é ligado ao lote; a linha branca da divisa separa os vizinhos.
  const lote = new Uint8Array(w * h);
  // O lote é o pedaço que mais aparece colado no número, não o maior: o
  // vizinho pode ser maior.
  let peso = 0, melhor: number[] = [];
  const visto = new Uint8Array(w * h);
  for (let y = Math.max(0, Y - perto); y <= Math.min(h - 1, Y + perto); y += 2) for (let x = Math.max(0, X - perto); x <= Math.min(w - 1, X + perto); x += 2) {
    const s = y * w + x;
    if (!igual[s] || visto[s]) continue;
    const fila = [s]; visto[s] = 1;
    for (let q = 0; q < fila.length; q++) {
      const c = fila[q], a = c % w;
      if (a > 0 && igual[c - 1] && !visto[c - 1]) { visto[c - 1] = 1; fila.push(c - 1); }
      if (a < w - 1 && igual[c + 1] && !visto[c + 1]) { visto[c + 1] = 1; fila.push(c + 1); }
      if (c >= w && igual[c - w] && !visto[c - w]) { visto[c - w] = 1; fila.push(c - w); }
      if (c < w * (h - 1) && igual[c + w] && !visto[c + w]) { visto[c + w] = 1; fila.push(c + w); }
    }
    if (fila.length < passo * passo * 0.3) continue;
    let n = 0;
    for (const c of fila) { const d = Math.hypot((c % w) - X, ((c / w) | 0) - Y); if (d <= perto) n += 1 / (1 + d); }
    if (n > peso) { peso = n; melhor = fila; }
  }
  if (!melhor.length) return null;
  let bx0 = w, bx1 = 0, by0 = h, by1 = 0;
  for (const c of melhor) { lote[c] = 1; const a = c % w, b = (c / w) | 0; if (a < bx0) bx0 = a; if (a > bx1) bx1 = a; if (b < by0) by0 = b; if (b > by1) by1 = b; }
  // Vazou para fora do lote (mapa sem divisa ou fundo da mesma cor): não mede.
  if (bx1 - bx0 > w * 0.93 && by1 - by0 > h * 0.93) return null;
  // Distância até a tinta mais próxima (chanfro 3-4-5, erro abaixo de 5%).
  const dist = new Float32Array(w * h), G = 1e6;
  for (let i = 0; i < dist.length; i++) dist[i] = lote[i] ? G : 0;
  const le = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : dist[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (dist[i]) dist[i] = Math.min(dist[i], le(x - 1, y) + 3, le(x, y - 1) + 3, le(x - 1, y - 1) + 4.24, le(x + 1, y - 1) + 4.24); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (dist[i]) dist[i] = Math.min(dist[i], le(x + 1, y) + 3, le(x, y + 1) + 3, le(x + 1, y + 1) + 4.24, le(x - 1, y + 1) + 4.24); }
  let max = 0;
  for (const c of melhor) max = Math.max(max, dist[c] / 3);
  // Cabe em mais de um canto? O mais perto do número, para ninguém confundir o lote.
  const basta = Math.min(max - 0.01, raio * 1.12);
  let bom = -1, nota = Infinity;
  const deitado = bx1 - bx0 > by1 - by0, quer = jeito?.[deitado ? "deitado" : "empe"] || { x: 0, y: 0 };
  // Primeiro o canto padrão, mesmo um pouco justo; senão, onde couber folgado.
  if (jeito) for (const c of melhor) {
    const f = dist[c] / 3, d = Math.hypot((c % w) - X - quer.x, ((c / w) | 0) - Y - quer.y);
    if (f < raio * 0.84 || d > passo * 0.45) continue;
    const n = d * 0.15 - Math.min(f, raio * 1.12) * 3;
    if (n < nota) { nota = n; bom = c; }
  }
  if (bom < 0) for (const c of melhor) {
    const f = dist[c] / 3;
    if (f < basta) continue;
    const n = Math.hypot((c % w) - X - quer.x, ((c / w) | 0) - Y - quer.y) - Math.min(f, raio * 1.4) * 0.6;
    if (n < nota) { nota = n; bom = c; }
  }
  return bom < 0 ? null : { x: x0 + (bom % w), y: y0 + ((bom / w) | 0), folga: Math.min(max, dist[bom] / 3), deitado };
}

/** Trava: bolinha que invadiu o lugar de outra não vale; fica no número. */
function semInvasao(l: (Lugar | null)[], pts: { x: number; y: number }[], raio: number): (Lugar | null)[] {
  return l.map((a, i) => {
    if (!a) return null;
    const andou = Math.hypot(a.x - pts[i].x, a.y - pts[i].y);
    return l.some((b, j) => b && j !== i && Math.hypot(a.x - b.x, a.y - b.y) < raio * 2 && andou >= Math.hypot(b.x - pts[j].x, b.y - pts[j].y)) ? null : a;
  });
}

/** Todos os lotes de uma vez: posições novas e o raio que serve para o mapa. */
export async function espacosLivres(img: Imagem, pts: { x: number; y: number }[], raioAtual: number, andou?: (parte: number) => void): Promise<{ lugares: (Lugar | null)[]; raio: number }> {
  const passo = espacamento(pts), total = pts.length * 3;
  let feito = 0;
  const medir = async (raio: number, jeito?: Jeito) => {
    const out: (Lugar | null)[] = [];
    for (const p of pts) {
      out.push(lugarNoLote(img, p.x, p.y, passo, raio, jeito));
      // Respira de tempos em tempos para a tela não travar no celular.
      if (++feito % 8 === 0) { andou?.(feito / total); await new Promise((r) => setTimeout(r)); }
    }
    return out;
  };
  const folgas = (await medir(raioAtual)).map((l) => l?.folga || 0).filter(Boolean).sort((a, b) => a - b);
  // Cabe em 95% dos lotes; nunca maior que a de hoje nem pequena demais para tocar.
  const raio = Math.max(raioAtual * 0.6, Math.min(raioAtual, folgas[Math.floor(folgas.length * 0.05)] || raioAtual));
  // Mesmo canto em todos: o lugar mais comum vira o padrão dos parecidos.
  const soltos = await medir(raio), comum = (deitado: boolean) => {
    const v = soltos.flatMap((l, i) => (l && l.deitado === deitado ? [{ x: l.x - pts[i].x, y: l.y - pts[i].y }] : []));
    let m = { x: 0, y: 0 }, mais = -1;
    for (const a of v) { const n = v.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < passo * 0.3).length; if (n > mais) { mais = n; m = a; } }
    return m;
  };
  return { lugares: semInvasao(await medir(raio, { deitado: comum(true), empe: comum(false) }), pts, raio), raio };
}
