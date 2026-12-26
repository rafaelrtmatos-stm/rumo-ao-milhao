import React from 'react';
import { LIMITE_PUXAR, camposDeTexto, descidaDoPuxar } from '../lib/atualizarApp';

type Fase = 'parado' | 'puxando' | 'soltar' | 'atualizando' | 'ok' | 'erro';

/** O toque pode virar "puxar"? Só com a página no topo e nada por cima. */
function toqueServe(alvo: Element | null): boolean {
  if (!alvo || window.scrollY > 0) return false;
  if (document.body.classList.contains('sem-puxar-atualizar')) return false;
  if (document.querySelector('.fixed.inset-0, .app-mapa-fs-ativo')) return false;
  const main = document.querySelector('.app-main');
  if (!main || !(main.contains(alvo))) return false;
  if (alvo.closest('.leaflet-container, input, textarea, select, [contenteditable="true"]')) return false;
  // Mapa dos lotes (touch-action: none) e listas internas já roladas.
  for (let e: Element | null = alvo; e && e !== main; e = e.parentElement) {
    if (e.scrollTop > 0) return false;
    if (getComputedStyle(e).touchAction === 'none') return false;
  }
  // Tela com formulário aberto: um arrasto sem querer não pode mexer nela.
  return camposDeTexto(main).length < 3;
}

export function PuxarParaAtualizar({ ativo, onAtualizar }: {
  ativo: boolean;
  /** Devolve o texto final; lançar erro mostra a mensagem do erro. */
  onAtualizar: () => Promise<string>;
}) {
  const [fase, setFase] = React.useState<Fase>('parado');
  const [texto, setTexto] = React.useState('');
  const caixa = React.useRef<HTMLDivElement>(null);
  const icone = React.useRef<SVGSVGElement>(null);
  const ocupado = React.useRef(false);
  const atualizar = React.useRef(onAtualizar);
  atualizar.current = onAtualizar;

  const mover = (px: number, animar: boolean) => {
    if (!caixa.current) return;
    caixa.current.style.transition = animar ? 'transform .25s ease, opacity .25s ease' : 'none';
    caixa.current.style.transform = `translate(-50%, ${px - 56}px)`;
    caixa.current.style.opacity = String(Math.min(1, px / 40));
    if (icone.current) icone.current.style.transform = `rotate(${px * 4}deg)`;
  };

  // Sem isto o Android recarrega o app inteiro por conta própria.
  React.useEffect(() => {
    const raiz = document.documentElement;
    const antes = raiz.style.overscrollBehaviorY;
    raiz.style.overscrollBehaviorY = 'contain';
    return () => { raiz.style.overscrollBehaviorY = antes; };
  }, []);

  React.useEffect(() => {
    if (!ativo) return;
    let x0 = 0, y0 = 0, desc = 0;
    let modo: 'nada' | 'vendo' | 'puxando' = 'nada';
    let timer: ReturnType<typeof setTimeout> | undefined;

    const inicio = (e: TouchEvent) => {
      modo = 'nada';
      if (ocupado.current || e.touches.length !== 1) return;
      if (!toqueServe(e.target as Element | null)) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; desc = 0;
      modo = 'vendo';
    };
    const movimento = (e: TouchEvent) => {
      if (modo === 'nada') return;
      if (e.touches.length !== 1) { cancelar(); return; }
      const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
      if (modo === 'vendo') {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dy <= 0 || Math.abs(dx) > dy || window.scrollY > 0) { modo = 'nada'; return; }
        modo = 'puxando';
      }
      if (e.cancelable) e.preventDefault();
      desc = descidaDoPuxar(dy);
      mover(desc, false);
      setFase(desc >= LIMITE_PUXAR ? 'soltar' : 'puxando');
    };
    const cancelar = () => {
      if (modo === 'puxando') { mover(0, true); setFase('parado'); }
      modo = 'nada';
    };
    const fim = async () => {
      if (modo !== 'puxando' || desc < LIMITE_PUXAR) { cancelar(); return; }
      modo = 'nada';
      ocupado.current = true;
      if (icone.current) icone.current.style.transform = '';
      setFase('atualizando');
      mover(LIMITE_PUXAR, true);
      if (icone.current) icone.current.style.transform = '';
      let espera = 1400;
      try {
        setTexto(await atualizar.current());
        setFase('ok');
      } catch (err: any) {
        // Só frase escrita por nós; erro técnico em inglês vira a frase padrão.
        setTexto((err?.name === 'Error' && err.message) || 'Não consegui atualizar agora. Tente de novo.');
        setFase('erro');
        espera = 3200;
      }
      timer = setTimeout(() => { mover(0, true); setFase('parado'); ocupado.current = false; }, espera);
    };

    window.addEventListener('touchstart', inicio, { passive: true });
    window.addEventListener('touchmove', movimento, { passive: false });
    window.addEventListener('touchend', fim);
    window.addEventListener('touchcancel', cancelar);
    return () => {
      window.removeEventListener('touchstart', inicio);
      window.removeEventListener('touchmove', movimento);
      window.removeEventListener('touchend', fim);
      window.removeEventListener('touchcancel', cancelar);
      if (timer) { clearTimeout(timer); mover(0, false); setFase('parado'); ocupado.current = false; }
    };
  }, [ativo]);

  const rotulo = fase === 'soltar' ? 'Solte para atualizar'
    : fase === 'atualizando' ? 'Atualizando…'
    : fase === 'ok' || fase === 'erro' ? texto
    : 'Puxe para atualizar';
  return (
    <div
      ref={caixa}
      role="status"
      aria-hidden={fase === 'parado'}
      className={`no-print pointer-events-none fixed left-1/2 z-[45] flex w-max max-w-[88vw] items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-bold shadow-lg ${
        fase === 'erro' ? 'border-amber-200 bg-amber-50 text-amber-800' : fase === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-700'
      }`}
      style={{ top: 'calc(5.5rem + env(safe-area-inset-top, 0px))', transform: 'translate(-50%, -56px)', opacity: 0 }}
    >
      {fase === 'ok' ? <span aria-hidden>✓</span> : fase === 'erro' ? <span aria-hidden>!</span> : (
        <svg ref={icone} className={`shrink-0 ${fase === 'atualizando' ? 'animate-spin' : ''}`} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v5h-5" />
        </svg>
      )}
      <span className={fase === 'erro' ? '' : 'whitespace-nowrap'}>{rotulo}</span>
    </div>
  );
}
