import React, { useState, useRef, useEffect } from "react";
import { X, Check, RotateCcw, Crop, AlertTriangle, ZoomIn, ZoomOut } from "lucide-react";
import { MapaPonto } from "../types";
import { recorteDosLotes } from "../lib/recorteMapa";

interface CropMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl: string;
  existingPoints?: MapaPonto[];
  // Quando o mapa já foi cortado e existe backup do original, o editor abre sobre a
  // IMAGEM ORIGINAL com o corte atual pré-carregado (initialCrop), permitindo ampliar
  // de volta até o tamanho original. Os pontos recebidos estão no espaço original.
  initialCrop?: { x: number; y: number; width: number; height: number };
  hasOriginalBackup?: boolean;
  onRestoreOriginal?: () => Promise<void> | void;
  onConfirmCrop: (
    croppedBase64: string,
    updatedPoints: MapaPonto[],
    cropArea: { x: number; y: number; width: number; height: number },
    croppedBlob?: Blob | null
  ) => Promise<void> | void;
}

const ALCAS: [string, string, string, string][] = [
  ["n", "Topo", "-top-[22px] left-1/2 -translate-x-1/2", "w-8 h-2.5"],
  ["s", "Base", "-bottom-[22px] left-1/2 -translate-x-1/2", "w-8 h-2.5"],
  ["w", "Esquerda", "-left-[22px] top-1/2 -translate-y-1/2", "w-2.5 h-8"],
  ["e", "Direita", "-right-[22px] top-1/2 -translate-y-1/2", "w-2.5 h-8"],
  ["nw", "Canto de cima, esquerda", "-top-[22px] -left-[22px]", "w-5 h-5"],
  ["ne", "Canto de cima, direita", "-top-[22px] -right-[22px]", "w-5 h-5"],
  ["sw", "Canto de baixo, esquerda", "-bottom-[22px] -left-[22px]", "w-5 h-5"],
  ["se", "Canto de baixo, direita", "-bottom-[22px] -right-[22px]", "w-5 h-5"],
];

