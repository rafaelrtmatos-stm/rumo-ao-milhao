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
  chavePostagemReserva,
  decisaoPostagemReserva,
  decidirVerificacaoPostagem,
  mensagemConferePostagem,
  normalizarTextoPostagem,
  podarPostagensReserva,
  CHAVE_POSTAGENS_RESERVA_GRUPO,
  JANELA_POSTAGEM_RESERVA_MS,
  TRAVA_ENVIO_RESERVA_MS,
  type DepsAutomatico,
  type RegistroPostagensReserva,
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
  // ── Idempotência da postagem da reserva (BUG 29/12/2026
  // 13:26: mostrou "falhou" mas a mensagem saiu DUAS VEZES no
  // grupo — a rota reservar-grupo não tinha idempotência e a
  // nova tentativa repostava tudo). A chave amarra no EVENTO de
  // reserva (empreendimento + lotes + carimbo aguardandoGrupo).
  {
    const lotes = [{ quadra: "37", lote: "9" }, { quadra: "37", lote: "11" }];
    t("idem: a chave não depende da ordem dos lotes", chavePostagemReserva("179", lotes, "2026-12-29T10:00:00.000Z") === chavePostagemReserva("179", [...lotes].reverse(), "2026-12-29T10:00:00.000Z"));
    t("idem: a chave normaliza o lote ('09' = '9')", chavePostagemReserva("179", [{ quadra: "37", lote: "09" }], "X") === chavePostagemReserva("179", [{ quadra: "37", lote: "9" }], "X"));
    t("idem: reserva nova (carimbo novo) = chave nova", chavePostagemReserva("179", lotes, "2026-12-29T10:00:00.000Z") !== chavePostagemReserva("179", lotes, "2026-12-29T15:00:00.000Z"));
    t("idem: sem carimbo, a chave cai pra empreendimento + lotes", chavePostagemReserva("179", lotes) === "179|37-11,37-9", chavePostagemReserva("179", lotes));

    const agora = Date.parse("2026-12-29T13:30:00.000Z");
    const iso = (ms: number) => new Date(ms).toISOString();
    t("idem: sem registro = postar", decisaoPostagemReserva(undefined, agora) === "postar");
    t("idem: postado há 1h = ja_postado", decisaoPostagemReserva({ estado: "postado", em: iso(agora - 3600_000) }, agora) === "ja_postado");
    t("idem: postado no limite da janela = ja_postado", decisaoPostagemReserva({ estado: "postado", em: iso(agora - JANELA_POSTAGEM_RESERVA_MS + 1000) }, agora) === "ja_postado");
    t("idem: postado há 25h (outra janela) = postar", decisaoPostagemReserva({ estado: "postado", em: iso(agora - 25 * 3600_000) }, agora) === "postar");
    t("idem: enviando há 1 min = em_andamento (não duplica)", decisaoPostagemReserva({ estado: "enviando", em: iso(agora - 60_000) }, agora) === "em_andamento");
    t("idem: enviando travado além da trava = postar", decisaoPostagemReserva({ estado: "enviando", em: iso(agora - TRAVA_ENVIO_RESERVA_MS - 1000) }, agora) === "postar");
    t("idem: parcial (morreu no meio) = postar retomando", decisaoPostagemReserva({ estado: "parcial", em: iso(agora - 60_000), quadras: ["37"] }, agora) === "postar");
    t("idem: registro podado tira o velho e mantém o novo",
      (() => {
        const reg: RegistroPostagensReserva = {
          velha: { grupos: { "g@g.us": { estado: "postado", em: iso(agora - 72 * 3600_000) } } },
          nova: { grupos: { "g@g.us": { estado: "postado", em: iso(agora - 3600_000) } } },
        };
        const p = podarPostagensReserva(reg, agora);
        return !p.velha && !!p.nova;
      })());
    t("idem: a chave do registro na config é a combinada", CHAVE_POSTAGENS_RESERVA_GRUPO === "monitorPostagensReservaGrupo");
  }
  {
    // Simulação do laço por grupo da rota (a MESMA sequência de
    // decisão/trava/assento das funções puras que a rota usa):
    // prova que chamada repetida — inclusive a do "timeout" em
    // que a postagem aconteceu mas a resposta se perdeu — NÃO
    // posta a segunda vez, e que falha de verdade libera a nova
    // tentativa.
    type EnvioFake = (jid: string, quadra: string) => Promise<{ ok: boolean; mensagemId?: string }>;
    const rodarRota = async (registro: RegistroPostagensReserva, chave: string, jids: string[], planoQuadras: string[], enviar: EnvioFake, agoraMs: () => number) => {
      const envios: { jid: string; ok: boolean; jaPostado?: boolean }[] = [];
      for (const jid of jids) {
        const estadoAnt = registro[chave]?.grupos?.[jid];
        if (decisaoPostagemReserva(estadoAnt, agoraMs()) !== "postar") { envios.push({ jid, ok: true, jaPostado: true }); continue; }
        if (!registro[chave]) registro[chave] = { grupos: {} };
        const quadrasFeitas: string[] = [...(estadoAnt?.quadras || [])];
        const idsPostados: string[] = [...(estadoAnt?.mensagemIds || [])];
        registro[chave].grupos[jid] = { estado: "enviando", em: new Date(agoraMs()).toISOString(), quadras: [...quadrasFeitas], mensagemIds: [...idsPostados] };
        let okGrupo = true;
        for (const q of planoQuadras) {
          if (quadrasFeitas.includes(q)) continue;
          const r = await enviar(jid, q);
          if (!r.ok) { okGrupo = false; break; }
          quadrasFeitas.push(q);
          if (r.mensagemId) idsPostados.push(r.mensagemId);
          registro[chave].grupos[jid] = { estado: "enviando", em: new Date(agoraMs()).toISOString(), quadras: [...quadrasFeitas], mensagemIds: [...idsPostados] };
        }
        if (okGrupo) registro[chave].grupos[jid] = { estado: "postado", em: new Date(agoraMs()).toISOString(), quadras: quadrasFeitas, mensagemIds: idsPostados };
        else if (quadrasFeitas.length) registro[chave].grupos[jid] = { estado: "parcial", em: new Date(agoraMs()).toISOString(), quadras: quadrasFeitas, mensagemIds: idsPostados };
        else { delete registro[chave].grupos[jid]; if (!Object.keys(registro[chave].grupos).length) delete registro[chave]; }
        envios.push({ jid, ok: okGrupo });
      }
      return { postado: envios.length > 0 && envios.every((e) => e.ok), envios };
    };
    const G1 = "120363410645069872@g.us", G2 = "120363425046306531@g.us";
    let relogio = Date.parse("2026-12-29T13:00:00.000Z");
    const agoraMs = () => relogio;

    // Caso do bug: 1ª chamada posta; a resposta se perde
    // (timeout no cliente) e ele toca "Tentar postar de novo" —
    // a 2ª chamada NÃO envia nada e devolve sucesso jaPostado.
    {
      const registro: RegistroPostagensReserva = {};
      const chave = chavePostagemReserva("179", [{ quadra: "37", lote: "9" }], "2026-12-29T12:59:00.000Z");
      let envios = 0;
      const enviar: EnvioFake = async () => { envios++; return { ok: true, mensagemId: `m${envios}` }; };
      const r1 = await rodarRota(registro, chave, [G1], ["37"], enviar, agoraMs);
      t("idem sim: a 1ª chamada posta uma vez", r1.postado && envios === 1, { r1, envios });
      const r2 = await rodarRota(registro, chave, [G1], ["37"], enviar, agoraMs);
      t("idem sim: a repetição (resposta perdida) NÃO posta de novo", r2.postado && envios === 1 && r2.envios[0].jaPostado === true, { r2, envios });
      // E a reserva NOVA dos mesmos lotes (carimbo novo) posta.
      const chaveNova = chavePostagemReserva("179", [{ quadra: "37", lote: "9" }], "2026-12-29T16:00:00.000Z");
      const r3 = await rodarRota(registro, chaveNova, [G1], ["37"], enviar, agoraMs);
      t("idem sim: reservar de novo (carimbo novo) posta de novo", r3.postado && envios === 2, { r3, envios });
    }
    // Chamada simultânea: a trava "enviando" fresca segura a outra.
    {
      const chave = chavePostagemReserva("179", [{ quadra: "10", lote: "4" }], "2026-12-29T12:00:00.000Z");
      const registro: RegistroPostagensReserva = { [chave]: { grupos: { [G1]: { estado: "enviando", em: new Date(relogio - 30_000).toISOString() } } } };
      let envios = 0;
      const r = await rodarRota(registro, chave, [G1], ["10"], async () => { envios++; return { ok: true }; }, agoraMs);
      t("idem sim: trava em andamento segura a chamada simultânea", r.postado && envios === 0 && r.envios[0].jaPostado === true, { r, envios });
    }
    // Falha de verdade: a trava cai e a nova tentativa posta.
    {
      const registro: RegistroPostagensReserva = {};
      const chave = chavePostagemReserva("179", [{ quadra: "11", lote: "2" }], "2026-12-29T12:30:00.000Z");
      let tentativas = 0;
      const enviar: EnvioFake = async () => { tentativas++; return tentativas === 1 ? { ok: false } : { ok: true, mensagemId: "m9" }; };
      const r1 = await rodarRota(registro, chave, [G1], ["11"], enviar, agoraMs);
      t("idem sim: falha de verdade volta postado=false e solta a trava", !r1.postado && !registro[chave], { r1, registro });
      const r2 = await rodarRota(registro, chave, [G1], ["11"], enviar, agoraMs);
      t("idem sim: depois da falha, a nova tentativa posta (uma vez)", r2.postado && tentativas === 2, { r2, tentativas });
    }
    // Dois grupos, um falha: a repetição não reposta o que já foi.
    {
      const registro: RegistroPostagensReserva = {};
      const chave = chavePostagemReserva("179", [{ quadra: "12", lote: "7" }], "2026-12-29T12:45:00.000Z");
      const contagem: Record<string, number> = { [G1]: 0, [G2]: 0 };
      let g2Falha = true;
      const enviar: EnvioFake = async (jid) => { contagem[jid]++; if (jid === G2 && g2Falha) return { ok: false }; return { ok: true, mensagemId: `m-${jid}` }; };
      const r1 = await rodarRota(registro, chave, [G1, G2], ["12"], enviar, agoraMs);
      g2Falha = false;
      const r2 = await rodarRota(registro, chave, [G1, G2], ["12"], enviar, agoraMs);
      t("idem sim: parcial — repete só o grupo que falhou, o outro fica jaPostado",
        !r1.postado && r2.postado && contagem[G1] === 1 && contagem[G2] === 2 && r2.envios[0].jaPostado === true,
        { r1, r2, contagem });
    }
    // Plano de DUAS quadras no mesmo grupo, a 2ª falha no meio:
    // a retomada posta SÓ a quadra que faltou — a 1ª não duplica.
    {
      const registro: RegistroPostagensReserva = {};
      const chave = chavePostagemReserva("179", [{ quadra: "37", lote: "9" }, { quadra: "36", lote: "2" }], "2026-12-29T12:50:00.000Z");
      const sucessos: Record<string, number> = { "37": 0, "36": 0 };
      let q36Falha = true;
      const enviar: EnvioFake = async (_jid, q) => { if (q === "36" && q36Falha) return { ok: false }; sucessos[q]++; return { ok: true, mensagemId: `m-${q}` }; };
      const r1 = await rodarRota(registro, chave, [G1], ["37", "36"], enviar, agoraMs);
      t("idem sim: plano de 2 quadras morre no meio = parcial com progresso", !r1.postado && registro[chave]?.grupos?.[G1]?.estado === "parcial" && registro[chave]?.grupos?.[G1]?.quadras?.join() === "37", { r1, registro });
      q36Falha = false;
      const r2 = await rodarRota(registro, chave, [G1], ["37", "36"], enviar, agoraMs);
      t("idem sim: a retomada posta só a quadra que faltou (sem duplicar a outra)", r2.postado && sucessos["36"] === 1 && sucessos["37"] === 1, { r2, sucessos });
    }
    relogio += 0; // (o relógio é fixo de propósito: as janelas usam os carimbos gravados)
  }
  {
    // A rota de verdade usa as peças acima, nesta ordem: decide
    // ANTES de enviar, trava "enviando" antes do envio, assenta
    // "postado" depois e solta a trava na falha.
    const webhook = readFileSync(new URL("./monitoramentoWebhook.ts", import.meta.url), "utf8");
    const ini = webhook.indexOf('router.post("/monitoramento/reservar-grupo"');
    const rota = webhook.slice(ini, webhook.indexOf("router.post(", ini + 10));
    t("idem rota: a rota existe e usa a decisão de idempotência", ini >= 0 && rota.includes("decisaoPostagemReserva(") && rota.includes("chavePostagemReserva("), rota.slice(0, 80));
    t("idem rota: a chave amarra no carimbo aguardandoGrupo da reserva", rota.includes("aguardandoGrupo") && rota.includes("carimboReserva"), rota.slice(0, 80));
    t("idem rota: trava 'enviando' gravada ANTES do envio", rota.indexOf('estado: "enviando"') >= 0 && rota.indexOf('estado: "enviando"') < rota.indexOf("executarEnvioGrupo"), rota.slice(0, 80));
    t("idem rota: assenta 'postado' e solta a trava na falha", rota.includes('estado: "postado"') && rota.includes("delete postagens[chavePost].grupos[jid]"), rota.slice(0, 80));
    t("idem rota: parcial guarda as quadras já postas e a retomada as pula", rota.includes('estado: "parcial"') && rota.includes("quadrasFeitas.includes(p.quadra)"), rota.slice(0, 80));
    t("idem rota: trava em andamento no processo contra chamadas simultâneas", rota.includes("postagensReservaEmAndamento"), rota.slice(0, 80));
    t("idem rota: o registro mora na config compartilhada", rota.includes("CHAVE_POSTAGENS_RESERVA_GRUPO") && rota.includes("gravarChaveConfigCompartilhada"), rota.slice(0, 80));
    t("idem rota: o envio devolve jaPostado pro cliente", rota.includes("jaPostado: true"), rota.slice(0, 80));
  }
  // ── Verificação da postagem (BUG 31/12/2026 16:22) ─────────
  // A reserva de Q46 L1–6 POSTOU (mensagem no grupo + registro
  // "postado"), mas a resposta da rota se perdeu no 4G ("Load
  // failed") e o app declarou falha. Agora: resposta perdida →
  // o app VERIFICA antes de declarar qualquer coisa. As peças
  // puras da conferência, caso a caso:
  {
    const agora = Date.parse("2026-12-31T19:23:00.000Z");
    const iso = (ms: number) => new Date(ms).toISOString();
    const textoPlano = planoPostagemReserva(
      [{ quadra: "46", lote: "1" }, { quadra: "46", lote: "2" }, { quadra: "46", lote: "3" }, { quadra: "46", lote: "4" }, { quadra: "46", lote: "5" }, { quadra: "46", lote: "6" }],
      "Paes de Carvalho", "Vendido"
    ).map((p) => p.texto);
    t("verif: o plano de Q46 é o texto que caiu no grupo", textoPlano[0] === "Lote 1, 2, 3, 4, 5 e 6\nQuadra 46\nPaes de Carvalho\nVendido\nRafael Tavares", textoPlano);

    // O casamento da mensagem no feed: texto exato, texto com
    // espaços/quebras diferentes, id conhecido — e os negativos.
    t("verif: casa pelo texto exato do plano",
      mensagemConferePostagem(textoPlano, [{ mensagem_id: "X1", texto_original: textoPlano[0] }], []));
    t("verif: casa com quebras e espaços diferentes (normalizado)",
      mensagemConferePostagem(textoPlano, [{ mensagem_id: "X2", texto_original: "Lote 1, 2, 3, 4, 5 e 6\r\nQuadra 46  \nPaes de Carvalho\nVendido\nRafael Tavares " }], []));
    t("verif: casa pelo id do envio mesmo com o texto diferente",
      mensagemConferePostagem(textoPlano, [{ mensagem_id: "3EB080382FF6948DC1A2A8", texto_original: "outra coisa" }], ["3EB080382FF6948DC1A2A8"]));
    t("verif: NÃO casa texto de outra quadra",
      !mensagemConferePostagem(textoPlano, [{ mensagem_id: "X3", texto_original: "Lote 1, 2, 3, 4, 5 e 6\nQuadra 45\nPaes de Carvalho\nVendido\nRafael Tavares" }], []));
    t("verif: NÃO casa lista vazia nem texto vazio",
      !mensagemConferePostagem(textoPlano, [], []) && !mensagemConferePostagem(textoPlano, [{ texto_original: "" }], []));
    t("verif: a normalização junta os espaços", normalizarTextoPostagem(" a\n\n b  c ") === "a b c");

    // (a) O caso do bug: postou e assentou, a resposta se perdeu.
    // A conferência reconhece POSTADO — pelo registro e, se o
    // assento tiver se perdido, pela mensagem no grupo. E a
    // decisão de postar continua ja_postado: nada duplica.
    t("verif (a): registro 'postado' + resposta perdida = POSTADO",
      decidirVerificacaoPostagem({ estado: { estado: "postado", em: iso(agora - 15_000), mensagemIds: ["3EB080382FF6948DC1A2A8"] }, achouNoGrupo: false, quadrasPlano: ["46"], agoraMs: agora }) === "postado");
    t("verif (a): sem registro, mas a mensagem está no grupo = POSTADO",
      decidirVerificacaoPostagem({ estado: undefined, achouNoGrupo: true, quadrasPlano: ["46"], agoraMs: agora }) === "postado");
    t("verif (a): depois de verificar postado, a rota NÃO posta de novo",
      decisaoPostagemReserva({ estado: "postado", em: iso(agora - 15_000) }, agora) === "ja_postado");

    // (b) Não postou de verdade: sem registro e sem mensagem no
    // grupo → NAO_POSTADO, e a decisão de postar segue "postar"
    // (o retry posta — uma única vez, pela idempotência).
    t("verif (b): nada no registro e nada no grupo = NAO_POSTADO",
      decidirVerificacaoPostagem({ estado: undefined, achouNoGrupo: false, quadrasPlano: ["46"], agoraMs: agora }) === "nao_postado");
    t("verif (b): NAO_POSTADO libera o retry que posta uma vez",
      decisaoPostagemReserva(undefined, agora) === "postar");

    // (c) Outra chamada ainda postando (trava fresca) e o feed
    // ainda sem a mensagem: INCERTO — a tela não declara falha.
    t("verif (c): trava 'enviando' fresca = INCERTO (não é falha)",
      decidirVerificacaoPostagem({ estado: { estado: "enviando", em: iso(agora - 20_000) }, achouNoGrupo: false, quadrasPlano: ["46"], agoraMs: agora }) === "incerto");
    t("verif (c): trava 'enviando' vencida sem mensagem = NAO_POSTADO",
      decidirVerificacaoPostagem({ estado: { estado: "enviando", em: iso(agora - TRAVA_ENVIO_RESERVA_MS - 1000) }, achouNoGrupo: false, quadrasPlano: ["46"], agoraMs: agora }) === "nao_postado");
    t("verif: parcial com todas as quadras do plano = POSTADO",
      decidirVerificacaoPostagem({ estado: { estado: "parcial", em: iso(agora - 60_000), quadras: ["46"] }, achouNoGrupo: false, quadrasPlano: ["46"], agoraMs: agora }) === "postado");
    t("verif: parcial faltando quadra = NAO_POSTADO (retry retoma)",
      decidirVerificacaoPostagem({ estado: { estado: "parcial", em: iso(agora - 60_000), quadras: ["46"] }, achouNoGrupo: false, quadrasPlano: ["46", "47"], agoraMs: agora }) === "nao_postado");
    t("verif: 'postado' fora da janela (outro evento) = NAO_POSTADO",
      decidirVerificacaoPostagem({ estado: { estado: "postado", em: iso(agora - JANELA_POSTAGEM_RESERVA_MS - 1000) }, achouNoGrupo: false, quadrasPlano: ["46"], agoraMs: agora }) === "nao_postado");
  }
  {
    // As rotas e as telas usam a conferência de verdade:
    const webhook = readFileSync(new URL("./monitoramentoWebhook.ts", import.meta.url), "utf8");
    const iniV = webhook.indexOf('router.post("/monitoramento/reservar-grupo/verificar"');
    const rotaV = iniV >= 0 ? webhook.slice(iniV, webhook.indexOf("router.post(", iniV + 10) > iniV ? webhook.indexOf("router.post(", iniV + 10) : undefined) : "";
    t("verif rota: a rota de verificar existe", iniV >= 0);
    t("verif rota: confere o feed (mon_mensagens) e o registro, e cura o assento",
      rotaV.includes("mon_mensagens") && rotaV.includes("mensagemConferePostagem") && rotaV.includes("decidirVerificacaoPostagem") && rotaV.includes('estado: "postado"'), rotaV.slice(0, 80));
    t("verif rota: a chave é a MESMA da postagem (carimbo compartilhado)",
      rotaV.includes("carimboDaReserva") && webhook.includes("const carimboDaReserva"), rotaV.slice(0, 80));
    const central = readFileSync(new URL("../src/monitoramento/CentralMonitoramento.tsx", import.meta.url), "utf8");
    t("verif tela: a Central verifica antes de declarar falha",
      central.includes("reservar-grupo/verificar") && central.includes("verificarPostagemReserva") && central.includes("inconfirmado"), central.slice(0, 0));
    t("verif tela: o cartão de NÃO CONFIRMADO existe e o de falhou segue pros casos de verdade",
      central.includes("não consegui confirmar o post no grupo") && central.includes("Reserva feita, mas a mensagem do grupo falhou"), central.slice(0, 0));
    const noGrupo = readFileSync(new URL("../src/monitoramento/reservaNoGrupo.ts", import.meta.url), "utf8");
    t("verif tela: o Reservar de Empreendimentos também verifica (mesmo furo)",
      noGrupo.includes("reservar-grupo/verificar") && noGrupo.includes("verificarNoGrupo") && noGrupo.includes("Não consegui confirmar se a mensagem saiu no grupo"), noGrupo.slice(0, 0));
  }

  console.log(`\n${n - f}/${n}`);
  if (f) process.exit(1);
})();
