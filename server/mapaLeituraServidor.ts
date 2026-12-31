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
//   · APLICAÇÃO AUTOMÁTICA (27/12/2026, ordem do Rafael): leitura
//     LIMPA (nenhuma marcação aberta sem leitura segura do lote,
//     sem erro) aplica SOZINHA — a versão aplicada vira "oficial"
//     em mon_mapas_versoes e as versões anteriores do mesmo
//     empreendimento viram "substituída" (só a mais nova fica
//     vigente). LEITURA PARCIAL (28/12/2026, reforço do Rafael):
//     a incerteza não bloqueia mais o mapa inteiro — o que foi
//     lido com certeza aplica, os lotes duvidosos ficam fora
//     (Revisão) e o resumo guarda o parcial (leituraServidor.
//     parcial) pra fila avisar com o motivo real;
//   · O MAPA É A LEI (acréscimo do Rafael, 27/12/2026): a
//     aplicação SUBSTITUI o status de cada lote lido pelo status
//     do mapa — vermelho → vendido; azul → disponível, inclusive
//     devolvendo a disponível lote vendido por outro caminho
//     (fica o alerta de divergência pra ele enxergar o que
//     voltou) — mantendo o ARQUIVO ORIGINAL do cadastro
//     (mapaImagemUrl/mapaPdfUrl e o desenho nunca são tocados;
//     só a camada de status muda). Lote fora da leitura não é
//     tocado; o que mudou no cadastro DEPOIS que o mapa chegou
//     vale mais que ele (o mapa é o retrato de quando foi
//     enviado);
//   · SELO DE DIVERGÊNCIA (27/12/2026, acréscimo do Rafael —
//     desenho aprovado na prévia v2): lote vendido lido AZUL
//     com VENDA CONFIRMADA (venda registrada no sistema ou
//     marcação de corretor já confirmada) NÃO volta a
//     disponível: o status fica vendido e a bolinha ganha a
//     marca `divergencia` (tipo "mapa_azul_venda_confirmada",
//     com quem vendeu, a cor de quem vendeu e quando o mapa
//     chegou) — na aba Empreendimentos ela desenha azul com
//     borda vermelha grossa e o selo "?" na cor de quem vendeu,
//     pra ele enxergar que o escritório errou. Azul em vendido
//     SEM venda confirmada segue a regra da lei (reverte +
//     alerta). Mapa VERMELHO posterior no lote marcado
//     confirma a venda e LIMPA a marca. Na contagem o lote
//     marcado conta como VENDIDO (o status nunca muda) e a
//     reserva do site segue bloqueada pra ele;
//   · VERMELHO MATA A RESERVA (27/12/2026): lote reservado lido
//     VERMELHO vira vendido e a reserva cai no mesmo ato — nunca
//     vendido e reservado ao mesmo tempo. Vale pra qualquer
//     reserva SEM marcação aberta (vencida ou no prazo, guardada
//     no Mapa de reservas ou com contrato). Lote COM marcação
//     aberta é do laço de reconciliação (confirma pelo vermelho
//     de mapa de dia posterior; as exceções do próprio Rafael —
//     marcação de hoje com mapa de hoje, e a dele dentro do
//     prazo — seguem valendo lá). Lote reservado lido AZUL não
//     muda aqui: o azul da reserva é do ciclo de vida dela;
//   · CÓPIA DE SEGURANÇA (27/12/2026): antes de gravar o cadastro
//     numa aplicação, o estado atual (mapaPontos sem o histórico
//     de cada bolinha + lotesInfo) fica guardado em mon_historico
//     (entidade "empreendimento", ação "backup_pre_mapa",
//     id determinístico por mapa) — dá pra recuperar o que a
//     aplicação mudou;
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

import { classificarPontoCliente, reservaDoPainel } from "./mapaReservas.js";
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
  comODono,
  identificarCorretores,
  normalizarCorretores,
} from "./monitoramentoCentral.js";
import { corDeExibicaoDoCorretor } from "../src/monitoramento/coresCorretor.js";

import {
  criarExecutorSupabase,
  gravarComTrava,
  versaoDoRegistro,
} from "./empreendimentoVersao.js";
import {
  acharBolinhas,
  fotoDoPdf,
  jpegDoPdf,
  desenhoMudou,
  lerPeloDesenho,
  lerPeloEncaixe,
  lerPeloGabarito,
  nomeDescartadoComoMapa,
  quadrasComNumeracaoSuspeita,
} from "./mapaBolinhas.js";
import type { DesenhoMudou } from "./mapaBolinhas.js";
import { mudancaDoMapa, type MudancaMapa } from "./avisoMapa.js";
import { gabaritosDoMapa, pontosParaEncaixe } from "./gabaritosMapa.js";

const require = createRequire(import.meta.url);

/** Sobe quando o leitor muda: mapa que falhou no leitor antigo é relido.
 *  v5 (28/12/2026): leitura PARCIAL (o certo aplica, o duvidoso vai pra
 *  Revisão) + gabaritos do Mararu Ville, Mararu Ville 2 e Bela Vista. */
export const VERSAO_LEITOR_MAPA = 5;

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
  /** Lotes reservados que viraram vendido pelo vermelho do
   *  mapa (regra 2, 27/12/2026: o vermelho mata a reserva). */
  reservasCaidas?: string[];
  /** Lotes vendidos que voltaram a disponível pelo azul do
   *  mapa (regra 1, 27/12/2026: o mapa é a lei). */
  revertidos?: string[];
  /** Lotes vendidos lidos AZUL que NÃO voltaram a disponível
   *  porque têm venda confirmada: ficaram vendidos com o selo
   *  de divergência na bolinha (27/12/2026). */
  protegidos?: string[];
  /** Versões anteriores do empreendimento marcadas como
   *  substituídas por esta aplicação (só a mais nova fica vigente). */
  substituidas?: number;
  /** A versão mais nova do empreendimento estava marcada como
   *  substituída sem nenhuma mais nova por cima (anomalia) e foi
   *  restaurada como vigente nesta aplicação. */
  vigenteRestaurada?: boolean;
  /** Retenção (decisão do Rafael, 27/12/2026): por empreendimento
   *  ficam só a versão mais nova + 1 backup (a imediatamente
   *  anterior); as mais antigas são apagadas (linha + PDF). */
  retencao?: { apagadas: number; pdfsApagados: number };
  /** Quais lotes viraram vendidos por este PDF. */
  novosLotes?: string[];
  /** O PDF tem lotes diferentes dos do sistema. */
  mudanca?: MudancaMapa | null;
  /** LEITURA PARCIAL (28/12/2026): a leitura aproveitou o que
   *  encaixou com certeza e estes lotes ficaram sem leitura
   *  segura (Revisão) — os de marcação aberta contam à parte.
   *  É daqui que a fila monta o aviso honesto ("X bolinhas não
   *  encaixaram — lotes na Revisão"). */
  parcial?: { incertosLeitura: string[]; incertosMarcacoes: number; numeracao?: string[] };
  /** Quadra que sumiu ou bolinhas novas neste PDF (31/12/2026). Só avisa. */
  desenho?: DesenhoMudou | null;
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
  /** Evidências de venda confirmada já carregadas (testes); sem
   *  elas, o processamento carrega do banco (best-effort). */
  evidencias?: EvidenciasDivergencia;
  /** Chave "Ignorar tabela de preço" das Configurações do
   *  Monitoramento (29/12/2026): ligada (padrão, sem a dep = como
   *  sempre foi), a tabela de preço em PDF é descartada na
   *  classificação; DESLIGADA, ela conta como mapa e é lida. */
  ignorarTabelaPreco?: boolean;
  /** Chave "Vendido nunca volta a livre sozinho" (29/12/2026):
   *  ligada (padrão, sem a dep = como sempre foi), o azul do mapa
   *  NÃO reverte lote com venda confirmada — vale o selo de
   *  divergência e só ele libera na mão; DESLIGADA, o azul reverte
   *  também a venda confirmada (o alerta de divergência continua). */
  vendidoNuncaVolta?: boolean;
}

