// Mapa de tocar em lotes: pinça sem limite, arrasta com um dedo e o toque
// pega a bolinha mais perto (pedido do Rafael, 25/12/2026).
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { pontoDaVisao, tamanhoDaVisao, type CaixaTela } from "../lib/rotacaoMapa";
import { vistaParaSelecao } from "../lib/enquadrarSelecao";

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
/** Largura (px) da versão de exibição gerada no aparelho a partir da
 * imagem-base: 4096 (a original do Paes tem 6621). Ver gerarLeve. */
export const LARGURA_LEVE = 4096;

export interface MapaToqueRef {
  mostrar: (k: string, margemEmbaixo: number) => void;
  /** Aproxima e põe o lote no meio. */
  focar: (k: string) => void;
  /** Enquadra o mapa inteiro (onde estão as bolinhas) na área atual. */
  enquadrar: () => void;
  /** Ajusta a vista pra seleção caber na área livre do mapa (a
   * parte que o cartão flutuante não cobre — reservaBaixoPx é a
   * altura coberta na base, em px locais; 0 em tela cheia).
   * Pedido do Rafael, 29/12/2026 13:21: ele não via o lote que
   * tinha marcado atrás do cartão. A conta é de
   * lib/enquadrarSelecao; aqui só anima (pelo voo) e aplica. */
  enquadrarSelecao: (ks: string[], reservaBaixoPx: number) => void;
  /** Abriu a edição (mapa mais alto): lote no meio e o desenho
   *  preenchendo a altura, sem faixa vazia. Nunca afasta o zoom. */
  centrarLote: (k: string, reservaBaixoPx: number) => void;
}

export function pontosDoMapa(dev: any): PontoMapa[] {
  const parte = (v: any) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
  return ((dev?.mapaPontos || []) as any[])
    .map((p) => ({ k: `${parte(p?.quadra)}-${parte(p?.lote)}`, quadra: parte(p?.quadra), lote: parte(p?.lote), x: Number(p?.xPercent), y: Number(p?.yPercent) }))
    .filter((p) => p.quadra && p.lote && Number.isFinite(p.x) && Number.isFinite(p.y));
}

