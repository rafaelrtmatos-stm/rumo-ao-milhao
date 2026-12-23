// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — FICHA DO CORRETOR (a partir do ranking).
//
// Clicando num corretor do ranking (Relatórios ou prévia do Painel), a aba
// abre a ficha dele: totais do período selecionado e o histórico de
// terrenos, item a item, com a mensagem original como evidência.
//
// Fonte dos dados (modo local, mesmo padrão do pipelineLocal):
//   • os casos REAIS de demonstração que o motor já processa — as
//     duplicidades do Paes (Q16 L06 e Q33 L14), as vendas confirmadas do
//     Rafael (Q16 L03 Dozineide, Q17 L11 Gildo) e o LOTE LIVRE do Rafael
//     Sousa no Mararu Ville 2 — entram com texto, cliente e horário reais;
//   • o restante do histórico é GERADO de forma determinística a partir da
//     própria linha do ranking em exibição (mesmos números que a tela do
//     ranking mostra, já com a regra do prazo aplicada), sorteando lotes
//     reais das bolinhas (public/monitoramento/bolinhas.json).
//
// INVARIANTE (conferida em fichaCorretor.test.ts): para qualquer corretor
// e período, os totais da ficha BATEM com a linha do ranking —
// confirmadas = linha.confirmadas, aguardando = linha.aguardando,
// lote livre (não entrou) = linha.naoEntrou. As duplicidades reais e os
// cancelamentos de demonstração são itens à parte e não mexem nesses três
// números. Quando a conexão viva existir, esta ficha passa a ser montada
// das marcações reais do banco (mon_marcacoes), sem mudar o formato.
// ─────────────────────────────────────────────────────────────────────────────

import type { AlertaMon, BolinhasPorMapa, LinhaRanking, PontoBruto } from "./dados";
import type { Marcacao } from "./motor";
import { chaveLote } from "./motor";
import type { MarcacaoAguardando } from "./pipelineLocal";

export type SituacaoHistorico =
  | "aguardando"
  | "confirmada"
  | "lote_livre"
  | "duplicidade"
  | "cancelada";

export type TipoHistorico = "marcacao" | "venda" | "cancelamento" | "liberacao" | "correcao";

export interface ItemHistoricoCorretor {
  id: string;
  corretor: string;
  empreendimento: string;
  quadra: string;
  lote: string;
  cliente: string | null;
  tipo: TipoHistorico;
  /** ISO — quando a movimentação aconteceu. */
  dataHoraISO: string;
  situacao: SituacaoHistorico;
  /** Mensagem original do grupo (evidência). */
  textoOriginal: string;
  /** Só quando ainda aguarda confirmação: início do prazo (pro cronômetro). */
  marcadaEmISO?: string;
  /** Registro vindo dos casos reais do motor (não é item gerado). */
  real?: boolean;
}

export interface TotaisFichaCorretor {
  marcacoes: number;
  confirmadas: number;
  aguardando: number;
  loteLivre: number;
  duplicidades: number;
  cancelamentos: number;
}

export interface FichaCorretor {
  corretor: string;
  totais: TotaisFichaCorretor;
  /** Mais recentes primeiro. */
  historico: ItemHistoricoCorretor[];
}

// ── Aleatório determinístico (mesma ficha a cada abertura) ──────────────────

