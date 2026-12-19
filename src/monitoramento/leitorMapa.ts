// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — LEITOR DE MAPA (leitura visual por cor nas coordenadas).
//
// O mapa oficial continua sendo o PDF/imagem original, INTACTO. As bolinhas
// vivem numa camada separada, presas às coordenadas conhecidas de cada lote
// (mapaPontos / bolinhas.json). Quando chega um mapa novo, este leitor
// amostra a COR na coordenada de cada lote (serve bolinha pintada ou o lote
// inteiro pintado), traduz a cor pela LEGENDA CONFIGURÁVEL e devolve o
// status de cada lote com nível de confiança (alta/média/baixa).
//
// Regras do Rafael:
// - Nenhum significado de cor é fixo no código: a legenda é configuração.
// - Amostragem por JANELA (comando refinado dele): em cada lote, uma janela
//   de ~9×9 px no centro da coordenada oficial — nunca um pixel só. Contam
//   os pixels CLARAMENTE vermelhos e CLARAMENTE verdes/azuis (folga entre
//   os canais R/G/B); vence a cor com mais pixels. Vermelho = vendido;
//   verde OU azul = disponível (conferir a legenda do próprio mapa).
// - Saída por lote em três estados: V (vendido), D (disponível) ou ?
//   (sem cor clara). O "?" NUNCA é adivinhado: mantém o status anterior e
//   vai para a lista de conferência.
// - A leitura só vale se o TOTAL de lotes lidos bater com o total
//   conhecido do mapa (ex.: Paes = 208). Se não bater — ou se o desenho
//   estiver diferente do conhecido (outra página/posição/escala, o que
//   aparece como incerteza em massa) — a leitura PARA e é sinalizada
//   "mapa divergente — não processar" (validarLeituraMapa), em vez de
//   improvisar posições.
// - Se a cor não bate com a legenda ou fica ambígua, o lote MANTÉM o status
//   anterior e vai para a fila de conferência — o sistema nunca adivinha.
// - Mapa novo NUNCA vira oficial sozinho: a versão nasce "aguardando
//   aprovação" e só o administrador aprova (ver novaVersaoMapa /
//   aprovarVersaoMapa). O arquivo original nunca é alterado.
// - PDF recortado/deslocado em relação às coordenadas → as amostras caem
//   fora das parcelas, a confiança desaba e tudo vai para conferência
//   (recalibração), em vez de chutar status.
//
// CAMINHO PREFERENCIAL (documentado, NÃO implementado): se o PDF for
// VETORIAL, ler os círculos/preenchimentos direto da estrutura do PDF é
// mais exato do que amostrar pixels. O renderizador atual
// (renderizadorMapaPdf.ts) entrega pixels renderizados, não os objetos
// vetoriais — por isso este leitor trabalha com a janela de pixels. Um
// futuro extrator vetorial pode alimentar o mesmo contrato (cor por lote,
// nas coordenadas oficiais) sem mudar o motor nem o relatório.
// ─────────────────────────────────────────────────────────────────────────────

import { chaveLote, normalizarTexto, type PontoOficial } from "./motor.js";

export interface CorRGB {
  r: number;
  g: number;
  b: number;
}

/**
 * Fonte de pixels desacoplada do formato do arquivo: quem chama sabe
 * renderizar o PDF/imagem e responder a cor de um ponto. Coordenadas em
 * PORCENTAGEM da imagem (0–100), o mesmo referencial de mapaPontos.
 */
export type AmostradorPixel = (xPercent: number, yPercent: number) => CorRGB;

export interface ItemLegenda {
  status: string;
  /** Cor representativa daquele status no mapa, em hex (#rrggbb). */
  hex: string;
}

/** Legenda padrão: vermelho = vendido; verde OU azul = disponível (regra do
 *  comando do Rafael — a legenda de cada mapa é conferida no próprio mapa e
 *  é configuração editável por empreendimento, tabela mon_config). O
 *  amarelo de "reservado" é o que o site/Rumo usa nas bolinhas. */
