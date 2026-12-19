// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — CALIBRAÇÃO DA LEITURA DE MAPAS (protocolo do Rafael).
//
// Este módulo NÃO lê pixels: ele organiza o protocolo que torna a leitura
// do leitorMapa.ts confiável e repetível:
//
// 1. ANTES DE LER: identificar o empreendimento, o total de lotes esperado
//    e a LEGENDA DO PRÓPRIO MAPA. A cor de "disponível" VARIA por mapa:
//    em alguns é VERDE; em outros (Vitória Régia, Mararu) é AZUL. Os perfis
//    de legenda por empreendimento moram aqui (PERFIS_LEGENDA) — nunca
//    assumir a cor sem conferir o perfil/legenda do mapa em mãos.
// 2. A ÁREA DA LEGENDA nunca conta como lote: as coordenadas lidas são as
//    oficiais dos lotes, e `checarPontosNaLegenda` garante que nenhum
//    ponto oficial cai dentro de uma região de legenda conhecida.
// 3. MÉTODO EXATO PRIMEIRO: se o PDF for vetorial, extrair os círculos/
//    preenchimentos e ligar cada bolinha ao lote mais próximo é mais exato
//    que amostrar pixels. A EXTRAÇÃO dos vetores do PDF ainda NÃO está
//    implementada nesta stack (o renderizador atual entrega pixels via
//    pdfjs) — o que existe aqui é o CONTRATO (BolinhaVetorial +
//    ligarBolinhasAosLotes): quando um extrator existir, ele alimenta
//    este mesmo caminho sem mudar o motor nem o relatório. Sem fingimento:
//    enquanto não há extrator, a leitura oficial é a por pixels.
// 4. VALIDAÇÃO + IMAGEM DE CONFERÊNCIA: `gerarMarcasConferencia` produz as
//    marcas (V/D/?) por lote para desenhar sobre o mapa — é a imagem que o
//    Rafael bate o olho antes de qualquer gravação.
// 5. CALIBRAÇÃO: `compararComGabarito` compara a leitura com uma resposta
//    conhecida, lote por lote, e classifica a causa provável de cada erro.
//    O resultado vira um PERFIL DE CALIBRAÇÃO salvo por empreendimento
//    (montarPerfilCalibracao) — legenda usada, janela, folgas e acertos —
//    para não recalibrar do zero a cada mapa novo do mesmo empreendimento.
//
// Nada aqui grava no banco: leitura e calibração só preparam o relatório.
// Quem grava é o Rafael, depois de aprovar.
// ─────────────────────────────────────────────────────────────────────────────

import { chaveLote, type PontoOficial } from "./motor.js";
import {
  familiaCor,
  hexParaRgb,
  type ItemLegenda,
  type LeituraLote,
} from "./leitorMapa.js";

// ── 1. Perfis de legenda por empreendimento ─────────────────────────────────

export type CorDisponivel = "verde" | "azul";

export interface PerfilLegendaEmpreendimento {
  /** Chave de busca: nome do empreendimento normalizado (sem acento, minúsculo). */
  chaveBusca: string;
  empreendimentoNome: string;
  /** Cor de "vendido" é sempre vermelho nos mapas conhecidos. */
  hexVendido: string;
  /** A cor de "disponível" VARIA: verde em alguns mapas, azul em outros. */
  corDisponivel: CorDisponivel;
  hexDisponivel: string;
  /** Cor de "reservado" quando o mapa a usa (amarelo, no padrão do Rumo). */
  hexReservado?: string;
  /** De onde saiu a legenda (ex.: "legenda impressa no próprio mapa"). */
  fonteLegenda: string;
}

/**
 * Perfis conhecidos. Vitória Régia e Mararu: vermelho = vendido, AZUL =
 * disponível. Padrão dos demais: vermelho = vendido, VERDE = disponível.
 * Ao receber um mapa novo, conferir a legenda impressa nele e, se for um
 * empreendimento sem perfil, criar o perfil ANTES de ler.
 */
