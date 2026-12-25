// Área segura da conversa aberta no celular (25/12/2026).
// No app instalado do iPhone (tela inicial), o visualViewport vem
// menor que a tela pela altura da barra do relógio: o quadro
// terminava antes do fim e sobrava uma faixa escura embaixo.

/** Faixa que o iOS desfoca logo abaixo da barra do relógio (px). */
export const RESPIRO_TOPO_IOS = 30;

/** Diferença maior que isto é teclado aberto, não barra do relógio. */
const MAIOR_BARRA_PX = 100;

export function ehAppInstaladoIos(): boolean {
  return (
    typeof navigator !== "undefined" &&
    (navigator as { standalone?: boolean }).standalone === true
  );
}

export function medidasDoQuadro(m: {
  offsetTop: number;
  alturaVisivel: number;
  larguraVisivel: number;
  telaLargura: number;
  telaAltura: number;
  appInstaladoIos: boolean;
}): { topo: number; altura: number } {
  const topo = Math.max(0, Math.round(m.offsetTop));
  const visivel = Math.round(m.alturaVisivel);
  if (!m.appInstaladoIos || topo > 0) return { topo, altura: visivel };
  // No iPhone, screen não gira junto com o aparelho.
  const deitado = m.larguraVisivel > m.alturaVisivel + MAIOR_BARRA_PX;
  const tela = deitado
    ? Math.min(m.telaLargura, m.telaAltura)
    : Math.max(m.telaLargura, m.telaAltura);
  const falta = tela - visivel;
  return { topo, altura: falta > 0 && falta <= MAIOR_BARRA_PX ? tela : visivel };
}
