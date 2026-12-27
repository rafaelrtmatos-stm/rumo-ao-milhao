// ============================================================
// MONITORAMENTO — LEITURA DE MAPAS NO SERVIDOR (rodada do
// mecanismo do Monitoramento, 23/12/2026).
//
// Até aqui a leitura do mapa (PDF que chega no grupo → cor de
// cada bolinha → confirma/libera marcação) só existia no
// navegador (leitorMapa.ts + renderizadorMapaPdf.ts). Este
// módulo é a MESMA leitura rodando no servidor, sem tela:
//
//   1. baixa o PDF salvo da versão de mapa (mon_mensagens.
//      documento, bucket monitoramento-pdfs);
//   2. renderiza a página 1 com pdfjs + node-canvas e acha o
//      RETÂNGULO da imagem principal na página (a planta é uma
//      imagem raster dentro do PDF — as bolinhas do cadastro
//      vivem em % DESSA imagem, não da página);
//   3. lê a cor de cada bolinha com o leitor oficial
//      (lerMapa/validarLeituraMapa — nenhuma regra reinventada);
//   4. reconcilia as marcações abertas do empreendimento pelo
//      ciclo de vida da reserva (reservas.ts): venda vermelha em
//      mapa de dia posterior CONFIRMA; reserva dentro do prazo
//      com mapa novo sem o lote vira EM NEGOCIAÇÃO; reserva
//      vencida com mapa novo sem o lote é LIBERADA (e a bolinha
//      só volta a disponível quando foi a descida automática
//      que a reservou e ninguém mais segura o lote).
//
// REGRAS que este módulo NÃO quebra:
//   · mapa substituído não é lido (só o último vale);
//   · leitura divergente (validarLeituraMapa reprova) NÃO toca
//     em bolinha nenhuma — só registra o erro na versão;
//   · versão já processada é no-op (replay do webhook não
//     reprocessa);
//   · NUNCA lança: qualquer falha vira { ok: false, motivo } +
//     registro em mon_mapas_versoes.leitura.erroLeitura, em
//     mon_mensagens.documento.erroLeitura (a derivação copia
//     leituraServidor/erroLeitura do documento pra leitura —
//     gravar nos dois é o que faz o resultado sobreviver a uma
//     re-derivação) e uma linha em mon_historico (acao
//     "leitura_falhou"). Sucesso grava processadoEm +
//     leituraServidor nos dois lugares, SEM erroLeitura.
// ============================================================

import { createRequire } from "node:module";

import {
  lerMapa,
  validarLeituraMapa,
  type AmostradorPixel,
  type LeituraLote,
} from "../src/monitoramento/leitorMapa.js";
import {
  criarAmostradorDePixels,
  calcularEscalaRenderizacao,
  validarBytesPdf,
} from "../src/monitoramento/renderizadorMapaPdf.js";
import {
  perfilLegendaPara,
  legendaDoPerfil,
} from "../src/monitoramento/calibracaoMapa.js";
import {
  classificarReservaCiclo,
  mapaDeDiaPosteriorMs,
} from "../src/monitoramento/reservas.js";
import {
  statusEhVermelho,
  chaveLote,
  type PontoOficial,
} from "../src/monitoramento/motor.js";
import {
  encontrarEmpreendimento,
  acharPonto,
  statusNormalizado,
} from "./cadastroMapaPontos.js";

import {
  criarExecutorSupabase,
  gravarComTrava,
  versaoDoRegistro,
} from "./empreendimentoVersao.js";
import {
  acharBolinhas,
  fotoDoPdf,
  jpegDoPdf,
  lerPeloEncaixe,
  lerPeloGabarito,
  nomeDeArquivoNaoEMapa,
} from "./mapaBolinhas.js";
import { mudancaDoMapa, type MudancaMapa } from "./avisoMapa.js";
import { gabaritosDoMapa } from "./gabaritosMapa.js";

const require = createRequire(import.meta.url);

/** Sobe quando o leitor muda: mapa que falhou no leitor antigo é relido. */
export const VERSAO_LEITOR_MAPA = 4;

// ── 1) Retângulo da imagem principal (PURO) ─────────────────

