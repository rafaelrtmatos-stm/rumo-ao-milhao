// ============================================================
// Extras da aba WhatsApp (26/12/2026): recibos (enviada/entregue/lida),
// aviso de ligação, notificação com o sistema fechado e tela do grupo.
// As rotas usam as mesmas travas da conversa (deps vem do Monitoramento).
// Tabelas mon_recibos, mon_ligacoes e mon_push: só o servidor lê e grava.
// ============================================================
import type { Router } from "express";
import { clienteServicoSupabase, gravarChaveConfigCompartilhada, lerConfigCompartilhada } from "./configCompartilhada.js";
import { jidDoParticipante, numeroParaWhatsapp } from "./whatsappContatos.js";
import { numeroDoContato } from "./numeroContato.js";

export type Entrega = "enviada" | "entregue" | "lida";
const lista = (d: any): any[] => (Array.isArray(d) ? d : d ? [d] : []);
export const nomeEvento = (e: unknown) => String(e || "").toLowerCase().replace(/_/g, ".");

export function statusEntrega(bruto: unknown): Entrega | null {
  const t = String(bruto ?? "").trim().toUpperCase();
  if (t === "2" || t === "SERVER_ACK" || t === "SENT") return "enviada";
  if (t === "3" || t === "DELIVERY_ACK" || t === "DELIVERED") return "entregue";
  if (t === "4" || t === "5" || t === "READ" || t === "PLAYED") return "lida";
  return null;
}

export interface Recibo { mensagemId: string; quem: string; status: Entrega; em: string }
/** Avisos de entrega/leitura das mensagens que EU enviei. No grupo vem um
 *  por pessoa; na individual, `quem` fica vazio. */
export function extrairRecibos(body: any): Recibo[] {
  if (nomeEvento(body?.event) !== "messages.update") return [];
  const saida: Recibo[] = [];
  for (const u of lista(body?.data)) {
    if ((u?.fromMe ?? u?.key?.fromMe) === false) continue;
    const id = u?.keyId || u?.key?.id || u?.messageId;
    const status = statusEntrega(u?.status ?? u?.update?.status);
    const jid = String(u?.remoteJid || u?.key?.remoteJid || "");
    if (typeof id !== "string" || !id || !status || jid.endsWith("@broadcast") || jid.endsWith("@newsletter")) continue;
    const quem = String(u?.participant || u?.key?.participant || u?.userJid || "").replace(/:\d+@/, "@");
    // Grupo sem dizer quem: não dá para saber de quem é.
    if (jid.endsWith("@g.us") && !quem && status !== "enviada") continue;
    saida.push({ mensagemId: id, quem: jid.endsWith("@g.us") ? quem : "", status, em: new Date().toISOString() });
  }
  return saida;
}

/** O tracinho da mensagem. Azul no grupo só quando todos leram. */
export function entregaDaMensagem(
  r: { entregues: number; lidos: number } | undefined, em: string, desde: string, pessoas: number
): Entrega | undefined {
  if (r && r.lidos >= Math.max(1, pessoas)) return "lida";
  if (r && r.entregues > 0) return "entregue";
  // Antes de o sistema receber recibos não dá para saber: sem tracinho.
  return desde && em >= desde ? "enviada" : undefined;
}

export interface Ligacao { id: string; fase: "tocando" | "fim"; status: string; jid: string; lid: string; video: boolean; em: string }
const FIM = new Set(["accept", "reject", "timeout", "terminate", "ended"]);
export function extrairLigacoes(body: any): Ligacao[] {
  if (nomeEvento(body?.event) !== "call") return [];
  const saida: Ligacao[] = [];
  for (const c of lista(body?.data)) {
    const status = String(c?.status || "").toLowerCase();
    const fase = status === "offer" || status === "ringing" ? "tocando" : FIM.has(status) ? "fim" : null;
    if (!c?.id || c.isGroup || !fase) continue;
    const de = String(c.from || c.chatId || "").replace(/:\d+@/, "@");
    const jid = [de, c.callerPn, c.fromPn, c.senderPn, c.phoneNumber, c.remoteJidAlt].map(String).find((v) => v.endsWith("@s.whatsapp.net")) || "";
    const d = c.date ? new Date(typeof c.date === "number" && c.date < 1e11 ? c.date * 1000 : c.date) : new Date();
    saida.push({ id: String(c.id), fase, status, jid, lid: de.endsWith("@lid") ? de : "", video: !!c.isVideo, em: (Number.isFinite(d.getTime()) ? d : new Date()).toISOString() });
  }
  return saida;
}

