// ── PADRÃO DE TELA CHEIA DOS MAPAS (19/12/2026) ─────────────────────────
// Regra do Rafael: abriu o mapa, tocou em tela cheia → a tela ROTACIONA
// para PAISAGEM, em todos os mapas (mapa de lotes dos empreendimentos,
// mapa da aba Monitoramento, aba Chegar). Ao sair, destrava.
//
// Como funciona: entrar = Fullscreen API no elemento do mapa + tentativa
// de screen.orientation.lock("landscape"). A trava de orientação só
// existe onde o navegador suporta (Chrome/Android, com o elemento em
// tela cheia de verdade) — por isso o lock vem DEPOIS do fullscreen.
//
// LIMITAÇÃO DE PLATAFORMA (não prometer o impossível): no iOS Safari a
// página NÃO pode forçar rotação — iPhone nem aceita requestFullscreen
// em elementos comuns (só iPad aceita) e orientation.lock não existe.
// Nesses aparelhos a tela cheia abre como sempre abriu e acompanha a
// rotação física do aparelho: o usuário gira o celular e o mapa gira
// junto. Todas as chamadas aqui são "tente e siga" (catch vazio).

export function travarPaisagem() {
  try {
    const p = (screen.orientation as any)?.lock?.("landscape");
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {}
}

export function destravarOrientacao() {
  try {
    (screen.orientation as any)?.unlock?.();
  } catch {}
}

// Entra em tela cheia no elemento e, com a tela cheia ativa, trava em
// paisagem. Se qualquer etapa não for suportada, o mapa continua no modo
// anterior (camada própria), sem erro.
export async function entrarTelaCheiaPaisagem(el: HTMLElement | null | undefined) {
  if (!el) return;
  try {
    const r = (el as any).requestFullscreen?.();
    if (r && typeof r.catch === "function") await r.catch(() => {});
  } catch {}
  travarPaisagem();
}

// Sai da tela cheia (se quem está nela é o elemento esperado ou um filho
// dele) e destrava a orientação.
export function sairTelaCheiaPaisagem(el: HTMLElement | null | undefined) {
  try {
    const fs = document.fullscreenElement;
    if (fs && el && (fs === el || el.contains(fs))) {
      const r = document.exitFullscreen();
      if (r && typeof (r as any).catch === "function") (r as any).catch(() => {});
    }
  } catch {}
  destravarOrientacao();
}
