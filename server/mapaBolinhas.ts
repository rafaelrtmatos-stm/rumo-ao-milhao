// ============================================================
// LEITURA DAS BOLINHAS DO PDF DO GRUPO (etapa 6, 25/12/2026).
//
// O PDF da equipe tem uma foto do mapa com as bolinhas já pintadas. Aqui:
//   1. tira a foto de dentro do PDF (sem precisar desenhar a página);
//   2. acha cada bolinha vermelha/azul/verde/amarela pelo formato;
//   3. diz de qual lote é cada uma: pelo gabarito do empreendimento ou,
//      sem gabarito, encaixando o desenho inteiro com o do sistema.
// A leitura é PARCIAL (28/12/2026): encaixe com certeza lê e aplica;
// sem certeza, o lote vai pra Revisão em vez de derrubar o mapa
// inteiro — nunca ler o lote vizinho no lugar do certo.
// ============================================================
import type { PontoGabarito } from "./gabaritosMapa.js";
import { casarGirando, semLegenda } from "../src/lib/casarCadastro.js";
import type { Bolinha, CorBolinhaPdf, Foto } from "../src/lib/acharBolinhas.js";

export { acharBolinhas, type Bolinha, type CorBolinhaPdf, type Foto } from "../src/lib/acharBolinhas.js";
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

/** Só a parte "tabela de preço" da classificação acima (PREÇO/TABELA
 *  no nome). Licença, contrato, cadastro etc. são outra coisa: não
 *  viram mapa nem com a chave "Ignorar tabela de preço" desligada. */
