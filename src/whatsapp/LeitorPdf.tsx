// ─────────────────────────────────────────────────────────────────────────────
// Leitor de PDF do sistema (pdfjs) — extraído do WhatsappApp em
// 28/12/2026 pra ser O leitor único de todos os visualizadores de
// PDF do app (aba WhatsApp e Fila de PDFs do Monitoramento).
// NENHUM visualizador de PDF usa iframe/visualizador nativo do
// aparelho: no iPhone o iframe vira a tela do sistema, sem
// barrinha de fechar nem de baixar, e o Rafael ficava preso nela
// (relato dele de 28/12/2026, 21:20). Aqui o PDF é canvas do
// pdfjs dentro do app, sob a barrinha do visualizador.
// ─────────────────────────────────────────────────────────────────────────────
import { useCallback, useEffect, useRef, useState } from "react";
import { Clock, Loader2, Minus, Plus } from "lucide-react";
import {
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  distanciaEntrePontos,
  escalaAjuste,
  escalaDeRenderizacao,
  limitarZoom,
  rolagemAncora,
  zoomDaPinca,
  zoomDoBotao,
  zoomDoToqueDuplo,
} from "./pdfZoom";

// ── Leitor de PDF do visualizador (pdfjs, 23/12/2026) ────────
// Pedido do Rafael: ao abrir a prévia do PDF, o zoom é SÓ no PDF
// — "não na caixa, não no aplicativo". O iframe antigo não dava
// zoom útil no documento no iPhone (e a trava global de viewport
// do app continua intocada: sem zoom fora dos mapas). Aqui as
// páginas são canvas do pdfjs empilhados na vertical; PINÇA,
// botões +/− e TOQUE DUPLO mudam a escala e re-renderizam nítido;
// arrastar com um dedo desloca o documento (pan pela rolagem da
// caixa). Todo o gesto fica CONTIDO neste contêiner
// (touch-action: none + pointer events próprios): a página de
// trás e o app não se movem nem ganham zoom. A matemática pura
// (escala/âncora/limites) mora em pdfZoom.ts. Os bytes vêm da
// MESMA url que o visualizador recebe (endpoint de mídia ou
// object URL do preload) — fetch + pdfjs, como na miniatura.
interface PaginaPdfInfo {
  numero: number;
  largura: number; // pontos do PDF (escala 1)
  altura: number;
}

type GestoPdf =
  | {
      tipo: "pan";
      iniX: number;
      iniY: number;
      rolX: number;
      rolY: number;
      moveu: boolean;
    }
  | {
      tipo: "pinca";
      distIni: number;
      zoomIni: number;
      centroX: number;
      centroY: number;
    };

