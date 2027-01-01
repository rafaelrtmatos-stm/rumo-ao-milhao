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
 * certeza; os demais vão pra Revisão.
 *
 * MAPA COMPLETO × CADASTRO DE UMA ETAPA (01/01/2027, fato do
 * negócio dito pelo Rafael): o PDF do grupo traz o Paes
 * INTEIRO (todas as etapas), mas o cadastro de cada etapa só
 * tem as bolinhas dela. Nesse caso o encaixe de sempre (caixa
 * do cadastro → caixa de TODAS as bolinhas) cai no lugar
 * errado e quase nada casava — a leitura era recusada como
 * "mapa errado". Com as opções (vindas do lerMapaDoGrupo), o
 * encaixe ganha sementes novas: uma votação de translação
 * ancorada nas vendas (bolinha vermelha do PDF × lote vendido
 * do cadastro — a cor desempata onde a geometria empata),
 * refinada com ICP que não mistura vendido com livre, um
 * polimento local pelos vizinhos já casados e o resgate da
 * fileira deslocada (a rua principal mais larga no desenho
 * novo empurra a fileira inteira por um vetor só). O critério
 * de aceitar passa a ser a COBERTURA DO CADASTRO: quantas
 * bolinhas DO SISTEMA foram encontradas no PDF — as do PDF
 * que sobram são das outras etapas e ficam de fora (semDono),
 * sem derrubar a leitura. Recusa só quando quase nada do
 * cadastro casa (aí o desenho deve ser de outro lugar).
 * Sem as opções, o comportamento é exatamente o de sempre
 * (semente da caixa e mínimo de 85%).
 */
