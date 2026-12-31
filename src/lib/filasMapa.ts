// LER O MAPA PELAS FILAS (30/12/2026, depois do Jardim Cipoal sair todo
// errado): o programa acha cada bolinha, a IA só lê o número ao lado dela e
// aqui a sequência confere. Fila de lotes conta de 1 em 1 e quadra vai do 1
// ao último sem pular nem repetir: número lido errado não fecha a conta.
// Sem tela e sem IA, para dar pra testar.
export interface Ponto { x: number; y: number } // de 0 a 1, da imagem inteira
export interface Trecho { itens: number[]; ini: number; passo: 1 | -1; certos: number }
/** `ver`: bolinhas desta quadra que o Rafael precisa conferir. */
export interface QuadraLida { itens: { i: number; n: number }[]; ok: boolean; motivo: string; ver: number[] }

/** O melhor pedaço da fila que conta de 1 em 1 (as pontas têm de conferir). */
export function melhorTrecho(fila: number[], lido: (number | null)[]): Trecho & { nota: number } {
  let m: Trecho & { nota: number } = { itens: [], ini: 0, passo: 1, certos: 0, nota: 0 };
  for (const passo of [1, -1] as const) {
    const vistos = new Set<number>();
    fila.forEach((i0, k0) => {
      const zero = lido[i0] ? lido[i0]! - passo * k0 : NaN;
      if (!Number.isFinite(zero) || vistos.has(zero)) return;
      vistos.add(zero);
      let soma = 0, certos = 0, de = 0;
      fila.forEach((i, k) => {
        const quer = zero + passo * k, v = lido[i], bate = v === quer && quer > 0;
        soma += bate ? 1 : v ? -0.7 : -0.25;
        if (bate) certos++;
        if (soma <= 0 || quer < 1) { soma = 0; certos = 0; de = k + 1; }
        else if (bate && soma > m.nota) m = { itens: fila.slice(de, k + 1), ini: zero + passo * de, passo, certos, nota: soma };
      });
    });
  }
  return m;
}

/** Separa as bolinhas em filas retas de números seguidos. */
export function acharTrechos(pontos: Ponto[], lido: (number | null)[], H_W: number): Trecho[] {
  const P = pontos.map((p) => ({ x: p.x, y: p.y * H_W })), n = P.length;
  if (!n) return [];
  const d = (a: number, b: number) => Math.hypot(P[a].x - P[b].x, P[a].y - P[b].y);
  const viz = P.map((_, i) => P.map((_, j) => j).filter((j) => j !== i).sort((a, b) => d(i, a) - d(i, b)).slice(0, 8));
  const perto = viz.map((v, i) => (v.length ? d(i, v[0]) : 1)), livre = new Set(P.map((_, i) => i));
  const meio = [...perto].sort((a, b) => a - b)[n >> 1];
  /** A próxima bolinha na mesma linha e no mesmo passo. */
  const proxima = (f: number[]): number => {
    const u = f[f.length - 1], k = Math.max(0, f.length - 4), m = f.length - 1 - k;
    // Rumo pelos últimos passos: uma bolinha torta não desvia a fila.
    const vx = (P[u].x - P[f[k]].x) / m, vy = (P[u].y - P[f[k]].y) / m, passo = Math.hypot(vx, vy);
    let c = -1, erro = 0.45;
    for (const j of viz[u]) {
      if (!livre.has(j) || f.includes(j)) continue;
      const dx = P[j].x - P[u].x, dy = P[j].y - P[u].y, ao = (dx * vx + dy * vy) / passo, lado = Math.abs(dx * vy - dy * vx) / passo;
      if (ao < passo * 0.55 || ao > passo * 1.75) continue;
      const e = lado / passo + Math.abs(ao / passo - 1) * 0.3;
      if (e < erro) { erro = e; c = j; }
    }
    return c;
  };
  const seguir = (a: number, b: number) => { const f = [a, b]; for (let c = proxima(f); c >= 0; c = proxima(f)) f.push(c); return f; };
  const trechos: Trecho[] = [];
  type T = ReturnType<typeof melhorTrecho>;
  // Cada par de vizinhas vira uma fila; só refaz as que perderam bolinha.
  const cand: { i: number; j: number; f: number[]; t: T }[] = [];
  for (let i = 0; i < n; i++) for (const j of viz[i]) if (d(i, j) <= Math.max(perto[i], perto[j], meio) * 1.7) { const f = seguir(i, j); cand.push({ i, j, f, t: melhorTrecho(f, lido) }); }
  const valor = (t: T) => (t.itens.length < 2 ? 0 : t.nota * Math.min(1, (meio * 1.3 * (t.itens.length - 1)) / d(t.itens[0], t.itens[t.itens.length - 1])) ** 0.5);
  for (;;) {
    const m = cand.reduce<(typeof cand)[number] | null>((a, b) => (valor(b.t) > (a ? valor(a.t) : 0) ? b : a), null);
    if (!m || m.t.certos < 2) break;
    const { nota: _n, ...t } = m.t;
    trechos.push(t);
    const saiu = new Set(t.itens);
    for (const i of t.itens) livre.delete(i);
    for (let k = cand.length - 1; k >= 0; k--) {
      const c = cand[k];
      if (saiu.has(c.i) || saiu.has(c.j)) { cand.splice(k, 1); continue; }
      if (c.f.some((i) => saiu.has(i))) { c.f = seguir(c.i, c.j); c.t = melhorTrecho(c.f, lido); }
    }
  }
  // Ponta lida errado: a bolinha que sobrou logo depois da fila continua a conta.
  for (const t of [...trechos].sort((a, b) => b.itens.length - a.itens.length)) {
    if (t.itens.length < 3) continue;
    for (const fim of [true, false]) for (;;) {
      const quer = fim ? t.ini + t.passo * t.itens.length : t.ini - t.passo;
      const c = quer < 1 ? -1 : proxima(fim ? t.itens : [...t.itens].reverse());
      if (c < 0) break;
      livre.delete(c);
      if (fim) t.itens.push(c); else { t.itens.unshift(c); t.ini = quer; }
    }
  }
  for (const i of livre) trechos.push({ itens: [i], ini: lido[i] || 0, passo: 1, certos: lido[i] ? 1 : 0 });
  return trechos;
}

