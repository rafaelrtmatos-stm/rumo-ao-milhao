// ─────────────────────────────────────────────────────────────────────────────
// CICLO DE VIDA DA RESERVA — camada do Painel (regra do Rafael,
// 23/12/2026 16:20). Funções puras, testáveis (reservas.test.ts);
// o Painel só injeta os fatos e desenha o resultado.
//
// A regra, com o relógio correndo do horário da marcação no grupo e
// o prazo = duração de reserva CONFIGURADA no sistema (o Painel usa
// config.prazoReservaHoras, padrão 24h):
//
//   - lote VENDIDO no mapa oficial atual → CONFIRMADA (a reserva
//     cumpriu o papel; a venda é o que vale);
//   - liberação registrada pelo admin depois da marcação, ou venda
//     marcada no grupo depois dela → LIBERADA / CONFIRMADA (sai das
//     correndo pelo caminho que o Painel já tinha);
//   - chegou MAPA ATUALIZADO depois da marcação e o lote NÃO está
//     vendido nele:
//       · ainda dentro do prazo → EM NEGOCIAÇÃO (interrogação:
//         "Em negociação — consultar o corretor"); a reserva segue
//         viva até o prazo acabar;
//       · prazo acabado → LIBERADA (a reserva cai pela regra do
//         prazo e o lote volta a disponível);
//   - SEM mapa atualizado posterior: dentro do prazo → ATIVA;
//     prazo acabado → VENCIDA (a confirmar — decisão humana, não
//     libera sozinha).
//
// É o mesmo ciclo do motor (cruzarComMapa / avaliarLoteLivre), na
// granularidade que o Painel enxerga: o "mapa atual" dele é o
// cadastro ao vivo e o "mapa atualizado chegou" é a data da versão
// de mapa mais recente do empreendimento (mon_mensagens.documento,
// via GET /monitoramento/painel → ultimoMapaPorEmpreendimento).
// ─────────────────────────────────────────────────────────────────────────────

export type EstadoReservaCiclo =
  | "ativa"
  | "em_negociacao"
  | "liberada"
  | "vencida"
  | "confirmada";

/** Rótulo exato do estado "em negociação" (o mesmo do motor). */
export const ROTULO_EM_NEGOCIACAO_RESERVA = "Em negociação — consultar o corretor";

export interface FatosReservaCiclo {
  /** Quando a reserva foi colocada (marcação no grupo ou manual). */
  criadaEmMs: number;
  /** Quando o prazo dela acaba (criadaEm + duração configurada). */
  expiraEmMs: number;
  /** Agora (ms) — injetado pra teste. */
  agoraMs: number;
  /** Status do lote no mapa oficial atual ("vendido" confirma). */
  statusMapa?: string | null;
  /** Quando a versão de mapa mais recente do empreendimento chegou
   *  (ms); null/undefined = sem registro de mapa. */
  ultimoMapaEmMs?: number | null;
  /** Admin registrou a liberação deste lote depois da marcação. */
  liberadaManualmente?: boolean;
  /** Uma VENDA do mesmo lote foi marcada no grupo depois da reserva. */
  vendaDepois?: boolean;
}

/** O mapa é de um dia de calendário POSTERIOR ao dia da marcação?
 *  (Exceção do Rafael, 23/12/2026 ~16:39 — a confirmação pelo mapa
 *  só vale a partir da atualização do dia seguinte.) */
export function mapaDeDiaPosteriorMs(marcacaoMs: number, mapaMs: number): boolean {
  // Dia de Santarém (UTC-3), não o do servidor: na nuvem o "dia seguinte"
  // começava às 21h.
  const dia = (ms: number) => Math.floor((ms - 3 * 3600_000) / 86_400_000);
  const diaA = dia(marcacaoMs);
  const diaB = dia(mapaMs);
  return diaB > diaA;
}

