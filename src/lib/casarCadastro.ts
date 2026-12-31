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
  for (let k = 0; k < lista.length; k++) {
    if (k === pular) continue;
    const x = p[0] - lista[k][0], y = p[1] - lista[k][1], e = x * x + y * y;
    if (e < d) { d = e; i = k; }
  }
  return { i, d: Math.sqrt(d) };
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
/** BOLINHA NA OUTRA PONTA DO LOTE (31/12/2026, Céu Azul 1): em lote comprido a
 *  equipe às vezes pinta a bolinha no fundo e o cadastro guarda a da frente. A
 *  fila anda junta, de lado. Só vale se a fila inteira (3 ou mais lotes
 *  seguidos) cai em bolinha sem dono e nenhum outro lugar serve igual. */
function filasQueAndaram(pontos: PontoCad[], par: number[], lugar: V[], B: V[], passo: number) {
  const quadras = new Map<string, number[]>();
  pontos.forEach((p, i) => { if (/^\d+$/.test(p.l)) quadras.set(p.q, [...(quadras.get(p.q) || []), i]); });
  for (const ids of quadras.values()) {
    ids.sort((a, b) => Number(pontos[a].l) - Number(pontos[b].l));
    const vaos = ids.slice(1).map((k, n) => dist(lugar[k], lugar[ids[n]])).sort((a, b) => a - b), vao = vaos[vaos.length >> 1] || passo;
    // Filas retas: números seguidos, vizinhos e na mesma direção.
    const filas: number[][] = [];
    for (const k of ids) {
      const f = filas[filas.length - 1], u = f?.[f.length - 1], a = f?.[f.length - 2];
      let junto = f !== undefined && Number(pontos[k].l) - Number(pontos[u!].l) === 1 && dist(lugar[k], lugar[u!]) < vao * 1.7;
      if (junto && a !== undefined) {
        const x1 = lugar[u!][0] - lugar[a][0], y1 = lugar[u!][1] - lugar[a][1], x2 = lugar[k][0] - lugar[u!][0], y2 = lugar[k][1] - lugar[u!][1];
        junto = (x1 * x2 + y1 * y2) / (Math.hypot(x1, y1) * Math.hypot(x2, y2) || 1) > 0.9;
      }
      if (junto) f!.push(k); else filas.push([k]);
    }
    for (const f of filas) {
      if (f.length < 3 || !f.some((i) => par[i] < 0)) continue;
      const donos = new Set(par.flatMap((b, i) => (b >= 0 && !f.includes(i) ? [b] : []))), livres = B.flatMap((_, b) => (donos.has(b) ? [] : [b]));
      const p0 = lugar[f[0]], p1 = lugar[f[f.length - 1]], t = dist(p0, p1) || 1, ex = (p1[0] - p0[0]) / t, ey = (p1[1] - p0[1]) / t, casa = t / (f.length - 1);
      const boas: { par: number[] }[] = [];
      for (const b of livres) {
        const vx = B[b][0] - p0[0], vy = B[b][1] - p0[1], ao = vx * ex + vy * ey;
        // De lado pode andar o comprimento do lote; ao longo da fila, quase nada.
        if (Math.abs(ao) > casa * 0.9 || Math.hypot(vx, vy) > casa * 6) continue;
        const nova = f.map((i) => maisPertoDe([lugar[i][0] + vx, lugar[i][1] + vy], livres, B));
        if (nova.some((o) => o.i < 0 || o.d > casa * 0.4) || new Set(nova.map((o) => o.i)).size < f.length) continue;
        boas.push({ par: nova.map((o) => o.i) });
      }
      const iguais = new Set(boas.map((o) => o.par.join()));
      if (iguais.size === 1) f.forEach((i, n) => { par[i] = boas[0].par[n]; if (dist(lugar[i], B[par[i]]) > casa * 0.3) lugar[i] = B[par[i]]; });
    }
  }
}
const maisPertoDe = (p: V, quais: number[], B: V[]) => { let i = -1, d = Infinity; for (const b of quais) { const e = dist(p, B[b]); if (e < d) { d = e; i = b; } } return { i, d }; };