/** Menor soma de distâncias (húngaro): quem termina em 6 liga em quem começa em 7. */
function casar(custo: number[][]): number[] {
  const n = custo.length, m = custo[0]?.length || 0, u = Array(n + 1).fill(0), v = Array(m + 1).fill(0), p = Array(m + 1).fill(0), way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0; const minv = Array(m + 1).fill(Infinity), used = Array(m + 1).fill(false);
    do {
      used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const c = custo[i0 - 1][j - 1] - u[i0] - v[j];
        if (c < minv[j]) { minv[j] = c; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const r = Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) r[p[j] - 1] = j - 1;
  return r;
}

/** Liga os trechos em quadras: 1–6, 7–15, 16–20… até a sequência acabar. */
export function montarQuadras(trechos: Trecho[], pontos: Ponto[], H_W: number, lido: (number | null)[]): QuadraLida[] {
  const T = trechos.map((t) => {
    const it = t.itens.map((i, k) => ({ i, n: t.ini ? t.ini + t.passo * k : 0 })).sort((a, b) => a.n - b.n);
    return { it, ini: it[0].n, fim: it[it.length - 1].n, certos: t.certos };
  });
  const d = (a: number, b: number) => Math.hypot(pontos[a].x - pontos[b].x, (pontos[a].y - pontos[b].y) * H_W);
  const passos = T.flatMap((t) => t.it.slice(1).map((o, k) => d(o.i, t.it[k].i))).sort((a, b) => a - b), passo = passos[passos.length >> 1] || 0.02;
  const c = (a: number, b: number) => d(T[a].it[T[a].it.length - 1].i, T[b].it[0].i);
  const segue = new Map<number, number>();
  for (const k of new Set(T.map((t) => t.ini))) {
    if (k <= 1) continue;
    const com = T.flatMap((t, i) => (t.ini === k ? [i] : [])), fim = T.flatMap((t, i) => (t.fim === k - 1 ? [i] : []));
    if (!fim.length) continue;
    // Longe demais custa caro: é melhor sobrar que emendar duas quadras.
    const v = (a: number, b: number) => { const x = c(a, b) / passo; return x > LONGE ? 1000 + x : x; };
    if (com.length <= fim.length) casar(com.map((b) => fim.map((a) => v(a, b)))).forEach((j, i) => { if (j >= 0) segue.set(fim[j], com[i]); });
    else casar(fim.map((a) => com.map((b) => v(a, b)))).forEach((j, i) => { if (j >= 0) segue.set(fim[i], com[j]); });
  }
  // Sobrou um trecho sem começo: junta na quadra mais perto que para antes
  // dele, e a quadra inteira fica para conferir (falta número no meio).
  const temAntes = new Set(segue.values()), furo = new Set<number>();
  for (const [b, t] of [...T.entries()].sort((x, y) => x[1].ini - y[1].ini)) {
    if (t.ini <= 1 || temAntes.has(b)) continue;
    const a = T.map((_, i) => i).filter((i) => i !== b && !segue.has(i) && T[i].fim < t.ini && T[i].fim > 0 && c(i, b) < passo * LONGE).sort((x, y) => c(x, b) - c(y, b))[0];
    if (a !== undefined) { segue.set(a, b); temAntes.add(b); furo.add(b); }
  }
  const out: QuadraLida[] = [];
  T.forEach((t, i) => {
    if (temAntes.has(i)) return;
    const itens: { i: number; n: number }[] = [], ver: number[] = [];
    let fraco = false, falta = "";
    for (let k: number | undefined = i, antes = -1; k !== undefined; antes = k, k = segue.get(k)) {
      const e = T[k], n = e.it.length;
      if (furo.has(k)) falta = `Falta número entre ${T[antes].fim} e ${e.ini}`;
      // Do outro lado da rua ou longe: só o trecho fica para conferir.
      if (antes >= 0 && c(antes, k) > passo * LONGE) ver.push(...e.it.map((o) => o.i));
      if (e.certos * 2 < n || (n > 1 && e.certos < 2)) fraco = true;
      itens.push(...e.it);
    }
    // Número lido diferente do que a conta diz, em fila curta: confira.
    const difere = itens.filter((o) => lido[o.i] && lido[o.i] !== o.n).map((o) => o.i);
    if (difere.length > itens.length * 0.35) fraco = true;
    const motivo = !t.ini ? "Número não lido" : t.ini !== 1 ? `Começa no ${t.ini}` : falta || (fraco ? "Leitura fraca" : itens.length < 3 ? "Quadra muito pequena" : "");
    out.push({ itens, ok: !motivo, motivo, ver: motivo ? itens.map((o) => o.i) : ver });
  });
  // Trecho sem dono perto de uma quadra "certa": pode ser pedaço dela.
  for (const o of out) if (o.motivo && o.itens[0].n !== 1) {
    const perto = out.filter((q) => q !== o && q.ok).map((q) => ({ q, m: Math.min(...q.itens.flatMap((a) => o.itens.map((b) => d(a.i, b.i)))) })).sort((a, b) => a.m - b.m)[0];
    if (perto && perto.m < passo * 5) { perto.q.ok = false; perto.q.motivo = "Pode faltar um pedaço"; perto.q.ver = perto.q.itens.map((k) => k.i); }
  }
  return out;
}
const LONGE = 14;

/** Tudo junto. */
export function lerPelasFilas(pontos: Ponto[], lido: (number | null)[], H_W: number): QuadraLida[] {
  return montarQuadras(acharTrechos(pontos, lido, H_W), pontos, H_W, lido);
}
/** Bolinhas para ler de novo: não lidas, diferentes da conta ou de quadra que não fechou. */
export function paraReler(quadras: QuadraLida[], lido: (number | null)[]): number[] {
  return quadras.flatMap((q) => q.itens.filter((o) => !q.ok || lido[o.i] !== o.n).map((o) => o.i));
}

export interface Folha { itens: number[]; x: number; y: number; w: number; h: number } // corte de 0 a 1
/** Junta as bolinhas vizinhas em folhas de até 24, para a IA ler ampliado. */
export function folhas(pontos: Ponto[], H_W: number, quais = pontos.map((_, i) => i), max = 24): Folha[] {
  const P = pontos.map((p) => ({ x: p.x, y: p.y * H_W }));
  const perto = P.map((a, i) => P.reduce((m, b, j) => (i === j ? m : Math.min(m, Math.hypot(a.x - b.x, a.y - b.y))), 1)).sort((a, b) => a - b);
  const passo = perto[perto.length >> 1] || 0.02, borda = passo * 4, out: Folha[] = [];
  const dividir = (g: number[]) => {
    if (!g.length) return;
    const xs = g.map((i) => P[i].x), ys = g.map((i) => P[i].y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (g.length > max || Math.max(x1 - x0, y1 - y0) > passo * 16) {
      const e = x1 - x0 > y1 - y0 ? "x" : "y", o = [...g].sort((a, b) => P[a][e] - P[b][e]), k = o.length >> 1;
      if (k) { dividir(o.slice(0, k)); dividir(o.slice(k)); return; }
    }
    const X0 = Math.max(0, x0 - borda), Y0 = Math.max(0, y0 - borda), X1 = Math.min(1, x1 + borda), Y1 = Math.min(H_W, y1 + borda);
    out.push({ itens: g, x: X0, y: Y0 / H_W, w: X1 - X0, h: (Y1 - Y0) / H_W });
  };
  dividir(quais);
  return out;
}
