// ─────────────────────────────────────────────────────────────────────────────
// Testes da LEITURA DE MAPAS NO SERVIDOR (rodada do mecanismo do
// Monitoramento, 23/12/2026): retângulo da imagem principal,
// renderização real com pdfjs+canvas e o processador de versões
// (confirma venda / em negociação / libera reserva / divergente /
// substituído / replay) com um Supabase FALSO em memória.
//
// Rodar: ./node_modules/.bin/tsx server/mapaLeituraServidor.test.ts
//
// Fixtures inspiradas no dia real (23/12/2026): venda do Rafael
// Q40 L9 marcada 14:32 no Paes de Carvalho; mapa "Mapa de Lotes"
// A4 paisagem com a imagem em [841.89,0,0,385.18,0,72.45].
// ─────────────────────────────────────────────────────────────────────────────

import { createRequire } from "node:module";

import {
  retanguloDaImagemPrincipal,
  renderizarMapaPdfServidor,
  comporAmostradorDoMapa,
  processarMapaVersaoServidor,
} from "./mapaLeituraServidor.js";
import { lerMapa } from "../src/monitoramento/leitorMapa.js";
import {
  perfilLegendaPara,
  legendaDoPerfil,
} from "../src/monitoramento/calibracaoMapa.js";

const require = createRequire(import.meta.url);

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function skip(nome: string, motivo: string) {
  console.log(`SKIP  ${nome} — ${motivo}`);
}
const perto = (a: number, b: number, tol = 0.001) => Math.abs(a - b) <= tol;

// ── Supabase falso (select/insert/upsert/update/eq/in/neq/
//    maybeSingle + storage.from(bucket).download) ────────────
type Tabela = Map<string, any>;
function criarSupabaseFalso() {
  const tabelas: Record<string, Tabela> = {
    mon_mensagens: new Map(),
    mon_marcacoes: new Map(),
    mon_mapas_versoes: new Map(),
    mon_historico: new Map(),
    empreendimentos: new Map(),
  };
  const arquivos = new Map<string, Uint8Array>();
  const updates: Record<string, number> = {};
  function consulta(tabela: string) {
    const filtros: Array<(r: any) => boolean> = [];
    let modo: "select" | "insert" | "upsert" | "update" = "select";
    let payload: any = null;
    let opcoes: any = null;
    const executar = () => {
      const tab = tabelas[tabela];
      if (modo === "upsert" || modo === "insert") {
        const linhas = Array.isArray(payload) ? payload : [payload];
        for (const l of linhas) {
          if (tab.has(l.id) && (opcoes?.ignoreDuplicates || modo === "insert")) {
            if (modo === "insert") continue;
            if (opcoes?.ignoreDuplicates) continue;
          }
          tab.set(l.id, { ...(tab.get(l.id) || {}), ...l });
        }
        return { data: null, error: null };
      }
      if (modo === "update") {
        updates[tabela] = (updates[tabela] || 0) + 1;
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) tab.set(id, { ...r, ...payload });
        }
        return { data: null, error: null };
      }
      const linhas = [...tab.values()].filter((r) =>
        filtros.every((f) => f(r))
      );
      return { data: linhas, error: null };
    };
    const builder: any = {
      select: () => builder,
      insert: (l: any) => {
        modo = "insert";
        payload = l;
        return builder;
      },
      upsert: (l: any, o: any) => {
        modo = "upsert";
        payload = l;
        opcoes = o;
        return builder;
      },
      update: (p: any) => {
        modo = "update";
        payload = p;
        return builder;
      },
      eq: (c: string, v: any) => {
        filtros.push((r) => r[c] === v);
        return builder;
      },
      neq: (c: string, v: any) => {
        filtros.push((r) => r[c] !== v);
        return builder;
      },
      in: (c: string, vs: any[]) => {
        filtros.push((r) => vs.includes(r[c]));
        return builder;
      },
      maybeSingle: async () => {
        const { data } = executar();
        return { data: (data as any[])[0] ?? null, error: null };
      },
      then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
    };
    return builder;
  }
  return {
    tabelas,
    arquivos,
    updates,
    from: (t: string) => consulta(t),
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const bytes = arquivos.get(`${bucket}/${path}`);
          if (!bytes) {
            return { data: null, error: { message: "objeto não encontrado" } };
          }
          return {
            data: {
              arrayBuffer: async () =>
                bytes.buffer.slice(
                  bytes.byteOffset,
                  bytes.byteOffset + bytes.byteLength
                ),
            },
            error: null,
          };
        },
      }),
    },
  };
}

