// Pinça no mapa de reservas (correção do Rafael, 28/12/2026: "não
// consigo dar o zoom com pinça no celular — quero o zoom exatamente
// onde eu mirei"). Matemática e máquina de gestos do EditorMapaReservas
// (src/components/MapaReservas.tsx), separadas em funções puras pra
// testar sem a tela:
//
// - PINÇA (dois dedos): o zoom escala em volta do MEIO dos dedos — a
//   fração do mapa que está sob o meio dos dedos no começo do gesto
//   continua sob o meio dos dedos o gesto inteiro (âncora no foco).
// - ARRASTO (um dedo): rola o mapa; só vira arrasto depois de passar
//   do limiar — abaixo dele é TOQUE (escolher o lote), como hoje.
// - Levantar um dedo no meio da pinça NÃO vira toque nem faz o mapa
//   pular: o dedo que ficou recomeça como arrasto da posição atual.

export interface PontoTela { x: number; y: number }

export interface CtxGestos {
  zoom: number;
  zoomMin: number;
  zoomMax: number;
  boxW: number; // tamanho atual do conteúdo (na escala do zoom atual)
  boxH: number;
  scrollLeft: number;
  scrollTop: number;
  areaLeft: number; // getBoundingClientRect da área visível
  areaTop: number;
}

export type AcaoGesto =
  | { tipo: "zoom"; zoom: number; fx: number; fy: number; ox: number; oy: number }
  | { tipo: "rolar"; left: number; top: number }
  | { tipo: "toque"; x: number; y: number };

// Desvio máximo (px) pra um toque ainda contar como toque de escolha.
export const LIMIAR_TOQUE = 8;

export const distancia = (a: PontoTela, b: PontoTela): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

export const meio = (a: PontoTela, b: PontoTela): PontoTela => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

// Zoom da pinça: proporcional à abertura dos dedos, preso nos limites.
export function zoomPinca(zoomIni: number, distIni: number, distAtual: number, zoomMin: number, zoomMax: number): number {
  if (!(distIni > 0)) return zoomIni;
  return Math.min(zoomMax, Math.max(zoomMin, zoomIni * (distAtual / distIni)));
}

// Fração do conteúdo (0..1 em x e y) que está sob um ponto da tela.
export function fracaoSobPonto(ctx: CtxGestos, clientX: number, clientY: number): { fx: number; fy: number } {
  return {
    fx: (ctx.scrollLeft + clientX - ctx.areaLeft) / ctx.boxW,
    fy: (ctx.scrollTop + clientY - ctx.areaTop) / ctx.boxH,
  };
}

// Rolagem que deixa a fração (fx, fy) exatamente sob o deslocamento
// (ox, oy) dentro da área visível — é a conta que ancora o zoom.
export function rolagemParaFracao(fx: number, fy: number, boxW: number, boxH: number, ox: number, oy: number): { left: number; top: number } {
  return { left: fx * boxW - ox, top: fy * boxH - oy };
}

export class GestosMapa {
  private dedos = new Map<number, PontoTela>();
  private modo: "parado" | "toque" | "arrasto" | "pinca" = "parado";
  private iniX = 0;
  private iniY = 0;
  private scrollIniX = 0;
  private scrollIniY = 0;
  private distIni = 0;
  private zoomIni = 0;
  private fx = 0;
  private fy = 0;

  descer(id: number, x: number, y: number, ctx: CtxGestos): void {
    this.dedos.set(id, { x, y });
    if (this.dedos.size === 1) {
      this.modo = "toque";
      this.iniX = x; this.iniY = y;
      this.scrollIniX = ctx.scrollLeft; this.scrollIniY = ctx.scrollTop;
    } else if (this.dedos.size === 2) {
      const [a, b] = [...this.dedos.values()];
      this.modo = "pinca";
      this.distIni = distancia(a, b);
      this.zoomIni = ctx.zoom;
      const m = meio(a, b);
      const f = fracaoSobPonto(ctx, m.x, m.y);
      this.fx = f.fx; this.fy = f.fy;
    }
  }

  mover(id: number, x: number, y: number, ctx: CtxGestos): AcaoGesto | null {
    if (!this.dedos.has(id)) return null;
    this.dedos.set(id, { x, y });
    if (this.modo === "pinca" && this.dedos.size >= 2) {
      const [a, b] = [...this.dedos.values()];
      const m = meio(a, b);
      const ox = m.x - ctx.areaLeft, oy = m.y - ctx.areaTop;
      const z = zoomPinca(this.zoomIni, this.distIni, distancia(a, b), ctx.zoomMin, ctx.zoomMax);
      if (z !== ctx.zoom) return { tipo: "zoom", zoom: z, fx: this.fx, fy: this.fy, ox, oy };
      // Zoom já no limite: o meio dos dedos arrasta o mapa junto.
      const r = rolagemParaFracao(this.fx, this.fy, ctx.boxW, ctx.boxH, ox, oy);
      return { tipo: "rolar", left: r.left, top: r.top };
    }
    if ((this.modo === "toque" || this.modo === "arrasto") && this.dedos.size === 1) {
      const dx = x - this.iniX, dy = y - this.iniY;
      if (this.modo === "toque" && Math.hypot(dx, dy) > LIMIAR_TOQUE) this.modo = "arrasto";
      if (this.modo === "arrasto") return { tipo: "rolar", left: this.scrollIniX - dx, top: this.scrollIniY - dy };
    }
    return null;
  }

  subir(id: number, x: number, y: number, ctx: CtxGestos): AcaoGesto | null {
    if (!this.dedos.has(id)) return null;
    this.dedos.delete(id);
    if (this.modo === "pinca") {
      if (this.dedos.size === 1) {
        // O dedo que ficou recomeça como arrasto daqui — sem pulo e
        // sem virar toque de escolha.
        const [r] = [...this.dedos.values()];
        this.modo = "arrasto";
        this.iniX = r.x; this.iniY = r.y;
        this.scrollIniX = ctx.scrollLeft; this.scrollIniY = ctx.scrollTop;
      } else if (this.dedos.size === 0) {
        this.modo = "parado";
      }
      return null;
    }
    if (this.modo === "toque") {
      this.modo = this.dedos.size === 0 ? "parado" : this.modo;
      // Sem evento de movimento no meio, o desvio é conferido aqui.
      if (Math.hypot(x - this.iniX, y - this.iniY) > LIMIAR_TOQUE) return null;
      return { tipo: "toque", x, y };
    }
    if (this.dedos.size === 0) this.modo = "parado";
    return null;
  }

  cancelar(id: number): void {
    this.dedos.delete(id);
    if (this.dedos.size === 0) this.modo = "parado";
    else if (this.modo === "pinca" && this.dedos.size === 1) this.modo = "arrasto";
  }
}