export const LEGENDA_PADRAO: ItemLegenda[] = [
  { status: "disponivel", hex: "#2563eb" },
  { status: "disponivel", hex: "#22c55e" },
  { status: "reservado", hex: "#f59e0b" },
  { status: "vendido", hex: "#dc2626" },
  { status: "indisponivel", hex: "#dc2626" },
  { status: "bloqueado", hex: "#dc2626" },
];

/** Folga mínima (em pontos de canal, 0–255) para uma cor ser CLARA:
 *  o canal dominante precisa passar os outros dois por essa folga. */
export const FOLGA_CANAIS_PADRAO = 60;

export type FamiliaCor = "vermelho" | "verde" | "azul" | "amarelo" | null;

/**
 * Família de uma cor pela folga entre canais (regra do comando):
 * - amarelo: R e G altos juntos e B bem abaixo (testado ANTES do vermelho,
 *   para o âmbar de "reservado" não cair no vermelho);
 * - vermelho/verde/azul: o canal dominante passa os outros dois pela folga;
 * - qualquer outra coisa (cinza, branco, preto, cor intermediária) = null,
 *   ou seja, SEM cor clara.
 */
export function familiaCor(
  cor: CorRGB,
  folga: number = FOLGA_CANAIS_PADRAO
): FamiliaCor {
  const { r, g, b } = cor;
  if (Math.min(r, g) - b >= 80 && Math.abs(r - g) <= 100) return "amarelo";
  if (r - Math.max(g, b) >= folga) return "vermelho";
  if (g - Math.max(r, b) >= folga) return "verde";
  if (b - Math.max(r, g) >= folga) return "azul";
  return null;
}

type LadoLeitura = "vendido" | "disponivel" | "reservado";

interface LadosLegenda {
  statusVendido: string;
  statusDisponivel: string;
  statusReservado: string | null;
  corVendido: CorRGB;
  corDisponivel: CorRGB;
  corReservado: CorRGB | null;
}

/** Deriva os "lados" da leitura a partir da legenda configurada: a família
 *  vermelha define o status de vendido; verde/azul, o de disponível;
 *  amarelo, o de reservado (quando a legenda tem). O primeiro item da
 *  legenda de cada família é o status canônico daquele lado. */
function ladosDaLegenda(legenda: ItemLegenda[]): LadosLegenda {
  let statusVendido: string | null = null;
  let statusDisponivel: string | null = null;
  let statusReservado: string | null = null;
  let corVendido: CorRGB | null = null;
  let corDisponivel: CorRGB | null = null;
  let corReservado: CorRGB | null = null;
  for (const item of legenda) {
    const rgb = hexParaRgb(item.hex);
    const fam = familiaCor(rgb);
    if (fam === "vermelho" && !statusVendido) {
      statusVendido = item.status;
      corVendido = rgb;
    } else if ((fam === "verde" || fam === "azul") && !statusDisponivel) {
      statusDisponivel = item.status;
      corDisponivel = rgb;
    } else if (fam === "amarelo" && !statusReservado) {
      statusReservado = item.status;
      corReservado = rgb;
    }
  }
  return {
    statusVendido: statusVendido ?? "vendido",
    statusDisponivel: statusDisponivel ?? "disponivel",
    statusReservado,
    corVendido: corVendido ?? hexParaRgb("#dc2626"),
    corDisponivel: corDisponivel ?? hexParaRgb("#2563eb"),
    corReservado,
  };
}

