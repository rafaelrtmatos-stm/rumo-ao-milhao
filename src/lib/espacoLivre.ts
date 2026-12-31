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

/** O espaço livre dentro de um lote (só o retângulo dele). */
interface Medida { x0: number; y0: number; w: number; h: number; folga: Float32Array; max: number; cx: number; cy: number; deitado: boolean }

/** Mede um lote, ou null se o desenho não deixa medir. */
function medirLote(img: Imagem, cx: number, cy: number, passo: number): Medida | null {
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
  const lw = bx1 - bx0 + 3, lh = by1 - by0 + 3, folga = new Float32Array(lw * lh), G = 1e6;
  for (const c of melhor) folga[(((c / w) | 0) - by0 + 1) * lw + (c % w) - bx0 + 1] = G;
  for (let y = 1; y < lh - 1; y++) for (let x = 1; x < lw - 1; x++) { const i = y * lw + x; if (folga[i]) folga[i] = Math.min(folga[i], folga[i - 1] + 3, folga[i - lw] + 3, folga[i - lw - 1] + 4.24, folga[i - lw + 1] + 4.24); }
  let max = 0;
  for (let y = lh - 2; y > 0; y--) for (let x = lw - 2; x > 0; x--) { const i = y * lw + x; if (folga[i]) { folga[i] = Math.min(folga[i], folga[i + 1] + 3, folga[i + lw] + 3, folga[i + lw + 1] + 4.24, folga[i + lw - 1] + 4.24); max = Math.max(max, folga[i]); } }
  for (let i = 0; i < folga.length; i++) folga[i] /= 3;
  return { x0: x0 + bx0 - 1, y0: y0 + by0 - 1, w: lw, h: lh, folga, max: max / 3, cx: x0 + (bx0 + bx1) / 2, cy: y0 + (by0 + by1) / 2, deitado: bx1 - bx0 > by1 - by0 };
}
const folgaEm = (m: Medida, x: number, y: number) => {
  const a = Math.round(x) - m.x0, b = Math.round(y) - m.y0;
  return a < 0 || b < 0 || a >= m.w || b >= m.h ? 0 : m.folga[b * m.w + a];
};

/** O melhor lugar de um lote sozinho. */
function lugarNoLote(m: Medida, p: { x: number; y: number }, passo: number, raio: number, jeito?: Jeito): Lugar {
  const quer = jeito?.[m.deitado ? "deitado" : "empe"] || { x: 0, y: 0 }, basta = Math.min(m.max - 0.01, raio * 1.12);
  let bom = -1, nota = Infinity;
  // Primeiro o canto padrão, mesmo um pouco justo; senão, onde couber folgado.
  for (const padrao of jeito ? [true, false] : [false]) {
    for (let i = 0; i < m.folga.length; i++) {
      const f = m.folga[i];
      if (f < (padrao ? raio * 0.84 : basta)) continue;
      const d = Math.hypot(m.x0 + (i % m.w) - p.x - quer.x, m.y0 + ((i / m.w) | 0) - p.y - quer.y);
      if (padrao && d > passo * 0.45) continue;
      const n = padrao ? d * 0.15 - Math.min(f, raio * 1.12) * 3 : d - Math.min(f, raio * 1.4) * 0.6;
      if (n < nota) { nota = n; bom = i; }
    }
    if (bom >= 0) break;
  }
  return { x: m.x0 + (bom % m.w), y: m.y0 + ((bom / m.w) | 0), folga: m.folga[bom], deitado: m.deitado };
}

/** Filas: lotes encostados da mesma quadra, virados para o mesmo lado. */
function filas(ms: (Medida | null)[], quadras?: string[]): number[][] {
  const pai = ms.map((_, i) => i), raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i])));
  ms.forEach((a, i) => ms.forEach((b, j) => {
    if (j <= i || !a || !b || a.deitado !== b.deitado || (quadras && quadras[i] !== quadras[j])) return;
    const dx = Math.abs(a.cx - b.cx), dy = Math.abs(a.cy - b.cy), [longo, curto] = a.deitado ? [dx, dy] : [dy, dx];
    if (longo < (a.deitado ? Math.min(a.w, b.w) : Math.min(a.h, b.h)) * 0.4 && curto < (a.deitado ? a.h + b.h : a.w + b.w) * 0.62) pai[raiz(i)] = raiz(j);
  }));
  const g = new Map<number, number[]>();
  ms.forEach((m, i) => { if (m) g.set(raiz(i), [...(g.get(raiz(i)) || []), i]); });
  return [...g.values()].map((f) => f.sort((a, b) => (ms[a]!.deitado ? ms[a]!.cy - ms[b]!.cy : ms[a]!.cx - ms[b]!.cx)));
}

/** Alinha a fila: uma reta da primeira à última, no canto em que a fila
 *  inteira fica mais livre dos números. Rua em curva vira duas retas. */
