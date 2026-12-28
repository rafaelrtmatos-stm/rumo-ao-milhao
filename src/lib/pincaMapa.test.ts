// Rodar: npx tsx src/lib/pincaMapa.test.ts
import { GestosMapa, distancia, fracaoSobPonto, meio, rolagemParaFracao, zoomPinca, type CtxGestos } from "./pincaMapa";
let f = 0, n = 0;
const t = (nome: string, ok: boolean, d: any = "") => { n++; if (!ok) f++; console.log(`${ok ? "PASS" : "FAIL"}  ${nome} ${ok ? "" : JSON.stringify(d)}`); };
const perto = (a: number, b: number, tol = 0.001) => Math.abs(a - b) <= tol;

// Área visível de 380×640 na origem (0,0); conteúdo 1900×800 (zoom 1).
const ctxBase: CtxGestos = { zoom: 1, zoomMin: 0.35, zoomMax: 4, boxW: 1900, boxH: 800, scrollLeft: 0, scrollTop: 80, areaLeft: 0, areaTop: 0 };

// ── Peças puras ──────────────────────────────────────────────────
t("distância e meio", distancia({ x: 0, y: 0 }, { x: 3, y: 4 }) === 5 && meio({ x: 0, y: 0 }, { x: 10, y: 20 }).x === 5 && meio({ x: 0, y: 0 }, { x: 10, y: 20 }).y === 10);
t("zoom da pinça dobra com a abertura", zoomPinca(1, 100, 200, 0.35, 4) === 2);
t("zoom da pinça fecha pela metade", zoomPinca(2, 200, 100, 0.35, 4) === 1);
t("zoom da pinça trava no máximo", zoomPinca(3, 100, 300, 0.35, 4) === 4);
t("zoom da pinça trava no mínimo", zoomPinca(0.5, 200, 50, 0.35, 4) === 0.35);
t("distância inicial zero não quebra", zoomPinca(1.5, 0, 100, 0.35, 4) === 1.5);

// Âncora: a fração sob o meio dos dedos continua sob o meio dos dedos.
{
  const ctx = { ...ctxBase, scrollLeft: 500, scrollTop: 80 };
  const f = fracaoSobPonto(ctx, 70, 90); // pinça num canto (perto do topo-esquerda da tela)
  t("fração sob o ponto do canto", perto(f.fx, 570 / 1900) && perto(f.fy, 170 / 800), f);
  // Zoom 2×: o conteúdo dobra; a rolagem nova tem que deixar a MESMA
  // fração sob o MESMO ponto da tela (70, 90).
  const r = rolagemParaFracao(f.fx, f.fy, 3800, 1600, 70, 90);
  t("após zoom 2×, a fração segue sob o ponto", perto((r.left + 70) / 3800, f.fx) && perto((r.top + 90) / 1600, f.fy), r);
  // Com o meio dos dedos no CENTRO da tela, a conta é a mesma do zoom
  // antigo (ancorado no centro) — os botões não mudam de comportamento.
  const fc = fracaoSobPonto(ctx, 190, 320);
  const rc = rolagemParaFracao(fc.fx, fc.fy, 3800, 1600, 190, 320);
  t("no centro, equivale ao zoom antigo", perto(rc.left, fc.fx * 3800 - 190) && perto(rc.top, fc.fy * 1600 - 320), rc);
}

// ── Máquina de gestos ────────────────────────────────────────────
// Toque curto e parado = escolha de lote.
{
  const g = new GestosMapa();
  g.descer(1, 100, 100, ctxBase);
  const a = g.subir(1, 102, 101, ctxBase);
  t("toque curto seleciona", a?.tipo === "toque" && a.x === 102 && a.y === 101, a);
}
// Toque que andou = arrasto (rola), nunca escolha.
{
  const g = new GestosMapa();
  g.descer(1, 100, 100, ctxBase);
  const m = g.mover(1, 140, 100, ctxBase);
  t("arrasto rola o mapa", m?.tipo === "rolar" && m.left === -40 && m.top === 80, m);
  const a = g.subir(1, 140, 100, ctxBase);
  t("fim do arrasto não seleciona", a === null, a);
}
// Pinça num canto: sai ação de zoom com a âncora no meio dos dedos.
{
  const g = new GestosMapa();
  const ctx = { ...ctxBase, scrollLeft: 500, scrollTop: 80 };
  g.descer(1, 40, 60, ctx);
  g.descer(2, 100, 120, ctx); // meio em (70, 90), distância ~84,85
  const a = g.mover(2, 130, 150, ctx); // abre: distância ~127,3 → zoom ~1,5
  const f = fracaoSobPonto(ctx, 70, 90);
  t("pinça gera zoom ancorado no meio dos dedos",
    a?.tipo === "zoom" && perto(a.zoom, 1.5, 0.01) && perto(a.fx, f.fx) && perto(a.fy, f.fy) && a.ox === 85 && a.oy === 105, a);
  // Levantar um dedo no meio da pinça: nada de toque, nada de pulo.
  const depois = g.subir(2, 130, 150, { ...ctx, zoom: 1.5, boxW: 2850, boxH: 1200, scrollLeft: 755, scrollTop: 225 });
  t("levantar um dedo da pinça não seleciona", depois === null, depois);
  const resto = g.mover(1, 30, 50, { ...ctx, zoom: 1.5, boxW: 2850, boxH: 1200, scrollLeft: 755, scrollTop: 225 });
  t("o dedo que ficou arrasta sem pulo", resto?.tipo === "rolar" && resto.left === 765 && resto.top === 235, resto);
  const fim = g.subir(1, 30, 50, { ...ctx, zoom: 1.5, boxW: 2850, boxH: 1200, scrollLeft: 765, scrollTop: 235 });
  t("fim do arrasto pós-pinça não seleciona", fim === null, fim);
}
// Pinça fechando até o mínimo: trava no zoomMin e o meio arrasta junto.
{
  const g = new GestosMapa();
  g.descer(1, 100, 100, ctxBase);
  g.descer(2, 200, 100, ctxBase);
  const a1 = g.mover(2, 120, 100, ctxBase); // distância 100→20: zoom bruto 0,2 → trava em 0,35
  t("pinça fechando trava no mínimo", a1?.tipo === "zoom" && a1.zoom === 0.35, a1);
  const ctxMin = { ...ctxBase, zoom: 0.35, boxW: 665, boxH: 280 };
  const a2 = g.mover(2, 110, 100, ctxMin); // já no mínimo: vira rolagem acompanhando o meio
  t("no limite, o meio dos dedos arrasta", a2?.tipo === "rolar", a2);
}
// Cancelamento no meio do toque não seleciona.
{
  const g = new GestosMapa();
  g.descer(1, 100, 100, ctxBase);
  g.cancelar(1);
  const a = g.subir(1, 100, 100, ctxBase);
  t("cancelar não seleciona", a === null, a);
}

console.log(`\n${n - f}/${n}`);
if (f) process.exit(1);
