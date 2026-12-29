// Rodar: npx tsx server/reservaAutomatica.test.ts
import {
  montarTextosMarcacao,
  planoPostagemReserva,
  rotuloLotes,
  valorEntradaDaMensagem,
  normalizarTelefoneBr,
  processarReservaAutomatica,
  renderizarCartaoPix,
  prepararFontesDoCartao,
  dadosDoCartao,
  montarSvgCartaoPix,
  type DepsAutomatico,
} from "./reservaAutomatica";
import { pixDaConfig, payloadPix } from "./pixFonte";
import { readFileSync } from "fs";

let f = 0, n = 0;
const t = (nome: string, ok: boolean, d: any = "") => { n++; if (!ok) f++; console.log(`${ok ? "PASS" : "FAIL"}  ${nome} ${ok ? "" : JSON.stringify(d)}`); };

// ── Formato da marcação (o dele, das mensagens reais) ─────────
t("um lote", montarTextosMarcacao([{ quadra: "37", lote: "9" }], "Paes de Carvalho")[0] ===
  "Lote 9\nQuadra 37\nPaes de Carvalho\nVendido\nRafael Tavares");
t("dois lotes", montarTextosMarcacao([{ quadra: "11", lote: "16" }, { quadra: "11", lote: "17" }], "Paes de Carvalho")[0].startsWith("Lote 16 e 17\n"));
t("três lotes", montarTextosMarcacao([{ quadra: "37", lote: "11" }, { quadra: "37", lote: "12" }, { quadra: "37", lote: "13" }], "Paes de Carvalho")[0].startsWith("Lote 11, 12 e 13\n"));
t("duas quadras = duas mensagens", montarTextosMarcacao([{ quadra: "37", lote: "9" }, { quadra: "36", lote: "2" }], "Paes de Carvalho").length === 2);
t("5 linhas exatas", montarTextosMarcacao([{ quadra: "37", lote: "9" }], "Paes de Carvalho")[0].split("\n").length === 5);
t("rótulo", rotuloLotes([{ quadra: "37", lote: "9" }]) === "Quadra 37 · Lote 9" &&
  rotuloLotes([{ quadra: "37", lote: "11" }, { quadra: "37", lote: "12" }]) === "Quadra 37 · Lotes 11 e 12");

// ── Reservar pelo Monitoramento (28/12/2026): a mesma marcação
// com a 4ª linha "Reservado" e o plano de postagem por quadra ──
t("reservado: 4ª linha troca pra Reservado", montarTextosMarcacao([{ quadra: "37", lote: "9" }], "Paes de Carvalho", "Reservado")[0] ===
  "Lote 9\nQuadra 37\nPaes de Carvalho\nReservado\nRafael Tavares");
t("reservado: padrão segue Vendido", montarTextosMarcacao([{ quadra: "37", lote: "9" }], "Paes de Carvalho")[0].split("\n")[3] === "Vendido");
{
  const plano = planoPostagemReserva(
    [{ quadra: "10", lote: "15" }, { quadra: "9", lote: "2" }, { quadra: "10", lote: "14" }, { quadra: "10", lote: "9" }],
    "Paes de Carvalho"
  );
  t("plano: uma entrada por quadra, quadras em ordem numérica", plano.length === 2 && plano[0].quadra === "9" && plano[1].quadra === "10", plano.map((p) => p.quadra));
  t("plano: lotes da quadra ordenados e agrupados no texto", plano[1].texto ===
    "Lote 9, 14 e 15\nQuadra 10\nPaes de Carvalho\nReservado\nRafael Tavares", plano[1].texto);
  t("plano: os lotes de cada entrada são os da quadra", plano[1].lotes.map((l) => l.lote).join() === "9,14,15" && plano[0].lotes.map((l) => l.lote).join() === "2");
  t("plano: todo texto tem 5 linhas com Reservado na 4ª", plano.every((p) => p.texto.split("\n").length === 5 && p.texto.split("\n")[3] === "Reservado"));
}
{
  // O plano com a situação "Vendido" (a mesma marcação de 5
  // linhas, com "Vendido" na 4ª) — é o que a rota do Reservar do
  // Monitoramento manda pro grupo quando ele marca a caixinha
  // "Enviar no grupo" (de volta em 29/12/2026 10:36).
  const planoV = planoPostagemReserva(
    [{ quadra: "10", lote: "15" }, { quadra: "9", lote: "2" }, { quadra: "10", lote: "14" }],
    "Paes de Carvalho",
    "Vendido"
  );
  t("plano vendido: uma entrada por quadra, quadras em ordem numérica", planoV.length === 2 && planoV[0].quadra === "9" && planoV[1].quadra === "10", planoV.map((p) => p.quadra));
  t("plano vendido: lotes agrupados e o texto sai como Vendido", planoV[1].texto ===
    "Lote 14 e 15\nQuadra 10\nPaes de Carvalho\nVendido\nRafael Tavares", planoV[1].texto);
  t("plano vendido: todo texto tem 5 linhas com Vendido na 4ª", planoV.every((p) => p.texto.split("\n").length === 5 && p.texto.split("\n")[3] === "Vendido"));
}
{
  // A rota reservar-grupo voltou a funcionar (29/12/2026 10:36,
  // refinando a ordem da madrugada que a tinha desligado) — mas
  // SÓ pro caminho explícito da caixinha "Enviar no grupo" do
  // Reservar do Monitoramento: monta o plano com "Vendido" e
  // posta. A garantia do site NÃO muda: a reserva automática
  // (processarReservaAutomatica) segue marcando a postagem como
  // desligada no resumo e nunca posta (provado abaixo, no bloco
  // do processamento: "resumo marca a postagem desligada").
  const webhook = readFileSync(new URL("./monitoramentoWebhook.ts", import.meta.url), "utf8");
  t("rota reservar-grupo ativa só pra caixinha do Monitoramento", !webhook.includes('motivo: "postagem_desligada"') && webhook.includes("planoPostagemReserva(lotesBrutos"), webhook.slice(0, 0));
  const automatica = readFileSync(new URL("./reservaAutomatica.ts", import.meta.url), "utf8");
  t("reserva automática do site: postagem segue desligada na fonte", automatica.includes("resumo.grupo = { postagemDesligada: true }"), automatica.slice(0, 0));
}