export function classificarReservaCiclo(f: FatosReservaCiclo): EstadoReservaCiclo {
  // EXCEÇÃO (23/12/2026 ~16:39): lote vermelho num mapa do MESMO
  // dia da marcação ainda NÃO confirma — a marcação de hoje fica
  // amarela hoje. Só confirma o vermelho de mapa de dia posterior
  // (ou o retrato sem versão de mapa datada, que vale como sempre).
  // Com o mapa do mesmo dia, o caso cai no ciclo normal abaixo:
  // mapa posterior no tempo → em negociação/liberada pelo prazo.
  const confirmaPeloMapa =
    f.statusMapa === "vendido" &&
    (f.ultimoMapaEmMs == null ||
      mapaDeDiaPosteriorMs(f.criadaEmMs, f.ultimoMapaEmMs));
  if (confirmaPeloMapa) return "confirmada";
  if (f.liberadaManualmente) return "liberada";
  if (f.vendaDepois) return "confirmada";
  const mapaPosterior =
    f.ultimoMapaEmMs != null && f.ultimoMapaEmMs > f.criadaEmMs;
  const expirada = f.agoraMs > f.expiraEmMs;
  if (mapaPosterior) {
    return expirada ? "liberada" : "em_negociacao";
  }
  return expirada ? "vencida" : "ativa";
}

/** Reserva ainda "correndo" (segura o lote de alguma forma). */
export function reservaCorrendo(e: EstadoReservaCiclo): boolean {
  return e === "ativa" || e === "em_negociacao" || e === "vencida";
}

/** Estados ENCERRADOS do ciclo gravado em mon_marcacoes (a linha
 *  nasce "aguardando_confirmacao" e a leitura de mapas do
 *  servidor transiciona pra confirmada/em_negociacao/liberada;
 *  cancelada/corrigida vêm da sincronização de apagada/editada).
 *  Quem está num estado encerrado NÃO está mais aguardando —
 *  a Classificação do Painel usa isto (auditoria 24/12/2026):
 *  o "aguardando mapa" sai do estado do ciclo, não de uma
 *  fórmula paralela no cliente. Sem estado gravado (undefined),
 *  nada está encerrado. */
export function estadoCicloTerminal(estado?: string | null): boolean {
  return (
    estado === "confirmada" ||
    estado === "liberada" ||
    estado === "cancelada" ||
    estado === "corrigida"
  );
}

/** Ordem de colocação: cronológica pela marcação (a mais antiga
 *  primeiro — foi a primeira colocada). Desempate estável pelo
 *  vencimento, pra lista não pular entre renderizações. */
export function ordenarPorColocacao<T extends { criadaEm: string; expiraEm: number }>(
  lista: T[]
): T[] {
  return [...lista].sort((a, b) => {
    const d = new Date(a.criadaEm).getTime() - new Date(b.criadaEm).getTime();
    if (d !== 0) return d;
    return a.expiraEm - b.expiraEm;
  });
}

export interface ContagemCorretorReservas {
  corretor: string;
  /** Correndo agora (ativa + em negociação + vencida a confirmar). */
  correndo: number;
  /** Dessas, quantas estão em negociação (mapa novo sem o lote). */
  emNegociacao: number;
  /** Total de reservas no período carregado (inclui encerradas). */
  total: number;
}

/** "Quantas reservas cada pessoa tem": conta as correndo por
 *  corretor, com o recorte das em negociação. Ordenado por quem
 *  tem mais correndo; empate pelo nome. */
export function contarReservasPorCorretor(
  lista: Array<{ corretorNome: string; estado: EstadoReservaCiclo }>
): ContagemCorretorReservas[] {
  const por = new Map<string, ContagemCorretorReservas>();
  for (const r of lista) {
    const nome = r.corretorNome || "—";
    const c =
      por.get(nome) ??
      { corretor: nome, correndo: 0, emNegociacao: 0, total: 0 };
    c.total++;
    if (reservaCorrendo(r.estado)) c.correndo++;
    if (r.estado === "em_negociacao") c.emNegociacao++;
    por.set(nome, c);
  }
  return [...por.values()].sort(
    (a, b) =>
      b.correndo - a.correndo ||
      b.total - a.total ||
      a.corretor.localeCompare(b.corretor, "pt-BR")
  );
}