const RESUMO_VAZIO = {
  lidos: 0,
  confirmados: 0,
  liberados: 0,
  emNegociacao: 0,
  incertos: 0,
};

// ── SELO DE DIVERGÊNCIA: a prova de venda confirmada ────────
/** Uma venda CONFIRMADA de um lote: quem vendeu, a cor de quem
 *  vendeu (já a de exibição — a do dono vira PRETA) e de onde a
 *  prova veio. É o que separa "o mapa é a lei, reverte" de "o
 *  escritório errou, mantém vendido e marca com o selo". */
export interface EvidenciaVendaConfirmada {
  corretor: string | null;
  cor: string | null;
  fonte: "venda" | "marcacao_confirmada";
  vendaId?: string | null;
}

export interface EvidenciasDivergencia {
  porChave: Map<string, EvidenciaVendaConfirmada>;
}

export const EVIDENCIAS_VAZIAS: EvidenciasDivergencia = { porChave: new Map() };

const vendaEstaAtiva = (status: unknown) => !/cancel|desist/i.test(String(status || ""));

/** Monta o mapa chave → evidência a partir das linhas cruas, na
 *  mesma ordem de força da Central: a VENDA registrada no
 *  sistema vale mais que a marcação confirmada do grupo. Pura. */
export function montarEvidenciasDivergencia(e: {
  vendas: Array<{ id?: unknown; quadra?: unknown; lote?: unknown; vendedor?: unknown; status?: unknown }>;
  confirmadas: Array<{ quadra?: unknown; lote?: unknown; corretor_nome?: unknown }>;
  corDoNome: (nome: string) => string | null;
}): EvidenciasDivergencia {
  const porChave = new Map<string, EvidenciaVendaConfirmada>();
  for (const v of e.vendas || []) {
    if (!vendaEstaAtiva(v.status)) continue;
    // Uma venda pode carregar vários lotes ("10, 11") — cada um é um lote.
    for (const lote of String(v.lote ?? "").split(/[,;/]|\se\s/).map((x) => x.trim()).filter(Boolean)) {
      const chave = chaveLote(v.quadra as any, lote);
      const vendedor = String(v.vendedor || "").trim() || null;
      const atual = porChave.get(chave);
      // Entre vendas do mesmo lote, fica a que tem vendedor.
      if (atual && (atual.fonte !== "venda" || atual.corretor)) continue;
      porChave.set(chave, {
        corretor: vendedor,
        cor: vendedor ? e.corDoNome(vendedor) : null,
        fonte: "venda",
        vendaId: v.id != null ? String(v.id) : null,
      });
    }
  }
  for (const m of e.confirmadas || []) {
    const chave = chaveLote(m.quadra as any, m.lote as any);
    if (porChave.has(chave)) continue; // a venda registrada manda
    const nome = String(m.corretor_nome || "").trim() || null;
    porChave.set(chave, {
      corretor: nome,
      cor: nome ? e.corDoNome(nome) : null,
      fonte: "marcacao_confirmada",
    });
  }
  return { porChave };
}

/** A venda confirmada DESTE lote, se houver: a evidência do
 *  mapa, ou a própria bolinha — quem registrou a venda pelo
 *  sistema deixou o `vendaId` gravado nela (mudarLote). Pura. */
export function vendaConfirmadaDoLote(
  ponto: any,
  evidencias: EvidenciasDivergencia
): EvidenciaVendaConfirmada | null {
  if (!ponto) return null;
  const doMapa = evidencias.porChave.get(chaveLote(ponto.quadra, ponto.lote));
  if (doMapa) return doMapa;
  if (ponto.vendaId) {
    return { corretor: null, cor: null, fonte: "venda", vendaId: String(ponto.vendaId) };
  }
  return null;
}

/** Carrega as evidências do banco (best-effort: qualquer falha
 *  devolve vazio e a aplicação segue a regra da lei, como hoje).
 *  As consultas são as MESMAS da Central do Monitoramento
 *  (vendas projetadas, marcações confirmadas, configuração de
 *  corretores + os JIDs dele pelas mensagens deMim). */