// ── Entrada e telefone ────────────────────────────────────────
t("entrada da mensagem", valorEntradaDaMensagem("ENTRADA: R$ 500,00 + 100x DE R$ 300,00") === 500);
t("entrada com milhar", valorEntradaDaMensagem("ENTRADA: R$ 1.000,00 + 100x DE R$ 400,00") === 1000);
t("sem entrada", valorEntradaDaMensagem("NOME: X") === null);
t("telefone com máscara", normalizarTelefoneBr("(93) 98888-7777") === "5593988887777");
t("telefone já com 55", normalizarTelefoneBr("5593988887777") === "5593988887777");
t("telefone inválido", normalizarTelefoneBr("123") === null);

// ── Fake do Supabase ──────────────────────────────────────────
class FakeQ {
  filtros: Record<string, any> = {};
  ins: Record<string, any[]> = {};
  op = "select";
  upd: any = null;
  constructor(private db: any, private tabela: string) {}
  select() { return this; }
  eq(k: string, v: any) { this.filtros[k] = v; return this; }
  is(k: string, _v: any) { this.filtros[k] = null; return this; }
  in(k: string, v: any[]) { this.ins[k] = v; return this; }
  limit() { return this; }
  update(u: any) { this.op = "update"; this.upd = u; return this; }
  private linhas() {
    let rows = [...(this.db[this.tabela] || [])];
    for (const [k, v] of Object.entries(this.filtros)) rows = rows.filter((r: any) => (v === null ? r[k] == null : r[k] === v));
    for (const [k, v] of Object.entries(this.ins)) rows = rows.filter((r: any) => v.includes(r[k]));
    return rows;
  }
  async maybeSingle() { const r = this.linhas(); return { data: r[0] || null, error: null }; }
  then(res: any) {
    if (this.op === "update") {
      const rows = this.linhas();
      for (const r of rows) Object.assign(r, this.upd);
      return Promise.resolve({ data: rows, error: null }).then(res);
    }
    return Promise.resolve({ data: this.linhas(), error: null }).then(res);
  }
}

