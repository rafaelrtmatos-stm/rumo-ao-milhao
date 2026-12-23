// ─────────────────────────────────────────────────────────────────────────────
// Testes do ZOOM DO LEITOR DE PDF da aba WhatsApp (rodada 23/12/2026,
// autorizada pelo Rafael 10:02): zoom SÓ no PDF — pinça, botões +/−
// e toque duplo mudam a escala do documento; a matemática é pura
// (pdfZoom.ts) e é o que dá pra provar sem DOM. O gesto em si
// (pointer events contidos no visualizador) só o teste ao vivo
// no iPhone dele prova.
// Rodar com:  npx tsx src/whatsapp/pdfZoom.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  PDF_ESCALA_RENDER_MAX,
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  PDF_ZOOM_PASSO,
  PDF_ZOOM_TOQUE_DUPLO,
  distanciaEntrePontos,
  escalaAjuste,
  escalaDeRenderizacao,
  limitarZoom,
  rolagemAncora,
  zoomDaPinca,
  zoomDoBotao,
  zoomDoToqueDuplo,
} from "./pdfZoom";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) {
    console.log(`PASS  ${nome}`);
  } else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}
function perto(a: number, b: number, eps = 1e-9) {
  return Math.abs(a - b) <= eps;
}

// ── limitarZoom ──────────────────────────────────────────────
teste("zoom abaixo do mínimo vira o encaixe (1)", limitarZoom(0.4) === PDF_ZOOM_MIN);
teste("zoom acima do máximo é cortado em 5", limitarZoom(9) === PDF_ZOOM_MAX);
teste("zoom no meio fica como está", limitarZoom(2.5) === 2.5);
teste("zoom NaN vira o encaixe", limitarZoom(Number.NaN) === PDF_ZOOM_MIN);
teste("zoom infinito vira o encaixe", limitarZoom(Infinity) === PDF_ZOOM_MIN);

// ── distanciaEntrePontos ─────────────────────────────────────
teste("distância 3-4-5 é 5", distanciaEntrePontos(0, 0, 3, 4) === 5);
teste("distância do mesmo ponto é 0", distanciaEntrePontos(7, 9, 7, 9) === 0);
teste(
  "distância é simétrica",
  distanciaEntrePontos(1, 2, 4, 6) === distanciaEntrePontos(4, 6, 1, 2)
);

// ── zoomDaPinca ──────────────────────────────────────────────
teste(
  "pinça abrindo o dobro dobra o zoom",
  perto(zoomDaPinca(1.5, 100, 200), 3)
);
teste(
  "pinça fechando pela metade divide o zoom",
  perto(zoomDaPinca(3, 200, 100), 1.5)
);
teste(
  "pinça gigante é cortada no máximo",
  zoomDaPinca(4, 100, 400) === PDF_ZOOM_MAX
);
teste(
  "pinça mínima é cortada no encaixe",
  zoomDaPinca(1.2, 200, 50) === PDF_ZOOM_MIN
);
teste(
  "pinça com distância inicial 0 não muda o zoom",
  zoomDaPinca(2, 0, 300) === 2
);
teste(
  "pinça sem mexer a distância mantém o zoom",
  perto(zoomDaPinca(2.2, 150, 150), 2.2)
);

// ── zoomDoBotao ──────────────────────────────────────────────
teste(
  "botão + multiplica pelo passo",
  perto(zoomDoBotao(1, 1), PDF_ZOOM_PASSO)
);
teste(
  "botão − divide pelo passo",
  perto(zoomDoBotao(PDF_ZOOM_PASSO, -1), 1)
);
teste(
  "botão − no encaixe não desce do mínimo",
  zoomDoBotao(PDF_ZOOM_MIN, -1) === PDF_ZOOM_MIN
);
teste(
  "botão + no máximo não passa do teto",
  zoomDoBotao(PDF_ZOOM_MAX, 1) === PDF_ZOOM_MAX
);
teste(
  "botões ida e volta se cancelam",
  perto(zoomDoBotao(zoomDoBotao(2, 1), -1), 2)
);

// ── zoomDoToqueDuplo ─────────────────────────────────────────
teste(
  "toque duplo no encaixe vai pro zoom de leitura",
  zoomDoToqueDuplo(PDF_ZOOM_MIN) === PDF_ZOOM_TOQUE_DUPLO
);
teste(
  "toque duplo com zoom volta pro encaixe",
  zoomDoToqueDuplo(PDF_ZOOM_TOQUE_DUPLO) === PDF_ZOOM_MIN
);
teste(
  "toque duplo com zoom alto também volta pro encaixe",
  zoomDoToqueDuplo(4.7) === PDF_ZOOM_MIN
);

// ── escalaAjuste ─────────────────────────────────────────────
teste("página de 1000 numa caixa de 500 encaixa em 0.5", escalaAjuste(1000, 500) === 0.5);
teste("página menor que a caixa encaixa acima de 1", escalaAjuste(400, 800) === 2);
teste("largura de página inválida devolve 1", escalaAjuste(0, 500) === 1);
teste("largura de caixa inválida devolve 1", escalaAjuste(1000, 0) === 1);

// ── escalaDeRenderizacao ─────────────────────────────────────
teste(
  "render no encaixe com DPR 2 dobra a escala",
  perto(escalaDeRenderizacao(0.5, 1, 2), 1)
);
teste(
  "render com zoom multiplica junto",
  perto(escalaDeRenderizacao(0.5, 2, 1), 1)
);
teste(
  "DPR 3 é tratado como 2 (teto de custo)",
  perto(escalaDeRenderizacao(1, 1, 3), 2)
);
teste(
  "escala de render tem teto de nitidez",
  escalaDeRenderizacao(1, PDF_ZOOM_MAX, 2) === PDF_ESCALA_RENDER_MAX
);
teste(
  "DPR inválido cai pra 1",
  perto(escalaDeRenderizacao(0.5, 2, Number.NaN), 1)
);

// ── rolagemAncora ────────────────────────────────────────────
teste(
  "dobrar o zoom com centro parado dobra (rolagem + centro)",
  perto(rolagemAncora(0, 200, 1, 2), 200)
);
teste(
  "voltar o zoom à metade desfaz a âncora",
  perto(rolagemAncora(200, 200, 2, 1), 0)
);
teste(
  "âncora nunca devolve rolagem negativa",
  rolagemAncora(0, 100, 2, 1) === 0
);
teste(
  "zoom igual não mexe na rolagem",
  perto(rolagemAncora(350, 180, 2, 2), 350)
);
teste(
  "âncora com zoom inválido preserva a rolagem",
  rolagemAncora(120, 50, 0, 2) === 120
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
