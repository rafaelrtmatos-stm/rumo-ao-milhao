// ============================================================
// LEITURA DAS BOLINHAS DO PDF DO GRUPO (etapa 6, 25/12/2026).
//
// O PDF da equipe tem uma foto do mapa com as bolinhas já pintadas. Aqui:
//   1. tira a foto de dentro do PDF (sem precisar desenhar a página);
//   2. acha cada bolinha vermelha/azul/verde/amarela pelo formato;
//   3. diz de qual lote é cada uma: pelo gabarito do empreendimento ou,
//      sem gabarito, encaixando o desenho inteiro com o do sistema.
// Se o desenho não encaixa por completo, NADA é lido — melhor não ler do
// que ler o lote vizinho.
// ============================================================
import type { PontoGabarito } from "./gabaritosMapa.js";

export interface Foto {
  largura: number;
  altura: number;
  /** RGB, 3 bytes por ponto. */
  rgb: Uint8Array | Uint8ClampedArray;
}
export type CorBolinhaPdf = "vendido" | "disponivel" | "reservado";
export interface Bolinha {
  x: number;
  y: number;
  cor: CorBolinhaPdf;
}
export interface LoteNoPdf {
  quadra: string;
  lote: string;
  cor: CorBolinhaPdf;
}

/** Tabela de preço, licença etc. também chegam em PDF: não são mapa. */
export function nomeDeArquivoNaoEMapa(nome: unknown): boolean {
  const t = String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return /PRECO|TABELA|LICENCA|CONTRATO|CADASTRO|PROPOSTA|COMPROVANTE|BOLETO|RECIBO|CARNE|MEMORIAL/.test(t);
}

export async function fotoDoPdf(bytes: Uint8Array): Promise<Foto | null> {
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.js");
  const lib = pdfjs.getDocument ? pdfjs : pdfjs.default;
  // Sem navegador o leitor roda no próprio processo; importar aqui garante
  // que o arquivo vá junto na publicação.
  const g = globalThis as any;
  if (!g.pdfjsWorker?.WorkerMessageHandler) {
    const w: any = await import("pdfjs-dist/legacy/build/pdf.worker.js");
    g.pdfjsWorker = w.WorkerMessageHandler ? w : w.default;
  }
  const doc = await lib.getDocument({ data: bytes.slice(), verbosity: 0, isEvalSupported: false }).promise;
  try {
    const page = await doc.getPage(1);
    const ops = await page.getOperatorList();
    let melhor: Foto | null = null;
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] !== lib.OPS.paintImageXObject) continue;
      const nome = ops.argsArray[i][0];
      const img: any = await new Promise((ok) => {
        const fonte = String(nome).startsWith("g_") ? page.commonObjs : page.objs;
        fonte.get(nome, ok);
      });
      if (!img?.data || !img.width || !img.height) continue;
      if (melhor && melhor.largura * melhor.altura >= img.width * img.height) continue;
      const n = img.width * img.height;
      let rgb = img.data;
      if (img.data.length === n * 4) {
        rgb = new Uint8Array(n * 3);
        for (let k = 0; k < n; k++) {
          rgb[k * 3] = img.data[k * 4];
          rgb[k * 3 + 1] = img.data[k * 4 + 1];
          rgb[k * 3 + 2] = img.data[k * 4 + 2];
        }
      } else if (img.data.length !== n * 3) continue;
      melhor = { largura: img.width, altura: img.height, rgb };
    }
    return melhor;
  } finally {
    await doc.destroy?.();
  }
}

/** A foto do mapa como veio dentro do PDF (JPEG), sem recomprimir. */
export function jpegDoPdf(bytes: Uint8Array): Uint8Array | null {
  const b = Buffer.from(bytes);
  let melhor: Uint8Array | null = null;
  for (let i = b.indexOf("stream"); i >= 0; i = b.indexOf("stream", i + 6)) {
    let ini = i + 6;
    if (b[ini] === 13) ini++;
    if (b[ini] === 10) ini++;
    if (b[ini] !== 0xff || b[ini + 1] !== 0xd8 || b[ini + 2] !== 0xff) continue;
    const fim = b.indexOf("endstream", ini);
    if (fim < 0) break;
    if (!melhor || fim - ini > melhor.length) melhor = b.subarray(ini, fim);
    i = fim + 3;
  }
  return melhor;
}

