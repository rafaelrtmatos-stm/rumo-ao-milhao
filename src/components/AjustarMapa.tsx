// Cortar e girar o mapa antes de ler as bolinhas (pedido do Rafael, 31/12/2026).
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCcw, RotateCw } from "lucide-react";
import { girar, girarCorte, INTEIRO, puxar, semAjuste, tamanhoFinal, type Corte, type Giro } from "../lib/ajusteMapa";

/** Pinta o pedaço escolhido, já girado. */
function pintar(cv: HTMLCanvasElement, img: HTMLImageElement, g: Giro, c: Corte, area: number) {
  const W = img.naturalWidth, H = img.naturalHeight, t = tamanhoFinal(W, H, g, c, area);
  cv.width = t.w; cv.height = t.h;
  const x = cv.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, t.w, t.h);
  x.imageSmoothingQuality = "high";
  const w = (g % 180 ? H : W) * t.k, h = (g % 180 ? W : H) * t.k;
  x.translate(w / 2 - c.x * w, h / 2 - c.y * h);
  x.rotate((g * Math.PI) / 180);
  x.drawImage(img, (-W * t.k) / 2, (-H * t.k) / 2, W * t.k, H * t.k);
}

const PEGAS: [string, number, number][] = [["nw", 0, 0], ["ne", 1, 0], ["sw", 0, 1], ["se", 1, 1], ["n", 0.5, 0], ["s", 0.5, 1], ["w", 0, 0.5], ["e", 1, 0.5]];