export function nomeDeArquivoEhTabelaPreco(nome: unknown): boolean {
  const t = String(nome || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return /PRECO|TABELA/.test(t);
}

/** O descarte do pipeline de leitura: este documento NÃO conta
 *  como mapa. É a regra da chave "Ignorar tabela de preço" das
 *  Configurações do Monitoramento (29/12/2026): ligada (padrão),
 *  vale a classificação inteira de sempre; DESLIGADA, a tabela de
 *  preço passa a contar como mapa — os demais documentos
 *  (licença, contrato...) seguem descartados. */
export function nomeDescartadoComoMapa(nome: unknown, ignorarTabelaPreco = true): boolean {
  if (!nomeDeArquivoNaoEMapa(nome)) return false;
  if (!ignorarTabelaPreco && nomeDeArquivoEhTabelaPreco(nome)) return false;
  return true;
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

// ============================================================
// LEITURA PARCIAL (28/12/2026, reforço pedido pelo Rafael):
// acabou o tudo-ou-nada. Bolinha que encaixa COM CERTEZA é lida
// e aplicada; a que não encaixa vai pra Revisão (incertos) e o
// lote fica como está. A leitura só é recusada inteira quando
// tão pouco encaixa que o desenho deve ser outro (aí o motivo
// diz os números de verdade, nunca o chute "o desenho mudou").
// ============================================================
export interface ResultadoLeitura {
  ok: boolean;
  /** Lotes lidos com certeza. */
  lotes: LoteNoPdf[];
  /** Pontos do universo sem leitura segura — vão pra Revisão. */
  incertos: Array<{ quadra: string; lote: string }>;
  /** Todas as chaves "quadra-lote" que o PDF representa (gabarito:
   *  as do gabarito; encaixe: as dos pontos do sistema). */
  universo: string[];
  bolinhas: number;
  /** Bolinhas do PDF que não são de lote nenhum, e onde ficou cada lote lido. */
  semDono?: Bolinha[];
  lugares?: Array<{ quadra: string; x: number; y: number }>;
  /** Quadras que estão no desenho, só que fora do lugar esperado. */
  andaram?: string[];
  /** ok=false: o motivo real, com os números da tentativa. */
  motivo?: string;
}

const chaveSimples = (quadra: string, lote: string) => `${quadra}-${lote}`;

/** Cada bolinha no seu lote, pelo gabarito gravado do empreendimento.
 *  Encaixe certo = bolinha a até 0,0022 da largura da posição do
 *  gabarito (bem menos que meia distância entre bolinhas), sem
 *  disputa: quando duas posições disputam a mesma bolinha, vale a
 *  mais perto e a outra fica incerta. Leitura aproveitável com
 *  90% ou mais das posições encaixadas; abaixo disso, o desenho
 *  deve ser outro e nada é lido. */
export function lerPeloGabarito(
  bolinhas: Bolinha[],
  gabarito: PontoGabarito[],
  proporcao: number // altura/largura da foto
): ResultadoLeitura {
  const n = bolinhas.length;
  const tol = 0.0022; // da largura: bem menos que meia distância entre bolinhas
  const universo = gabarito.map((g) => chaveSimples(g.quadra, g.lote));
  // Candidatos (ponto do gabarito, bolinha, distância) dentro da
  // tolerância; a atribuição é gulosa da menor distância pra
  // maior, uma bolinha por ponto e um ponto por bolinha.
  const candidatos: Array<{ g: number; b: number; d: number }> = [];
  for (let g = 0; g < gabarito.length; g++) {
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(bolinhas[i].x - gabarito[g].x, (bolinhas[i].y - gabarito[g].y) * proporcao);
      if (d <= tol) candidatos.push({ g, b: i, d });
    }
  }
  candidatos.sort((a, b) => a.d - b.d);
  const pontoUsado = new Set<number>();
  const bolinhaUsada = new Set<number>();
  const lotes: LoteNoPdf[] = [];
  const lugaresLidos: Array<{ quadra: string; x: number; y: number }> = [];
  for (const c of candidatos) {
    if (pontoUsado.has(c.g) || bolinhaUsada.has(c.b)) continue;
    pontoUsado.add(c.g);
    bolinhaUsada.add(c.b);
    const g = gabarito[c.g];
    lotes.push({ quadra: g.quadra, lote: g.lote, cor: bolinhas[c.b].cor });
    lugaresLidos.push({ quadra: g.quadra, x: bolinhas[c.b].x, y: bolinhas[c.b].y });
  }
  const incertos = gabarito.filter((_, g) => !pontoUsado.has(g));
  const minOk = Math.max(10, Math.ceil(gabarito.length * 0.9));
  if (lotes.length < minOk) {
    return {
      ok: false,
      lotes: [],
      incertos: gabarito.map((g) => ({ quadra: g.quadra, lote: g.lote })),
      universo,
      bolinhas: n,
      motivo: `só ${lotes.length} de ${gabarito.length} lotes estão no lugar conhecido do gabarito (${Math.round((lotes.length / Math.max(1, gabarito.length)) * 100)}%) — abaixo do mínimo pra ler com segurança; o desenho pode ter mudado ou o gabarito não é deste mapa. Nada foi lido.`,
    };
  }
  return { ok: true, lotes, incertos, universo, bolinhas: n, semDono: bolinhas.filter((_, i) => !bolinhaUsada.has(i)), lugares: lugaresLidos };
}

/** DESENHO DIFERENTE DO MESMO MAPA (31/12/2026, pedido do Rafael): outro
 *  recorte, rua mais larga, quadra que sumiu ou entrou. Só entra quando a
 *  leitura de sempre não dá conta. O que casar na dúvida fica incerto. */
export function lerPeloDesenho(
  todas: Bolinha[],
  pontos: Array<{ quadra: string; lote: string; x: number; y: number }>,
  proporcao: number,
  proporcaoCadastro = proporcao
): ResultadoLeitura {
  const bolinhas = semLegenda(todas, proporcao);
  const universo = pontos.map((p) => chaveSimples(p.quadra, p.lote)), n = bolinhas.length;
  const nao = (motivo: string): ResultadoLeitura => ({ ok: false, motivo, bolinhas: n, lotes: [], incertos: pontos.map((p) => ({ quadra: p.quadra, lote: p.lote })), universo });
  const c = casarGirando(bolinhas, pontos.map((p) => ({ q: p.quadra, l: p.lote, x: p.x, y: p.y })), proporcao, proporcaoCadastro);
  const casou = c.de.filter((k) => k >= 0).length;
  if (c.ambiguo) return nao("o desenho encaixa em mais de um lugar e não dá pra saber qual quadra é qual. Nada foi lido.");
  // Quadra pode sumir ou entrar, mas o que existe dos dois lados tem de bater.
  if (c.parte < 0.5 || casou < Math.min(n, pontos.length) * 0.85) return nao(`só ${casou} de ${pontos.length} lotes do sistema foram reconhecidos no desenho deste PDF (${Math.round(c.parte * 100)}%). Nada foi lido.`);
  const lotes: LoteNoPdf[] = [], lugares: Array<{ quadra: string; x: number; y: number }> = [], lidos = new Set<number>();
  c.de.forEach((k, b) => {
    if (k < 0 || c.longe.has(b)) return;
    lidos.add(k);
    lotes.push({ quadra: pontos[k].quadra, lote: pontos[k].lote, cor: bolinhas[b].cor });
    lugares.push({ quadra: pontos[k].quadra, x: bolinhas[b].x, y: bolinhas[b].y });
  });
  if (lotes.length < Math.max(10, pontos.length * 0.4)) return nao(`só ${lotes.length} de ${pontos.length} lotes foram reconhecidos com certeza no desenho deste PDF. Nada foi lido.`);
  // Quadra com bolinha no lugar dela (mesmo na dúvida) não sumiu: andou.
  const andaram = new Set([...c.longe].map((b) => pontos[c.de[b]].quadra));
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, (a.y - b.y) * proporcao);
  const vizinha = bolinhas.map((a, i) => bolinhas.reduce((m, b, j) => (i === j ? m : Math.min(m, d(a, b))), 1)).sort((a, b) => a - b)[n >> 1];
  for (const o of c.sobra) if (bolinhas.some((b, i) => (c.de[i] < 0 || c.longe.has(i)) && d(o, b) < vizinha * 1.3)) andaram.add(pontos[o.i].quadra);
  return { ok: true, lotes, lugares, universo, bolinhas: n, andaram: [...andaram], incertos: pontos.filter((_, i) => !lidos.has(i)).map((p) => ({ quadra: p.quadra, lote: p.lote })), semDono: bolinhas.filter((_, b) => c.de[b] < 0) };
}

