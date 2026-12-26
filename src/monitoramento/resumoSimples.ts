// Tela simples do Monitoramento (etapa 8, 25/12/2026): o cálculo, puro.
import { chaveLote, normalizarTexto } from "./motor.js";

export interface MarcacaoResumo {
  id: string;
  empreendimento: string;
  quadra: string;
  lote: string;
  corretor: string;
  corretorId?: string | null;
  estado: string;
  ocorridaEm: string;
  expiraEm?: string | null;
}
export interface ReservaResumo {
  id: string;
  empreendimento: string;
  quadra: string;
  lote: string;
  corretor: string;
  marcadoEm: string;
  acabaEm: string;
  /** Quem marcou o mesmo lote depois, dentro do prazo. */
  repetidos: { corretor: string; em: string }[];
}
export interface RankingResumo {
  corretor: string;
  marcados: number;
  vendidos: number;
}

const ABERTA = new Set(["aguardando_confirmacao", "em_negociacao"]);
const quem = (m: MarcacaoResumo) => m.corretorId || normalizarTexto(m.corretor);
const loteDe = (m: MarcacaoResumo) =>
  `${normalizarTexto(m.empreendimento)}|${chaveLote(m.quadra, m.lote)}`;

/** Reservas valendo agora: uma por lote, do PRIMEIRO que marcou. */
export function reservasDeAgora(
  marcacoes: MarcacaoResumo[],
  agora: Date,
  prazoHoras = 24
): ReservaResumo[] {
  const porLote = new Map<string, ReservaResumo & { dono: string }>();
  const fim = (m: MarcacaoResumo) =>
    m.expiraEm ? new Date(m.expiraEm).getTime() : new Date(m.ocorridaEm).getTime() + prazoHoras * 3600_000;
  for (const m of [...marcacoes].sort((a, b) => +new Date(a.ocorridaEm) - +new Date(b.ocorridaEm))) {
    if (!ABERTA.has(m.estado) || fim(m) <= agora.getTime()) continue;
    const k = loteDe(m);
    const r = porLote.get(k);
    if (!r) {
      porLote.set(k, {
        id: m.id,
        dono: quem(m),
        empreendimento: m.empreendimento,
        quadra: m.quadra,
        lote: m.lote,
        corretor: m.corretor,
        marcadoEm: m.ocorridaEm,
        acabaEm: new Date(fim(m)).toISOString(),
        repetidos: [],
      });
    } else if (r.dono !== quem(m) && !r.repetidos.some((x) => x.corretor === m.corretor)) {
      r.repetidos.push({ corretor: m.corretor, em: m.ocorridaEm });
    }
  }
  return [...porLote.values()]
    .map(({ dono: _dono, ...r }) => r)
    .sort((a, b) => +new Date(a.acabaEm) - +new Date(b.acabaEm));
}

/** Ranking por LOTE: conta uma vez, pra quem marcou primeiro. Apagada,
 *  corrigida e cancelada não contam. */
export function rankingDeCorretores(marcacoes: MarcacaoResumo[]): RankingResumo[] {
  const lotes = new Map<string, { dono: string; nome: string; vendido: boolean }>();
  const nomes = new Map<string, string>();
  for (const m of [...marcacoes].sort((a, b) => +new Date(a.ocorridaEm) - +new Date(b.ocorridaEm))) {
    if (m.estado === "cancelada" || m.estado === "corrigida") continue;
    const id = quem(m);
    nomes.set(id, m.corretor);
    const k = loteDe(m);
    const l = lotes.get(k);
    if (!l) lotes.set(k, { dono: id, nome: m.corretor, vendido: m.estado === "confirmada" });
    else if (l.dono === id && m.estado === "confirmada") l.vendido = true;
  }
  const por = new Map<string, RankingResumo>();
  for (const l of lotes.values()) {
    const r = por.get(l.dono) || { corretor: nomes.get(l.dono) || l.nome, marcados: 0, vendidos: 0 };
    r.marcados++;
    if (l.vendido) r.vendidos++;
    por.set(l.dono, r);
  }
  return [...por.values()].sort(
    (a, b) => b.marcados - a.marcados || b.vendidos - a.vendidos || a.corretor.localeCompare(b.corretor, "pt-BR")
  );
}

/** Relógio da reserva: "17:02:45", diminuindo até "00:00:00". */
export function relogioRegressivo(acabaEm: string, agoraMs: number): string {
  const seg = Math.max(0, Math.ceil((new Date(acabaEm).getTime() - agoraMs) / 1000)) || 0;
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${dois(Math.floor(seg / 3600))}:${dois(Math.floor((seg % 3600) / 60))}:${dois(seg % 60)}`;
}