const EMP = "1798049392345";
const JID = "120363410645069872@g.us";
const JID2 = "120363416808425770@g.us";
function dbBase(gruposExtras: string[] = []) {
  return {
    reservas_site: [{
      codigo: "abc123abc123abc123abc123", empreendimento_id: EMP, lotes: ["37-9"], nome: "Maria",
      mensagem: "CADASTRO DO COMPRADOR\nENTRADA: R$ 500,00 + 100x DE R$ 300,00", situacao: "aberta", automatico_em: null,
    }],
    mapas_reserva: [{ empreendimento_id: EMP, ligado: true, config: { reservarAutomatico: true } }],
    empreendimentos: [
      { id: "etapa1", data: { nome: "PAES DE CARVALHO", mapaPontos: [{ quadra: "37", lote: "9", status: "indisponivel" }] } },
      { id: EMP, data: { nome: "PAES DE CARVALHO 2ª ETAPA", mapaPontos: [{ quadra: "37", lote: "9", status: "reservado" }, { quadra: "37", lote: "10", status: "disponivel" }] } },
    ],
    mon_marcacoes: [{ empreendimento_id: "PAES DE CARVALHO", mensagem_id: "m1", user_id: "dono" }],
    mon_mensagens: [{ id: "m1", grupo_jid: JID, user_id: "dono" }, ...gruposExtras.map((g, i) => ({ id: "mx" + i, grupo_jid: g, user_id: "dono" }))],
  };
}
function depsDe(db: any, envios: any[], configExtra: any = {}): DepsAutomatico {
  return {
    supabase: { from: (tb: string) => new FakeQ(db, tb) },
    config: {
      pixChave: "60.659.875/0001-21", pixNome: "D SOUZA DE ANDRADE IMOVEIS", pixCidade: "Santarém",
      bancoNomeFantasia: "IMOBILIÁRIA GEO FLORESTAL",
      monitoramentoGruposSelecionados: { jids: [JID, JID2] },
      monitoramentoWhatsappGruposCache: { grupos: [{ jid: JID, nome: "Realiza Alenquer" }, { jid: JID2, nome: "Grupo exclusivo vendas Geo" }] },
      ...configExtra,
    },
    donoUserId: "dono",
    enviarTexto: async (jid: string, texto: string) => { envios.push({ tipo: "texto", jid, texto }); return { ok: true, status: 201 }; },
    enviarImagem: async (numero: string, base64: string, legenda: string) => { envios.push({ tipo: "imagem", numero, base64, legenda }); return { ok: true, status: 201 }; },
    esperar: async (ms: number) => { envios.push({ tipo: "esperou", ms }); },
  };
}
const entradaBase = { codigo: "abc123abc123abc123abc123", empreendimentoId: EMP, telefone: "(93) 98888-7777", livres: ["37-9"], dele: [] as string[] };

