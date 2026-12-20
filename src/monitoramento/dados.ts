// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — dados da interface (rodada sem backend).
//
// Mapas e bolinhas são REAIS: extraídos do Supabase em 18/12/2026 e servidos
// de /monitoramento/bolinhas.json (2.481 bolinhas). Os alertas são os dois
// casos reais conhecidos do Paes de Carvalho (Q16 L06 e Q33 L14); horários e
// textos de mensagem são os do protótipo aprovado (exemplo). O ranking de
// corretores é estimativa com números de exemplo, como o Rafael definiu.
// A conexão com os grupos (Evolution API) entra na última etapa — aqui o
// estado é "aguardando conexão".
// ─────────────────────────────────────────────────────────────────────────────

export type PontoBruto = [quadra: string, lote: string, status: string, x: number, y: number];
export type BolinhasPorMapa = Record<string, PontoBruto[]>;

const SB_STORAGE = "https://uftxcwcryqpkfdfxzlno.supabase.co/storage/v1/object/public";

export interface MapaMonInfo {
  /** URL da imagem oficial do mapa (camada única). Vazio quando usa tiles. */
  imagemUrl?: string;
  /** Paes de Carvalho: camada de tiles igual à do site. */
  tilesUrl?: string;
  tilesW?: number;
  tilesH?: number;
  /** Diâmetro da bolinha em % da largura do mapa (calibração por mapa). */
  bolinhaPct: number;
}

export const MAPAS_MON: Record<string, MapaMonInfo> = {
  "BELA VISTA DO MARARU": { imagemUrl: `${SB_STORAGE}/mapas/dev-1788722022617_1789418361050.webp`, bolinhaPct: 1.1 },
  "BOM SOSSEGO": { imagemUrl: `${SB_STORAGE}/mapas/1779175029651_1789359524272.webp`, bolinhaPct: 0.8 },
  "CAMPO NOVO": { imagemUrl: `${SB_STORAGE}/mapas/1793837883234_1793919855320.webp`, bolinhaPct: 1.0 },
  "JARDIM ALENQUER": { imagemUrl: `${SB_STORAGE}/mapas/1780939976772_1789571014642.webp`, bolinhaPct: 0.45 },
  "JUSSARAMIA": { imagemUrl: `${SB_STORAGE}/mapas/1780936340931_1789742782268.webp`, bolinhaPct: 1.1 },
  "MARARU VILLE": { imagemUrl: `${SB_STORAGE}/mapas/1780067816277_1780404465934.webp`, bolinhaPct: 0.85 },
  "MARARU VILLE 2": { imagemUrl: `${SB_STORAGE}/mapas/1789054959355_1792002174347.webp`, bolinhaPct: 0.85 },
  "OBRA DE DEUS 2": { imagemUrl: `${SB_STORAGE}/mapas/1779638263112_1789413871365.webp`, bolinhaPct: 0.9 },
  "PAES DE CARVALHO": {
    tilesUrl: "https://www.rafaeltavarescorretor.com.br/imagens/paes-mapa-tiles-v4/{z}/{x}/{y}.jpg",
    tilesW: 13995,
    tilesH: 3375,
    bolinhaPct: 0.5,
  },
  "POMAR 3": { imagemUrl: `${SB_STORAGE}/mapas/dev-1779113340330_1789654781880.webp`, bolinhaPct: 1.0 },
  "SÃO BRAZ": { imagemUrl: "https://www.rafaeltavarescorretor.com.br/imagens/sao-braz-mapa-cores.jpg?v=2", bolinhaPct: 0.9 },
  "SAVANA": { imagemUrl: `${SB_STORAGE}/mapas/1779922680380_1794322001150.webp`, bolinhaPct: 0.9 },
  "VISÕES DE AGUIA": { imagemUrl: `${SB_STORAGE}/mapas/dev-1782242291544_1789425050514.webp`, bolinhaPct: 0.9 },
  "VITORIA REGIA": { imagemUrl: `${SB_STORAGE}/mapas/1779283012010_1794603567944.webp`, bolinhaPct: 0.8 },
};

export const CORES_STATUS: Record<string, string> = {
  disponivel: "#2563eb",
  reservado: "#f59e0b",
  indisponivel: "#dc2626",
  vendido: "#dc2626",
  bloqueado: "#dc2626",
};

export function rotuloStatus(status: string): string {
  if (status === "disponivel") return "Disponível";
  if (status === "reservado") return "Reservado";
  return "Vendido";
}

// ── Alertas ──────────────────────────────────────────────────────────────────