// ── Fixtures ────────────────────────────────────────────────
const USER = "00000000-0000-0000-0000-000000000001";
const VERMELHO = { r: 220, g: 38, b: 38 };
const VERDE = { r: 34, g: 197, b: 94 };
const CINZA = { r: 128, g: 128, b: 128 };

function cadastroPaes() {
  return {
    id: "emp-paes",
    data: {
      nome: "PAES DE CARVALHO",
      mapaPontos: [
        { quadra: "40", lote: "9", status: "reservado", xPercent: 20, yPercent: 30, historico: [] as any[] },
        { quadra: "40", lote: "10", status: "reservado", xPercent: 40, yPercent: 30, historico: [] as any[] },
        { quadra: "40", lote: "11", status: "reservado", xPercent: 60, yPercent: 30, historico: [] as any[] },
        { quadra: "40", lote: "12", status: "disponivel", xPercent: 80, yPercent: 30, historico: [] as any[] },
      ],
    },
  };
}

function semearMapa(
  fake: ReturnType<typeof criarSupabaseFalso>,
  opts: { id: string; recebida: string; statusDoc?: string }
) {
  const { id, recebida } = opts;
  fake.tabelas.mon_mensagens.set(id, {
    id,
    user_id: USER,
    grupo_jid: "120363@g.us",
    mensagem_id: id.split(":").pop(),
    remetente_nome: "Corretor do grupo",
    texto_original: "",
    tipo_midia: "documento",
    recebida_em: recebida,
    resultado: { tipo: "documento_mapa" },
    documento: {
      empreendimento: "PAES DE CARVALHO",
      nomeArquivo: "Mapa de Lotes.pdf",
      bucket: "monitoramento-pdfs",
      storagePath: `grupo/${id}/mapa.pdf`,
      arquivoSalvo: true,
      status: opts.statusDoc || "pendente",
      mimeType: "application/pdf",
    },
  });
  fake.tabelas.mon_mapas_versoes.set(id, {
    id,
    user_id: USER,
    empreendimento_id: "PAES DE CARVALHO",
    arquivo_nome: "Mapa de Lotes.pdf",
    arquivo_url: `monitoramento-pdfs/grupo/${id}/mapa.pdf`,
    status: "aguardando_aprovacao",
    leitura: {},
    created_at: recebida,
  });
  fake.arquivos.set(
    `monitoramento-pdfs/grupo/${id}/mapa.pdf`,
    new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
  );
}

function semearMarcacao(
  fake: ReturnType<typeof criarSupabaseFalso>,
  m: Record<string, any>
) {
  fake.tabelas.mon_marcacoes.set(m.id, {
    user_id: USER,
    mensagem_id: m.id,
    empreendimento_id: "PAES DE CARVALHO",
    estado: "aguardando_confirmacao",
    confirmada_em: null,
    expira_em: null,
    data: {},
    ...m,
  });
}

/** Renderização falsa: pinta cada ponto com a cor pedida
 *  (retângulo = página inteira, composição identidade). */
function renderizarFalso(pontos: any[], cores: Record<string, any>) {
  return async (_bytes: Uint8Array) => ({
    amostrar: (x: number, y: number) => {
      for (const p of pontos) {
        if (Math.abs(x - p.xPercent) < 3 && Math.abs(y - p.yPercent) < 3) {
          return cores[`${p.quadra}-${p.lote}`] ?? VERDE;
        }
      }
      return { r: 255, g: 255, b: 255 };
    },
    largura: 1000,
    altura: 700,
    retangulo: { x0: 0, y0: 0, x1: 1, y1: 1 },
  });
}

function pontoDo(fake: any, quadra: string, lote: string) {
  return fake.tabelas.empreendimentos
    .get("emp-paes")
    .data.mapaPontos.find((p: any) => p.quadra === quadra && p.lote === lote);
}