(async () => {
  // Mapa desligado (chave-mestra): nada posta, nada envia, nem carimba.
  {
    const db = dbBase(); db.mapas_reserva[0].ligado = false;
    const envios: any[] = [];
    const r = await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("mapa desligado = nada faz", r.feito === false && (r as any).motivo === "desligado" && envios.length === 0 && !db.reservas_site[0].automatico_em, r);
  }
  // Desligado: nada posta, nada envia, nem carimba.
  {
    const db = dbBase(); db.mapas_reserva[0].config = { reservarAutomatico: false };
    const envios: any[] = [];
    const r = await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("desligado = nada faz", r.feito === false && (r as any).motivo === "desligado" && envios.length === 0 && !db.reservas_site[0].automatico_em, r);
  }
  // Livre + ligado: NADA no grupo (ordem do Rafael, 29/12/2026:
  // "nada de enviar para o grupo") + Pix com valor segue igual.
  {
    const db = dbBase(); const envios: any[] = [];
    const r: any = await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("livre+ligado NÃO posta no grupo", !envios.some((e) => e.tipo === "texto"), envios);
    t("resumo marca a postagem desligada", r.grupo?.postagemDesligada === true, r.grupo);
    const img = envios.find((e) => e.tipo === "imagem");
    t("Pix foi pro cliente", !!img && img.numero === "5593988887777", envios.map((e) => e.tipo));
    t("esperou ~5s antes do Pix", envios.some((e) => e.tipo === "esperou" && e.ms === 5000));
    t("legenda com valor e copia e cola", !!img && img.legenda.includes("R$ 500,00") && img.legenda.includes("60659875000121"), img?.legenda);
    t("imagem em base64 (PNG)", !!img && img.base64.length > 1000, img?.base64?.length);
    t("carimbou automatico_em", !!db.reservas_site[0].automatico_em);
    t("resumo ok", r.feito === true && r.pix?.enviado === true && r.pix?.valor === 500, r);
  }
  // Reserva dele comprada: NADA no grupo, Pix vai.
  {
    const db = dbBase(); const envios: any[] = [];
    const r: any = await processarReservaAutomatica(depsDe(db, envios), { ...entradaBase, livres: [], dele: ["37-11"] });
    t("dele: nada no grupo", !envios.some((e) => e.tipo === "texto"), envios);
    t("dele: Pix vai", envios.some((e) => e.tipo === "imagem") && r.pix?.enviado === true, r);
  }
  // Já processado: não repete.
  {
    const db = dbBase(); db.reservas_site[0].automatico_em = "2026-12-27T00:00:00Z";
    const envios: any[] = [];
    const r = await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("já processado não repete", r.feito === false && envios.length === 0, r);
  }
  // Dois grupos: mesmo com o mapa rodando em dois grupos, o
  // automático não posta em NENHUM (ordem de 29/12/2026).
  {
    const db = dbBase([JID2]);
    db.mon_marcacoes.push({ empreendimento_id: "PAES DE CARVALHO", mensagem_id: "mx0", user_id: "dono" });
    const envios: any[] = [];
    await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("mapa em dois grupos = automático não posta em nenhum", !envios.some((e) => e.tipo === "texto"), envios);
    t("mas o Pix sai igual", envios.some((e) => e.tipo === "imagem"), envios.map((e) => e.tipo));
  }
  // Grupo fora dos liberados: também nenhum texto (nenhum grupo
  // recebe nada do automático).
  {
    const db = dbBase(["120363000000000000@g.us"]);
    db.mon_marcacoes.push({ empreendimento_id: "PAES DE CARVALHO", mensagem_id: "mx0", user_id: "dono" });
    const envios: any[] = [];
    await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("nenhum texto sai pra grupo nenhum", !envios.some((e) => e.tipo === "texto"), envios);
  }
  // ── Cartão Pix completo (sharp + SVG, decisão 28/12) ───────
  {
    const pix = pixDaConfig({ pixChave: "60.659.875/0001-21", pixNome: "D SOUZA DE ANDRADE IMOVEIS", pixCidade: "Santarém", bancoNomeFantasia: "IMOBILIÁRIA GEO FLORESTAL" })!;
    const dados = dadosDoCartao(pix, 500, "Paes de Carvalho 2ª Etapa", [{ quadra: "37", lote: "9" }]);
    // O payload dentro do cartão é o mesmo payload de hoje (fonte única).
    t("payload do cartão = payload da fonte única",
      dados.payload === payloadPix(pix, 500, "Entrada Quadra 37 · Lote 9 Paes de Carvalho 2ª Etapa".slice(0, 50)), dados.payload);
    // O SVG embute o QR gerado DESSE payload e os textos da arte.
    const QRCode = (await import("qrcode")).default;
    const qrBuf: Buffer = await QRCode.toBuffer(dados.payload, { width: 600, margin: 1 });
    const svg = montarSvgCartaoPix(dados, qrBuf.toString("base64"));
    t("SVG embute o QR do payload", svg.includes(qrBuf.toString("base64")));
    t("SVG tem a arte aprovada", svg.includes("IMOBILIÁRIA GEO FLORESTAL") && svg.includes("Pagamento via Pix") &&
      svg.includes("Pagamento da entrada") && svg.includes("Chave Pix (CNPJ)") &&
      svg.includes("60.659.875/0001-21") && svg.includes("D SOUZA DE ANDRADE IMOVEIS"), svg.slice(0, 200));
    // Sem fonte configurada o texto sai em quadradinhos na Vercel:
    // a preparação aponta o fontconfig pras Liberation do pdfjs-dist.
    prepararFontesDoCartao();
    const { existsSync, readFileSync } = await import("fs");
    const conf = process.env.FONTCONFIG_FILE || "";
    t("fontes do cartão preparadas (fontconfig)", !!conf && existsSync(conf) && readFileSync(conf, "utf8").includes("standard_fonts") && readFileSync(conf, "utf8").includes("Liberation Sans"), conf);
    // Cartão completo gerado: PNG válido nas dimensões da arte.
    const img = await renderizarCartaoPix(dados);
    const buf = Buffer.from(img.base64, "base64");
    t("cartão completo via cartao", img.via === "cartao", img.via);
    t("PNG válido (assinatura)", buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47);
    const sharp = (await import("sharp")).default;
    const meta = await sharp(buf).metadata();
    t("cartão 640x720", meta.width === 640 && meta.height === 720 && meta.format === "png", meta);
    // Sharp falhando (simulado): cai pro QR sozinho, pagamento sai igual.
    const imgQ = await renderizarCartaoPix(dados, async () => { throw new Error("sharp_fora"); });
    const bufQ = Buffer.from(imgQ.base64, "base64");
    const metaQ = await sharp(bufQ).metadata();
    t("falha do sharp = via qr 520x520", imgQ.via === "qr" && metaQ.width === 520 && metaQ.height === 520, { via: imgQ.via, metaQ });
    // No fluxo completo, o resumo reporta a via do cartão completo.
    const db = dbBase(); const envios: any[] = [];
    const r: any = await processarReservaAutomatica(depsDe(db, envios), entradaBase);
    t("fluxo reporta via cartao", r.pix?.via === "cartao", r.pix);
  }
  console.log(`\n${n - f}/${n}`);
  if (f) process.exit(1);
})();