export const PERFIS_LEGENDA: PerfilLegendaEmpreendimento[] = [
  {
    chaveBusca: "mararu",
    empreendimentoNome: "Mararu (Mararu Ville / Mararu Ville 2)",
    hexVendido: "#dc2626",
    corDisponivel: "azul",
    hexDisponivel: "#2563eb",
    hexReservado: "#f59e0b",
    fonteLegenda: "Perfil do Rafael: nos mapas do Mararu, disponível é AZUL.",
  },
  {
    chaveBusca: "vitoria regia",
    empreendimentoNome: "Vitória Régia",
    hexVendido: "#dc2626",
    corDisponivel: "azul",
    hexDisponivel: "#2563eb",
    hexReservado: "#f59e0b",
    fonteLegenda: "Perfil do Rafael: no Vitória Régia, disponível é AZUL.",
  },
  {
    chaveBusca: "paes de carvalho",
    empreendimentoNome: "Paes de Carvalho",
    hexVendido: "#dc2626",
    corDisponivel: "verde",
    hexDisponivel: "#22c55e",
    fonteLegenda: "Legenda padrão (verde = disponível); conferir no mapa recebido.",
  },
];

export const PERFIL_LEGENDA_PADRAO: PerfilLegendaEmpreendimento = {
  chaveBusca: "",
  empreendimentoNome: "(padrão)",
  hexVendido: "#dc2626",
  corDisponivel: "verde",
  hexDisponivel: "#22c55e",
  fonteLegenda: "Padrão: vermelho = vendido, VERDE = disponível.",
};