// ══ 1) Retângulo da imagem principal (puro) ═════════════════
{
  // Operadores do PDF real de 23/12: save, transform com a CTM
  // [841.89, 0, 0, 385.18, 0, 72.45], paintImageXObject, restore.
  const OPS = { save: 10, restore: 11, transform: 12, paintImageXObject: 85 };
  const ret = retanguloDaImagemPrincipal(
    [OPS.save, OPS.transform, OPS.paintImageXObject, OPS.restore],
    [null, [841.89, 0, 0, 385.18, 0, 72.45], ["img_p0_1"], null],
    OPS,
    841.89,
    595.28
  );
  ok(ret !== null, "1. retângulo achado no PDF real sintético");
  ok(
    ret !== null &&
      perto(ret.x0, 0) &&
      perto(ret.x1, 1) &&
      perto(ret.y0, 0.2312) &&
      perto(ret.y1, 0.8783),
    `1. frações batem (x 0→1, y 0.2312→0.8783): ${JSON.stringify(ret)}`
  );

  const semImagem = retanguloDaImagemPrincipal(
    [OPS.save, OPS.transform, OPS.restore],
    [null, [841.89, 0, 0, 385.18, 0, 72.45], null],
    OPS,
    841.89,
    595.28
  );
  ok(semImagem === null, "1. sem imagem → null");

  // Duas imagens: vale a de MAIOR área (a planta, não um selo).
  const duas = retanguloDaImagemPrincipal(
    [
      OPS.save,
      OPS.transform,
      OPS.paintImageXObject,
      OPS.restore,
      OPS.transform,
      OPS.paintImageXObject,
    ],
    [
      null,
      [100, 0, 0, 100, 0, 0],
      ["selo"],
      null,
      [400, 0, 0, 300, 10, 20],
      ["planta"],
    ],
    OPS,
    841.89,
    595.28
  );
  ok(
    duas !== null && perto(duas.x0, 10 / 841.89, 0.002) && perto(duas.x1, 410 / 841.89, 0.002),
    "1. entre duas imagens, a de maior área vence"
  );

  // Composição bolinha → página.
  const composto = comporAmostradorDoMapa(
    (x, y) => ({ r: Math.round(x), g: Math.round(y), b: 0 }),
    { x0: 0.1, y0: 0.2, x1: 0.6, y1: 0.7 }
  );
  const c = composto(50, 50);
  ok(c.r === 35 && c.g === 45, "1. comporAmostradorDoMapa mapeia % da bolinha → % da página");
}

// ══ 2) Renderização real (pdfjs + canvas) ═══════════════════
// O canvas nativo deste ambiente pode estar quebrado (fill sai
// preto): a sanidade é testada antes e, sem ela, as asserções de
// COR são puladas com aviso — a geometria (operadores) é pura e
// é conferida de qualquer forma.
let canvasSadio = false;
try {
  const { createCanvas } = require("canvas");
  const cv = createCanvas(20, 20);
  const cx = cv.getContext("2d");
  cx.fillStyle = "#dc2626";
  cx.fillRect(0, 0, 20, 20);
  const d = cx.getImageData(10, 10, 1, 1).data;
  canvasSadio = d[0] > 150 && d[1] < 100 && d[2] < 100;
} catch {
  canvasSadio = false;
}
{
  let bytesPdf: Uint8Array | null = null;
  try {
    const { createCanvas } = require("canvas");
    const { jsPDF } = require("jspdf");
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(20);
    doc.text("Mapa de Lotes", 40, 40);
    // A planta: imagem 1200x550 com 4 bolinhas nas posições dos
    // pontos fictícios (vermelho, verde, verde, vermelho).
    const img = createCanvas(1200, 550);
    const ictx = img.getContext("2d");
    ictx.fillStyle = "#eef4ee";
    ictx.fillRect(0, 0, 1200, 550);
    const bolinhas = ["#dc2626", "#22c55e", "#22c55e", "#dc2626"];
    bolinhas.forEach((cor, i) => {
      ictx.fillStyle = cor;
      ictx.beginPath();
      ictx.arc(0.2 * 1200 + i * 0.2 * 1200, 0.3 * 550, 25, 0, Math.PI * 2);
      ictx.fill();
    });
    // Mesmo retângulo do PDF real: yPdf 72.45, altura 385.18
    // (o jsPDF mede y a partir do topo: 595.28 − 72.45 − 385.18).
    doc.addImage(img.toDataURL("image/png"), "PNG", 0, 595.28 - 72.45 - 385.18, 841.89, 385.18);
    bytesPdf = new Uint8Array(doc.output("arraybuffer"));
  } catch (e: any) {
    skip("2. renderização real", `não deu pra montar o PDF sintético: ${e?.message || e}`);
  }

  if (bytesPdf) {
    try {
      const render = await renderizarMapaPdfServidor(bytesPdf);
      ok(render.largura > 0 && render.altura > 0, "2. página renderizada com dimensões");
      ok(
        render.retangulo !== null &&
          perto(render.retangulo.x0, 0, 0.01) &&
          perto(render.retangulo.x1, 1, 0.01) &&
          perto(render.retangulo.y0, 0.2312, 0.01) &&
          perto(render.retangulo.y1, 0.8783, 0.01),
        `2. retângulo da imagem principal via operadores: ${JSON.stringify(render.retangulo)}`
      );
      if (canvasSadio && render.retangulo) {
        const pontos = [20, 40, 60, 80].map((x, i) => ({
          quadra: "1",
          lote: String(i + 1),
          status: "disponivel",
          xPercent: x,
          yPercent: 30,
        }));
        const leitura = lerMapa(
          comporAmostradorDoMapa(render.amostrar, render.retangulo),
          pontos,
          legendaDoPerfil(perfilLegendaPara("PAES DE CARVALHO")),
          { larguraImagemPx: render.largura, alturaImagemPx: render.altura }
        );
        ok(
          leitura.map((l) => l.statusFinal).join(",") ===
            "vendido,disponivel,disponivel,vendido",
          `2. lerMapa sobre a renderização lê as 4 bolinhas: ${leitura.map((l) => l.statusFinal).join(",")}`
        );
      } else if (!canvasSadio) {
        skip(
          "2. cores das bolinhas na renderização real",
          "canvas nativo deste ambiente não rasteriza (fill sai preto) — pdfjs/canvas estão instalados, mas o build nativo está quebrado nesta VM"
        );
      }
    } catch (e: any) {
      if (canvasSadio) {
        ok(false, `2. renderização real lançou: ${e?.message || e}`);
      } else {
        skip("2. renderização real", `pdfjs/canvas indisponível de fato: ${e?.message || e}`);
      }
    }
  }
}

