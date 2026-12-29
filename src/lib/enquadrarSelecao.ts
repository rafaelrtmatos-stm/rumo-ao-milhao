// ── ENQUADRAMENTO DA SELEÇÃO NO MAPA (pedido do Rafael, 29/12/2026 13:21) ──
// Ao selecionar lote(s) no Monitoramento, o cartão da seleção flutua
// sobre o rodapé do mapa e o lote marcado some atrás dele ("não
// consigo ver o lote que eu marquei"). A vista então se ajusta pra
// TODOS os selecionados caberem na ÁREA LIVRE (a parte do mapa que o
// cartão não cobre):
//   · poucos lotes (até LIMITE_PAN_SEM_ZOOM) → só desloca (pan),
//     mantendo o zoom, sempre que o conjunto couber assim;
//   · mais de 5 lotes — ou quando o conjunto não cabe no zoom
//     atual — → afasta o zoom (zoom out) até caber, com respiro.
// Se já está tudo visível na área livre, devolve null: NÃO mexe na
// vista (nada de pulo desnecessário). A matemática é pura e testada
// (enquadrarSelecao.test.ts); quem anima é o MapaToque, pelo voo
// (transform CSS), e quem mede a altura do cartão é a tela.
//
// Limite honesto: o alvo respeita as travas de borda do pintar()
// (a vista não passa de meia tela além do mundo — a mesma trava
// dos gestos, compartilhada com o Ver Mapa). Num mapa bem mais
// largo que alto (o Paes: 1000×250) visto de longe na tela normal
// (baixa), essa trava deixa o desenho perto do centro vertical da
// área TODA do mapa; uma seleção que ocupe quase a altura inteira
// do desenho pode então encostar a última fileira no cartão mesmo
// após o ajuste — é o máximo que a trava permite sem afrouxá-la
// pros gestos. Em tela cheia (área livre alta), o mesmo conjunto
// cabe inteiro.

export interface VistaMapa {
  /** Escala: px de tela por unidade do mundo (o `e` do MapaToque). */
  e: number;
  /** Canto esquerdo da vista, em unidades do mundo (o `x` do viewBox). */
  x: number;
  /** Canto superior da vista, em unidades do mundo (o `y` do viewBox). */
  y: number;
}

export interface CaixaSelecao {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Até quantos lotes selecionados o ajuste é só deslocar, sem zoom. */
export const LIMITE_PAN_SEM_ZOOM = 5;

export function vistaParaSelecao(p: {
  vista: VistaMapa;
  /** Caixa envolvente dos selecionados, em unidades do mundo. */
  caixa: CaixaSelecao;
  /** Tamanho da área do mapa, em px locais (o espaço do desenho). */
  telaW: number;
  telaH: number;
  /** Px da base do mapa cobertos pelo cartão/botões flutuantes. */
  reservaBaixo: number;
  /** Quantos lotes estão selecionados. */
  n: number;
  /** Tamanho do mundo (1000 × altura do desenho). */
  mundoW: number;
  mundoH: number;
  /** Respiro (px de tela) entre a seleção e as bordas da área livre. */
  margemPx?: number;
}): VistaMapa | null {
  const margem = p.margemPx ?? 14;
  const livreW = Math.max(40, p.telaW);
  const livreH = Math.max(40, p.telaH - Math.max(0, p.reservaBaixo));
  const { vista } = p;
  const bw = Math.max(0, p.caixa.x1 - p.caixa.x0);
  const bh = Math.max(0, p.caixa.y1 - p.caixa.y0);
  // A caixa na tela, na vista atual: já está inteira na área livre?
  const sx0 = (p.caixa.x0 - vista.x) * vista.e;
  const sy0 = (p.caixa.y0 - vista.y) * vista.e;
  const sx1 = sx0 + bw * vista.e;
  const sy1 = sy0 + bh * vista.e;
  if (sx0 >= margem && sy0 >= margem && sx1 <= livreW - margem && sy1 <= livreH - margem) return null;

  // Zoom alvo: mantém o atual quando dá pra resolver só com o
  // deslocamento; afasta quando são muitos lotes ou a caixa não
  // cabe na área livre no zoom atual — e só o necessário pra caber.
  let e2 = vista.e;
  const cabeNoZoomAtual = bw * e2 <= livreW - 2 * margem && bh * e2 <= livreH - 2 * margem;
  if (p.n > LIMITE_PAN_SEM_ZOOM || !cabeNoZoomAtual) {
    const eFit = Math.min(
      bw > 0 ? (livreW - 2 * margem) / bw : Infinity,
      bh > 0 ? (livreH - 2 * margem) / bh : Infinity,
    );
    if (Number.isFinite(eFit)) e2 = Math.min(e2, eFit);
  }
  // A mesma trava de zoom mínimo dos gestos/botões do MapaToque:
  // a vista nunca mostra mais que 1400 unidades de largura.
  e2 = Math.max(p.telaW / 1400, e2);

  // Deslocamento mínimo: prende a posição atual da caixa (já na
  // escala nova) dentro da área livre; se a caixa é maior que a
  // área livre (trava do zoom mínimo), centra o que couber.
  const alvo = (pos: number, tam: number, livre: number) => {
    if (tam <= livre - 2 * margem) return Math.min(Math.max(pos, margem), livre - margem - tam);
    return (livre - tam) / 2;
  };
  const tx = alvo((p.caixa.x0 - vista.x) * e2, bw * e2, livreW);
  const ty = alvo((p.caixa.y0 - vista.y) * e2, bh * e2, livreH);
  let x2 = p.caixa.x0 - tx / e2;
  let y2 = p.caixa.y0 - ty / e2;
  // As mesmas travas do pintar() do MapaToque: a vista pode passar
  // no máximo meia tela além das bordas do mundo.
  const w2 = p.telaW / e2, h2 = p.telaH / e2;
  x2 = Math.min(p.mundoW - w2 / 2, Math.max(-w2 / 2, x2));
  y2 = Math.min(p.mundoH - h2 / 2, Math.max(-h2 / 2, y2));
  if (Math.abs(e2 - vista.e) < 1e-9 && Math.abs(x2 - vista.x) < 1e-6 && Math.abs(y2 - vista.y) < 1e-6) return null;
  return { e: e2, x: x2, y: y2 };
}
