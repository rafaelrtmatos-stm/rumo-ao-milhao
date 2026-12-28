// Histórico de vendas do EMPREENDIMENTO (aba HISTÓRICO, aprovada pelo
// Rafael em 28/12/2026): a lista de quem vendeu naquele
// empreendimento, ordenável por tempo (mais recentes / mais antigas /
// período personalizado), com o total do período no topo.
//
// DUAS FONTES, sem duplicar o mesmo fato — a mesma ideia de fusão do
// historicoLote.ts (PR #18), agora por empreendimento inteiro:
//   (a) as vendas LANÇADAS no sistema (o cadastro de vendas);
//   (b) as marcações do Monitoramento que VIRARAM venda daquele
//       empreendimento — na central (CentralTela.lotes) são os lotes
//       com s === "vendido" cuja fonte NÃO é "sistema" (fonte "grupo"
//       = a marcação confirmada pelo mapa; "voce" = ele decidiu à mão
//       sobre a marcação). Os lotes de fonte "sistema" já estão na
//       fonte (a) e não entram de novo.
// Quando a mesma venda existe nas duas fontes (lançada E marcada), a
// linha é UMA só: cliente e valores vêm da venda lançada; a hora vem
// da marcação quando ela é mais precisa (a venda guarda só a data).
// Marcação sem venda lançada NÃO ganha valor nem cliente inventados:
// o cliente só aparece quando a ficha do lote (mapaPontos/lotesInfo)
// tem o nome; sem valor, a linha entra na contagem de vendas/lotes,
// mas NÃO nas somas — e o cartão de totais diz isso.
//
// Venda CANCELADA fica fora da lista e das somas (contada à parte,
// pro cartão avisar). Registro duplicado no cadastro (mesmo lote,
// mesmo cliente, mesmo vendedor e mesmo valor lançados duas vezes)
// aparece uma vez só — e os totais batem com as linhas da tela.
import { diaDe, juntarLotes, type CentralTela } from "./centralTela";
import { limparCargoDoNome } from "../lib/cadastroTexto";

export interface VendaSistemaHistorico {
  id: string;
  empreendimentoId?: unknown;
  quadra?: unknown;
  numeroLote?: unknown;
  lotesAdicionais?: { quadra?: unknown; lotes?: unknown; lote?: unknown }[] | null;
  clienteId?: string | null;
  clienteNome?: string | null;
  vendedor?: string | null;
  dataVenda?: string | null;
  createdAt?: string | null;
  valorLote?: number | null;
  valorEntrada?: number | null;
  status?: string | null;
}

export interface GrupoLotesHistorico {
  quadra: string;
  lotes: string[];
}

export interface LinhaHistoricoVenda {
  id: string;
  /** Nome de quem vendeu (corretor). */
  corretor: string;
  grupos: GrupoLotesHistorico[];
  /** Cliente, quando alguma fonte tem; null = não mostrar. */
  cliente: string | null;
  /** ISO (ou data pura) de quando a venda conta; null = sem registro. */
  quando: string | null;
  valorTotal: number | null;
  valorEntrada: number | null;
  origem: "sistema" | "grupo";
  /** A linha juntou as duas fontes (lançada E marcada). */
  fundida: boolean;
}

export interface ResultadoHistoricoEmpreendimento {
  linhas: LinhaHistoricoVenda[];
  /** Linhas vindas do cadastro de vendas (antes da fusão). */
  doSistema: number;
  /** Linhas vindas das marcações (antes da fusão). */
  doGrupo: number;
  /** Linhas que juntaram as duas fontes. */
  fundidas: number;
  /** Vendas canceladas do empreendimento: fora da lista e das somas. */
  canceladas: number;
}

export interface TotaisHistorico {
  vendas: number;
  lotes: number;
  total: number;
  entradas: number;
  /** Quantas linhas têm valor (as somas são só delas). */
  comValor: number;
}

const parte = (v: unknown) =>
  String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
const chaveLote = (q: unknown, l: unknown) => `${parte(q)}-${parte(l)}`;
const comparavel = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

/** "8, 9" / "8; 9" / "8 e 9" / "8-10" → ["8","9",...]. */
export function expandirLotesHistorico(texto: unknown): string[] {
  const saida: string[] = [];
  for (const bruto of String(texto ?? "").split(/[,;]|\se\s/i)) {
    const t = bruto.trim();
    if (!t) continue;
    const faixa = /^(\d+)\s*[-–]\s*(\d+)$/.exec(t);
    if (faixa) {
      const a = Number(faixa[1]), b = Number(faixa[2]);
      if (b >= a && b - a <= 500) {
        for (let n = a; n <= b; n++) saida.push(String(n));
        continue;
      }
    }
    saida.push(t.toUpperCase().replace(/^0+(?=\d)/, ""));
  }
  return saida;
}