export type StatusAlerta =
  | "pendente"
  | "resolvido"
  | "aguardando"
  | "remanejado"
  | "cancelado"
  | "nao-duplicidade";

export interface MensagemGrupo {
  autor: string;
  texto: string;
  hora: string;
}

export interface AlertaMon {
  id: string;
  tipo: "duplicidade" | "lote_livre";
  empreendimento: string;
  quadra: string;
  lote: string;
  resumo: string;
  mensagens: MensagemGrupo[];
  status: StatusAlerta;
  resolvidoPor?: string;
  resolvidoQuando?: string;
}

export const ROTULOS_STATUS_ALERTA: Record<StatusAlerta, string> = {
  pendente: "Pendente",
  resolvido: "Resolvido",
  aguardando: "Aguardando confirmação",
  remanejado: "Remanejado",
  cancelado: "Cancelado/liberado",
  "nao-duplicidade": "Não é duplicidade",
};

export const ALERTAS_INICIAIS: AlertaMon[] = [
  {
    id: "dup-paes-16-06",
    tipo: "duplicidade",
    empreendimento: "PAES DE CARVALHO",
    quadra: "16",
    lote: "06",
    resumo:
      "Rafael Tavares marcou a Quadra 16, Lote 06 para Cristiane às 10h00. 38 minutos depois, Daniel Andrade marcou o mesmo lote para Ruthe, às 10h38.",
    mensagens: [
      { autor: "Rafael Tavares", texto: "Q16 L06 vendido pra Cristiane", hora: "10h00" },
      { autor: "Daniel Andrade", texto: "Q16 L06 vendido — Ruthe", hora: "10h38" },
    ],
    status: "pendente",
  },
  {
    id: "dup-paes-33-14",
    tipo: "duplicidade",
    empreendimento: "PAES DE CARVALHO",
    quadra: "33",
    lote: "14",
    resumo:
      "Daniel Andrade marcou a Quadra 33, Lote 14 para Gildo às 11h05. 52 minutos depois, Rafael Tavares marcou o mesmo lote para Marcos, às 11h57.",
    mensagens: [
      { autor: "Daniel Andrade", texto: "Q33 L14 vendido pro Gildo", hora: "11h05" },
      { autor: "Rafael Tavares", texto: "Q33 L14 vendido — Marcos", hora: "11h57" },
    ],
    status: "pendente",
  },
];

const CHAVE_ALERTAS = "monitoramento_alertas_v1";

export function lerAlertasSalvos(): AlertaMon[] {
  try {
    const bruto = localStorage.getItem(CHAVE_ALERTAS);
    if (bruto) {
      const lista = JSON.parse(bruto);
      if (Array.isArray(lista) && lista.length > 0) return lista as AlertaMon[];
    }
  } catch {
    /* ignora */
  }
  return ALERTAS_INICIAIS;
}

export function salvarAlertas(lista: AlertaMon[]) {
  try {
    localStorage.setItem(CHAVE_ALERTAS, JSON.stringify(lista));
  } catch {
    /* ignora */
  }
  try {
    window.dispatchEvent(new Event("mon-alertas"));
  } catch {
    /* ignora */
  }
}

/** Pendentes = aguardando decisão (usado no selo do menu e no cartão do Início). */
export function contarAlertasPendentes(): number {
  return lerAlertasSalvos().filter((a) => a.status === "pendente" || a.status === "aguardando").length;
}

// ── Ficha do lote em dois níveis ─────────────────────────────────────────────
// Nível 1 (só marcação do grupo): corretor, cliente e quando marcou.
// Nível 2 (cadastro completo): só quando há cadastro feito — vendedor,
// cliente, valor, entrada, parcelas e vencimento.

export interface FichaLote {
  nivel: "marcacao" | "cadastro";
  corretor: string;
  cliente: string;
  quando?: string;
  forma?: string;
  valor?: number;
  entrada?: number;
  parcelas?: string;
  vencimento?: string;
  valoresExemplo?: boolean;
}

export const FICHAS_LOTES: Record<string, Record<string, FichaLote>> = {
  "PAES DE CARVALHO": {
    "16-3": {
      nivel: "cadastro",
      corretor: "Rafael Tavares",
      cliente: "Dozineide",
      forma: "À vista",
      valor: 15000,
    },
    "17-11": {
      nivel: "cadastro",
      corretor: "Rafael Tavares",
      cliente: "Gildo",
      forma: "Parcelado",
      valor: 15000,
      entrada: 500,
      parcelas: "30 × R$ 483,33",
      vencimento: "Todo dia 10",
      valoresExemplo: true,
    },
    "16-6": {
      nivel: "marcacao",
      corretor: "Rafael Tavares",
      cliente: "Cristiane",
      quando: "Hoje, às 10h00",
    },
    "33-14": {
      nivel: "marcacao",
      corretor: "Daniel Andrade",
      cliente: "Gildo",
      quando: "Hoje, às 11h05",
    },
  },
};

