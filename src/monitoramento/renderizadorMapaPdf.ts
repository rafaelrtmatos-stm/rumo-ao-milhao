// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — RENDERIZADOR DO PDF DO MAPA (a peça que alimenta o leitor).
//
// Fecha o desenho do leitorMapa.ts: o leitor recebe um AmostradorPixel
// (x%, y% → cor RGB) e não sabe de onde os pixels vieram. Este arquivo é
// quem renderiza o PDF oficial com pdfjs (já dependência do projeto, mesmo
// padrão do App.tsx: worker local via ?url, teto de 8192px por dimensão) e
// devolve o amostrador pronto para lerMapa().
//
// Regras:
// - O PDF original NUNCA é alterado: trabalhamos sobre uma cópia dos bytes
//   (o pdfjs consome/destaca o buffer que recebe — o App.tsx já fazia
//   buffer.slice(0) pelo mesmo motivo).
// - Os pixels são lidos UMA vez (getImageData) e o amostrador responde da
//   memória; o canvas é descartado depois.
// - Limites de canvas mobile respeitados: teto de dimensão (8192px, como no
//   App.tsx) E teto de área (~16,7 Mpx, limite de canvas do Safari iOS) —
//   estourar qualquer um dos dois faz o navegador devolver canvas em branco.
// - pdfjs entra por import dinâmico: este módulo pode ser importado em Node
//   (testes do amostrador puro) sem DOM/canvas, e no navegador o pdfjs só
//   carrega quando um mapa é de fato renderizado (fora do bundle inicial).
// ─────────────────────────────────────────────────────────────────────────────

import type { AmostradorPixel, CorRGB } from "./leitorMapa.js";

/** Teto de largura/altura do canvas — mesmo limite usado no App.tsx. */
export const LIMITE_DIMENSAO_PX = 8192;
/** Teto de área do canvas (limite do Safari iOS: 16.777.216 px). */
export const LIMITE_AREA_PX = 16_777_216;
/** Largura alvo padrão: resolução de sobra para amostrar bolinhas/lotes
 *  pintados sem chegar perto dos limites de canvas mobile. */
export const LARGURA_ALVO_PADRAO_PX = 3000;

// ── Amostrador puro (testável em Node, sem DOM) ──────────────────────────────

/** ImageData-like: serve o ImageData do canvas e qualquer buffer RGBA. */
export interface DadosPixels {
  data: Uint8ClampedArray | Uint8Array | readonly number[];
  width: number;
  height: number;
}

/**
 * Cria o AmostradorPixel a partir de pixels RGBA já lidos.
 * Coordenadas em porcentagem (0–100, referencial de mapaPontos), convertidas
 * para o pixel correspondente e limitadas às bordas: 0% = primeiro pixel,
 * 100% = último pixel, fora da faixa cai na borda mais próxima e NaN/infinito
 * é tratado como 0 (o leitor já limita, isto é só cinto de segurança).
 * O canal alfa é ignorado — quem renderiza pinta fundo branco antes.
 */
export function criarAmostradorDePixels(dados: DadosPixels): AmostradorPixel {
  const { data, width, height } = dados;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error(
      `Dados de pixels inválidos: largura/altura devem ser inteiros positivos (veio ${width}x${height}).`
    );
  }
  if (!data || data.length < width * height * 4) {
    throw new Error(
      `Dados de pixels inválidos: buffer RGBA curto demais para ${width}x${height} ` +
        `(esperado ao menos ${width * height * 4} bytes, veio ${data?.length ?? 0}).`
    );
  }

  const paraPixel = (percent: number, tamanho: number): number => {
    const p = Number.isFinite(percent) ? percent : 0;
    const px = Math.floor((p / 100) * tamanho);
    return Math.min(tamanho - 1, Math.max(0, px));
  };

  return (xPercent: number, yPercent: number): CorRGB => {
    const x = paraPixel(xPercent, width);
    const y = paraPixel(yPercent, height);
    const i = (y * width + x) * 4;
    return { r: data[i], g: data[i + 1], b: data[i + 2] };
  };
}

// ── Escala de renderização (pura, testável) ──────────────────────────────────

export interface OpcoesRenderizacao {
  /** Página a renderizar (1 = primeira; fora da faixa cai na borda). */
  pagina?: number;
  /** Largura alvo em px (padrão LARGURA_ALVO_PADRAO_PX). */
  larguraAlvoPx?: number;
  /** Teto de cada dimensão do canvas (padrão LIMITE_DIMENSAO_PX). */
  limiteDimensaoPx?: number;
  /** Teto de área do canvas em px (padrão LIMITE_AREA_PX). */
  limiteAreaPx?: number;
}

const positivoOu = (valor: number | undefined, padrao: number): number =>
  typeof valor === "number" && Number.isFinite(valor) && valor > 0
    ? valor
    : padrao;

/**
 * Escala para renderizar uma página de larguraBase x alturaBase (viewport
 * em escala 1, em pontos do PDF) mirando a largura alvo sem estourar o teto
 * de dimensão nem o de área. Como o PDF é vetorial, escala > 1 é render de
 * verdade (não é ampliar bitmap), então página pequena sobe até a largura
 * alvo; página gigante desce até caber nos limites.
 */