function hashTexto(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLIENTES_DEMO = [
  "Marta", "José", "Ana", "Carlos", "Fernanda", "Paulo", "Juliana", "Marcos",
  "Patrícia", "Roberto", "Camila", "Diego", "Larissa", "Bruno", "Aline",
  "Sandra", "Felipe", "Renata", "Thiago", "Beatriz", "André", "Cláudia",
  "Ricardo", "Vanessa", "Leandro", "Simone", "Fábio", "Débora", "Gustavo",
  "Priscila",
];

const ORDEM_EMPREENDIMENTOS = [
  "PAES DE CARVALHO",
  "MARARU VILLE 2",
  "MARARU VILLE",
  "JARDIM ALENQUER",
  "VITÓRIA RÉGIA",
  "BOM SOSSEGO",
  "OBRA DE DEUS 2",
  "SÃO BRAZ",
];

// ── Geração da ficha ────────────────────────────────────────────────────────

export interface EntradaFichaCorretor {
  /** Linha do ranking JÁ exibida na tela (com a regra do prazo aplicada). */
  linha: LinhaRanking;
  periodo: { inicio: Date; fim: Date };
  dados: BolinhasPorMapa | null;
  /** Marcações reais do motor (pipeline local) — casos do Paes. */
  marcacoes: Marcacao[];
  /** Alertas do motor (duplicidades e lote livre reais). */
  alertas: AlertaMon[];
  /** Marcações aguardando com cronômetro (AGUARDANDO_DEMO). */
  aguardandoDemo: MarcacaoAguardando[];
  agora: Date;
}

function dentroDoPeriodo(d: Date, inicio: Date, fim: Date): boolean {
  return d.getTime() >= inicio.getTime() && d.getTime() <= fim.getTime();
}

function mesmoQL(quadra: string, lote: string, q2: string, l2: string): boolean {
  return Number(quadra) === Number(q2) && Number(lote) === Number(l2);
}

export function gerarFichaCorretor(entrada: EntradaFichaCorretor): FichaCorretor {
  const { linha, periodo, dados, marcacoes, alertas, aguardandoDemo, agora } = entrada;
  const corretor = linha.corretor;
  const itens: ItemHistoricoCorretor[] = [];
  const lotesUsados = new Set<string>();

  // ── 1) Sementes REAIS: marcações do motor + alertas ──────────────────────
  const chavesDuplicidade = new Set<string>();
  for (const a of alertas) {
    if (a.tipo === "duplicidade") chavesDuplicidade.add(`${a.empreendimento}|${chaveLote(a.quadra, a.lote)}`);
  }

  for (const m of marcacoes) {
    if (m.corretorNome !== corretor) continue;
    if (!dentroDoPeriodo(m.dataHora, periodo.inicio, periodo.fim)) continue;
    const emp = "PAES DE CARVALHO";
    const emDuplicidade = chavesDuplicidade.has(`${emp}|${m.chave}`);
    const aguard = aguardandoDemo.find(
      (g) => g.corretorNome === corretor && mesmoQL(g.quadra, g.lote, m.quadra, m.lote)
    );
    let situacao: SituacaoHistorico;
    if (emDuplicidade) situacao = "duplicidade";
    else if (m.estado === "confirmada") situacao = "confirmada";
    else if (m.estado === "aguardando_confirmacao") situacao = "aguardando";
    // Em negociação (regra 23/12/2026): a reserva segue viva e pendente —
    // NÃO é lote livre; entra no mesmo balde de "aguardando".
    else if (m.estado === "em_negociacao") situacao = "aguardando";
    else situacao = "lote_livre"; // vencida sem confirmação / liberada
    itens.push({
      id: `real-${m.id}`,
      corretor,
      empreendimento: emp,
      quadra: m.quadra,
      lote: m.lote,
      cliente: m.clienteNome,
      tipo: m.tipo,
      dataHoraISO: m.dataHora.toISOString(),
      situacao,
      textoOriginal: m.textoOriginal,
      marcadaEmISO: aguard?.marcadaEmISO,
      real: true,
    });
    lotesUsados.add(`${emp}|${m.chave}`);
  }

  // LOTE LIVRE real (alerta do motor): a marcação dele não está em
  // `marcacoes` (é de outro empreendimento), então o item nasce do alerta.
  for (const a of alertas) {
    if (a.tipo !== "lote_livre") continue;
    for (const msg of a.mensagens) {
      if (msg.autor !== corretor) continue;
      const [hh, mm] = (msg.hora || "12:00").split(":").map((n) => Number(n) || 0);
      const quando = new Date(agora);
      quando.setHours(hh, mm, 0, 0);
      if (quando.getTime() > agora.getTime()) quando.setTime(agora.getTime() - 30 * 60000);
      if (!dentroDoPeriodo(quando, periodo.inicio, periodo.fim)) continue;
      const clienteDoTexto = /para\s+(.+)$/i.exec(msg.texto)?.[1]?.trim() ?? null;
      itens.push({
        id: `real-livre-${a.id}`,
        corretor,
        empreendimento: a.empreendimento,
        quadra: a.quadra,
        lote: a.lote,
        cliente: clienteDoTexto,
        tipo: "marcacao",
        dataHoraISO: quando.toISOString(),
        situacao: "lote_livre",
        textoOriginal: msg.texto,
        real: true,
      });
      lotesUsados.add(`${a.empreendimento}|${chaveLote(a.quadra, a.lote)}`);
    }
  }

  // ── 2) Completar os três baldes do ranking com itens gerados ────────────
  const contar = (s: SituacaoHistorico) => itens.filter((i) => i.situacao === s).length;
  const faltam: { situacao: SituacaoHistorico; qtd: number }[] = [
    { situacao: "confirmada", qtd: Math.max(0, linha.confirmadas - contar("confirmada")) },
    { situacao: "aguardando", qtd: Math.max(0, linha.aguardando - contar("aguardando")) },
    { situacao: "lote_livre", qtd: Math.max(0, linha.naoEntrou - contar("lote_livre")) },
  ];

  const rng = mulberry32(hashTexto(`${corretor}|${periodo.inicio.toISOString()}|${periodo.fim.toISOString()}`));

  // Reservatórios de lotes reais por situação.
  const nomesEmp = dados
    ? [...ORDEM_EMPREENDIMENTOS.filter((n) => dados[n]?.length), ...Object.keys(dados).filter((n) => !ORDEM_EMPREENDIMENTOS.includes(n))]
    : [];
  const reservatorio = (filtro: (p: PontoBruto) => boolean): { emp: string; p: PontoBruto }[] => {
    const lista: { emp: string; p: PontoBruto }[] = [];
    for (const emp of nomesEmp) {
      for (const p of dados![emp]) if (filtro(p)) lista.push({ emp, p });
    }
    return lista;
  };
  const pools: Record<string, { emp: string; p: PontoBruto }[]> = {
    confirmada: reservatorio((p) => p[2] !== "disponivel"),
    aguardando: reservatorio(() => true),
    lote_livre: reservatorio((p) => p[2] === "disponivel"),
  };
  const cursorPool: Record<string, number> = { confirmada: 0, aguardando: 0, lote_livre: 0 };

  const sortearLote = (situacao: SituacaoHistorico): { emp: string; p: PontoBruto } | null => {
    const pool = pools[situacao];
    if (!pool.length) return null;
    for (let tent = 0; tent < pool.length; tent++) {
      const cand = pool[(cursorPool[situacao] + tent) % pool.length];
      const chave = `${cand.emp}|${chaveLote(cand.p[0], cand.p[1])}`;
      if (!lotesUsados.has(chave)) {
        cursorPool[situacao] += tent + 1 + Math.floor(rng() * 7);
        lotesUsados.add(chave);
        return cand;
      }
    }
    return pool[Math.floor(rng() * pool.length)];
  };

  const inicioMs = periodo.inicio.getTime();
  const fimMs = Math.min(periodo.fim.getTime(), agora.getTime());
  const sortearQuando = (): Date => {
    // Entre 7h30 e o fim do período (ou agora), com viés para horário comercial.
    const base = inicioMs + rng() * Math.max(1, fimMs - inicioMs);
    const d = new Date(base);
    if (d.getHours() < 7) d.setHours(7 + Math.floor(rng() * 2), Math.floor(rng() * 60), 0, 0);
    if (d.getTime() > agora.getTime()) d.setTime(agora.getTime() - Math.floor(rng() * 3600000));
    if (d.getTime() < inicioMs) d.setTime(inicioMs + Math.floor(rng() * 3600000));
    return d;
  };

  let seq = 0;
  for (const { situacao, qtd } of faltam) {
    for (let k = 0; k < qtd; k++) {
      const sorteado = sortearLote(situacao);
      if (!sorteado) break;
      const { emp, p } = sorteado;
      const cliente = CLIENTES_DEMO[Math.floor(rng() * CLIENTES_DEMO.length)];
      const quando = sortearQuando();
      const tipo: TipoHistorico = situacao === "confirmada" ? "venda" : "marcacao";
      const textoOriginal =
        tipo === "venda"
          ? `Q${p[0]} L${p[1]} vendido para ${cliente}`
          : `Q${p[0]} L${p[1]} reservado para ${cliente}`;
      itens.push({
        id: `demo-${corretor.replace(/\W+/g, "-")}-${situacao}-${seq++}`,
        corretor,
        empreendimento: emp,
        quadra: String(p[0]),
        lote: String(p[1]),
        cliente,
        tipo,
        dataHoraISO: quando.toISOString(),
        situacao,
        textoOriginal,
        marcadaEmISO: situacao === "aguardando" ? quando.toISOString() : undefined,
      });
    }
  }

  // ── 3) Cancelamento de demonstração (não mexe nos baldes do ranking) ────
  const volume = linha.confirmadas + linha.aguardando + linha.naoEntrou;
  const qtdCancelamentos = volume >= 15 ? 2 : volume >= 5 ? 1 : 0;
  for (let k = 0; k < qtdCancelamentos; k++) {
    const sorteado = sortearLote("aguardando");
    if (!sorteado) break;
    const { emp, p } = sorteado;
    const cliente = CLIENTES_DEMO[Math.floor(rng() * CLIENTES_DEMO.length)];
    itens.push({
      id: `demo-${corretor.replace(/\W+/g, "-")}-cancelada-${k}`,
      corretor,
      empreendimento: emp,
      quadra: String(p[0]),
      lote: String(p[1]),
      cliente,
      tipo: "cancelamento",
      dataHoraISO: sortearQuando().toISOString(),
      situacao: "cancelada",
      textoOriginal: `Q${p[0]} L${p[1]} cancelado — cliente desistiu`,
    });
  }

  // ── 4) Ordenar (mais recentes primeiro) e totalizar ──────────────────────
  itens.sort((a, b) => b.dataHoraISO.localeCompare(a.dataHoraISO));
  const totais: TotaisFichaCorretor = {
    marcacoes: itens.length,
    confirmadas: contar("confirmada"),
    aguardando: contar("aguardando"),
    loteLivre: contar("lote_livre"),
    duplicidades: contar("duplicidade"),
    cancelamentos: contar("cancelada"),
  };
  return { corretor, totais, historico: itens };
}