export default function AjustarMapa({ img, giroInicial, inicio, onVoltar, onPronto }: {
  img: HTMLImageElement;
  /** Giro que deixa o mapa igual aos lotes do sistema. */
  giroInicial: Giro;
  /** Ajuste de antes, quando ele volta para mexer de novo. */
  inicio: { giro: Giro; corte: Corte } | null;
  onVoltar: () => void;
  /** `blob` nulo: não cortou nem girou, vale o arquivo como veio. */
  onPronto: (blob: Blob | null, ajuste: { giro: Giro; corte: Corte }) => void;
}) {
  const [giro, setGiro] = useState<Giro>(inicio?.giro ?? giroInicial), [corte, setCorte] = useState<Corte>(inicio?.corte ?? INTEIRO);
  const [area, setArea] = useState({ w: 0, h: 0 }), [fazendo, setFazendo] = useState(false), [erro, setErro] = useState("");
  const caixa = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), gesto = useRef<{ id: number; pega: string; x: number; y: number; c: Corte } | null>(null);
  useLayoutEffect(() => {
    const e = caixa.current!, medir = () => setArea({ w: e.clientWidth - 40, h: e.clientHeight - 40 });
    medir();
    const o = new ResizeObserver(medir);
    o.observe(e);
    return () => o.disconnect();
  }, []);
  useEffect(() => { if (cv.current) pintar(cv.current, img, giro, INTEIRO, 2.2e6); }, [img, giro]);
  const deitou = giro % 180 !== 0, pw = deitou ? img.naturalHeight : img.naturalWidth, ph = deitou ? img.naturalWidth : img.naturalHeight;
  const k = Math.min(area.w / pw, area.h / ph), w = Math.max(0, pw * k), h = Math.max(0, ph * k);
  const virar = (por: 90 | -90) => { setGiro((g) => girar(g, por)); setCorte((c) => girarCorte(c, por)); };
  const desce = (pega: string) => (e: React.PointerEvent) => {
    if (gesto.current) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    gesto.current = { id: e.pointerId, pega, x: e.clientX, y: e.clientY, c: corte };
  };
  const anda = (e: React.PointerEvent) => { const g = gesto.current; if (g && g.id === e.pointerId && w && h) setCorte(puxar(g.c, g.pega, (e.clientX - g.x) / w, (e.clientY - g.y) / h)); };
  const solta = (e: React.PointerEvent) => { if (gesto.current?.id === e.pointerId) gesto.current = null; };
  const gestos = (pega: string) => ({ onPointerDown: desce(pega), onPointerMove: anda, onPointerUp: solta, onPointerCancel: solta });
  const pronto = async () => {
    if (semAjuste(giro, corte)) { onPronto(null, { giro, corte }); return; }
    setFazendo(true); setErro("");
    // Deixa a tela mostrar "Preparando" antes do trabalho pesado.
    await new Promise((r) => setTimeout(r, 30));
    const c = document.createElement("canvas");
    pintar(c, img, giro, corte, 16e6);
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.93));
    c.width = c.height = 0;
    if (b) onPronto(b, { giro, corte }); else { setFazendo(false); setErro("Não consegui cortar o mapa. Tente de novo."); }
  };
  const claro = "min-h-[48px] rounded-full border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 disabled:opacity-40 flex items-center justify-center gap-2";
  return <>
    <div ref={caixa} className="relative flex-1 min-h-0 bg-slate-800 overflow-hidden flex items-center justify-center" style={{ touchAction: "none" }}>
      <div className="relative select-none" style={{ width: w, height: h }} data-ajuste>
        <canvas ref={cv} role="img" aria-label="Mapa escolhido" className="absolute inset-0 w-full h-full" />
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute" style={{ left: `${corte.x * 100}%`, top: `${corte.y * 100}%`, width: `${corte.w * 100}%`, height: `${corte.h * 100}%`, boxShadow: "0 0 0 4000px rgba(15,23,42,.62)" }} />
        </div>
        <div {...gestos("move")} className="absolute border-2 border-white cursor-move" style={{ left: `${corte.x * 100}%`, top: `${corte.y * 100}%`, width: `${corte.w * 100}%`, height: `${corte.h * 100}%`, touchAction: "none", boxShadow: "0 0 0 1px rgba(15,23,42,.7)" }}>
          {PEGAS.map(([p, x, y]) => {
            const canto = p.length === 2;
            return (
              <div key={p} {...gestos(p)} data-pega={p} className="absolute flex items-center justify-center" style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: 44, height: 44, marginLeft: -22, marginTop: -22, touchAction: "none", zIndex: canto ? 2 : 1, cursor: `${p}-resize` }}>
                <span className="block bg-white border-2 border-[#1f3010]" style={canto ? { width: 20, height: 20, borderRadius: 6 } : p === "n" || p === "s" ? { width: 30, height: 9, borderRadius: 5 } : { width: 9, height: 30, borderRadius: 5 }} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
    <div className="shrink-0 border-t border-slate-200 px-4 py-3"><div className="max-w-2xl mx-auto space-y-2.5">
      <p className="text-[15px] text-slate-700">{giroInicial && giro === giroInicial ? <><b className="text-slate-900">Virei o mapa para ficar como no sistema.</b> Puxe os cantos para cortar.</> : "Gire se precisar e puxe os cantos para cortar o que não é lote."}</p>
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={fazendo} onClick={() => virar(-90)} className={claro}><RotateCcw size={18} aria-hidden /> Girar à esquerda</button>
        <button type="button" disabled={fazendo} onClick={() => virar(90)} className={claro}><RotateCw size={18} aria-hidden /> Girar à direita</button>
      </div>
      <button type="button" disabled={fazendo} onClick={() => void pronto()} className="w-full min-h-[50px] rounded-full bg-[#1f3010] px-5 text-[15px] font-bold text-white disabled:opacity-60">{fazendo ? "Preparando o mapa…" : "Ler as bolinhas"}</button>
      <div className="flex justify-between">
        <button type="button" disabled={fazendo} onClick={onVoltar} className="min-h-[44px] text-sm font-bold text-slate-700 underline">Escolher outro mapa</button>
        <button type="button" disabled={fazendo || semAjuste(giro, corte)} onClick={() => { setGiro(0); setCorte(INTEIRO); }} className="min-h-[44px] text-sm font-bold text-slate-700 underline disabled:opacity-40">Desfazer ajustes</button>
      </div>
    </div></div>
  </>;
}