export function calcularEscalaRenderizacao(
  larguraBase: number,
  alturaBase: number,
  opcoes: OpcoesRenderizacao = {}
): number {
  if (
    !Number.isFinite(larguraBase) ||
    !Number.isFinite(alturaBase) ||
    larguraBase <= 0 ||
    alturaBase <= 0
  ) {
    throw new Error(
      `Dimensões da página inválidas para renderizar: ${larguraBase}x${alturaBase}.`
    );
  }
  const larguraAlvo = positivoOu(opcoes.larguraAlvoPx, LARGURA_ALVO_PADRAO_PX);
  const limiteDimensao = positivoOu(opcoes.limiteDimensaoPx, LIMITE_DIMENSAO_PX);
  const limiteArea = positivoOu(opcoes.limiteAreaPx, LIMITE_AREA_PX);

  return Math.min(
    larguraAlvo / larguraBase,
    limiteDimensao / Math.max(larguraBase, alturaBase),
    Math.sqrt(limiteArea / (larguraBase * alturaBase))
  );
}

// ── Validação dos bytes (pura, testável) ─────────────────────────────────────

/**
 * Confere se os bytes parecem um PDF (assinatura %PDF- no início do arquivo,
 * tolerando lixo antes dela como a especificação permite). Erro claro e
 * imediato em vez de deixar o pdfjs falhar com mensagem críptica.
 */
export function validarBytesPdf(bytes: Uint8Array): void {
  if (!bytes || bytes.length === 0) {
    throw new Error("PDF vazio: nenhum byte recebido para renderizar o mapa.");
  }
  const assinatura = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
  const limite = Math.min(bytes.length - assinatura.length, 1024);
  let achou = false;
  for (let i = 0; i <= limite && !achou; i++) {
    achou = assinatura.every((b, j) => bytes[i + j] === b);
  }
  if (!achou) {
    throw new Error(
      "O arquivo recebido não parece um PDF (assinatura %PDF- não encontrada)."
    );
  }
}

// ── Renderização no navegador ────────────────────────────────────────────────

export interface MapaRenderizado {
  /** Pronto para passar a lerMapa(amostrar, pontos, legenda). */
  amostrar: AmostradorPixel;
  largura: number;
  altura: number;
  /** Total de páginas do PDF. */
  paginas: number;
  /** Página efetivamente renderizada (após limitar à faixa válida). */
  pagina: number;
}

/**
 * Renderiza uma página do PDF do mapa (padrão: a primeira) e devolve o
 * amostrador de pixels. Só roda no navegador (precisa de canvas); em Node
 * lança erro claro — os testes cobrem o amostrador/escala/validação puros.
 * O arquivo original não é tocado: renderiza sobre uma cópia dos bytes.
 */
export async function renderizarMapaPdf(
  entrada: ArrayBuffer | Uint8Array,
  opcoes: OpcoesRenderizacao = {}
): Promise<MapaRenderizado> {
  if (!entrada || (entrada as ArrayBuffer).byteLength === 0) {
    throw new Error("PDF vazio: nenhum byte recebido para renderizar o mapa.");
  }
  // Cópia: o pdfjs destaca (detach) o buffer que recebe; o original fica
  // intacto para hash/arquivo/aprovação.
  const bytes =
    entrada instanceof Uint8Array
      ? entrada.slice()
      : new Uint8Array(entrada).slice();
  validarBytesPdf(bytes);

  if (typeof document === "undefined") {
    throw new Error(
      "renderizarMapaPdf só roda no navegador (precisa de canvas); " +
        "em Node use criarAmostradorDePixels com pixels já lidos."
    );
  }

  // Import dinâmico: pdfjs fora do bundle inicial e fora do caminho dos
  // testes em Node. Mesmo padrão do App.tsx (worker local via ?url).
  const pdfjsLib: any = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.js?url"))
    .default;
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
  }

  let pdfDoc: any = null;
  try {
    pdfDoc = await pdfjsLib.getDocument({ data: bytes }).promise;
    const paginas: number = pdfDoc.numPages;
    const pagina = Math.min(
      Math.max(1, Math.floor(opcoes.pagina ?? 1) || 1),
      paginas
    );
    const page = await pdfDoc.getPage(pagina);
    try {
      const base = page.getViewport({ scale: 1 });
      const escala = calcularEscalaRenderizacao(base.width, base.height, opcoes);
      const viewport = page.getViewport({ scale: escala });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        throw new Error("Não foi possível criar o canvas para renderizar o mapa.");
      }
      // Fundo branco: área transparente do PDF lê como branco (como no
      // visualizador), não como preto — senão o amostrador veria uma cor
      // que não existe no mapa.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;

      // Leitura única: daqui em diante o amostrador responde da memória.
      const imagem = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return {
        amostrar: criarAmostradorDePixels(imagem),
        largura: canvas.width,
        altura: canvas.height,
        paginas,
        pagina,
      };
    } finally {
      page.cleanup?.();
    }
  } catch (e: any) {
    if (e instanceof Error && /canvas|Dimensões/.test(e.message)) throw e;
    throw new Error(
      `Não foi possível renderizar o PDF do mapa: ${e?.message || e}`
    );
  } finally {
    // Os pixels já foram copiados pelo getImageData; libera o documento.
    try {
      await pdfDoc?.destroy?.();
    } catch {
      /* liberar é best-effort */
    }
  }
}
