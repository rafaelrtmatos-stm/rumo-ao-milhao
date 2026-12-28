// Mapa de tocar em lotes: pinça sem limite, arrasta com um dedo e o toque
// pega a bolinha mais perto (pedido do Rafael, 25/12/2026).
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";

export interface PontoMapa {
  k: string;
  quadra: string;
  lote: string;
  /** 0 a 100, da imagem. */
  x: number;
  y: number;
}
export interface Bola {
  cor: string;
  /** Metade direita (vendido por um corretor: metade a cor dele, metade vermelho). */
  metade?: string;
  /** contando = anel; vencida = risco; duvida = "?". */
  marca?: "contando" | "vencida" | "duvida";
}
export interface MapaToqueRef {
  mostrar: (k: string, margemEmbaixo: number) => void;
  /** Aproxima e põe o lote no meio. */
  focar: (k: string) => void;
}

export function pontosDoMapa(dev: any): PontoMapa[] {
  const parte = (v: any) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
  return ((dev?.mapaPontos || []) as any[])
    .map((p) => ({ k: `${parte(p?.quadra)}-${parte(p?.lote)}`, quadra: parte(p?.quadra), lote: parte(p?.lote), x: Number(p?.xPercent), y: Number(p?.yPercent) }))
    .filter((p) => p.quadra && p.lote && Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** Desenho de uma bolinha, com o centro em 0,0 e raio r. */
export function DesenhoBola({ bola, r, escolhida }: { bola: Bola; r: number; escolhida?: boolean }) {
  const R = r * 0.84;
  return (
    <>
      {escolhida && <><circle r={r * 1.85} fill="#16a34a" /><circle r={r * 1.5} fill="#fff" /></>}
      {bola.marca === "contando" ? <><circle r={r * 1.42} fill="#0f172a" /><circle r={r * 1.2} fill="#fff" /></> : <circle r={r} fill="#fff" />}
      <circle r={R} fill={bola.cor} />
      {bola.metade && <path d={`M0 ${-R}A${R} ${R} 0 0 1 0 ${R}Z`} fill={bola.metade} />}
      {bola.marca === "vencida" && (
        <><line x1={-R * 0.75} y1={R * 0.75} x2={R * 0.75} y2={-R * 0.75} stroke="#0f172a" strokeWidth={r * 0.52} /><line x1={-R * 0.75} y1={R * 0.75} x2={R * 0.75} y2={-R * 0.75} stroke="#fff" strokeWidth={r * 0.26} /></>
      )}
      {bola.marca === "duvida" && (
        <text y={r * 0.56} fontSize={r * 1.6} fontWeight={800} fill="#fff" stroke="#0f172a" strokeWidth={r * 0.34} paintOrder="stroke" textAnchor="middle">?</text>
      )}
      {escolhida && (
        <g>
          <circle cx={r * 1.08} cy={-r * 1.08} r={r * 0.54} fill="#16a34a" stroke="#fff" strokeWidth={r * 0.14} />
          <path d={`M${r * 0.86} ${-r * 1.07} l${r * 0.16} ${r * 0.17} l${r * 0.3} ${-r * 0.34}`} fill="none" stroke="#fff" strokeWidth={r * 0.17} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </>
  );
}

export const MapaToque = forwardRef<MapaToqueRef, {
  dev: any;
  bolas: Record<string, Bola>;
  escolhidos?: string[];
  onTocar?: (p: PontoMapa) => void;
  /** Toque longe das bolinhas (0 a 100, da imagem). */
  onVazio?: (x: number, y: number) => void;
  /** Texto dentro da bolinha. */
  rotulos?: Record<string, string>;
  className?: string;
}>(({ dev, bolas, escolhidos, onTocar, onVazio, rotulos, className }, ref) => {
  const pontos = useMemo(() => pontosDoMapa(dev), [dev]);
  const [natural, setNatural] = useState<[number, number]>([Number(dev?.mapaImagemNaturalWidth) || 0, Number(dev?.mapaImagemNaturalHeight) || 0]);
  const altura = natural[0] && natural[1] ? (1000 * natural[1]) / natural[0] : 700;
  const area = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const v = useRef({ e: 1, x: 0, y: 0, pronto: false });
  const url = String(dev?.mapaImagemUrl || dev?.mapaImagemBase64 || "");

  // Raio: menos da metade da distância até a bolinha vizinha.
  const raio = useMemo(() => {
    const am = pontos.filter((_, i) => i % Math.max(1, Math.floor(pontos.length / 80)) === 0);
    const ds = am.map((a) => {
      let m = Infinity;
      for (const b of pontos) if (b !== a) m = Math.min(m, Math.hypot((a.x - b.x) * 10, ((a.y - b.y) * altura) / 100));
      return m;
    }).filter(Number.isFinite).sort((a, b) => a - b);
    return Math.max(1.2, Math.min(9, (ds[Math.floor(ds.length / 3)] || 8) * 0.42));
  }, [pontos, altura]);

  const pintar = () => {
    const c = area.current?.getBoundingClientRect();
    if (!c?.width || !svg.current) return;
    const s = v.current;
    const w = c.width / s.e, h = c.height / s.e;
    s.x = Math.min(1000 - w / 2, Math.max(-w / 2, s.x));
    s.y = Math.min(altura - h / 2, Math.max(-h / 2, s.y));
    svg.current.setAttribute("viewBox", `${s.x} ${s.y} ${w} ${h}`);
    // De perto a bolinha para de crescer, para não tampar o lote.
    svg.current.style.setProperty("--b", String(Math.min(1, 17 / (raio * s.e))));
  };
  const enquadrar = () => {
    const c = area.current?.getBoundingClientRect();
    if (!c?.width || !pontos.length) return;
    const xs = pontos.map((p) => p.x * 10), ys = pontos.map((p) => (p.y * altura) / 100);
    const a = Math.min(...xs), b = Math.max(...xs), p = Math.min(...ys), q = Math.max(...ys);
    const s = v.current;
    s.e = Math.max(c.width / (b - a + 40), Math.min(c.height / (q - p + 30), (3.2 * c.width) / 1000));
    s.x = (b - a) * s.e > c.width ? a - 12 : (a + b) / 2 - c.width / s.e / 2;
    s.y = (p + q) / 2 - c.height / s.e / 2;
    s.pronto = true;
    pintar();
  };
  useLayoutEffect(() => { enquadrar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dev?.id, altura]);
  useEffect(() => {
    if (!area.current) return;
    const ro = new ResizeObserver(() => (v.current.pronto ? pintar() : enquadrar()));
    ro.observe(area.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [altura, raio]);

  const zoom = (f: number, px?: number, py?: number) => {
    const c = area.current!.getBoundingClientRect(), s = v.current;
    const X = px ?? c.width / 2, Y = py ?? c.height / 2;
    const ux = s.x + X / s.e, uy = s.y + Y / s.e;
    s.e = Math.max(c.width / 1400, s.e * f);
    s.x = ux - X / s.e;
    s.y = uy - Y / s.e;
    pintar();
  };

  const tocarRef = useRef(onTocar);
  tocarRef.current = onTocar;
  const vazioRef = useRef(onVazio);
  vazioRef.current = onVazio;
  useEffect(() => {
    const B = area.current;
    if (!B) return;
    const P = new Map<number, [number, number]>();
    let andou = 0, varios = false, quadro = 0;
    const agendar = () => { if (!quadro) quadro = requestAnimationFrame(() => { quadro = 0; pintar(); }); };
    const desce = (e: PointerEvent) => {
      if ((e.target as Element).closest("button")) return;
      if (!P.size) { andou = 0; varios = false; }
      P.set(e.pointerId, [e.clientX, e.clientY]);
      if (P.size > 1) varios = true;
      try { B.setPointerCapture(e.pointerId); } catch { /* sem captura, segue */ }
    };
    const move = (e: PointerEvent) => {
      const o = P.get(e.pointerId);
      if (!o) return;
      const c = B.getBoundingClientRect(), n: [number, number] = [e.clientX, e.clientY], s = v.current;
      if (P.size === 1) {
        andou += Math.hypot(n[0] - o[0], n[1] - o[1]);
        if (andou > 9 || varios) { s.x -= (n[0] - o[0]) / s.e; s.y -= (n[1] - o[1]) / s.e; agendar(); }
        P.set(e.pointerId, n);
        return;
      }
      const dois = [...P.entries()].slice(0, 2);
      const outro = dois.find((q) => q[0] !== e.pointerId);
      if (!outro || !dois.some((q) => q[0] === e.pointerId)) return;
      const w = outro[1];
      const d0 = Math.hypot(o[0] - w[0], o[1] - w[1]) || 1, d1 = Math.hypot(n[0] - w[0], n[1] - w[1]) || 1;
      const mx = (o[0] + w[0]) / 2 - c.left, my = (o[1] + w[1]) / 2 - c.top;
      const nx = (n[0] + w[0]) / 2 - c.left, ny = (n[1] + w[1]) / 2 - c.top;
      const ux = s.x + mx / s.e, uy = s.y + my / s.e;
      s.e = Math.max(c.width / 1400, (s.e * d1) / d0);
      s.x = ux - nx / s.e;
      s.y = uy - ny / s.e;
      P.set(e.pointerId, n);
      agendar();
    };
    const sobe = (e: PointerEvent) => {
      if (!P.delete(e.pointerId) || P.size || varios || andou > 9 || !tocarRef.current) return;
      const c = B.getBoundingClientRect(), s = v.current;
      const x = s.x + (e.clientX - c.left) / s.e, y = s.y + (e.clientY - c.top) / s.e;
      let melhor: PontoMapa | null = null, dist = 24 / s.e;
      for (const p of pontos) {
        const d = Math.hypot(p.x * 10 - x, (p.y * altura) / 100 - y);
        if (d < dist) { dist = d; melhor = p; }
      }
      if (melhor) tocarRef.current(melhor);
      else if (x >= 0 && x <= 1000 && y >= 0 && y <= altura) vazioRef.current?.(x / 10, (y * 100) / altura);
    };
    const larga = (e: PointerEvent) => { P.delete(e.pointerId); };
    const roda = (e: WheelEvent) => {
      e.preventDefault();
      const c = B.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY / 300), e.clientX - c.left, e.clientY - c.top);
    };
    const nada = (e: Event) => { if (!(e.target as Element).closest?.("button")) e.preventDefault(); };
    B.addEventListener("pointerdown", desce);
    B.addEventListener("pointermove", move);
    B.addEventListener("pointerup", sobe);
    B.addEventListener("pointercancel", larga);
    B.addEventListener("wheel", roda, { passive: false });
    B.addEventListener("touchstart", nada, { passive: false });
    B.addEventListener("touchmove", nada, { passive: false });
    return () => {
      if (quadro) cancelAnimationFrame(quadro);
      B.removeEventListener("pointerdown", desce);
      B.removeEventListener("pointermove", move);
      B.removeEventListener("pointerup", sobe);
      B.removeEventListener("pointercancel", larga);
      B.removeEventListener("wheel", roda);
      B.removeEventListener("touchstart", nada);
      B.removeEventListener("touchmove", nada);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pontos, altura, raio]);

  useImperativeHandle(ref, () => ({
    focar: (k) => {
      const p = pontos.find((q) => q.k === k), c = area.current?.getBoundingClientRect();
      if (!p || !c?.width) return;
      const s = v.current;
      s.e = Math.max(s.e, 15 / raio);
      s.x = p.x * 10 - c.width / s.e / 2;
      s.y = (p.y * altura) / 100 - c.height / s.e / 2;
      pintar();
    },
    mostrar: (k, margem) => {
      const p = pontos.find((q) => q.k === k), c = area.current?.getBoundingClientRect();
      if (!p || !c) return;
      const s = v.current, y = ((p.y * altura) / 100 - s.y) * s.e, limite = c.height - margem - 34;
      if (y > limite) { s.y += (y - limite) / s.e; pintar(); }
    },
  }));

  const marcados = new Set(escolhidos || []);
  return (
    <div ref={area} className={`overflow-hidden bg-slate-200 select-none ${className || "relative"}`} style={{ touchAction: "none", WebkitUserSelect: "none" }}>
      <svg ref={svg} className="block w-full h-full" style={{ maxWidth: "none", touchAction: "none" }}>
        {url && (
          <image href={url} width={1000} height={altura} preserveAspectRatio="none"
            ref={(el) => {
              if (!el || natural[0]) return;
              const i = new Image();
              i.onload = () => i.naturalWidth && setNatural([i.naturalWidth, i.naturalHeight]);
              i.src = url;
            }} />
        )}
        {pontos.map((p, i) => (
          <g key={p.k + i} data-lote={p.k} transform={`translate(${p.x * 10} ${(p.y * altura) / 100})`}>
            <g style={{ transform: "scale(var(--b,1))" }}>
              <DesenhoBola bola={bolas[p.k] || { cor: "#94a3b8" }} r={raio} escolhida={marcados.has(p.k)} />
              {rotulos?.[p.k] && <text y={raio * 0.36} fontSize={raio * (rotulos[p.k].length > 2 ? 0.8 : 1.02)} fontWeight={800} fill="#fff" textAnchor="middle">{rotulos[p.k]}</text>}
            </g>
          </g>
        ))}
      </svg>
      <div className="absolute right-2.5 top-2.5 flex gap-2">
        <button type="button" onClick={() => zoom(1 / 1.8)} aria-label="Afastar" className="w-11 h-11 rounded-xl bg-white shadow-md flex items-center justify-center text-slate-900"><Minus size={20} /></button>
        <button type="button" onClick={() => zoom(1.8)} aria-label="Aproximar" className="w-11 h-11 rounded-xl bg-white shadow-md flex items-center justify-center text-slate-900"><Plus size={20} /></button>
      </div>
    </div>
  );
});
MapaToque.displayName = "MapaToque";