export interface DesenhoMudou { sumiram: Array<{ quadra: string; lotes: number }>; novas: number; perto: string }
/** Quadra inteira sem nenhuma bolinha e bolinha que não é de lote nenhum. */
export function desenhoMudou(r: ResultadoLeitura, proporcao: number): DesenhoMudou | null {
  if (!r.ok) return null;
  const total = new Map<string, number>(), fora = new Map<string, number>();
  for (const k of r.universo) { const q = k.slice(0, k.indexOf("-")); total.set(q, (total.get(q) || 0) + 1); }
  for (const i of r.incertos) { const q = chaveSimples(i.quadra, "").replace(/-$/, ""); fora.set(q, (fora.get(q) || 0) + 1); }
  const novas = r.semDono || [];
  // Na leitura de sempre não dá pra saber se ela andou: se sobrou bolinha,
  // não diz que sumiu (os lotes saem no aviso de leitura em parte).
  const sumiram = !r.andaram && novas.length >= 3 ? [] : [...fora].filter(([q, n]) => n >= 3 && n === total.get(q) && !r.andaram?.includes(q)).map(([quadra, lotes]) => ({ quadra, lotes }));
  let perto = "", m = Infinity;
  if (novas.length >= 3) for (const b of novas) for (const l of r.lugares || []) { const d = Math.hypot(b.x - l.x, (b.y - l.y) * proporcao); if (d < m) { m = d; perto = l.quadra; } }
  return sumiram.length || novas.length >= 3 ? { sumiram, novas: novas.length >= 3 ? novas.length : 0, perto } : null;
}

/** NUMERAÇÃO TROCADA (30/12/2026, caso Bela Vista): sobrou bolinha sem lote e
 *  lote sem bolinha na MESMA quadra. É sinal de que os números pularam uma
 *  casa no cadastro, e aí os vizinhos "certos" também estão errados. Devolve
 *  as quadras; a cor delas não muda até alguém conferir. */