/** Desenho de uma bolinha, com o centro em 0,0 e raio r. */
export function DesenhoBola({ bola, r, escolhida, varias }: { bola: Bola; r: number; escolhida?: boolean; varias?: boolean }) {
  const R = r * 0.84;
  return (
    <>
      {/* Várias escolhidas: anel fino, para um não cobrir o vizinho. */}
      {escolhida && <><circle r={r * (varias ? 1.42 : 1.85)} fill="#16a34a" /><circle r={r * (varias ? 1.12 : 1.5)} fill="#fff" /></>}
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
  /** A tela está GIRADA 90° por CSS (tela cheia em retrato): os
   * toques chegam no espaço da tela e são convertidos pro espaço
   * local do mapa em lib/rotacaoMapa. */
  girado?: boolean;
  /** Esconde o − e o + (editando lotes): o zoom fica nos dedos. */
  semZoom?: boolean;
}>(({ dev, bolas, escolhidos, onTocar, onVazio, rotulos, className, girado, semZoom }, ref) => {
  const pontos = useMemo(() => pontosDoMapa(dev), [dev]);
  const [natural, setNatural] = useState<[number, number]>([Number(dev?.mapaImagemNaturalWidth) || 0, Number(dev?.mapaImagemNaturalHeight) || 0]);
  // Espelho em ref: os gestos leem o tamanho natural por aqui (a
  // closure do efeito de gestos não acompanha o estado).
  const naturalRef = useRef<[number, number]>([Number(dev?.mapaImagemNaturalWidth) || 0, Number(dev?.mapaImagemNaturalHeight) || 0]);
  const altura = natural[0] && natural[1] ? (1000 * natural[1]) / natural[0] : 700;
  const area = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const conteudo = useRef<HTMLDivElement>(null);
  const v = useRef({ e: 1, x: 0, y: 0, pronto: false });
  const url = String(dev?.mapaImagemUrl || dev?.mapaImagemBase64 || "");

  // ── Vista "em voo" do gesto (29/12/2026, pedido de leveza dele) ──
  // Medido no aparelho de teste: cada passo do arrasto/pinça mudava o
  // viewBox e o navegador recalculava o SVG inteiro (2.171 peças) a
  // cada quadro — 31 fps e quadros de até 100ms na tela cheia. Agora,
  // durante o gesto, quem se mexe é uma transform CSS composta
  // (translate+scale) sobre a camada do mapa: o navegador compõe o
  // quadro sem recalcular as bolinhas. No fim do gesto, a transform é
  // CONVERTIDA de volta pra viewBox (confirmarVoo) e a vista final
  // fica nítida como sempre. Comandos programáticos (zoom dos botões,
  // focar, mostrar, enquadrar) descartam o voo e partem da vista
  // confirmada.
  const voo = useRef({ k: 1, dx: 0, dy: 0, ativo: false });
  const aplicarVoo = () => {
    const el = conteudo.current;
    if (!el) return;
    const f = voo.current;
    el.style.transformOrigin = "0 0";
    el.style.transform = f.ativo ? `translate(${f.dx}px, ${f.dy}px) scale(${f.k})` : "";
    el.style.willChange = f.ativo ? "transform" : "";
  };
  // Animação programática da vista (enquadrar a seleção): anda
  // pelo MESMO voo dos gestos — interpola os parâmetros do voo da
  // vista atual até a alvo em ~320ms e confirma no fim. Custo de
  // um gesto, sem recalcular o SVG por quadro.
  const animVoo = useRef(0);
  const cancelarAnimVoo = () => { if (animVoo.current) { cancelAnimationFrame(animVoo.current); animVoo.current = 0; } };
  const animarVista = (alvo: { e: number; x: number; y: number }) => {
    cancelarAnimVoo();
    const s0 = { ...v.current };
    const k = alvo.e / s0.e;
    const dx = (s0.x - alvo.x) * alvo.e;
    const dy = (s0.y - alvo.y) * alvo.e;
    if (Math.abs(k - 1) < 1e-9 && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    const t0 = performance.now(), DUR = 320;
    const passo = (t: number) => {
      const u0 = Math.min(1, (t - t0) / DUR);
      const u = u0 < 0.5 ? 4 * u0 ** 3 : 1 - ((-2 * u0 + 2) ** 3) / 2;
      voo.current = { k: 1 + (k - 1) * u, dx: dx * u, dy: dy * u, ativo: true };
      aplicarVoo();
      if (u0 < 1) animVoo.current = requestAnimationFrame(passo);
      else { animVoo.current = 0; confirmarVoo(); pintar(); }
    };
    animVoo.current = requestAnimationFrame(passo);
  };
  const descartarVoo = () => { cancelarAnimVoo(); voo.current = { k: 1, dx: 0, dy: 0, ativo: false }; aplicarVoo(); };
  const confirmarVoo = () => {
    const f = voo.current;
    if (!f.ativo) return;
    const s = v.current, e2 = s.e * f.k;
    s.x = s.x - f.dx / e2;
    s.y = s.y - f.dy / e2;
    s.e = e2;
    voo.current = { k: 1, dx: 0, dy: 0, ativo: false };
    aplicarVoo();
  };

  // ── Versão de EXIBIÇÃO da imagem (29/12/2026) ──
  // A original do Paes tem 6621×1650 (1,29 MB; ~44 MB decodificada) e
  // repintá-la inteira a cada quadro é o outro peso. Quando a imagem
  // carrega, geramos UMA versão de 4096px de largura no próprio
  // aparelho (sem rede a mais) e ela é exibida enquanto a parte
  // visível do mapa cabe nela com pixels de sobra pra tela;
  // aproximou pra ler o lote, volta a original — o zoom de leitura
  // segue nítido. O "Baixar mapa" não passa por este componente e
  // segue com a original.
  const [imgLeve, setImgLeve] = useState("");
  const imgLeveRef = useRef("");
  const [usarLeve, setUsarLeve] = useState(false);
  const usarLeveRef = useRef(false);
  const leveUrlRef = useRef("");
  // Trocou a imagem (outro mapa no mesmo componente): a leve antiga
  // é de outro desenho — descarta e gera a do mapa novo.
  const urlAnteriorRef = useRef(url);
  useEffect(() => {
    if (urlAnteriorRef.current === url) return;
    urlAnteriorRef.current = url;
    leveUrlRef.current = "";
    imgLeveRef.current = "";
    usarLeveRef.current = false;
    setImgLeve("");
    setUsarLeve(false);
  }, [url]);
  const gerarLeve = (orig: HTMLImageElement) => {
    try {
      const W = LARGURA_LEVE;
      if (!orig.naturalWidth || orig.naturalWidth <= W || imgLeveRef.current) return;
      const c = document.createElement("canvas");
      c.width = W;
      c.height = Math.round((W * orig.naturalHeight) / orig.naturalWidth);
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(orig, 0, 0, c.width, c.height);
      c.toBlob((b) => {
        if (!b) return;
        imgLeveRef.current = URL.createObjectURL(b);
        setImgLeve(imgLeveRef.current);
        pintar(); // aplica a troca pra leve já na vista atual
      }, "image/webp", 0.82);
    } catch { /* sem canvas, segue só com a original */ }
  };
  const decidirImagem = (larguraVisivelUn: number, larguraTelaPx: number) => {
    // A leve só entra quando a parte visível, NELA, tem pixels de
    // sobra pra tela (largura da tela × densidade do aparelho): ela
    // cobre a vista geral e os zooms leves; aproximou pra ler o
    // lote, a conta reprova e volta a original, nítida.
    const leveVisivel = (larguraVisivelUn / 1000) * LARGURA_LEVE;
    const precisa = larguraTelaPx * Math.min(3, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1) * 0.95;
    const quer = !!imgLeveRef.current && leveVisivel >= precisa;
    if (quer !== usarLeveRef.current) { usarLeveRef.current = quer; setUsarLeve(quer); }
  };

  // Raio: menos da metade da distância até a bolinha vizinha.
  const raio = useMemo(() => {
    const am = pontos.filter((_, i) => i % Math.max(1, Math.floor(pontos.length / 80)) === 0);
    const ds = am.map((a) => {
      let m = Infinity;
      for (const b of pontos) if (b !== a) m = Math.min(m, Math.hypot((a.x - b.x) * 10, ((a.y - b.y) * altura) / 100));
      return m;
    }).filter(Number.isFinite).sort((a, b) => a - b);
    const r = Math.max(1.2, Math.min(9, (ds[Math.floor(ds.length / 3)] || 8) * 0.42));
    // Bolinhas postas no espaço livre do lote: o tamanho é o que cabe ali.
    const pct = Number(dev?.mapaMarkerSizePercent), ref = Number(dev?.mapaMarkerReferenceWidth);
    return dev?.mapaBolinhaLivre && pct > 0 && ref > 0 ? Math.min(r, Math.max(1, (50 * pct) / ref)) : r;
  }, [pontos, altura, dev?.mapaBolinhaLivre, dev?.mapaMarkerSizePercent, dev?.mapaMarkerReferenceWidth]);

  // Caixa da área e pontos de toque no espaço LOCAL (o espaço em
  // que o mapa desenha). Sem giro, é a conta de sempre; com a camada
  // girada 90° por CSS, o getBoundingClientRect devolve a caixa já
  // girada e clientX/clientY vêm no espaço da tela — a conversão de
  // lib/rotacaoMapa (testada) traduz os dois pra cá.
  const giradoRef = useRef(false);
  giradoRef.current = !!girado;
  const caixaTela = (): CaixaTela | null => {
    const B = area.current;
    if (!B) return null;
    const r = B.getBoundingClientRect();
    return { esq: r.left, topo: r.top, largura: r.width, altura: r.height };
  };
  const tamanhoVisao = () => {
    const B = area.current, cx = caixaTela();
    if (!B || !cx) return null;
    const t = tamanhoDaVisao(giradoRef.current, cx, B.offsetWidth, B.offsetHeight);
    return { ...cx, w: t.w, h: t.h };
  };
  const pontoLocal = (clientX: number, clientY: number) => {
    const B = area.current, cx = caixaTela();
    if (!B || !cx) return { x: 0, y: 0 };
    return pontoDaVisao(giradoRef.current, cx, B.offsetHeight, clientX, clientY);
  };

  const pintar = () => {
    const c = tamanhoVisao();
    if (!c?.w || !svg.current) return;
    const s = v.current;
    const w = c.w / s.e, h = c.h / s.e;
    s.x = Math.min(1000 - w / 2, Math.max(-w / 2, s.x));
    s.y = Math.min(altura - h / 2, Math.max(-h / 2, s.y));
    svg.current.setAttribute("viewBox", `${s.x} ${s.y} ${w} ${h}`);
    // De perto a bolinha para de crescer, para não tampar o lote.
    svg.current.style.setProperty("--b", String(Math.min(1, 17 / (raio * s.e))));
    decidirImagem(w, c.w);
  };
  const enquadrar = () => {
    descartarVoo();
    const c = tamanhoVisao();
    if (!c?.w || !pontos.length) return;
    const xs = pontos.map((p) => p.x * 10), ys = pontos.map((p) => (p.y * altura) / 100);
    const a = Math.min(...xs), b = Math.max(...xs), p = Math.min(...ys), q = Math.max(...ys);
    const s = v.current;
    s.e = Math.max(c.w / (b - a + 40), Math.min(c.h / (q - p + 30), (3.2 * c.w) / 1000));
    s.x = (b - a) * s.e > c.w ? a - 12 : (a + b) / 2 - c.w / s.e / 2;
    s.y = (p + q) / 2 - c.h / s.e / 2;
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
    descartarVoo();
    const c = tamanhoVisao();
    if (!c) return;
    const s = v.current;
    const X = px ?? c.w / 2, Y = py ?? c.h / 2;
    const ux = s.x + X / s.e, uy = s.y + Y / s.e;
    s.e = Math.max(c.w / 1400, s.e * f);
    s.x = ux - X / s.e;
    s.y = uy - Y / s.e;
    pintar();
  };
  // Girou (entrou/saiu da tela cheia deitada): repinta na visão nova.
  useEffect(() => { if (v.current.pronto) pintar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [girado]);

  const tocarRef = useRef(onTocar);
  tocarRef.current = onTocar;
  const vazioRef = useRef(onVazio);
  vazioRef.current = onVazio;
  useEffect(() => {
    const B = area.current;
    if (!B) return;
    const P = new Map<number, [number, number]>();
    let andou = 0, varios = false, quadro = 0, timerRoda = 0;
    // Durante o gesto, o rAF só reaplica a transform CSS da camada
    // (aplicarVoo) — o viewBox só muda no fim (confirmarVoo+pintar).
    const agendar = () => { if (!quadro) quadro = requestAnimationFrame(() => { quadro = 0; aplicarVoo(); }); };
    // Os pontos guardados em P vivem no espaço LOCAL (pontoLocal):
    // sem giro é a conta de sempre; com giro, é o que faz o arrasto
    // andar pro lado que o dedo anda na vista deitada e a pinça
    // ancorar no meio dos dedos de verdade.
    const desce = (e: PointerEvent) => {
      if ((e.target as Element).closest("button")) return;
      // Dedo no mapa no meio da animação de enquadrar: para onde
      // está (confirma a posição visual) e o gesto segue daí.
      if (animVoo.current) { cancelarAnimVoo(); confirmarVoo(); pintar(); }
      if (!P.size) { andou = 0; varios = false; }
      const pl = pontoLocal(e.clientX, e.clientY);
      P.set(e.pointerId, [pl.x, pl.y]);
      if (P.size > 1) varios = true;
      try { B.setPointerCapture(e.pointerId); } catch { /* sem captura, segue */ }
    };
    const move = (e: PointerEvent) => {
      const o = P.get(e.pointerId);
      if (!o) return;
      const pl = pontoLocal(e.clientX, e.clientY), n: [number, number] = [pl.x, pl.y];
      if (P.size === 1) {
        andou += Math.hypot(n[0] - o[0], n[1] - o[1]);
        if (andou > 9 || varios) {
          // Arrasto: a camada desliza junto com o dedo (transform),
          // sem tocar no viewBox até o gesto acabar.
          const f = voo.current;
          f.ativo = true;
          f.dx += n[0] - o[0];
          f.dy += n[1] - o[1];
          agendar();
        }
        P.set(e.pointerId, n);
        return;
      }
      const dois = [...P.entries()].slice(0, 2);
      const outro = dois.find((q) => q[0] !== e.pointerId);
      if (!outro || !dois.some((q) => q[0] === e.pointerId)) return;
      const w = outro[1];
      const d0 = Math.hypot(o[0] - w[0], o[1] - w[1]) || 1, d1 = Math.hypot(n[0] - w[0], n[1] - w[1]) || 1;
      const mx = (o[0] + w[0]) / 2, my = (o[1] + w[1]) / 2;
      const nx = (n[0] + w[0]) / 2, ny = (n[1] + w[1]) / 2;
      // Pinça no voo: a escala acumula a partir da vista confirmada
      // (v.e × f.k), com a mesma trava de mínimo do zoom antigo, e o
      // ponto do conteúdo que está sob o meio ANTIGO dos dedos vai
      // parar sob o meio NOVO — a âncora é o meio dos dedos, como era.
      const f = voo.current, s = v.current;
      const eAlvo = Math.max((tamanhoVisao()?.w || 0) / 1400, (s.e * f.k * d1) / d0);
      const k2 = eAlvo / s.e;
      const lx = (mx - f.dx) / f.k, ly = (my - f.dy) / f.k;
      voo.current = { k: k2, dx: nx - k2 * lx, dy: ny - k2 * ly, ativo: true };
      P.set(e.pointerId, n);
      agendar();
    };
    const sobe = (e: PointerEvent) => {
      const tinha = P.delete(e.pointerId);
      // Fim do gesto (último dedo saiu): a vista do voo vira viewBox
      // ANTES do toque ser calculado — o acerto da bolinha usa a
      // vista confirmada, igual a que ele está vendo.
      if (!P.size && voo.current.ativo) { confirmarVoo(); pintar(); }
      if (!tinha || P.size || varios || andou > 9 || !tocarRef.current) return;
      const pl = pontoLocal(e.clientX, e.clientY), s = v.current;
      const x = s.x + pl.x / s.e, y = s.y + pl.y / s.e;
      let melhor: PontoMapa | null = null, dist = 24 / s.e;
      for (const p of pontos) {
        const d = Math.hypot(p.x * 10 - x, (p.y * altura) / 100 - y);
        if (d < dist) { dist = d; melhor = p; }
      }
      if (melhor) tocarRef.current(melhor);
      else if (x >= 0 && x <= 1000 && y >= 0 && y <= altura) vazioRef.current?.(x / 10, (y * 100) / altura);
    };
    const larga = (e: PointerEvent) => { P.delete(e.pointerId); if (!P.size && voo.current.ativo) { confirmarVoo(); pintar(); } };
    const roda = (e: WheelEvent) => {
      e.preventDefault();
      if (animVoo.current) { cancelarAnimVoo(); confirmarVoo(); pintar(); }
      const pl = pontoLocal(e.clientX, e.clientY);
      // Roda do mouse: zoom ancorado no cursor, também pelo voo;
      // confirma sozinho quando a roda para (160ms).
      const f = voo.current, s = v.current;
      const eAlvo = Math.max((tamanhoVisao()?.w || 0) / 1400, s.e * f.k * Math.exp(-e.deltaY / 300));
      const k2 = eAlvo / s.e;
      const lx = (pl.x - f.dx) / f.k, ly = (pl.y - f.dy) / f.k;
      voo.current = { k: k2, dx: pl.x - k2 * lx, dy: pl.y - k2 * ly, ativo: true };
      agendar();
      window.clearTimeout(timerRoda);
      timerRoda = window.setTimeout(() => { if (voo.current.ativo) { confirmarVoo(); pintar(); } }, 160);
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
      window.clearTimeout(timerRoda);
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
    enquadrar: () => enquadrar(),
    focar: (k) => {
      descartarVoo();
      const p = pontos.find((q) => q.k === k), c = tamanhoVisao();
      if (!p || !c?.w) return;
      const s = v.current;
      s.e = Math.max(s.e, 15 / raio);
      s.x = p.x * 10 - c.w / s.e / 2;
      s.y = (p.y * altura) / 100 - c.h / s.e / 2;
      pintar();
    },
    mostrar: (k, margem) => {
      descartarVoo();
      const p = pontos.find((q) => q.k === k), c = tamanhoVisao();
      if (!p || !c) return;
      const s = v.current, y = ((p.y * altura) / 100 - s.y) * s.e, limite = c.h - margem - 34;
      if (y > limite) { s.y += (y - limite) / s.e; pintar(); }
    },
    centrarLote: (k, reservaBaixo) => {
      if (voo.current.ativo) { cancelarAnimVoo(); confirmarVoo(); }
      const p = pontos.find((q) => q.k === k), c = tamanhoVisao();
      if (!p || !c?.w) return;
      const livre = Math.max(40, c.h - reservaBaixo), e = Math.max(v.current.e, livre / altura), w = c.w / e, h = livre / e;
      const prende = (n: number, max: number) => Math.min(Math.max(0, max), Math.max(0, n));
      animarVista({ e, x: prende(p.x * 10 - w / 2, 1000 - w), y: prende((p.y * altura) / 100 - h / 2, altura - h) });
    },
    enquadrarSelecao: (ks, reservaBaixo) => {
      // Gesto no meio do caminho: confirma a posição visual antes
      // de calcular (a conta parte da vista gravada).
      if (voo.current.ativo) { cancelarAnimVoo(); confirmarVoo(); pintar(); }
      const c = tamanhoVisao();
      if (!c?.w || !ks.length) return;
      const ps = ks.map((k) => pontos.find((q) => q.k === k)).filter(Boolean) as PontoMapa[];
      if (!ps.length) return;
      const pad = raio * 2;
      const xs = ps.map((p) => p.x * 10), ys = ps.map((p) => (p.y * altura) / 100);
      const alvo = vistaParaSelecao({
        vista: v.current,
        caixa: { x0: Math.min(...xs) - pad, y0: Math.min(...ys) - pad, x1: Math.max(...xs) + pad, y1: Math.max(...ys) + pad },
        telaW: c.w, telaH: c.h, reservaBaixo, n: ps.length, mundoW: 1000, mundoH: altura,
      });
      if (alvo) animarVista(alvo);
    },
  }));

  const marcados = new Set(escolhidos || []);
  return (
    <div ref={area} className={`overflow-hidden bg-slate-200 select-none ${className || "relative"}`} style={{ touchAction: "none", WebkitUserSelect: "none" }}>
      {/* A camada que o gesto move (transform CSS); o style dela é
          controlado por aplicarVoo via ref, fora do React, pra não
          brigar com re-render no meio do gesto. */}
      <div ref={conteudo} className="absolute inset-0">
      <svg ref={svg} className="block w-full h-full" style={{ maxWidth: "none", touchAction: "none" }}>
        {url && (
          <image href={usarLeve && imgLeve ? imgLeve : url} width={1000} height={altura} preserveAspectRatio="none"
            ref={(el) => {
              if (!el || !url || leveUrlRef.current === url) return;
              leveUrlRef.current = url;
              const i = new Image();
              i.onload = () => { if (i.naturalWidth) { if (!naturalRef.current[0]) { naturalRef.current = [i.naturalWidth, i.naturalHeight]; setNatural([i.naturalWidth, i.naturalHeight]); } gerarLeve(i); } };
              i.src = url;
            }} />
        )}
        {pontos.map((p, i) => (
          <g key={p.k + i} data-lote={p.k} transform={`translate(${p.x * 10} ${(p.y * altura) / 100})`}>
            <g style={{ transform: "scale(var(--b,1))" }}>
              <DesenhoBola bola={bolas[p.k] || { cor: "#94a3b8" }} r={raio} escolhida={marcados.has(p.k)} varias={marcados.size > 1} />
              {rotulos?.[p.k] && <text y={raio * 0.36} fontSize={raio * (rotulos[p.k].length > 2 ? 0.8 : 1.02)} fontWeight={800} fill="#fff" textAnchor="middle">{rotulos[p.k]}</text>}
            </g>
          </g>
        ))}
      </svg>
      </div>
      {!semZoom && <div className="absolute right-2.5 top-2.5 flex gap-2">
        <button type="button" onClick={() => zoom(1 / 1.8)} aria-label="Afastar" className="w-11 h-11 rounded-xl bg-white shadow-md flex items-center justify-center text-slate-900"><Minus size={20} /></button>
        <button type="button" onClick={() => zoom(1.8)} aria-label="Aproximar" className="w-11 h-11 rounded-xl bg-white shadow-md flex items-center justify-center text-slate-900"><Plus size={20} /></button>
      </div>}
    </div>
  );
});
MapaToque.displayName = "MapaToque";
