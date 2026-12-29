// Citação clicável e mensagem apagada na CONVERSA COMUM da aba
// WhatsApp (28/12/2026, pedido do Rafael — os dois copiando o
// WhatsApp de verdade):
//
// 1. APAGADA NA CONVERSA = JEITO DO WHATSAPP: a bolha continua no
//    lugar, no histórico, só com o aviso — "Você apagou esta
//    mensagem" (quando foi ele) ou "Esta mensagem foi apagada"
//    (quando foi outra pessoa). O conteúdo NÃO aparece na conversa.
//    (A apresentação opaca com o conteúdo preservado é a das
//    LISTAS do Monitoramento — superfície separada, não é aqui.)
//
// 2. CITADA CLICÁVEL: tocar na miniatura da mensagem citada dentro
//    da bolha da resposta leva até a mensagem original (rolagem +
//    destaque momentâneo, pelo mecanismo de destaque que a aba já
//    usa). Sem alvo conhecido, a miniatura não é clicável.

/** ID da mensagem original citada por esta resposta, ou null. */
export function alvoDaCitacao(msg: {
  citadaId?: string;
  citada?: { id?: string } | null;
}): string | null {
  return msg.citadaId || msg.citada?.id || null;
}

/** Aviso da bolha apagada, igual ao WhatsApp. */
export function textoApagada(deMim: boolean): string {
  return deMim ? "Você apagou esta mensagem" : "Esta mensagem foi apagada";
}

/** A original está entre as mensagens carregadas da conversa? */
export function citacaoCarregada(
  mensagens: Array<{ id: string }>,
  alvoId: string
): boolean {
  return mensagens.some((m) => m.id === alvoId);
}

/** Aviso quando a original é antiga demais pra estar carregada. */
export const AVISO_CITADA_ANTIGA =
  "Essa mensagem é antiga e não está carregada nesta conversa.";
