// Regras da leitura do mapa limpo (27/12/2026). Sem tela, para dar pra testar.
export interface Achado { q: string; l: string; x: number; y: number } // x e y de 0 a 1, da imagem inteira
export interface LoteMapa { id: number; q: string; l: string; x: number; y: number; duvida: string }
export interface Pedaco { x: number; y: number; w: number; h: number } // de 0 a 1

export const parte = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=.)/, "");
export const chave = (q: unknown, l: unknown) => `${parte(q)}-${parte(l)}`;
const num = (l: string) => Number(/^\d+/.exec(l)?.[0] || NaN);
export const emOrdem = (a: string, b: string) => a.localeCompare(b, "pt", { numeric: true });

/** Corta a imagem em até 16 partes que se cobrem um pouco nas beiradas. */
export function cortar(W: number, H: number): Pedaco[] {
  let lado = 900, c = 1, r = 1;
  for (;; lado *= 1.1) {
    c = Math.max(1, Math.ceil(W / lado - 0.15)); r = Math.max(1, Math.ceil(H / lado - 0.15));
    if (c * r <= 16) break;
  }
  const sobra = 0.09, out: Pedaco[] = [];
  for (let j = 0; j < r; j++) for (let i = 0; i < c; i++) {
    const x0 = Math.max(0, (i - sobra) / c), y0 = Math.max(0, (j - sobra) / r), x1 = Math.min(1, (i + 1 + sobra) / c), y1 = Math.min(1, (j + 1 + sobra) / r);
    out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

/** Junta as partes: tira o repetido da beirada e acerta a quadra pelos vizinhos. */
export function juntar(partes: { corte: Pedaco; lotes: Achado[] }[], proporcao: number): LoteMapa[] {
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, (a.y - b.y) * proporcao);
  // Quem está mais no meio do pedaço foi lido melhor.
  const todos = partes.flatMap(({ corte, lotes }) => lotes.map((o) => ({
    q: parte(o.q), l: parte(o.l), x: corte.x + o.x * corte.w, y: corte.y + o.y * corte.h, beira: Math.min(o.x, 1 - o.x, o.y, 1 - o.y),
  }))).sort((a, b) => b.beira - a.beira);
  const grupos: { l: string; x: number; y: number; qs: string[] }[] = [];
  for (const o of todos) {
    const g = grupos.find((k) => k.l === o.l && dist(k, o) < 0.016);
    if (g) g.qs.push(o.q); else grupos.push({ l: o.l, x: o.x, y: o.y, qs: [o.q] });
  }
  const maisVotada = (qs: string[]) => {
    const m = new Map<string, number>();
    for (const q of qs) if (q) m.set(q, (m.get(q) || 0) + 1);
    const o = [...m].sort((a, b) => b[1] - a[1]);
    return { q: o[0]?.[0] || "", certeza: o[0] ? o[0][1] / qs.filter(Boolean).length : 0, votos: o[0]?.[1] || 0 };
  };
  const lotes = grupos.map((g, id) => ({ id, l: g.l, x: g.x, y: g.y, ...maisVotada(g.qs), duvida: "" }));
  // Vizinhos em sequência (12, 13, 14…) são da mesma quadra.
  const perto = lotes.map((a) => Math.min(...lotes.filter((b) => b !== a).map((b) => dist(a, b)))).filter(Number.isFinite).sort((a, b) => a - b);
  const passo = (perto[perto.length >> 1] || 0.02) * 1.5;
  const pai = lotes.map((_, i) => i), raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i])));
  lotes.forEach((a, i) => lotes.forEach((b, j) => { if (j > i && Math.abs(num(a.l) - num(b.l)) === 1 && dist(a, b) <= passo) pai[raiz(i)] = raiz(j); }));
  const filas = new Map<number, number[]>();
  lotes.forEach((_, i) => filas.set(raiz(i), [...(filas.get(raiz(i)) || []), i]));
  for (const f of filas.values()) {
    const v = maisVotada(f.map((i) => lotes[i].q));
    if (f.length < 3 || v.certeza < 0.75) continue;
    for (const i of f) if (lotes[i].q !== v.q) { lotes[i].q = v.q; lotes[i].duvida = "Quadra deduzida pelos vizinhos"; }
  }
  return marcarDuvidas(lotes.map(({ id, q, l, x, y, duvida }) => ({ id, q, l, x, y, duvida })).sort((a, b) => emOrdem(a.q, b.q) || emOrdem(a.l, b.l)));
}

