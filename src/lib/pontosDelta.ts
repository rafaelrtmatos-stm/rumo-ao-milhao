// ─────────────────────────────────────────────────────────────────────────────
// pontosDelta.ts — salvamento ENXUTO de situação/reserva das bolinhas
// (pacote essencial de velocidade, pedido do Rafael em 28/12/2026:
// "fica travando quando eu reservo, tanto por dentro do grupo quanto
// pelos mapas").
//
// Diagnóstico de 27/12/2026, confirmado por medição: cada toque de
// status subia o empreendimento praticamente inteiro (~460 KB somando
// o PUT de pontos com a lista completa + o PUT do cadastro inteiro),
// a bolinha só repintava depois da resposta do servidor e um conflito
// de `_versao` descartava o salvamento.
//
// Este módulo é a conta pura do conserto (sem dependências, testável
// isolado — pontosDelta.test.ts):
//   · diff: o que mudou entre o que a tela tinha e o que ela quer
//     gravar (só os pontos/lotes alterados viajam — poucos KB);
//   · mescla: o servidor aplica os alterados sobre o que ELE tem,
//     sem tocar nos demais (é o que torna a mescla segura);
//   · divergência: na reconciliação, um lote só é regravado por cima
//     do servidor se o servidor ainda tiver EXATAMENTE a base que a
//     tela viu — se outra tela mexeu NAQUELE lote, é conflito de
//     verdade e nada é sobrescrito;
//   · reconciliação: conflito de versão por causa de OUTROS lotes
//     não joga mais o salvamento fora — busca o registro atual,
//     confere as divergências e tenta de novo com a versão atual,
//     sempre pelo CAS da trava (nada de salvar por cima sem conferir).
// ─────────────────────────────────────────────────────────────────────────────

/** JSON canônico (chaves ordenadas, undefined fora) — a mesma conta
 *  do servidor (server/empreendimentoVersao.ts) pra comparar conteúdo
 *  sem depender da ordem das chaves. */
