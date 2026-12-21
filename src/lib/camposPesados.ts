/**
 * camposPesados.ts — campos de imagem em base64 do empreendimento.
 *
 * Desde 21/12/2026 a LISTA de empreendimentos da API não carrega mais
 * estes campos (só a marca `temMapaImagem`): eles pesavam 3,55 MB da
 * carga de 5,83 MB e só são usados quando o mapa daquele empreendimento
 * é aberto — aí o app busca sob demanda (dbService.carregarMapaEmpreendimento)
 * e mescla no cache local.
 *
 * Esta preservação é o outro lado da regra: quando uma carga nova da API
 * (lista leve) encontra um registro local que JÁ tem a imagem baixada, a
 * imagem local é mantida — senão a atualização em segundo plano apagaria
 * do aparelho a imagem que acabou de ser buscada sob demanda.
 */
import type { Empreendimento } from "../types";

export const CAMPOS_IMAGEM_DEV = [
  "mapaImagemBase64",
  "mapaImagemLeveBase64",
  "mapaImagemMedResBase64",
  "mapaImagemHighResBase64",
  "mapaPdfOriginalBase64",
  "mapaOriginalBackup",
] as const;

/** Para cada item novo, copia do registro local de mesmo id os campos de
 *  imagem que o item novo não traz e o local tem. Itens sem correspondente
 *  local (ou sem nada a preservar) voltam como vieram — mesma referência. */
export function preservarImagensLocais(
  novos: Empreendimento[],
  locais: Empreendimento[],
): Empreendimento[] {
  if (!Array.isArray(novos) || !Array.isArray(locais) || locais.length === 0) return novos;
  const porId = new Map(locais.map((d) => [d.id, d]));
  return novos.map((novo) => {
    const local = porId.get(novo.id);
    if (!local) return novo;
    let saida: Empreendimento | null = null;
    for (const campo of CAMPOS_IMAGEM_DEV) {
      const valorLocal = (local as any)[campo];
      if (!(novo as any)[campo] && valorLocal) {
        if (!saida) saida = { ...novo };
        (saida as any)[campo] = valorLocal;
      }
    }
    return saida ?? novo;
  });
}
