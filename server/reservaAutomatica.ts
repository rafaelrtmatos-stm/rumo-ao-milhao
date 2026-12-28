// ─────────────────────────────────────────────────────────────
// RESERVAR AUTOMÁTICO (pacote do Rafael, 27/12/2026)
// A ponte do site (api/reservar-lote.js) avisa aqui quando um
// cliente conclui uma reserva. Com a opção "Reservar automático"
// LIGADA no mapa de reservas do empreendimento:
//   · lote que estava LIVRE → posta a marcação no(s) grupo(s) onde
//     o mapa daquele empreendimento roda, no formato dele de 5
//     linhas (Lote / Quadra / Empreendimento / Vendido /
//     Rafael Tavares), uma mensagem por quadra;
//   · ~5s depois do cadastro, o cliente recebe o CARTÃO PIX como
//     IMAGEM no WhatsApp (a arte da Geo Florestal), com o copia e
//     cola na legenda e o QR já com o valor da entrada;
//   · reserva ATIVA do Rafael comprada pelo "Vender meus
//     reservados" recebe o Pix, mas NUNCA vai pro grupo.
// Com a opção desligada, este endpoint não faz NADA — o fluxo de
// hoje segue intacto. Chave Pix e beneficiário: fonte única
// (server/pixFonte.ts). Envio: Evolution, instância monitoramento
// (o número dele), pelas mesmas variáveis do Monitoramento.
// ─────────────────────────────────────────────────────────────
import { Router } from "express";
import { timingSafeEqual } from "crypto";
import { clienteServicoSupabase, lerConfigCompartilhada } from "./configCompartilhada.js";
import { encontrarEmpreendimento } from "./cadastroMapaPontos.js";
import { normalizarConfigMapa } from "./mapaReservas.js";
import { pixDaConfig, payloadPix, formatarChavePix, formatarValorPix, nomeExibicao, type PixFonte } from "./pixFonte.js";
import { resolverUsuarioDonoMonitoramento } from "./monitoramentoWebhook.js";

export const SQL_RESERVA_AUTOMATICA = `
  ALTER TABLE "reservas_site" ADD COLUMN IF NOT EXISTS "automatico_em" timestamptz;
`;

const CODIGO_RE = /^[a-z0-9]{24}$/;
const CHAVE_RE = /^[A-Za-z0-9 ._]{1,12}-[A-Za-z0-9 ._]{1,12}$/;

// ── Formato da marcação no grupo (o dele, conferido nas mensagens
//    reais dele: "Lote 11, 12 e 13\nQuadra 37\nPaes de Carvalho\n
//    Vendido\nRafael Tavares") ──────────────────────────────────
export function listaDeLotes(lotes: string[]): string {
  const l = lotes.map(String);
  if (l.length <= 1) return l[0] || "";
  if (l.length === 2) return `${l[0]} e ${l[1]}`;
  return `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`;
}

export interface LoteQl { quadra: string; lote: string }

/** Uma mensagem por quadra, 5 linhas, sem nenhuma linha a mais. */
export function montarTextosMarcacao(lotes: LoteQl[], nomeGrupo: string): string[] {
  const porQuadra = new Map<string, string[]>();
  for (const l of lotes) {
    const q = String(l.quadra);
    porQuadra.set(q, [...(porQuadra.get(q) || []), String(l.lote)]);
  }
  return [...porQuadra.entries()].map(
    ([q, ls]) => `Lote ${listaDeLotes(ls)}\nQuadra ${q}\n${nomeGrupo}\nVendido\nRafael Tavares`
  );
}

/** Rótulo dos lotes pro cartão Pix: "Quadra 37 · Lote 9",
 *  "Quadra 37 · Lotes 11, 12 e 13", "Quadra 37 · Lote 9 · Quadra 36 · Lote 2". */
export function rotuloLotes(lotes: LoteQl[]): string {
  const porQuadra = new Map<string, string[]>();
  for (const l of lotes) porQuadra.set(String(l.quadra), [...(porQuadra.get(String(l.quadra)) || []), String(l.lote)]);
  return [...porQuadra.entries()]
    .map(([q, ls]) => `Quadra ${q} · Lote${ls.length > 1 ? "s" : ""} ${listaDeLotes(ls)}`)
    .join(" · ");
}

