// ─────────────────────────────────────────────────────────────────────────────
// Testes do renderizador de PDF do mapa (a peça que alimenta o leitor).
// Rodar com:  npx tsx src/monitoramento/renderizadorMapaPdf.test.ts
// Cobre o que é puro e roda em Node: amostrador de pixels, escala com os
// limites de canvas mobile, validação dos bytes e a integração
// amostrador → lerMapa com pontos sintéticos.
// NÃO cobre o render de um PDF de verdade: isso precisa de canvas do
// navegador (pdfjs + getImageData) e não há implementação de canvas entre
// as dependências do projeto — o caminho do navegador segue o mesmo padrão
// já usado no App.tsx e é conferido por build/tipos.
// ─────────────────────────────────────────────────────────────────────────────

import { lerMapa, type CorRGB } from "./leitorMapa.js";
import type { PontoOficial } from "./motor.js";
import {
  LIMITE_AREA_PX,
  LIMITE_DIMENSAO_PX,
  calcularEscalaRenderizacao,
  criarAmostradorDePixels,
  renderizarMapaPdf,
  validarBytesPdf,
} from "./renderizadorMapaPdf.js";

let falhas = 0;
let total = 0;
const pendentes: Promise<void>[] = [];

function teste(nome: string, fn: () => void | Promise<void>) {
  total++;
  pendentes.push(
    (async () => {
      try {
        await fn();
        console.log(`PASS  ${nome}`);
      } catch (e: any) {
        falhas++;
        console.log(`FAIL  ${nome}\n      ${e?.message || e}`);
      }
    })()
  );
}

function ok(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}
function igual<T>(a: T, b: T, msg: string) {
  if (a !== b) throw new Error(`${msg} (esperado: ${String(b)}, veio: ${String(a)})`);
}
function corIgual(cor: CorRGB, r: number, g: number, b: number, msg: string) {
  if (cor.r !== r || cor.g !== g || cor.b !== b) {
    throw new Error(`${msg} (esperado rgb(${r},${g},${b}), veio rgb(${cor.r},${cor.g},${cor.b}))`);
  }
}
function lanca(fn: () => unknown, trecho: string, msg: string) {
  try {
    fn();
  } catch (e: any) {
    ok(
      String(e?.message || e).includes(trecho),
      `${msg} (erro veio sem "${trecho}": ${e?.message || e})`
    );
    return;
  }
  throw new Error(`${msg} (não lançou erro)`);
}
async function rejeita(fn: () => Promise<unknown>, trecho: string, msg: string) {
  try {
    await fn();
  } catch (e: any) {
    ok(
      String(e?.message || e).includes(trecho),
      `${msg} (erro veio sem "${trecho}": ${e?.message || e})`
    );
    return;
  }
  throw new Error(`${msg} (não rejeitou)`);
}