export function quadrasComNumeracaoSuspeita(r: ResultadoLeitura, semBolinha: Array<{ quadra: string }>, proporcao: number): string[] {
  if (!r.ok || !r.semDono?.length || !r.lugares?.length || !semBolinha.length) return [];
  const falta = new Set(semBolinha.map((l) => l.quadra)), out = new Set<string>();
  for (const b of r.semDono) {
    let q = "", m = Infinity;
    for (const l of r.lugares) {
      const d = Math.hypot(b.x - l.x, (b.y - l.y) * proporcao);
      if (d < m) { m = d; q = l.quadra; }
    }
    if (falta.has(q)) out.add(q);
  }
  return [...out].sort((a, b) => a.localeCompare(b, "pt", { numeric: true }));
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
 * Sem gabarito: encaixa o desenho inteiro com o do sistema
 * (deslocar, esticar, girar) e lê PARCIAL (28/12/2026): ponto
 * cuja bolinha mais próxima está a no máximo um terço da
 * distância até a bolinha vizinha, sem disputa (disputa: vale a
 * menor distância, o outro ponto fica incerto), é lido com
 * certeza; os demais vão pra Revisão. A leitura só é recusada
 * inteira com menos de 85% dos pontos certos — aí o desenho
 * deve ser outro.
 */
export function lerPeloEncaixe(
  bolinhas: Bolinha[],
  pontos: Array<{ quadra: string; lote: string; x: number; y: number }>,
  proporcao: number
): ResultadoLeitura {
  const n = bolinhas.length;
  const universo = pontos.map((p) => chaveSimples(p.quadra, p.lote));
  const todosIncertos = pontos.map((p) => ({ quadra: p.quadra, lote: p.lote }));
  const nao = (motivo: string): ResultadoLeitura => ({ ok: false, motivo, bolinhas: n, lotes: [], incertos: todosIncertos, universo });
  if (pontos.length < 10) return nao("O empreendimento tem poucos lotes marcados no sistema pra conferir o mapa.");
  if (n < 5) return nao("O PDF não tem bolinhas legíveis pra encaixar com o desenho do sistema. Nada foi lido.");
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
    if (!T) return nao("Não deu pra encaixar o desenho do PDF com o do sistema. Nada foi lido.");
    const novo = orig.map((v) => [
      v[0] * T[0][0] + v[1] * T[1][0] + T[2][0],
      v[0] * T[0][1] + v[1] * T[1][1] + T[2][1],
    ]);
    const mov = Math.max(...novo.map((v, i) => Math.hypot(v[0] - atual[i][0], v[1] - atual[i][1])));
    atual = novo;
    if (mov < 1e-9) break;
  }
  // Distância de cada bolinha à vizinha mais próxima: é ela que
  // diz o que é "perto" naquele canto do desenho.
  const vizinha = alvo.map((v, i) => perto(v, alvo, i).d);
  const candidatos: Array<{ p: number; b: number; d: number }> = [];
  atual.forEach((v, p) => {
    const f = perto(v, alvo);
    if (f.i >= 0 && f.d <= vizinha[f.i] / 3) candidatos.push({ p, b: f.i, d: f.d });
  });
  candidatos.sort((a, b) => a.d - b.d);
  const pontoUsado = new Set<number>();
  const bolinhaUsada = new Set<number>();
  const lotes: LoteNoPdf[] = [];
  const lugaresLidos: Array<{ quadra: string; x: number; y: number }> = [];
  for (const c of candidatos) {
    if (pontoUsado.has(c.p) || bolinhaUsada.has(c.b)) continue;
    pontoUsado.add(c.p);
    bolinhaUsada.add(c.b);
    lotes.push({ quadra: pontos[c.p].quadra, lote: pontos[c.p].lote, cor: bolinhas[c.b].cor });
    lugaresLidos.push({ quadra: pontos[c.p].quadra, x: bolinhas[c.b].x, y: bolinhas[c.b].y });
  }
  const incertos = pontos.filter((_, p) => !pontoUsado.has(p));
  const minOk = Math.max(10, Math.ceil(pontos.length * 0.85));
  if (lotes.length < minOk) {
    return nao(
      `só ${lotes.length} de ${pontos.length} bolinhas encaixaram uma a uma com os lotes do sistema (${Math.round((lotes.length / pontos.length) * 100)}%) — abaixo do mínimo pra ler com segurança; o desenho do PDF está muito diferente do cadastro. Nada foi lido.`
    );
  }
  return { ok: true, lotes, incertos, universo, bolinhas: n, semDono: bolinhas.filter((_, i) => !bolinhaUsada.has(i)), lugares: lugaresLidos };
}