/** Retângulo em frações da página (0–1), origem NO TOPO. */
export interface RetanguloImagem {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type MatrizPdf = [number, number, number, number, number, number];

const IDENTIDADE: MatrizPdf = [1, 0, 0, 1, 0, 0];

/** Produto m1 · m2 (o ponto passa primeiro por m2, depois por m1) —
 *  o mesmo Util.transform do pdfjs e a concatenação do operador
 *  `cm` da especificação do PDF. */
function multiplicarMatriz(m1: MatrizPdf, m2: MatrizPdf): MatrizPdf {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function aplicarMatriz(m: MatrizPdf, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/**
 * Percorre a lista de operadores do pdfjs mantendo a CTM
 * (save/restore/transform) e, para cada paintImageXObject,
 * calcula o retângulo da imagem unitária (0,0)–(1,1)
 * transformada pela CTM corrente. Devolve o retângulo de MAIOR
 * ÁREA como frações da página com origem NO TOPO (o PDF tem
 * origem embaixo: yTopo = 1 − yPdf/altura). Sem imagem → null.
 */
export function retanguloDaImagemPrincipal(
  fnArray: number[],
  argsArray: any[],
  OPS: any,
  larguraPagina: number,
  alturaPagina: number
): RetanguloImagem | null {
  if (
    !Array.isArray(fnArray) ||
    !OPS ||
    !Number.isFinite(larguraPagina) ||
    !Number.isFinite(alturaPagina) ||
    larguraPagina <= 0 ||
    alturaPagina <= 0
  ) {
    return null;
  }
  let ctm: MatrizPdf = [...IDENTIDADE];
  const pilha: MatrizPdf[] = [];
  let melhor: { area: number; ret: RetanguloImagem } | null = null;

  const opsImagem = new Set<number>([OPS.paintImageXObject]);
  if (typeof OPS.paintInlineImageXObject === "number") {
    opsImagem.add(OPS.paintInlineImageXObject);
  }

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray?.[i];
    if (fn === OPS.save) {
      pilha.push([...ctm]);
    } else if (fn === OPS.restore) {
      const anterior = pilha.pop();
      if (anterior) ctm = anterior;
    } else if (fn === OPS.transform) {
      const m = args as MatrizPdf;
      if (Array.isArray(m) && m.length >= 6) {
        ctm = multiplicarMatriz(ctm, m);
      }
    } else if (opsImagem.has(fn)) {
      // A imagem pinta o quadrado unitário (0,0)–(1,1) sob a CTM.
      const cantos = [
        aplicarMatriz(ctm, 0, 0),
        aplicarMatriz(ctm, 1, 0),
        aplicarMatriz(ctm, 0, 1),
        aplicarMatriz(ctm, 1, 1),
      ];
      const xs = cantos.map((c) => c[0]);
      const ys = cantos.map((c) => c[1]);
      const xMin = Math.min(...xs);
      const xMax = Math.max(...xs);
      const yMin = Math.min(...ys);
      const yMax = Math.max(...ys);
      const area = (xMax - xMin) * (yMax - yMin);
      if (area > 0 && (!melhor || area > melhor.area)) {
        melhor = {
          area,
          ret: {
            x0: xMin / larguraPagina,
            x1: xMax / larguraPagina,
            // Origem embaixo → origem no topo: o topo do retângulo
            // é o MAIOR y do PDF.
            y0: 1 - yMax / alturaPagina,
            y1: 1 - yMin / alturaPagina,
          },
        };
      }
    }
  }
  return melhor ? melhor.ret : null;
}

// ── 2) Renderização no servidor (pdfjs + node-canvas) ───────

export interface MapaRenderizadoServidor {
  amostrar: AmostradorPixel;
  largura: number;
  altura: number;
  retangulo: RetanguloImagem | null;
}

export interface OpcoesRenderizacaoServidor {
  pagina?: number;
  /** Largura alvo da renderização em px (padrão 3000). */
  larguraAlvoPx?: number;
}

/** CanvasFactory mínima que o pdfjs pede (create/reset/destroy),
 *  sobre o pacote `canvas` (node-canvas). */
function criarCanvasFactory(canvasModule: any) {
  return {
    create(width: number, height: number) {
      const canvas = canvasModule.createCanvas(
        Math.max(1, Math.floor(width)),
        Math.max(1, Math.floor(height))
      );
      return { canvas, context: canvas.getContext("2d") };
    },
    reset(canvasAndContext: any, width: number, height: number) {
      canvasAndContext.canvas.width = Math.max(1, Math.floor(width));
      canvasAndContext.canvas.height = Math.max(1, Math.floor(height));
    },
    destroy(canvasAndContext: any) {
      canvasAndContext.canvas.width = 0;
      canvasAndContext.canvas.height = 0;
    },
  };
}

/**
 * Renderiza a página (padrão: a 1ª) do PDF do mapa no servidor
 * e devolve o amostrador de pixels da PÁGINA inteira + o
 * retângulo da imagem principal (quem compõe os dois é
 * comporAmostradorDoMapa). Falhas (pdfjs/canvas indisponível,
 * PDF inválido) lançam Error com mensagem clara — quem chama
 * (processarMapaVersaoServidor) trata.
 */
export async function renderizarMapaPdfServidor(
  bytes: Uint8Array,
  opcoes: OpcoesRenderizacaoServidor = {}
): Promise<MapaRenderizadoServidor> {
  if (!bytes || bytes.length === 0) {
    throw new Error("PDF vazio: nenhum byte recebido para renderizar o mapa.");
  }
  // Cópia: o pdfjs destaca (detach) o buffer que recebe.
  const copia = bytes.slice();
  validarBytesPdf(copia);

  let canvasModule: any;
  try {
    canvasModule = require("canvas");
    if (typeof canvasModule?.createCanvas !== "function") {
      throw new Error("createCanvas ausente");
    }
  } catch (e: any) {
    throw new Error(
      `Pacote canvas (node-canvas) indisponível no servidor: ${e?.message || e}`
    );
  }

  let pdfjsLib: any;
  try {
    pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.js");
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = require.resolve(
        "pdfjs-dist/legacy/build/pdf.worker.js"
      );
    } catch {
      /* sem worker resolvível o pdfjs usa o worker falso em processo */
    }
  } catch (e: any) {
    throw new Error(
      `pdfjs-dist indisponível no servidor: ${e?.message || e}`
    );
  }

  const canvasFactory = criarCanvasFactory(canvasModule);
  let pdfDoc: any = null;
  try {
    let standardFontDataUrl: string | undefined;
    try {
      const path = require("node:path");
      standardFontDataUrl =
        path.join(
          path.dirname(require.resolve("pdfjs-dist/package.json")),
          "standard_fonts"
        ) + "/";
    } catch {
      standardFontDataUrl = undefined;
    }
    pdfDoc = await pdfjsLib.getDocument({
      data: copia,
      canvasFactory,
      ...(standardFontDataUrl ? { standardFontDataUrl } : {}),
    }).promise;

    const totalPaginas: number = pdfDoc.numPages;
    const pagina = Math.min(
      Math.max(1, Math.floor(opcoes.pagina ?? 1) || 1),
      totalPaginas
    );
    const page = await pdfDoc.getPage(pagina);
    try {
      const base = page.getViewport({ scale: 1 });

      // O retângulo sai da lista de operadores (geometria exata
      // do PDF), não de adivinhação sobre os pixels.
      let retangulo: RetanguloImagem | null = null;
      try {
        const ops = await page.getOperatorList();
        retangulo = retanguloDaImagemPrincipal(
          ops.fnArray,
          ops.argsArray,
          pdfjsLib.OPS,
          base.width,
          base.height
        );
      } catch {
        retangulo = null;
      }

      const escala = calcularEscalaRenderizacao(base.width, base.height, {
        larguraAlvoPx: opcoes.larguraAlvoPx ?? 3000,
      });
      const viewport = page.getViewport({ scale: escala });
      const { canvas, context } = canvasFactory.create(
        viewport.width,
        viewport.height
      );
      // Fundo branco antes de renderizar: área transparente do
      // PDF lê como branco (como no visualizador), não preto.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvasContext: context,
        viewport,
        canvasFactory,
      }).promise;

      const imagem = context.getImageData(0, 0, canvas.width, canvas.height);
      return {
        amostrar: criarAmostradorDePixels(imagem),
        largura: canvas.width,
        altura: canvas.height,
        retangulo,
      };
    } finally {
      page.cleanup?.();
    }
  } catch (e: any) {
    if (
      e instanceof Error &&
      /canvas|Dimensões|PDF|pdfjs/i.test(e.message)
    ) {
      throw e;
    }
    throw new Error(
      `Não foi possível renderizar o PDF do mapa: ${e?.message || e}`
    );
  } finally {
    try {
      await pdfDoc?.destroy?.();
    } catch {
      /* liberar é best-effort */
    }
  }
}