export const CropMapModal: React.FC<CropMapModalProps> = ({
  isOpen,
  onClose,
  imageUrl,
  existingPoints = [],
  initialCrop,
  hasOriginalBackup = false,
  onRestoreOriginal,
  onConfirmCrop,
}) => {
  // Margens de corte em porcentagem (0 a 100)
  const [crop, setCrop] = useState<{ x: number; y: number; width: number; height: number }>(
    initialCrop || { x: 0, y: 0, width: 100, height: 100 }
  );

  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [dragMode, setDragMode] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [displayedSize, setDisplayedSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const dragStartRef = useRef<{
    clientX: number;
    clientY: number;
    initialCrop: { x: number; y: number; width: number; height: number };
  } | null>(null);

  // ── Arrasto LEVE do recorte ──────────────────────────────────────────
  // Durante o arrasto, o corte vive numa REF e a caixa/máscaras/pontos são
  // atualizados DIRETO no DOM/canvas, sem setState por movimento. Antes,
  // cada pointermove chamava setCrop e re-renderizava o modal inteiro
  // (com as 636 bolinhas em divs) — no celular o recorte travava. O estado
  // React é sincronizado UMA vez, ao soltar (handlePointerUp).
  const cropRef = useRef<{ x: number; y: number; width: number; height: number }>(initialCrop || { x: 0, y: 0, width: 100, height: 100 });
  const boxRef = useRef<HTMLDivElement>(null);
  const maskTopRef = useRef<HTMLDivElement>(null);
  const maskBottomRef = useRef<HTMLDivElement>(null);
  const maskLeftRef = useRef<HTMLDivElement>(null);
  const maskRightRef = useRef<HTMLDivElement>(null);
  const pointsCanvasRef = useRef<HTMLCanvasElement>(null);

  const aplicarCropNoDOM = (c: { x: number; y: number; width: number; height: number }) => {
    if (boxRef.current) {
      boxRef.current.style.left = `${c.x}%`;
      boxRef.current.style.top = `${c.y}%`;
      boxRef.current.style.width = `${c.width}%`;
      boxRef.current.style.height = `${c.height}%`;
    }
    if (maskTopRef.current) maskTopRef.current.style.height = `${c.y}%`;
    if (maskBottomRef.current) maskBottomRef.current.style.height = `${100 - (c.y + c.height)}%`;
    if (maskLeftRef.current) {
      maskLeftRef.current.style.top = `${c.y}%`;
      maskLeftRef.current.style.height = `${c.height}%`;
      maskLeftRef.current.style.width = `${c.x}%`;
    }
    if (maskRightRef.current) {
      maskRightRef.current.style.top = `${c.y}%`;
      maskRightRef.current.style.height = `${c.height}%`;
      maskRightRef.current.style.width = `${100 - (c.x + c.width)}%`;
    }
  };

  // Pontos de prévia num CANVAS único (antes: uma div por ponto — 636
  // nós DOM dentro do modal).
  const desenharPontosCrop = (c: { x: number; y: number; width: number; height: number }) => {
    const canvas = pointsCanvasRef.current;
    const cont = containerRef.current;
    if (!canvas || !cont) return;
    const w = cont.clientWidth;
    const h = cont.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    existingPoints.forEach((p) => {
      const inside =
        p.xPercent >= c.x &&
        p.xPercent <= c.x + c.width &&
        p.yPercent >= c.y &&
        p.yPercent <= c.y + c.height;
      ctx.beginPath();
      ctx.arc((p.xPercent / 100) * w, (p.yPercent / 100) * h, 4, 0, Math.PI * 2);
      ctx.fillStyle = inside ? "rgba(52,211,153,0.85)" : "rgba(248,113,113,0.45)";
      ctx.fill();
      if (inside) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.stroke();
      }
    });
  };

  // Mantém ref/DOM/canvas em dia quando o corte muda FORA do arrasto
  // (sliders, presets, abertura do modal, troca de pontos/tamanho).
  useEffect(() => {
    if (!dragMode) {
      cropRef.current = crop;
      aplicarCropNoDOM(crop);
    }
    desenharPontosCrop(cropRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crop, existingPoints, displayedSize, isOpen]);

  // Carregar imagem de forma segura evitando problemas de CORS / canvas tainted
  const getSafeImage = async (src: string): Promise<HTMLImageElement> => {
    let activeSrc = src;
    if (src.startsWith("http://") || src.startsWith("https://")) {
      try {
        const resp = await fetch(src);
        if (resp.ok) {
          const blob = await resp.blob();
          activeSrc = URL.createObjectURL(blob);
        }
      } catch {
        // fallback para src direto se fetch falhar
      }
    }
    return new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => {
        // Tentar sem crossOrigin caso anônimo falhe
        const img2 = new Image();
        img2.onload = () => resolve(img2);
        img2.onerror = reject;
        img2.src = src;
      };
      img.src = activeSrc;
    });
  };

  // Carregar dimensões originais da imagem
  useEffect(() => {
    if (!imageUrl || !isOpen) return;
    let isCancelled = false;

    getSafeImage(imageUrl)
      .then((img) => {
        if (isCancelled) return;
        const nw = img.naturalWidth || img.width || 1200;
        const nh = img.naturalHeight || img.height || 800;
        setNaturalSize({ width: nw, height: nh });
        // Reeditar: pré-carrega o corte atual sobre a imagem original.
        // Sem corte anterior: inicia com a área total.
        setCrop(initialCrop || { x: 0, y: 0, width: 100, height: 100 });
      })
      .catch((err) => {
        console.warn("Erro ao carregar dimensões da imagem do mapa:", err);
      });

    return () => {
      isCancelled = true;
    };
  }, [imageUrl, isOpen, initialCrop]);

  // Recalcular tamanho exato exibido da imagem no viewport para eliminar qualquer letterbox
  useEffect(() => {
    if (!naturalSize.width || !naturalSize.height || !viewportRef.current) return;
    const updateSize = () => {
      if (!viewportRef.current || !naturalSize.width || !naturalSize.height) return;
      const vpRect = viewportRef.current.getBoundingClientRect();
      const pad = 48; // sobra para a alça da borda
      const availW = Math.max(100, vpRect.width - pad);
      const availH = Math.max(100, vpRect.height - pad);
      const imgAspect = naturalSize.width / naturalSize.height;
      let w = availW;
      let h = availW / imgAspect;
      if (h > availH) {
        h = availH;
        w = availH * imgAspect;
      }
      setDisplayedSize({ width: Math.max(50, Math.round(w)), height: Math.max(50, Math.round(h)) });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(viewportRef.current);
    return () => ro.disconnect();
  }, [naturalSize]);

  if (!isOpen) return null;

  // Lógica de arrasto e redimensionamento da caixa de corte
  const handlePointerDown = (e: React.PointerEvent, handle: string) => {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDragMode(handle);
    cropRef.current = { ...crop };
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      initialCrop: { ...crop },
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragMode || !dragStartRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const deltaXPct = ((e.clientX - dragStartRef.current.clientX) / rect.width) * 100;
    const deltaYPct = ((e.clientY - dragStartRef.current.clientY) / rect.height) * 100;
    const initial = dragStartRef.current.initialCrop;

    let next = { ...initial };

    if (dragMode === "move") {
      next.x = Math.max(0, Math.min(100 - initial.width, initial.x + deltaXPct));
      next.y = Math.max(0, Math.min(100 - initial.height, initial.y + deltaYPct));
    } else {
      if (dragMode.includes("w")) {
        const newX = Math.max(0, Math.min(initial.x + initial.width - 5, initial.x + deltaXPct));
        next.width = initial.width + (initial.x - newX);
        next.x = newX;
      }
      if (dragMode.includes("e")) {
        next.width = Math.max(5, Math.min(100 - initial.x, initial.width + deltaXPct));
      }
      if (dragMode.includes("n")) {
        const newY = Math.max(0, Math.min(initial.y + initial.height - 5, initial.y + deltaYPct));
        next.height = initial.height + (initial.y - newY);
        next.y = newY;
      }
      if (dragMode.includes("s")) {
        next.height = Math.max(5, Math.min(100 - initial.y, initial.height + deltaYPct));
      }
    }

    // Sem setState por movimento: guarda na ref e atualiza DOM/canvas.
    cropRef.current = next;
    aplicarCropNoDOM(next);
    desenharPontosCrop(next);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (dragMode) {
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
      // Fim do arrasto: sincroniza o estado React UMA vez.
      setCrop({ ...cropRef.current });
      setDragMode(null);
      dragStartRef.current = null;
    }
  };

  // Quanto cortar de cada lado, sem mexer no lado oposto.
  const cortarLado = (lado: string, v: number) => {
    const dir = crop.x + crop.width, base = crop.y + crop.height;
    if (lado === "n") { const y = Math.min(v, base - 5); setCrop({ ...crop, y, height: base - y }); }
    if (lado === "s") setCrop({ ...crop, height: Math.max(5, 100 - v - crop.y) });
    if (lado === "w") { const x = Math.min(v, dir - 5); setCrop({ ...crop, x, width: dir - x }); }
    if (lado === "e") setCrop({ ...crop, width: Math.max(5, 100 - v - crop.x) });
  };
  const area = recorteDosLotes(existingPoints);
  const soOsLotes = area && { x: area.xMin, y: area.yMin, width: area.xMax - area.xMin, height: area.yMax - area.yMin };

  // Contagem de bolinhas dentro da área
  const pointsInside = existingPoints.filter(
    (p) =>
      p.xPercent >= crop.x &&
      p.xPercent <= crop.x + crop.width &&
      p.yPercent >= crop.y &&
      p.yPercent <= crop.y + crop.height
  ).length;

  const pointsOutside = existingPoints.length - pointsInside;

  // Executar corte e salvar
  const handleConfirm = async () => {
    if (!naturalSize.width || !naturalSize.height) return;
    setIsProcessing(true);

    try {
      const img = await getSafeImage(imageUrl);

      const sx = Math.max(0, Math.round((crop.x / 100) * naturalSize.width));
      const sy = Math.max(0, Math.round((crop.y / 100) * naturalSize.height));
      const sw = Math.min(naturalSize.width - sx, Math.round((crop.width / 100) * naturalSize.width));
      const sh = Math.min(naturalSize.height - sy, Math.round((crop.height / 100) * naturalSize.height));

      if (sw <= 0 || sh <= 0) {
        alert("Área de corte inválida.");
        setIsProcessing(false);
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setIsProcessing(false);
        return;
      }

      // Desenhar a área recortada em alta fidelidade
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, sw, sh);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

      // JPEG: o Safari não grava WebP e devolvia PNG, grande demais para enviar.
      const croppedBase64 = canvas.toDataURL("image/jpeg", 0.92);
      const croppedBlob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.92);
      });

      // Ajuste das bolinhas é OBRIGATÓRIO e sempre ativo: sem remapear, as bolinhas
      // sairiam dos lotes na imagem cortada (era a causa da "desordem" relatada).
      // novoX = (x − corteX) / corteLargura × 100 (idem no Y). Pontos fora da área
      // cortada são mantidos com a coordenada remapeada (fora de 0–100), nunca apagados.
      const updatedPoints = existingPoints.map((p) => {
        const newXPct = ((p.xPercent - crop.x) / crop.width) * 100;
        const newYPct = ((p.yPercent - crop.y) / crop.height) * 100;
        return {
          ...p,
          xPercent: Number(newXPct.toFixed(4)),
          yPercent: Number(newYPct.toFixed(4)),
          atualizadoEm: new Date().toISOString(),
        };
      });

      await onConfirmCrop(croppedBase64, updatedPoints, crop, croppedBlob);
      onClose();
    } catch (err) {
      console.error("Erro ao recortar imagem:", err);
      alert(err instanceof Error && /guardada/.test(err.message) ? err.message : "Não foi possível recortar a imagem. Tente novamente.");
    } finally {
      setIsProcessing(false);
    }
  };

  const finalWidthPx = naturalSize.width ? Math.round((crop.width / 100) * naturalSize.width) : 0;
  const finalHeightPx = naturalSize.height ? Math.round((crop.height / 100) * naturalSize.height) : 0;

  return (
    <div
      className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[10060] flex flex-col items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200"
      style={{
        paddingTop: "max(0.5rem, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(0.5rem, env(safe-area-inset-bottom, 0px))",
        paddingLeft: "max(0.5rem, env(safe-area-inset-left, 0px))",
        paddingRight: "max(0.5rem, env(safe-area-inset-right, 0px))",
      }}
    >
      <div className="bg-white rounded-3xl shadow-2xl flex flex-col w-full max-w-5xl h-[94dvh] max-h-[900px] overflow-hidden border border-slate-200">
        {/* Cabeçalho */}
        <div className="p-4 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/10 text-amber-700 flex items-center justify-center border border-amber-500/20">
              <Crop size={18} />
            </div>
            <div>
              <h3 className="font-display font-black text-slate-800 text-base sm:text-lg flex items-center gap-2">
                Recortar / Enquadrar Mapa
              </h3>
              <p className="text-[11px] text-slate-400 font-medium">
                {initialCrop
                  ? "Editando o corte sobre a imagem ORIGINAL — amplie a caixa para voltar ao tamanho que era"
                  : "Selecione a área útil do mapa para remover bordas indesejadas"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Corpo: Área do Mapa com Caixa de Recorte Interativa */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Viewport da Imagem */}
          <div ref={viewportRef} className="flex-1 bg-slate-900 relative overflow-hidden flex items-center justify-center p-3 select-none" style={{ touchAction: "none", WebkitTouchCallout: "none" } as React.CSSProperties}>
            <div
              ref={containerRef}
              className="relative shadow-2xl rounded-lg select-none"
              style={{
                width: displayedSize.width > 0 ? `${displayedSize.width}px` : "auto",
                height: displayedSize.height > 0 ? `${displayedSize.height}px` : "auto",
                maxWidth: "100%",
                maxHeight: "100%",
              }}
            >
              <img
                ref={imgRef}
                src={imageUrl}
                alt="Mapa para corte"
                className="w-full h-full block object-fill pointer-events-none rounded-lg"
                draggable={false}
              />

              {/* Máscara escura fora da área de corte */}
              {/* Topo */}
              <div
                ref={maskTopRef}
                className="absolute top-0 left-0 right-0 bg-black/60 pointer-events-none"
                style={{ height: `${crop.y}%` }}
              />
              {/* Base */}
              <div
                ref={maskBottomRef}
                className="absolute bottom-0 left-0 right-0 bg-black/60 pointer-events-none"
                style={{ height: `${100 - (crop.y + crop.height)}%` }}
              />
              {/* Esquerda */}
              <div
                ref={maskLeftRef}
                className="absolute left-0 bg-black/60 pointer-events-none"
                style={{
                  top: `${crop.y}%`,
                  height: `${crop.height}%`,
                  width: `${crop.x}%`,
                }}
              />
              {/* Direita */}
              <div
                ref={maskRightRef}
                className="absolute right-0 bg-black/60 pointer-events-none"
                style={{
                  top: `${crop.y}%`,
                  height: `${crop.height}%`,
                  width: `${100 - (crop.x + crop.width)}%`,
                }}
              />

              {/* Caixa de Recorte com Borda e Handles */}
              <div
                ref={boxRef}
                className="absolute border-2 border-amber-400 shadow-[0_0_0_1px_rgba(0,0,0,0.4)] cursor-move transition-shadow hover:shadow-[0_0_15px_rgba(245,158,11,0.5)]"
                style={{
                  left: `${crop.x}%`,
                  top: `${crop.y}%`,
                  width: `${crop.width}%`,
                  height: `${crop.height}%`,
                  touchAction: "none",
                }}
                onPointerDown={(e) => handlePointerDown(e, "move")}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              >
                {/* Linhas de Terços (Grid) */}
                <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-30">
                  <div className="border-r border-b border-amber-200" />
                  <div className="border-r border-b border-amber-200" />
                  <div className="border-b border-amber-200" />
                  <div className="border-r border-b border-amber-200" />
                  <div className="border-r border-b border-amber-200" />
                  <div className="border-b border-amber-200" />
                  <div className="border-r border-amber-200" />
                  <div className="border-r border-amber-200" />
                  <div />
                </div>

                {/* Alças: 44px de toque. touch-action none é o que impede o
                    iPhone de tratar o gesto como rolagem e soltar a alça. */}
                {ALCAS.map(([k, nome, pos, forma]) => (
                  <div
                    key={k}
                    role="presentation"
                    aria-label={nome}
                    data-alca={k}
                    onPointerDown={(e) => handlePointerDown(e, k)}
                    className={`absolute z-10 w-11 h-11 flex items-center justify-center ${pos}`}
                    style={{ touchAction: "none" }}
                  >
                    <span className={`block bg-amber-400 border-2 border-white shadow-md rounded-full pointer-events-none ${forma}`} />
                  </div>
                ))}
              </div>

              {/* Preview das bolinhas existentes pra orientar o recorte:
                  UM canvas só (desenharPontosCrop), em vez de uma div por
                  ponto — com 636 lotes eram 636 nós DOM dentro do modal */}
              <canvas
                ref={pointsCanvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
            </div>
          </div>

          {/* Painel Lateral: Controles e Ajustes de Precisão — no celular
              ocupa no máximo ~45% da altura (com rolagem própria) pra o
              MAPA ficar com a maior parte da tela durante o recorte */}
          <div className="w-full lg:w-80 max-h-[45%] lg:max-h-none border-t lg:border-t-0 lg:border-l border-slate-100 p-4 sm:p-5 flex flex-col justify-between bg-white overflow-y-auto space-y-4">
            <div className="space-y-4">
              {hasOriginalBackup && onRestoreOriginal && (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={async () => {
                    if (!window.confirm("Restaurar o mapa ao tamanho original? O corte é desfeito, as bolinhas voltam ao lugar e as vendas e reservas de agora continuam.")) return;
                    setIsProcessing(true);
                    try {
                      await onRestoreOriginal();
                      onClose();
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                  className="w-full py-2.5 px-4 bg-red-50 hover:bg-red-100 text-red-700 font-black text-sm rounded-2xl transition-all border border-red-200 flex items-center justify-center gap-2"
                >
                  <RotateCcw size={15} />
                  <span>Desfazer recorte</span>
                </button>
              )}
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                  Resolução e Dimensões
                </span>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Original:</span>
                    <span className="font-mono font-bold text-slate-700">
                      {naturalSize.width} × {naturalSize.height} px
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Área Recortada:</span>
                    <span className="font-mono font-black text-amber-700">
                      {finalWidthPx} × {finalHeightPx} px
                    </span>
                  </div>
                </div>
              </div>

              {/* Status dos Marcadores */}
              {existingPoints.length > 0 && (
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                    Marcadores / Lotes
                  </span>
                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 space-y-2 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Dentro do corte:</span>
                      <span className="font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        {pointsInside} de {existingPoints.length}
                      </span>
                    </div>
                    {pointsOutside > 0 && (
                      <div className="flex items-start gap-1.5 p-2 bg-amber-50 rounded-xl text-amber-800 text-[11px] font-bold">
                        <AlertTriangle size={14} className="flex-shrink-0 text-amber-600 mt-0.5" />
                        <span>{pointsOutside} marcador(es) ficarão fora da área recortada. Eles NÃO são apagados: continuam salvos e voltam ao lugar ao reeditar ou restaurar o corte.</span>
                      </div>
                    )}

                    <p className="pt-1 border-t border-slate-200/60 text-[11px] font-bold text-slate-600 leading-tight">
                      As bolinhas são ajustadas automaticamente para o novo enquadramento — cada uma continua no seu lote.
                    </p>
                  </div>
                </div>
              )}

              {/* Presets Rápidos */}
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-1.5">
                  Atalhos de Enquadramento
                </span>
                {soOsLotes && (
                  <button
                    type="button"
                    onClick={() => setCrop(soOsLotes)}
                    className="w-full min-h-[44px] mb-1.5 px-2 bg-amber-500 text-white rounded-xl text-sm font-black"
                  >
                    Só os lotes
                  </button>
                )}
                <div className="grid grid-cols-3 gap-1.5 mb-1.5">
                  <button
                    type="button"
                    onClick={() => setCrop({ x: 0, y: 0, width: 100, height: 100 })}
                    className="py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black transition-colors text-center"
                  >
                    100% Total
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ x: 5, y: 5, width: 90, height: 90 })}
                    className="py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black transition-colors text-center"
                  >
                    Bordas -5%
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ x: 10, y: 10, width: 80, height: 80 })}
                    className="py-1.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black transition-colors text-center"
                  >
                    Centro 80%
                  </button>
                </div>
                {/* Presets de Orientação (Retrato A4 / Paisagem) */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!naturalSize.width || !naturalSize.height) {
                        setCrop({ x: 15, y: 0, width: 70, height: 100 });
                        return;
                      }
                      // Enquadrar em proporção retrato (1:1.414 - A4 vertical)
                      const targetAspect = 1 / 1.414;
                      const imageAspect = naturalSize.width / naturalSize.height;
                      if (imageAspect > targetAspect) {
                        // Imagem é mais larga que o A4 retrato: recortar as laterais
                        const wPct = Math.min(100, Number(((targetAspect / imageAspect) * 100).toFixed(2)));
                        const xPct = Number(((100 - wPct) / 2).toFixed(2));
                        setCrop({ x: xPct, y: 0, width: wPct, height: 100 });
                      } else {
                        // Imagem é mais alta: recortar topo/base
                        const hPct = Math.min(100, Number(((imageAspect / targetAspect) * 100).toFixed(2)));
                        const yPct = Number(((100 - hPct) / 2).toFixed(2));
                        setCrop({ x: 0, y: yPct, width: 100, height: hPct });
                      }
                    }}
                    className="py-1.5 px-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200/80 rounded-xl text-[10px] font-black transition-colors text-center flex items-center justify-center gap-1"
                    title="Enquadrar centralizado no formato Retrato (A4 vertical)"
                  >
                    <span>📄</span> Modo Retrato
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!naturalSize.width || !naturalSize.height) {
                        setCrop({ x: 0, y: 15, width: 100, height: 70 });
                        return;
                      }
                      // Enquadrar em proporção paisagem (1.414:1 - A4 horizontal)
                      const targetAspect = 1.414;
                      const imageAspect = naturalSize.width / naturalSize.height;
                      if (imageAspect > targetAspect) {
                        const wPct = Math.min(100, Number(((targetAspect / imageAspect) * 100).toFixed(2)));
                        const xPct = Number(((100 - wPct) / 2).toFixed(2));
                        setCrop({ x: xPct, y: 0, width: wPct, height: 100 });
                      } else {
                        const hPct = Math.min(100, Number(((imageAspect / targetAspect) * 100).toFixed(2)));
                        const yPct = Number(((100 - hPct) / 2).toFixed(2));
                        setCrop({ x: 0, y: yPct, width: 100, height: hPct });
                      }
                    }}
                    className="py-1.5 px-2 bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 rounded-xl text-[10px] font-black transition-colors text-center flex items-center justify-center gap-1"
                    title="Enquadrar centralizado no formato Paisagem (A4 horizontal)"
                  >
                    <span>🖼️</span> Modo Paisagem
                  </button>
                </div>
              </div>

              {/* Micro-ajustes via Sliders */}
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block">
                  Ajuste Fino por Borda
                </span>
                {([["Topo", "n", crop.y], ["Base", "s", 100 - crop.y - crop.height], ["Esquerda", "w", crop.x], ["Direita", "e", 100 - crop.x - crop.width]] as [string, string, number][]).map(([nome, lado, v]) => (
                  <label key={lado} className="block text-xs">
                    <span className="flex items-center justify-between">
                      <span className="text-slate-500 font-bold">{nome}</span>
                      <span className="font-mono text-slate-700">{Math.round(v)}%</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={95}
                      step={0.5}
                      value={v}
                      onChange={(e) => cortarLado(lado, Number(e.target.value))}
                      className="w-full h-8 accent-amber-500"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Ações */}
            <div className="space-y-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={handleConfirm}
                disabled={isProcessing}
                className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-black text-xs rounded-2xl transition-all shadow-md flex items-center justify-center gap-2"
              >
                {isProcessing ? (
                  <div className="flex items-center justify-center gap-2">
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Salvando corte no Supabase...</span>
                  </div>
                ) : (
                  <>
                    <Check size={16} />
                    <span>Confirmar e Salvar Recorte</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                disabled={isProcessing}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold text-xs rounded-xl transition-all text-center"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
