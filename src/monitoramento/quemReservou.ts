import { reservaDoPainel } from "../../server/mapaReservas";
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
//
// Ajuste de 28/12/2026 (ele pediu o nome TAMBÉM nas reservas dele):
//  - A reserva pode ter sido REPOSTA no histórico por uma entrada
//    sem autor (ex.: "reserva do corretor X reposta conforme
//    Monitoramento", usuario null) DEPOIS da entrada que tem o nome.
//    A varredura anda pela reserva atual inteira (a sequência de
//    "para reservado" sem uma liberação no meio) e usa o primeiro
//    nome que aparece nela — sem buscar nome de reserva anterior.
//  - A troca manual grava o E-MAIL do usuário logado como `usuario`.
//    E-mail não é nome: quando a tela passa o resolvedor (e-mail →
//    nome do cadastro de usuários), o nome sai dele; sem resolução,
//    o e-mail é tratado como "sem nome", nunca exibido como nome.
//  - Se o histórico tem a reserva mas nenhum nome, a camada do
//    Monitoramento (fonte 3) passa a ser consultada também — antes a
//    função devolvia o "sem nome" sem chegar nela.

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

/** Nome aproveitável de um rótulo `usuario` gravado no histórico:
 *  texto comum vale como está; e-mail só vale se o resolvedor da
 *  tela (cadastro de usuários do sistema) devolver o nome dele. */
function nomeDoRotulo(
  rotulo: unknown,
  resolverNome?: (rotulo: string) => string | null
): string | null {
  const r = String(rotulo ?? "").trim();
  if (!r) return null;
  if (r.includes("@")) {
    const resolvido = resolverNome?.(r);
    return resolvido?.trim() ? resolvido.trim() : null;
  }
  return r;
}

interface Candidato {
  nome: string | null;
  clienteNome: string | null;
  data: string | null;
  origem: string | null;
}

/**
 * Varre um histórico (da bolinha ou da ficha) atrás da reserva ATUAL:
 * anda de trás pra frente pelas trocas de status; a reserva atual é a
 * sequência de entradas "para reservado" sem nenhuma troca pra outro
 * status no meio. Devolve o candidato com data/origem/cliente da
 * entrada mais recente e o primeiro nome resolvível da sequência
 * (a entrada mais recente pode ser uma reposta sem autor).
 * Entradas que não são troca de status (anotações) são puladas sem
 * encerrar a sequência.
 */
function candidatoDoHistorico(
  hist: any[],
  campoStatus: (h: any) => unknown,
  resolverNome?: (rotulo: string) => string | null
): Candidato | null {
  let base: any = null;
  let nome: string | null = null;
  let clienteNome: string | null = null;
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    if (!h) continue;
    const para = campoStatus(h);
    if (para === undefined || para === null || para === "") continue;
    if (!ehReservado(para)) {
      // Uma troca pra outro status encerra a reserva atual: o que
      // veio antes dela é de um ciclo anterior e não vale.
      if (base) break;
      continue;
    }
    if (!base) base = h;
    if (!nome) nome = nomeDoRotulo(h.usuario, resolverNome);
    if (!clienteNome && h.clienteNome) clienteNome = h.clienteNome;
    if (nome && clienteNome) break;
  }
  if (!base) return null;
  return {
    nome: nome || nomeDoRotulo(base.usuario, resolverNome),
    clienteNome: clienteNome || base.clienteNome || null,
    data: base.data || null,
    origem: base.origem || null,
  };
}

/**
 * Procura quem fez a reserva ATUAL do lote. Devolve null quando o
 * lote não está reservado ou quando não há nenhum registro da
 * reserva (a tela cai pra mensagem genérica de sempre).
 */
export function quemReservou(
  ponto: any,
  info?: any,
  nomeMonitoramento?: string | null,
  resolverNome?: (rotulo: string) => string | null
): QuemReservou | null {
  if (!ehReservado(ponto?.status) && !ehReservado(info?.status)) return null;

  // 0) A escolha do painel ("Quem reservou?") manda.
  const painel = reservaDoPainel(ponto);
  if (painel) return { nome: painel.origem === "site" ? "Cliente do site" : painel.dono || null, clienteNome: null, data: painel.em, origem: painel.origem === "site" ? "site" : null };

  const candidatos: Candidato[] = [];

  // 1) Histórico da bolinha.
  const daBolinha = candidatoDoHistorico(
    Array.isArray(ponto?.historico) ? ponto.historico : [],
    (h) => h.para ?? h.novoStatus,
    resolverNome
  );
  if (daBolinha) candidatos.push(daBolinha);

  // 2) historicoStatus da ficha do lote (lotesInfo).
  const daFicha = candidatoDoHistorico(
    Array.isArray(info?.historicoStatus) ? info.historicoStatus : [],
    (h) => h.novoStatus,
    resolverNome
  );
  if (daFicha) candidatos.push(daFicha);

  // 3) Reserva vencida guardada na bolinha / camada do Monitoramento.
  if (ponto?.reservaVencida?.corretor) {
    candidatos.push({
      nome: nomeDoRotulo(ponto.reservaVencida.corretor, resolverNome),
      clienteNome: null,
      data: ponto.reservaVencida.data || null,
      origem: "monitoramento",
    });
  }
  if (nomeMonitoramento) {
    candidatos.push({
      nome: nomeDoRotulo(nomeMonitoramento, resolverNome),
      clienteNome: null,
      data: null,
      origem: "monitoramento",
    });
  }

  if (!candidatos.length) return null;
  // O primeiro COM nome vence; sem nome em fonte nenhuma, vale o
  // primeiro candidato (data/origem do registro mais direto).
  return candidatos.find((c) => c.nome) || candidatos[0];
}