async function carregarEvidenciasDivergencia(
  supabase: any,
  userId: string,
  emp: { id: string },
  nomeEmpreendimento: string,
  abertas: any[]
): Promise<EvidenciasDivergencia> {
  try {
    const [vendasRes, confRes, cfgRes, minhasRes] = await Promise.all([
      supabase
        .from("vendas")
        .select("id, empreendimentoId:data->>empreendimentoId, quadra:data->>quadra, lote:data->>numeroLote, vendedor:data->>vendedor, status:data->>status, data:data->>dataVenda")
        .limit(10000),
      supabase
        .from("mon_marcacoes")
        .select("quadra, lote, corretor_nome, corretor_jid, ocorrida_em")
        .eq("user_id", userId)
        .eq("empreendimento_id", nomeEmpreendimento)
        .eq("estado", "confirmada")
        .order("ocorrida_em", { ascending: true })
        .limit(5000),
      supabase.from("app_config").select("data").eq("user_id", "shared").maybeSingle(),
      supabase
        .from("mon_mensagens")
        .select("remetente_jid")
        .eq("user_id", userId)
        .eq("resultado->>deMim", "true")
        .like("grupo_jid", "%@g.us")
        .order("recebida_em", { ascending: false })
        .limit(100),
    ]);
    if (vendasRes.error) throw new Error(vendasRes.error.message || String(vendasRes.error));
    if (confRes.error) throw new Error(confRes.error.message || String(confRes.error));
    const vendas = ((vendasRes.data || []) as any[]).filter(
      (v) => String(v.empreendimentoId ?? "") === String(emp.id)
    );
    const confirmadas = (confRes.data || []) as any[];
    const cfg = (cfgRes as any)?.data?.data;
    const config = comODono(
      normalizarCorretores(cfg?.monitorCorretores),
      [
        ...(abertas || []).map((m: any) => ({ nome: m.corretor_nome || "", jid: m.corretor_jid })),
        ...confirmadas.map((m: any) => ({ nome: m.corretor_nome || "", jid: m.corretor_jid })),
        ...vendas.map((v: any) => ({ nome: v.vendedor || "" })),
      ],
      [...new Set(((minhasRes.data || []) as any[]).map((m) => m.remetente_jid).filter((j) => /@lid$/.test(j || "")))] as string[]
    );
    const { lista, achar } = identificarCorretores(
      [
        ...confirmadas.map((m: any) => ({ nome: m.corretor_nome || "", jid: m.corretor_jid })),
        ...(abertas || []).map((m: any) => ({ nome: m.corretor_nome || "", jid: m.corretor_jid })),
        ...vendas.map((v: any) => ({ nome: v.vendedor || "" })),
      ],
      config
    );
    const corDoNome = (nome: string): string | null => {
      const id = achar(nome);
      const entrada = lista.find((c) => c.id === id);
      // A do dono chega como COR_DO_DONO e a exibição traduz pra
      // PRETO aqui; nome fora da lista fica sem cor (null).
      return corDeExibicaoDoCorretor(entrada?.cor);
    };
    return montarEvidenciasDivergencia({ vendas, confirmadas, corDoNome });
  } catch {
    return { porChave: new Map() };
  }
}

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
 * CÓPIA DE SEGURANÇA pré-aplicação (PURO): o estado do cadastro
 * que uma aplicação de mapa pode mudar — status de cada bolinha
 * (o ponto inteiro, MENOS o histórico dele: trilha de auditoria
 * que só cresce e não é estado) e as fichas (lotesInfo). Vai pro
 * detalhe de uma linha de mon_historico (ação "backup_pre_mapa")
 * ANTES da gravação com a trava: se a aplicação precisar ser
 * desfeita, o estado anterior está lá, lote a lote.
 */
export function montarBackupDoCadastro(
  data: any,
  mapaMensagemId: string,
  agoraISO: string
): Record<string, any> {
  const pontos = Array.isArray(data?.mapaPontos) ? data.mapaPontos : [];
  return {
    mapaMensagemId,
    geradoEm: agoraISO,
    mapaPontos: pontos.map((p: any) => {
      if (!p || typeof p !== "object") return p;
      const { historico, ...resto } = p;
      return resto;
    }),
    lotesInfo:
      data?.lotesInfo && typeof data.lotesInfo === "object"
        ? { ...data.lotesInfo }
        : {},
  };
}

/** Registra a leitura INCERTA (leu, mas tem marcação aberta sem
 *  leitura segura do lote): NADA é aplicado e a versão fica
 *  pendente, sinalizada em mon_mapas_versoes.leitura e no
 *  documento da mensagem (pendenteConferencia — a derivação não
 *  copia essa chave pra leitura, então ela é gravada nos dois
 *  lugares à mão, como o erroLeitura) + mon_historico
 *  ("leitura_incerta"). Não é erro de leitura: um erroLeitura
 *  antigo sai, pra não mentir que a leitura falhou. Best-effort
 *  por dentro, como o registro de falha. */
async function registrarLeituraIncerta(
  supabase: any,
  userId: string,
  linhaId: string,
  incertos: number,
  agoraISO: string,
  doc?: any
): Promise<void> {
  const motivo = `${incertos} lote(s) de marcações abertas sem leitura segura`;
  const carimbo = { incertos, motivo, em: agoraISO };
  try {
    const atual = await lerLeituraVersao(supabase, linhaId);
    const leituraNova: Record<string, any> = {
      ...atual,
      pendenteConferencia: carimbo,
      tentadoEm: agoraISO,
      leitorVersao: VERSAO_LEITOR_MAPA,
    };
    delete leituraNova.erroLeitura;
    await supabase
      .from("mon_mapas_versoes")
      .update({ leitura: leituraNova })
      .eq("id", linhaId);
  } catch {
    /* best-effort */
  }
  if (doc && typeof doc === "object") {
    try {
      const docNovo: Record<string, any> = {
        ...doc,
        pendenteConferencia: carimbo,
        tentadoEm: agoraISO,
        leitorVersao: VERSAO_LEITOR_MAPA,
      };
      delete docNovo.erroLeitura;
      await supabase
        .from("mon_mensagens")
        .update({ documento: docNovo })
        .eq("id", linhaId);
    } catch {
      /* best-effort */
    }
  }
  await gravarHistorico(supabase, {
    id: `hist:mapa_versao:${linhaId}:leitura_incerta:${agoraISO}`,
    user_id: userId,
    entidade: "mapa_versao",
    entidade_id: linhaId,
    acao: "leitura_incerta",
    detalhe: { incertos, motivo },
    ator: "mapa_servidor",
    created_at: agoraISO,
  });
}

/**
 * VIGÊNCIA (27/12/2026): depois que ESTA versão foi aplicada, as
 * OUTRAS versões do mesmo empreendimento que ainda estavam
 * vigentes (aguardando_aprovacao ou oficial) viram "substituida"
 * em mon_mapas_versoes — só a mais nova fica vigente e a fila
 * não acumula versão ativa do mesmo empreendimento. O documento
 * de cada versão substituída acompanha (status "substituido",
 * como a regra do mapa mais novo já fazia pros pendentes — os
 * PROCESSADOS escapavam dela, porque a regra só olhava
 * "pendente"), pra Fila de PDFs e pros mapas vigentes lerem o
 * mesmo estado. Best-effort: devolve quantas substituiu.
 *
 * INVARIANTE (pergunta do Rafael, 27/12/2026): a versão MAIS
 * NOVA de cada empreendimento é a vigente POR DEFINIÇÃO — ela
 * jamais é substituída (nem aqui) e, se estiver marcada
 * "substituida" sem nenhuma mais nova por cima (anomalia
 * encontrada em 5 empreendimentos), a aplicação seguinte a
 * RESTAURA (restaurarVigenteSubstituida abaixo).
 */