/** Os lotes de uma venda lançada, agrupados por quadra. */
export function gruposDaVendaHistorico(v: VendaSistemaHistorico): GrupoLotesHistorico[] {
  const grupos: GrupoLotesHistorico[] = [];
  const porQuadra = new Map<string, GrupoLotesHistorico>();
  const juntar = (quadra: unknown, lotes: string[]) => {
    if (!lotes.length) return;
    const q = String(quadra ?? "").trim();
    const chave = parte(q);
    let g = porQuadra.get(chave);
    if (!g) {
      g = { quadra: q, lotes: [] };
      porQuadra.set(chave, g);
      grupos.push(g);
    }
    for (const l of lotes) if (!g.lotes.includes(l)) g.lotes.push(l);
  };
  juntar(v.quadra, expandirLotesHistorico(v.numeroLote));
  for (const extra of v.lotesAdicionais || []) {
    if (!extra) continue;
    juntar(extra.quadra, expandirLotesHistorico(extra.lotes ?? extra.lote));
  }
  return grupos;
}

const temHora = (iso?: string | null) => !!iso && /T\d{2}:\d{2}/.test(iso);

export function montarHistoricoEmpreendimento(args: {
  empId: string;
  vendas: VendaSistemaHistorico[];
  central?: CentralTela | null;
  /** Nome do cliente por lote ("Q-L" normalizado), da ficha do lote. */
  clientePorLote?: Record<string, string | null | undefined>;
  /** Resolve o cliente pelo clienteId quando a venda não traz o nome. */
  nomeClientePorId?: (id: string) => string | null;
}): ResultadoHistoricoEmpreendimento {
  const { empId, vendas, central, clientePorLote, nomeClientePorId } = args;
  const linhas: LinhaHistoricoVenda[] = [];
  let canceladas = 0;

  // ── (a) Vendas lançadas no sistema ─────────────────────────────
  const porLote = new Map<string, LinhaHistoricoVenda>();
  const vistos = new Set<string>();
  let doSistema = 0;
  for (const v of vendas || []) {
    if (String(v.empreendimentoId ?? "") !== String(empId)) continue;
    if (/cancel/i.test(String(v.status ?? ""))) {
      canceladas++;
      continue;
    }
    const grupos = gruposDaVendaHistorico(v);
    if (!grupos.length) continue;
    const cliente =
      (v.clienteNome || "").trim() ||
      (v.clienteId ? nomeClientePorId?.(v.clienteId) || "" : "");
    const corretor = limparCargoDoNome(v.vendedor || "") || "Sem corretor";
    // Registro duplicado: mesmo(s) lote(s), mesmo cliente, mesmo
    // vendedor e mesmo valor lançados duas vezes = uma linha só.
    const chaveDup = [
      grupos.map((g) => `${chaveLote(g.quadra, "")}:${g.lotes.map((l) => chaveLote(g.quadra, l)).sort().join(",")}`).join("|"),
      comparavel(cliente),
      comparavel(corretor),
      Number(v.valorLote) || 0,
    ].join("§");
    if (vistos.has(chaveDup)) continue;
    vistos.add(chaveDup);
    doSistema++;
    const linha: LinhaHistoricoVenda = {
      id: `sistema:${v.id}`,
      corretor,
      grupos,
      cliente: cliente || null,
      quando: (v.createdAt || v.dataVenda || null) as string | null,
      valorTotal: v.valorLote != null && Number.isFinite(Number(v.valorLote)) ? Number(v.valorLote) : null,
      valorEntrada: v.valorEntrada != null && Number.isFinite(Number(v.valorEntrada)) ? Number(v.valorEntrada) : null,
      origem: "sistema",
      fundida: false,
    };
    linhas.push(linha);
    for (const g of grupos) for (const l of g.lotes) porLote.set(chaveLote(g.quadra, l), linha);
  }

  // ── (b) Marcações do Monitoramento que viraram venda ───────────
  let doGrupo = 0;
  let fundidas = 0;
  const marcados = (central?.lotes || []).filter(
    (l) => l.emp === String(empId) && l.s === "vendido" && l.fonte !== "sistema"
  );
  for (const m of marcados) {
    doGrupo++;
    const chave = chaveLote(m.q, m.l);
    const existente = porLote.get(chave);
    if (existente) {
      // Mesma venda nas duas fontes: uma linha só. A hora da
      // marcação entra quando a da venda é só a data (ou falta).
      if (!existente.fundida) {
        existente.fundida = true;
        fundidas++;
      }
      if (m.em && (!existente.quando || !temHora(existente.quando))) {
        existente.quando = m.em;
      }
      if (!existente.cliente) {
        const daFicha = (clientePorLote?.[chave] || "").trim();
        if (daFicha) existente.cliente = daFicha;
      }
      continue;
    }
    const nome =
      central?.corretores.find((c) => c.id === m.c)?.nome || "Corretor";
    const linha: LinhaHistoricoVenda = {
      id: `grupo:${chave}`,
      corretor: limparCargoDoNome(nome) || nome,
      grupos: [{ quadra: m.q, lotes: [m.l] }],
      cliente: (clientePorLote?.[chave] || "").trim() || null,
      quando: m.em || null,
      valorTotal: null,
      valorEntrada: null,
      origem: "grupo",
      fundida: false,
    };
    linhas.push(linha);
    porLote.set(chave, linha);
  }

  return { linhas, doSistema, doGrupo, fundidas, canceladas };
}

