// Quem reservou a bolinha (pedido do Rafael, 27/12/2026): ao tocar
// numa bolinha RESERVADA no mapa, o pop-up mostra primeiro o nome de
// quem reservou — e só depois as opções de mudar o status.
//
// De onde sai o nome (fontes que a própria tela do mapa já tem):
//  1. histórico da bolinha (mapaPontos[].historico): toda troca de
//     status grava { tipo: "alteracao_status", para, usuario, data,
//     origem } — a descida do Monitoramento grava o nome do corretor
//     (e o cliente, quando a marcação tem), a troca manual grava o
//     usuário logado e a leitura do mapa grava "Monitoramento (mapa
//     do grupo)".
//  2. historicoStatus da ficha do lote (lotesInfo): mesmo carimbo,
//     com usuario/clienteNome/data/origem.
//  3. reservaVencida guardada na bolinha (corretor da reserva antiga)
//     ou o nome vindo da camada do Monitoramento, quando a tela tem.
// Reserva antiga sem autor: devolve o que houver (data/origem) com
// nome null — a tela mostra a reserva sem inventar nome.

export interface QuemReservou {
  /** Nome de quem reservou (corretor/usuário), ou null se não houver. */
  nome: string | null;
  /** Cliente vinculado à reserva, quando a marcação registrou. */
  clienteNome: string | null;
  /** ISO de quando a reserva foi feita. */
  data: string | null;
  /** Origem do registro: monitoramento, mapa, manual etc. */
  origem: string | null;
}

const norm = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const ehReservado = (v: unknown) => norm(v) === "reservado";

/**
 * Procura quem fez a reserva ATUAL do lote. Devolve null quando o
 * lote não está reservado ou quando não há nenhum registro da
 * reserva (a tela cai pra mensagem genérica de sempre).
 */
export function quemReservou(
  ponto: any,
  info?: any,
  nomeMonitoramento?: string | null
): QuemReservou | null {
  if (!ehReservado(ponto?.status) && !ehReservado(info?.status)) return null;

  // 1) Histórico da bolinha — a última entrada que virou "reservado".
  const hist = Array.isArray(ponto?.historico) ? ponto.historico : [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (h && ehReservado(h.para ?? h.novoStatus)) {
      return {
        nome: h.usuario || null,
        clienteNome: h.clienteNome || null,
        data: h.data || null,
        origem: h.origem || null,
      };
    }
  }

  // 2) historicoStatus da ficha do lote (lotesInfo).
  const histInfo = Array.isArray(info?.historicoStatus)
    ? info.historicoStatus
    : [];
  for (let i = histInfo.length - 1; i >= 0; i--) {
    const h = histInfo[i];
    if (h && ehReservado(h.novoStatus)) {
      return {
        nome: h.usuario || null,
        clienteNome: h.clienteNome || null,
        data: h.data || null,
        origem: h.origem || null,
      };
    }
  }

  // 3) Reserva vencida guardada na bolinha / camada do Monitoramento.
  if (ponto?.reservaVencida?.corretor) {
    return {
      nome: ponto.reservaVencida.corretor,
      clienteNome: null,
      data: ponto.reservaVencida.data || null,
      origem: "monitoramento",
    };
  }
  if (nomeMonitoramento) {
    return {
      nome: nomeMonitoramento,
      clienteNome: null,
      data: null,
      origem: "monitoramento",
    };
  }

  return null;
}