function classeDoPonto(r: number, g: number, b: number): 0 | 1 | 2 | 3 | 4 {
  if (r > 185 && g < 75 && b < 85) return 1; // vermelho
  if (b > 190 && r < 85 && g < 145) return 2; // azul
  if (g > 165 && r < 75 && b < 125) return 3; // verde da bolinha
  if (r > 215 && g > 135 && g < 205 && b < 70) return 4; // amarelo
  return 0;
}

/** Manchas de cor cheia, redondas e do mesmo tamanho = bolinhas. */
export function acharBolinhas(f: Foto): Bolinha[] {
  const { largura: W, altura: H, rgb } = f;
  const cls = new Uint8Array(W * H);
  for (let i = 0; i < cls.length; i++) {
    cls[i] = classeDoPonto(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  }
  const pilha = new Int32Array(W * H);
  const achadas: Array<Bolinha & { area: number }> = [];
  for (let s = 0; s < cls.length; s++) {
    const c = cls[s];
    if (!c) continue;
    let topo = 0;
    pilha[topo++] = s;
    cls[s] = 0;
    let area = 0, sx = 0, sy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
    while (topo) {
      const p = pilha[--topo];
      const x = p % W;
      const y = (p - x) / W;
      area++;
      sx += x;
      sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const abrir = (q: number) => {
        if (cls[q] === c) {
          cls[q] = 0;
          pilha[topo++] = q;
        }
      };
      if (x > 0) abrir(p - 1);
      if (x < W - 1) abrir(p + 1);
      if (y > 0) abrir(p - W);
      if (y < H - 1) abrir(p + W);
    }
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (area < 40 || w / h > 1.3 || h / w > 1.3 || area / (w * h) < 0.65) continue;
    achadas.push({
      x: sx / area / W,
      y: sy / area / H,
      cor: c === 1 ? "vendido" : c === 4 ? "reservado" : "disponivel",
      area,
    });
  }
  if (achadas.length < 5) return [];
  const areas = achadas.map((a) => a.area).sort((a, b) => a - b);
  const meio = areas[areas.length >> 1];
  return achadas
    .filter((a) => a.area > meio * 0.7 && a.area < meio * 1.35)
    .map(({ x, y, cor }) => ({ x, y, cor }));
}

type Resultado =
  | { ok: true; lotes: LoteNoPdf[]; bolinhas: number }
  | { ok: false; motivo: string; bolinhas: number };

/** Cada bolinha no seu lote, pelo gabarito gravado do empreendimento. */
export function lerPeloGabarito(
  bolinhas: Bolinha[],
  gabarito: PontoGabarito[],
  proporcao: number // altura/largura da foto
): Resultado {
  const n = bolinhas.length;
  const tol = 0.0022; // da largura: bem menos que meia distância entre bolinhas
  const usadas = new Set<number>();
  const lotes: LoteNoPdf[] = [];
  for (const g of gabarito) {
    let melhor = -1;
    let dist = tol;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(bolinhas[i].x - g.x, (bolinhas[i].y - g.y) * proporcao);
      if (d < dist) {
        dist = d;
        melhor = i;
      }
    }
    if (melhor < 0 || usadas.has(melhor)) continue;
    usadas.add(melhor);
    lotes.push({ quadra: g.quadra, lote: g.lote, cor: bolinhas[melhor].cor });
  }
  if (lotes.length < gabarito.length * 0.99) {
    return {
      ok: false,
      bolinhas: n,
      motivo: `O desenho deste mapa mudou: só ${lotes.length} de ${gabarito.length} lotes estão no lugar conhecido. Nada foi lido.`,
    };
  }
  return { ok: true, lotes, bolinhas: n };
}