// ── 3) Composição: % da bolinha → % da página ───────────────

/**
 * As bolinhas do cadastro vivem em % da IMAGEM do mapa; o
 * amostrador da renderização responde em % da PÁGINA. Este
 * adaptador mapeia um referencial no outro pelo retângulo da
 * imagem principal: página = ret.x0 + %·ret.largura (idem y).
 */
export function comporAmostradorDoMapa(
  amostrarPagina: AmostradorPixel,
  ret: RetanguloImagem
): AmostradorPixel {
  const largura = ret.x1 - ret.x0;
  const altura = ret.y1 - ret.y0;
  return (xPercent: number, yPercent: number) =>
    amostrarPagina(
      (ret.x0 + (xPercent / 100) * largura) * 100,
      (ret.y0 + (yPercent / 100) * altura) * 100
    );
}

// ── 4) O processador da versão de mapa ──────────────────────

export interface ResumoLeituraMapaServidor {
  ok: boolean;
  motivo?: string;
  lidos: number;
  confirmados: number;
  liberados: number;
  emNegociacao: number;
  incertos: number;
  /** Lotes livres que passaram a vendido por estarem vermelhos no PDF. */
  novosVendidos?: number;
  /** Quais lotes viraram vendidos por este PDF. */
  novosLotes?: string[];
  /** O PDF tem lotes diferentes dos do sistema. */
  mudanca?: MudancaMapa | null;
}

export interface DepsProcessarMapa {
  /** Renderização injetável (testes); padrão: a real (pdfjs+canvas). */
  renderizar?: (
    bytes: Uint8Array
  ) => Promise<MapaRenderizadoServidor>;
  /** Relógio injetável (testes). */
  agora?: () => Date;
  /** Prazo da reserva quando a marcação não tem expira_em. */
  prazoReservaHoras?: number;
  /** Lê mesmo marcado como substituído (quem chama já provou que é o
   *  mapa de verdade mais novo). */
  ignorarSubstituido?: boolean;
}

