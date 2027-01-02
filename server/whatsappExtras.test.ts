// Tracinhos, dados da mensagem, ligação e tela do grupo (26/12/2026).
// WhatsApp e banco SIMULADOS: nada sai.  npx tsx server/whatsappExtras.test.ts
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "extras-whats-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

const G = "120363000000000101@g.us", EU = "5593999990000", ANA = "559391111111@s.whatsapp.net", LID = "111222333444555@lid";
const x = await import("./whatsappExtras.js");
// ── Contas puras
const upd = (data: any) => x.extrairRecibos({ event: "messages.update", data });
teste("recibo individual", upd({ keyId: "a", remoteJid: ANA, fromMe: true, status: "READ" })[0]?.status === "lida" && upd({ keyId: "a", remoteJid: ANA, fromMe: true, status: "READ" })[0].quem === "");
teste("recibo do grupo diz quem", x.extrairRecibos({ event: "MESSAGES_UPDATE", data: { keyId: "a", remoteJid: G, fromMe: true, participant: "559391111111:3@s.whatsapp.net", status: "DELIVERY_ACK" } })[0]?.quem === ANA);
teste("mensagem dos outros não conta", upd({ keyId: "a", remoteJid: ANA, fromMe: false, status: "READ" }).length === 0);
teste("status e apagada não são recibo", upd({ keyId: "a", remoteJid: "status@broadcast", status: "READ" }).length === 0 && upd({ keyId: "a", remoteJid: G, status: "DELETED" }).length === 0);
const D = "2026-12-26T10:00:00Z", ini = "2026-12-26T09:00:00.000Z";
teste("azul no grupo só com todos", x.entregaDaMensagem({ entregues: 3, lidos: 2 }, D, ini, 3) === "entregue" && x.entregaDaMensagem({ entregues: 3, lidos: 3 }, D, ini, 3) === "lida");
teste("mensagem antiga fica sem tracinho", x.entregaDaMensagem(undefined, "2026-12-20T10:00:00.000Z", ini, 1) === undefined && x.entregaDaMensagem(undefined, "2026-12-26T10:00:00.000Z", ini, 1) === "enviada" && x.entregaDaMensagem(undefined, D, "", 1) === undefined);
const lig = x.extrairLigacoes({ event: "call", data: [{ id: "L1", from: LID, callerPn: ANA, status: "offer", date: "2026-12-26T10:00:00Z" }, { id: "L2", isGroup: true, status: "offer" }] });
teste("ligação com telefone; de grupo não avisa", lig.length === 1 && lig[0].jid === ANA && lig[0].fase === "tocando");
const w = { enabled: true, url: "https://r.app/api/monitoramento/webhook", headers: { "x-monitoramento-secret": "seg" }, events: ["MESSAGES_UPSERT"], webhookByEvents: false, webhookBase64: true };
const nw: any = x.webhookComEventos(w, "seg");
teste("eventos que faltam entram sem mexer no resto", nw.corpo.webhook.url === w.url && nw.corpo.webhook.headers === w.headers && nw.corpo.webhook.base64 === true && nw.corpo.webhook.events.join() === "MESSAGES_UPSERT,MESSAGES_UPDATE,MESSAGES_DELETE,CALL,MESSAGES_EDITED");
teste("sem ver o segredo não mexe", (x.webhookComEventos({ ...w, headers: null }, "seg") as any).motivo === "segredo_nao_visivel" && (x.webhookComEventos(null, "seg") as any).motivo === "sem_cadastro" && (x.webhookComEventos({ ...w, events: ["MESSAGES_UPDATE", "MESSAGES_DELETE", "CALL", "MESSAGES_EDITED"] }, "seg") as any).motivo === "completo");