// ══ 3) Venda confirmada por mapa do dia seguinte ═══════════
{
  // 01/01/2027: PDF que ficou no WhatsApp é lido com os bytes na mão.
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:SEMARQUIVO";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-24T15:00:00.000Z" });
  const linha = fake.tabelas.mon_mensagens.get(MAPA);
  linha.documento = { ...linha.documento, arquivoSalvo: false, storagePath: undefined, noWhatsapp: true };
  const deps = { agora: () => new Date("2026-12-24T16:00:00.000Z"), renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }) };
  const sem = await processarMapaVersaoServidor(fake, USER, MAPA, deps);
  ok(!sem.ok && /não foi salvo/.test(sem.motivo || ""), "sem arquivo e sem bytes, não lê");
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, { ...deps, bytes: new Uint8Array([1]) });
  const doc = fake.tabelas.mon_mensagens.get(MAPA).documento;
  ok(r.ok && pontoDo(fake, "40", "9").status === "vendido", `com os bytes do WhatsApp, lê e aplica: ${JSON.stringify(r)}`);
  ok(doc.arquivoSalvo === false && !doc.storagePath && !!doc.processadoEm, "e continua sem guardar o arquivo");
}
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA1";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-24T15:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:VENDA1",
    tipo: "venda",
    quadra: "40",
    lote: "9",
    chave: "40-9",
    ocorrida_em: "2026-12-23T14:32:00.000Z",
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
  });
  ok(r.ok && r.confirmados === 1 && r.lidos === 4, `3. venda confirmada pelo mapa do dia seguinte: ${JSON.stringify(r)}`);
  const ponto = pontoDo(fake, "40", "9");
  ok(ponto.status === "vendido", "3. bolinha virou vendido");
  ok(
    ponto.historico.some(
      (h: any) =>
        h.tipo === "alteracao_status" &&
        h.para === "vendido" &&
        h.usuario === "Monitoramento (mapa do grupo)" &&
        h.origem === "monitoramento_mapa"
    ),
    "3. histórico da bolinha com usuário do Monitoramento e origem monitoramento_mapa"
  );
  const marc = fake.tabelas.mon_marcacoes.get("120363@g.us:VENDA1");
  ok(
    marc.estado === "confirmada" && marc.confirmada_em === "2026-12-24T15:00:00.000Z",
    "3. marcação confirmada com confirmada_em = recebida_em do mapa"
  );
  ok(
    fake.tabelas.mon_mensagens.get(MAPA).documento.processadoEm ===
      "2026-12-24T16:00:00.000Z" &&
      fake.tabelas.mon_mapas_versoes.get(MAPA).leitura.processadoEm ===
        "2026-12-24T16:00:00.000Z",
    "3. versão marcada como processada nas duas tabelas"
  );
  ok(
    fake.tabelas.mon_mensagens.get(MAPA).documento.leituraServidor
      ?.confirmados === 1 &&
      fake.tabelas.mon_mensagens.get(MAPA).documento.erroLeitura ===
        undefined &&
      fake.tabelas.mon_mapas_versoes.get(MAPA).leitura.leituraServidor
        ?.confirmados === 1,
    "3. leituraServidor gravado no documento e na leitura, sem erroLeitura"
  );
  ok(
    [...fake.tabelas.mon_historico.values()].some(
      (h: any) => h.entidade === "mapa_versao" && h.acao === "lida"
    ) &&
      [...fake.tabelas.mon_historico.values()].some(
        (h: any) => h.entidade === "marcacao" && h.acao === "confirmada"
      ),
    "3. histórico: mapa lido + marcação confirmada"
  );
  ok((fake.updates.empreendimentos || 0) === 1, "3. cadastro gravado uma vez (bolinha mudou)");

  // ── 7) replay: processar de novo é no-op ──
  const historicoAntes = fake.tabelas.mon_historico.size;
  const r2 = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T17:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
  });
  ok(!r2.ok && /já processado/.test(r2.motivo || ""), "7. replay devolve 'já processado'");
  ok(
    fake.tabelas.mon_historico.size === historicoAntes &&
      fake.tabelas.mon_marcacoes.get("120363@g.us:VENDA1").estado === "confirmada",
    "7. replay não escreve nada de novo"
  );
}