export function hexParaRgb(hex: string): CorRGB {
  const h = hex.replace("#", "");
  const n = parseInt(
    h.length === 3 ? h.split("").map((c) => c + c).join("") : h,
    16
  );
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function distanciaCor(a: CorRGB, b: CorRGB): number {
  return Math.sqrt(
    (a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2
  );
}

export type ConfiancaLeitura = "alta" | "media" | "baixa";

/** Saída em três estados do comando do Rafael: V, D ou ?. */
export type SimboloLeitura = "V" | "D" | "?";

/** Contagem de pixels por família de cor dentro da janela do lote. */
export interface ContagemCores {
  vermelho: number;
  verdeAzul: number;
  amarelo: number;
  indefinidos: number;
  total: number;
}

export interface LeituraLote {
  chave: string;
  quadra: string;
  lote: string;
  /** Status que a cor indica (null quando nenhuma cor clara vence). */
  statusDetectado: string | null;
  /** Status que vale: o detectado, ou o ANTERIOR quando a leitura é fraca. */
  statusFinal: string;
  /** V = vendido (vermelho venceu), D = disponível (verde/azul venceu),
   *  ? = sem cor clara (nunca adivinhar: vai para conferência). */
  simbolo: SimboloLeitura;
  /** Contagem de pixels da janela, por família de cor (a evidência). */
  contagem: ContagemCores;
  confianca: ConfiancaLeitura;
  /** true = manter status anterior e mandar para a fila de conferência. */
  precisaConferencia: boolean;
  corMedia: CorRGB;
  /** Distância média das amostras vencedoras até a cor da legenda. */
  distanciaMedia: number;
}

export interface OpcoesLeitura {
  /** Tamanho da janela de amostragem em PIXELS (padrão 9 → janela 9×9 no
   *  centro da coordenada oficial; nunca um pixel só). */
  janelaPx?: number;
  /** Dimensões da imagem renderizada: convertem a janela de px para %. */
  larguraImagemPx?: number;
  alturaImagemPx?: number;
  /** Meia-janela em % usada quando as dimensões em px não são informadas. */
  raioPercent?: number;
  /** Folga entre canais RGB para uma cor contar como clara (padrão 60). */
  folgaCanais?: number;
  /** @deprecated A decisão passou a ser por contagem de cores claras na
   *  janela; o campo fica aceito por compatibilidade com chamadores antigos. */
  toleranciaMaxima?: number;
}

export function lerMapa(
  amostrar: AmostradorPixel,
  pontos: PontoOficial[],
  legenda: ItemLegenda[] = LEGENDA_PADRAO,
  opcoes: OpcoesLeitura = {}
): LeituraLote[] {
  const janelaPx = opcoes.janelaPx ?? 9;
  const folga = opcoes.folgaCanais ?? FOLGA_CANAIS_PADRAO;
  // Janela em %: com as dimensões da imagem, converte os px da janela;
  // sem elas, usa a meia-janela em % (padrão histórico do leitor).
  let hx: number;
  let hy: number;
  if (opcoes.larguraImagemPx && opcoes.alturaImagemPx) {
    hx = ((janelaPx / 2) / opcoes.larguraImagemPx) * 100;
    hy = ((janelaPx / 2) / opcoes.alturaImagemPx) * 100;
  } else {
    hx = hy = opcoes.raioPercent ?? 0.35;
  }
  const lados = ladosDaLegenda(legenda);
  // Grade 9×9 de amostras dentro da janela: aproxima a contagem de pixels
  // da janela 9×9 sem depender de um pixel só.
  const GRADE = 9;

  return pontos.map((ponto) => {
    const contagem: ContagemCores = {
      vermelho: 0,
      verdeAzul: 0,
      amarelo: 0,
      indefinidos: 0,
      total: 0,
    };
    const distancias: Record<LadoLeitura, number[]> = {
      vendido: [],
      disponivel: [],
      reservado: [],
    };
    let soma: CorRGB = { r: 0, g: 0, b: 0 };
    for (let i = 0; i < GRADE; i++) {
      for (let j = 0; j < GRADE; j++) {
        const dx = -hx + ((2 * hx * i) / (GRADE - 1));
        const dy = -hy + ((2 * hy * j) / (GRADE - 1));
        const x = Math.min(100, Math.max(0, ponto.xPercent + dx));
        const y = Math.min(100, Math.max(0, ponto.yPercent + dy));
        const cor = amostrar(x, y);
        soma = { r: soma.r + cor.r, g: soma.g + cor.g, b: soma.b + cor.b };
        contagem.total++;
        const fam = familiaCor(cor, folga);
        if (fam === "vermelho") {
          contagem.vermelho++;
          distancias.vendido.push(distanciaCor(cor, lados.corVendido));
        } else if (fam === "verde" || fam === "azul") {
          contagem.verdeAzul++;
          distancias.disponivel.push(distanciaCor(cor, lados.corDisponivel));
        } else if (fam === "amarelo") {
          contagem.amarelo++;
          if (lados.corReservado) {
            distancias.reservado.push(distanciaCor(cor, lados.corReservado));
          }
        } else {
          contagem.indefinidos++;
        }
      }
    }
    const corMedia: CorRGB = {
      r: Math.round(soma.r / contagem.total),
      g: Math.round(soma.g / contagem.total),
      b: Math.round(soma.b / contagem.total),
    };

    // Vence a cor com MAIS pixels; empate entre lados = sem vencedor.
    const candidatos: { lado: LadoLeitura; n: number }[] = [
      { lado: "vendido", n: contagem.vermelho },
      { lado: "disponivel", n: contagem.verdeAzul },
      { lado: "reservado", n: contagem.amarelo },
    ];
    candidatos.sort((a, b) => b.n - a.n);
    const topo = candidatos[0];
    const lado: LadoLeitura | null =
      topo.n > 0 && topo.n > candidatos[1].n ? topo.lado : null;
    const participacao = lado ? topo.n / contagem.total : 0;

    let confianca: ConfiancaLeitura;
    if (lado && participacao >= 0.8) confianca = "alta";
    else if (lado && participacao >= 0.6) confianca = "media";
    else confianca = "baixa";

    const statusDetectado =
      lado === "vendido"
        ? lados.statusVendido
        : lado === "disponivel"
          ? lados.statusDisponivel
          : lado === "reservado"
            ? lados.statusReservado
            : null;
    // Três estados do comando: só vermelho (V) e verde/azul (D) viram
    // proposta; reservado e qualquer indefinição saem como "?".
    const simbolo: SimboloLeitura =
      lado === "vendido" ? "V" : lado === "disponivel" ? "D" : "?";
    const precisaConferencia = confianca === "baixa" || simbolo === "?";
    const distVenc = lado ? distancias[lado] : [];
    const distanciaMedia = distVenc.length
      ? distVenc.reduce((a, b) => a + b, 0) / distVenc.length
      : -1;

    return {
      chave: chaveLote(ponto.quadra, ponto.lote),
      quadra: ponto.quadra,
      lote: ponto.lote,
      statusDetectado,
      statusFinal: precisaConferencia ? ponto.status : (statusDetectado as string),
      simbolo,
      contagem,
      confianca,
      precisaConferencia,
      corMedia,
      distanciaMedia,
    };
  });
}

// ── Validação da leitura inteira (total e desenho conhecido) ────────────────

export interface ValidacaoLeituraMapa {
  valida: boolean;
  /** Motivo da parada, quando a leitura é divergente (null se válida). */
  motivo: string | null;
  totalLido: number;
  totalEsperado: number | null;
  /** Lotes sem cor clara ("?") na leitura. */
  incertos: number;
  fracaoIncertos: number;
}

/**
 * A leitura só vale se o total de lotes lidos bater com o total conhecido
 * do mapa (Paes = 208). Se não bater — ou se os incertos passarem do
 * limiar (sinal de desenho diferente do conhecido: outra página, outra
 * posição, outra escala) — a leitura é DIVERGENTE e não pode ser
 * processada: nada de improvisar posições.
 */
export function validarLeituraMapa(
  leitura: LeituraLote[],
  totalEsperado?: number | null,
  opcoes: { limiarFracaoIncertos?: number } = {}
): ValidacaoLeituraMapa {
  const totalLido = leitura.length;
  const incertos = leitura.filter((l) => l.simbolo === "?").length;
  const fracaoIncertos = totalLido > 0 ? incertos / totalLido : 1;
  const base = {
    totalLido,
    totalEsperado: totalEsperado ?? null,
    incertos,
    fracaoIncertos,
  };
  if (totalEsperado != null && totalLido !== totalEsperado) {
    return {
      ...base,
      valida: false,
      motivo:
        `Total de lotes lidos (${totalLido}) não bate com o total conhecido ` +
        `do mapa (${totalEsperado}). Mapa divergente — não processar.`,
    };
  }
  const limiar = opcoes.limiarFracaoIncertos ?? 0.5;
  if (totalLido > 0 && fracaoIncertos > limiar) {
    return {
      ...base,
      valida: false,
      motivo:
        `${incertos} de ${totalLido} lotes sem cor clara ` +
        `(${Math.round(fracaoIncertos * 100)}%) — o desenho parece diferente ` +
        `do mapa conhecido (outra página, outra posição ou outra escala). ` +
        `Mapa divergente — não processar.`,
    };
  }
  return { ...base, valida: true, motivo: null };
}

// ── Comparação entre versões (o que mudou de uma versão para outra) ─────────

export interface MudancaMapa {
  chave: string;
  quadra: string;
  lote: string;
  statusAnterior: string;
  statusNovo: string;
  confianca: ConfiancaLeitura;
  precisaConferencia: boolean;
}

export function compararVersoes(
  anterior: PontoOficial[],
  leituraNova: LeituraLote[]
): MudancaMapa[] {
  const mapaAnterior = new Map<string, PontoOficial>();
  for (const p of anterior) mapaAnterior.set(chaveLote(p.quadra, p.lote), p);
  const mudancas: MudancaMapa[] = [];
  for (const leitura of leituraNova) {
    const antes = mapaAnterior.get(leitura.chave);
    if (!antes) continue;
    if (normalizarTexto(antes.status) !== normalizarTexto(leitura.statusFinal)) {
      mudancas.push({
        chave: leitura.chave,
        quadra: leitura.quadra,
        lote: leitura.lote,
        statusAnterior: antes.status,
        statusNovo: leitura.statusFinal,
        confianca: leitura.confianca,
        precisaConferencia: leitura.precisaConferencia,
      });
    }
  }
  return mudancas;
}

// ── Versões de mapa: aprovação é SEMPRE do administrador ────────────────────

export type StatusVersaoMapa =
  | "aguardando_aprovacao"
  | "oficial"
  | "substituida"
  | "rejeitada";

export interface VersaoMapa {
  id: string;
  empreendimentoId: string;
  arquivoNome: string;
  /** SHA-256 (ou outro hash) do arquivo recebido — prova de integridade. */
  hash: string;
  origem: "grupo" | "manual";
  status: StatusVersaoMapa;
  leitura: LeituraLote[];
  criadaEm: Date;
  aprovadoPor?: string;
  aprovadoEm?: Date;
}

/** Toda versão nova nasce AGUARDANDO APROVAÇÃO — nunca vira oficial sozinha. */
export function novaVersaoMapa(dados: {
  id: string;
  empreendimentoId: string;
  arquivoNome: string;
  hash: string;
  origem: "grupo" | "manual";
  leitura: LeituraLote[];
  criadaEm?: Date;
}): VersaoMapa {
  return {
    ...dados,
    status: "aguardando_aprovacao",
    criadaEm: dados.criadaEm ?? new Date(),
  };
}

export function aprovarVersaoMapa(
  versao: VersaoMapa,
  aprovadoPor: string,
  aprovadoEm: Date = new Date()
): VersaoMapa {
  return { ...versao, status: "oficial", aprovadoPor, aprovadoEm };
}
