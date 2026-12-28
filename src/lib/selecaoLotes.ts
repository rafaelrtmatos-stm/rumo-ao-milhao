// ─────────────────────────────────────────────────────────────────────────────
// Seleção múltipla de bolinhas nos mapas internos (pedido do Rafael,
// 27/12/2026, prévias aprovadas sobre o mapa real): no Monitoramento
// (Mapa por corretor) e no Ver Mapa (Empreendimentos), tocar nas
// bolinhas vai marcando várias, e a barra embaixo — igual à do cliente —
// traz os lotes em chips, "Iniciar venda" de um lado e "Opções"
// (Marcar como disponível / reservado / vendido) do outro.
//
// Aqui ficam só as contas puras da seleção (sem React, sem gravação):
// alternar um item, agrupar por quadra para a Nova Venda e o resumo de
// situações do cabeçalho da barra. A gravação de status segue pelo
// maquinário de sempre (updateLoteStatusInEmpreendimento +
// dbService.salvarPontosEmpreendimento), nos chamadores.
// ─────────────────────────────────────────────────────────────────────────────

export interface LoteSelecionado {
  quadra: string;
  lote: string;
}

export type SituacaoSelecao = "disponivel" | "reservado" | "vendido";

/** Toca numa bolinha: se já estava escolhida, sai; senão, entra no fim. */
export function alternarSelecao<T>(selecao: T[], item: T): T[] {
  return selecao.includes(item) ? selecao.filter((x) => x !== item) : [...selecao, item];
}

/** Agrupa os lotes escolhidos por quadra, na ordem em que as quadras
 *  apareceram na seleção (a Nova Venda abre por quadra). */
export function agruparPorQuadra<T extends LoteSelecionado>(lotes: T[]): { quadra: string; lotes: T[] }[] {
  const grupos: { quadra: string; lotes: T[] }[] = [];
  for (const l of lotes) {
    const g = grupos.find((x) => x.quadra === l.quadra);
    if (g) g.lotes.push(l);
    else grupos.push({ quadra: l.quadra, lotes: [l] });
  }
  return grupos;
}

/** O grupo que abre a Nova Venda: a quadra com mais lotes escolhidos;
 *  empatou, vale a primeira da seleção. */
export function grupoPrincipal<T extends LoteSelecionado>(grupos: { quadra: string; lotes: T[] }[]): { quadra: string; lotes: T[] } | null {
  let melhor: { quadra: string; lotes: T[] } | null = null;
  for (const g of grupos) if (!melhor || g.lotes.length > melhor.lotes.length) melhor = g;
  return melhor;
}

/** Resumo de situações do cabeçalho da barra: "2 disponíveis + 1 reservado". */
export function resumoSituacaoSelecao(situacoes: SituacaoSelecao[]): string {
  const conta = (s: SituacaoSelecao) => situacoes.filter((x) => x === s).length;
  const parte = (n: number, um: string, muitos: string) => (n ? `${n} ${n === 1 ? um : muitos}` : "");
  return [
    parte(conta("disponivel"), "disponível", "disponíveis"),
    parte(conta("reservado"), "reservado", "reservados"),
    parte(conta("vendido"), "vendido", "vendidos"),
  ].filter(Boolean).join(" + ");
}

// ── Quem pode entrar na venda (regra do Rafael, 28/12/2026) ─────
// Lote VENDIDO não inicia venda — e lote RESERVADO POR OUTRO
// CORRETOR também não: "esses reservados por outros corretores é a
// única bolinha que a gente não consegue iniciar uma venda, assim
// como indisponível". Reserva do próprio operador e lote livre
// seguem podendo. Reserva sem autor registrado NÃO é comprovada
// como do operador — fica de fora também (a linha de informação do
// lote tocado mostra o motivo). A regra é só do "Iniciar venda":
// as Opções da barra (marcar status) não passam por aqui.
export type BloqueioVenda = "vendido" | "reserva_outro";

/** O bloqueio de um lote pra iniciar venda, ou null se ele pode. */
export function bloqueioParaVenda(lote: {
  vendido: boolean;
  reservado: boolean;
  /** true: a reserva é comprovadamente de quem está operando;
   *  false: é de outro corretor; null: sem autor registrado. */
  reservaDoOperador: boolean | null;
}): BloqueioVenda | null {
  if (lote.vendido) return "vendido";
  if (lote.reservado && lote.reservaDoOperador !== true) return "reserva_outro";
  return null;
}

/** Separa a seleção na hora de iniciar a venda: os que entram e os
 *  que ficam de fora (com o motivo em `bloqueio`). */
export function dividirSelecaoParaVenda<T extends { bloqueio: BloqueioVenda | null }>(
  lotes: T[]
): { permitidos: T[]; barrados: T[] } {
  return {
    permitidos: lotes.filter((l) => !l.bloqueio),
    barrados: lotes.filter((l) => !!l.bloqueio),
  };
}

// ── Quem pode ser RESERVADO pelo botão do Monitoramento ────────
// (pedido do Rafael, 28/12/2026, prévia aprovada): pelo botão
// Reservar do mapa do Monitoramento, SÓ lote livre é reservado —
// vendido e reservado por outro corretor ficam de fora (a mesma
// régua do Iniciar venda), provável venda no mapa (vermelho no
// PDF, ainda sem confirmação no cadastro) também fica de fora, e
// lote já reservado PELO OPERADOR não precisa de reserva nova.
// Reserva sem autor registrado não é comprovada como dele — fora,
// como na venda. Reserva VENCIDA não segura mais o lote: entra
// (renovar a dele ou pegar a que venceu de outro).
export type BloqueioReserva = "vendido" | "reserva_outro" | "ja_dele";

/** O bloqueio de um lote pro botão Reservar, ou null se ele entra. */
export function bloqueioParaReserva(lote: {
  vendido: boolean;
  /** Vermelho no mapa em PDF como provável venda, sem confirmação. */
  provavelVenda?: boolean;
  reservado: boolean;
  /** true: a reserva é comprovadamente de quem está operando;
   *  false: é de outro corretor; null: sem autor registrado. */
  reservaDoOperador: boolean | null;
}): BloqueioReserva | null {
  if (lote.vendido || lote.provavelVenda) return "vendido";
  if (lote.reservado) {
    if (lote.reservaDoOperador === true) return "ja_dele";
    return "reserva_outro";
  }
  return null;
}

/** Separa a seleção na hora de reservar: os que entram na reserva
 *  e os que ficam de fora (com o motivo em `bloqueio`). */
export function dividirSelecaoParaReserva<T extends { bloqueio: BloqueioReserva | null }>(
  lotes: T[]
): { permitidos: T[]; barrados: T[] } {
  return {
    permitidos: lotes.filter((l) => !l.bloqueio),
    barrados: lotes.filter((l) => !!l.bloqueio),
  };
}

/** O motivo do bloqueio, do jeito que a tela mostra. */
export function motivoBloqueioReserva(b: BloqueioReserva): string {
  return {
    vendido: "já vendido",
    reserva_outro: "reservado por outro corretor",
    ja_dele: "já reservado por você",
  }[b];
}