export interface VersaoResumoVigencia {
  id: string;
  status: string;
  created_at?: string | null;
}

function compararVersoes(a: VersaoResumoVigencia, b: VersaoResumoVigencia): number {
  const ca = String(a.created_at || "");
  const cb = String(b.created_at || "");
  if (ca !== cb) return ca < cb ? -1 : 1;
  const ia = String(a.id);
  const ib = String(b.id);
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

/** Puro: qual versão DEVE ser a vigente do empreendimento — a
 *  mais nova que não foi rejeitada (rejeição é decisão do admin
 *  e continua valendo). Null se não há nenhuma utilizável. */
export function versaoQueDeveSerVigente(
  versoes: VersaoResumoVigencia[]
): VersaoResumoVigencia | null {
  const ordenadas = [...versoes].sort(compararVersoes);
  for (let i = ordenadas.length - 1; i >= 0; i--) {
    if (ordenadas[i].status !== "rejeitada") return ordenadas[i];
  }
  return null;
}

/** Puro: a anomalia — a versão que deve ser vigente está marcada
 *  "substituida" sem nenhuma mais nova por cima. Devolve ela
 *  (pra restaurar) ou null. */
export function versaoSubstituidaParaRestaurar(
  versoes: VersaoResumoVigencia[]
): VersaoResumoVigencia | null {
  const vigente = versaoQueDeveSerVigente(versoes);
  return vigente && vigente.status === "substituida" ? vigente : null;
}

/** Puro: plano da RETENÇÃO (decisão do Rafael, 27/12/2026) —
 *  por empreendimento ficam só a versão MAIS NOVA + 1 BACKUP
 *  (a imediatamente anterior a ela); todas as mais antigas são
 *  apagadas. A versão protegida (a que acabou de aplicar) nunca
 *  entra na lista de apagar. */
export function planoDeRetencao(
  versoes: VersaoResumoVigencia[],
  protegidaId?: string
): { manter: string[]; apagar: string[] } {
  const ordenadas = [...versoes].sort((a, b) => compararVersoes(b, a));
  const manter = new Set<string>();
  if (ordenadas[0]) manter.add(String(ordenadas[0].id));
  if (ordenadas[1]) manter.add(String(ordenadas[1].id));
  if (protegidaId) manter.add(protegidaId);
  return {
    manter: ordenadas.filter((v) => manter.has(String(v.id))).map((v) => String(v.id)),
    apagar: ordenadas.filter((v) => !manter.has(String(v.id))).map((v) => String(v.id)),
  };
}

async function listarVersoesDoEmpreendimento(
  supabase: any,
  userId: string,
  empreendimento: string
): Promise<any[]> {
  const { data } = await supabase
    .from("mon_mapas_versoes")
    .select("id, status, created_at, leitura")
    .eq("user_id", userId)
    .eq("empreendimento_id", empreendimento);
  return Array.isArray(data) ? data : [];
}

async function substituirVersoesAnteriores(
  supabase: any,
  userId: string,
  empreendimento: string,
  linhaId: string,
  nomeArquivoNovo: string | null,
  agoraISO: string
): Promise<number> {
  let substituidas = 0;
  try {
    const todas = await listarVersoesDoEmpreendimento(supabase, userId, empreendimento);
    const vigente = versaoQueDeveSerVigente(todas);
    const anteriores = todas.filter(
      (v: any) =>
        v.id !== linhaId &&
        (v.status === "aguardando_aprovacao" || v.status === "oficial") &&
        // A MAIS NOVA nunca é substituída: ela é a vigente por
        // definição, mesmo quando quem aplicou foi uma mais antiga.
        !(vigente && v.id === vigente.id)
    );
    for (const ant of anteriores) {
      try {
        const { error } = await supabase
          .from("mon_mapas_versoes")
          .update({ status: "substituida" })
          .eq("id", ant.id);
        if (error) continue;
        substituidas++;
        const { data: msg } = await supabase
          .from("mon_mensagens")
          .select("documento")
          .eq("id", ant.id)
          .maybeSingle();
        const docAnt: any = msg?.documento;
        if (
          docAnt &&
          typeof docAnt === "object" &&
          docAnt.status !== "substituido"
        ) {
          await supabase
            .from("mon_mensagens")
            .update({
              documento: {
                ...docAnt,
                status: "substituido",
                substituidoEm: agoraISO,
                substituidoPor: nomeArquivoNovo,
              },
            })
            .eq("id", ant.id);
        }
        await gravarHistorico(supabase, {
          id: `hist:mapa_versao:${ant.id}:substituida:${linhaId}`,
          user_id: userId,
          entidade: "mapa_versao",
          entidade_id: ant.id,
          acao: "substituida",
          detalhe: { substituidaPor: linhaId },
          ator: "mapa_servidor",
          created_at: agoraISO,
        });
      } catch {
        /* best-effort por versão */
      }
    }
  } catch {
    /* best-effort */
  }
  return substituidas;
}

/**
 * SANEAMENTO DA VIGÊNCIA (27/12/2026): se a versão mais nova do
 * empreendimento está marcada "substituida" sem nenhuma mais
 * nova por cima (a anomalia dos 5 empreendimentos — Flor de
 * Lótus, Mararu Ville, Mararu Ville 2, Rosa dos Ventos, Tapajós
 * I), ela volta a ser vigente: "oficial" se já tinha sido
 * aplicada/processada, senão "aguardando_aprovacao"; o documento
 * acompanha (sai de "substituido" pra "processado"/"pendente",
 * sem os carimbos da substituição). Roda dentro do fluxo de
 * aplicação — é o fluxo novo que devolve a vigente a esses
 * empreendimentos, sem tocar no banco por fora. Best-effort:
 * devolve true se restaurou.
 */
async function restaurarVigenteSubstituida(
  supabase: any,
  userId: string,
  empreendimento: string,
  linhaAplicadaId: string,
  agoraISO: string
): Promise<boolean> {
  try {
    const versoes = await listarVersoesDoEmpreendimento(supabase, userId, empreendimento);
    const alvo = versaoSubstituidaParaRestaurar(versoes);
    if (!alvo || alvo.id === linhaAplicadaId) return false;
    const leituraAlvo =
      alvo.leitura && typeof alvo.leitura === "object" ? alvo.leitura : {};
    const novoStatus =
      leituraAlvo.aplicadoEm || leituraAlvo.processadoEm
        ? "oficial"
        : "aguardando_aprovacao";
    const { error } = await supabase
      .from("mon_mapas_versoes")
      .update({
        status: novoStatus,
        leitura: { ...leituraAlvo, vigenteRestauradaEm: agoraISO },
      })
      .eq("id", alvo.id);
    if (error) return false;
    const { data: msg } = await supabase
      .from("mon_mensagens")
      .select("documento")
      .eq("id", alvo.id)
      .maybeSingle();
    const docAnt: any = msg?.documento;
    if (docAnt && typeof docAnt === "object" && docAnt.status === "substituido") {
      const novoDoc: Record<string, any> = {
        ...docAnt,
        status: docAnt.processadoEm ? "processado" : "pendente",
      };
      delete novoDoc.substituidoEm;
      delete novoDoc.substituidoPor;
      await supabase
        .from("mon_mensagens")
        .update({ documento: novoDoc })
        .eq("id", alvo.id);
    }
    await gravarHistorico(supabase, {
      id: `hist:mapa_versao:${alvo.id}:vigente_restaurada:${linhaAplicadaId}`,
      user_id: userId,
      entidade: "mapa_versao",
      entidade_id: alvo.id,
      acao: "vigente_restaurada",
      detalhe: { restauradaNaAplicacaoDe: linhaAplicadaId, novoStatus },
      ator: "mapa_servidor",
      created_at: agoraISO,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * RETENÇÃO DE MAPAS (decisão do Rafael, 27/12/2026): por
 * empreendimento ficam só a versão MAIS NOVA (vigente) + 1
 * BACKUP (a imediatamente anterior). Cada versão mais antiga
 * que essas duas é APAGADA de verdade: a linha em
 * mon_mapas_versoes e o arquivo PDF no bucket privado
 * monitoramento-pdfs. Antes de apagar, fica o registro em
 * mon_historico (versao_apagada_retencao, com a data de
 * recebimento da versão). A cópia de segurança do CADASTRO
 * (backup_pre_mapa) é outra coisa e continua existindo.
 * Best-effort por versão: devolve quantas apagou (linhas/PDFs).
 */
async function aplicarRetencaoDeMapas(
  supabase: any,
  userId: string,
  empreendimento: string,
  linhaProtegidaId: string,
  agoraISO: string
): Promise<{ apagadas: number; pdfsApagados: number }> {
  const resultado = { apagadas: 0, pdfsApagados: 0 };
  try {
    const versoes = await listarVersoesDoEmpreendimento(supabase, userId, empreendimento);
    const plano = planoDeRetencao(versoes, linhaProtegidaId);
    const porId = new Map(versoes.map((v: any) => [String(v.id), v]));
    for (const id of plano.apagar) {
      try {
        const alvo = porId.get(id);
        await gravarHistorico(supabase, {
          id: `hist:mapa_versao:${id}:retencao:${linhaProtegidaId}`,
          user_id: userId,
          entidade: "mapa_versao",
          entidade_id: id,
          acao: "versao_apagada_retencao",
          detalhe: {
            recebidaEm: alvo?.created_at || null,
            retencaoNaAplicacaoDe: linhaProtegidaId,
          },
          ator: "mapa_servidor",
          created_at: agoraISO,
        });
        const { data: msg } = await supabase
          .from("mon_mensagens")
          .select("documento")
          .eq("id", id)
          .maybeSingle();
        const docAnt: any = msg?.documento;
        const bucket =
          typeof docAnt?.bucket === "string" && docAnt.bucket
            ? docAnt.bucket
            : "monitoramento-pdfs";
        const caminho =
          typeof docAnt?.storagePath === "string" ? docAnt.storagePath : "";
        if (caminho) {
          try {
            const remocao = await supabase.storage
              .from(bucket)
              .remove([caminho]);
            if (remocao && !remocao.error) resultado.pdfsApagados++;
          } catch {
            /* PDF já fora do bucket não trava a retenção */
          }
        }
        const { error } = await supabase
          .from("mon_mapas_versoes")
          .delete()
          .eq("id", id);
        if (!error) resultado.apagadas++;
      } catch {
        /* best-effort por versão */
      }
    }
  } catch {
    /* best-effort */
  }
  return resultado;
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

  if (nomeDescartadoComoMapa(doc.nomeArquivo, deps.ignorarTabelaPreco !== false)) {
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
    // LEITURA PARCIAL (28/12/2026): lotes do universo do PDF sem
    // leitura segura (vão pra Revisão, o lote fica como está) e o
    // universo que o PDF representa (pra mudança de desenho só
    // ser calculada em leitura completa).
    let incertosLeitura: string[] = [];
    let quadrasSuspeitas: string[] = [];
    let desenho: DesenhoMudou | null = null;
    let universoLeitura: string[] | null = null;
    if (!deps.renderizar) {
      // Leitor de bolinhas (25/12/2026; parcial desde 28/12/2026):
      // pelo gabarito do empreendimento ou, sem gabarito, pelo
      // encaixe do desenho — nos dois, o certo lê e o duvidoso
      // fica incerto em vez de derrubar o mapa inteiro.
      const foto = await fotoDoPdf(bytes);
      if (!foto) return falhar("o PDF não tem a foto do mapa");
      const bolinhas = acharBolinhas(foto);
      const proporcao = foto.altura / foto.largura;
      const tentativas = gabaritosDoMapa(emp.id).map((g) => lerPeloGabarito(bolinhas, g, proporcao));
      const pontosDoSistema = pontosParaEncaixe(emp.id, pontosBrutos.map((p: any) => ({
        quadra: String(p?.quadra ?? ""),
        lote: String(p?.lote ?? ""),
        // Bolinha que saiu de cima do número: vale o lugar de antes.
        ...(p?.leitura && p.leitura.px === p.xPercent && p.leitura.py === p.yPercent
          ? { x: Number(p.leitura.x) / 100, y: Number(p.leitura.y) / 100 }
          : { x: Number(p?.xPercent) / 100, y: Number(p?.yPercent) / 100 }),
      })));
      let lido = tentativas.length
        ? tentativas.filter((t) => t.ok).sort((a, b) => b.lotes.length - a.lotes.length)[0] || tentativas[0]
        : lerPeloEncaixe(bolinhas, pontosDoSistema, proporcao);
      // MESMO MAPA, OUTRO DESENHO (31/12/2026): a leitura de sempre falhou
      // ou deixou mais de 1 em 10 lotes de fora. Vale a que ler mais.
      const segurosDe = (r: typeof lido) => {
        const presas = new Set(quadrasComNumeracaoSuspeita(r, r.incertos, proporcao));
        return r.ok ? r.lotes.filter((l) => !presas.has(l.quadra)).length : 0;
      };
      if (!lido.ok || segurosDe(lido) < lido.universo.length * 0.9) {
        const nw = Number(emp.data?.mapaImagemNaturalWidth), nh = Number(emp.data?.mapaImagemNaturalHeight);
        const outro = lerPeloDesenho(bolinhas, pontosDoSistema, proporcao, nw > 0 && nh > 0 ? nh / nw : proporcao);
        // TRAVA DAS CORES: vendido não volta a livre em massa. Se muitos
        // vendidos do sistema aparecem livres, o encaixe pegou a quadra
        // errada (loteamento com quadras iguais) e nada é usado.
        const antes = new Map(pontosBrutos.map((p: any) => [chaveLote(p?.quadra, p?.lote), String(p?.status || "")]));
        const vendidos = outro.ok ? outro.lotes.filter((l) => statusEhVermelho(antes.get(chaveLote(l.quadra, l.lote)) as any)) : [];
        const livres = vendidos.filter((l) => !statusEhVermelho(l.cor as any)).length;
        const coresBatem = livres <= Math.max(5, vendidos.length * 0.12);
        if (outro.ok && coresBatem && segurosDe(outro) > segurosDe(lido)) lido = outro;
        else if (!lido.ok && outro.ok && !coresBatem) lido = { ...lido, motivo: `o desenho mudou e as cores não batem: ${livres} lotes vendidos no sistema aparecem livres neste PDF. Nada foi mudado.` };
      }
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
        return falhar(lido.motivo || "não consegui ler o mapa");
      }
      leitura = lido.lotes.map((l) => ({
        chave: chaveLote(l.quadra, l.lote),
        statusFinal: l.cor,
        precisaConferencia: false,
      }));
      incertosLeitura = lido.incertos.map((i) => chaveLote(i.quadra, i.lote));
      universoLeitura = lido.universo;
      desenho = desenhoMudou(lido, proporcao);
      // Lote do SISTEMA fora do universo do gabarito (o encaixe
      // nunca cai aqui: o universo dele é o próprio sistema):
      // se sobrou bolinha sem dono no PDF, o lote ESTÁ no
      // desenho mas o gabarito não o conhece — a bolinha do
      // cadastro está fora do lugar (caso Bela Vista, 28/12/2026)
      // → incerto (Revisão). Se NÃO sobrou bolinha, o lote sumiu
      // do desenho → quem avisa é a mudança de mapa (mudanca).
      const universoSet = new Set(lido.universo);
      const foraDoUniverso = pontosBrutos
        .map((p: any) => chaveLote(p?.quadra, p?.lote))
        .filter((ch: string) => !universoSet.has(ch));
      const bolinhasSemDono = lido.bolinhas - lido.lotes.length;
      if (foraDoUniverso.length && bolinhasSemDono >= foraDoUniverso.length) {
        incertosLeitura = [...new Set([...incertosLeitura, ...foraDoUniverso])];
      }
      // NUMERAÇÃO TROCADA (30/12/2026): a quadra inteira fica como está até
      // alguém conferir; as outras quadras seguem normais.
      quadrasSuspeitas = quadrasComNumeracaoSuspeita(
        lido,
        [...lido.incertos, ...(foraDoUniverso.length && bolinhasSemDono >= foraDoUniverso.length ? foraDoUniverso.map((ch: string) => ({ quadra: ch.split("-")[0] })) : [])],
        proporcao
      );
      if (quadrasSuspeitas.length) {
        const presas = new Set(quadrasSuspeitas), daQuadra = (ch: string) => presas.has(ch.split("-")[0]);
        incertosLeitura = [...new Set([...incertosLeitura, ...leitura.map((l) => l.chave).filter(daQuadra)])];
        leitura = leitura.filter((l) => !daQuadra(l.chave));
      }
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
      // Lote sem cor segura neste caminho também é incerto
      // (Revisão), como no leitor de bolinhas.
      incertosLeitura = leitura
        .filter((l) => l.precisaConferencia)
        .map((l) => l.chave);
    }

    // ── g) reconciliação das marcações abertas ──────────────
    const resumo: typeof RESUMO_VAZIO & Pick<ResumoLeituraMapaServidor, "novosVendidos" | "novosLotes" | "mudanca" | "reservasCaidas" | "revertidos" | "protegidos" | "substituidas" | "vigenteRestaurada" | "retencao" | "parcial" | "desenho"> = {
      ...RESUMO_VAZIO,
      lidos: leitura.length,
    };
    const leituraPorChave = new Map<string, (typeof leitura)[number]>();
    for (const l of leitura) leituraPorChave.set(l.chave, l);

    const semEtapa = nomeEmpreendimento.replace(/\s*[-–(]?\s*\d+\s*[ªºaA]?\s*etapa\)?\s*$/i, "").trim();
    const nomesDaMarca = [...new Set([nomeEmpreendimento, semEtapa].filter(Boolean))];
    const { data: marcacoes, error: erroMarc } = await supabase
      .from("mon_marcacoes")
      .select("*")
      .eq("user_id", userId)
      .in("empreendimento_id", nomesDaMarca)
      .in("estado", ["aguardando_confirmacao", "em_negociacao"]);
    if (erroMarc) throw new Error(erroMarc.message || String(erroMarc));
    // O grupo escreve o nome sem a etapa: marcação de lote que só existe
    // na outra etapa não é deste mapa (30/12/2026).
    const abertas: any[] = (Array.isArray(marcacoes) ? marcacoes : []).filter((m: any) => {
      if (acharPonto(emp!.data, m.quadra, m.lote)) return true;
      const dona = encontrarEmpreendimento(linhasEmp || [], m.empreendimento_id || "", m.texto_original || "", [m]);
      return m.empreendimento_id === nomeEmpreendimento && (!dona || dona.id === emp!.id || !acharPonto(dona.data, m.quadra, m.lote));
    });
    const idsDoRafael = await idsEnviadosPelaConta(supabase, abertas);

    // SELO DE DIVERGÊNCIA (27/12/2026): a prova de venda
    // confirmada de cada lote deste empreendimento — é ela que
    // decide, no laço da lei abaixo, se o azul REVERTE a venda
    // ou se o lote fica vendido com o selo (o escritório errou).
    const evidencias =
      deps.evidencias ??
      (await carregarEvidenciasDivergencia(supabase, userId, emp, nomeEmpreendimento, abertas));

    // ── LEITURA PARCIAL (28/12/2026, reforço do Rafael): o
    // portão da leitura limpa (27/12) bloqueava o mapa INTEIRO
    // quando qualquer lote saía incerto. Agora aplica o que foi
    // lido com certeza e SÓ os lotes duvidosos ficam de fora
    // (Revisão): marcação aberta em lote sem leitura segura não
    // transiciona (o laço abaixo a conta em resumo.incertos) e
    // lote fora da leitura não é tocado pela lei do mapa. O
    // resumo carrega o parcial pra fila avisar com o motivo real.
    let incertosPre = 0;
    for (const m of abertas) {
      const lidaPre = leituraPorChave.get(chaveLote(m.quadra, m.lote));
      if (!lidaPre || lidaPre.precisaConferencia) incertosPre++;
    }
    if (incertosLeitura.length || incertosPre > 0) {
      resumo.parcial = { incertosLeitura, incertosMarcacoes: incertosPre, ...(quadrasSuspeitas.length ? { numeracao: quadrasSuspeitas } : {}) };
    }

    // Cópia de segurança PRÉ-aplicação, montada ANTES de qualquer
    // decisão (o laço abaixo muta o cadastro em memória ao
    // decidir): se a aplicação gravar o cadastro, é ESTE estado
    // — o de antes dela — que vai pro mon_historico.
    const backupPrevio = montarBackupDoCadastro(emp.data, linhaId, agoraISO);

    // Decide tudo sobre o cadastro mais novo, grava com a trava e SÓ
    // depois mexe nas marcações. Outra tela gravou no meio → relê e refaz.
    let transicoes: Array<{
      m: any;
      acao: "confirmada" | "liberada" | "em_negociacao";
      campos: Record<string, any>;
    }> = [];
    let divergentes: string[] = [];
    let reservasCaidas: string[] = [];
    let revertidosMapa: string[] = [];
    let protegidosMapa: string[] = [];
    let gravou = false;
    let backupFeito = false;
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
      reservasCaidas = [];
      revertidosMapa = [];
      protegidosMapa = [];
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
        // A ficha do lote acompanha a bolinha, senão o valor antigo volta depois.
        const fichas: Record<string, any> = (cadastro.data as any)?.lotesInfo || {};
        const alvo = chaveLote(ponto.quadra, ponto.lote);
        for (const k of Object.keys(fichas)) {
          const [q, ...l] = k.split("-");
          if (chaveLote(q, l.join("-")) !== alvo) continue;
          fichas[k] = { ...fichas[k], status: novoStatus === "indisponivel" ? "vendido" : novoStatus };
        }
      };
      // SELO DE DIVERGÊNCIA (27/12/2026): o status NÃO muda —
      // só a marca na bolinha + o histórico. O mesmo mapa
      // reprocessado não duplica a marca nem o histórico.
      const marcarDivergencia = (ponto: any, ev: EvidenciaVendaConfirmada) => {
        const atual = ponto.divergencia;
        if (
          atual?.tipo === "mapa_azul_venda_confirmada" &&
          atual?.mapaMensagemId === linhaId
        ) {
          return;
        }
        ponto.divergencia = {
          tipo: "mapa_azul_venda_confirmada",
          corretor: ev.corretor ?? null,
          cor: ev.cor ?? null,
          fonte: ev.fonte,
          ...(ev.vendaId ? { vendaId: ev.vendaId } : {}),
          mapaChegouEm: mapaRecebidoEm,
          mapaMensagemId: linhaId,
        };
        ponto.atualizadoEm = agoraISO;
        if (!Array.isArray(ponto.historico)) ponto.historico = [];
        ponto.historico.push({
          tipo: "divergencia_mapa_azul",
          usuario: "Monitoramento (mapa do grupo)",
          data: mapaRecebidoEm,
          corretor: ev.corretor ?? null,
          fonte: ev.fonte,
          mapaMensagemId: linhaId,
        });
        bolinhaMudou = true;
      };
      // O mapa seguinte leu VERMELHO: confirmou a venda — a
      // marca sai e a bolinha volta a ser um vendido comum.
      const limparDivergencia = (ponto: any) => {
        if (!ponto.divergencia) return;
        delete ponto.divergencia;
        ponto.atualizadoEm = agoraISO;
        if (!Array.isArray(ponto.historico)) ponto.historico = [];
        ponto.historico.push({
          tipo: "divergencia_resolvida",
          motivo: "mapa_vermelho_confirmou",
          usuario: "Monitoramento (mapa do grupo)",
          data: mapaRecebidoEm,
          mapaMensagemId: linhaId,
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
            // Reserva dele não vence (31/12/2026): o azul não a derruba.
            const segura = acharPonto(cadastro.data, m.quadra, m.lote);
            if (segura && ["dele", "cliente"].includes(classificarPontoCliente(segura, agoraMs))) continue;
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
              !reservaDoPainel(ponto) &&
              !outraAtiva
            ) {
              mudarBolinha(ponto, "disponivel", { motivo: "reserva_liberada_mapa" });
            }
          }
        }
      }

      // O MAPA É A LEI (27/12/2026): cada lote LIDO tem o status
      // substituído pelo status do mapa — vermelho → vendido,
      // azul → disponível — e a base do cadastro (mapaImagemUrl/
      // mapaPdfUrl, o desenho) NUNCA é tocada: só a camada de
      // status muda. Lote fora da leitura (ou sem leitura
      // segura) não é tocado. O que mudou no cadastro DEPOIS que
      // o mapa chegou vale mais que ele.
      for (const l of leitura) {
        if (l.precisaConferencia) continue;
        const [q, lt] = l.chave.split("-");
        const ponto = acharPonto(cadastro.data, q, lt);
        if (!ponto) continue;
        const s = statusNormalizado(ponto.status) || "disponivel";
        const mexidoDepois = new Date(ponto.atualizadoEm || 0).getTime() > mapaEmMs;
        if (mexidoDepois) continue;
        // Marca órfã: o lote já está livre (a venda caiu por
        // outro caminho) — o selo não faz mais sentido nele.
        if (ponto.divergencia && s === "disponivel") {
          limparDivergencia(ponto);
        }
        if (statusEhVermelho(l.statusFinal)) {
          // SELO DE DIVERGÊNCIA: o vermelho CONFIRMA a venda
          // que o mapa anterior tinha lido azul — a marca sai.
          if (ponto.divergencia && (s === "vendido" || s === "indisponivel")) {
            limparDivergencia(ponto);
          }
          if (s === "disponivel") {
            mudarBolinha(ponto, "vendido", {
              origem: "monitoramento_mapa",
              mapaMensagemId: linhaId,
            });
            resumo.novosVendidos = (resumo.novosVendidos || 0) + 1;
            resumo.novosLotes!.push(l.chave);
          } else if (
            s === "reservado" &&
            !abertas.some((m: any) => chaveLote(m.quadra, m.lote) === l.chave)
          ) {
            // VERMELHO MATA A RESERVA (27/12/2026): qualquer
            // reserva sem marcação aberta cai no mesmo ato —
            // vencida ou no prazo, guardada no Mapa de reservas
            // ou com contrato. Com marcação aberta, quem decide
            // é o laço de reconciliação acima.
            mudarBolinha(ponto, "vendido", {
              origem: "monitoramento_mapa",
              mapaMensagemId: linhaId,
              motivo: "reserva_caiu_mapa_vermelho",
            });
            resumo.novosVendidos = (resumo.novosVendidos || 0) + 1;
            resumo.novosLotes!.push(l.chave);
            reservasCaidas.push(l.chave);
          }
        } else if (
          l.statusFinal === "disponivel" &&
          (s === "vendido" || s === "indisponivel")
        ) {
          // SELO DE DIVERGÊNCIA (27/12/2026): com venda
          // CONFIRMADA, o azul NÃO reverte — quem errou foi o
          // escritório. O lote fica vendido, a bolinha ganha a
          // marca e ele enxerga na aba Empreendimentos (azul
          // com borda vermelha e o selo "?" na cor de quem
          // vendeu). Sem venda confirmada, vale a lei abaixo.
          // (Desde 29/12/2026 esse "não reverte" é a chave
          // "Vendido nunca volta a livre sozinho": desligada,
          // o azul reverte até a venda confirmada.)
          const confirmada = vendaConfirmadaDoLote(ponto, evidencias);
          // A guarda é a chave "Vendido nunca volta a livre
          // sozinho" (29/12/2026): DESLIGADA, o azul reverte
          // também a venda confirmada — sem afrouxar mais nada
          // (o alerta de divergência abaixo continua valendo).
          if (confirmada && deps.vendidoNuncaVolta !== false) {
            marcarDivergencia(ponto, confirmada);
            protegidosMapa.push(l.chave);
          } else {
            // AZUL DEVOLVE (27/12/2026): vendido por outro caminho
            // e livre no mapa novo volta a disponível. O alerta de
            // divergência continua, pra ele enxergar o que voltou.
            // (Reservado lido azul NÃO muda aqui: o azul da reserva
            // é do ciclo de vida dela, no laço acima.)
            // Chave desligada num lote que já tinha o selo: o selo
            // sai junto — selo em lote livre é marca órfã.
            if (confirmada && ponto.divergencia) limparDivergencia(ponto);
            mudarBolinha(ponto, "disponivel", {
              origem: "monitoramento_mapa",
              mapaMensagemId: linhaId,
              motivo: "mapa_azul_reverteu_venda",
            });
            divergentes.push(l.chave);
            revertidosMapa.push(l.chave);
          }
        }
      }

      if (!bolinhaMudou) {
        gravou = true;
        break;
      }
      // CÓPIA DE SEGURANÇA (27/12/2026): antes da PRIMEIRA
      // gravação desta aplicação, o estado atual do cadastro
      // fica guardado em mon_historico (recuperável). O id é
      // determinístico por mapa e a escrita é ignoreDuplicates:
      // retentativa por conflito de versão não duplica nem troca
      // a cópia — vale a de antes da aplicação.
      if (!backupFeito) {
        backupFeito = true;
        await gravarHistorico(supabase, {
          id: `hist:empreendimento:${cadastro.id}:backup:${linhaId}`,
          user_id: userId,
          entidade: "empreendimento",
          entidade_id: cadastro.id,
          acao: "backup_pre_mapa",
          detalhe: {
            empreendimento: nomeEmpreendimento,
            ...backupPrevio,
          },
          ator: "mapa_servidor",
          created_at: agoraISO,
        });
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
    resumo.reservasCaidas = reservasCaidas;
    resumo.revertidos = revertidosMapa;
    resumo.protegidos = protegidosMapa;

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
          resumo: `${divergentes.length} lote(s) vendidos no sistema aparecem livres no PDF e voltaram a disponível (o mapa é a lei): ${divergentes.join(", ")}.`,
          evidencias: { mapaMensagemId: linhaId, lotes: divergentes },
          estado: "pendente",
          created_at: mapaRecebidoEm,
        },
        { onConflict: "id", ignoreDuplicates: true }
      );
    }

    if (desenho) resumo.desenho = desenho;
    if (!deps.renderizar) {
      // Mudança de desenho só em leitura COMPLETA: na parcial, o
      // lote sem leitura segura apareceria como "saiu do mapa"
      // sem ter saído — quem avisa dele é o parcial (Revisão).
      resumo.mudanca = incertosLeitura.length
        ? null
        : mudancaDoMapa(
            (emp.data.mapaPontos as any[]).map((p) => chaveLote(p?.quadra, p?.lote)),
            universoLeitura ?? leitura.map((l) => l.chave)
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
    delete docSucesso.pendenteConferencia;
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
    delete leituraSucesso.pendenteConferencia;
    // APLICAÇÃO AUTOMÁTICA (27/12/2026): leitura limpa aplicada
    // = a versão fica VIGENTE ("oficial" — o vocabulário que a
    // tabela sempre teve e que a derivação protege de
    // sobrescrita), com o carimbo de quando aplicou.
    leituraSucesso.aplicadoEm = agoraISO;
    const { error: erroVersao } = await supabase
      .from("mon_mapas_versoes")
      .update({ status: "oficial", leitura: leituraSucesso })
      .eq("id", linhaId);
    if (erroVersao) throw new Error(erroVersao.message || String(erroVersao));
    // SÓ O ÚLTIMO MAPA VIGENTE: aplicadas esta, as versões
    // anteriores do mesmo empreendimento viram "substituída".
    resumo.substituidas = await substituirVersoesAnteriores(
      supabase,
      userId,
      nomeEmpreendimento,
      linhaId,
      typeof doc.nomeArquivo === "string" ? doc.nomeArquivo : null,
      agoraISO
    );
    // A MAIS NOVA É A VIGENTE POR DEFINIÇÃO: se a mais nova do
    // empreendimento estava "substituída" sem nada por cima
    // (anomalia), esta aplicação a restaura.
    resumo.vigenteRestaurada = await restaurarVigenteSubstituida(
      supabase,
      userId,
      nomeEmpreendimento,
      linhaId,
      agoraISO
    );
    // RETENÇÃO: daqui pra frente, por empreendimento ficam só
    // a mais nova + 1 backup; as mais antigas são apagadas
    // (linha + PDF), com registro no histórico.
    resumo.retencao = await aplicarRetencaoDeMapas(
      supabase,
      userId,
      nomeEmpreendimento,
      linhaId,
      agoraISO
    );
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
