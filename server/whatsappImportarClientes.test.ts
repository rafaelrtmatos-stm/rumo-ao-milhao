// Importar histórico também das conversas de clientes (26/12/2026):
// as da lista do WhatsApp, as do código interno e as já gravadas aqui.
// Rodar com:  npx tsx server/whatsappImportarClientes.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "importar-whats-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

const LID = "111222333444555@lid", ANA = "559391111111@s.whatsapp.net", LIA = "559393333333@s.whatsapp.net";
const gravadas: any[] = [{ id: `${LIA}:v1`, mensagem_id: "v1", grupo_jid: LIA, recebida_em: "2026-12-23T10:00:00Z", remetente_nome: "Lia", deMim: "false" }];
const srvFalso = async (f: (p: URL, corpo: any, met: string) => any) => {
  const s = http.createServer(async (q, r) => {
    let b = ""; for await (const c of q) b += c;
    const o = f(new URL(q.url || "/", "http://x"), b ? JSON.parse(b) : null, q.method || "GET");
    const so = String(q.headers.accept || "").includes("pgrst.object");
    r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(so && Array.isArray(o) ? o[0] ?? null : o));
  });
  await new Promise<void>((k) => s.listen(0, k));
  return `http://127.0.0.1:${(s.address() as any).port}`;
};
const banco = await srvFalso((u, corpo, met) => {
  if (!u.pathname.endsWith("/mon_mensagens")) return u.pathname.endsWith("/app_config") ? [{ data: {} }] : [];
  if (met !== "GET") { gravadas.push(...[corpo].flat()); return []; }
  const g = u.searchParams.get("grupo_jid") || "";
  return g.startsWith("eq.") ? gravadas.filter((m) => m.grupo_jid === g.slice(3)) : gravadas;
});
const zap = await srvFalso((u, corpo) => {
  if (u.pathname.startsWith("/chat/findChats/")) return [{ remoteJid: LID, pushName: "Ana", lastMessage: { key: { remoteJidAlt: ANA } } }, { remoteJid: "77@lid" }];
  if (u.pathname.startsWith("/chat/findMessages/") && corpo.where.key.remoteJid === LID)
    return { messages: { pages: 1, records: [{ key: { id: "A1", remoteJid: LID, fromMe: false }, pushName: "Ana", message: { conversation: "antiga" }, messageTimestamp: 1766000000 }] } };
  return [];
});
Object.assign(process.env, { SUPABASE_URL: banco, VITE_SUPABASE_URL: banco, SUPABASE_SERVICE_ROLE_KEY: "x", MONITORAMENTO_USER_ID: "11111111-1111-4111-8111-111111111111", EVOLUTION_API_URL: zap, EVOLUTION_API_KEY: "x", EVOLUTION_INSTANCE_NAME: "m" });
const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const app = express(); app.use(express.json());
app.use("/api", createMonitoramentoRouter((() => ({ id: "u", email: "a@b", isAdmin: true })) as any));
const srv = app.listen(0); await new Promise((r) => srv.once("listening", r));
const imp = async (corpo: any) => (await fetch(`http://127.0.0.1:${(srv.address() as any).port}/api/whatsapp/importar-historico`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json() as any;
const lista = await imp({ listar: true });
const ana = lista.alvos?.find((a: any) => a.jid === ANA), lia = lista.alvos?.find((a: any) => a.jid === LIA);
teste("cliente do código interno entra pelo telefone", ana?.codigo === LID && ana?.nome === "Ana", JSON.stringify(lista));
teste("cliente já gravado aqui entra", lia?.nome === "Lia", JSON.stringify(lia));
teste("código sem telefone fica fora", lista.alvos?.length === 2, JSON.stringify(lista.alvos));
const r1 = await imp({ jid: ANA, codigo: LID });
const nova = gravadas.find((m) => m.mensagem_id === "A1");
teste("mensagem antiga gravada na conversa certa", r1.importadas === 1 && nova?.grupo_jid === ANA && nova?.texto_original === "antiga", JSON.stringify([r1, nova]));
const r2 = await imp({ jid: ANA, codigo: LID });
teste("rodar de novo não duplica", r2.importadas === 0 && r2.jaExistiam === 1, JSON.stringify(r2));
console.log(`\n${total - falhas}/${total}`);
process.exit(falhas ? 1 : 0);