// ── Banco e WhatsApp de mentira
const agora = new Date().toISOString();
const tab: Record<string, any[]> = {
  mon_mensagens: [
    { id: `${G}:M1`, mensagem_id: "M1", grupo_jid: G, remetente_jid: `${EU}@s.whatsapp.net`, remetente_nome: "Eu", texto_original: "mapa novo", tipo_midia: "texto", recebida_em: agora, resultado: { deMim: true } },
    { id: `${G}:M2`, mensagem_id: "M2", grupo_jid: G, remetente_jid: `${EU}@s.whatsapp.net`, remetente_nome: "Eu", texto_original: "segredo meu", tipo_midia: "apagada", recebida_em: agora, resultado: { deMim: true, tipoAntes: "texto" } },
    { id: `${G}:M3`, mensagem_id: "M3", grupo_jid: G, remetente_jid: LID, remetente_nome: "Ana", texto_original: "da ana", tipo_midia: "apagada", recebida_em: agora, resultado: {} },
    { id: `${ANA}:M4`, mensagem_id: "M4", grupo_jid: ANA, remetente_nome: "Eu", texto_original: "oi", tipo_midia: "texto", recebida_em: agora, resultado: { deMim: true } },
  ], mon_recibos: [], mon_ligacoes: [], mon_push: [], app_config: [{ user_id: "shared", data: { monitoramentoWhatsappAceites: { grupos: [G], visibilidade: { u2: [G] } }, monitoramentoWhatsappResponder: {} } }],
};
const PK: Record<string, string[]> = { mon_recibos: ["mensagem_id", "quem"], mon_ligacoes: ["id"], mon_push: ["chave"], app_config: ["user_id"], mon_mensagens: ["id"] };
const pushes: any[] = [], mudancas: any[] = [], enviados: any[] = [];
let admin: string | null = "admin", restrito = true, soltarEventos: any = { ...w };
const servir = async (f: (u: URL, b: any, m: string, h: any) => any) => {
  const s = http.createServer(async (q, r) => {
    let b = ""; for await (const c of q) b += c;
    const o = f(new URL(q.url || "/", "http://x"), b ? JSON.parse(b) : null, q.method || "GET", q.headers);
    const cod = o?.__s || 200, so = String(q.headers.accept || "").includes("pgrst.object");
    r.writeHead(cod, { "content-type": "application/json" }); r.end(JSON.stringify(so && Array.isArray(o) ? o[0] ?? null : o ?? null));
  });
  await new Promise<void>((k) => s.listen(0, k));
  return `http://127.0.0.1:${(s.address() as any).port}`;
};
const filtra = (l: any[], p: URLSearchParams) => l.filter((o) => [...p].every(([k, v]) => {
  if (["select", "order", "limit", "offset", "on_conflict", "columns", "or"].includes(k)) return true;
  const val = k.includes("->>") ? o[k.split("->>")[0]]?.[k.split("->>")[1]] : o[k];
  if (v === "is.null") return val == null;
  if (v === "not.is.null") return val != null;
  if (v.startsWith("eq.")) return String(val) === v.slice(3);
  if (v.startsWith("neq.")) return String(val) !== v.slice(4);
  if (v.startsWith("gte.")) return String(val) >= v.slice(4);
  if (v.startsWith("like.%")) return String(val).endsWith(v.slice(6));
  if (v.startsWith("ilike.")) return String(val).toLowerCase().includes(v.slice(6).replace(/%/g, "").toLowerCase());
  if (v.startsWith("in.(")) return v.slice(4, -1).replace(/"/g, "").split(",").includes(String(val));
  return true;
}));
const banco = await servir((u, b, m, h) => {
  if (u.pathname.includes("/realtime/")) { pushes.push(b); return {}; }
  const t = u.pathname.split("/").pop()!;
  if (t === "mon_resumo_recibos") return b.p_ids.map((id: string) => { const r = tab.mon_recibos.filter((z) => z.mensagem_id === id); return { mensagem_id: id, entregues: r.length, lidos: r.filter((z) => z.lida_em).length }; }).filter((z: any) => z.entregues);
  const l = (tab[t] ||= []);
  if (m === "GET") return filtra(l, u.searchParams);
  if (m === "PATCH") { const a = filtra(l, u.searchParams); a.forEach((o) => Object.assign(o, b)); return a; }
  if (m === "DELETE") { tab[t] = l.filter((o) => !filtra(l, u.searchParams).includes(o)); return []; }
  const pref = String(h.prefer || ""), novas: any[] = [];
  for (const o of [b].flat()) {
    const ja = l.find((z) => (PK[t] || ["id"]).every((k) => z[k] === o[k]));
    if (ja) { if (!pref.includes("ignore-duplicates")) Object.assign(ja, o); } else { l.push(o); novas.push(o); }
  }
  return novas;
});
const info = () => ({ id: G, subject: "GRUPO", desc: "Bem-vindo", restrict: restrito, announce: false, size: 3, participants: [{ id: "77@lid", phoneNumber: `${EU}@s.whatsapp.net`, admin }, { id: LID, phoneNumber: ANA, admin: null }, { id: "88@lid", admin: null }] });
const zap = await servir((u, b) => {
  const p = u.pathname;
  if (p.startsWith("/instance/connectionState/")) return { instance: { state: "open" } };
  if (p === "/instance/fetchInstances") return [{ name: "m", ownerJid: `${EU}@s.whatsapp.net` }];
  if (p.startsWith("/group/findGroupInfos/")) return info();
  if (p.startsWith("/group/fetchAllGroups/")) return [info()];
  if (p.startsWith("/group/inviteCode/")) return { inviteCode: "abc" };
  if (p.startsWith("/webhook/find/")) return soltarEventos;
  if (p.startsWith("/webhook/set/")) { const n = b.webhook; soltarEventos = { enabled: n.enabled, url: n.url, headers: n.headers, events: n.events, webhookByEvents: n.byEvents, webhookBase64: n.base64 }; return {}; }
  if (p.startsWith("/group/updateParticipant/")) { mudancas.push([p.split("/")[2], b]); return { updateParticipants: [{ status: b.participants[0].endsWith("3") ? "403" : "200" }] }; }
  if (p.startsWith("/group/update")) { mudancas.push([p.split("/")[2], b]); return { update: "success" }; }
  if (p.startsWith("/message/") || p.startsWith("/chat/deleteMessage")) { enviados.push([p.split("/")[2], b]); return { key: { id: `E${enviados.length}` } }; }
  if (p.startsWith("/chat/fetchProfilePictureUrl/")) return { profilePictureUrl: `https://pps.whatsapp.net/${b?.number}.jpg` };
  return [];
});
Object.assign(process.env, { SUPABASE_URL: banco, VITE_SUPABASE_URL: banco, SUPABASE_SERVICE_ROLE_KEY: "x", MONITORAMENTO_USER_ID: "11111111-1111-4111-8111-111111111111", EVOLUTION_API_URL: zap, EVOLUTION_API_KEY: "x", EVOLUTION_INSTANCE_NAME: "m", MONITORAMENTO_WEBHOOK_SECRET: "seg" });
for (const m of tab.mon_mensagens) m.user_id = process.env.MONITORAMENTO_USER_ID;
const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const app = express(); app.use(express.json({ limit: "5mb" }));
app.use("/api", createMonitoramentoRouter((q: any) => ({ id: q.headers.x === "n" ? "u2" : "u1", email: "a@b", isAdmin: q.headers.x !== "n" }) as any));
const srv = app.listen(0); await new Promise((r) => srv.once("listening", r));
const api = async (p: string, corpo?: any, quem = "", rota = "whatsapp") => {
  const r = await fetch(`http://127.0.0.1:${(srv.address() as any).port}/api/${rota}/${p}`, corpo ? { method: "POST", headers: { "content-type": "application/json", x: quem, "x-monitoramento-secret": "seg" }, body: JSON.stringify(corpo) } : { headers: { x: quem } });
  return { s: r.status, j: (await r.json()) as any };
};
const hook = (event: string, data: any) => api("webhook", { event, data }, "", "monitoramento");
const conv = (jid: string, quem = "") => api(`conversas/${encodeURIComponent(jid)}/mensagens`, undefined, quem);
const m = (r: any, id: string) => r.j.mensagens?.find((z: any) => z.id === id);

let r = await conv(G);
teste("antes dos recibos, sem tracinho", r.s === 200 && m(r, "M1") && !m(r, "M1").entrega, JSON.stringify(r).slice(0, 300));
teste("administrador ainda vê o que apagou", m(r, "M2").texto === "segredo meu" && m(r, "M2").tipoMidia === "apagada");
teste("apagada dos outros continua escondida", m(r, "M3").texto === "");
r = await conv(G, "n");
teste("corretor não vê o texto apagado", r.s === 200 && m(r, "M2").texto === "" && !m(r, "M2").tipoAntes, JSON.stringify(m(r, "M2")));
await hook("messages.update", { keyId: "M1", remoteJid: G, fromMe: true, participant: LID, status: "DELIVERY_ACK" });
await hook("messages.update", { keyId: "M1", remoteJid: G, fromMe: true, participant: "88@lid", status: "DELIVERY_ACK" });
await hook("messages.update", { keyId: "M1", remoteJid: G, fromMe: true, participant: LID, status: "READ" });
await hook("messages.update", { keyId: "M4", remoteJid: "9@lid", fromMe: true, status: "READ" });
r = await api(`conversas/${encodeURIComponent(G)}/mensagens/M1/dados`);
const ana = r.j.pessoas?.find((p: any) => p.jid === LID);
teste("dados do grupo: quem leu e quem recebeu", r.j.pessoas?.length === 2 && ana?.nome === "Ana" && !!ana.lida && !!ana.entregue && !r.j.pessoas.find((p: any) => p.jid === "88@lid").lida, JSON.stringify(r.j));
r = await api(`conversas/${encodeURIComponent(ANA)}/mensagens/M4/dados`);
teste("dados da individual", !!r.j.lida && !!r.j.entregue, JSON.stringify(r.j));
teste("dados só das minhas", (await api(`conversas/${encodeURIComponent(G)}/mensagens/M3/dados`)).s === 404);
teste("tracinho azul na individual", m(await conv(ANA), "M4").entrega === "lida");
r = await api("conversas");
// Os avisos são conferidos por trás, sem segurar a lista (31/12/2026).
for (let i = 0; i < 40 && !soltarEventos.events.includes("CALL"); i++) await new Promise((ok) => setTimeout(ok, 50));
teste("lista traz o tracinho e liga os avisos do WhatsApp", r.j.clientes?.[0]?.ultima?.entrega === "lida" && soltarEventos.events.includes("CALL") && soltarEventos.headers["x-monitoramento-secret"] === "seg", JSON.stringify([r.j.clientes?.[0], soltarEventos]));

// Ligação
await hook("call", { id: "C1", from: ANA, status: "offer" }); await hook("call", { id: "C1", from: ANA, status: "ringing" }); await hook("call", { id: "C1", from: ANA, status: "reject" });
r = await api("ligacao");
teste("ligação toca uma vez só", r.j.ligacao?.jid === ANA && tab.mon_ligacoes.length === 1 && pushes.filter((p: any) => JSON.stringify(p).includes('"ligacao"')).length === 1, JSON.stringify([r.j, pushes.length]));
teste("campainha vai sem nome nem número", !/5593|Ana/.test(JSON.stringify(pushes)));
teste("corretor não recebe ligação", (await api("ligacao", undefined, "n")).s === 403);
await hook("call", { id: "C1", from: ANA, status: "timeout" });
teste("parou de tocar: some", (await api("ligacao")).j.ligacao === null);

// Histórico de chamadas (29/12/2026): desfecho e rota /whatsapp/ligacoes
const DF = x.desfechoLigacao, T0 = Date.parse("2026-12-26T10:00:00Z");
teste("desfecho pelo evento de fim", DF({ status: "accept", em: "2026-12-26T10:00:00Z", fim_em: "2026-12-26T10:03:00Z" }, T0) === "atendida" && DF({ status: "reject", em: "2026-12-26T10:00:00Z", fim_em: "2026-12-26T10:00:20Z" }, T0) === "recusada" && DF({ status: "timeout", em: "2026-12-26T10:00:00Z", fim_em: "2026-12-26T10:00:45Z" }, T0) === "nao_atendida" && DF({ status: "terminate", em: "2026-12-26T10:00:00Z", fim_em: "2026-12-26T10:05:00Z" }, T0) === "encerrada");
teste("sem fim: tocando é só no minuto; depois, não atendida", DF({ status: "tocando", em: "2026-12-26T10:00:00Z", fim_em: null }, T0 + 30_000) === "tocando" && DF({ status: "tocando", em: "2026-12-26T10:00:00Z", fim_em: null }, T0 + 3600_000) === "nao_atendida");
await hook("call", { id: "C2", from: ANA, status: "offer" });
await hook("call", { id: "C2", from: ANA, status: "accept" });
tab.mon_ligacoes.push({ id: "C0", jid: ANA, nome: "Ana", video: true, em: new Date(Date.now() - 2 * 3600_000).toISOString(), fim_em: null, status: "tocando" });
r = await api("ligacoes");
teste("histórico: mais nova primeiro, com desfecho e número", r.s === 200 && r.j.ligacoes?.length === 3 && r.j.ligacoes[0].id === "C2" && r.j.ligacoes[0].desfecho === "atendida" && r.j.ligacoes[1].id === "C1" && r.j.ligacoes[1].desfecho === "nao_atendida" && r.j.ligacoes[2].id === "C0" && r.j.ligacoes[2].desfecho === "nao_atendida" && r.j.ligacoes[2].video === true && r.j.ligacoes[0].numero === "(93) 99111-1111", JSON.stringify(r.j).slice(0, 400));
teste("histórico é só do administrador", (await api("ligacoes", undefined, "n")).s === 403);
r = await api("avisos");
teste("chave dos avisos fica igual", r.s === 200 && r.j.chave.length > 60 && (await api("avisos")).j.chave === r.j.chave && !JSON.stringify(r.j).includes(tab.mon_push[0].dados.privateKey), JSON.stringify(r));

// Individual
r = await api("apagar", { jid: ANA, mensagemId: "M4" });
teste("apaga para todos na individual e guarda", r.s === 200 && enviados[0][0] === "deleteMessageForEveryone" && m(await conv(ANA), "M4").tipoAntes === "texto" && m(await conv(ANA), "M4").texto === "oi", JSON.stringify(r));
teste("corretor não apaga na individual", (await api("apagar", { jid: ANA, mensagemId: "M4" }, "n")).s === 403);
r = await api("enviar", { jid: ANA, texto: "resposta", citadaId: "M4" });
teste("responde em cima na individual", r.s === 200 && enviados[1][1].quoted?.key?.id === "M4", JSON.stringify(enviados[1]));
r = await api("fixados", { tipo: "favorita", jid: ANA, mensagemId: "M4", fixar: true });
teste("favorita e desfavorita", r.j.fixados.favoritas[ANA][0] === "M4" && !(await api("fixados", { tipo: "favorita", jid: ANA, mensagemId: "M4", fixar: false })).j.fixados.favoritas[ANA], JSON.stringify(r.j));

// Grupo
const g = `grupos/${encodeURIComponent(G)}`;
r = await api(`${g}/dados`);
teste("admin do grupo pode tudo", r.j.gerir && r.j.editar && r.j.descricao === "Bem-vindo" && r.j.membros === 3, JSON.stringify(r.j));
teste("corretor só vê", (await api(`${g}/dados`, undefined, "n")).j.editar === false && (await api(`${g}/editar`, { acao: "nome", valor: "X" }, "n")).s === 403 && mudancas.length === 0);
r = await api(`${g}/editar`, { acao: "nome", valor: "Novo" });
teste("muda o nome", r.s === 200 && mudancas[0][0] === "updateGroupSubject" && mudancas[0][1].subject === "Novo", JSON.stringify([r, mudancas]));
teste("adiciona sem mandar convite", (await api(`${g}/editar`, { acao: "adicionar", valor: "93 99222-2222" })).s === 200 && mudancas[1][1].action === "add" && !("inviteOnAddFailure" in mudancas[1][1]));
teste("quem não deixa ser adicionado: explica", /link do convite/.test((await api(`${g}/editar`, { acao: "adicionar", valor: "93 99222-2223" })).j.error));
teste("opção errada não passa", (await api(`${g}/editar`, { acao: "config", valor: "leave" })).s === 400 && (await api(`${g}/editar`, { acao: "foto", valor: "http://x" })).s === 400);
teste("link do convite", (await api(`${g}/convite`)).j.link === "https://chat.whatsapp.com/abc");
admin = null; const antes = mudancas.length;
teste("sem ser admin do grupo: nada muda", (await api(`${g}/dados`)).j.editar === false && (await api(`${g}/editar`, { acao: "nome", valor: "Y" })).s === 403 && mudancas.length === antes);
restrito = false;
r = await api(`${g}/dados`);
teste("grupo aberto: muda dados, não membros", r.j.editar === true && r.j.gerir === false && (await api(`${g}/editar`, { acao: "adicionar", valor: "93 99222-2222" })).s === 403);
r = await api(`conversas/${encodeURIComponent(G)}/busca?q=mapa`);
teste("busca acha e não traz apagada", r.j.itens?.length === 1 && (await api(`conversas/${encodeURIComponent(G)}/busca?q=segredo`)).j.itens.length === 0, JSON.stringify(r.j));

console.log(`\n${total - falhas}/${total}`);
process.exit(falhas ? 1 : 0);
