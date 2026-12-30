// ============================================================
// MAPAS QUE CHEGARAM E NÃO FORAM LIDOS (etapa 6, 25/12/2026).
//
// Lê o mapa de verdade mais novo de cada empreendimento, quando ele
// ainda não foi lido (servidor caiu no meio, leitor antigo falhou, tabela
// de preço entrou na frente). Só dos últimos 3 dias; um por vez.
// ============================================================
import { nomeDescartadoComoMapa } from "./mapaBolinhas.js";
import {
  processarMapaVersaoServidor,
  VERSAO_LEITOR_MAPA,
  type DepsProcessarMapa,
  type ResumoLeituraMapaServidor,
} from "./mapaLeituraServidor.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";

export interface LinhaMapa {
  id: string;
  recebida_em: string;
  documento: any;
}

/** Não achar o empreendimento é passageiro (cadastro em dúvida, 26/12/2026):
 *  tenta de novo de 10 em 10 minutos. */
const tentarDeNovo = (d: any, agora: number) =>
  /não encontrado no cadastro/.test(d?.erroLeitura || "") &&
  agora - (+new Date(d.tentadoEm || 0) || 0) >= 10 * 60_000;

/** Puro: qual mapa precisa ser lido agora (o mais antigo na fila).
 *  `ignorarTabelaPreco` é a chave das Configurações (29/12/2026):
 *  desligada, a tabela de preço entra na fila como mapa. */
export function escolherMapaPendente(linhas: LinhaMapa[], agora = Date.now(), ignorarTabelaPreco = true): LinhaMapa | null {
  const maisNovo = new Map<string, LinhaMapa>();
  for (const l of linhas) {
    const d = l.documento;
    if (!d?.empreendimento || nomeDescartadoComoMapa(d.nomeArquivo, ignorarTabelaPreco)) continue;
    const k = normalizarTexto(d.empreendimento);
    const atual = maisNovo.get(k);
    if (!atual || new Date(l.recebida_em) > new Date(atual.recebida_em)) maisNovo.set(k, l);
  }
  const fila = [...maisNovo.values()].filter(
    (l) =>
      l.documento.arquivoSalvo === true &&
      l.documento.storagePath &&
      // Lido ou já recusado por ESTE leitor: não insiste.
      (Number(l.documento.leitorVersao || 0) < VERSAO_LEITOR_MAPA || tentarDeNovo(l.documento, agora))
  );
  fila.sort((a, b) => +new Date(a.recebida_em) - +new Date(b.recebida_em));
  return fila[0] || null;
}

export async function lerMapaPendente(
  supabase: any,
  userId: string,
  deps: DepsProcessarMapa = {},
  /** Grupos com "Ler mapas em PDF" desligado. */
  gruposFora: string[] = []
): Promise<(ResumoLeituraMapaServidor & { linhaId: string }) | null> {
  const agora = deps.agora ? deps.agora() : new Date();
  const { data, error } = await supabase
    .from("mon_mensagens")
    .select("id, recebida_em, documento")
    .eq("user_id", userId)
    .eq("tipo_midia", "documento")
    .gte("recebida_em", new Date(agora.getTime() - 72 * 3600_000).toISOString())
    .order("recebida_em", { ascending: false })
    .limit(200);
  if (error || !Array.isArray(data)) return null;
  const alvo = escolherMapaPendente((data as LinhaMapa[]).filter((l) => !gruposFora.some((g) => l.id.startsWith(`${g}:`))), agora.getTime(), deps.ignorarTabelaPreco !== false);
  if (!alvo) return null;
  const r = await processarMapaVersaoServidor(supabase, userId, alvo.id, {
    ...deps,
    ignorarSubstituido: true,
  });
  return { ...r, linhaId: alvo.id };
}
