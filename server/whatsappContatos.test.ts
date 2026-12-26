// Nova conversa, integrante do grupo, envio individual, fotos aos poucos,
// links e consumo da Vercel (26/12/2026). WhatsApp SIMULADO: nada sai.
// Rodar com:  npx tsx server/whatsappContatos.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "contatos-whats-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

const G = "120363000000000101@g.us";
const LID = "111222333444555@lid", LID2 = "999888777666555@lid";
const ANA = "559391111111@s.whatsapp.net", NOVO = "559392222222@s.whatsapp.net";
const enviados: any[] = [];
let aoMesmoTempo = 0, pico = 0;
const stub = http.createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const corpo = b ? JSON.parse(b) : {}, p = req.url || "/";
  const json = (o: any, c = 200) => { res.writeHead(c, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (p.startsWith("/instance/connectionState/")) return json({ instance: { state: "open" } });
  if (p.startsWith("/group/fetchAllGroups/")) return json([{ id: G, subject: "GRUPO", size: 3 }]);
  if (p.startsWith("/group/findGroupInfos/")) return json({ id: G, participants: [{ id: LID, phoneNumber: ANA, admin: null }, { id: LID2, admin: "admin" }] });
  if (p.startsWith("/chat/whatsappNumbers/")) return json(corpo.numbers.map((n: string) => ({ number: n, exists: n === "5593992222222", jid: n === "5593992222222" ? NOVO : `${n}@s.whatsapp.net` })));
  if (p.startsWith("/chat/fetchProfilePictureUrl/")) {
    aoMesmoTempo++; pico = Math.max(pico, aoMesmoTempo);
    await new Promise((r) => setTimeout(r, 5)); aoMesmoTempo--;
    return json({ profilePictureUrl: `https://pps.whatsapp.net/${corpo.number}.jpg` });
  }
  if (p.startsWith("/message/sendText/")) { enviados.push(corpo); return json({ key: { id: `E${enviados.length}` } }); }
  if (p.startsWith("/chat/findChats/")) return json([{ remoteJid: LID, pushName: "Ana", lastMessage: { key: { remoteJidAlt: ANA } } }, { remoteJid: LID2 }, { remoteJid: NOVO, pushName: "Novo" }]);
  return json([]);
});
await new Promise<void>((r) => stub.listen(0, r));
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(stub.address() as any).port}`;
process.env.EVOLUTION_API_KEY = "x"; process.env.EVOLUTION_INSTANCE_NAME = "m";
const express = (await import("express")).default;
const { createMonitoramentoRouter, extrairMensagensEvolution } = await import("./monitoramentoWebhook.js");
const c = await import("./whatsappContatos.js");
const { separarLinks } = await import("../src/whatsapp/links.js");
const { agregarCobrancasVercel, explicarRecusaVercel } = await import("./vercelConsumo.js");
const app = express(); app.use(express.json());
app.use("/api", createMonitoramentoRouter((q: any) => ({ id: q.headers.x === "n" ? "u2" : "u1", email: "a@b", isAdmin: q.headers.x !== "n" }) as any));
const srv = app.listen(0); await new Promise((r) => srv.once("listening", r));
const api = async (p: string, corpo?: any, x = "") => {
  const r = await fetch(`http://127.0.0.1:${(srv.address() as any).port}/api/whatsapp/${p}`, corpo ? { method: "POST", headers: { "content-type": "application/json", x }, body: JSON.stringify(corpo) } : { headers: { x } });
  return { s: r.status, j: (await r.json()) as any };
};
const ac = await api("permissoes", { gruposAceitos: [G] });
teste("grupo aceito", ac.s === 200, JSON.stringify(ac));

let r = await api("contato", { numero: "(93) 99222-2222" });
teste("nova conversa pelo número", r.s === 200 && r.j.jid === NOVO, JSON.stringify(r));
r = await api("contato", { numero: "93 98888-0000" });
teste("número sem WhatsApp avisa", r.s === 404 && /não tem WhatsApp/.test(r.j.error));
r = await api("contato", { numero: "123" });
teste("número incompleto avisa", r.s === 400);
teste("corretor não abre conversa", (await api("contato", { numero: "93992222222" }, "n")).s === 403);
r = await api("contato", { participante: LID, nome: "Ana", grupo: G });
teste("integrante pelo código vira telefone", r.j.jid === ANA, JSON.stringify(r));
r = await api("contato", { participante: ANA, nome: "Ana" });
teste("integrante com telefone abre direto", r.j.jid === ANA);
r = await api("contato", { participante: LID2, nome: "Beto", grupo: G });
teste("sem número: explica o que fazer", r.s === 404 && /Nova conversa/.test(r.j.error), JSON.stringify(r));