// ── Tamanhos dos lotes (frente × fundo + área) ─────────────────────────────
// Transcritos da arte oficial do mapa (PDF de 12/12/2026) e gravados no
// cadastro (lotesInfo: frente/fundo/area_m2) em 20/12/2026, a pedido do
// Rafael. area_aproximada = decimais da área cobertos pela bolinha impressa
// na arte — valor aproximado, sem dígito inventado.
export interface TamanhoLoteMon {
  frente: number;
  fundo: number;
  area_m2: number;
  area_aproximada?: boolean;
}

export const TAMANHOS_LOTES: Record<string, Record<string, TamanhoLoteMon>> = {
  "BELA VISTA DO MARARU": {
    "2-1": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-2": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-3": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-4": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-5": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-6": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-7": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-8": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-9": { frente: 10.63, fundo: 42.49, area_m2: 418.18 },
    "2-10": { frente: 10.63, fundo: 42.48, area_m2: 418.15 },
    "2-11": { frente: 10.63, fundo: 42.48, area_m2: 418.12 },
    "2-12": { frente: 10.63, fundo: 42.48, area_m2: 418.09 },
    "2-13": { frente: 10.63, fundo: 42.47, area_m2: 418.06 },
    "2-14": { frente: 10.63, fundo: 42.47, area_m2: 418.02 },
    "2-15": { frente: 10.63, fundo: 42.47, area_m2: 417.99 },
    "2-16": { frente: 10.63, fundo: 42.47, area_m2: 417.96 },
    "2-17": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-18": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-19": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-20": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-21": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-22": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-23": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-24": { frente: 10.63, fundo: 30.0, area_m2: 313.0, area_aproximada: true },
    "2-25": { frente: 10.63, fundo: 42.53, area_m2: 418.63 },
    "2-26": { frente: 10.63, fundo: 42.53, area_m2: 418.6 },
    "2-27": { frente: 10.63, fundo: 42.53, area_m2: 418.57 },
    "2-28": { frente: 10.63, fundo: 42.53, area_m2: 418.54 },
    "2-29": { frente: 10.63, fundo: 42.52, area_m2: 418.51 },
    "2-30": { frente: 10.63, fundo: 42.52, area_m2: 418.47 },
    "2-31": { frente: 10.63, fundo: 42.52, area_m2: 418.44 },
    "2-32": { frente: 10.63, fundo: 42.51, area_m2: 418.41 },
    "3-1": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-2": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-3": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-4": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-5": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-6": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-7": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-8": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-9": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-10": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-11": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-12": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-13": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-14": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-15": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-16": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-17": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-18": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-19": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-20": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-21": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-22": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-23": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-24": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-25": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-26": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-27": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
    "3-28": { frente: 10.0, fundo: 30.0, area_m2: 295.0, area_aproximada: true },
  },
};

// ── Ranking de corretores (estimativa — números de exemplo) ─────────────────

export interface LinhaRanking {
  corretor: string;
  voce?: boolean;
  confirmadas: number;
  aguardando: number;
  naoEntrou: number;
}

