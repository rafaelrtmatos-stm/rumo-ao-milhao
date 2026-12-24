// ─────────────────────────────────────────────────────────────────────────────
// LISTAS POR EMPREENDIMENTO (rodada 23/12/2026, desenho do Rafael:
// "por empreendimento, a LISTA dos lotes vendidos e reservados, um
// por linha — quadra/lote, corretor, hora").
//
// Funções puras: o Painel injeta as marcações do período e as
// reservas do ciclo e recebe, por empreendimento, as duas listas
// prontas pra desenhar — uma linha por lote. Não é total por
// grupo nem ranking de corretor: é o lote a lote.
//
//   · vendidos  = marcações de VENDA do grupo (tipo "venda"), da
//     mais recente pra mais antiga. A confirmação no mapa oficial
//     continua sendo o chip da linha (o Painel cruza com o
//     cadastro como sempre) — a lista não inventa confirmação.
//   · reservados = reservas CORRENDO do ciclo (ativa, em
//     negociação, vencida a confirmar), na ordem de colocação
//     (a mais antiga primeiro — foi a primeira colocada).
// ─────────────────────────────────────────────────────────────────────────────

export interface LinhaLoteLista {
  /** Chave de exibição estável (empreendimento|quadra|lote|hora). */
  id: string;
  quadra: string;
  lote: string;
  corretorNome: string;
  /** ISO da marcação (venda) ou da colocação (reserva). */
  dataHora: string;
}

export interface ListasDoEmpreendimento {
  empreendimento: string;
  vendidos: LinhaLoteLista[];
  reservados: LinhaLoteLista[];
}

interface MarcacaoLista {
  tipo: "venda" | "marcacao";
  empreendimento: string;
  quadra: string;
  lote: string;
  corretorNome: string;
  dataHora: string;
}

interface ReservaLista {
  empreendimento: string;
  quadra: string;
  lote: string;
  corretorNome: string;
  criadaEm: string;
  /** Estado do ciclo (reservas.ts). Sem estado = conta como correndo. */
  estadoCiclo?: string;
}

const ESTADOS_CORRENDO = new Set(["ativa", "em_negociacao", "vencida"]);

export function montarListasPorEmpreendimento(
  marcacoes: MarcacaoLista[],
  reservas: ReservaLista[]
): ListasDoEmpreendimento[] {
  const porEmp = new Map<string, ListasDoEmpreendimento>();
  const bloco = (emp: string): ListasDoEmpreendimento => {
    let b = porEmp.get(emp);
    if (!b) {
      b = { empreendimento: emp, vendidos: [], reservados: [] };
      porEmp.set(emp, b);
    }
    return b;
  };
  for (const m of marcacoes) {
    if (m.tipo !== "venda" || !m.empreendimento) continue;
    bloco(m.empreendimento).vendidos.push({
      id: `v|${m.empreendimento}|${m.quadra}|${m.lote}|${m.dataHora}`,
      quadra: m.quadra,
      lote: m.lote,
      corretorNome: m.corretorNome || "—",
      dataHora: m.dataHora,
    });
  }
  for (const r of reservas) {
    if (!r.empreendimento) continue;
    if (r.estadoCiclo && !ESTADOS_CORRENDO.has(r.estadoCiclo)) continue;
    bloco(r.empreendimento).reservados.push({
      id: `r|${r.empreendimento}|${r.quadra}|${r.lote}|${r.criadaEm}`,
      quadra: r.quadra,
      lote: r.lote,
      corretorNome: r.corretorNome || "—",
      dataHora: r.criadaEm,
    });
  }
  const saida = [...porEmp.values()];
  for (const b of saida) {
    // Vendidos: mais recentes primeiro. Reservados: ordem de
    // colocação (mais antiga primeiro).
    b.vendidos.sort((a, b2) => b2.dataHora.localeCompare(a.dataHora));
    b.reservados.sort((a, b2) => a.dataHora.localeCompare(b2.dataHora));
  }
  return saida.sort((a, b) =>
    a.empreendimento.localeCompare(b.empreendimento, "pt-BR")
  );
}
