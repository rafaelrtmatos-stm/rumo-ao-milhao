// Painel de consumo, contador para reconectar, histórico completo e a
// lista de grupos parados (26/12/2026). Banco e WhatsApp SIMULADOS.
// npx tsx server/consumoPainel.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "consumo-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

const { resumirSupabase, lerDadosVm, comandoDaVm, createConsumoPainelRouter } = await import("./consumoPainel.js");
const r0 = resumirSupabase({ banco: 100, arquivos: { mapas: 5, "monitoramento-pdfs": 9, x: 1, y: 2 } });
teste("soma os arquivos e junta o resto", r0.arquivos.usado === 17 && r0.partes.map((p: any) => p.nome).join() === "PDFs dos grupos,Mapas,Outros" && r0.partes[2].bytes === 3, JSON.stringify(r0));
teste("número sem sentido da VM não entra", lerDadosVm({ mem: "x", memTotal: 1, disco: 1, discoTotal: 1, cpu: 1 }) === null && lerDadosVm({ mem: 1, memTotal: 2, disco: 1, discoTotal: 2, cpu: 300 }) === null);

const G1 = "120363000000000101@g.us", G2 = "120363000000000102@g.us", G3 = "120363000000000103@g.us", dono = "11111111-1111-4111-8111-111111111111";
const cli = Array.from({ length: 810 }, (_, i) => ({ id: `c${i}`, user_id: dono, mensagem_id: `c${i}`, grupo_jid: `55939${10000000 + i}@s.whatsapp.net`, texto_original: "oi", tipo_midia: "texto", recebida_em: new Date(Date.now() - i * 1000).toISOString(), resultado: {} }));
const antiga = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const tab: Record<string, any[]> = {
  painel_vm: [], app_config: [{ user_id: "shared", data: { monitoramentoWhatsappAceites: { grupos: [G1, G2, G3], visibilidade: {} } } }],
  mon_mensagens: [...cli,
    { id: "g1", user_id: dono, mensagem_id: "g1", grupo_jid: G1, remetente_nome: "Max", texto_original: "lote 5", tipo_midia: "texto", recebida_em: antiga(50), resultado: {} },
    { id: "g2", user_id: dono, mensagem_id: "g2", grupo_jid: G2, remetente_nome: "Max", texto_original: "bom dia", tipo_midia: "texto", recebida_em: antiga(40), resultado: {} },
    { id: "g3", user_id: dono, mensagem_id: "g3", grupo_jid: G2, texto_original: null, tipo_midia: "outro", recebida_em: antiga(0.01), resultado: {} }],
};
const PK: Record<string, string[]> = { painel_vm: ["id"], app_config: ["user_id"] };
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
  const t = u.pathname.split("/").pop()!;
  if (t === "painel_consumo") return { banco: 1000, arquivos: { mapas: 10 } };
  if (t === "mon_resumo_recibos") return [];
  const l = (tab[t] ||= []);
  if (m === "GET") {
    let a = filtra(l, u.searchParams);
    if ((u.searchParams.get("order") || "").startsWith("recebida_em.desc")) a = [...a].sort((x, y) => y.recebida_em.localeCompare(x.recebida_em));
    const de = Number(u.searchParams.get("offset") || 0);
    return a.slice(de, de + Number(u.searchParams.get("limit") || 1000));
  }
  if (m === "PATCH") { const a = filtra(l, u.searchParams); a.forEach((o) => Object.assign(o, b)); return a; }
  for (const o of [b].flat()) { const ja = l.find((z) => (PK[t] || ["id"]).every((k) => z[k] === o[k])); if (!ja) l.push(o); else if (!String(h.prefer).includes("ignore-duplicates")) Object.assign(ja, o); }
  return [];
});
let estado = "open"; const ordem: string[] = []; let ajustes: any = { rejectCall: false, msgCall: "", groupsIgnore: false, alwaysOnline: true, readMessages: false, readStatus: false, syncFullHistory: false };
const zap = await servir((u, b) => {
  const p = u.pathname;
  if (p.startsWith("/instance/connectionState/")) return { instance: { state: estado } };
  if (p === "/instance/fetchInstances") return [{ name: "m", ownerJid: "5593999990000@s.whatsapp.net" }];
  if (p.startsWith("/instance/logout/")) { estado = "close"; ordem.push("logout"); return {}; }
  if (p.startsWith("/instance/connect/")) { ordem.push("qr"); return { base64: "data:x" }; }
  if (p.startsWith("/settings/find/")) return ajustes;
  if (p.startsWith("/settings/set/")) { ajustes = b; ordem.push("ajustes"); return {}; }
  if (p.startsWith("/group/fetchAllGroups/")) return [G1, G2, G3].map((id, i) => ({ id, subject: `G${i + 1}`, size: 3 }));
  return [];
});
Object.assign(process.env, { SUPABASE_URL: banco, VITE_SUPABASE_URL: banco, SUPABASE_SERVICE_ROLE_KEY: "x", MONITORAMENTO_USER_ID: dono, EVOLUTION_API_URL: zap, EVOLUTION_API_KEY: "x", EVOLUTION_INSTANCE_NAME: "m", MONITORAMENTO_WEBHOOK_SECRET: "seg" });
const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const app = express(); app.use(express.json());
const quem = ((q: any) => ({ id: "u", email: "a@b", isAdmin: q.headers.x !== "n" })) as any;
app.use("/api", createMonitoramentoRouter(quem)); app.use("/api", createConsumoPainelRouter(quem));
const srv = app.listen(0); await new Promise((r) => srv.once("listening", r));
const porta = (srv.address() as any).port;
const api = async (p: string, corpo?: any, h: any = {}) => { const r = await fetch(`http://127.0.0.1:${porta}/api/${p}`, corpo ? { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(corpo) } : { headers: h }); return { s: r.status, j: (await r.json()) as any }; };

