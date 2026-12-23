// ─────────────────────────────────────────────────────────────────────────────
// Mapas vigentes por empreendimento (ciclo da reserva — 23/12/2026).
//
// O Painel precisa saber, para cada empreendimento, QUANDO chegou a
// versão de mapa oficial vigente (a mais recente que não foi
// substituída): é esse carimbo que decide, junto com a validade da
// reserva, se uma marcação vira "em negociação" ou "liberada" quando o
// mapa novo não traz o lote vendido. A regra de "só o último vale" já
// vive no webhook (aplicarRegraMapaMaisNovo marca os antigos como
// "substituido"); aqui só lemos o resultado.
// ─────────────────────────────────────────────────────────────────────────────

/** Mesma normalização de nome que o Painel usa (normTexto no cliente):
 *  sem acento, minúsculas, não-alfanumérico vira espaço. */
export function normNomeMapa(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface LinhaDocumentoMapa {
  documento: any;
  recebida_em: string;
}

/**
 * Recebe as linhas de documentos (tipo_midia = "documento") ordenadas
 * por recebida_em DECRESCENTE e devolve, por empreendimento
 * normalizado, o ISO da versão vigente (a primeira não-substituída de
 * cada empreendimento). Documento sem empreendimento identificado ou
 * já substituído não entra.
 */
export function ultimoMapaPorEmpreendimento(
  linhas: LinhaDocumentoMapa[]
): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const l of linhas || []) {
    const doc = l?.documento;
    if (!doc || typeof doc !== "object") continue;
    if (String(doc.status || "") === "substituido") continue;
    const emp = typeof doc.empreendimento === "string" ? doc.empreendimento : "";
    const chave = normNomeMapa(emp);
    if (!chave) continue;
    if (saida[chave]) continue; // ordenado desc: a primeira é a vigente
    if (typeof l.recebida_em === "string" && l.recebida_em) {
      saida[chave] = l.recebida_em;
    }
  }
  return saida;
}
