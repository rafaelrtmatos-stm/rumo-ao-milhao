// ─────────────────────────────────────────────────────────────────────────────
// TRADUÇÃO DE CHAVES DO PAES — numeração ANTIGA (sistema) → IMPRESSA (arte)
//
// As marcações gravadas nos grupos ANTES da renumeração de
// 23/12/2026 (22:07 local) trazem quadra/lote na numeração antiga
// do sistema. O cadastro foi renumerado pros números IMPRESSOS da
// planta (decisão do Rafael, 23/12 22:03) e, em seguida, os topos
// das colunas de Q8/Q9/Q10/Q11 foram alinhados à ARTE do mapa de
// vendas (decisão dele: "a gente está vendendo por essa").
//
// Sem traduzir, todo cruzamento marcação × cadastro (status do
// lote, confirmação, ciclo da reserva, divergência) lê o lote
// ERRADO — foi um dos dois motivos do ranking do Painel divergir
// da reconciliação na auditoria de 24/12/2026.
//
// A tabela abaixo é a composição mecânica das duas etapas:
//   1. renumeração sistema → impresso
//      (proactivity/renumeracao-impressa-23dez/mapeamento.json,
//      447 chaves conferidas contra a camada de texto da planta);
//   2. correções da arte aplicadas depois pela frente do Geo
//      (Q9: 22→13, 21→14 · Q8: 21→13, 22→14 · Q10: 23→14, 24→15 ·
//      Q11: 23→14, 24→15 — rótulos PÓS-renumeração).
// Só entram as chaves em que antiga ≠ atual (110); o resto é
// identidade. Vale SÓ pro Paes (a marcação nomeia "PAES DE
// CARVALHO"; o cadastro atual é o registro da 2ª etapa) e SÓ pra
// marcações recebidas ANTES do corte da renumeração — marcação
// nova já nasce na numeração impressa, que é a que os corretores
// leem no mapa de vendas.
// ─────────────────────────────────────────────────────────────────────────────

/** Instante (UTC) em que a renumeração pros impressos foi
 *  aplicada no cadastro: 23/12/2026 22:07 America/Santarem. */
export const CORTE_RENUMERACAO_PAES_MS = Date.parse("2026-12-24T01:07:00.000Z");

/** "quadra-lote" ANTIGO → "quadra-lote" ATUAL (só as que mudam). */
export const TRADUCAO_CHAVES_PAES: Record<string, string> = {
  "8-13": "8-15",
  "8-14": "8-16",
  "8-15": "8-17",
  "8-16": "8-18",
  "8-17": "8-19",
  "8-18": "8-20",
  "8-19": "8-13",
  "8-20": "8-14",
  "9-13": "9-15",
  "9-14": "9-16",
  "9-15": "9-17",
  "9-16": "9-18",
  "9-17": "9-19",
  "9-18": "9-20",
  "9-19": "9-14",
  "9-20": "9-13",
  "10-14": "10-16",
  "10-15": "10-17",
  "10-16": "10-18",
  "10-17": "10-19",
  "10-18": "10-20",
  "10-19": "10-21",
  "10-20": "10-22",
  "10-21": "10-14",
  "10-22": "10-15",
  "11-1": "11-7",
  "11-2": "11-8",
  "11-3": "11-9",
  "11-4": "11-10",
  "11-5": "11-11",
  "11-6": "11-12",
  "11-7": "11-13",
  "11-8": "11-16",
  "11-9": "11-17",
  "11-10": "11-18",
  "11-11": "11-19",
  "11-12": "11-20",
  "11-13": "11-21",
  "11-14": "11-22",
  "11-15": "11-14",
  "11-16": "11-15",
  "12-1": "12-8",
  "12-2": "12-9",
  "12-3": "12-10",
  "12-4": "12-11",
  "12-5": "12-12",
  "12-6": "12-13",
  "12-7": "12-14",
  "12-8": "12-15",
  "12-9": "12-16",
  "12-10": "12-17",
  "12-11": "12-18",
  "12-12": "12-19",
  "12-13": "12-20",
  "12-14": "12-21",
  "13-15": "13-17",
  "14-15": "14-17",
  "14-16": "14-18",
  "14-17": "14-19",
  "14-18": "14-20",
  "14-19": "14-21",
  "14-20": "14-22",
  "14-21": "14-23",
  "14-22": "14-24",
  "14-23": "14-25",
  "14-24": "14-26",
  "15-15": "15-17",
  "15-16": "15-18",
  "15-17": "15-19",
  "15-18": "15-20",
  "15-19": "15-21",
  "15-20": "15-22",
  "15-21": "15-23",
  "15-22": "15-24",
  "15-23": "15-25",
  "15-24": "15-26",
  "16-16": "16-18",
  "16-17": "16-19",
  "16-18": "16-20",
  "16-19": "16-21",
  "16-20": "16-22",
  "16-21": "16-23",
  "16-22": "16-24",
  "16-23": "16-25",
  "16-24": "16-26",
  "16-25": "16-27",
  "16-26": "16-28",
  "17-16": "17-18",
  "17-17": "17-19",
  "17-18": "17-20",
  "17-19": "17-21",
  "17-20": "17-22",
  "17-21": "17-23",
  "17-22": "17-24",
  "17-23": "17-25",
  "17-24": "17-26",
  "17-25": "17-27",
  "17-26": "17-28",
  "36-1": "36-8",
  "36-2": "36-9",
  "36-3": "36-10",
  "36-4": "36-11",
  "36-5": "36-12",
  "36-6": "36-13",
  "36-7": "36-14",
  "36-8": "36-15",
  "36-9": "36-16",
  "36-10": "36-17",
  "36-11": "36-18",
  "36-12": "36-19",
};

/** Normalização simples de nome de empreendimento (sem acento,
 *  minúscula) — local pra este módulo não depender do motor. */
function normEmp(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** A marcação é do Paes e anterior à renumeração? */
export function marcacaoPaesPreRenumeracao(
  empreendimento: string,
  dataHoraIso: string
): boolean {
  if (!normEmp(empreendimento).startsWith("paes de carvalho")) return false;
  const ms = new Date(dataHoraIso).getTime();
  return Number.isFinite(ms) && ms < CORTE_RENUMERACAO_PAES_MS;
}

/**
 * Traduz (quadra, lote) de uma marcação do Paes pré-renumeração
 * pra numeração atual do cadastro. Fora do escopo (outro
 * empreendimento, marcação nova, chave sem troca) devolve os
 * valores intactos.
 */
export function traduzirChavePaes(
  empreendimento: string,
  quadra: string,
  lote: string,
  dataHoraIso: string
): { quadra: string; lote: string; chave: string } {
  const chave = `${quadra}-${lote}`;
  if (!marcacaoPaesPreRenumeracao(empreendimento, dataHoraIso)) {
    return { quadra, lote, chave };
  }
  const nova = TRADUCAO_CHAVES_PAES[chave];
  if (!nova) return { quadra, lote, chave };
  const corte = nova.indexOf("-");
  return {
    quadra: nova.slice(0, corte),
    lote: nova.slice(corte + 1),
    chave: nova,
  };
}