// ══ 4) Venda com mapa do MESMO dia NÃO confirma ════════════
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA2";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-23T18:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:VENDA2",
    tipo: "venda",
    quadra: "40",
    lote: "9",
    chave: "40-9",
    ocorrida_em: "2026-12-23T14:32:00.000Z",
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-23T19:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
  });
  ok(r.ok && r.confirmados === 0, `4. mapa do mesmo dia NÃO confirma a venda: ${JSON.stringify(r)}`);
  ok(pontoDo(fake, "40", "9").status === "reservado", "4. bolinha segue reservado");
  ok(
    fake.tabelas.mon_marcacoes.get("120363@g.us:VENDA2").estado ===
      "aguardando_confirmacao",
    "4. marcação segue aguardando confirmação"
  );
}

// ══ 5) Reserva dentro do prazo + mapa sem o lote → negociação ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA3";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-23T20:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:RES3",
    tipo: "marcacao",
    quadra: "40",
    lote: "10",
    chave: "40-10",
    ocorrida_em: "2026-12-23T10:00:00.000Z",
    expira_em: "2026-12-24T10:00:00.000Z",
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-23T21:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-10": VERDE }),
  });
  ok(r.ok && r.emNegociacao === 1, `5. reserva dentro do prazo vira em negociação: ${JSON.stringify(r)}`);
  ok(
    fake.tabelas.mon_marcacoes.get("120363@g.us:RES3").estado === "em_negociacao",
    "5. marcação em_negociacao"
  );
  ok(pontoDo(fake, "40", "10").status === "reservado", "5. bolinha intocada (reservado)");
}

// ══ 6) Reserva vencida + mapa sem o lote + descida → liberada ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA4";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-23T15:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:RES4",
    tipo: "marcacao",
    quadra: "40",
    lote: "11",
    chave: "40-11",
    ocorrida_em: "2026-12-22T10:00:00.000Z",
    expira_em: "2026-12-23T10:00:00.000Z",
    data: { descida: { aplicada: true } },
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-23T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-11": VERDE }),
  });
  ok(r.ok && r.liberados === 1, `6. reserva vencida liberada pelo mapa: ${JSON.stringify(r)}`);
  ok(
    fake.tabelas.mon_marcacoes.get("120363@g.us:RES4").estado === "liberada",
    "6. marcação liberada"
  );
  const ponto = pontoDo(fake, "40", "11");
  ok(
    ponto.status === "disponivel" &&
      ponto.historico.some((h: any) => h.motivo === "reserva_liberada_mapa"),
    "6. bolinha voltou a disponível com motivo reserva_liberada_mapa"
  );
}

