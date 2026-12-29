// ── ROTAÇÃO DO MAPA EM TELA CHEIA (pedido do Rafael, 29/12/2026) ────
// Na tela cheia do Monitoramento com o aparelho em RETRATO, a camada
// gira 90° por CSS (rotate(90deg)) pra ficar em PAISAGEM — no iPhone o
// Safari não deixa a página travar a orientação, então quem gira é a
// própria tela. Se ele virar o aparelho pra paisagem, o CSS sai e a
// vista fica normal (sem dupla rotação).
//
// O problema que mora aqui: com um ancestral girado, as coordenadas
// cruas do toque (clientX/clientY) e o getBoundingClientRect (que
// devolve a caixa envolvente JÁ girada) NÃO estão no espaço em que o
// mapa desenha (o espaço local, de layout, sem rotação). Toda a
// matemática de gestos do MapaToque (toque, arrasto, pinça) trabalha
// no espaço local — estas funções convertem a fronteira:
//
// · tamanho da visão = o tamanho LOCAL (offsetWidth/offsetHeight),
//   nunca o da caixa girada;
// · ponto da tela → ponto local, com a inversa da rotação de +90°.
//
// Geometria da rotação de +90° (CSS, sentido horário na tela) sobre um
// elemento de tamanho local (L × A) cuja caixa girada ocupa (A × L):
//   local (0,0)     ← canto SUPERIOR DIREITO da caixa girada
//   local (L,A)     ← canto INFERIOR ESQUERDO da caixa girada
//   localX = clientY − topoDaCaixa
//   localY = A − (clientX − esquerdaDaCaixa)
// E um arrasto na tela (dx, dy) vira, no espaço local, (dy, −dx) —
// consequência direta das fórmulas acima (o teste trava isso).

export interface CaixaTela {
  /** getBoundingClientRect().left do elemento do mapa. */
  esq: number;
  /** getBoundingClientRect().top do elemento do mapa. */
  topo: number;
  /** getBoundingClientRect().width (da caixa envolvente, girada ou não). */
  largura: number;
  /** getBoundingClientRect().height (da caixa envolvente, girada ou não). */
  altura: number;
}

/** Tamanho da visão no espaço em que o mapa desenha. */
export function tamanhoDaVisao(girado: boolean, caixa: CaixaTela, localW: number, localH: number): { w: number; h: number } {
  return girado ? { w: localW, h: localH } : { w: caixa.largura, h: caixa.altura };
}

/** Ponto do toque (clientX/clientY) convertido pro espaço do mapa. */
export function pontoDaVisao(girado: boolean, caixa: CaixaTela, localH: number, clientX: number, clientY: number): { x: number; y: number } {
  if (!girado) return { x: clientX - caixa.esq, y: clientY - caixa.topo };
  return { x: clientY - caixa.topo, y: localH - (clientX - caixa.esq) };
}
