// ─────────────────────────────────────────────────────────────────────────────
// ZOOM DO LEITOR DE PDF DA ABA WHATSAPP (23/12/2026)
// Pedido do Rafael: ao abrir a prévia de um PDF, o zoom é SÓ no
// PDF — "não na caixa, não no aplicativo". O app mantém a trava
// global de zoom de viewport (sem zoom fora dos mapas); aqui mora
// só a MATEMÁTICA pura do leitor (pinça, botões, toque duplo,
// escala de renderização e âncora de rolagem), testável sem DOM.
// O gesto em si vive no componente LeitorPdf (WhatsappApp.tsx),
// contido no contêiner do visualizador (touch-action: none), pra
// nenhum movimento vazar pra página de trás.
// ─────────────────────────────────────────────────────────────────────────────

/** Zoom 1 = página encaixada na largura da caixa (sem zoom). */
export const PDF_ZOOM_MIN = 1;
export const PDF_ZOOM_MAX = 5;
/** Passo multiplicativo dos botões +/−. */
export const PDF_ZOOM_PASSO = 1.25;
/** Toque duplo alterna entre o encaixe (1) e este zoom. */
export const PDF_ZOOM_TOQUE_DUPLO = 2;
/** Teto da escala efetiva de renderização (com DPR) — acima disso
 *  o canvas explode em memória sem ganho visível de nitidez. */
export const PDF_ESCALA_RENDER_MAX = 4;
/** DPR usado na renderização: no máximo 2 (nitidez de tela retina
 *  sem multiplicar o custo à toa). */
export const PDF_DPR_MAX = 2;

/** Mantém o zoom dentro de [MIN, MAX]; valor inválido vira MIN. */
export function limitarZoom(z: number): number {
  if (!Number.isFinite(z)) return PDF_ZOOM_MIN;
  return Math.min(PDF_ZOOM_MAX, Math.max(PDF_ZOOM_MIN, z));
}

/** Distância euclidiana entre dois pontos de toque. */
export function distanciaEntrePontos(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/**
 * Zoom a partir da pinça: o zoom cresce na proporção em que os
 * dedos se afastam (distância atual ÷ distância inicial), sempre
 * limitado. Distância inicial inválida (0) devolve o zoom inicial.
 */
export function zoomDaPinca(
  zoomInicial: number,
  distanciaInicial: number,
  distanciaAtual: number
): number {
  if (!(distanciaInicial > 0)) return limitarZoom(zoomInicial);
  return limitarZoom(zoomInicial * (distanciaAtual / distanciaInicial));
}

/** Botões +/−: multiplica ou divide pelo passo, limitado. */
export function zoomDoBotao(zoom: number, direcao: 1 | -1): number {
  return limitarZoom(
    direcao === 1 ? zoom * PDF_ZOOM_PASSO : zoom / PDF_ZOOM_PASSO
  );
}

/** Toque duplo: com qualquer zoom aplicado, volta pro encaixe;
 *  no encaixe, vai pro zoom de leitura (TOQUE_DUPLO). */
export function zoomDoToqueDuplo(zoom: number): number {
  return zoom > PDF_ZOOM_MIN + 0.01 ? PDF_ZOOM_MIN : PDF_ZOOM_TOQUE_DUPLO;
}

/**
 * Escala de encaixe: quanto multiplicar a largura natural da
 * página (em pontos do PDF) pra ela caber na largura da caixa.
 * Medida inválida devolve 1 (neutro) em vez de escala zero.
 */
export function escalaAjuste(larguraPagina: number, larguraCaixa: number): number {
  if (!(larguraPagina > 0) || !(larguraCaixa > 0)) return 1;
  return larguraCaixa / larguraPagina;
}

/**
 * Escala efetiva passada pro pdfjs: encaixe × zoom × DPR (DPR
 * limitado a PDF_DPR_MAX), com teto absoluto de nitidez.
 */
export function escalaDeRenderizacao(
  ajuste: number,
  zoom: number,
  dpr: number
): number {
  const dprOk = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, PDF_DPR_MAX) : 1;
  const bruta = ajuste * limitarZoom(zoom) * dprOk;
  if (!(bruta > 0)) return 1;
  return Math.min(bruta, PDF_ESCALA_RENDER_MAX);
}

/**
 * Âncora de rolagem na troca de zoom: mantém parado o ponto do
 * conteúdo que está sob `centro` (posição no visor, em px).
 * Nova rolagem = (rolagem + centro) × (zoomDepois ÷ zoomAntes)
 * − centro; nunca negativa.
 */
export function rolagemAncora(
  rolagem: number,
  centro: number,
  zoomAntes: number,
  zoomDepois: number
): number {
  if (!(zoomAntes > 0) || !(zoomDepois > 0)) return Math.max(0, rolagem);
  return Math.max(0, (rolagem + centro) * (zoomDepois / zoomAntes) - centro);
}