/** Monta um buffer RGBA width x height pintado por uma função (x, y) → RGBA. */
function bufferRgba(
  width: number,
  height: number,
  pintar: (x: number, y: number) => [number, number, number, number]
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pintar(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { data, width, height };
}

// 1) Amostrador: mapeamento porcentagem → pixel -------------------------------
teste("1. Amostrador lê a cor certa do buffer RGBA conhecido", () => {
  // 4x2: cada pixel com cor única derivada da posição.
  const dados = bufferRgba(4, 2, (x, y) => [x * 50, y * 100, 7, 255]);
  const amostrar = criarAmostradorDePixels(dados);
  corIgual(amostrar(0, 0), 0, 0, 7, "canto superior esquerdo");
  corIgual(amostrar(30, 60), 50, 100, 7, "30% de 4 = pixel x=1; 60% de 2 = pixel y=1");
  corIgual(amostrar(99, 99), 150, 100, 7, "quase no fim = último pixel");
});

// 2) Amostrador: bordas e fora da faixa ---------------------------------------
teste("2. Amostrador limita às bordas (0%, 100%, fora da faixa, NaN)", () => {
  const dados = bufferRgba(4, 2, (x, y) => [x * 50, y * 100, 7, 255]);
  const amostrar = criarAmostradorDePixels(dados);
  corIgual(amostrar(100, 100), 150, 100, 7, "100% cai no último pixel, não fora");
  corIgual(amostrar(-50, 250), 0, 100, 7, "fora da faixa cai na borda mais próxima");
  corIgual(amostrar(250, -50), 150, 0, 7, "fora da faixa (invertido)");
  corIgual(amostrar(Number.NaN, Number.NaN), 0, 0, 7, "NaN tratado como 0");
});

// 3) Amostrador: alfa ignorado --------------------------------------------------
teste("3. Amostrador ignora o canal alfa", () => {
  const dados = bufferRgba(2, 1, (x) => (x === 0 ? [37, 99, 235, 0] : [220, 38, 38, 128]));
  const amostrar = criarAmostradorDePixels(dados);
  corIgual(amostrar(10, 50), 37, 99, 235, "alfa 0 continua devolvendo o RGB");
  corIgual(amostrar(90, 50), 220, 38, 38, "alfa parcial idem");
});

// 4) Amostrador: entrada inválida ----------------------------------------------
teste("4. Amostrador rejeita dimensões/buffer inválidos com erro claro", () => {
  lanca(
    () => criarAmostradorDePixels({ data: new Uint8ClampedArray(0), width: 0, height: 2 }),
    "inválidos",
    "largura zero"
  );
  lanca(
    () => criarAmostradorDePixels({ data: new Uint8ClampedArray(8), width: 4, height: 4 }),
    "curto demais",
    "buffer menor que width*height*4"
  );
});

// 5) Escala: largura alvo e limites de canvas mobile ---------------------------
teste("5. Escala mira a largura alvo sem estourar dimensão nem área", () => {
  // Página tipo A4 paisagem (842x595 pt): sobe até ~3000px de largura.
  const escalaA4 = calcularEscalaRenderizacao(842, 595);
  ok(Math.abs(842 * escalaA4 - 3000) < 1, `A4 → largura alvo (veio ${842 * escalaA4})`);

  // Página gigante: o teto de dimensão (8192) manda.
  const escalaGigante = calcularEscalaRenderizacao(20000, 10000, {
    larguraAlvoPx: 30000,
    limiteAreaPx: Number.MAX_SAFE_INTEGER,
  });
  ok(
    20000 * escalaGigante <= LIMITE_DIMENSAO_PX + 0.001,
    `dimensão limitada a ${LIMITE_DIMENSAO_PX} (veio ${20000 * escalaGigante})`
  );

  // Página quadrada pedindo largura enorme: o teto de área (Safari iOS) manda.
  const escalaQuadrada = calcularEscalaRenderizacao(4000, 4000, {
    larguraAlvoPx: LIMITE_DIMENSAO_PX,
  });
  const lado = 4000 * escalaQuadrada;
  ok(lado * lado <= LIMITE_AREA_PX + 1, `área limitada (veio ${lado * lado})`);
  ok(lado <= LIMITE_DIMENSAO_PX, "dimensão também respeitada");

  lanca(() => calcularEscalaRenderizacao(0, 100), "inválidas", "base zero");
});

// 6) Integração amostrador → lerMapa -------------------------------------------
teste("6. Integração: azul→disponivel/alta, vermelho→vendido/alta, cinza→conferência", () => {
  // Mapa sintético 100x100: esquerda azul da legenda, meio vermelho, direita cinza.
  const AZUL: [number, number, number, number] = [37, 99, 235, 255]; // #2563eb
  const VERMELHO: [number, number, number, number] = [220, 38, 38, 255]; // #dc2626
  const CINZA: [number, number, number, number] = [128, 128, 128, 255];
  const dados = bufferRgba(100, 100, (x) => (x < 40 ? AZUL : x < 60 ? VERMELHO : CINZA));
  const amostrar = criarAmostradorDePixels(dados);

  const pontos: PontoOficial[] = [
    { quadra: "1", lote: "1", status: "disponivel", xPercent: 25, yPercent: 50 },
    { quadra: "1", lote: "2", status: "disponivel", xPercent: 50, yPercent: 50 },
    { quadra: "1", lote: "3", status: "reservado", xPercent: 75, yPercent: 50 },
  ];
  const leitura = lerMapa(amostrar, pontos);

  igual(leitura[0].statusFinal, "disponivel", "ponto azul = disponível");
  igual(leitura[0].confianca, "alta", "azul exato da legenda = confiança alta");
  igual(leitura[0].precisaConferencia, false, "azul não vai para conferência");

  igual(leitura[1].statusFinal, "vendido", "ponto vermelho = vendido");
  igual(leitura[1].confianca, "alta", "vermelho exato da legenda = confiança alta");

  igual(leitura[2].precisaConferencia, true, "cinza fora da legenda vai para conferência");
  igual(leitura[2].statusFinal, "reservado", "cinza mantém o status anterior");
  igual(leitura[2].statusDetectado, null, "cinza não detecta status nenhum");
});

// 7) Validação de bytes + erros claros do renderizador --------------------------
teste("7. Bytes vazios/não-PDF rejeitados; PDF válido em Node pede navegador", async () => {
  lanca(() => validarBytesPdf(new Uint8Array(0)), "vazio", "validarBytesPdf vazio");
  lanca(
    () => validarBytesPdf(new TextEncoder().encode("isto não é um pdf")),
    "não parece um PDF",
    "validarBytesPdf sem assinatura"
  );
  // Assinatura válida (com lixo antes, como a especificação tolera) passa.
  validarBytesPdf(new TextEncoder().encode("lixo%PDF-1.7 resto"));

  await rejeita(
    () => renderizarMapaPdf(new Uint8Array(0)),
    "vazio",
    "renderizarMapaPdf com zero bytes"
  );
  await rejeita(
    () => renderizarMapaPdf(new TextEncoder().encode("não é pdf")),
    "não parece um PDF",
    "renderizarMapaPdf com bytes que não são PDF"
  );
  // Bytes com cara de PDF, mas sem canvas (Node): erro claro, sem fingir render.
  await rejeita(
    () => renderizarMapaPdf(new TextEncoder().encode("%PDF-1.7\n%%EOF")),
    "só roda no navegador",
    "renderizarMapaPdf fora do navegador"
  );
});

// ── Resumo ────────────────────────────────────────────────────────────────────
await Promise.all(pendentes);
console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