/** Entrada do cadastro salvo: a linha canônica "ENTRADA: R$ 500,00 + 100x DE R$ 300,00". */
export function valorEntradaDaMensagem(mensagem: string): number | null {
  const m = String(mensagem || "").match(/ENTRADA:\s*R\$\s*([\d.]+,\d{2})/i);
  if (!m) return null;
  const v = Number(m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Telefone do cliente → só dígitos com o 55 do Brasil. */
export function normalizarTelefoneBr(tel: unknown): string | null {
  let d = String(tel || "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  return d.length === 12 || d.length === 13 ? d : null;
}

// ── Evolution (mesmas variáveis do Monitoramento) ─────────────
function evolutionBase(): { url: string; key: string; instancia: string } | null {
  const url = (process.env.EVOLUTION_API_URL || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  if (!url || !key) return null;
  return { url, key, instancia: process.env.EVOLUTION_INSTANCE_NAME || "monitoramento" };
}

async function evolutionPost(caminho: string, corpo: unknown, timeoutMs = 12000): Promise<{ ok: boolean; status: number }> {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base.url}${caminho}`, {
      method: "POST",
      headers: { apikey: base.key, "content-type": "application/json" },
      body: JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    return { ok: r.ok, status: r.status };
  } finally {
    clearTimeout(timer);
  }
}

export async function enviarTextoEvolution(jid: string, texto: string) {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  return evolutionPost(`/message/sendText/${base.instancia}`, { number: jid, text: texto });
}

export async function enviarImagemEvolution(numero: string, base64: string, legenda: string) {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  return evolutionPost(`/message/sendMedia/${base.instancia}`, {
    number: numero,
    mediatype: "image",
    media: base64,
    caption: legenda,
    fileName: "pix-entrada.png",
  });
}

// ── Cartão Pix como IMAGEM (a arte da Geo Florestal) ──────────
export interface DadosCartaoPix {
  valor: number;
  payload: string;
  pix: PixFonte;
  empreendimentoNome: string;
  lotesRotulo: string;
}

export function dadosDoCartao(pix: PixFonte, valor: number, empreendimentoNome: string, lotes: LoteQl[]): DadosCartaoPix {
  return {
    valor,
    payload: payloadPix(pix, valor, `Entrada ${rotuloLotes(lotes)} ${empreendimentoNome}`.slice(0, 50)),
    pix,
    empreendimentoNome: nomeExibicao(empreendimentoNome),
    lotesRotulo: rotuloLotes(lotes),
  };
}

export function montarLegendaPix(d: DadosCartaoPix): string {
  return (
    `Pagamento da entrada — ${d.empreendimentoNome} · ${d.lotesRotulo}\n` +
    `Valor: ${formatarValorPix(d.valor)}\n\n` +
    `Chave Pix (copia e cola):\n${d.payload}`
  );
}

/** Desenha o cartão (canvas do servidor). Se o canvas não estiver
 *  disponível no ambiente, devolve o QR sozinho (via "qr") — a
 *  legenda carrega valor, chave e beneficiário do mesmo jeito. */
export async function renderizarCartaoPix(d: DadosCartaoPix): Promise<{ base64: string; via: "cartao" | "qr" }> {
  const QRCode = (await import("qrcode")).default;
  const qrBuf: Buffer = await QRCode.toBuffer(d.payload, { width: 520, margin: 2 });
  try {
    // Se o módulo nativo travar ao carregar no servidor, o cartão cai
    // pro QR sozinho em vez de pendurar o pedido (visto no ar: a
    // conferência da arte estourou os 30s da função).
    const { createCanvas, loadImage } = await Promise.race([
      import("canvas"),
      new Promise<never>((_, rejeita) => setTimeout(() => rejeita(new Error("canvas_lento")), 8000)),
    ]);
    const W = 840, H = 1240;
    const cv = createCanvas(W, H);
    const ctx: any = cv.getContext("2d");
    const centro = (texto: string, y: number, fonte: string, cor: string, maxLarg = W - 80) => {
      let tam = Number((fonte.match(/(\d+)px/) || [])[1] || 32);
      ctx.font = fonte;
      while (ctx.measureText(texto).width > maxLarg && tam > 16) {
        tam -= 2;
        ctx.font = fonte.replace(/(\d+)px/, `${tam}px`);
      }
      ctx.fillStyle = cor;
      ctx.textAlign = "center";
      ctx.fillText(texto, W / 2, y);
    };
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    // Faixa verde da marca
    ctx.fillStyle = "#0B5A34";
    ctx.fillRect(0, 0, W, 168);
    centro("GEO FLORESTAL", 82, "bold 58px sans-serif", "#ffffff");
    centro(
      `IMOBILIÁRIA · ${d.pix.cidade.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()}`,
      132, "25px sans-serif", "rgba(255,255,255,0.85)"
    );
    centro("Pagamento da entrada", 252, "bold 42px sans-serif", "#14213d");
    centro(`${d.empreendimentoNome} · ${d.lotesRotulo}`, 296, "28px sans-serif", "#64748b");
    centro(formatarValorPix(d.valor), 386, "bold 68px sans-serif", "#0B5A34");
    // QR dentro de uma caixinha com borda
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.strokeRect(W / 2 - 290, 424, 580, 580);
    const qrImg = await loadImage(qrBuf);
    ctx.drawImage(qrImg, W / 2 - 260, 454, 520, 520);
    const chaveFmt = formatarChavePix(d.pix.chave);
    const ehCnpj = chaveFmt.replace(/\D/g, "").length === 14 && chaveFmt.includes("/");
    centro(ehCnpj ? "Chave Pix (CNPJ)" : "Chave Pix", 1058, "24px sans-serif", "#64748b");
    centro(chaveFmt, 1104, "bold 36px sans-serif", "#14213d");
    if (d.pix.nomeCartao) centro(nomeExibicao(d.pix.nomeCartao), 1158, "bold 32px sans-serif", "#14213d");
    centro(ehCnpj ? `CNPJ ${chaveFmt}` : chaveFmt, 1198, "26px sans-serif", "#64748b");
    return { base64: (cv as any).toBuffer("image/png").toString("base64"), via: "cartao" };
  } catch {
    return { base64: qrBuf.toString("base64"), via: "qr" };
  }
}

// ── Grupos onde o mapa do empreendimento roda ─────────────────
/** Grupos (JIDs) onde já houve marcação DESTE empreendimento no
 *  Monitoramento — é onde o mapa dele roda. Cruzado com os grupos
 *  liberados na configuração, quando ela existe. */
export async function gruposDoEmpreendimento(
  supabase: any,
  donoUserId: string,
  empreendimentoId: string,
  config: Record<string, any>
): Promise<{ jids: string[]; nomeGrupo: string; nomes: Record<string, string> }> {
  const { data: emps } = await supabase.from("empreendimentos").select("id, data");
  const linhas = Array.isArray(emps) ? emps : [];
  const emp = linhas.find((l: any) => String(l.id) === String(empreendimentoId));
  const nomeCadastro = String(emp?.data?.nome || "");

  const { data: nomesRows } = await supabase
    .from("mon_marcacoes")
    .select("empreendimento_id")
    .eq("user_id", donoUserId)
    .limit(2000);
  const nomesMon = [...new Set((nomesRows || []).map((r: any) => String(r.empreendimento_id || "")).filter(Boolean))];
  const canonicos = nomesMon.filter((n) => {
    try {
      return String(encontrarEmpreendimento(linhas as any, n, "")?.id || "") === String(empreendimentoId);
    } catch {
      return false;
    }
  });
  const nomeGrupo = nomeExibicao(canonicos[0] || nomeCadastro);

  let jids: string[] = [];
  if (canonicos.length) {
    const { data: marcas } = await supabase
      .from("mon_marcacoes")
      .select("mensagem_id")
      .eq("user_id", donoUserId)
      .in("empreendimento_id", canonicos)
      .limit(2000);
    const ids = [...new Set((marcas || []).map((m: any) => String(m.mensagem_id || "")).filter(Boolean))];
    const achados = new Set<string>();
    for (let i = 0; i < ids.length; i += 300) {
      const { data: msgs } = await supabase
        .from("mon_mensagens")
        .select("grupo_jid")
        .eq("user_id", donoUserId)
        .in("id", ids.slice(i, i + 300));
      for (const m of msgs || []) if (m.grupo_jid) achados.add(String(m.grupo_jid));
    }
    jids = [...achados];
  }
  const sel = config?.monitoramentoGruposSelecionados?.jids;
  if (Array.isArray(sel) && sel.length) jids = jids.filter((j) => sel.includes(j));

  const nomes: Record<string, string> = {};
  const cache = config?.monitoramentoWhatsappGruposCache?.grupos;
  if (Array.isArray(cache)) for (const g of cache) if (g?.jid) nomes[String(g.jid)] = String(g.nome || "");
  return { jids, nomeGrupo, nomes };
}

// ── O processamento em si (deps injetáveis pros testes) ───────
export interface EntradaAutomatico {
  codigo: string;
  empreendimentoId: string;
  telefone?: string;
  /** Chaves "Q-L" dos lotes que estavam LIVRES e foram marcados. */
  livres: string[];
  /** Chaves "Q-L" de reservas ATIVAS dele compradas (nunca grupo). */
  dele: string[];
  entradaValor?: number | null;
}
export interface DepsAutomatico {
  supabase: any;
  config: Record<string, any>;
  donoUserId: string | null;
  enviarTexto: (jid: string, texto: string) => Promise<{ ok: boolean; status: number }>;
  enviarImagem: (numero: string, base64: string, legenda: string) => Promise<{ ok: boolean; status: number }>;
  esperar: (ms: number) => Promise<void>;
}

const paraLotes = (chaves: string[]): LoteQl[] =>
  (chaves || [])
    .filter((k) => CHAVE_RE.test(String(k || "")))
    .map((k) => {
      const i = String(k).indexOf("-");
      return { quadra: String(k).slice(0, i), lote: String(k).slice(i + 1) };
    })
    .slice(0, 40);

export async function processarReservaAutomatica(deps: DepsAutomatico, e: EntradaAutomatico) {
  const sb = deps.supabase;
  if (!sb) return { feito: false, motivo: "sem_banco" };
  if (!CODIGO_RE.test(e.codigo || "")) return { feito: false, motivo: "codigo_invalido" };

  const { data: reserva } = await sb.from("reservas_site").select("codigo, empreendimento_id, lotes, nome, mensagem, situacao, automatico_em").eq("codigo", e.codigo).maybeSingle();
  if (!reserva) return { feito: false, motivo: "reserva_nao_encontrada" };
  if (reserva.automatico_em) return { feito: false, motivo: "ja_processado" };
  if (reserva.situacao !== "aberta") return { feito: false, motivo: "reserva_fechada" };

  const { data: mapaRow } = await sb.from("mapas_reserva").select("config, ligado").eq("empreendimento_id", e.empreendimentoId).maybeSingle();
  const cfgMapa = normalizarConfigMapa(mapaRow?.config);
  // A chave-mestra é o Mapa de reservas: desligado, nada disto existe,
  // mesmo que uma opção tenha ficado ligada da última vez.
  if (!mapaRow?.ligado || !cfgMapa.reservarAutomatico) return { feito: false, motivo: "desligado" };

  // Trava de uma vez só: quem gravou o carimbo processa; o resto lê
  // "já processado". Sem isso, dois avisos iguais postariam dobrado.
  const agoraIso = new Date().toISOString();
  const { data: claim } = await sb
    .from("reservas_site")
    .update({ automatico_em: agoraIso })
    .eq("codigo", e.codigo)
    .is("automatico_em", null)
    .select("codigo");
  if (!claim?.length) return { feito: false, motivo: "ja_processado" };

  const lotesLivres = paraLotes(e.livres);
  const lotesDele = paraLotes(e.dele);
  const resumo: any = { feito: true, grupo: null, pix: null };

  // 1) Marcação no(s) grupo(s) — só lote livre, nunca o dele.
  if (lotesLivres.length) {
    try {
      if (!deps.donoUserId) throw new Error("sem_dono");
      const g = await gruposDoEmpreendimento(sb, deps.donoUserId, e.empreendimentoId, deps.config);
      const textos = montarTextosMarcacao(lotesLivres, g.nomeGrupo);
      const envios: any[] = [];
      for (const jid of g.jids) {
        for (const texto of textos) {
          const r = await deps.enviarTexto(jid, texto).catch(() => ({ ok: false, status: 0 }));
          envios.push({ grupo: g.nomes[jid] || jid, ok: !!r.ok });
        }
      }
      resumo.grupo = { grupos: g.jids.map((j) => g.nomes[j] || j), textos, envios };
    } catch (err: any) {
      resumo.grupo = { erro: String(err?.message || err) };
    }
  }

  // 2) Cartão Pix pro cliente (~5s depois do cadastro).
  const todos = [...lotesLivres, ...lotesDele];
  const numero = normalizarTelefoneBr(e.telefone);
  if (todos.length && numero) {
    try {
      const valor = (e.entradaValor && e.entradaValor > 0 ? e.entradaValor : null) ?? valorEntradaDaMensagem(reserva.mensagem);
      const pix = pixDaConfig(deps.config);
      if (!valor) resumo.pix = { erro: "sem_valor_de_entrada" };
      else if (!pix) resumo.pix = { erro: "pix_nao_configurado" };
      else {
        const { data: empRow } = await sb.from("empreendimentos").select("data").eq("id", e.empreendimentoId).maybeSingle();
        const dados = dadosDoCartao(pix, valor, String(empRow?.data?.nome || ""), todos);
        const img = await renderizarCartaoPix(dados);
        await deps.esperar(5000);
        const r = await deps.enviarImagem(numero, img.base64, montarLegendaPix(dados));
        resumo.pix = { enviado: !!r.ok, via: img.via, valor };
      }
    } catch (err: any) {
      resumo.pix = { erro: String(err?.message || err) };
    }
  } else if (todos.length) {
    resumo.pix = { erro: "sem_telefone_valido" };
  }
  return resumo;
}

// ── Rota (a ponte chama com o segredo guardado na config) ────
export function createReservaAutomaticaRouter() {
  const router = Router();
  const autorizado = async (req: any) => {
    const cfg = await lerConfigCompartilhada();
    const segredo = String(cfg?.reservaAutomaticaSegredo || "");
    const dado = String(req.headers?.["x-reserva-automatica-segredo"] || "");
    if (segredo.length < 16 || dado.length !== segredo.length) return null;
    try {
      if (!timingSafeEqual(Buffer.from(dado), Buffer.from(segredo))) return null;
    } catch {
      return null;
    }
    return cfg as Record<string, any>;
  };

  // Caminho PRÓPRIO (não é /reservas-site/automatico): o router das
  // reservas do site tem /reservas-site/:codigo e engoliria este POST.
  router.post("/reserva-automatica", async (req: any, res: any) => {
    try {
    const cfg = await autorizado(req);
    if (!cfg) return res.status(401).json({ ok: false, erro: "nao_autorizado" });
    const supabase = clienteServicoSupabase();
    if (!supabase) return res.status(503).json({ ok: false, erro: "sem_banco" });
    const b = req.body || {};
      const r = await processarReservaAutomatica(
        {
          supabase,
          config: cfg,
          donoUserId: await resolverUsuarioDonoMonitoramento().catch(() => null),
          enviarTexto: enviarTextoEvolution,
          enviarImagem: enviarImagemEvolution,
          esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
        },
        {
          codigo: String(b.codigo || ""),
          empreendimentoId: String(b.empreendimento_id || b.empreendimentoId || ""),
          telefone: b.telefone,
          livres: Array.isArray(b.livres) ? b.livres.map(String) : [],
          dele: Array.isArray(b.dele) ? b.dele.map(String) : [],
          entradaValor: Number(b.entrada) > 0 ? Number(b.entrada) : null,
        }
      );
      return res.json({ ok: true, ...r });
    } catch (e: any) {
      console.error("[reserva-automatica]", e?.message || e);
      return res.status(502).json({ ok: false, erro: "falhou" });
    }
  });

  // Conferência da arte no ar (não envia nada): devolve o PNG do
  // cartão com dados de exemplo, pra provar que o desenho funciona
  // no servidor de verdade.
  router.get("/reserva-automatica/cartao-teste", async (req: any, res: any) => {
    try {
      const cfg = await autorizado(req);
      if (!cfg) return res.status(401).json({ ok: false, erro: "nao_autorizado" });
      const pix = pixDaConfig(cfg);
      if (!pix) return res.status(503).json({ ok: false, erro: "pix_nao_configurado" });
      const dados = dadosDoCartao(pix, 500, "Paes de Carvalho 2ª Etapa", [{ quadra: "37", lote: "9" }]);
      const img = await renderizarCartaoPix(dados);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("X-Cartao-Via", img.via);
      return res.send(Buffer.from(img.base64, "base64"));
    } catch (e: any) {
      console.error("[reserva-automatica/cartao-teste]", e?.message || e);
      return res.status(502).json({ ok: false, erro: "falhou" });
    }
  });
  return router;
}
