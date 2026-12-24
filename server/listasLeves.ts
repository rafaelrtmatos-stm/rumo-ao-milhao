/**
 * listasLeves.ts — listas sem o peso que nenhuma tela de lista exibe.
 *
 * Correção do "app travoso" (21/12/2026): a cada abertura, a cada retorno
 * ao app (visibilitychange) e a cada evento 'online', o cliente baixava e
 * processava a carga COMPLETA — 5,83 MB de empreendimentos + 2,04 MB de
 * clientes (medido em produção). Desse total, ~5,5 MB não aparecem em
 * nenhuma lista:
 *  - 3,55 MB de imagens de mapa em base64 (mapaImagemBase64 & cia.) de 3
 *    empreendimentos — a imagem só é usada quando AQUELE mapa é aberto;
 *  - 2,0 MB do campo `fotos` de UMA cliente — campo que o app não lê em
 *    tela nenhuma (conferido no código-fonte inteiro).
 *
 * Regra: as respostas de LISTA não carregam esses campos. O dado continua
 * intacto no banco e é servido sob demanda (GET /api/empreendimentos/:id/mapa
 * e GET /api/clientes/:id, que não mudam). Os POSTs em lote PRESERVAM o
 * campo pesado do registro atual quando o item recebido não o traz —
 * mesma regra que o PUT /api/empreendimentos/:id já aplicava — pra um
 * salvamento a partir de uma lista leve nunca apagar imagem/foto salva.
 */

export const CAMPOS_IMAGEM_DEV = [
  "mapaImagemBase64",
  "mapaImagemLeveBase64",
  "mapaImagemMedResBase64",
  "mapaImagemHighResBase64",
  "mapaPdfOriginalBase64",
  "mapaOriginalBackup",
] as const;

export const CAMPOS_PESADOS_CLIENTE = ["fotos"] as const;

function temValor(v: unknown): boolean {
  return v !== undefined && v !== null && v !== "";
}

/** Item de empreendimento pronto pra LISTA: sem os campos de imagem em
 *  base64; ganha `temMapaImagem: true` quando o registro tem imagem
 *  guardada (o cliente busca sob demanda ao abrir aquele mapa). */
export function empreendimentoParaLista<T extends Record<string, any>>(item: T): T {
  if (!item || typeof item !== "object") return item;
  const temMapaImagem = CAMPOS_IMAGEM_DEV.some((c) => temValor((item as any)[c]));
  if (!temMapaImagem) return item;
  const copia: Record<string, any> = { ...item, temMapaImagem: true };
  for (const c of CAMPOS_IMAGEM_DEV) delete copia[c];
  return copia as T;
}

/** Só os campos de imagem de um empreendimento (resposta do
 *  GET /api/empreendimentos/:id/mapa). Chave ausente = campo vazio. */
export function camposImagemDoEmpreendimento(
  item: Record<string, any> | null | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!item || typeof item !== "object") return out;
  for (const c of CAMPOS_IMAGEM_DEV) {
    if (temValor(item[c])) out[c] = item[c];
  }
  return out;
}

/** Item de cliente pronto pra LISTA: sem `fotos` (o app não lê esse campo
 *  em nenhuma tela; ele segue no banco e no GET individual).
 *  Desde o Corte 2 (23/12/2026) o campo guarda REFERÊNCIAS pro bucket
 *  privado `documentos` ("storage:documentos/...") em vez de base64 —
 *  ver server/fotosCliente.ts. A lista continua sem o campo: documento
 *  só se abre pelo GET individual autenticado, com URL assinada. */
export function clienteParaLista<T extends Record<string, any>>(item: T): T {
  if (!item || typeof item !== "object") return item;
  if (!("fotos" in item)) return item;
  const copia: Record<string, any> = { ...item };
  delete copia.fotos;
  return copia as T;
}

/** Preservação pros POSTs em lote: se o item recebido NÃO traz um campo
 *  pesado e o registro atual TEM, mantém o do registro atual. Sem registro
 *  atual ou sem campo pesado nos dois, devolve o item como veio. */
export function preservarCamposPesados<T extends Record<string, any>>(
  novo: T,
  atual: Record<string, any> | null | undefined,
  campos: readonly string[],
): T {
  if (!novo || typeof novo !== "object" || !atual || typeof atual !== "object") return novo;
  let saida: Record<string, any> | null = null;
  for (const c of campos) {
    if (!temValor((novo as any)[c]) && temValor(atual[c])) {
      if (!saida) saida = { ...novo };
      saida[c] = atual[c];
    }
  }
  return (saida ?? novo) as T;
}
