// Menu lateral aberto: só a lista dele rola (26/12/2026). No iPhone o
// overflow: hidden não segura a tela de trás; quem segura é o toque.

/** A lista ainda tem para onde ir com esse movimento? dy > 0 = dedo descendo. */
export function podeRolar(l: { scrollTop: number; clientHeight: number; scrollHeight: number }, dy: number): boolean {
  if (l.scrollHeight <= l.clientHeight + 1) return false;
  return dy > 0 ? l.scrollTop > 0 : l.scrollTop + l.clientHeight < l.scrollHeight - 1;
}

/** Trava a página e devolve a função que solta. A página fica onde está. */
export function travarFundo(lista: () => HTMLElement | null): () => void {
  const raiz = document.documentElement, antes = raiz.style.overflow;
  let y = 0;
  const comecou = (e: TouchEvent) => { y = e.touches[0]?.clientY ?? 0; };
  const moveu = (e: TouchEvent) => {
    const agora = e.touches[0]?.clientY ?? 0, dy = agora - y, l = lista();
    y = agora;
    if (l?.contains(e.target as Node) && e.touches.length === 1 && podeRolar(l, dy)) return;
    if (e.cancelable) e.preventDefault();
  };
  raiz.style.overflow = "hidden";
  document.addEventListener("touchstart", comecou, { passive: true });
  document.addEventListener("touchmove", moveu, { passive: false });
  return () => {
    raiz.style.overflow = antes;
    document.removeEventListener("touchstart", comecou);
    document.removeEventListener("touchmove", moveu);
  };
}
