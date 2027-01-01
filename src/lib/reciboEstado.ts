// ─────────────────────────────────────────────────────────────────────────────
// Estado do recibo de uma venda — RECIBO EM DOIS ESTADOS (01/01/2027,
// pedido do Rafael).
//
// O problema (print dele, 01/01/2027): o recibo já nascia dizendo
// "Pagamento recebido" (faixa verde + selo verde) mesmo quando o
// cliente AINDA NÃO PAGOU — ex.: vai pagar em espécie depois. O
// cliente ficava com um "comprovante" de um pagamento que não fez.
//
// O desenho:
//  - Recibo que nasce DEPOIS desta frente é marcado no nascimento
//    (reciboDoisEstados = true, gravado junto com a reserva do
//    número do recibo) e nasce AGUARDANDO: a folha sai "Aguardando
//    pagamento" em âmbar, sem o selo verde, sem o carimbo PAGO e
//    sem a assinatura, com o aviso de que só vale como comprovante
//    após a confirmação do pagamento.
//  - Confirmar o pagamento é o reciboCarimboPago de sempre: a folha
//    (o MESMO recibo, com o MESMO número) vira a de hoje —
//    "Pagamento recebido" verde, carimbo PAGO no meio e assinatura.
//    Desmarcar volta pra aguardando (recibo novo) ou pro render
//    antigo (recibo legado).
//  - Recibo ANTIGO (sem a marca de nascimento) NÃO muda: segue
//    renderizando exatamente como sempre renderizou.
//
// A verdade mora em dois campos da venda:
//   reciboCarimboPago  — pagamento confirmado (carimbo + assinatura)
//   reciboDoisEstados  — o recibo nasceu no fluxo de dois estados
// e o estado exibido é DERIVADO deles por esta função única — o
// modal do recibo (ReciboModalPadrao) e o Histórico de Vendas leem
// daqui, pra nunca divergirem.
// ─────────────────────────────────────────────────────────────────────────────

export type EstadoRecibo = "pago" | "aguardando" | "legado";

export interface CamposEstadoRecibo {
  reciboCarimboPago?: boolean;
  reciboDoisEstados?: boolean;
  numeroRecibo?: string;
}

export function estadoDoRecibo(v: CamposEstadoRecibo): EstadoRecibo {
  if (v.reciboCarimboPago) return "pago";
  if (v.reciboDoisEstados) return "aguardando";
  return "legado";
}

// Rótulo do recibo no Histórico de Vendas: null quando a venda
// ainda não tem recibo (sem número, nada a mostrar). Recibo legado
// conta como PAGO no rótulo — foi emitido como recebido, como
// sempre foi; só o recibo novo não confirmado é "aguardando".
export function rotuloReciboLista(v: CamposEstadoRecibo): string | null {
  const numero = (v.numeroRecibo || "").trim();
  if (!numero) return null;
  return estadoDoRecibo(v) === "aguardando"
    ? `Recibo nº ${numero} · Aguardando pagamento`
    : `Recibo nº ${numero} · Pago`;
}