export function canonicoDelta(valor: any): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor) ?? "null";
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((v) => canonicoDelta(v)).join(",")}]`;
  }
  const chaves = Object.keys(valor)
    .filter((k) => valor[k] !== undefined)
    .sort();
  return `{${chaves
    .map((k) => `${JSON.stringify(k)}:${canonicoDelta(valor[k])}`)
    .join(",")}}`;
}

/** Conteúdo igual ignorando o carimbo `_versao`. */
export function mesmoConteudoDelta(a: any, b: any): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const semVersao = (o: any) => {
    const { _versao: _v, ...resto } = o;
    return resto;
  };
  return canonicoDelta(semVersao(a)) === canonicoDelta(semVersao(b));
}

/** Versão guardada num registro (legado sem campo = 0). */
export function versaoDoRegistroDelta(data: any): number {
  const v = data?._versao;
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

// ── Diff ─────────────────────────────────────────────────────────────

/** Uma bolinha alterada + a base (o que a tela viu antes da troca;
 *  null = a bolinha não existia na base da tela). */
export interface AlteracaoPonto {
  ponto: any;
  base: any | null;
}

/** Pontos de `depois` cujo conteúdo difere do de `antes` (por id),
 *  com a base de cada um. Ponto que só existe em `antes` NÃO entra:
 *  troca de situação nunca apaga bolinha. */
export function diffPontos(antes: any[], depois: any[]): AlteracaoPonto[] {
  const porId = new Map<string, any>();
  for (const p of Array.isArray(antes) ? antes : []) {
    if (p && p.id !== undefined && p.id !== null) porId.set(String(p.id), p);
  }
  const saida: AlteracaoPonto[] = [];
  for (const p of Array.isArray(depois) ? depois : []) {
    if (!p || p.id === undefined || p.id === null) continue;
    const base = porId.get(String(p.id)) ?? null;
    if (!base || !mesmoConteudoDelta(base, p)) saida.push({ ponto: p, base });
  }
  return saida;
}

/** Uma entrada de lotesInfo alterada + a base (null = não existia). */
export interface AlteracaoLote {
  chave: string;
  info: any;
  base: any | null;
}

export function diffLotesInfo(
  antes: Record<string, any> | null | undefined,
  depois: Record<string, any> | null | undefined
): AlteracaoLote[] {
  const a = antes || {};
  const d = depois || {};
  const saida: AlteracaoLote[] = [];
  for (const chave of Object.keys(d)) {
    const base = Object.prototype.hasOwnProperty.call(a, chave) ? a[chave] : null;
    if (base === null || !mesmoConteudoDelta(base, d[chave])) {
      saida.push({ chave, info: d[chave], base });
    }
  }
  return saida;
}

// ── Mescla (o lado do servidor e o cache local) ─────────────────────

/** Aplica os pontos alterados sobre a lista atual: quem tem o mesmo
 *  id é substituído, id novo entra no fim, e TODO o resto fica
 *  exatamente como estava. */
export function mesclarPontos(atual: any[], alterados: any[]): any[] {
  const lista = Array.isArray(atual) ? atual : [];
  const mudados = Array.isArray(alterados) ? alterados : [];
  if (!mudados.length) return lista;
  const porId = new Map<string, any>();
  for (const p of mudados) {
    if (p && p.id !== undefined && p.id !== null) porId.set(String(p.id), p);
  }
  const vistos = new Set<string>();
  const saida = lista.map((p) => {
    if (!p || p.id === undefined || p.id === null) return p;
    const novo = porId.get(String(p.id));
    if (novo === undefined) return p;
    vistos.add(String(p.id));
    return novo;
  });
  for (const p of mudados) {
    if (p && p.id !== undefined && p.id !== null && !vistos.has(String(p.id))) {
      saida.push(p);
    }
  }
  return saida;
}

/** Aplica as entradas alteradas sobre o lotesInfo atual: só as chaves
 *  enviadas mudam; as demais ficam como estão. */
export function mesclarLotesInfo(
  atual: Record<string, any> | null | undefined,
  alterados: Record<string, any> | null | undefined
): Record<string, any> {
  return { ...(atual || {}), ...(alterados || {}) };
}

/** O corpo `alterados` da rota /lotes a partir das alterações. */
export function corpoAlteradosLotes(
  alteracoes: AlteracaoLote[]
): Record<string, any> {
  const corpo: Record<string, any> = {};
  for (const a of alteracoes || []) corpo[a.chave] = a.info;
  return corpo;
}

// ── Divergência (a trava da reconciliação) ──────────────────────────

/**
 * Quais alterações NÃO podem ser regravadas sobre o registro atual
 * do servidor: aquelas cuja BASE o servidor não tem mais — outra
 * tela mexeu naquele mesmo lote (ou ele sumiu / já existia outro).
 * Lista vazia = dá pra reconciliar com segurança.
 */
export function divergenciasPontos(
  atualServidor: any[],
  alteracoes: AlteracaoPonto[]
): string[] {
  const porId = new Map<string, any>();
  for (const p of Array.isArray(atualServidor) ? atualServidor : []) {
    if (p && p.id !== undefined && p.id !== null) porId.set(String(p.id), p);
  }
  const divs: string[] = [];
  for (const alt of alteracoes || []) {
    const id = String(alt?.ponto?.id ?? "");
    const doServidor = porId.get(id);
    if (alt.base === null || alt.base === undefined) {
      // A tela criou a bolinha: no servidor ela não pode existir com
      // conteúdo diferente do que a tela está gravando.
      if (doServidor !== undefined && !mesmoConteudoDelta(doServidor, alt.ponto)) {
        divs.push(id);
      }
    } else if (doServidor === undefined || !mesmoConteudoDelta(doServidor, alt.base)) {
      divs.push(id);
    }
  }
  return divs;
}

export function divergenciasLotes(
  atualServidor: Record<string, any> | null | undefined,
  alteracoes: AlteracaoLote[]
): string[] {
  const atual = atualServidor || {};
  const divs: string[] = [];
  for (const alt of alteracoes || []) {
    const tem = Object.prototype.hasOwnProperty.call(atual, alt.chave);
    if (alt.base === null || alt.base === undefined) {
      if (tem && !mesmoConteudoDelta(atual[alt.chave], alt.info)) divs.push(alt.chave);
    } else if (!tem || !mesmoConteudoDelta(atual[alt.chave], alt.base)) {
      divs.push(alt.chave);
    }
  }
  return divs;
}

// ── Reconciliação ────────────────────────────────────────────────────

/** Conflito de versão sinalizado por quem envia (o 409 da trava). */
export class ConflitoDeltaError extends Error {
  versaoAtual?: number | null;
  constructor(versaoAtual?: number | null) {
    super("Conflito de versão no salvamento delta.");
    this.name = "ConflitoDeltaError";
    this.versaoAtual = versaoAtual ?? null;
  }
}

export interface ResultadoSalvamentoDelta {
  /** Versão final do cadastro depois da gravação. */
  versao: number;
  /** Versão em que a gravação vencedora se baseou. */
  versaoBaseUsada: number;
  /** O registro atual do servidor, quando houve reconciliação. */
  registroAtual?: Record<string, any>;
}

/**
 * Salva com reconciliação: tenta com a versão esperada; se o servidor
 * recusar por conflito de versão, busca o registro atual, confere se
 * os lotes DESTE salvamento continuam na base que a tela viu
 * (`divergenciasNoAtual`) e, estando, tenta de novo com a versão
 * atual — sempre pela trava (o envio é CAS: versão errada é recusada
 * de novo, nunca sobrescreve).
 *
 * Divergência de verdade (outra tela mexeu nos mesmos lotes) ou um
 * segundo conflito seguido = ConflitoDeltaError, e quem chama segue o
 * caminho de sempre (aviso + reverter a tela pro servidor).
 */
export async function salvarComReconciliacao(args: {
  versaoEsperada: number;
  tentar: (versao: number) => Promise<number>;
  buscarRegistroAtual: () => Promise<Record<string, any> | null>;
  divergenciasNoAtual: (registro: Record<string, any>) => string[];
}): Promise<ResultadoSalvamentoDelta> {
  try {
    const versao = await args.tentar(args.versaoEsperada);
    return { versao, versaoBaseUsada: args.versaoEsperada };
  } catch (e) {
    if (!(e instanceof ConflitoDeltaError)) throw e;
  }
  const registro = await args.buscarRegistroAtual();
  if (!registro) {
    throw new ConflitoDeltaError(null);
  }
  const divs = args.divergenciasNoAtual(registro);
  if (divs.length) {
    throw new ConflitoDeltaError(versaoDoRegistroDelta(registro));
  }
  const versaoAtual = versaoDoRegistroDelta(registro);
  const versao = await args.tentar(versaoAtual);
  return { versao, versaoBaseUsada: versaoAtual, registroAtual: registro };
}