export type DesfechoLigacao = "tocando" | "atendida" | "recusada" | "nao_atendida" | "encerrada";
/** O desfecho que o evento gravado conta (botão de chamadas, 29/12/2026):
 *  é o status do evento de FIM que a Evolution mandou — nada além disso.
 *  Sem evento de fim e já passou o toque (60s), ninguém atendeu no que o
 *  sistema enxerga: "nao_atendida". */
export function desfechoLigacao(
  l: { status?: string | null; em: string; fim_em?: string | null },
  agora: number = Date.now()
): DesfechoLigacao {
  if (l.fim_em) {
    const s = String(l.status || "").toLowerCase();
    if (s === "accept") return "atendida";
    if (s === "reject") return "recusada";
    if (s === "timeout") return "nao_atendida";
    return "encerrada";
  }
  return agora - Date.parse(l.em) < 60_000 ? "tocando" : "nao_atendida";
}

const EVENTOS = ["MESSAGES_UPDATE", "MESSAGES_DELETE", "CALL", "MESSAGES_EDITED"];
/** Monta o novo cadastro do aviso da Evolution com os eventos que faltam,
 *  sem mexer no resto. null = não falta nada ou não é seguro mexer. */
export function webhookComEventos(atual: any, segredo: string): { corpo: any } | { motivo: string } {
  const w = atual?.webhook && typeof atual.webhook === "object" ? atual.webhook : atual;
  if (!w || typeof w.url !== "string" || !/^https?:\/\//.test(w.url) || w.enabled === false) return { motivo: "sem_cadastro" };
  if (!Array.isArray(w.events) || !w.events.length) return { motivo: "eventos_desconhecidos" };
  const faltam = EVENTOS.filter((e) => !w.events.includes(e));
  if (!faltam.length) return { motivo: "completo" };
  // Sem enxergar o segredo, regravar poderia apagá-lo e parar tudo.
  if (!segredo || !`${decodeURIComponent(w.url)} ${JSON.stringify(w.headers || {})}`.includes(segredo)) return { motivo: "segredo_nao_visivel" };
  return {
    corpo: {
      webhook: {
        enabled: true, url: w.url, ...(w.headers ? { headers: w.headers } : {}),
        byEvents: !!(w.webhookByEvents ?? w.byEvents), base64: !!(w.webhookBase64 ?? w.base64),
        events: [...w.events, ...faltam],
      },
    },
  };
}

type Resp = { ok: boolean; status: number; json: any };
export interface DepsExtras {
  exigirUsuario: (req: any, res: any) => any;
  exigirAdmin: (req: any, res: any) => any;
  /** null = pode ver; senão, o motivo. */
  podeVer: (u: any, jid: string) => Promise<{ status: number; error: string } | null>;
  base: () => { instancia: string } | null;
  get: (c: string) => Promise<Resp>;
  post: (c: string, b: unknown, ms: number) => Promise<Resp>;
  registros: (jid: string, n: number) => Promise<any[]>;
  nomes: () => Promise<(jid: string) => string>;
  numeroConectado: () => Promise<string>;
  foto: (jid: string) => Promise<string | null>;
  fotosParticipantes: () => Promise<Record<string, { url: string | null; em: string }>>;
  guardarFotos: (f: Record<string, { url: string | null; em: string }>) => void;
  esquecerGrupos: () => void;
  dono: () => Promise<string | null>;
}

export function criarWhatsappExtras(router: Router, d: DepsExtras) {
  const db = clienteServicoSupabase;
  const inst = () => encodeURIComponent(d.base()?.instancia || "");

  // ── Recibos ───────────────────────────────────────────────
  async function gravarRecibos(rs: Recibo[]) {
    const s = db();
    if (!s) return;
    for (const r of rs) {
      if (r.status === "enviada") continue;
      const campo = r.status === "lida" ? "lida_em" : "entregue_em";
      const linha = { mensagem_id: r.mensagemId, quem: r.quem };
      // Só a primeira hora vale; um aviso repetido não muda nada.
      await s.from("mon_recibos").upsert({ ...linha, [campo]: r.em }, { onConflict: "mensagem_id,quem", ignoreDuplicates: true });
      await s.from("mon_recibos").update({ [campo]: r.em }).match(linha).is(campo, null);
    }
    inicio = inicio || rs[0]?.em || "";
  }
  let inicio = "", inicioLidoEm = 0;
  async function desdeQuando(): Promise<string> {
    if (inicio || Date.now() - inicioLidoEm < 60_000) return inicio;
    inicioLidoEm = Date.now();
    const s = db();
    const pegar = async (c: "entregue_em" | "lida_em") => (await s!.from("mon_recibos").select(c).not(c, "is", null).order(c).limit(1)).data?.[0] as any;
    if (s) {
      const a = (await pegar("entregue_em"))?.entregue_em, b = (await pegar("lida_em"))?.lida_em;
      inicio = [a, b].filter(Boolean).map((x: string) => new Date(x).toISOString()).sort()[0] || "";
    }
    return inicio;
  }
  /** Tracinhos de várias mensagens minhas de uma vez. */
  async function entregas(minhas: Array<{ id: string; em: string; pessoas: number }>): Promise<Map<string, Entrega>> {
    const saida = new Map<string, Entrega>();
    const s = db();
    if (!s || !minhas.length) return saida;
    try {
      const [desde, r] = await Promise.all([desdeQuando(), s.rpc("mon_resumo_recibos", { p_ids: minhas.map((m) => m.id) })]);
      const por = new Map<string, any>(((r.data || []) as any[]).map((x) => [x.mensagem_id, { entregues: Number(x.entregues), lidos: Number(x.lidos) }]));
      for (const m of minhas) {
        const e = entregaDaMensagem(por.get(m.id), new Date(m.em).toISOString(), desde, m.pessoas);
        if (e) saida.set(m.id, e);
      }
    } catch { /* sem tracinho é melhor que tracinho errado */ }
    return saida;
  }

  async function grupoInfo(jid: string): Promise<any | null> {
    const r = await d.get(`/group/findGroupInfos/${inst()}?groupJid=${encodeURIComponent(jid)}`).catch(() => null);
    return r?.json?.id ? r.json : r?.json?.data || null;
  }

  router.get("/whatsapp/conversas/:jid/mensagens/:id/dados", async (req: any, res: any) => {
    const u = d.exigirUsuario(req, res);
    if (!u) return;
    const jid = decodeURIComponent(String(req.params.jid)), id = String(req.params.id);
    const nao = await d.podeVer(u, jid);
    if (nao) return res.status(nao.status).json({ error: nao.error });
    const regs = await d.registros(jid, 500);
    const m = regs.find((r) => r.mensagemId === id);
    if (!m?.deMim) return res.status(404).json({ error: "Só dá para ver os dados das mensagens que você enviou." });
    const s = db();
    const { data } = s ? await s.from("mon_recibos").select("quem, entregue_em, lida_em").eq("mensagem_id", id).limit(1000) : { data: [] as any[] };
    const linhas = (data || []) as any[];
    const semDados = !linhas.length && !((await desdeQuando()) && new Date(m.em).toISOString() >= inicio);
    if (!jid.endsWith("@g.us")) {
      const r = linhas[0];
      return res.json({ ok: true, semDados, lida: r?.lida_em || null, entregue: r?.entregue_em || r?.lida_em || null });
    }
    const [info, fotos, nomes] = await Promise.all([grupoInfo(jid), d.fotosParticipantes(), d.nomes()]);
    const falou = new Map<string, string>(regs.filter((r) => r.remetenteNome && r.remetenteJid).map((r) => [r.remetenteJid, r.remetenteNome]));
    const parts: any[] = Array.isArray(info?.participants) ? info.participants : [];
    const pessoas = linhas.filter((l) => l.quem).map((l) => {
      const p = parts.find((x) => x?.id === l.quem || x?.lid === l.quem || jidDoParticipante(x) === l.quem);
      const tel = jidDoParticipante(p) || jidDoParticipante({ id: l.quem });
      return {
        jid: l.quem, nome: falou.get(l.quem) || falou.get(String(p?.id)) || (tel && (nomes(tel) || numeroDoContato(tel))) || "Sem nome",
        fotoUrl: fotos[l.quem]?.url || fotos[String(p?.id)]?.url || null, entregue: l.entregue_em || l.lida_em, lida: l.lida_em,
      };
    });
    return res.json({ ok: true, semDados, pessoas });
  });

  // ── Foto de quem mandou o áudio ───────────────────────────
  router.get("/whatsapp/conversas/:jid/fotos-audio", async (req: any, res: any) => {
    const u = d.exigirUsuario(req, res);
    if (!u) return;
    const jid = decodeURIComponent(String(req.params.jid));
    const nao = await d.podeVer(u, jid);
    if (nao) return res.status(nao.status).json({ error: nao.error });
    const [regs, numero] = await Promise.all([d.registros(jid, 300), d.numeroConectado().catch(() => "")]);
    const audios = regs.filter((r) => r.tipoMidia === "audio");
    const fotos: Record<string, string> = {};
    const minha = audios.some((a) => a.deMim) && numero ? await d.foto(`${numero}@s.whatsapp.net`).catch(() => null) : null;
    if (jid.endsWith("@g.us")) {
      const cache = await d.fotosParticipantes();
      const quem = [...new Set(audios.filter((a) => !a.deMim && a.remetenteJid).map((a) => a.remetenteJid as string))].reverse();
      // Poucas por vez: o WhatsApp recusa quando pede muitas juntas.
      const faltam = quem.filter((j) => !cache[j]?.url && Date.now() - (Date.parse(cache[j]?.em || "") || 0) > 6 * 3600_000).slice(0, 4);
      await Promise.all(faltam.map(async (j) => { cache[j] = { url: await d.foto(j).catch(() => null), em: new Date().toISOString() }; }));
      if (faltam.length) d.guardarFotos(cache);
      for (const a of audios) { const f = cache[a.remetenteJid]?.url; if (f && !a.deMim) fotos[a.mensagemId] = f; }
    }
    return res.json({ ok: true, minha, fotos });
  });

  // ── Ligações ──────────────────────────────────────────────
  async function telefoneDoCodigo(lid: string): Promise<string> {
    for (const [rota, corpo] of [["findContacts", { where: { remoteJid: lid } }], ["findMessages", { where: { key: { remoteJid: lid } }, limit: 5 }]] as const) {
      const r = await d.post(`/chat/${rota}/${inst()}`, corpo, 4000).catch(() => null);
      const linhas: any[] = Array.isArray(r?.json) ? r!.json : r?.json?.messages?.records || [];
      for (const x of linhas) {
        if ((x?.remoteJid || x?.key?.remoteJid) !== lid) continue;
        const alt = [x?.remoteJidAlt, x?.key?.remoteJidAlt, x?.key?.senderPn, x?.phoneNumber].map(String).find((v) => v.endsWith("@s.whatsapp.net"));
        if (alt) return alt;
      }
    }
    return "";
  }
  /** Campainha: o sistema aberto busca a ligação. Vai sem nome nem número. */
  async function tocarCampainha() {
    const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL, chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !chave) return;
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST", headers: { apikey: chave, authorization: `Bearer ${chave}`, "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: "wa-avisos", event: "ligacao", payload: {} }] }), signal: AbortSignal.timeout(4000),
    }).catch(() => null);
  }
  async function tratarLigacoes(ls: Ligacao[]) {
    const s = db();
    if (!s) return;
    for (const l of ls) {
      if (l.fase === "fim") {
        if (l.status === "reject") {
          // "Recusada" junto com o toque é o aparelho do servidor, não você.
          const { data } = await s.from("mon_ligacoes").select("em").eq("id", l.id).maybeSingle();
          if (!data || Date.now() - Date.parse((data as any).em) < 5000) continue;
        }
        await s.from("mon_ligacoes").update({ status: l.status, fim_em: new Date().toISOString() }).eq("id", l.id).is("fim_em", null);
        await tocarCampainha();
        continue;
      }
      const jid = l.jid || (l.lid ? await telefoneDoCodigo(l.lid) : "");
      const nome = jid ? (await d.nomes())(jid) : "";
      // Tocou duas vezes a mesma ligação (offer e ringing): vale uma.
      const { data } = await s.from("mon_ligacoes").upsert({ id: l.id, jid, nome, video: l.video, em: new Date().toISOString() }, { onConflict: "id", ignoreDuplicates: true }).select("id");
      if (!data?.length) continue;
      await Promise.all([
        tocarCampainha(),
        enviarPush({ titulo: `Ligação ${l.video ? "de vídeo " : ""}no WhatsApp`, corpo: nome || (jid ? numeroDoContato(jid) : "Contato desconhecido"), tag: `ligacao-${l.id}`, jid }),
      ]);
    }
  }
  router.get("/whatsapp/ligacao", async (req: any, res: any) => {
    if (!d.exigirAdmin(req, res)) return;
    const s = db();
    if (!s) return res.json({ ok: true, ligacao: null });
    const { data } = await s.from("mon_ligacoes").select("id, jid, nome, video, em").is("fim_em", null)
      .gte("em", new Date(Date.now() - 60_000).toISOString()).order("em", { ascending: false }).limit(1);
    const l: any = data?.[0];
    return res.json({ ok: true, ligacao: l ? { ...l, numero: l.jid ? numeroDoContato(l.jid) : "", fotoUrl: l.jid ? await d.foto(l.jid).catch(() => null) : null } : null });
  });

  /** Histórico de chamadas (botão de telefone da aba WhatsApp,
   *  29/12/2026): quem ligou, quando e o desfecho que o evento
   *  trouxe. Só leitura da mon_ligacoes — a captura é do webhook
   *  (tratarLigacoes) e funciona com o sistema fechado. */
  router.get("/whatsapp/ligacoes", async (req: any, res: any) => {
    if (!d.exigirAdmin(req, res)) return;
    const s = db();
    if (!s) return res.json({ ok: true, ligacoes: [] });
    const limite = Math.min(100, Math.max(1, Number(req.query?.limite) || 50));
    const { data } = await s.from("mon_ligacoes").select("id, jid, nome, video, em, fim_em, status")
      .order("em", { ascending: false }).limit(limite);
    let resolverNome: ((jid: string) => string) | null = null;
    try { resolverNome = await d.nomes(); } catch { /* nome salvo na hora já serve */ }
    const agora = Date.now();
    const ligacoes = ((data || []) as any[])
      .slice()
      .sort((a, b) => Date.parse(b.em) - Date.parse(a.em))
      .map((l) => ({
        id: l.id,
        jid: l.jid || "",
        nome: l.nome || (l.jid && resolverNome ? resolverNome(l.jid) : "") || "",
        numero: l.jid ? numeroDoContato(l.jid) : "",
        video: !!l.video,
        em: l.em,
        fimEm: l.fim_em || null,
        desfecho: desfechoLigacao(l, agora),
      }));
    return res.json({ ok: true, ligacoes });
  });

  // ── Notificação com o sistema fechado ─────────────────────
  async function chavesPush(): Promise<{ publicKey: string; privateKey: string } | null> {
    const s = db();
    if (!s) return null;
    const ler = async () => (await s.from("mon_push").select("dados").eq("chave", "chaves").maybeSingle()).data as any;
    const ja = await ler();
    if (ja) return ja.dados;
    const { default: webpush } = await import("web-push");
    await s.from("mon_push").upsert({ chave: "chaves", dados: webpush.generateVAPIDKeys() }, { onConflict: "chave", ignoreDuplicates: true });
    return (await ler())?.dados || null;
  }
  async function enviarPush(p: { titulo: string; corpo: string; tag: string; jid?: string }, so?: string): Promise<number> {
    const s = db(), k = await chavesPush().catch(() => null);
    if (!s || !k) return 0;
    const { data } = await s.from("mon_push").select("chave, dados").neq("chave", "chaves").limit(50);
    const { default: webpush } = await import("web-push");
    let n = 0;
    await Promise.all(((data || []) as any[]).filter((x) => !so || x.chave === so).map(async (x) => {
      try {
        await webpush.sendNotification(x.dados, JSON.stringify(p), {
          vapidDetails: { subject: "https://github.com/rafaelrtmatos-stm/rumo-ao-milhao", ...k }, TTL: 60, urgency: "high", timeout: 6000,
        });
        n++;
      } catch (e: any) {
        // Aparelho que tirou a permissão: sai da lista.
        if (e?.statusCode === 404 || e?.statusCode === 410) await s.from("mon_push").delete().eq("chave", x.chave);
      }
    }));
    return n;
  }
  router.get("/whatsapp/avisos", async (req: any, res: any) => {
    if (!d.exigirAdmin(req, res)) return;
    const k = await chavesPush().catch(() => null);
    return k ? res.json({ ok: true, chave: k.publicKey }) : res.status(503).json({ error: "Não consegui preparar os avisos agora." });
  });
  router.post("/whatsapp/avisos", async (req: any, res: any) => {
    const u = d.exigirAdmin(req, res);
    if (!u) return;
    const i = req.body?.inscricao, s = db();
    if (!s) return res.status(503).json({ error: "Não consegui salvar agora." });
    if (typeof i?.endpoint !== "string" || !/^https:\/\//.test(i.endpoint)) return res.status(400).json({ error: "Este aparelho não aceitou os avisos." });
    if (req.body?.desligar === true) {
      await s.from("mon_push").delete().eq("chave", i.endpoint);
      return res.json({ ok: true });
    }
    if (!i.keys?.p256dh || !i.keys?.auth) return res.status(400).json({ error: "Este aparelho não aceitou os avisos." });
    const { error } = await s.from("mon_push").upsert({ chave: i.endpoint, user_id: u.id, dados: { endpoint: i.endpoint, keys: i.keys } });
    if (error) return res.status(502).json({ error: "Não consegui salvar agora. Tente de novo." });
    const n = await enviarPush({ titulo: "Avisos de ligação ligados", corpo: "Quando alguém ligar no WhatsApp, o aviso chega aqui.", tag: "teste" }, i.endpoint);
    return res.json({ ok: true, chegou: n > 0 });
  });

  // ── Garante que o WhatsApp avise entrega, leitura, apagada e ligação ─
  let conferidoEm = 0;
  async function garantirEventos() {
    if (Date.now() - conferidoEm < 6 * 3600_000 || !d.base()) return;
    conferidoEm = Date.now();
    const chave = "monitoramentoWebhookEventos";
    const salvo: any = (await lerConfigCompartilhada())?.[chave];
    if (salvo?.resultado === "completo" && Date.now() - Date.parse(salvo.em) < 24 * 3600_000) return;
    const achar = async () => (await d.get(`/webhook/find/${inst()}`)).json;
    let resultado = "falhou", eventos: string[] = [];
    try {
      const antes = await achar();
      const novo = webhookComEventos(antes, process.env.MONITORAMENTO_WEBHOOK_SECRET || "");
      if ("motivo" in novo) resultado = novo.motivo;
      else {
        const r = await d.post(`/webhook/set/${inst()}`, novo.corpo, 10_000);
        const w = await achar();
        const x = w?.webhook || w;
        const igual = x?.url === novo.corpo.webhook.url && JSON.stringify(x?.headers || null) === JSON.stringify(novo.corpo.webhook.headers || null) && x?.enabled !== false;
        if (r.ok && igual) resultado = "completo";
        else {
          // Não ficou como devia: volta ao que era.
          const v = antes?.webhook || antes;
          await d.post(`/webhook/set/${inst()}`, { webhook: { ...novo.corpo.webhook, events: v.events } }, 10_000);
          resultado = `desfeito_${r.status}`;
        }
      }
      const f = await achar();
      eventos = (f?.webhook || f)?.events || [];
    } catch { /* tenta de novo depois */ }
    await gravarChaveConfigCompartilhada(chave, { em: new Date().toISOString(), resultado, eventos });
  }

  // ── Tela do grupo ─────────────────────────────────────────
  async function souAdminDoGrupo(jid: string, info: any): Promise<{ admin: boolean; dentro: boolean }> {
    const [numero, regs] = await Promise.all([d.numeroConectado().catch(() => ""), d.registros(jid, 500).catch(() => [])]);
    const meus = new Set<string>([numero ? `${numero}@s.whatsapp.net` : "", ...regs.filter((r) => r.deMim && r.remetenteJid).map((r) => r.remetenteJid)].filter(Boolean));
    const eu = (info?.participants || []).find((p: any) => meus.has(String(p?.id)) || meus.has(String(p?.lid)) || meus.has(jidDoParticipante(p)));
    return { dentro: !!eu, admin: eu?.admin === "admin" || eu?.admin === "superadmin" };
  }
  async function permissoes(u: any, jid: string, info: any) {
    const e = u.isAdmin ? await souAdminDoGrupo(jid, info) : { admin: false, dentro: false };
    return { gerir: e.admin, editar: e.admin || (e.dentro && info?.restrict === false) };
  }
  router.get("/whatsapp/grupos/:jid/dados", async (req: any, res: any) => {
    const u = d.exigirUsuario(req, res);
    if (!u) return;
    const jid = decodeURIComponent(String(req.params.jid));
    const nao = jid.endsWith("@g.us") ? await d.podeVer(u, jid) : { status: 400, error: "Isso é só de grupo." };
    if (nao) return res.status(nao.status).json({ error: nao.error });
    const info = await grupoInfo(jid);
    if (!info) return res.status(502).json({ error: "O WhatsApp não respondeu agora. Tente de novo." });
    return res.json({
      ok: true, jid, nome: info.subject || "", descricao: info.desc || "", fotoUrl: info.pictureUrl || null,
      membros: info.participants?.length || info.size || 0, soAdminEscreve: !!info.announce, soAdminEdita: !!info.restrict,
      ...(await permissoes(u, jid, info)),
    });
  });
  router.get("/whatsapp/grupos/:jid/convite", async (req: any, res: any) => {
    const u = d.exigirAdmin(req, res);
    if (!u) return;
    const jid = decodeURIComponent(String(req.params.jid));
    const nao = await d.podeVer(u, jid);
    if (nao) return res.status(nao.status).json({ error: nao.error });
    const r = await d.get(`/group/inviteCode/${inst()}?groupJid=${encodeURIComponent(jid)}`).catch(() => null);
    const link = r?.json?.inviteUrl || (r?.json?.inviteCode ? `https://chat.whatsapp.com/${r.json.inviteCode}` : "");
    return link ? res.json({ ok: true, link }) : res.status(502).json({ error: "O WhatsApp não deu o link do convite. Só administrador do grupo consegue." });
  });
  router.get("/whatsapp/conversas/:jid/busca", async (req: any, res: any) => {
    const u = d.exigirUsuario(req, res);
    if (!u) return;
    const jid = decodeURIComponent(String(req.params.jid));
    const nao = await d.podeVer(u, jid);
    if (nao) return res.status(nao.status).json({ error: nao.error });
    const s = db(), dono = await d.dono();
    const midia = req.query?.midia === "1", q = String(req.query?.q || "").trim().slice(0, 80);
    if (!s || !dono || (!midia && q.length < 2)) return res.json({ ok: true, itens: [] });
    let c = s.from("mon_mensagens").select("mensagem_id, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento").eq("user_id", dono).eq("grupo_jid", jid);
    c = midia ? c.in("tipo_midia", ["imagem", "video", "documento"]) : c.neq("tipo_midia", "apagada").ilike("texto_original", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
    const { data, error } = await c.order("recebida_em", { ascending: false }).limit(midia ? 90 : 50);
    if (error) return res.status(502).json({ error: "Não consegui buscar agora. Tente de novo." });
    return res.json({
      ok: true,
      itens: ((data || []) as any[]).map((m) => ({
        id: m.mensagem_id, autor: m.remetente_nome || "", texto: m.texto_original || "", tipoMidia: m.tipo_midia, em: m.recebida_em, deMim: m.resultado?.deMim === true,
        nomeArquivo: m.documento?.nomeArquivo || m.resultado?.nomeArquivo || undefined, mimeArquivo: m.documento?.mimeType || m.resultado?.mimeType || undefined,
      })),
    });
  });
  router.post("/whatsapp/grupos/:jid/editar", async (req: any, res: any) => {
    const u = d.exigirAdmin(req, res);
    if (!u) return;
    const jid = decodeURIComponent(String(req.params.jid)), acao = String(req.body?.acao || ""), valor = String(req.body?.valor ?? "").trim();
    const nao = jid.endsWith("@g.us") ? await d.podeVer(u, jid) : { status: 400, error: "Isso é só de grupo." };
    if (nao) return res.status(nao.status).json({ error: nao.error });
    const info = await grupoInfo(jid);
    if (!info) return res.status(502).json({ error: "O WhatsApp não respondeu agora. Nada foi mudado." });
    const p = await permissoes(u, jid, info);
    const dado = acao === "nome" || acao === "descricao" || acao === "foto";
    if (!(dado ? p.editar : p.gerir)) return res.status(403).json({ error: "O seu número não é administrador deste grupo. Nada foi mudado." });
    let rota = "", corpo: any = { groupJid: jid };
    if (acao === "nome") {
      if (!valor || valor.length > 100) return res.status(400).json({ error: "O nome precisa ter de 1 a 100 letras." });
      rota = "updateGroupSubject"; corpo.subject = valor;
    } else if (acao === "descricao") {
      if (valor.length > 2048) return res.status(400).json({ error: "A descrição passou de 2048 letras." });
      rota = "updateGroupDescription"; corpo.description = valor;
    } else if (acao === "foto") {
      const b = valor.replace(/^data:image\/jpeg;base64,/, "");
      if (!/^[A-Za-z0-9+/]+=*$/.test(b) || b.length < 100 || b.length > 3_000_000) return res.status(400).json({ error: "Não consegui usar essa foto. Escolha outra." });
      rota = "updateGroupPicture"; corpo.image = b;
    } else if (acao === "config") {
      if (!["announcement", "not_announcement", "locked", "unlocked"].includes(valor)) return res.status(400).json({ error: "Opção inválida." });
      rota = "updateSetting"; corpo.action = valor;
    } else if (acao === "adicionar") {
      const n = numeroParaWhatsapp(valor);
      if (!n) return res.status(400).json({ error: "Digite o número com DDD. Exemplo: 93 99999-9999." });
      rota = "updateParticipant"; corpo = { ...corpo, action: "add", participants: [n] };
    } else return res.status(400).json({ error: "Opção inválida." });
    const r = await d.post(`/group/${rota}/${inst()}?groupJid=${encodeURIComponent(jid)}`, corpo, 20_000).catch(() => null);
    if (!r?.ok) return res.status(502).json({ error: "O WhatsApp não aceitou a mudança. Confira o grupo e tente de novo." });
    if (acao === "adicionar") {
      const st = String((r.json?.updateParticipants || r.json?.participants || lista(r.json))[0]?.status || "");
      if (st && st !== "200") {
        return res.status(409).json({ error: st === "409" ? "Essa pessoa já está no grupo." : st === "403" ? "Essa pessoa não deixa ser adicionada em grupos. Mande o link do convite para ela." : "O WhatsApp não adicionou essa pessoa. Mande o link do convite para ela." });
      }
    }
    d.esquecerGrupos();
    return res.json({ ok: true });
  });

  return { gravarRecibos, entregas, tratarLigacoes, garantirEventos };
}