export function LeitorPdf({ url }: { url: string }) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const conteudoRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const docRef = useRef<any>(null);
  const tarefasRef = useRef<any[]>([]);
  const geracaoRef = useRef(0);
  const ponteirosRef = useRef(new Map<number, { x: number; y: number }>());
  const gestoRef = useRef<GestoPdf | null>(null);
  const alvoPincaRef = useRef(1);
  const ultimoToqueRef = useRef<{ t: number; x: number; y: number } | null>(
    null
  );
  const [estado, setEstado] = useState<"carregando" | "pronto" | "erro">(
    "carregando"
  );
  const [erro, setErro] = useState("");
  const [paginas, setPaginas] = useState<PaginaPdfInfo[]>([]);
  const [zoom, setZoom] = useState(1);
  const [larguraCaixa, setLarguraCaixa] = useState(0);

  // Largura da caixa (base da escala de encaixe), seguindo o
  // tamanho da tela.
  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const medir = () => setLarguraCaixa(el.clientWidth);
    medir();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", medir);
      return () => window.removeEventListener("resize", medir);
    }
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Carrega os bytes e o documento (uma vez por url).
  useEffect(() => {
    let vivo = true;
    setEstado("carregando");
    setErro("");
    setPaginas([]);
    setZoom(1);
    (async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist");
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = (
            await import("pdfjs-dist/build/pdf.worker.min.js?url")
          ).default;
        }
        const resp = await fetch(url);
        if (!resp.ok) {
          const j = await resp.json().catch(() => null);
          throw new Error(
            j?.error || `O servidor respondeu HTTP ${resp.status}.`
          );
        }
        const dados = new Uint8Array(await resp.arrayBuffer());
        const doc = await pdfjs.getDocument({ data: dados }).promise;
        if (!vivo) {
          try {
            doc.destroy();
          } catch {
            /* sem problema */
          }
          return;
        }
        docRef.current = doc;
        const lista: PaginaPdfInfo[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const pg = await doc.getPage(n);
          const vp = pg.getViewport({ scale: 1 });
          lista.push({ numero: n, largura: vp.width, altura: vp.height });
        }
        if (!vivo) return;
        setPaginas(lista);
        setEstado("pronto");
      } catch (e) {
        if (vivo) {
          setErro(
            e instanceof Error && e.message
              ? e.message
              : "Não foi possível abrir o PDF agora."
          );
          setEstado("erro");
        }
      }
    })();
    return () => {
      vivo = false;
      if (docRef.current) {
        try {
          docRef.current.destroy();
        } catch {
          /* sem problema */
        }
        docRef.current = null;
      }
    };
  }, [url]);

  // Renderiza as páginas no zoom atual (re-renderiza nítido a
  // cada zoom confirmado; durante a pinça vale o transform).
  useEffect(() => {
    if (estado !== "pronto" || larguraCaixa <= 0) return;
    const doc = docRef.current;
    if (!doc) return;
    const geracao = ++geracaoRef.current;
    for (const t of tarefasRef.current) {
      try {
        t.cancel();
      } catch {
        /* sem problema */
      }
    }
    tarefasRef.current = [];
    let cancelado = false;
    (async () => {
      for (const info of paginas) {
        if (cancelado || geracao !== geracaoRef.current) return;
        const canvas = canvasRefs.current[info.numero - 1];
        if (!canvas) continue;
        try {
          const pg = await doc.getPage(info.numero);
          if (cancelado || geracao !== geracaoRef.current) return;
          const escala = escalaDeRenderizacao(
            escalaAjuste(info.largura, larguraCaixa),
            zoom,
            window.devicePixelRatio || 1
          );
          const vp = pg.getViewport({ scale: escala });
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          const tarefa = pg.render({ canvasContext: ctx, viewport: vp });
          tarefasRef.current.push(tarefa);
          await tarefa.promise;
        } catch {
          /* página que falhou (ou render cancelado) não derruba
             o documento */
        }
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [estado, paginas, zoom, larguraCaixa]);

  // Aplica um zoom novo mantendo o ponto sob o centro do gesto
  // (ou do visor) parado.
  const aplicarZoom = useCallback(
    (novoZoom: number, centroX?: number, centroY?: number) => {
      const alvo = limitarZoom(novoZoom);
      const caixa = caixaRef.current;
      if (!caixa || alvo === zoom) {
        setZoom(alvo);
        return;
      }
      const cx = centroX ?? caixa.clientWidth / 2;
      const cy = centroY ?? caixa.clientHeight / 2;
      const rolX = rolagemAncora(caixa.scrollLeft, cx, zoom, alvo);
      const rolY = rolagemAncora(caixa.scrollTop, cy, zoom, alvo);
      setZoom(alvo);
      requestAnimationFrame(() => {
        caixa.scrollLeft = rolX;
        caixa.scrollTop = rolY;
      });
    },
    [zoom]
  );

  const aoApertar = (e: React.PointerEvent) => {
    const caixa = caixaRef.current;
    if (!caixa || estado !== "pronto") return;
    try {
      caixa.setPointerCapture(e.pointerId);
    } catch {
      /* captura é reforço, não requisito */
    }
    ponteirosRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteirosRef.current.size === 1) {
      gestoRef.current = {
        tipo: "pan",
        iniX: e.clientX,
        iniY: e.clientY,
        rolX: caixa.scrollLeft,
        rolY: caixa.scrollTop,
        moveu: false,
      };
    } else if (ponteirosRef.current.size === 2) {
      const [p1, p2] = [...ponteirosRef.current.values()];
      const rect = caixa.getBoundingClientRect();
      alvoPincaRef.current = zoom;
      gestoRef.current = {
        tipo: "pinca",
        distIni: distanciaEntrePontos(p1.x, p1.y, p2.x, p2.y),
        zoomIni: zoom,
        centroX: (p1.x + p2.x) / 2 - rect.left,
        centroY: (p1.y + p2.y) / 2 - rect.top,
      };
    }
  };

  const aoMover = (e: React.PointerEvent) => {
    const caixa = caixaRef.current;
    const gesto = gestoRef.current;
    if (!caixa || !gesto || estado !== "pronto") return;
    if (!ponteirosRef.current.has(e.pointerId)) return;
    ponteirosRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesto.tipo === "pan") {
      const dx = e.clientX - gesto.iniX;
      const dy = e.clientY - gesto.iniY;
      if (Math.abs(dx) + Math.abs(dy) > 6) gesto.moveu = true;
      if (gesto.moveu) {
        caixa.scrollLeft = gesto.rolX - dx;
        caixa.scrollTop = gesto.rolY - dy;
      }
      return;
    }
    const [p1, p2] = [...ponteirosRef.current.values()];
    if (!p1 || !p2) return;
    const dist = distanciaEntrePontos(p1.x, p1.y, p2.x, p2.y);
    const alvo = zoomDaPinca(gesto.zoomIni, gesto.distIni, dist);
    alvoPincaRef.current = alvo;
    const conteudo = conteudoRef.current;
    if (conteudo) {
      // Feedback ao vivo: escala visual sobre o zoom confirmado;
      // ao soltar, o zoom de verdade entra e re-renderiza nítido.
      conteudo.style.transformOrigin = `${caixa.scrollLeft + gesto.centroX}px ${caixa.scrollTop + gesto.centroY}px`;
      conteudo.style.transform = `scale(${alvo / zoom})`;
    }
  };

  const aoSoltar = (e: React.PointerEvent) => {
    const caixa = caixaRef.current;
    const gesto = gestoRef.current;
    ponteirosRef.current.delete(e.pointerId);
    if (!caixa || !gesto) return;
    if (gesto.tipo === "pinca") {
      if (ponteirosRef.current.size < 2) {
        const conteudo = conteudoRef.current;
        if (conteudo) conteudo.style.transform = "";
        gestoRef.current = null;
        aplicarZoom(alvoPincaRef.current, gesto.centroX, gesto.centroY);
      }
      return;
    }
    // Toque curto e sem arrastar: dois seguidos = toque duplo.
    if (!gesto.moveu) {
      const agora = Date.now();
      const ult = ultimoToqueRef.current;
      if (
        ult &&
        agora - ult.t < 300 &&
        distanciaEntrePontos(ult.x, ult.y, e.clientX, e.clientY) < 40
      ) {
        const rect = caixa.getBoundingClientRect();
        aplicarZoom(
          zoomDoToqueDuplo(zoom),
          e.clientX - rect.left,
          e.clientY - rect.top
        );
        ultimoToqueRef.current = null;
      } else {
        ultimoToqueRef.current = { t: agora, x: e.clientX, y: e.clientY };
      }
    }
    if (ponteirosRef.current.size === 0) gestoRef.current = null;
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={caixaRef}
        className="flex-1 min-h-0 overflow-auto"
        style={{ touchAction: "none", backgroundColor: "#525659" }}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
      >
        {estado === "pronto" && (
          <div
            ref={conteudoRef}
            className="flex flex-col items-center gap-3 py-3"
            style={{ minWidth: "100%", width: "max-content", margin: "0 auto" }}
          >
            {paginas.map((info) => {
              const ajuste = escalaAjuste(info.largura, larguraCaixa);
              const w = Math.max(
                1,
                Math.floor(info.largura * ajuste * zoom)
              );
              const h = Math.max(
                1,
                Math.floor(info.altura * ajuste * zoom)
              );
              return (
                <canvas
                  key={info.numero}
                  ref={(el) => {
                    canvasRefs.current[info.numero - 1] = el;
                  }}
                  style={{ width: w, height: h }}
                  className="bg-white shadow-lg block"
                />
              );
            })}
          </div>
        )}
      </div>
      {estado === "carregando" && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center text-center"
          style={{ color: "#e9edef", backgroundColor: "#525659" }}
        >
          <Loader2 size={30} className="mx-auto mb-3 animate-spin" />
          <p className="text-[14px]">Abrindo o PDF…</p>
        </div>
      )}
      {estado === "erro" && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center text-center px-4"
          style={{ color: "#e9edef", backgroundColor: "#525659" }}
        >
          <Clock size={40} className="mx-auto mb-3 opacity-80" />
          <p className="text-[14.5px] font-medium leading-snug max-w-sm">
            {erro}
          </p>
        </div>
      )}
      {estado === "pronto" && (
        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full px-1.5 py-1 shadow-lg"
          style={{ backgroundColor: "rgba(31,44,52,0.94)", color: "#e9edef" }}
        >
          <button
            type="button"
            onClick={() => aplicarZoom(zoomDoBotao(zoom, -1))}
            disabled={zoom <= PDF_ZOOM_MIN}
            className="rounded-full p-2 hover:bg-white/10 disabled:opacity-40"
            aria-label="Diminuir o zoom do PDF"
          >
            <Minus size={17} />
          </button>
          <button
            type="button"
            onClick={() => aplicarZoom(PDF_ZOOM_MIN)}
            className="min-w-[54px] rounded-full px-1 py-1.5 text-[12.5px] font-semibold hover:bg-white/10"
            title="Voltar o PDF ao tamanho da tela"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => aplicarZoom(zoomDoBotao(zoom, 1))}
            disabled={zoom >= PDF_ZOOM_MAX}
            className="rounded-full p-2 hover:bg-white/10 disabled:opacity-40"
            aria-label="Aumentar o zoom do PDF"
          >
            <Plus size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