/** Sem quadra e repetido precisam ser resolvidos antes de salvar. */
export const travado = (l: LoteMapa) => l.duvida === "Sem quadra" || l.duvida === "Repetido";
export function marcarDuvidas(lotes: LoteMapa[]): LoteMapa[] {
  const conta = new Map<string, number>();
  for (const l of lotes) conta.set(chave(l.q, l.l), (conta.get(chave(l.q, l.l)) || 0) + 1);
  return lotes.map((l) => {
    const d = !parte(l.q) || !parte(l.l) ? "Sem quadra" : conta.get(chave(l.q, l.l))! > 1 ? "Repetido" : travado(l) ? "" : l.duvida;
    return d === l.duvida ? l : { ...l, duvida: d };
  });
}

/** Números que faltam no meio da sequência de cada quadra. */
export function faltando(lotes: LoteMapa[]): string[] {
  const m = new Map<string, Set<number>>();
  for (const l of lotes) if (l.q && Number.isFinite(num(l.l))) m.set(l.q, (m.get(l.q) || new Set()).add(num(l.l)));
  return [...m].sort((a, b) => emOrdem(a[0], b[0])).flatMap(([q, s]) => Array.from({ length: Math.max(...s) }, (_, i) => i + 1).filter((n) => !s.has(n)).map((n) => `${q}-${n}`));
}

const livre = (p: any) => {
  const s = String(p?.status || "").trim().toLowerCase();
  return (!s || /^(disponiv|disponív|livre)/.test(s)) && !p?.vendaId && !p?.contratoReservaId;
};
/** Lotes do sistema que não estão no mapa novo. Vendido e reservado nunca somem. */
export function sobraDoSistema(atuais: any[], lotes: LoteMapa[]): { presos: string[]; saem: string[] } {
  const novos = new Set(lotes.map((l) => chave(l.q, l.l))), presos: string[] = [], saem: string[] = [];
  for (const p of atuais) {
    const k = chave(p?.quadra, p?.lote);
    if (!parte(p?.quadra) || !parte(p?.lote) || novos.has(k)) continue;
    (livre(p) ? saem : presos).push(k);
  }
  return { presos: [...new Set(presos)].sort(emOrdem), saem: [...new Set(saem)].sort(emOrdem) };
}

/** As bolinhas novas, com tudo o que o lote já tinha (situação, histórico, venda). */
export function pontosNovos(atuais: any[], lotes: LoteMapa[], devId: string, agora = new Date().toISOString()): any[] {
  const velhos = new Map(atuais.map((p) => [chave(p?.quadra, p?.lote), p]));
  return lotes.map((l) => {
    const v = velhos.get(chave(l.q, l.l)), pos = { xPercent: Math.round(l.x * 1e5) / 1e3, yPercent: Math.round(l.y * 1e5) / 1e3 };
    if (!v) return { id: `lido-${devId}-${parte(l.q)}-${parte(l.l)}`, quadra: parte(l.q), lote: parte(l.l), status: "disponivel", historico: [], criadoEm: agora, atualizadoEm: agora, empreendimentoId: devId, ...pos };
    // A bolinha saiu da fila antiga: não anda mais junto com as outras.
    const { linhaSeqId: _l, grupoId: _g, ...resto } = v;
    return { ...resto, ...pos };
  });
}

/** "Q1, LT38 · Q2, LT59, 60" */
export function porExtenso(ks: string[]): string {
  const m = new Map<string, string[]>();
  for (const k of ks) { const i = k.indexOf("-"); m.set(k.slice(0, i), [...(m.get(k.slice(0, i)) || []), k.slice(i + 1)]); }
  return [...m].map(([q, l]) => `Q${q}, LT${l.join(", ")}`).join(" · ");
}