const RESUMO_VAZIO = {
  lidos: 0,
  confirmados: 0,
  liberados: 0,
  emNegociacao: 0,
  incertos: 0,
};

/** Histórico é trilha de auditoria: a escrita dele é
 *  best-effort (nunca derruba o processamento por causa dela). */
async function gravarHistorico(supabase: any, linha: Record<string, any>) {
  try {
    await supabase
      .from("mon_historico")
      .upsert(linha, { onConflict: "id", ignoreDuplicates: true });
  } catch {
    /* best-effort */
  }
}

async function lerLeituraVersao(
  supabase: any,
  linhaId: string
): Promise<Record<string, any>> {
  try {
    const { data } = await supabase
      .from("mon_mapas_versoes")
      .select("leitura")
      .eq("id", linhaId)
      .maybeSingle();
    return data?.leitura && typeof data.leitura === "object"
      ? data.leitura
      : {};
  } catch {
    return {};
  }
}

/** Registra a falha na versão (merge em mon_mapas_versoes.
 *  leitura) + no documento da mensagem (mon_mensagens.documento.
 *  erroLeitura — a derivação copia essa chave pra leitura, então
 *  uma re-derivação posterior não apaga o resultado) + linha em
 *  mon_historico. Best-effort por dentro: registrar a falha
 *  nunca pode virar outra exceção. */
async function registrarFalhaLeitura(
  supabase: any,
  userId: string,
  linhaId: string,
  motivo: string,
  agoraISO: string,
  doc?: any
): Promise<void> {
  try {
    const atual = await lerLeituraVersao(supabase, linhaId);
    await supabase
      .from("mon_mapas_versoes")
      .update({
        leitura: {
          ...atual,
          erroLeitura: motivo,
          tentadoEm: agoraISO,
          leitorVersao: VERSAO_LEITOR_MAPA,
        },
      })
      .eq("id", linhaId);
  } catch {
    /* best-effort */
  }
  if (doc && typeof doc === "object") {
    try {
      await supabase
        .from("mon_mensagens")
        .update({
          documento: { ...doc, erroLeitura: motivo, tentadoEm: agoraISO, leitorVersao: VERSAO_LEITOR_MAPA },
        })
        .eq("id", linhaId);
    } catch {
      /* best-effort */
    }
  }
  await gravarHistorico(supabase, {
    id: `hist:mapa_versao:${linhaId}:leitura_falhou:${agoraISO}`,
    user_id: userId,
    entidade: "mapa_versao",
    entidade_id: linhaId,
    acao: "leitura_falhou",
    detalhe: { motivo },
    ator: "mapa_servidor",
    created_at: agoraISO,
  });
}

/**
 * Processa UMA versão de mapa recebida no grupo: lê o PDF,
 * reconcilia as marcações abertas do empreendimento e marca a
 * versão como processada. NUNCA lança — devolve o resumo
 * { ok, motivo?, lidos, confirmados, liberados, emNegociacao,
 * incertos }.
 */