export function lerPeloEncaixe(
  bolinhas: Bolinha[],
  pontos: Array<{ quadra: string; lote: string; x: number; y: number }>,
  proporcao: number,
  opcoes?: { proporcaoCadastro?: number; vendidas?: ReadonlySet<string>; disponiveis?: ReadonlySet<string> }
): ResultadoLeitura {
  const n = bolinhas.length;
  const universo = pontos.map((p) => chaveSimples(p.quadra, p.lote));
  const todosIncertos = pontos.map((p) => ({ quadra: p.quadra, lote: p.lote }));
  const nao = (motivo: string): ResultadoLeitura => ({ ok: false, motivo, bolinhas: n, lotes: [], incertos: todosIncertos, universo });
  if (pontos.length < 10) return nao("O empreendimento tem poucos lotes marcados no sistema pra conferir o mapa.");
  if (n < 5) return nao("O PDF não tem bolinhas legíveis pra encaixar com o desenho do sistema. Nada foi lido.");
  const alvo = bolinhas.map((b) => [b.x, b.y * proporcao]);
  const orig = pontos.map((p) => [p.x, p.y]);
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
  // Distância de cada bolinha à vizinha mais próxima: é ela que
  // diz o que é "perto" naquele canto do desenho.
  const vizinha = alvo.map((v, i) => perto(v, alvo, i).d);
  const passoFoto = [...vizinha].sort((a, b) => a - b)[n >> 1] || 0.01;

  /** Casa os pontos transformados com as bolinhas (o certo lê,
   *  o disputado/longe fica incerto) — a regra de sempre. */
  const casar = (atual: number[][]) => {
    const candidatos: Array<{ p: number; b: number; d: number }> = [];
    atual.forEach((v, p) => {
      const f = perto(v, alvo);
      if (f.i >= 0 && f.d <= vizinha[f.i] / 3) candidatos.push({ p, b: f.i, d: f.d });
    });
    candidatos.sort((a, b) => a.d - b.d);
    const pontoUsado = new Set<number>();
    const bolinhaUsada = new Set<number>();
    const par = new Map<number, number>();
    for (const c of candidatos) {
      if (pontoUsado.has(c.p) || bolinhaUsada.has(c.b)) continue;
      pontoUsado.add(c.p);
      bolinhaUsada.add(c.b);
      par.set(c.p, c.b);
    }
    return { par, pontoUsado, bolinhaUsada };
  };
  /** Vendido no cadastro lido como LIVRE no PDF: o choque que
   *  denuncia encaixe no vizinho errado. */
  const vendidas = opcoes?.vendidas;
  const choques = (par: Map<number, number>) => {
    if (!vendidas) return 0;
    let c = 0;
    for (const [p, b] of par) if (vendidas.has(universo[p]) && bolinhas[b].cor === "disponivel") c++;
    return c;
  };
  const montar = (par: Map<number, number>, bolinhaUsada: Set<number>): ResultadoLeitura => {
    const lotes: LoteNoPdf[] = [];
    const lugaresLidos: Array<{ quadra: string; x: number; y: number }> = [];
    for (const [p, b] of [...par].sort((a, z) => a[0] - z[0])) {
      lotes.push({ quadra: pontos[p].quadra, lote: pontos[p].lote, cor: bolinhas[b].cor });
      lugaresLidos.push({ quadra: pontos[p].quadra, x: bolinhas[b].x, y: bolinhas[b].y });
    }
    return {
      ok: true,
      lotes,
      incertos: pontos.filter((_, p) => !par.has(p)),
      universo,
      bolinhas: n,
      semDono: bolinhas.filter((_, i) => !bolinhaUsada.has(i)),
      lugares: lugaresLidos,
    };
  };

  /** ICP: aproxima o desenho inteiro das bolinhas, rodada a
   *  rodada. Com `sensivelCor`, só entram pares PERTO (até 1,2
   *  passo) e de cor compatível: vendido×livre e livre×vendido
   *  NÃO entram no ajuste (são o sinal de vizinho errado), e
   *  par longe é bolinha de outra etapa ou ponto fora do lugar
   *  — se entrar, arrasta o desenho inteiro pro lugar errado. */
  const disponiveis = opcoes?.disponiveis;
  const incompativel = (p: number, b: number) =>
    (vendidas?.has(universo[p]) && bolinhas[b].cor === "disponivel") ||
    (disponiveis?.has(universo[p]) && bolinhas[b].cor === "vendido");
  /** Ajuste afim CENTRADO na origem dos pontos (resolve o
   *  sistema 2×2 em torno do centróide): numericamente estável
   *  pros desenhos corrigidos pelo formato, onde o ajuste comum
   *  (sem centrar) devolve um mapa vizinho do certo. */
  const ajustarCentrado = (de: number[][], para: number[][]): ((p: number[]) => number[]) | null => {
    const m = de.length;
    if (m < 6) return null;
    const mx = de.reduce((s, p) => s + p[0], 0) / m;
    const my = de.reduce((s, p) => s + p[1], 0) / m;
    let xx = 0, xy = 0, yy = 0;
    const v = [0, 1].map(() => [0, 0, 0]);
    de.forEach((p, i) => {
      const x = p[0] - mx, y = p[1] - my;
      xx += x * x;
      xy += x * y;
      yy += y * y;
      for (const k of [0, 1]) {
        v[k][0] += x * para[i][k];
        v[k][1] += y * para[i][k];
        v[k][2] += para[i][k];
      }
    });
    const det = xx * yy - xy * xy;
    if (Math.abs(det) < 1e-12) return null;
    const c = v.map(([a, b, s]) => [(a * yy - b * xy) / det, (b * xx - a * xy) / det, s / m]);
    return (p: number[]) => [0, 1].map((k) => c[k][0] * (p[0] - mx) + c[k][1] * (p[1] - my) + c[k][2]);
  };
  const refinar = (atual: number[][], sensivelCor: boolean): number[][] => {
    let corrente = atual;
    for (let volta = 0; volta < 40; volta++) {
      const de: number[][] = [];
      const para: number[][] = [];
      corrente.forEach((v, p) => {
        const f = perto(v, alvo);
        if (f.i < 0) return;
        if (sensivelCor && (f.d > passoFoto * 1.2 || incompativel(p, f.i))) return;
        de.push(sensivelCor ? PC[p] : orig[p]);
        para.push(alvo[f.i]);
      });
      if (de.length < 10) return corrente;
      const fonte = sensivelCor ? PC : orig;
      let novo: number[][] | null = null;
      if (sensivelCor) {
        const f = ajustarCentrado(de, para);
        if (!f) return corrente;
        novo = fonte.map((p) => f(p));
      } else {
        const T = ajustar(de, para);
        if (!T) return corrente;
        novo = fonte.map((v) => [
          v[0] * T[0][0] + v[1] * T[1][0] + T[2][0],
          v[0] * T[0][1] + v[1] * T[1][1] + T[2][1],
        ]);
      }
      const mov = Math.max(...novo.map((v, i) => Math.hypot(v[0] - corrente[i][0], v[1] - corrente[i][1])));
      corrente = novo;
      if (mov < 1e-9) break;
    }
    return corrente;
  };

  // ── Semente de sempre: caixa do cadastro → caixa das bolinhas.
  const caixa = (l: number[][], k: number) => [Math.min(...l.map((v) => v[k])), Math.max(...l.map((v) => v[k]))];
  const ini = [0, 1].map((k) => {
    const o = caixa(orig, k);
    const a = caixa(alvo, k);
    const esc = o[1] > o[0] ? (a[1] - a[0]) / (o[1] - o[0]) : 1;
    return [esc, a[0] - o[0] * esc];
  });
  const sementeCaixa = orig.map((v) => [v[0] * ini[0][0] + ini[0][1], v[1] * ini[1][0] + ini[1][1]]);

  if (!opcoes) {
    const { par, bolinhaUsada } = casar(refinar(sementeCaixa, false));
    const minOk = Math.max(10, Math.ceil(pontos.length * 0.85));
    if (par.size < minOk) {
      return nao(
        `só ${par.size} de ${pontos.length} bolinhas encaixaram uma a uma com os lotes do sistema (${Math.round((par.size / pontos.length) * 100)}%) — abaixo do mínimo pra ler com segurança; o desenho do PDF está muito diferente do cadastro. Nada foi lido.`
      );
    }
    return montar(par, bolinhaUsada);
  }

  // ── Sementes por votação ancorada (mapa completo × etapa) ──
  // Espaços corrigidos pelo formato de cada desenho: uniformiza
  // a escala antes de votar a translação.
  const propCad = opcoes.proporcaoCadastro ?? proporcao;
  const PC = pontos.map((p) => [p.x, p.y * propCad]);
  const passoDe = (idx: number[], espaco: number[][]) => {
    const ds = idx.map((i) => {
      let m = Infinity;
      for (const j of idx) {
        if (j === i) continue;
        const d = Math.hypot(espaco[i][0] - espaco[j][0], espaco[i][1] - espaco[j][1]);
        if (d < m) m = d;
      }
      return m;
    }).filter((d) => Number.isFinite(d)).sort((a, b) => a - b);
    return ds[ds.length >> 1] || 0.01;
  };
  const sementesVoto: Array<{ atual: number[][]; votos: number }> = [];
  const votar = (ancoras: number[], alvos: number[]) => {
    if (ancoras.length < 8 || alvos.length < 8) return;
    // O passo é o do desenho INTEIRO (não só das âncoras/alvos):
    // é ele que define a escala entre os dois desenhos.
    const passoP = passoDe(pontos.map((_, i) => i), PC);
    const passoB = passoDe(bolinhas.map((_, i) => i), alvo);
    const s0 = passoB / passoP;
    // A votação é POR ESCALA (cada escala vota nos seus bins,
    // sem misturar com as outras) e guarda as 2 melhores de
    // cada uma; no fim valem as 8 mais votadas no total.
    const coletados: Array<{ n: number; s: number; tx: number; ty: number }> = [];
    for (const j of [0, -0.01, 0.01, -0.02, 0.02, -0.035, 0.035, -0.05, 0.05, -0.08, 0.08]) {
      const s = s0 * (1 + j);
      const votos = new Map<string, { n: number; sx: number; sy: number }>();
      for (const a of ancoras) {
        for (const r of alvos) {
          const tx = alvo[r][0] - PC[a][0] * s;
          const ty = alvo[r][1] - PC[a][1] * s;
          const chave = `${Math.round(tx / (passoB * 0.6))}:${Math.round(ty / (passoB * 0.6))}`;
          const v = votos.get(chave) || { n: 0, sx: 0, sy: 0 };
          v.n++;
          v.sx += tx;
          v.sy += ty;
          votos.set(chave, v);
        }
      }
      for (const v of [...votos.values()].sort((a, b) => b.n - a.n).slice(0, 2)) {
        coletados.push({ n: v.n, s, tx: v.sx / v.n, ty: v.sy / v.n });
      }
    }
    const ordenados = coletados.sort((a, b) => b.n - a.n);
    const melhor = ordenados[0];
    // Portão de qualidade: voto fraco = as âncoras não concordam
    // num lugar só (desenho girado, outro mapa) — sem semente.
    if (!melhor || melhor.n < Math.max(8, Math.ceil(ancoras.length * 0.25))) return;
    for (const v of ordenados.slice(0, 8)) {
      sementesVoto.push({ atual: PC.map((p) => [p[0] * v.s + v.tx, p[1] * v.s + v.ty]), votos: v.n });
    }
  };
  const idxVendidas = pontos.map((_, i) => i).filter((i) => vendidas?.has(universo[i]));
  if (idxVendidas.length >= 10) {
    votar(idxVendidas, bolinhas.map((b, i) => i).filter((i) => bolinhas[i].cor === "vendido"));
  } else {
    votar(pontos.map((_, i) => i), bolinhas.map((_, i) => i));
  }

  // ── Candidatos: caixa (comportamento de sempre) + votos ────
  // O placar de um encaixe é a COR, nesta ordem: (1) menos
  // vendido virando livre (o choque que denuncia o vizinho
  // errado); (2) mais pares com a cor EXATA do cadastro; (3)
  // mais pares. Encaixe no vizinho errado casa muita bolinha,
  // mas com a cor trocada — e a sobra dele não é sistemática.
  interface Cand { atual: number[][]; par: Map<number, number>; bolinhaUsada: Set<number>; ch: number; batem: number; vend: number }
  const corBate = (p: number, b: number) =>
    vendidas?.has(universo[p]) ? bolinhas[b].cor === "vendido" : disponiveis?.has(universo[p]) ? bolinhas[b].cor === "disponivel" : bolinhas[b].cor === "reservado";
  const avaliar = (atual: number[][]): Cand => {
    const { par, bolinhaUsada } = casar(atual);
    let batem = 0, vend = 0;
    for (const [p, b] of par) {
      if (corBate(p, b)) batem++;
      if (vendidas?.has(universo[p])) vend++;
    }
    return { atual, par, bolinhaUsada, ch: choques(par), batem, vend };
  };
  const melhorQue = (a: Cand, b: Cand) =>
    a.ch < b.ch || (a.ch === b.ch && (a.batem > b.batem || (a.batem === b.batem && a.par.size > b.par.size)));
  let melhor: Cand = avaliar(refinar(sementeCaixa, false));

  // ── Polimento local: cada ponto anda o desvio típico dos 9
  // pontos casados mais próximos DELE no desenho já encaixado
  // (corrige o arrasto local do desenho novo sem mexer no
  // encaixe global; ponto sem par anda junto e pode casar).
  const polir = (cand: Cand): Cand => {
    let atual = cand.atual.map((v) => [...v]);
    let corrente = cand;
    for (let volta = 0; volta < 3; volta++) {
      const casados = [...corrente.par.keys()];
      if (casados.length < 10) break;
      const novo = atual.map((v, p) => {
        const vizinhos = casados
          .map((q) => ({ q, d: Math.hypot(v[0] - atual[q][0], v[1] - atual[q][1]) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, 9);
        if (vizinhos.length < 4) return [...v];
        const rx = vizinhos.map(({ q }) => alvo[corrente.par.get(q)!][0] - atual[q][0]).sort((a, b) => a - b);
        const ry = vizinhos.map(({ q }) => alvo[corrente.par.get(q)!][1] - atual[q][1]).sort((a, b) => a - b);
        return [v[0] + rx[rx.length >> 1], v[1] + ry[ry.length >> 1]];
      });
      atual = novo;
      // Sem "fica com o melhor": a rodada pode DESCASAR ponto
      // mal casado — é essa purificação que deixa a sobra
      // sistemática (a fileira deslocada) visível pro resgate.
      corrente = avaliar(atual);
    }
    return corrente;
  };
  // Cada semente de voto é polida antes do placar final: é o
  // polimento que separa a bacia limpa da bacia vizinha.
  // Trava do giro: o encaixe novo é entre desenhos EM PÉ (o mapa
  // completo e a etapa, os dois na posição natural). Se o afim
  // que casou está GIRADO ou espelhado, ele encaixou o cadastro
  // no desenho virado — quem lê mapa virado é o gabarito e a
  // arbitragem de giro do lerMapaDoGrupo, não este caminho.
  const emPe = (atual: number[][]) => {
    const f = ajustarCentrado(PC, atual);
    if (!f) return false;
    const o = f([0, 0]), ex = f([1, 0]), ey = f([0, 1]);
    const a = ex[0] - o[0], b = ey[0] - o[0], c = ex[1] - o[1], d = ey[1] - o[1];
    return a > 0 && d > 0 && Math.abs(b) <= 0.35 * a && Math.abs(c) <= 0.35 * d;
  };
  for (const s of sementesVoto) {
    const c = polir(avaliar(refinar(s.atual, true)));
    if (!emPe(c.atual)) continue;
    if (melhorQue(c, melhor)) melhor = c;
  }

  // ── Resgate da fileira deslocada: pontos sem par cuja bolinha
  // livre está perto, TODOS empurrados pelo mesmo vetor (a rua
  // principal mais larga no desenho novo). Só vale com grupo
  // grande, espalhado por várias quadras e vetor consistente —
  // ponto solto fora do lugar (cadastro errado) não forma grupo.
  for (let volta = 0; volta < 2; volta++) {
    const semPar = pontos.map((_, i) => i).filter((i) => !melhor.par.has(i));
    // A bolinha certa do ponto sem par pode não ser a mais
    // próxima (a do vizinho deslocado está na frente): a busca
    // é só entre as bolinhas LIVRES.
    const livres = alvo.map((_, i) => i).filter((i) => !melhor.bolinhaUsada.has(i));
    const candidatos: Array<{ p: number; b: number; dx: number; dy: number }> = [];
    for (const p of semPar) {
      let bi = -1;
      let bd = Infinity;
      for (const i of livres) {
        const d = Math.hypot(melhor.atual[p][0] - alvo[i][0], melhor.atual[p][1] - alvo[i][1]);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      if (bi < 0 || bd > passoFoto * 1.4) continue;
      candidatos.push({ p, b: bi, dx: alvo[bi][0] - melhor.atual[p][0], dy: alvo[bi][1] - melhor.atual[p][1] });
    }
    if (candidatos.length < 12) break;
    const mx = candidatos.map((c) => c.dx).sort((a, b) => a - b)[candidatos.length >> 1];
    const my = candidatos.map((c) => c.dy).sort((a, b) => a - b)[candidatos.length >> 1];
    const mag = Math.hypot(mx, my);
    const grupo = candidatos.filter((c) => Math.hypot(c.dx - mx, c.dy - my) < passoFoto * 0.3);
    const quadras = new Set(grupo.map((c) => pontos[c.p].quadra));
    if (grupo.length < 12 || quadras.size < 3 || mag < passoFoto * 0.35 || mag > passoFoto * 1.4) break;
    const atual = melhor.atual.map((v) => [...v]);
    for (const c of grupo) {
      atual[c.p][0] += mx;
      atual[c.p][1] += my;
    }
    const resgatado = avaliar(atual);
    // O resgate pode trazer vendido→livre DENTRO da trava que o
    // sistema já usa pra aceitar uma leitura (máx. 5 ou 12% dos
    // vendidos lidos) — fora dela, o grupo não era a fileira.
    if (resgatado.par.size > melhor.par.size && resgatado.ch <= Math.max(5, resgatado.vend * 0.12) && resgatado.batem >= melhor.batem) melhor = { ...resgatado, atual };
    else break;
  }

  // ── Critério de aceitar: COBERTURA DO CADASTRO. As bolinhas
  // do PDF que sobram são de outra etapa e ficam de fora.
  const minOk = Math.max(10, Math.ceil(pontos.length * 0.4));
  if (melhor.par.size < minOk) {
    return nao(
      `só ${melhor.par.size} de ${pontos.length} bolinhas do cadastro encaixaram uma a uma neste PDF (${Math.round((melhor.par.size / pontos.length) * 100)}%) — abaixo do mínimo pra ler com segurança; o desenho do PDF deve ser de outro empreendimento. Nada foi lido.`
    );
  }
  return montar(melhor.par, melhor.bolinhaUsada);
}
