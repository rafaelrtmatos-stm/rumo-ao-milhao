// CASAR O MAPA COM O CADASTRO (31/12/2026, Céu Azul 1): o empreendimento já
// tinha 415 lotes com posição, o mapa tinha 418 bolinhas e a leitura recusou
// tudo porque tentou descobrir os números do zero. Agora, se os lotes já
// existem, o desenho deles é encaixado em cima das bolinhas: quem casa
// mantém quadra e lote, e só a bolinha nova precisa de resposta.
// Sem tela e sem IA, para dar pra testar.
export interface PontoCad { q: string; l: string; x: number; y: number } // de 0 a 1
export interface Casado {
  /** Para cada bolinha, o índice do lote do cadastro, ou -1 se é nova. */
  de: number[];
  /** Casou, mas o lugar ficou longe do esperado: peça para conferir. */
  longe: Set<number>;
  /** Parte dos lotes do cadastro que achou bolinha (0 a 1). */
  parte: number;
  /** O desenho encaixa em mais de um lugar: não use sem conferir. */
  ambiguo: boolean;
  /** Lotes do cadastro sem bolinha neste mapa e onde eles ficariam. */
  sobra: { i: number; x: number; y: number }[];
}
type V = [number, number];
const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Mínimos quadrados: x' = a·x + b·y + c (e o mesmo para y'). */
function ajustar(de: V[], para: V[]): ((p: V) => V) | null {
  const n = de.length;
  if (n < 6) return null;
  const mx = de.reduce((s, p) => s + p[0], 0) / n, my = de.reduce((s, p) => s + p[1], 0) / n;
  let xx = 0, xy = 0, yy = 0;
  const v = [0, 1].map(() => [0, 0, 0]);
  de.forEach((p, i) => {
    const x = p[0] - mx, y = p[1] - my;
    xx += x * x; xy += x * y; yy += y * y;
    for (const k of [0, 1]) { v[k][0] += x * para[i][k]; v[k][1] += y * para[i][k]; v[k][2] += para[i][k]; }
  });
  const det = xx * yy - xy * xy;
  if (Math.abs(det) < 1e-12) return null;
  const c = v.map(([a, b, s]) => [(a * yy - b * xy) / det, (b * xx - a * xy) / det, s / n]);
  return (p) => [0, 1].map((k) => c[k][0] * (p[0] - mx) + c[k][1] * (p[1] - my) + c[k][2]) as V;
}
const maisPerto = (p: V, lista: V[], pular = -1) => {
  let i = -1, d = Infinity;
  lista.forEach((q, k) => { if (k !== pular) { const e = dist(p, q); if (e < d) { d = e; i = k; } } });
  return { i, d };
};

/** Escorregões mais votados: para cada par (lote, bolinha), quanto o desenho
 *  teria de andar. O lugar certo junta muito mais votos que os outros. */
