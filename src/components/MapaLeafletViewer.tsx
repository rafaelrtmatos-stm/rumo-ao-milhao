import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import { Plus, Minus, Maximize2, Minimize2, Crosshair, X } from "lucide-react";
import { travarPaisagem, destravarOrientacao } from "../lib/telaCheia";

// O L.circle arredonda centro e raio para pixel inteiro: de longe, bolinhas
// iguais saíam com 1, 2 ou 3 px e o anel sumia em algumas (visto no celular,
// 31/12/2026). Esta desenha na medida exata.
const BolaExata: any = (L.Circle as any).extend({
  _project() {
    const m = this._map, z = m.getZoom();
    this._point = m.project(this._latlng, z).subtract(m.getPixelOrigin());
    this._radius = this._mRadius * m.options.crs.scale(z);
    this._updateBounds();
  },
  _updatePath() {
    const r = this._renderer, c = r?._ctx;
    if (!c || !r._drawing || this._empty()) return;
    c.beginPath();
    c.arc(this._point.x, this._point.y, this._radius, 0, Math.PI * 2);
    r._fillStroke(c, this);
  },
});
const bola = (ll: L.LatLngExpression, o: any): L.Circle => new BolaExata(ll, o);

// ─────────────────────────────────────────────────────────────────────────────
// MapaLeafletViewer — motor de exibição de mapa de lotes com Leaflet.
//
// Substitui o zoom caseiro em React (div com transform + bolinhas em botões
// reposicionados a cada movimento) por:
//  • imagem original em alta resolução como camada (imageOverlay, CRS.Simple)
//    ou camada de tiles (Paes de Carvalho, igual ao site);
//  • bolinhas como círculos num canvas único (preferCanvas) — arrastar e dar
//    zoom NÃO re-renderiza lista nenhuma em React; quem redesenha é o Leaflet.
// As bolinhas ficam presas às coordenadas oficiais (xPercent/yPercent) e o
// raio é proporcional à largura do mapa (regra mapaMarkerSizePercent +
// mapaMarkerReferenceWidth, a mesma dos mapas bons do site).
// ─────────────────────────────────────────────────────────────────────────────

export interface PontoMapaLeaflet {
  id: string;
  x: number; // 0..100 (% sobre a largura da imagem)
  y: number; // 0..100 (% sobre a altura da imagem)
  fill: string;
  /** Metade direita em outra cor (corretor + vendido). */
  metade?: string;
  /** Selo de divergência (27/12/2026): venda confirmada que o mapa
   *  oficial leu azul. Desenha anel grosso na cor `anel` sobre o
   *  preenchimento (que vem azul) + selo "?" na cor `cor` (a de
   *  quem vendeu) no canto superior direito da bolinha. */
  divergencia?: { cor: string; anel: string };
  stroke: string;
  opacity?: number; // 0..1 (ex.: filtro do modo Simples)
  destaque?: boolean; // anel tracejado (duplicidade / foco)
  /** Selecionada na seleção múltipla (27/12/2026): halo verde por
   *  baixo da bolinha + selo "✓" no canto superior direito, igual à
   *  prévia aprovada e à bolinha escolhida do MapaToque. */
  selecionado?: boolean;
  raw?: any;
}

export interface MapaLeafletApi {
  zoomBy: (delta: number) => void;
  fit: () => void;
  focusOn: (x: number, y: number) => void;
  /** Se o ponto ficou escondido (a caixa mudou de tamanho), anda só o
   *  necessário para ele aparecer, sem mexer no zoom. */
  mostrar: (x: number, y: number) => void;
  toggleFullscreen: () => void;
}