export const RANKING_BASE: Record<"hoje" | "7dias" | "30dias", LinhaRanking[]> = {
  hoje: [
    { corretor: "Daniel Andrade", confirmadas: 3, aguardando: 1, naoEntrou: 0 },
    { corretor: "Rafael Tavares", voce: true, confirmadas: 2, aguardando: 1, naoEntrou: 1 },
    // naoEntrou do Rafael Sousa = 1: é o LOTE LIVRE real de hoje no Mararu
    // Ville 2 (marcação da Marta que o mapa não confirmou), gerado pelo
    // motor no pipelineLocal — a base acompanha o alerta que a aba mostra.
    { corretor: "Rafael Sousa", confirmadas: 1, aguardando: 1, naoEntrou: 1 },
    { corretor: "Max Igor", confirmadas: 1, aguardando: 0, naoEntrou: 0 },
    { corretor: "João 3.16", confirmadas: 0, aguardando: 1, naoEntrou: 0 },
  ],
  "7dias": [
    { corretor: "Daniel Andrade", confirmadas: 14, aguardando: 3, naoEntrou: 2 },
    { corretor: "Rafael Tavares", voce: true, confirmadas: 11, aguardando: 2, naoEntrou: 1 },
    { corretor: "Rafael Sousa", confirmadas: 7, aguardando: 2, naoEntrou: 1 },
    { corretor: "Max Igor", confirmadas: 6, aguardando: 1, naoEntrou: 1 },
    { corretor: "João 3.16", confirmadas: 3, aguardando: 1, naoEntrou: 0 },
    { corretor: "Oracilio Corrêa", confirmadas: 2, aguardando: 0, naoEntrou: 0 },
    { corretor: "Marcelo", confirmadas: 1, aguardando: 1, naoEntrou: 0 },
    { corretor: "Genilson", confirmadas: 1, aguardando: 0, naoEntrou: 1 },
    { corretor: "Kari", confirmadas: 0, aguardando: 1, naoEntrou: 0 },
  ],
  "30dias": [
    { corretor: "Daniel Andrade", confirmadas: 41, aguardando: 5, naoEntrou: 4 },
    { corretor: "Rafael Tavares", voce: true, confirmadas: 34, aguardando: 4, naoEntrou: 3 },
    { corretor: "Rafael Sousa", confirmadas: 22, aguardando: 3, naoEntrou: 2 },
    { corretor: "Max Igor", confirmadas: 18, aguardando: 2, naoEntrou: 2 },
    { corretor: "João 3.16", confirmadas: 9, aguardando: 2, naoEntrou: 1 },
    { corretor: "Oracilio Corrêa", confirmadas: 6, aguardando: 1, naoEntrou: 0 },
    { corretor: "Marcelo", confirmadas: 4, aguardando: 1, naoEntrou: 0 },
    { corretor: "Genilson", confirmadas: 3, aguardando: 0, naoEntrou: 1 },
    { corretor: "Kari", confirmadas: 1, aguardando: 1, naoEntrou: 0 },
  ],
};

/**
 * Recalcula a estimativa para um período PERSONALIZADO (data inicial e
 * final escolhidas pelo Rafael): parte da base de 30 dias e escala os
 * números pela fração de dias do intervalo escolhido, reordenando pelo
 * total de confirmadas. Continua sendo estimativa de exemplo — a contagem
 * real, venda a venda, começa quando os grupos forem conectados (aí o
 * intervalo filtra as marcações de verdade, com a mesma regra das 4h).
 */
export function aplicarPeriodoPersonalizado(
  linhas30: LinhaRanking[],
  dias: number
): LinhaRanking[] {
  const d = Math.max(1, Math.min(92, Math.round(dias) || 1));
  const fator = d / 30;
  return linhas30
    .map((l) => ({
      ...l,
      confirmadas: Math.round(l.confirmadas * fator),
      aguardando: Math.round(l.aguardando * fator),
      naoEntrou: Math.round(l.naoEntrou * fator),
    }))
    .sort((a, b) => b.confirmadas - a.confirmadas);
}

/**
 * Aplica a regra das 4 horas (prazo editável): venda só entra no ranking
 * quando confirma no mapa oficial. Se o prazo vence e o mapa novo volta sem
 * atualizar o lote, a venda "não entra". Mexer no prazo recalcula a
 * estimativa: prazo menor empurra parte do "aguardando" para "não entrou";
 * prazo maior devolve parte do "não entrou" para "aguardando".
 */
export function aplicarRegraPrazo(linhas: LinhaRanking[], prazoHoras: number): LinhaRanking[] {
  return linhas.map((l) => {
    let aguardando = l.aguardando;
    let naoEntrou = l.naoEntrou;
    if (prazoHoras < 4) {
      const extra = Math.round((aguardando * (4 - prazoHoras)) / 8);
      aguardando -= extra;
      naoEntrou += extra;
    } else if (prazoHoras > 4) {
      const volta = Math.round((naoEntrou * Math.min(prazoHoras - 4, 8)) / 8);
      naoEntrou -= volta;
      aguardando += volta;
    }
    return { ...l, aguardando: Math.max(0, aguardando), naoEntrou: Math.max(0, naoEntrou) };
  });
}

// ── Grupos monitorados ───────────────────────────────────────────────────────

export interface GrupoMonitorado {
  grupo: string;
  empreendimento: string;
  estado: string;
}

export const GRUPOS_MONITORADOS: GrupoMonitorado[] = [
  { grupo: "REALIZA ALENQUER", empreendimento: "PAES DE CARVALHO", estado: "Aguardando conexão" },
  { grupo: "Agenda & Cadastros", empreendimento: "PAES DE CARVALHO", estado: "Aguardando conexão" },
];