/** Resolve o encaixe (deslocar, esticar, girar) por mínimos quadrados. */
function ajustar(de: number[][], para: number[][]): number[][] | null {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const B = [[0, 0], [0, 0], [0, 0]];
  for (let i = 0; i < de.length; i++) {
    const v = [de[i][0], de[i][1], 1];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) A[r][c] += v[r] * v[c];
      B[r][0] += v[r] * para[i][0];
      B[r][1] += v[r] * para[i][1];
    }
  }
  const M = A.map((l, i) => [...l, ...B[i]]);
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let c = i; c < 5; c++) M[r][c] -= f * M[i][c];
    }
  }
  return [0, 1, 2].map((i) => [M[i][3] / M[i][i], M[i][4] / M[i][i]]);
}

/**
 * Sem gabarito: só vale quando o PDF tem EXATAMENTE a mesma quantidade de
 * bolinhas do sistema e todas encaixam uma a uma, com folga menor que um
 * terço da distância até a bolinha vizinha.
 */
export function lerPeloEncaixe(
  bolinhas: Bolinha[],
  pontos: Array<{ quadra: string; lote: string; x: number; y: number }>,
  proporcao: number
): Resultado {
  const n = bolinhas.length;
  const nao = (motivo: string): Resultado => ({ ok: false, motivo, bolinhas: n });
  if (pontos.length < 10) return nao("O empreendimento tem poucos lotes marcados no sistema pra conferir o mapa.");
  if (n !== pontos.length) {
    return nao(`O PDF tem ${n} bolinhas e o sistema tem ${pontos.length} lotes. Nada foi lido.`);
  }
  const alvo = bolinhas.map((b) => [b.x, b.y * proporcao]);
  const orig = pontos.map((p) => [p.x, p.y]);
  const caixa = (l: number[][], k: number) => [Math.min(...l.map((v) => v[k])), Math.max(...l.map((v) => v[k]))];
  const ini = [0, 1].map((k) => {
    const o = caixa(orig, k);
    const a = caixa(alvo, k);
    const esc = o[1] > o[0] ? (a[1] - a[0]) / (o[1] - o[0]) : 1;
    return [esc, a[0] - o[0] * esc];
  });
  let atual = orig.map((v) => [v[0] * ini[0][0] + ini[0][1], v[1] * ini[1][0] + ini[1][1]]);
  const perto = (v: number[], lista: number[][], pular = -1) => {
    let m = -1;
    let d = Infinity;
    for (let i = 0; i < lista.length; i++) {
      if (i === pular) continue;
      const x = Math.hypot(v[0] - lista[i][0], v[1] - lista[i][1]);
      if (x < d) {
        d = x;
        m = i;
      }
    }
    return { i: m, d };
  };
  for (let volta = 0; volta < 40; volta++) {
    const pares = atual.map((v) => perto(v, alvo).i);
    const T = ajustar(orig, pares.map((i) => alvo[i]));
    if (!T) return nao("Não deu pra encaixar o desenho do PDF com o do sistema.");
    const novo = orig.map((v) => [
      v[0] * T[0][0] + v[1] * T[1][0] + T[2][0],
      v[0] * T[0][1] + v[1] * T[1][1] + T[2][1],
    ]);
    const mov = Math.max(...novo.map((v, i) => Math.hypot(v[0] - atual[i][0], v[1] - atual[i][1])));
    atual = novo;
    if (mov < 1e-9) break;
  }
  const finais = atual.map((v) => perto(v, alvo));
  if (new Set(finais.map((f) => f.i)).size !== n) {
    return nao("As bolinhas do PDF não encaixam uma a uma com os lotes do sistema. Nada foi lido.");
  }
  for (const f of finais) {
    if (f.d > perto(alvo[f.i], alvo, f.i).d / 3) {
      return nao("O desenho do PDF está diferente do desenho do sistema. Nada foi lido.");
    }
  }
  return {
    ok: true,
    bolinhas: n,
    lotes: pontos.map((p, i) => ({ quadra: p.quadra, lote: p.lote, cor: bolinhas[finais[i].i].cor })),
  };
}