// ══ 7) Leitura divergente: nada muda, erro registrado ═══════
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA5";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-24T15:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:VENDA5",
    tipo: "venda",
    quadra: "40",
    lote: "9",
    chave: "40-9",
    ocorrida_em: "2026-12-23T14:32:00.000Z",
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {
      "40-9": CINZA,
      "40-10": CINZA,
      "40-11": CINZA,
      "40-12": CINZA,
    }),
  });
  ok(!r.ok && !!r.motivo, `7. leitura divergente devolve ok=false: ${r.motivo}`);
  const leitura = fake.tabelas.mon_mapas_versoes.get(MAPA).leitura;
  ok(
    typeof leitura.erroLeitura === "string" && leitura.erroLeitura.length > 0 &&
      !!leitura.tentadoEm,
    "7. erroLeitura + tentadoEm registrados na versão"
  );
  ok(
    fake.tabelas.mon_mensagens.get(MAPA).documento.erroLeitura ===
      leitura.erroLeitura,
    "7. erroLeitura TAMBÉM no documento da mensagem (sobrevive à re-derivação)"
  );
  ok(
    pontoDo(fake, "40", "9").status === "reservado" &&
      fake.tabelas.mon_marcacoes.get("120363@g.us:VENDA5").estado ===
        "aguardando_confirmacao" &&
      !fake.tabelas.mon_mensagens.get(MAPA).documento.processadoEm,
    "7. nada mudou: bolinha, marcação e processadoEm intactos"
  );
  ok(
    [...fake.tabelas.mon_historico.values()].some(
      (h: any) => h.acao === "leitura_falhou" && h.ator === "mapa_servidor"
    ),
    "7. histórico ganhou leitura_falhou do mapa_servidor"
  );
}

// ══ 8) Mapa substituído: processador não faz nada ══════════
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA6";
  semearMapa(fake, {
    id: MAPA,
    recebida: "2026-12-24T15:00:00.000Z",
    statusDoc: "substituido",
  });
  let renderizou = false;
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: async () => {
      renderizou = true;
      throw new Error("não era pra renderizar");
    },
  });
  ok(!r.ok && /substituído/.test(r.motivo || ""), `8. mapa substituído é recusado: ${r.motivo}`);
  ok(
    !renderizou &&
      fake.tabelas.mon_historico.size === 0 &&
      !fake.tabelas.mon_mapas_versoes.get(MAPA).leitura.erroLeitura,
    "8. nada foi renderizado nem escrito"
  );
}

// ══ 9) Falha → retentativa com sucesso limpa o erro ═════════
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA7";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-24T15:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:VENDA7",
    tipo: "venda",
    quadra: "40",
    lote: "9",
    chave: "40-9",
    ocorrida_em: "2026-12-23T14:32:00.000Z",
  });
  // 1ª tentativa: leitura divergente (tudo cinza) → falha.
  const r1 = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {
      "40-9": CINZA,
      "40-10": CINZA,
      "40-11": CINZA,
      "40-12": CINZA,
    }),
  });
  ok(
    !r1.ok &&
      typeof fake.tabelas.mon_mensagens.get(MAPA).documento.erroLeitura ===
        "string",
    "9. 1ª tentativa falha e o documento ganha erroLeitura"
  );
  // 2ª tentativa: leitura boa → sucesso, e o erro some dos dois.
  const r2 = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T17:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
  });
  const docFinal = fake.tabelas.mon_mensagens.get(MAPA).documento;
  const leituraFinal = fake.tabelas.mon_mapas_versoes.get(MAPA).leitura;
  ok(
    r2.ok && r2.confirmados === 1,
    `9. retentativa processa e confirma: ${JSON.stringify(r2)}`
  );
  ok(
    docFinal.erroLeitura === undefined &&
      docFinal.leituraServidor?.confirmados === 1 &&
      !!docFinal.processadoEm,
    "9. documento final: leituraServidor + processadoEm, SEM erroLeitura"
  );
  ok(
    leituraFinal.erroLeitura === undefined &&
      leituraFinal.leituraServidor?.confirmados === 1,
    "9. leitura da versão final: idem (erro antigo não ressuscita)"
  );
}

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da leitura de mapas no servidor passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