function alinhar(fila: number[], ms: (Medida | null)[], soltos: (Lugar | null)[], raio: number, passo: number, out: (Lugar | null)[]): void {
  if (fila.length < 2) return;
  const M = fila.map((i) => ms[i]!), a = M[0], b = M[M.length - 1], ux = b.cx - a.cx, uy = b.cy - a.cy, u2 = ux * ux + uy * uy || 1;
  const s = M.map((m) => ((m.cx - a.cx) * ux + (m.cy - a.cy) * uy) / u2), passoGrade = Math.max(2, Math.round(passo / 12));
  const cantos = (m: Medida, i: number) => {
    const v: { x: number; y: number; f: number; n: number }[] = [], min = Math.min(m.max * 0.8, raio * 0.8), L = soltos[i]!;
    for (let y = 1; y < m.h; y += passoGrade) for (let x = 1; x < m.w; x += passoGrade) { const f = m.folga[y * m.w + x]; if (f >= min) v.push({ x: m.x0 + x, y: m.y0 + y, f, n: 0 }); }
    v.push({ x: L.x, y: L.y, f: L.folga, n: 0 });
    return v;
  };
  const u = Math.sqrt(u2), nota = (p: { x: number; y: number }, q: { x: number; y: number }, corte: number) => {
    // Paralela à fila de lotes: reta torta chama mais atenção que encostar.
    let n = (Math.abs(((q.x - p.x) * -uy + (q.y - p.y) * ux) / u) / passo) * 9;
    for (let k = 0; k < M.length && n < corte; k++) {
      const x = p.x + (q.x - p.x) * s[k], y = p.y + (q.y - p.y) * s[k], f = folgaEm(M[k], x, y), falta = Math.max(0, 1 - f / raio), L = soltos[fila[k]]!;
      // Encostar pesa pouco; cobrir o número pesa muito.
      n += falta * falta * 40 + (f < raio * 0.45 ? 12 : 0) + Math.hypot(x - L.x, y - L.y) / passo * 0.12;
    }
    return n;
  };
  let bom: [{ x: number; y: number }, { x: number; y: number }] | null = null, melhor = Infinity;
  const A = cantos(a, fila[0]), B = cantos(b, fila[fila.length - 1]);
  for (const p of A) for (const q of B) { const n = nota(p, q, melhor); if (n < melhor) { melhor = n; bom = [p, q]; } }
  if (!bom) return;
  const [p, q] = bom, pts = M.map((m, k) => { const x = p.x + (q.x - p.x) * s[k], y = p.y + (q.y - p.y) * s[k]; return { x, y, folga: folgaEm(m, x, y), deitado: m.deitado }; });
  const ruins = pts.filter((l) => l.folga < raio * 0.45).length;
  if (ruins > Math.max(1, pts.length * 0.12) && fila.length >= 6) {
    const meio = fila.length >> 1;
    alinhar(fila.slice(0, meio), ms, soltos, raio, passo, out); alinhar(fila.slice(meio), ms, soltos, raio, passo, out);
    return;
  }
  // Fora do lote nunca: esse fica no lugar que era só dele.
  pts.forEach((l, k) => { out[fila[k]] = l.folga > 0 ? l : soltos[fila[k]]; });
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
export async function espacosLivres(img: Imagem, pts: { x: number; y: number; q?: string }[], raioAtual: number, andou?: (parte: number) => void): Promise<{ lugares: (Lugar | null)[]; raio: number }> {
  const passo = espacamento(pts), ms: (Medida | null)[] = [], respira = () => new Promise((r) => setTimeout(r));
  for (const p of pts) {
    ms.push(medirLote(img, p.x, p.y, passo));
    // Respira de tempos em tempos para a tela não travar no celular.
    if (ms.length % 8 === 0) { andou?.((ms.length / pts.length) * 0.7); await respira(); }
  }
  // Cabe em 95% dos lotes; nunca maior que a de hoje nem pequena demais para tocar.
  const folgas = ms.flatMap((m, i) => (m ? [lugarNoLote(m, pts[i], passo, raioAtual).folga] : [])).sort((a, b) => a - b);
  const raio = Math.max(raioAtual * 0.6, Math.min(raioAtual, folgas[Math.floor(folgas.length * 0.05)] || raioAtual));
  // Mesmo canto em todos: o lugar mais comum vira o padrão dos parecidos.
  const primeiro = ms.map((m, i) => (m ? lugarNoLote(m, pts[i], passo, raio) : null)), comum = (deitado: boolean) => {
    const v = primeiro.flatMap((l, i) => (l && l.deitado === deitado ? [{ x: l.x - pts[i].x, y: l.y - pts[i].y }] : []));
    let m = { x: 0, y: 0 }, mais = -1;
    for (const a of v) { const n = v.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < passo * 0.3).length; if (n > mais) { mais = n; m = a; } }
    return m;
  };
  const jeito = { deitado: comum(true), empe: comum(false) }, soltos = ms.map((m, i) => (m ? lugarNoLote(m, pts[i], passo, raio, jeito) : null)), out = [...soltos];
  const fs = filas(ms, pts.every((p) => p.q !== undefined) ? pts.map((p) => p.q!) : undefined);
  for (const [n, f] of fs.entries()) { alinhar(f, ms, soltos, raio, passo, out); andou?.(0.7 + (n / fs.length) * 0.3); await respira(); }
  // Alinhada, a bolinha pode precisar ser um pouco menor para não encostar.
  const justas = out.flatMap((l) => (l ? [l.folga] : [])).sort((a, b) => a - b), final = Math.max(raioAtual * 0.75, Math.min(raio, justas[Math.floor(justas.length * 0.1)] || raio));
  return { lugares: semInvasao(out, pts, final), raio: final };
}