let r = await api("whatsapp/conversas");
const u = (j: string) => r.j.grupos?.find((g: any) => g.jid === j)?.ultima;
teste("grupo parado mostra a última mensagem", u(G1)?.texto === "lote 5" && r.j.grupos.find((g: any) => g.jid === G1).naoLidas === 1, JSON.stringify(u(G1)));
teste("aviso vazio não esconde a mensagem de verdade", u(G2)?.texto === "bom dia", JSON.stringify(u(G2)));
teste("grupo sem nada continua dizendo que não tem", r.j.grupos.length === 3 && !u(G3));

teste("conectado não tem contador", !(await api("monitoramento/conexao")).j.aguarde);
await api("whatsapp/conexao/desconectar", {});
r = await api("monitoramento/conexao");
teste("depois de desconectar conta 1 minuto", r.j.aguarde > 50 && r.j.aguarde <= 60, JSON.stringify(r.j));
r = await api("monitoramento/conexao/qr", {});
teste("QR travado enquanto conta", r.s === 429 && r.j.aguarde > 50 && !ordem.includes("qr"), JSON.stringify([r, ordem]));
const agora = Date.now; Date.now = () => agora() + 61_000;
r = await api("monitoramento/conexao/qr", {});
Date.now = agora;
teste("histórico completo é ligado antes do QR, sem mexer no resto", r.j.base64 === "data:x" && ordem.join() === "logout,ajustes,qr" && ajustes.syncFullHistory === true && ajustes.alwaysOnline === true, JSON.stringify([ordem, ajustes]));

teste("corretor não vê o consumo", (await api("consumo/painel", undefined, { x: "n" })).s === 403 && (await api("consumo/vm/ligar", {}, { x: "n" })).s === 403);
r = await api("consumo/painel");
teste("sem VM ligada, não inventa", r.j.vm === null && r.j.supabase.banco.usado === 1000);
r = await api("consumo/vm/ligar", {});
const token = tab.painel_vm[0].token;
teste("comando traz a chave e o endereço", r.j.comando.includes(token) && r.j.comando.includes(`https://127.0.0.1:${porta}/api/consumo/vm`) && (await api("consumo/vm/ligar", {})).j.comando === r.j.comando);
teste("chave errada não grava", (await api("consumo/vm", { cpu: 1, mem: 1, memTotal: 2, disco: 1, discoTotal: 2 }, { "x-painel-vm": "a".repeat(48) })).s === 401 && !tab.painel_vm[0].dados);
// Roda de verdade o script que vai para a VM.
const script = comandoDaVm(`127.0.0.1:${porta}`, token).split("<<'FIM'\n")[1].split("\nFIM\n")[0].replace("https://127", "http://127").replace("http://metadata.google.internal", "http://127.0.0.1:1");
fs.writeFileSync(path.join(tmp, "s.sh"), script);
const { execFile } = await import("child_process");
const saiu = await new Promise<string>((ok) => execFile("sh", [path.join(tmp, "s.sh")], { env: { ...process.env, no_proxy: "127.0.0.1" } }, (e, o, er) => ok(o + er + (e || ""))));
r = await api("consumo/painel");
teste("o script da VM manda os números", saiu === '{"ok":true}' && r.j.vm?.memTotal > 1e8 && r.j.vm.mem < r.j.vm.memTotal && r.j.vm.discoTotal > 1e8 && r.j.vm.cpu <= 100 && !r.j.vm.parada, saiu + JSON.stringify(r.j.vm));
tab.painel_vm[0].em = antiga(1);
teste("VM calada há muito tempo avisa", (await api("consumo/painel")).j.vm.parada === true);
console.log(`\n${total - falhas}/${total}`);
process.exit(falhas ? 1 : 0);