/** Ordena por tempo sem mexer no original; sem data vai pro fim. */
export function ordenarHistoricoEmpreendimento(
  linhas: LinhaHistoricoVenda[],
  ordem: "recentes" | "antigas"
): LinhaHistoricoVenda[] {
  const tempo = (l: LinhaHistoricoVenda) => {
    const t = l.quando ? +new Date(l.quando) : NaN;
    return Number.isFinite(t) ? t : null;
  };
  const comData = linhas.filter((l) => tempo(l) != null);
  const semData = linhas.filter((l) => tempo(l) == null);
  comData.sort((a, b) => (tempo(a)! - tempo(b)!) * (ordem === "recentes" ? -1 : 1));
  return [...comData, ...semData];
}

/** O dia (Santarém) de uma linha; data pura vale ela mesma. */
export function diaDaLinhaHistorico(iso?: string | null): string {
  const bruto = String(iso ?? "").trim();
  if (!bruto) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) return bruto;
  return diaDe(bruto);
}

/** Filtra pelo período [de, ate] (dias "aaaa-mm-dd"); sem data sai. */
export function filtrarPeriodoHistorico(
  linhas: LinhaHistoricoVenda[],
  de: string,
  ate: string
): LinhaHistoricoVenda[] {
  return linhas.filter((l) => {
    const d = diaDaLinhaHistorico(l.quando);
    return !!d && (!de || d >= de) && (!ate || d <= ate);
  });
}

export function totaisHistorico(linhas: LinhaHistoricoVenda[]): TotaisHistorico {
  let lotes = 0, total = 0, entradas = 0, comValor = 0;
  for (const l of linhas) {
    lotes += l.grupos.reduce((s, g) => s + g.lotes.length, 0);
    if (l.valorTotal != null) {
      comValor++;
      total += l.valorTotal;
      entradas += l.valorEntrada || 0;
    }
  }
  return { vendas: linhas.length, lotes, total, entradas, comValor };
}

/** Agrupa as linhas já ordenadas por dia, na ordem em que aparecem. */
export function agruparHistoricoPorDia(
  linhas: LinhaHistoricoVenda[]
): { dia: string; linhas: LinhaHistoricoVenda[] }[] {
  const grupos: { dia: string; linhas: LinhaHistoricoVenda[] }[] = [];
  for (const l of linhas) {
    const dia = diaDaLinhaHistorico(l.quando);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.dia === dia) ultimo.linhas.push(l);
    else grupos.push({ dia, linhas: [l] });
  }
  return grupos;
}

/** "Q11 · L18" / "Q36 · L8 a 10" / "Q9 · L17 · Q10 · L7". */
export function rotuloLotesHistorico(linha: LinhaHistoricoVenda): string {
  return linha.grupos
    .map((g) => `Q${g.quadra} · L${juntarLotes(g.lotes)}`)
    .join(" · ");
}

/** Iniciais do avatar: primeira e última palavra do nome. */
export function iniciaisDoCorretor(nome: string): string {
  const palavras = String(nome || "").trim().split(/\s+/).filter(Boolean);
  if (!palavras.length) return "?";
  const primeira = palavras[0][0] || "";
  const ultima = palavras.length > 1 ? palavras[palavras.length - 1][0] || "" : "";
  return (primeira + ultima).toUpperCase();
}

/** Partes pra coluna da direita da linha: dia curto e hora (se houver). */
export function partesDoQuandoHistorico(iso?: string | null): {
  diaCurto: string;
  diaCompleto: string;
  hora: string | null;
} {
  const bruto = String(iso ?? "").trim();
  if (!bruto) return { diaCurto: "", diaCompleto: "", hora: null };
  if (/^\d{4}-\d{2}-\d{2}$/.test(bruto)) {
    const [, m, d] = bruto.split("-");
    return { diaCurto: `${d}/${m}`, diaCompleto: `${d}/${m}/${bruto.slice(0, 4)}`, hora: null };
  }
  const data = new Date(bruto);
  if (Number.isNaN(data.getTime())) return { diaCurto: "", diaCompleto: bruto, hora: null };
  const fmt = (opcoes: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Santarem", ...opcoes }).format(data);
  return {
    diaCurto: fmt({ day: "2-digit", month: "2-digit" }),
    diaCompleto: fmt({ day: "2-digit", month: "2-digit", year: "numeric" }),
    hora: temHora(bruto) ? fmt({ hour: "2-digit", minute: "2-digit" }) : null,
  };
}