interface MapaLeafletViewerProps {
  /** URL/dataURL da imagem em ALTA resolução (nunca a versão leve de 900px). */
  imageUrl?: string;
  /** Dimensões naturais da imagem. Se 0 e houver imageUrl, mede sozinho. */
  natW?: number;
  natH?: number;
  /** Parte da imagem que aparece, em % (0–100). O resto fica escondido:
   *  serve para mapa com grande área sem lote. Só vale com imageUrl. */
  recorte?: { xMin: number; xMax: number; yMin: number; yMax: number } | null;
  /** Camada de tiles (Paes): URL no formato {z}/{x}/{y}. */
  tilesUrl?: string;
  tilesW?: number;
  tilesH?: number;
  tilesMaxNativeZoom?: number;
  pontos: PontoMapaLeaflet[];
  /**
   * Raio da bolinha como fração da largura da imagem
   * (regra do site: 5 × mapaMarkerSizePercent ÷ mapaMarkerReferenceWidth).
   * O raio em unidades é calculado com a largura real da camada (imagem/tiles).
   */
  raioFracaoLargura: number;
  /**
   * @deprecated O contorno não é mais um traço em px de tela: o anel branco
   * é SÓLIDO e vale sempre 10% do diâmetro da bolinha, desenhado no mesmo
   * espaço de coordenadas do mapa (dois círculos concêntricos). A prop é
   * mantida só por compatibilidade e é ignorada.
   */
  bordaPx?: number;
  /** Imagem leve exibida por baixo enquanto a camada principal carrega. */
  fallbackUrl?: string;
  onSelect?: (ponto: PontoMapaLeaflet) => void;
  /** API imperativa para os botões externos legados (+/−/encaixar). */
  apiRef?: React.MutableRefObject<MapaLeafletApi | null>;
  /** Ponto para centralizar (Ver no mapa): muda com nonce. */
  foco?: { x: number; y: number; nonce: number } | null;
  minAltura?: number;
  /** Ocupa todo o espaço, sem a moldura na proporção da imagem (celular,
   *  31/12/2026): em mapa comprido a moldura virava uma faixa estreita. */
  preencher?: boolean;
  /** Mostra os botões próprios (+/−/encaixar/tela cheia). No modal de
   *  Empreendimentos do Rumo os botões externos do app já fazem esse
   *  papel (delegando para este viewer) — lá usa-se controles={false}
   *  para não duplicar a coluna de botões. */
  controles?: boolean;
  /** Conteúdo exibido DENTRO da camada de tela cheia (ex.: a ficha do
   *  lote tocado, com as ações de status). Precisa viver dentro do
   *  contêiner do viewer: em tela cheia (nativa ou própria) tudo que
   *  está fora dele fica invisível/inalcançável — a ficha renderizada
   *  na árvore da página abre ATRÁS do mapa portado pro <body>
   *  (z 9990 × contexto do modal do app z 100). Só é renderizado
   *  enquanto a tela cheia está ativa. */
  fsChildren?: React.ReactNode;
  /** Popupzinho encostado numa bolinha (28/12/2026): vindo com o id
   *  de um ponto e um texto, o viewer abre um popup do Leaflet colado
   *  naquela bolinha, só com esse texto — no Ver Mapa é o nome de
   *  quem reservou o lote. null (ou sumir) fecha. Como é um popup do
   *  próprio mapa, acompanha pan/zoom e aparece na tela cheia. */
  avisoBolinha?: { pontoId: string; texto: string } | null;
  /** O popup fechou por fora (toque no fundo do mapa): quem chamou
   *  limpa o aviso pra um novo toque no mesmo lote reabrir. */
  onAvisoBolinhaFechado?: () => void;
}