export async function processarMapaVersaoServidor(
  supabase: any,
  userId: string,
  linhaId: string,
  deps: DepsProcessarMapa = {}
): Promise<ResumoLeituraMapaServidor> {
  const agora = deps.agora ? deps.agora() : new Date();
  const agoraISO = agora.toISOString();
  const agoraMs = agora.getTime();
  // O documento da linha, quando já lido: a falha grava
  // erroLeitura NELE também (ver registrarFalhaLeitura).
  let docParaFalha: any = null;
  const falhar = async (motivo: string) => {
    await registrarFalhaLeitura(
      supabase,
      userId,
      linhaId,
      motivo,
      agoraISO,
      docParaFalha
    );
    return { ok: false, motivo, ...RESUMO_VAZIO };
  };

  // ── a) a linha e as guardas (sem escrever nada) ───────────
  let linha: any = null;
  try {
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select("*")
      .eq("id", linhaId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message || String(error));
    linha = data;
  } catch (e: any) {
    return {
      ok: false,
      motivo: `falha ao ler a mensagem do mapa: ${e?.message || e}`,
      ...RESUMO_VAZIO,
    };
  }
  if (!linha) {
    return { ok: false, motivo: "mensagem do mapa não encontrada", ...RESUMO_VAZIO };
  }
  if (linha.resultado?.tipo !== "documento_mapa") {
    return {
      ok: false,
      motivo: "a mensagem não é um documento de mapa",
      ...RESUMO_VAZIO,
    };
  }
  const doc: any = linha.documento || {};
  docParaFalha = doc;
  const nomeEmpreendimento =
    typeof doc.empreendimento === "string" && doc.empreendimento
      ? doc.empreendimento
      : null;
  if (!nomeEmpreendimento) {
    return {
      ok: false,
      motivo: "documento sem empreendimento identificado",
      ...RESUMO_VAZIO,
    };
  }
  if (doc.arquivoSalvo !== true || !doc.storagePath) {
    return {
      ok: false,
      motivo: "o arquivo do mapa não foi salvo no storage",
      ...RESUMO_VAZIO,
    };
  }
  if (doc.status === "substituido" && !deps.ignorarSubstituido) {
    return {
      ok: false,
      motivo: "mapa substituído por uma versão mais nova — só o último vale",
      ...RESUMO_VAZIO,
    };
  }
  const leituraVersaoAtual = await lerLeituraVersao(supabase, linhaId);
  if (
    doc.processadoEm &&
    leituraVersaoAtual?.processadoEm &&
    !(deps.ignorarSubstituido && Number(doc.leitorVersao || 0) < VERSAO_LEITOR_MAPA)
  ) {
    return { ok: false, motivo: "mapa já processado", ...RESUMO_VAZIO };
  }

  if (nomeDeArquivoNaoEMapa(doc.nomeArquivo)) {
    return falhar("não é mapa de lotes (tabela de preço ou outro documento)");
  }

  const mapaRecebidoEm: string = linha.recebida_em;
  const mapaEmMs = new Date(mapaRecebidoEm).getTime();

  try {
    // ── b) baixa os bytes do PDF ────────────────────────────
    const bucket =
      typeof doc.bucket === "string" && doc.bucket
        ? doc.bucket
        : "monitoramento-pdfs";
    const { data: arquivo, error: erroDownload } = await supabase.storage
      .from(bucket)
      .download(doc.storagePath);
    if (erroDownload) {
      throw new Error(
        `download do mapa falhou: ${erroDownload.message || erroDownload}`
      );
    }
    if (!arquivo) throw new Error("download do mapa devolveu vazio");
    const bytes =
      arquivo instanceof Uint8Array
        ? arquivo
        : arquivo instanceof ArrayBuffer
          ? new Uint8Array(arquivo)
          : new Uint8Array(await arquivo.arrayBuffer());

    // ── c) o empreendimento no cadastro-mãe ─────────────────
    const { data: linhasEmp, error: erroEmp } = await supabase
      .from("empreendimentos")
      .select("id, data");
    if (erroEmp) throw new Error(erroEmp.message || String(erroEmp));
    let emp = encontrarEmpreendimento(linhasEmp || [], nomeEmpreendimento);
    if (!emp) {
      return falhar(
        `empreendimento "${nomeEmpreendimento}" não encontrado no cadastro`
      );
    }

    // ── d) pontos + renderização ────────────────────────────
    const pontosBrutos: any[] = Array.isArray(emp.data?.mapaPontos)
      ? emp.data.mapaPontos
      : [];
    if (pontosBrutos.length === 0) {
      return falhar(
        `o cadastro de "${nomeEmpreendimento}" não tem mapaPontos para ler`
      );
    }
    let leitura: Array<
      Pick<LeituraLote, "chave" | "statusFinal" | "precisaConferencia">
    >;
    if (!deps.renderizar) {
      // Leitor de bolinhas (25/12/2026): exato ou nada.
      const foto = await fotoDoPdf(bytes);
      if (!foto) return falhar("o PDF não tem a foto do mapa");
      const bolinhas = acharBolinhas(foto);
      const proporcao = foto.altura / foto.largura;
      const tentativas = gabaritosDoMapa(emp.id).map((g) => lerPeloGabarito(bolinhas, g, proporcao));
      const lido = tentativas.length
        ? tentativas.find((t) => t.ok) || tentativas[0]
        : lerPeloEncaixe(
            bolinhas,
            pontosBrutos.map((p: any) => ({
              quadra: String(p?.quadra ?? ""),
              lote: String(p?.lote ?? ""),
              x: Number(p?.xPercent) / 100,
              y: Number(p?.yPercent) / 100,
            })),
            proporcao
          );
      if (lido.ok === false) {
        // Mapa que ainda não tem gabarito: a foto vai pra junto das plantas
        // do sistema e as posições ficam no documento, pra montar um.
        if (bolinhas.length >= 10) {
          const jpg = jpegDoPdf(bytes);
          const caminho = `gabarito/${emp.id}.jpg`;
          const up = jpg
            ? await supabase.storage
                .from("mapas")
                .upload(caminho, Buffer.from(jpg), { contentType: "image/jpeg", upsert: true })
                .catch((e: any) => ({ error: e }))
            : null;
          docParaFalha = {
            ...doc,
            paraGabarito: {
              largura: foto.largura,
              altura: foto.altura,
              foto: up && !up.error ? caminho : null,
              bolinhas: bolinhas
                .map((b) => `${Math.round(b.x * 1e5)}:${Math.round(b.y * 1e5)}:${b.cor[0]}`)
                .join(" "),
            },
          };
        }
        return falhar(lido.motivo);
      }
      leitura = lido.lotes.map((l) => ({
        chave: chaveLote(l.quadra, l.lote),
        statusFinal: l.cor,
        precisaConferencia: false,
      }));
    } else {
      const render = await deps.renderizar(bytes);
      if (!render.retangulo) {
        return falhar(
          "mapa sem imagem principal — leitura impossível (a planta não é uma imagem raster no PDF)"
        );
      }

      // ── e) a leitura oficial, com a legenda do empreendimento ──
      const pontos: PontoOficial[] = pontosBrutos.map((p: any) => ({
        quadra: String(p?.quadra ?? ""),
        lote: String(p?.lote ?? ""),
        status: typeof p?.status === "string" ? p.status : "disponivel",
        xPercent: Number(p?.xPercent),
        yPercent: Number(p?.yPercent),
      }));
      leitura = lerMapa(
        comporAmostradorDoMapa(render.amostrar, render.retangulo),
        pontos,
        legendaDoPerfil(perfilLegendaPara(nomeEmpreendimento)),
        { larguraImagemPx: render.largura, alturaImagemPx: render.altura }
      );
      const validacao = validarLeituraMapa(leitura as LeituraLote[], pontos.length);
      if (!validacao.valida) {
        // Leitura divergente: NÃO toca em bolinha nenhuma.
        return falhar(validacao.motivo || "leitura divergente do mapa");
      }
    }

    // ── g) reconciliação das marcações abertas ──────────────
    const resumo: typeof RESUMO_VAZIO & Pick<ResumoLeituraMapaServidor, "novosVendidos" | "novosLotes" | "mudanca"> = {
      ...RESUMO_VAZIO,
      lidos: leitura.length,
    };
    const leituraPorChave = new Map<string, (typeof leitura)[number]>();
    for (const l of leitura) leituraPorChave.set(l.chave, l);

    const { data: marcacoes, error: erroMarc } = await supabase
      .from("mon_marcacoes")
      .select("*")
      .eq("user_id", userId)
      .eq("empreendimento_id", nomeEmpreendimento)
      .in("estado", ["aguardando_confirmacao", "em_negociacao"]);
    if (erroMarc) throw new Error(erroMarc.message || String(erroMarc));
    const abertas: any[] = Array.isArray(marcacoes) ? marcacoes : [];
    const idsDoRafael = await idsEnviadosPelaConta(supabase, abertas);

    const vencidas = await lotesComReservaVencida(supabase, userId, nomeEmpreendimento);
    const guardados = await lotesGuardados(supabase, emp.id);

    // Decide tudo sobre o cadastro mais novo, grava com a trava e SÓ
    // depois mexe nas marcações. Outra tela gravou no meio → relê e refaz.
    let transicoes: Array<{
      m: any;
      acao: "confirmada" | "liberada" | "em_negociacao";
      campos: Record<string, any>;
    }> = [];
    let divergentes: string[] = [];
    let gravou = false;
    for (let tentativa = 0; tentativa < 6 && !gravou; tentativa++) {
      if (tentativa > 0) {
        await new Promise((ok) => setTimeout(ok, 60 * tentativa));
        const { data: denovo, error } = await supabase
          .from("empreendimentos")
          .select("id, data")
          .eq("id", emp.id);
        if (error || !denovo?.[0]) throw new Error("cadastro indisponível");
        emp = denovo[0] as NonNullable<typeof emp>;
      }
      const cadastro = emp;
      Object.assign(resumo, { ...RESUMO_VAZIO, lidos: leitura.length, novosVendidos: 0, novosLotes: [] });
      transicoes = [];
      divergentes = [];
      const estadoVivo = new Map<string, string>(
        abertas.map((m: any) => [m.id, m.estado])
      );
      let bolinhaMudou = false;
      const mudarBolinha = (
        ponto: any,
        novoStatus: string,
        extra: Record<string, unknown> = {}
      ) => {
        const de = ponto.status;
        ponto.status = novoStatus;
        ponto.atualizadoEm = agoraISO;
        if (!Array.isArray(ponto.historico)) ponto.historico = [];
        ponto.historico.push({
          tipo: "alteracao_status",
          de,
          para: novoStatus,
          usuario: "Monitoramento (mapa do grupo)",
          data: mapaRecebidoEm,
          ...extra,
        });
        bolinhaMudou = true;
      };
      const transicionar = (
        m: any,
        acao: "confirmada" | "liberada" | "em_negociacao",
        campos: Record<string, any>
      ) => {
        transicoes.push({ m, acao, campos });
        estadoVivo.set(m.id, acao);
      };
      const confirmar = (m: any) => {
        const ponto = acharPonto(cadastro.data, m.quadra, m.lote);
        if (ponto && statusNormalizado(ponto.status) !== "vendido") {
          mudarBolinha(ponto, "vendido", { origem: "monitoramento_mapa" });
        }
        transicionar(m, "confirmada", {
          estado: "confirmada",
          confirmada_em: mapaRecebidoEm,
        });
        resumo.confirmados++;
      };

      for (const m of abertas) {
        const chave = chaveLote(m.quadra, m.lote);
        const lida = leituraPorChave.get(chave);
        if (!lida || lida.precisaConferencia) {
          resumo.incertos++;
          continue;
        }
        const ocorridaMs = new Date(m.ocorrida_em).getTime();
        const expiraMs = m.expira_em
          ? new Date(m.expira_em).getTime()
          : ocorridaMs + (deps.prazoReservaHoras ?? 24) * 3600_000;
        // O que o Rafael marcou fica amarelo até o prazo acabar, mesmo
        // vermelho no PDF (ordem dele, 24/12/2026).
        if (idsDoRafael.has(m.mensagem_id) && agoraMs < expiraMs) continue;

        if (m.tipo === "venda") {
          if (
            statusEhVermelho(lida.statusFinal) &&
            mapaDeDiaPosteriorMs(ocorridaMs, mapaEmMs)
          ) {
            confirmar(m);
          }
          continue;
        }
        if (m.tipo === "marcacao") {
          const ciclo = classificarReservaCiclo({
            criadaEmMs: ocorridaMs,
            expiraEmMs: expiraMs,
            agoraMs,
            statusMapa: lida.statusFinal,
            ultimoMapaEmMs: mapaEmMs,
          });
          if (ciclo === "confirmada") {
            confirmar(m);
          } else if (ciclo === "em_negociacao") {
            if (estadoVivo.get(m.id) !== "em_negociacao") {
              transicionar(m, "em_negociacao", { estado: "em_negociacao" });
              resumo.emNegociacao++;
            }
          } else if (ciclo === "liberada") {
            transicionar(m, "liberada", { estado: "liberada" });
            resumo.liberados++;
            // A bolinha só volta a disponível quando foi a DESCIDA
            // automática que a reservou, sem contrato/venda presos
            // a ela e sem outra marcação ativa segurando o lote.
            const ponto = acharPonto(cadastro.data, m.quadra, m.lote);
            const outraAtiva = abertas.some(
              (x: any) =>
                x.id !== m.id &&
                chaveLote(x.quadra, x.lote) === chave &&
                (estadoVivo.get(x.id) === "aguardando_confirmacao" ||
                  estadoVivo.get(x.id) === "em_negociacao")
            );
            if (
              ponto &&
              statusNormalizado(ponto.status) === "reservado" &&
              m.data?.descida?.aplicada === true &&
              !ponto.contratoReservaId &&
              !ponto.vendaId &&
              !outraAtiva
            ) {
              mudarBolinha(ponto, "disponivel", { motivo: "reserva_liberada_mapa" });
            }
          }
        }
      }

      // O PDF é a base: livre no sistema e vermelho no PDF vira vendido.
      // O contrário (vendido aqui, livre no PDF) NUNCA muda: só avisa. O que
      // mudou aqui depois do PDF vale mais que ele.
      if (!deps.renderizar) {
        for (const l of leitura) {
          const [q, lt] = l.chave.split("-");
          const ponto = acharPonto(cadastro.data, q, lt);
          if (!ponto) continue;
          const s = statusNormalizado(ponto.status) || "disponivel";
          const mexidoDepois = new Date(ponto.atualizadoEm || 0).getTime() > mapaEmMs;
          // Reserva que venceu e está vermelha no PDF: vendeu (26/12/2026).
          // Menos a que ele guardou no Mapa de reservas ou tem contrato.
          const venceu =
            reservaVencidaVendeu(ponto, l.chave, vencidas, guardados) &&
            !abertas.some((m: any) => chaveLote(m.quadra, m.lote) === l.chave);
          if (l.statusFinal === "vendido" && (s === "disponivel" || venceu) && !mexidoDepois) {
            mudarBolinha(ponto, "vendido", {
              origem: "monitoramento_mapa",
              mapaMensagemId: linhaId,
            });
            resumo.novosVendidos = (resumo.novosVendidos || 0) + 1;
            resumo.novosLotes!.push(l.chave);
          } else if (l.statusFinal === "disponivel" && s === "vendido" && !mexidoDepois) {
            divergentes.push(l.chave);
          }
        }
      }

      if (!bolinhaMudou) {
        gravou = true;
        break;
      }
      const g = await gravarComTrava(criarExecutorSupabase(supabase), {
        id: cadastro.id,
        userId: "shared",
        dados: cadastro.data,
        versaoEsperada: versaoDoRegistro(cadastro.data),
      });
      gravou = g.ok;
    }
    if (!gravou) throw new Error("o mapa estava sendo alterado em outra tela");

    for (const t of transicoes) {
      const { error } = await supabase
        .from("mon_marcacoes")
        .update(t.campos)
        .eq("id", t.m.id);
      if (error) throw new Error(error.message || String(error));
      await gravarHistorico(supabase, {
        id: `hist:marcacao:${t.m.id}:${t.acao}:${linhaId}`,
        user_id: userId,
        entidade: "marcacao",
        entidade_id: t.m.id,
        acao: t.acao,
        detalhe: { chave: t.m.chave ?? chaveLote(t.m.quadra, t.m.lote), mapaMensagemId: linhaId },
        ator: "mapa_servidor",
        created_at: agoraISO,
      });
    }
    if (divergentes.length) {
      await supabase.from("mon_alertas").upsert(
        {
          id: `mapa_livre:${linhaId}`,
          user_id: userId,
          tipo: "mapa_divergente",
          empreendimento_id: nomeEmpreendimento,
          quadra: null,
          lote: null,
          chave: null,
          resumo: `${divergentes.length} lote(s) vendidos no sistema aparecem livres no PDF. Nada mudou: ${divergentes.join(", ")}.`,
          evidencias: { mapaMensagemId: linhaId, lotes: divergentes },
          estado: "pendente",
          created_at: mapaRecebidoEm,
        },
        { onConflict: "id", ignoreDuplicates: true }
      );
    }

    if (!deps.renderizar) {
      resumo.mudanca = mudancaDoMapa(
        (emp.data.mapaPontos as any[]).map((p) => chaveLote(p?.quadra, p?.lote)),
        leitura.map((l) => l.chave)
      );
    }

    // ── i) marca a versão como processada ───────────────────
    // Sucesso NÃO carrega erroLeitura: se uma tentativa anterior
    // falhou, o erro antigo sai do documento (e da leitura), pra
    // re-derivação nenhuma ressuscitar a falha.
    const docSucesso: Record<string, any> = {
      ...doc,
      processadoEm: agoraISO,
      leituraServidor: {
        ...resumo,
        // Guarda os vermelhos: o vencimento da reserva consulta.
        vermelhos: leitura
          .filter((l) => statusEhVermelho(l.statusFinal) && !l.precisaConferencia)
          .map((l) => l.chave),
      },
      leitorVersao: VERSAO_LEITOR_MAPA,
      status: "processado",
    };
    delete docSucesso.erroLeitura;
    delete docSucesso.tentadoEm;
    delete docSucesso.substituidoEm;
    delete docSucesso.substituidoPor;
    const { error: erroMsg } = await supabase
      .from("mon_mensagens")
      .update({ documento: docSucesso })
      .eq("id", linhaId);
    if (erroMsg) throw new Error(erroMsg.message || String(erroMsg));
    const leituraAtual2 = await lerLeituraVersao(supabase, linhaId);
    const leituraSucesso: Record<string, any> = {
      ...leituraAtual2,
      processadoEm: agoraISO,
      leituraServidor: { ...resumo },
    };
    delete leituraSucesso.erroLeitura;
    const { error: erroVersao } = await supabase
      .from("mon_mapas_versoes")
      .update({ leitura: leituraSucesso })
      .eq("id", linhaId);
    if (erroVersao) throw new Error(erroVersao.message || String(erroVersao));
    await gravarHistorico(supabase, {
      id: `hist:mapa_versao:${linhaId}:lida`,
      user_id: userId,
      entidade: "mapa_versao",
      entidade_id: linhaId,
      acao: "lida",
      detalhe: { ...resumo },
      ator: "mapa_servidor",
      created_at: agoraISO,
    });

    return { ok: true, ...resumo };
  } catch (e: any) {
    // ── j) qualquer exceção vira falha registrada ───────────
    return falhar(e?.message || String(e));
  }
}