function votar(P: V[], B: V[], casa: number): { v: V; n: number }[] {
  const m = new Map<string, number[]>();
  for (const p of P) for (const b of B) {
    const x = b[0] - p[0], y = b[1] - p[1], k = `${Math.round(x / casa)},${Math.round(y / casa)}`, o = m.get(k);
    if (o) { o[0]++; o[1] += x; o[2] += y; } else m.set(k, [1, x, y]);
  }
  return [...m.values()].sort((a, b) => b[0] - a[0]).slice(0, 40).map((o) => ({ v: [o[1] / o[0], o[2] / o[0]] as V, n: o[0] }));
}
/** `H_W_cad`: altura/largura do mapa do cadastro, quando é outra imagem. */
export function casarComCadastro(bolinhas: { x: number; y: number }[], pontos: PontoCad[], H_W: number, H_W_cad = H_W): Casado {
  const nada: Casado = { ambiguo: false, de: bolinhas.map(() => -1), longe: new Set(), parte: 0, sobra: [] };
  if (pontos.length < 10 || bolinhas.length < 10) return nada;
  const B = bolinhas.map((b): V => [b.x, b.y * H_W]), P = pontos.map((p): V => [p.x, p.y * (H_W_cad || H_W)]);
  const viz = B.map((b, i) => maisPerto(b, B, i).d), passo = [...viz].sort((a, b) => a - b)[viz.length >> 1];
  const corte = (l: V[], k: number, f: number) => { const o = l.map((p) => p[k]).sort((a, b) => a - b), t = o.length - 1; return [o[Math.round(t * f)], o[Math.round(t * (1 - f))]]; };
  // Começos possíveis: o mesmo lugar, a caixa toda e o miolo (bolinha de
  // legenda ou lote a mais na ponta estica a caixa).
  const comecos: ((p: V) => V)[] = [(p) => p, ...[0, 0.03, 0.1].map((f) => {
    const e = [0, 1].map((k) => { const o = corte(P, k, f), a = corte(B, k, f), s = o[1] > o[0] ? (a[1] - a[0]) / (o[1] - o[0]) : 1; return [s, a[0] - o[0] * s]; });
    return (p: V): V => [p[0] * e[0][0] + e[0][1], p[1] * e[1][0] + e[1][1]];
  })];
  const pares = (lugar: V[], max: number) => {
    // Só vale o par em que um é o mais perto do outro, nos dois sentidos.
    const ida = lugar.map((p) => maisPerto(p, B)), volta = B.map((b) => maisPerto(b, lugar).i);
    return ida.map((o, i) => (o.i >= 0 && volta[o.i] === i && o.d <= Math.min(viz[o.i], passo * 1.6) * max ? o.i : -1));
  };
  // QUADRA QUE SUMIU OU ENTROU (31/12/2026): a caixa não serve de guia. O
  // tamanho sai da distância entre vizinhas e o lugar, do voto.
  const passoP = P.map((p, i) => maisPerto(p, P, i).d).sort((a, b) => a - b)[P.length >> 1] || passo;
  const votados: { n: number; e: number; v: V }[] = [];
  for (const g of [0, -0.01, 0.01, -0.02, 0.02, -0.035, 0.035, -0.05, 0.05]) {
    const e = (passo / passoP) * (1 + g), Q = P.map((p): V => [p[0] * e, p[1] * e]);
    for (const o of votar(Q, B, passo * 0.6).slice(0, 2)) votados.push({ n: o.n, e, v: o.v });
  }
  votados.sort((a, b) => b.n - a.n);
  const daVez: typeof votados = [];
  for (const o of votados) if (daVez.length < 4 && !daVez.some((k) => Math.abs(k.e / o.e - 1) < 0.015 && dist(k.v, o.v) < passo * 2)) daVez.push(o);
  comecos.push(...daVez.map((o) => (p: V): V => [p[0] * o.e + o.v[0], p[1] * o.e + o.v[1]]));
  let melhor: { par: number[]; lugar: V[]; reto: V[]; n: number; erro: number } | null = null;
  for (const c of comecos) {
    let lugar = P.map(c);
    for (let volta = 0; volta < 30; volta++) {
      const par = pares(lugar, volta < 12 ? 3 : 0.6), ok = par.flatMap((b, i) => (b >= 0 ? [i] : []));
      const f = ajustar(ok.map((i) => P[i]), ok.map((i) => B[par[i]]));
      if (!f) break;
      const novo = P.map(f), andou = Math.max(...novo.map((p, i) => dist(p, lugar[i])));
      lugar = novo;
      if (andou < 1e-7 && volta >= 12) break;
    }
    const reto = lugar;
    // Desenho um pouco torto: cada lote acompanha o desvio dos vizinhos.
    for (let volta = 0; volta < 3; volta++) {
      const par = pares(lugar, 0.5), ok = par.flatMap((b, i) => (b >= 0 ? [i] : []));
      if (ok.length < 20) break;
      lugar = lugar.map((p) => {
        const v = ok.map((i) => ({ i, d: dist(p, lugar[i]) })).sort((a, b) => a.d - b.d).slice(0, 9);
        const meio = (k: 0 | 1) => { const o = v.map(({ i }) => B[par[i]][k] - lugar[i][k]).sort((a, b) => a - b); return o[o.length >> 1]; };
        return [p[0] + meio(0), p[1] + meio(1)] as V;
      });
    }
    const par = pares(lugar, 0.49), ok = par.flatMap((b, i) => (b >= 0 ? [i] : [])), erro = ok.reduce((s, i) => s + dist(lugar[i], B[par[i]]), 0) / Math.max(1, ok.length);
    if (!melhor || ok.length > melhor.n || (ok.length === melhor.n && erro < melhor.erro)) melhor = { par, lugar, reto, n: ok.length, erro };
    if (melhor.n >= Math.max(P.length, B.length) * 0.985) break;
  }
  if (!melhor) return nada;
  const de = bolinhas.map(() => -1), longe = new Set<number>();
  melhor.par.forEach((b, i) => { if (b < 0) return; de[b] = i; 
    // Quem só casou porque o desenho foi entortado pode ser o vizinho.
    if (dist(melhor!.lugar[i], B[b]) > viz[b] * 0.36 || dist(melhor!.reto[i], B[b]) > viz[b] * 0.42) longe.add(b); });
  // Sobrou lote do cadastro E bolinha nova na mesma quadra: é o sinal da
  // fila inteira escorregada um número. A quadra toda vai para conferir.
  const casado = new Set(de), semBolinha = new Set(pontos.flatMap((p, i) => (casado.has(i) ? [] : [p.q])));
  const suspeitas = new Set<string>();
  de.forEach((k, b) => {
    if (k >= 0) return;
    const v = maisPerto(B[b], B.map((q, j): V => (de[j] >= 0 ? q : [9, 9])));
    if (v.d < passo * 2.5 && semBolinha.has(pontos[de[v.i]]?.q)) suspeitas.add(pontos[de[v.i]].q);
  });
  de.forEach((k, b) => { if (k >= 0 && suspeitas.has(pontos[k].q)) longe.add(b); });
  // Quadras todas iguais: se o desenho encaixa quase tão bem andando uma
  // quadra para o lado, não dá para saber qual é qual.
  const firmes = melhor.par.filter((b) => b >= 0).length;
  const outro = votar(melhor.lugar, B, passo * 0.6).find((o) => Math.hypot(o.v[0], o.v[1]) > passo * 1.2);
  const ambiguo = !!outro && outro.n >= firmes * 0.85;
  const entre = (n: number) => Math.min(1, Math.max(0, n)), lugares = melhor.lugar;
  return { ambiguo, de, longe, parte: melhor.n / pontos.length, sobra: pontos.flatMap((_, i) => (casado.has(i) ? [] : [{ i, x: entre(lugares[i][0]), y: entre(lugares[i][1] / H_W) }])) };
}

