/**
 * syncDelta.ts — Corte 3 do egress (23/12/2026), lado do cliente:
 * as impressões (id → md5) da última sincronização e a diferença
 * contra as impressões atuais do servidor.
 *
 * Fluxo: GET /api/sync/versoes devolve as impressões de tudo (poucos
 * KB). Se o hashTotal de uma coleção bate com o guardado, NADA é
 * baixado pra ela. Se não bate, a diferença diz exatamente quais
 * registros baixar (?ids=) e quais sumiram do servidor.
 *
 * As impressões ficam no localStorage (`rumo_sync_fp_v1`): são ~60
 * bytes por registro, ~15 KB no total — trocadas pelos ~2,3 MB que a
 * abertura completa baixava a cada vez.
 */

export type MapaVersoes = Record<string, string>;

export interface ImpressoesSync {
  empreendimentos: MapaVersoes;
  clientes: MapaVersoes;
  vendas: MapaVersoes;
  configHash: string | null;
  /** epoch ms da última sincronização bem-sucedida */
  em: number;
}

const CHAVE_STORAGE = "rumo_sync_fp_v1";

/** Depois deste tempo sem sincronizar, força-se uma baixa completa
 *  (proteção contra qualquer divergência silenciosa das impressões). */
export const IDADE_MAX_IMPRESSOES_MS = 24 * 60 * 60 * 1000;

export function impressoesVazias(): ImpressoesSync {
  return { empreendimentos: {}, clientes: {}, vendas: {}, configHash: null, em: 0 };
}

export function lerImpressoes(): ImpressoesSync {
  try {
    const raw = localStorage.getItem(CHAVE_STORAGE);
    if (!raw) return impressoesVazias();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return impressoesVazias();
    return {
      empreendimentos: parsed.empreendimentos || {},
      clientes: parsed.clientes || {},
      vendas: parsed.vendas || {},
      configHash: parsed.configHash ?? null,
      em: typeof parsed.em === "number" ? parsed.em : 0,
    };
  } catch {
    return impressoesVazias();
  }
}

export function gravarImpressoes(fp: ImpressoesSync): void {
  try {
    localStorage.setItem(CHAVE_STORAGE, JSON.stringify(fp));
  } catch {}
}

export function limparImpressoes(): void {
  try {
    localStorage.removeItem(CHAVE_STORAGE);
  } catch {}
}

export interface DiferencaColecao {
  /** ids novos ou com hash diferente — baixar do servidor */
  baixar: string[];
  /** ids que existiam localmente e sumiram do servidor */
  remover: string[];
}

/** Diferença pura entre as impressões locais e as do servidor. */
export function diferencaColecao(
  local: MapaVersoes,
  remoto: MapaVersoes,
): DiferencaColecao {
  const baixar: string[] = [];
  const remover: string[] = [];
  for (const [id, hash] of Object.entries(remoto)) {
    if (local[id] !== hash) baixar.push(id);
  }
  for (const id of Object.keys(local)) {
    if (!(id in remoto)) remover.push(id);
  }
  return { baixar, remover };
}

/** Atalho: a coleção precisa de algum tráfego além da checagem? */
export function colecaoMudou(local: MapaVersoes, remoto: MapaVersoes): boolean {
  const d = diferencaColecao(local, remoto);
  return d.baixar.length > 0 || d.remover.length > 0;
}