const m = `conversas/${encodeURIComponent(NOVO)}/mensagens`;
r = await api(m);
teste("conversa vazia abre e deixa escrever", r.s === 200 && r.j.possoResponder === true && r.j.mensagens.length === 0 && !!r.j.numero, JSON.stringify(r));
r = await api("enviar", { jid: NOVO, texto: "oi", lotes: [{ quadra: "1", lote: "1" }], marcar: { tipo: "venda" } });
teste("administrador envia no individual", r.s === 200 && enviados.length === 1 && enviados[0].number === NOVO, JSON.stringify(r) + JSON.stringify(enviados));
r = await api(m);
teste("a enviada aparece na conversa", r.j.mensagens.length === 1 && r.j.mensagens[0].deMim && r.j.mensagens[0].texto === "oi", JSON.stringify(r.j.mensagens));
teste("corretor não envia no individual", (await api("enviar", { jid: NOVO, texto: "oi" }, "n")).s === 403 && enviados.length === 1);
teste("outro tipo de conversa recusa", (await api("enviar", { jid: LID, texto: "oi" })).s === 400 && enviados.length === 1);

// Importar histórico: clientes entram, inclusive os do código interno
// Fotos
const em = { a: new Date().toISOString() };
teste("foto boa e recente não é pedida de novo; nova é", c.fotosParaBuscar(["a", "z"], { a: "https://x/1.jpg" }, em, 9).join() === "z");
teste("sem foto há pouco espera", c.fotosParaBuscar(["a"], { a: null }, em, 9).length === 0);
teste("limite por rodada", c.fotosParaBuscar(["1", "2", "3"], {}, {}, 2).length === 2);
teste("foto vencida não vale", !c.fotoValida("https://x/1.jpg?oe=5F000000") && c.fotoValida("https://x/1.jpg?oe=7F000000"));
await c.emFila([...Array(20).keys()], 3, (i) => fetch(`${process.env.EVOLUTION_API_URL}/chat/fetchProfilePictureUrl/m`, { method: "POST", body: JSON.stringify({ number: i }) }).then((x) => void x.text()));
teste("no máximo 3 fotos por vez", pico <= 4 && pico > 1, String(pico));
teste("código interno não vira telefone", c.jidDoParticipante({ id: LID }) === "");
teste("DDD e país", c.numeroParaWhatsapp("093 99222-2222") === "5593992222222" && c.numeroParaWhatsapp("+1 415 555 0100") === "14155550100");

// Links
const L = (t: string) => separarLinks(t).filter((x) => x.url).map((x) => x.url).join(" ");
teste("link com ponto final", L("Veja https://a.com/x?y=1.") === "https://a.com/x?y=1");
teste("www e domínio puro", L("www.site.com.br e rafa.com.br/terrenos") === "https://www.site.com.br https://rafa.com.br/terrenos", L("www.site.com.br e rafa.com.br/terrenos"));
teste("e-mail, valor e lote não viram link", L("a@b.com 1.000,00 q.37 lote.2") === "", L("a@b.com 1.000,00 q.37 lote.2"));
teste("texto fica inteiro", separarLinks("oi (https://a.com) fim").map((x) => x.t).join("") === "oi (https://a.com) fim" && L("oi (https://a.com) fim") === "https://a.com");
teste("javascript: não vira link", L("javascript:alert(1)") === "");

// Conversa pelo código interno, com telefone ao lado
const x = extrairMensagensEvolution({ data: { key: { id: "1", remoteJid: LID, remoteJidAlt: ANA, fromMe: false }, message: { conversation: "oi" }, messageTimestamp: 1 } });
teste("mensagem @lid entra na conversa do telefone", x[0]?.grupoJid === ANA, JSON.stringify(x));

// Vercel
const linha = (n: string, q: any, u: any, id = "p1") => JSON.stringify({ ServiceName: n, ConsumedQuantity: q, ConsumedUnit: u, Tags: { ProjectId: id } });
const v = agregarCobrancasVercel([linha("Edge Requests", 10, "Requests"), linha("Edge Requests", 5, "Requests"), linha("Fast Data Transfer", 2, "GB"), linha("Edge Requests", 99, "Requests", "p2"), linha("Pro", null, null), ""].join("\n"), "p1")!;
teste("consumo soma só o projeto", v.valores.cdn_requests === 15 && v.valores.fast_data_transfer === 2e9, JSON.stringify(v));
teste("sem consumo não inventa zero", agregarCobrancasVercel("") === null);
teste("recusa diz o motivo", /plano grátis/.test(explicarRecusaVercel(404)) && /token/.test(explicarRecusaVercel(401)));

console.log(`\n${total - falhas}/${total}`);
process.exit(falhas ? 1 : 0);