/** Palpite para a bolinha nova: continua a fila das vizinhas (17, 18 → 19). */
export function palpite(i: number, bolinhas: { x: number; y: number }[], nomes: ({ q: string; l: string } | null)[], H_W: number): { q: string; l: string } | null {
  const B = bolinhas.map((b): V => [b.x, b.y * H_W]), num = (k: number) => Number(nomes[k]?.l);
  const usados = new Set(nomes.flatMap((n) => (n ? [`${n.q}-${n.l}`] : [])));
  const v = B.map((b, k) => ({ k, d: dist(b, B[i]) })).filter((o) => o.k !== i && nomes[o.k] && Number.isInteger(num(o.k))).sort((a, b) => a.d - b.d).slice(0, 10);
  let m: { q: string; l: string; e: number } | null = null;
  for (const a of v) for (const b of v) {
    if (a === b || nomes[a.k]!.q !== nomes[b.k]!.q) continue;
    const s = num(a.k) - num(b.k), p = dist(B[a.k], B[b.k]);
    const tenta = (n: number, x: number, y: number, tam: number) => {
      const e = Math.hypot(B[i][0] - x, B[i][1] - y) / tam, l = String(n);
      if (n > 0 && e < 0.4 && !usados.has(`${nomes[a.k]!.q}-${l}`) && (!m || e < m.e)) m = { q: nomes[a.k]!.q, l, e };
    };
    if (Math.abs(s) === 1) tenta(num(a.k) + s, 2 * B[a.k][0] - B[b.k][0], 2 * B[a.k][1] - B[b.k][1], p);
    else if (s === 2) tenta(num(a.k) - 1, (B[a.k][0] + B[b.k][0]) / 2, (B[a.k][1] + B[b.k][1]) / 2, p / 2);
  }
  return m && { q: (m as any).q, l: (m as any).l };
}