/** Puro: reserva vencida pode virar vendida pelo vermelho do PDF? */
export function reservaVencidaVendeu(ponto: any, chave: string, vencidas: Set<string>, guardados: Set<string>): boolean {
  return statusNormalizado(ponto?.status) === "reservado" && vencidas.has(chave) && !guardados.has(chave) && !ponto.contratoReservaId && !ponto.vendaId;
}

/** Lotes com reserva do grupo que passou do prazo. */
async function lotesComReservaVencida(supabase: any, userId: string, empreendimento: string): Promise<Set<string>> {
  try {
    const { data } = await supabase
      .from("mon_marcacoes")
      .select("quadra, lote, data")
      .eq("user_id", userId)
      .eq("empreendimento_id", empreendimento)
      .eq("estado", "liberada");
    return new Set(
      (data || [])
        .filter((m: any) => m.data?.encerradaPor === "prazo_vencido")
        .map((m: any) => chaveLote(m.quadra, m.lote))
    );
  } catch {
    return new Set();
  }
}

/** Lotes que ele separou para si no Mapa de reservas. */
async function lotesGuardados(supabase: any, empreendimentoId: string): Promise<Set<string>> {
  try {
    const { data } = await supabase.from("mapas_reserva").select("lotes").eq("empreendimento_id", empreendimentoId);
    return new Set((data || []).flatMap((r: any) => Object.keys(r.lotes || {}).filter((k) => r.lotes[k] === "livre")));
  } catch {
    return new Set();
  }
}

/** Mensagens que saíram da conta do próprio Rafael. */
async function idsEnviadosPelaConta(supabase: any, marcacoes: any[]): Promise<Set<string>> {
  const ids = [...new Set(marcacoes.map((m) => m.mensagem_id).filter(Boolean))];
  if (!ids.length) return new Set();
  try {
    const { data } = await supabase
      .from("mon_mensagens")
      .select("id, resultado")
      .in("id", ids);
    return new Set(
      (data || [])
        .filter((r: any) => ids.includes(r.id) && r.resultado?.deMim === true)
        .map((r: any) => r.id)
    );
  } catch {
    return new Set();
  }
}
