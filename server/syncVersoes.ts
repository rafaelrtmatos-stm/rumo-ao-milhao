/**
 * syncVersoes.ts — Corte 3 do egress (23/12/2026): checagem leve de
 * versão antes de baixar qualquer coleção.
 *
 * O problema: a cada abertura, o app baixava empreendimentos + clientes
 * + vendas INTEIROS de novo (atualização em segundo plano do dbService
 * e pullFromServer do syncService), mesmo sem nada ter mudado. A rota
 * GET /api/sync/versoes devolve só as IMPRESSÕES de cada registro —
 * id + md5 do JSON, calculados pelo próprio Postgres (o dado pesado
 * não sai do banco; saem ~60 bytes por registro). O cliente compara
 * com as impressões que guardou da última sincronização e baixa, pela
 * rota de lista com ?ids=, SÓ os registros alterados.
 */
import { createHash } from "crypto";

export interface MapaVersoes {
  /** quantidade de registros da coleção */
  total: number;
  /** md5 do conjunto ordenado "id:hash" — muda se qualquer registro mudar */
  hashTotal: string;
  /** id → md5 do JSON daquele registro */
  itens: Record<string, string>;
}

/** Monta o mapa de versões a partir das linhas (id, hash) do banco. */
export function montarMapaVersoes(linhas: Array<{ id: string; hash: string }>): MapaVersoes {
  const itens: Record<string, string> = {};
  for (const l of linhas) {
    if (l && typeof l.id === "string" && typeof l.hash === "string") itens[l.id] = l.hash;
  }
  const ordenado = Object.keys(itens)
    .sort()
    .map((id) => `${id}:${itens[id]}`)
    .join("\n");
  const hashTotal = createHash("md5").update(ordenado).digest("hex");
  return { total: Object.keys(itens).length, hashTotal, itens };
}

export interface VersoesColecoes {
  empreendimentos: MapaVersoes;
  clientes: MapaVersoes;
  vendas: MapaVersoes;
  /** md5 do JSON da config compartilhada (linha única) */
  configHash: string | null;
}