function normalizarBusca(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/** Perfil de legenda do empreendimento (ou o padrão, se não houver perfil). */
export function perfilLegendaPara(
  empreendimentoNome: string
): PerfilLegendaEmpreendimento {
  const busca = normalizarBusca(empreendimentoNome);
  return (
    PERFIS_LEGENDA.find((p) => busca.includes(p.chaveBusca)) ??
    PERFIL_LEGENDA_PADRAO
  );
}

/** Monta a legenda (formato do leitorMapa) a partir do perfil. */
export function legendaDoPerfil(
  perfil: PerfilLegendaEmpreendimento
): ItemLegenda[] {
  const legenda: ItemLegenda[] = [
    { status: "disponivel", hex: perfil.hexDisponivel },
    { status: "vendido", hex: perfil.hexVendido },
    { status: "indisponivel", hex: perfil.hexVendido },
    { status: "bloqueado", hex: perfil.hexVendido },
  ];
  if (perfil.hexReservado) {
    legenda.splice(1, 0, { status: "reservado", hex: perfil.hexReservado });
  }
  return legenda;
}

// ── 2. Área da legenda nunca é lote ─────────────────────────────────────────

/** Região retangular da imagem (em %) ocupada pela legenda/quadro do mapa. */
export interface RegiaoExcluida {
  rotulo: string;
  xMinPercent: number;
  xMaxPercent: number;
  yMinPercent: number;
  yMaxPercent: number;
}

export interface ChecagemLegenda {
  ok: boolean;
  /** Pontos oficiais que caem dentro de alguma região de legenda. */
  pontosNaLegenda: { chave: string; quadra: string; lote: string; rotulo: string }[];
}

/**
 * Garante que nenhum ponto oficial cai na área da legenda. Como a leitura
 * só acontece nas coordenadas oficiais, quadrados de legenda nunca são
 * contados como lote — esta checagem é a prova: se algum ponto cair numa
 * região de legenda conhecida, a calibração daquele mapa está errada e a
 * leitura deve parar para revisão das coordenadas.
 */
export function checarPontosNaLegenda(
  pontos: PontoOficial[],
  regioes: RegiaoExcluida[]
): ChecagemLegenda {
  const pontosNaLegenda: ChecagemLegenda["pontosNaLegenda"] = [];
  for (const p of pontos) {
    for (const r of regioes) {
      if (
        p.xPercent >= r.xMinPercent &&
        p.xPercent <= r.xMaxPercent &&
        p.yPercent >= r.yMinPercent &&
        p.yPercent <= r.yMaxPercent
      ) {
        pontosNaLegenda.push({
          chave: chaveLote(p.quadra, p.lote),
          quadra: p.quadra,
          lote: p.lote,
          rotulo: r.rotulo,
        });
      }
    }
  }
  return { ok: pontosNaLegenda.length === 0, pontosNaLegenda };
}

// ── 3. Método exato (PDF vetorial): contrato, extração ainda não implementada ─

/** Um círculo/preenchimento extraído da estrutura vetorial de um PDF. */
export interface BolinhaVetorial {
  xPercent: number;
  yPercent: number;
  /** Cor do preenchimento em hex (#rrggbb). */
  hex: string;
  raioPercent?: number;
}

/**
 * Contrato de um futuro extrator vetorial: recebe os bytes do PDF e
 * devolve as bolinhas com posição e cor exatas.
 *
 * ESTADO HONESTO: nenhum extrator implementa esta interface hoje. O
 * renderizador do projeto (renderizadorMapaPdf.ts) usa pdfjs para
 * RENDERIZAR pixels; extrair os operadores vetoriais (círculos e
 * preenchimentos com cor) exigiria interpretar a lista de operadores do
 * pdfjs, peça que ainda não existe. Quando existir, ela implementa esta
 * interface e `ligarBolinhasAosLotes` faz o resto — sem mudar o motor.
 */
export type ExtratorVetorialMapa = (pdf: Uint8Array) => Promise<BolinhaVetorial[]>;

export interface LigacaoVetorial {
  chave: string;
  quadra: string;
  lote: string;
  /** Status indicado pela família da cor da bolinha (null = cor sem família clara). */
  statusDetectado: string | null;
  distanciaPercent: number;
}

/**
 * Liga cada bolinha vetorial ao lote oficial MAIS PRÓXIMO (dentro da
 * distância máxima) e traduz a cor pela legenda do perfil. Bolinhas longe
 * de qualquer lote (ex.: os quadrados da própria legenda) são devolvidas
 * à parte, em `semLote` — nunca forçadas para um lote.
 */
export function ligarBolinhasAosLotes(
  bolinhas: BolinhaVetorial[],
  pontos: PontoOficial[],
  perfil: PerfilLegendaEmpreendimento,
  distanciaMaxPercent = 2
): { ligacoes: LigacaoVetorial[]; semLote: BolinhaVetorial[] } {
  const corVendido = familiaCor(hexParaRgb(perfil.hexVendido));
  const corDisponivel = familiaCor(hexParaRgb(perfil.hexDisponivel));
  void corVendido;
  void corDisponivel;
  const ligacoes: LigacaoVetorial[] = [];
  const semLote: BolinhaVetorial[] = [];
  for (const b of bolinhas) {
    let melhor: PontoOficial | null = null;
    let melhorDist = Infinity;
    for (const p of pontos) {
      const d = Math.hypot(p.xPercent - b.xPercent, p.yPercent - b.yPercent);
      if (d < melhorDist) {
        melhorDist = d;
        melhor = p;
      }
    }
    if (!melhor || melhorDist > distanciaMaxPercent) {
      semLote.push(b);
      continue;
    }
    const fam = familiaCor(hexParaRgb(b.hex));
    const statusDetectado =
      fam === "vermelho"
        ? "vendido"
        : fam === "verde" || fam === "azul"
          ? "disponivel"
          : fam === "amarelo"
            ? "reservado"
            : null;
    ligacoes.push({
      chave: chaveLote(melhor.quadra, melhor.lote),
      quadra: melhor.quadra,
      lote: melhor.lote,
      statusDetectado,
      distanciaPercent: melhorDist,
    });
  }
  return { ligacoes, semLote };
}

// ── 4. Imagem de conferência: as marcas V/D/? por lote ──────────────────────

export interface MarcaConferencia {
  chave: string;
  quadra: string;
  lote: string;
  xPercent: number;
  yPercent: number;
  simbolo: "V" | "D" | "?";
}

/**
 * Marcas para desenhar SOBRE o mapa (a imagem de conferência que o Rafael
 * bate o olho): uma letra por lote lido, na coordenada oficial. Este
 * módulo só produz os dados das marcas — quem desenha é a tela/canvas (ou
 * o script de calibração), sobre uma CÓPIA do mapa; o original não muda.
 *
 * PADRÃO VISUAL FIXO da bolinha de conferência (correção de 19/12/2026 —
 * Rafael: "nas bolinhas, o contorno branco não está fixo"): quem desenhar
 * estas marcas usa SEMPRE as mesmas frações da largura da imagem, para
 * todos os lotes e todos os mapas — nada em pixel fixo de tela:
 * diâmetro total da bolinha (com o anel) = 0,5% da largura; anel branco
 * = 25% do diâmetro (fração calibrada por medição: com 15% o anel
 * pequeno do Mararu, 1,35px, virava cinza na redução da imagem); letra
 * = 45% do diâmetro, centrada na coordenada, cabendo no miolo colorido.
 * (Referência da implementação: imagem_conferencia() em
 * calibracao/calibracao-sintetica.py.)
 */
export function gerarMarcasConferencia(
  leitura: LeituraLote[],
  pontos: PontoOficial[]
): MarcaConferencia[] {
  const porChave = new Map(pontos.map((p) => [chaveLote(p.quadra, p.lote), p]));
  const marcas: MarcaConferencia[] = [];
  for (const l of leitura) {
    const p = porChave.get(l.chave);
    if (!p) continue;
    marcas.push({
      chave: l.chave,
      quadra: l.quadra,
      lote: l.lote,
      xPercent: p.xPercent,
      yPercent: p.yPercent,
      simbolo: l.simbolo,
    });
  }
  return marcas;
}

// ── 5. Calibração: leitura × gabarito, erro a erro ──────────────────────────

export type CausaProvavelErro =
  | "sem-cor-clara" // "?" — número/linha por cima ou janela fora do centro
  | "cor-contraria-forte" // venceu a cor oposta com folga — legenda errada p/ o mapa?
  | "janela-borda-ou-vizinho" // venceu a cor oposta por pouco — borda/vizinho na janela
  | "indefinido";

export interface ErroCalibracao {
  chave: string;
  quadra: string;
  lote: string;
  statusEsperado: string;
  statusLido: string | null;
  simbolo: "V" | "D" | "?";
  causaProvavel: CausaProvavelErro;
  detalheCausa: string;
}

export interface ResultadoCalibracao {
  total: number;
  acertos: number;
  /** Erros de verdade: leu V onde era D ou D onde era V. */
  erros: ErroCalibracao[];
  /** "?" — não são erros de chute (o leitor nunca chuta), mas exigem olho humano. */
  incertos: ErroCalibracao[];
  taxaAcerto: number;
}

function ladoDoStatus(status: string): "vendido" | "disponivel" | "outro" {
  const s = status
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  if (s === "vendido" || s === "indisponivel" || s === "bloqueado") return "vendido";
  if (s === "disponivel") return "disponivel";
  return "outro";
}

/**
 * Compara a leitura com a resposta conhecida (gabarito), lote por lote.
 * Acerto = mesmo lado (vendido × disponível). "?" entra em `incertos`,
 * separado dos erros. Cada divergência ganha uma causa provável a partir
 * da contagem de pixels da janela (a evidência que o leitor guardou).
 */
export function compararComGabarito(
  leitura: LeituraLote[],
  gabarito: Map<string, string>
): ResultadoCalibracao {
  const erros: ErroCalibracao[] = [];
  const incertos: ErroCalibracao[] = [];
  let acertos = 0;
  for (const l of leitura) {
    const esperado = gabarito.get(l.chave);
    if (esperado === undefined) continue;
    const ladoEsperado = ladoDoStatus(esperado);
    const ladoLido = l.statusDetectado ? ladoDoStatus(l.statusDetectado) : null;
    if (ladoLido !== null && ladoLido === ladoEsperado) {
      acertos++;
      continue;
    }
    const participacaoVencedora =
      l.contagem.total > 0
        ? Math.max(l.contagem.vermelho, l.contagem.verdeAzul, l.contagem.amarelo) /
          l.contagem.total
        : 0;
    let causa: CausaProvavelErro;
    let detalhe: string;
    if (l.simbolo === "?" || ladoLido === null) {
      causa = "sem-cor-clara";
      detalhe =
        "Janela sem cor clara: provável número do lote ou linha do desenho " +
        "por cima da bolinha, ou janela fora do centro do lote.";
    } else if (participacaoVencedora >= 0.8) {
      causa = "cor-contraria-forte";
      detalhe =
        "A cor oposta venceu com folga (>=80% da janela): provável legenda " +
        "errada para este mapa ou pintura divergente do gabarito neste lote.";
    } else {
      causa = "janela-borda-ou-vizinho";
      detalhe =
        "A cor oposta venceu por pouco: provável borda do lote ou bolinha " +
        "vizinha dentro da janela — ajustar centro/raio de amostragem.";
    }
    const item: ErroCalibracao = {
      chave: l.chave,
      quadra: l.quadra,
      lote: l.lote,
      statusEsperado: esperado,
      statusLido: l.statusDetectado,
      simbolo: l.simbolo,
      causaProvavel: causa,
      detalheCausa: detalhe,
    };
    if (l.simbolo === "?" || ladoLido === null) incertos.push(item);
    else erros.push(item);
  }
  const total = acertos + erros.length + incertos.length;
  return {
    total,
    acertos,
    erros,
    incertos,
    taxaAcerto: total > 0 ? acertos / total : 0,
  };
}

// ── Perfil de calibração salvo (um arquivo por empreendimento) ──────────────

export interface PerfilCalibracao {
  empreendimento: string;
  /** Fonte das coordenadas/fonte do mapa usado na calibração. */
  fonteMapa: string;
  dimensoesImagemPx: { largura: number; altura: number } | null;
  legenda: {
    vendido: string;
    disponivel: string;
    corDisponivel: CorDisponivel;
    fonteLegenda: string;
  };
  parametros: {
    janelaPx: number;
    folgaCanais: number;
    raioBolinhaPintadaPx: number | null;
  };
  totalEsperado: number;
  resultado: {
    acertos: number;
    erros: number;
    incertos: number;
    taxaAcerto: number;
  };
  iteracoes: string[];
  calibradoEm: string;
}

/** Monta o objeto do perfil de calibração (quem salva em arquivo é a rotina de calibração). */
export function montarPerfilCalibracao(dados: {
  empreendimento: string;
  fonteMapa: string;
  dimensoesImagemPx: { largura: number; altura: number } | null;
  perfilLegenda: PerfilLegendaEmpreendimento;
  janelaPx: number;
  folgaCanais: number;
  raioBolinhaPintadaPx: number | null;
  totalEsperado: number;
  resultado: ResultadoCalibracao;
  iteracoes: string[];
  calibradoEm?: Date;
}): PerfilCalibracao {
  return {
    empreendimento: dados.empreendimento,
    fonteMapa: dados.fonteMapa,
    dimensoesImagemPx: dados.dimensoesImagemPx,
    legenda: {
      vendido: dados.perfilLegenda.hexVendido,
      disponivel: dados.perfilLegenda.hexDisponivel,
      corDisponivel: dados.perfilLegenda.corDisponivel,
      fonteLegenda: dados.perfilLegenda.fonteLegenda,
    },
    parametros: {
      janelaPx: dados.janelaPx,
      folgaCanais: dados.folgaCanais,
      raioBolinhaPintadaPx: dados.raioBolinhaPintadaPx,
    },
    totalEsperado: dados.totalEsperado,
    resultado: {
      acertos: dados.resultado.acertos,
      erros: dados.resultado.erros.length,
      incertos: dados.resultado.incertos.length,
      taxaAcerto: dados.resultado.taxaAcerto,
    },
    iteracoes: dados.iteracoes,
    calibradoEm: (dados.calibradoEm ?? new Date()).toISOString(),
  };
}