export default function MapaLeafletViewer({
  imageUrl,
  natW = 0,
  natH = 0,
  recorte = null,
  tilesUrl,
  tilesW = 0,
  tilesH = 0,
  tilesMaxNativeZoom = 6,
  pontos,
  raioFracaoLargura,
  bordaPx = 1.5,
  fallbackUrl,
  onSelect,
  apiRef,
  foco,
  minAltura = 320,
  preencher = false,
  controles = true,
  fsChildren,
  avisoBolinha = null,
  onAvisoBolinhaFechado,
}: MapaLeafletViewerProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  // Renderer canvas ÚNICO reutilizado em todos os redesenhos (antes cada
  // redesenho criava um L.canvas novo) + assinatura do conteúdo já
  // desenhado, pra pular redesenhos idênticos.
  const rendererRef = useRef<any>(null);
  const pontosSigRef = useRef<string>("");
  // Camada própria dos selos de divergência ("?"): são marcadores
  // DOM (o canvas não desenha texto) e o tamanho deles é em px de
  // tela — por isso são refeitos a cada zoom (zoomend).
  const seloLayerRef = useRef<L.LayerGroup | null>(null);
  const selosSpecRef = useRef<{ pontos: PontoMapaLeaflet[]; raio: number; W: number; H: number } | null>(null);
  const fitZoomRef = useRef(0);
  // Enquanto o usuário não mexe no mapa, mudanças de tamanho do contêiner
  // (animação de abertura do modal, rotação etc.) refazem o encaixe — sem
  // isso o mapa nascia "zoomado" quando o contêiner mudava de tamanho
  // logo depois da criação.
  const autoFitRef = useRef(true);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  // Popupzinho da bolinha (avisoBolinha): a instância aberta e a
  // assinatura do aviso já mostrado, pra não fechar/reabrir à toa
  // quando o pai re-renderiza com os mesmos pontos.
  const avisoPopupRef = useRef<L.Popup | null>(null);
  const avisoAtualRef = useRef<string>("");
  const onAvisoFechadoRef = useRef(onAvisoBolinhaFechado);
  onAvisoFechadoRef.current = onAvisoBolinhaFechado;
  // Convenção do site (vale para tiles e imagem): latitude NEGATIVA —
  // lat = -(y da imagem), lng = x da imagem. Com latitude positiva o
  // Leaflet pede tiles com y negativo e o mapa de tiles fica em branco.
  // Convenção do site para tiles: o espaço lat/lng é a imagem dividida por
  // 2^ZN (ZN = zoom nativo máximo). Sem isso o zoom de encaixe fica negativo
  // e o Leaflet pede tiles com coordenadas erradas (x/y fora da pirâmide).
  const coordS = tilesUrl ? Math.pow(2, -tilesMaxNativeZoom) : 1;
  const [dims, setDims] = useState<{ w: number; h: number } | null>(
    tilesUrl ? { w: tilesW, h: tilesH } : natW > 0 && natH > 0 ? { w: natW, h: natH } : null
  );
  const rec = !tilesUrl && recorte ? recorte : { xMin: 0, xMax: 100, yMin: 0, yMax: 100 };
  const recSig = `${rec.xMin}|${rec.xMax}|${rec.yMin}|${rec.yMax}`;
  // Área visível no espaço do mapa (a imagem inteira, sem recorte).
  const areaVisivel = (W: number, H: number) =>
    L.latLngBounds(
      L.latLng(-(rec.yMax / 100) * H, (rec.xMin / 100) * W),
      L.latLng(-(rec.yMin / 100) * H, (rec.xMax / 100) * W)
    );
  const [carregou, setCarregou] = useState(false);
  // Tamanho da área disponível (o suporte do portal, medido abaixo): é a
  // base da MOLDURA PADRÃO dos mapas — ver o cálculo de `moldura` antes da
  // renderização.
  const [caixa, setCaixa] = useState<{ w: number; h: number } | null>(null);
  const [telaCheia, setTelaCheia] = useState(false);
  // Tela cheia PRÓPRIA (fallback): no iPhone Safari a Fullscreen API não
  // existe para elementos — requestFullscreen é undefined e o botão morria
  // em silêncio (diagnóstico 20/12/2026: tocar em expandir não mudava nada,
  // nos dois modos). Sem suporte nativo, o viewer entra num modo de tela
  // cheia próprio: o contêiner é portado para o <body> (escapa de qualquer
  // contexto de empilhamento/transform dos ancestrais, que prendia a camada
  // embaixo do cabeçalho e da barra do app) e ocupa 100% da viewport visual.
  const [pseudoFs, setPseudoFs] = useState(false);
  const emFs = telaCheia || pseudoFs;
  // Época do mapa: trocar o destino do portal (lugar × <body>) faz o
  // React recriar os nós DOM do viewer, e o DOM imperativo do Leaflet
  // (panes/canvas) se perde — o mapa precisa ser recriado no nó novo.
  // O efeito detector abaixo percebe a troca e sobe a época, que é
  // dependência dos efeitos de criação e de desenho das bolinhas.
  const [mapEpoch, setMapEpoch] = useState(0);

  const alternarTelaCheia = async () => {
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch {}
      return;
    }
    if (pseudoFs) {
      setPseudoFs(false);
      return;
    }
    const el = wrapRef.current;
    if (el && typeof el.requestFullscreen === "function") {
      try {
        const r = el.requestFullscreen();
        if (r && typeof (r as any).catch === "function") {
          let falhou = false;
          await (r as any).catch(() => { falhou = true; });
          if (!falhou) return; // entrou na tela cheia nativa
        } else {
          return; // navegadores antigos: chamada aceita, sem promise
        }
      } catch {
        // sem suporte na prática — cai para o modo próprio abaixo
      }
    }
    setPseudoFs(true);
    travarPaisagem(); // tenta; no iOS é no-op e a rotação é a do aparelho
  };
  const alternarFsRef = useRef(alternarTelaCheia);
  alternarFsRef.current = alternarTelaCheia;

  // Mede a imagem quando as dimensões naturais não vieram do cadastro.
  useEffect(() => {
    if (tilesUrl) {
      setDims({ w: tilesW, h: tilesH });
      return;
    }
    if (natW > 0 && natH > 0) {
      setDims({ w: natW, h: natH });
      return;
    }
    if (!imageUrl) {
      setDims(null);
      return;
    }
    let vivo = true;
    const img = new Image();
    img.onload = () => {
      if (vivo) setDims({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = imageUrl;
    return () => {
      vivo = false;
    };
  }, [imageUrl, natW, natH, tilesUrl, tilesW, tilesH]);

  // Cria o mapa (uma vez por fonte de imagem/dimensões).
  useEffect(() => {
    if (!elRef.current || !dims || mapRef.current) return;
    const W = dims.w * coordS;
    const H = dims.h * coordS;
    if (!W || !H) return;

    const map = L.map(elRef.current, {
      crs: L.CRS.Simple,
      preferCanvas: true,
      zoomControl: false,
      attributionControl: false,
      // minZoom precisa nascer NEGATIVO: em CRS.Simple o zoom de encaixe
      // de um mapa grande é negativo (ex.: -3,3) e o padrão do Leaflet
      // (minZoom 0) travaria o primeiro fitBounds em zoom 0. Os limites
      // exatos são ajustados logo depois do primeiro encaixe.
      minZoom: -10,
      maxZoom: 10,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      maxBoundsViscosity: 0.8,
      bounceAtZoomLimits: false,
      doubleClickZoom: true,
    });
    mapRef.current = map;

    const inteira = L.latLngBounds(L.latLng(-H, 0), L.latLng(0, W));
    const bounds = areaVisivel(W, H);
    if (tilesUrl) {
      const tl = L.tileLayer(tilesUrl, {
        tileSize: 256,
        minNativeZoom: 0,
        maxNativeZoom: tilesMaxNativeZoom,
        noWrap: true,
        bounds,
        keepBuffer: 4,
      });
      tl.on("load", () => setCarregou(true));
      tl.addTo(map);
    } else if (imageUrl) {
      const ov = L.imageOverlay(imageUrl, inteira, { interactive: false });
      ov.on("load", () => {
        setCarregou(true);
        if (autoFitRef.current && mapRef.current) {
          mapRef.current.fitBounds(bounds, { animate: false });
          fitZoomRef.current = mapRef.current.getZoom();
        }
      });
      ov.addTo(map);
      const elImg = ov.getElement();
      if (elImg && recorte) {
        elImg.style.clipPath = `inset(${rec.yMin}% ${100 - rec.xMax}% ${100 - rec.yMax}% ${rec.xMin}%)`;
      }
    }

    layerRef.current = L.layerGroup().addTo(map);
    seloLayerRef.current = L.layerGroup().addTo(map);
    map.fitBounds(bounds, { animate: false });
    const fitZ = map.getZoom();
    fitZoomRef.current = fitZ;
    map.setMinZoom(Math.max(fitZ - 0.5, -10));
    map.setMaxZoom(tilesUrl ? tilesMaxNativeZoom + 0.5 : fitZ + 4);
    map.setMaxBounds(bounds.pad(0.15));

    if (apiRef) {
      apiRef.current = {
        zoomBy: (delta: number) => {
          autoFitRef.current = false;
          if (mapRef.current) mapRef.current.setZoom(mapRef.current.getZoom() + delta);
        },
        fit: () => {
          if (mapRef.current) mapRef.current.fitBounds(bounds, { animate: true });
        },
        focusOn: (x: number, y: number) => {
          autoFitRef.current = false;
          if (!mapRef.current) return;
          const ll = L.latLng(-((y / 100) * H), (x / 100) * W);
          mapRef.current.flyTo(ll, Math.max(mapRef.current.getZoom(), fitZoomRef.current + 2), { duration: 0.6 });
        },
        mostrar: (x: number, y: number) => {
          const m = mapRef.current;
          if (!m) return;
          m.invalidateSize({ pan: false });
          const ll = L.latLng(-((y / 100) * H), (x / 100) * W), p = m.latLngToContainerPoint(ll), t = m.getSize(), borda = 56;
          const dx = p.x < borda ? p.x - borda : p.x > t.x - borda ? p.x - t.x + borda : 0;
          const dy = p.y < borda ? p.y - borda : p.y > t.y - borda ? p.y - t.y + borda : 0;
          if (dx || dy) m.panBy([dx, dy], { animate: true, duration: 0.25 });
        },
        // Mesma ação do botão "Tela cheia" do próprio viewer — exposta
        // porque os botões de expandir do LotDashboard ficam FORA do
        // viewer (que é renderizado com controles={false}). Passa pela
        // função completa (nativa onde existe; modo próprio onde não).
        toggleFullscreen: () => {
          void alternarFsRef.current();
        },
      };
    }

    // Primeiro gesto do usuário no mapa desliga o encaixe automático.
    const desligarAutoFit = () => {
      autoFitRef.current = false;
    };
    const el = elRef.current;
    el.addEventListener("pointerdown", desligarAutoFit);
    el.addEventListener("wheel", desligarAutoFit, { passive: true });
    el.addEventListener("touchstart", desligarAutoFit, { passive: true });

    let ultimoTam = "";
    let rafResize = 0;
    const ro = new ResizeObserver(() => {
      if (!mapRef.current || !wrapRef.current) return;
      const r = wrapRef.current.getBoundingClientRect();
      const tam = `${Math.round(r.width)}x${Math.round(r.height)}`;
      // Sem mudança REAL de tamanho, não chama invalidateSize: ele dispara
      // um ciclo completo de redraw do Leaflet, e o observador dispara em
      // rajada quando o contêiner troca de lugar (portal da tela cheia) —
      // era essa tempestade de paint/layout que travava a tela cheia no
      // iPhone (medido: long task de ~2s só de "program" do navegador).
      if (tam === ultimoTam) return;
      ultimoTam = tam;
      cancelAnimationFrame(rafResize);
      rafResize = requestAnimationFrame(() => {
        if (!mapRef.current) return;
        // Preso ao topo: o painel de opções muda de altura e o mapa não anda.
        mapRef.current.invalidateSize(preencher ? { pan: false } : undefined);
        if (!autoFitRef.current) return;
        mapRef.current.fitBounds(bounds, { animate: false });
        fitZoomRef.current = mapRef.current.getZoom();
        mapRef.current.setMinZoom(Math.max(fitZoomRef.current - 0.5, -10));
        mapRef.current.setMaxZoom(tilesUrl ? tilesMaxNativeZoom + 0.5 : fitZoomRef.current + 4);
      });
    });
    if (wrapRef.current) ro.observe(wrapRef.current);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafResize);
      if (apiRef) apiRef.current = null;
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      seloLayerRef.current = null;
      selosSpecRef.current = null;
      pontosSigRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dims, imageUrl, tilesUrl, mapEpoch, recSig]);

  // Selos "?" das divergências (27/12/2026): marcadores DOM sobre
  // o canvas, no canto superior direito da bolinha, na cor de
  // quem vendeu. O tamanho é em px de tela (raio × 2^zoom no
  // CRS.Simple), então são refeitos a cada zoomend.
  const desenharSelos = () => {
    const map = mapRef.current;
    const selos = seloLayerRef.current;
    const spec = selosSpecRef.current;
    if (!map || !selos || !spec) return;
    selos.clearLayers();
    const raioPx = spec.raio * Math.pow(2, map.getZoom());
    const d = Math.max(12, Math.min(48, Math.round(raioPx * 2 * 0.54)));
    for (const p of spec.pontos) {
      // Selo "?" da divergência ou "✓" da seleção múltipla — um só
      // selo por bolinha; a divergência (alerta) tem prioridade.
      // Escolhido vence: sem o ✓, o lote com "?" parecia não ter sido tocado.
      const selo = p.selecionado ? { texto: "✓", cor: "#16a34a" } : p.divergencia ? { texto: "?", cor: p.divergencia.cor } : null;
      if (!selo) continue;
      if (p.x < 0 || p.x > 100 || p.y < 0 || p.y > 100) continue;
      const op = p.opacity == null ? 1 : p.opacity;
      const llSelo = L.latLng(
        -((p.y / 100) * spec.H) + spec.raio * 0.68,
        (p.x / 100) * spec.W + spec.raio * 0.68
      );
      const marcador = L.marker(llSelo, {
        interactive: true,
        icon: L.divIcon({
          className: "selo-divergencia-icone",
          html: `<div style="width:${d}px;height:${d}px;border-radius:50%;background:${selo.cor};color:#ffffff;font-weight:800;font-size:${Math.max(9, Math.round(d * 0.66))}px;line-height:1;display:flex;align-items:center;justify-content:center;border:${Math.max(1.5, d * 0.07)}px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.35);opacity:${op};">${selo.texto}</div>`,
          iconSize: [d, d],
          iconAnchor: [d / 2, d / 2],
        }),
      });
      marcador.on("click", () => {
        if (onSelectRef.current) onSelectRef.current(p);
      });
      marcador.addTo(selos);
    }
  };

  // Zoom mudou → o selo muda de tamanho junto com a bolinha.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const refazer = () => desenharSelos();
    map.on("zoomend", refazer);
    return () => {
      map.off("zoomend", refazer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapEpoch, dims]);

  // Popupzinho encostado na bolinha (avisoBolinha): abre um popup do
  // Leaflet na posição do ponto, só com o texto vindo de quem chamou.
  // Trocar de ponto fecha o anterior sozinho (o Leaflet só deixa um
  // popup aberto); tocar no fundo do mapa fecha pelo closeOnClick
  // padrão e o "remove" avisa quem chamou pra limpar o estado.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !dims) return;
    const fechar = () => {
      if (avisoPopupRef.current) map.closePopup(avisoPopupRef.current);
      avisoAtualRef.current = "";
    };
    if (!avisoBolinha) {
      fechar();
      return;
    }
    const assinatura = `${avisoBolinha.pontoId}|${avisoBolinha.texto}`;
    if (avisoAtualRef.current === assinatura && avisoPopupRef.current) return;
    const p = pontos.find((x) => String(x.id) === avisoBolinha.pontoId);
    if (!p) {
      fechar();
      return;
    }
    const W = dims.w * coordS;
    const H = dims.h * coordS;
    const ll = L.latLng(-((p.y / 100) * H), (p.x / 100) * W);
    const texto = avisoBolinha.texto
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
    const popup = L.popup({
      closeButton: false,
      className: "aviso-bolinha-popup",
      offset: [0, -4],
      maxWidth: 240,
    })
      .setLatLng(ll)
      .setContent(
        `<div style="font-size:13px;font-weight:700;color:#1e293b;white-space:nowrap;">${texto}</div>`
      );
    popup.on("remove", () => {
      // Só limpa/avisa se quem saiu é o popup corrente — na troca de
      // ponto, o popup novo já tomou o lugar e o antigo sai em
      // silêncio, sem apagar o aviso novo de quem chamou.
      if (avisoPopupRef.current === popup) {
        avisoPopupRef.current = null;
        avisoAtualRef.current = "";
        onAvisoFechadoRef.current?.();
      }
    });
    avisoPopupRef.current = popup;
    avisoAtualRef.current = assinatura;
    popup.openOn(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avisoBolinha, pontos, dims, mapEpoch]);

  // (Re)desenha as bolinhas no canvas do Leaflet — sem tocar no DOM do React.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer || !dims) return;
    const W = dims.w * coordS;
    const H = dims.h * coordS;
    const raioUnidades = Math.max(0.01, raioFracaoLargura * W);
    // Guarda por assinatura de conteúdo: se nada mudou (mesmos pontos,
    // cores, dimensões e época do mapa), NÃO redesenha — o efeito roda a
    // cada render do pai, e redesenhar 1.272 círculos canvas à toa era
    // parte do peso ao abrir a tela cheia e a aba de preços.
    let sig = `${mapEpoch}|${dims.w}x${dims.h}|${raioFracaoLargura}|${pontos.length}|`;
    for (const p of pontos) {
      sig += `${p.id}:${p.x.toFixed(2)},${p.y.toFixed(2)},${p.fill}${p.metade || ""},${p.opacity == null ? 1 : p.opacity},${p.destaque ? 1 : 0},${p.selecionado ? 1 : 0},${p.divergencia ? `${p.divergencia.cor}|${p.divergencia.anel}` : ""};`;
    }
    if (sig === pontosSigRef.current) return;
    pontosSigRef.current = sig;
    layer.clearLayers();
    const renderer = rendererRef.current || (rendererRef.current = L.canvas({ padding: 0.5 }));
    pontos.forEach((p) => {
      if (p.x < 0 || p.x > 100 || p.y < 0 || p.y > 100) return;
      const ll = L.latLng(-((p.y / 100) * H), (p.x / 100) * W);
      const op = p.opacity == null ? 1 : p.opacity;
      if (p.selecionado) {
        // Halo da seleção múltipla: disco verde por baixo da bolinha
        // (o anel verde da prévia aprovada); o selo "✓" entra na
        // camada de marcadores, junto do selo da divergência.
        const halo = bola(ll, {
          renderer,
          radius: raioUnidades * 1.5,
          stroke: false,
          opacity: op,
          fillColor: "#16a34a",
          fillOpacity: op,
        });
        halo.on("click", () => {
          if (onSelectRef.current) onSelectRef.current(p);
        });
        halo.addTo(layer);
      }
      // Bolinha = DOIS círculos concêntricos no espaço de coordenadas do
      // mapa: externo BRANCO SÓLIDO de raio R e interno com a cor do status
      // de raio R×0,8. O anel branco resultante tem espessura radial 0,2R =
      // 10% do diâmetro total (2R) em QUALQUER zoom — padrão escolhido pelo
      // Rafael em 20/12/2026 (comparação 25/15/10). Nada de traço (weight)
      // em pixel de tela, que afinava ao aproximar e engrossava ao afastar.
      // O diâmetro total (2R) é o diâmetro calibrado que os chamadores
      // passam em raioFracaoLargura.
      const externo = bola(ll, {
        renderer,
        radius: raioUnidades,
        stroke: false,
        opacity: op,
        fillColor: "#ffffff",
        fillOpacity: op,
      });
      externo.on("click", () => {
        if (onSelectRef.current) onSelectRef.current(p);
      });
      externo.addTo(layer);
      if (p.divergencia) {
        // SELO DE DIVERGÊNCIA (27/12/2026 — desenho da prévia v2
        // aprovada): dentro do filete branco fino vai o anel
        // VERMELHO grosso (25% do diâmetro) e o centro na cor do
        // fill (o AZUL de disponível que o chamador passou: o
        // mapa leu azul, mas a venda confirmada manda no status).
        // O selo "?" entra por cima, na camada de marcadores.
        const anel = bola(ll, {
          renderer,
          radius: raioUnidades * 0.95,
          stroke: false,
          opacity: op,
          fillColor: p.divergencia.anel,
          fillOpacity: op,
        });
        anel.on("click", () => {
          if (onSelectRef.current) onSelectRef.current(p);
        });
        anel.addTo(layer);
        const centro = bola(ll, {
          renderer,
          radius: raioUnidades * 0.45,
          stroke: false,
          opacity: op,
          fillColor: p.fill,
          fillOpacity: op,
        });
        centro.on("click", () => {
          if (onSelectRef.current) onSelectRef.current(p);
        });
        centro.addTo(layer);
      } else {
      const interno = bola(ll, {
        renderer,
        radius: raioUnidades * 0.8,
        stroke: false,
        opacity: op,
        fillColor: p.fill,
        fillOpacity: op,
      });
      interno.on("click", () => {
        if (onSelectRef.current) onSelectRef.current(p);
      });
      interno.addTo(layer);
      if (p.metade) {
        const r = raioUnidades * 0.8;
        const arco = Array.from({ length: 13 }, (_, i) => {
          const a = -Math.PI / 2 + (Math.PI * i) / 12;
          return L.latLng(ll.lat + r * Math.sin(a), ll.lng + r * Math.cos(a));
        });
        const meia = L.polygon(arco, { renderer, stroke: false, fillColor: p.metade, fillOpacity: op, smoothFactor: 0 });
        meia.on("click", () => {
          if (onSelectRef.current) onSelectRef.current(p);
        });
        meia.addTo(layer);
      }
      }
      if (p.destaque) {
        bola(ll, {
          renderer,
          radius: raioUnidades * 2.1,
          color: "#dc2626",
          weight: 2.5,
          opacity: 1,
          fill: false,
          dashArray: "6 5",
        }).addTo(layer);
      }
    });
    // Selos "?" por cima do canvas (a especificação fica guardada
    // pro redesenho no zoomend).
    selosSpecRef.current = { pontos, raio: raioUnidades, W, H };
    desenharSelos();
  }, [pontos, dims, raioFracaoLargura, bordaPx, mapEpoch]);

  // Detector de troca de nó (portal lugar × <body>): se o contêiner do
  // mapa vivo não é mais o nó atual do viewer, o React recriou o DOM e o
  // mapa ficou órfão — zera as refs e sobe a época para os efeitos de
  // criação/desenho reconstruírem tudo no nó novo (a limpeza do efeito
  // de criação remove o mapa antigo).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const cont = map.getContainer();
    // Órfão também quando o nó atual sumiu (ref nula) ou o contêiner do
    // mapa vivo saiu do documento (troca de fonte do mapa no iPhone podia
    // deixar o Leaflet preso num nó desconectado: a foto do mapa aparecia,
    // mas nenhum toque chegava nele e a página atrás é que mexia).
    if (!elRef.current || cont !== elRef.current || !cont.isConnected) {
      mapRef.current = null;
      layerRef.current = null;
      seloLayerRef.current = null;
      selosSpecRef.current = null;
      setMapEpoch((e) => e + 1);
    }
  });

  // Foco externo (Ver no mapa).
  const focoNonce = foco?.nonce;
  useEffect(() => {
    if (!foco || !mapRef.current || !dims) return;
    autoFitRef.current = false;
    const W = dims.w * coordS;
    const H = dims.h * coordS;
    const ll = L.latLng(-((foco.y / 100) * H), (foco.x / 100) * W);
    mapRef.current.flyTo(ll, Math.max(mapRef.current.getZoom(), fitZoomRef.current + 2), { duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoNonce]);

  useEffect(() => {
    // Padrão de tela cheia dos mapas: entrou → trava em PAISAGEM (onde o
    // navegador suporta; no iOS Safari a página não força rotação e a tela
    // acompanha o aparelho); saiu (botão ou ESC) → destrava.
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      setTelaCheia(fs);
      if (fs) travarPaisagem();
      else destravarOrientacao();
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Modo próprio de tela cheia: trava a rolagem do fundo, ESC sai, e o
  // mapa recalcula o tamanho ao entrar/sair (o ResizeObserver do contêiner
  // também dispara e refaz o encaixe enquanto o usuário não mexeu no mapa).
  useEffect(() => {
    if (!pseudoFs) {
      destravarOrientacao();
      return;
    }
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPseudoFs(false);
    };
    document.addEventListener("keydown", onKey);
    const t1 = window.setTimeout(() => mapRef.current?.invalidateSize(), 50);
    const t2 = window.setTimeout(() => mapRef.current?.invalidateSize(), 300);
    return () => {
      document.body.style.overflow = overflowAnterior;
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [pseudoFs]);

  const btnCls =
    "w-9 h-9 bg-white rounded-xl shadow-md border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 active:scale-90 transition-all";

  // ── MOLDURA PADRÃO DOS MAPAS (padronização 20/12/2026) ──────────────────
  // Fora da tela cheia, TODOS os mapas abrem na mesma moldura: um quadro
  // com a PROPORÇÃO DA PRÓPRIA IMAGEM, centralizado na área disponível e
  // do maior tamanho que couber sem esticar nem cortar — o comportamento
  // dos mapas do site e do motor antigo (imagem em largura total, altura
  // pela proporção), tendo os mapas do Mararu como referência. Antes a
  // moldura era o retângulo que sobrava de cada tela (flex-1) e o
  // fitBounds só encaixava o mapa dentro dele: o mesmo mapa saía gigante
  // numa tela e minúsculo noutra. Em tela cheia (nativa ou própria) o mapa
  // continua ocupando a tela inteira, como já era.
  const moldura = (() => {
    if (preencher || !dims || emFs || !caixa || caixa.w <= 0 || caixa.h <= 0) return null;
    const ar = (dims.w * (rec.xMax - rec.xMin)) / (dims.h * (rec.yMax - rec.yMin));
    if (!Number.isFinite(ar) || ar <= 0) return null;
    const fw = Math.min(caixa.w, caixa.h * ar);
    let fh = fw / ar;
    // Piso de altura (minAltura): mapa muito panorâmico em tela estreita
    // não vira uma tirinha — a caixa fica um pouco mais alta e o Leaflet
    // centraliza o mapa inteiro dentro dela, sem cortar nada.
    if (fh < minAltura && minAltura <= caixa.h) fh = minAltura;
    return { w: Math.round(fw), h: Math.round(fh) };
  })();

  const conteudo = (
    <div
      ref={wrapRef}
      className={`app-map-viewer relative bg-slate-100 overflow-hidden ${pseudoFs ? "app-map-pseudo-fs fixed inset-0" : moldura ? "rounded-2xl shrink-0" : `flex-1 min-h-0 w-full ${preencher ? "" : "rounded-2xl"}`}`}
      style={moldura ? { width: moldura.w, height: moldura.h } : { minHeight: preencher ? 0 : minAltura }}
      data-mapa-leaflet="true"
    >
      {fallbackUrl && !carregou && (
        <img
          src={fallbackUrl}
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          draggable={false}
        />
      )}
      <div ref={elRef} className="absolute inset-0" style={{ background: "#f1f5f9" }} />

      {/* Em tela cheia (nativa ou própria) SEMPRE há um ✕ de saída visível
          e tocável, com respiro de 16px + safe-area — inclusive quando o
          viewer é renderizado com controles={false} (LotDashboard), caso
          em que os botões externos ficam fora da tela cheia. */}
      {emFs && (
        <button
          type="button"
          aria-label="Sair da tela cheia"
          className="absolute z-[600] h-10 px-3.5 bg-white rounded-xl shadow-md border border-slate-200 flex items-center gap-1.5 text-slate-700 text-xs font-black uppercase hover:bg-slate-50 active:scale-95 transition-all"
          style={{
            top: "calc(1rem + env(safe-area-inset-top, 0px))",
            right: "calc(1rem + env(safe-area-inset-right, 0px))",
          }}
          onClick={() => void alternarTelaCheia()}
        >
          <X size={16} />
          Sair
        </button>
      )}

      {/* Controles do próprio mapa (zoom por botões + tela cheia). Em tela
          cheia a coluna aparece SEMPRE (mesmo com controles={false}) e
          desce abaixo do botão Sair, respeitando a safe-area. */}
      {(controles || emFs) && (
      <div
        className="absolute z-[500] flex flex-col gap-1.5"
        style={
          emFs
            ? {
                top: "calc(4.25rem + env(safe-area-inset-top, 0px))",
                right: "calc(1rem + env(safe-area-inset-right, 0px))",
              }
            : { top: "0.75rem", right: "0.75rem" }
        }
      >
        <button
          type="button"
          aria-label="Aproximar"
          className={btnCls}
          onClick={() => {
            autoFitRef.current = false;
            mapRef.current?.zoomIn();
          }}
        >
          <Plus size={18} />
        </button>
        <button
          type="button"
          aria-label="Afastar"
          className={btnCls}
          onClick={() => {
            autoFitRef.current = false;
            mapRef.current?.zoomOut();
          }}
        >
          <Minus size={18} />
        </button>
        <button
          type="button"
          aria-label="Encaixar o mapa inteiro"
          className={btnCls}
          onClick={() => {
            if (mapRef.current && dims) {
              mapRef.current.fitBounds(
                areaVisivel(dims.w * coordS, dims.h * coordS),
                { animate: true }
              );
            }
          }}
        >
          <Crosshair size={16} />
        </button>
        <button
          type="button"
          aria-label="Tela cheia"
          className={btnCls}
          onClick={() => void alternarTelaCheia()}
        >
          {emFs ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
      )}

      {!dims && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-500 pointer-events-none">
          <div className="w-8 h-8 border-[3px] border-emerald-600 border-t-transparent rounded-full animate-spin" />
          <p className="font-bold text-sm text-slate-700">Carregando mapa…</p>
        </div>
      )}

      {/* Ficha do lote em tela cheia: renderizada DENTRO do contêiner do
          viewer pra ficar visível e tocável nos dois modos de tela cheia
          (nativa = só o elemento em FS aparece; própria = portal no
          <body> acima da árvore do app). */}
      {emFs && fsChildren}
    </div>
  );

  // O viewer vive SEMPRE dentro de um portal: no lugar, o destino é o
  // suporte abaixo (que ocupa o espaço do viewer no layout); no modo
  // próprio de tela cheia, o destino vira o <body>. Trocar o destino
  // recria os nós DOM do viewer (o DOM imperativo do Leaflet se perde),
  // e o efeito detector reconstrói o mapa no nó novo via mapEpoch.
  const [suporteEl, setSuporteEl] = useState<HTMLDivElement | null>(null);

  // Mede a área disponível (o suporte) para a moldura padrão. Só atualiza
  // quando o tamanho muda de verdade (arredondado), para não criar ciclo
  // de renderização com o ResizeObserver.
  useEffect(() => {
    if (!suporteEl) return;
    const ro = new ResizeObserver(() => {
      const r = suporteEl.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setCaixa((atual) => (atual && atual.w === w && atual.h === h ? atual : { w, h }));
    });
    ro.observe(suporteEl);
    return () => ro.disconnect();
  }, [suporteEl]);

  return (
    <div
      ref={setSuporteEl}
      className={`relative flex-1 min-h-0 w-full flex flex-col ${moldura ? "items-center justify-center" : ""}`}
    >
      {suporteEl && createPortal(conteudo, pseudoFs ? document.body : suporteEl)}
    </div>
  );
}