/** `H_W_cad`: altura/largura do mapa do cadastro, quando é outra imagem. */
export function casarComCadastro(bolinhas: { x: number; y: number }[], pontos: PontoCad[], H_W: number, H_W_cad = H_W, rapido = false): Casado {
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
      // Só procurando a posição certa: larga cedo o que não encaixa.
      if (rapido && volta === 12 && ok.length < P.length * 0.5) break;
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
  // Duas vezes: a fila que achou o seu lugar tira a dúvida da outra.
  for (let v = 0; v < 2; v++) filasQueAndaram(pontos, melhor.par, melhor.lugar, B, passo);
  // Um lote sem bolinha e uma bolinha sem dono bem do lado: é ela, a conferir.
  const solto = new Set<number>(), par0 = melhor.par, lug0 = melhor.lugar;
  for (let i = 0; i < par0.length; i++) {
    if (par0[i] >= 0) continue;
    const donos = new Set(par0), livres = B.flatMap((_, b) => (donos.has(b) ? [] : [b]));
    const o = maisPertoDe(lug0[i], livres, B), outro = par0.some((b, k) => k !== i && b < 0 && o.i >= 0 && dist(lug0[k], B[o.i]) < o.d * 1.8);
    if (o.i >= 0 && o.d < passo * 1.2 && !outro) { par0[i] = o.i; solto.add(o.i); }
  }
  const de = bolinhas.map(() => -1), longe = new Set<number>();
  melhor.par.forEach((b, i) => { if (b < 0) return; de[b] = i; 
    // Quem só casou porque o desenho foi entortado pode ser o vizinho.
    if (dist(melhor!.lugar[i], B[b]) > viz[b] * 0.36 || dist(melhor!.reto[i], B[b]) > viz[b] * 0.42 || solto.has(b)) longe.add(b); });
  // Sobrou lote do cadastro E bolinha nova na mesma quadra: é o sinal da
  // fila inteira escorregada um número. A quadra toda vai para conferir.
  const casado = new Set(de), semBolinha = new Set(pontos.flatMap((p, i) => (casado.has(i) ? [] : [p.q])));
  const suspeitas = new Set<string>();
  de.forEach((k, b) => {
    if (k >= 0) return;
    const v = maisPerto(B[b], B.map((q, j): V => (de[j] >= 0 ? q : [9, 9])));
    if (v.d < passo * 2.5 && semBolinha.has(pontos[de[v.i]]?.q)) suspeitas.add(pontos[de[v.i]].q);
  });
  // Bolinha nova no MEIO de uma fila: o cadastro pulou um lote e os vizinhos
  // podem estar um número para o lado (Céu Azul 1, Q1: faltava o 25).
  de.forEach((k, b) => {
    if (k >= 0) return;
    const v = B.map((q, j) => ({ j, d: dist(q, B[b]) })).filter((o) => o.j !== b && de[o.j] >= 0 && o.d < passo * 1.9);
    for (const x of v) for (const y of v) {
      const q = pontos[de[x.j]].q, cos = ((B[x.j][0] - B[b][0]) * (B[y.j][0] - B[b][0]) + (B[x.j][1] - B[b][1]) * (B[y.j][1] - B[b][1])) / (x.d * y.d || 1);
      if (cos < -0.8 && q === pontos[de[y.j]].q) suspeitas.add(q);
    }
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

/** MAPA VIRADO (31/12/2026): o PDF do grupo vem deitado e o mapa do sistema
 *  pode estar em pé. Tenta as 4 posições e só aceita a que ganha com folga.
 *  `giro`: quanto o cadastro girou (sentido horário) para ficar como o mapa. */
export function casarGirando(bolinhas: { x: number; y: number }[], pontos: PontoCad[], H_W: number, H_W_cad = H_W): Casado & { giro: 0 | 90 | 180 | 270 } {
  const direto = casarComCadastro(bolinhas, pontos, H_W, H_W_cad);
  if (direto.parte >= 0.9 && !direto.ambiguo) return { ...direto, giro: 0 };
  const todos = ([0, 90, 180, 270] as const).map((giro) => ({
    giro,
    ...(giro ? casarComCadastro(bolinhas, pontos.map((p) => (giro === 90 ? { ...p, x: 1 - p.y, y: p.x } : giro === 180 ? { ...p, x: 1 - p.x, y: 1 - p.y } : { ...p, x: p.y, y: 1 - p.x })), H_W, giro === 180 ? H_W_cad : 1 / H_W_cad, true) : direto),
  })).sort((a, b) => b.parte - a.parte);
  // Na dúvida entre duas posições, fica a de sempre, marcada como dúvida.
  if (todos[0].giro && todos[0].parte - todos[1].parte < 0.15) return { ...direto, giro: 0, ambiguo: direto.ambiguo || todos[0].parte >= 0.5 };
  return todos[0];
}

/** Depois que a IA leu os números das bolinhas em dúvida: se a leitura fecha
 *  a quadra sem repetir, vale o que está escrito no mapa, sempre avisando. */
export function acertarNumeros(bolinhas: { x: number; y: number }[], nomes: ({ q: string; l: string } | null)[], ver: Set<number>, lido: (number | null)[], H_W: number): { q: string; l: string; era: string; novo: boolean }[] {
  const B = bolinhas.map((b): V => [b.x, b.y * H_W]), viz = B.map((b, i) => maisPerto(b, B, i).d).sort((a, b) => a - b), passo = viz[viz.length >> 1] || 1;
  const total = new Map<string, number>();
  nomes.forEach((n) => n && total.set(n.q, (total.get(n.q) || 0) + 1));
  // Quadra de um lote só, no meio de outra: é número trocado no cadastro.
  const usar = nomes.map((n, i) => {
    if (!n || total.get(n.q)! > 1 || !ver.has(i)) return n;
    const g = palpite(i, bolinhas, nomes.map((o, k) => (k === i ? null : o)), H_W);
    return g && g.q !== n.q ? null : n;
  });
  const sai = usar.map((n, i) => {
    if (n) return { q: n.q, l: n.l, era: "", novo: false };
    const g = palpite(i, bolinhas, usar, H_W), v = maisPerto(B[i], B.map((q, k): V => (usar[k] ? q : [9, 9])), i), antes = nomes[i];
    const q = g?.q || (v.d < passo * 1.9 ? usar[v.i]!.q : "");
    return { q, l: g?.l || (lido[i] ? String(lido[i]) : ""), era: antes ? `${antes.q}-${antes.l}` : "", novo: !antes };
  });
  for (const q of new Set(sai.map((o) => o.q).filter(Boolean))) {
    const ids = sai.flatMap((o, i) => (o.q === q ? [i] : [])), novos = ids.map((i) => ((ver.has(i) || !usar[i]) && lido[i] ? String(lido[i]) : sai[i].l));
    if (new Set(novos).size < ids.length || novos.some((l) => !l)) continue;
    ids.forEach((i, n) => { if (novos[n] !== sai[i].l) { if (!sai[i].era && !sai[i].novo) sai[i].era = `${q}-${sai[i].l}`; sai[i].l = novos[n]; } });
  }
  return sai;
}

/** Bolinhas soltas, longe de todas as outras: são as da legenda. */
export function semLegenda<T extends { x: number; y: number }>(bolinhas: T[], H_W: number): T[] {
  if (bolinhas.length < 20) return bolinhas;
  const B = bolinhas.map((b): V => [b.x, b.y * H_W]), d = B.map((b, i) => maisPerto(b, B, i).d), m = [...d].sort((a, b) => a - b)[d.length >> 1];
  const fica = bolinhas.filter((_, i) => d[i] < m * 4);
  return bolinhas.length - fica.length <= 4 ? fica : bolinhas;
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
