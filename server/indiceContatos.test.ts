// Nome e última mensagem das conversas de clientes, fora do recorte
// das 800 mais recentes. Rodar: npx tsx server/indiceContatos.test.ts
import http from "http";
import fs from "fs";
import os from "os";
import path from "path";
import {
  criarIndiceContatos,
  lerTodasAsPaginas,
  montarIndice,
  nomeUtil,
} from "./indiceContatos.js";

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
const A = "5593900000001@s.whatsapp.net";
const B = "5593900000002@s.whatsapp.net";
const C = "5593900000003@s.whatsapp.net";
const D = "5593900000004@s.whatsapp.net";
const l = (id: string, jid: string, em: string, nome: string | null, deMim = false) => ({
  id, grupo_jid: jid, recebida_em: em, remetente_nome: nome, deMim: deMim ? "true" : null,
});

// ── Montagem ──
teste("número não vale como nome", nomeUtil("+55 (93) 9999-0000") === "" && nomeUtil(" Ana ") === "Ana" && nomeUtil("🌹") === "🌹");
const m = montarIndice([
  l("1", A, "2026-12-22T10:00:00+00:00", "Ana antiga"),
  l("2", A, "2026-12-23T10:00:00+00:00", "Ana"),
  l("3", A, "2026-12-24T10:00:00+00:00", "Dono", true),
  l("4", B, "2026-12-24T10:00:00+00:00", "Dono", true),
  l("5", "1@g.us", "2026-12-24T10:00:00+00:00", "Fulano"),
]);
teste("nome é o mais recente do contato, nunca o do dono", m.contatos.get(A)?.nome === "Ana");
teste("última mensagem conta a do dono também", m.contatos.get(A)?.ultimaId === "3");
teste("contato que nunca escreveu fica sem nome", m.contatos.has(B) && !m.contatos.get(B)?.nome);
teste("grupo fica fora", !m.contatos.has("1@g.us"));

// ── Paginação ──
const muitas = Array.from({ length: 7350 }, (_, i) => l(String(i), A, "2026-12-24T10:00:00+00:00", "Ana"));
teste("lê a tabela inteira", (await lerTodasAsPaginas(async (de, ate) => muitas.slice(de, ate + 1))).length === 7350);

// ── Evolution e falhas ──
const idx = criarIndiceContatos({
  lerPagina: async (de) => (de ? [] : [l("4", B, "2026-12-24T10:00:00+00:00", "Dono", true), l("6", C, "2026-12-24T10:00:00+00:00", "Dono", true)]),
  lerContatosEvolution: async () => [{ remoteJid: B, pushName: "Bruno" }, { remoteJid: C, pushName: "Dono" }],
});
const n = await idx.nomes();
teste("sem mensagem do contato, usa o nome que a Evolution tem", n(B) === "Bruno");
teste("nome da própria conta não vira nome do contato", n(C) === "");
const ruim = criarIndiceContatos({
  lerPagina: async () => { throw new Error("x"); },
  lerContatosEvolution: async () => { throw new Error("x"); },
});
teste("banco e Evolution fora: não quebra", (await ruim.nomes())(A) === "" && (await ruim.ultimasForaDe(new Set())).length === 0);

// ── A rota de verdade, com banco simulado ──
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "indice-"));
process.chdir(tmp);
const DONO = "11111111-1111-4111-8111-111111111111";
const base0 = Date.parse("2026-12-24T12:00:00Z");
const linha = (id: string, jid: string, seg: number, nome: string, deMim: boolean) => ({
  id: `${jid}:${id}`, user_id: DONO, grupo_jid: jid, mensagem_id: id, remetente_jid: jid,
  remetente_nome: nome, texto_original: `texto ${id}`, tipo_midia: "texto",
  recebida_em: new Date(base0 + seg * 1000).toISOString(), documento: null,
  resultado: deMim ? { deMim: true } : {},
});
const mensagens = [
  linha("a1", A, 1, "Ana", false), // escreveu cedo
  linha("d1", D, 2, "Davi", false), // conversa inteira fora das 800
  ...Array.from({ length: 900 }, (_, i) => linha(`x${i}`, B, 10 + i, "Dono", true)),
  linha("a2", A, 2000, "Dono", true), // resposta do dono, recente
].reverse();
const supa = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (o: any, c = 200) => {
    res.writeHead(c, { "content-type": "application/json" });
    res.end(JSON.stringify(o));
  };
  if (!url.pathname.endsWith("/mon_mensagens")) return json([]);
  const p = url.searchParams;
  let s: any[] = mensagens;
  for (const [k, v] of p.entries()) {
    if (v.startsWith("eq.")) s = s.filter((r: any) => String(r[k]) === v.slice(3));
    if (v.startsWith("like.%")) s = s.filter((r: any) => String(r[k]).endsWith(v.slice(6)));
    if (v.startsWith("in.(")) {
      const alvos = v.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, ""));
      s = s.filter((r: any) => alvos.includes(r[k]));
    }
  }
  const de = Number(p.get("offset")) || 0;
  s = s.slice(de, de + (Number(p.get("limit")) || 1000));
  if ((p.get("select") || "").includes("deMim:"))
    s = s.map((r: any) => ({ id: r.id, grupo_jid: r.grupo_jid, recebida_em: r.recebida_em, remetente_nome: r.remetente_nome, deMim: r.resultado.deMim ? "true" : null }));
  json(s);
});
const evo = http.createServer((req, res) => {
  const ok = (req.url || "").startsWith("/chat/findContacts/");
  res.writeHead(ok ? 200 : 404, { "content-type": "application/json" });
  res.end(JSON.stringify(ok ? [{ remoteJid: B, pushName: "Bruno" }] : {}));
});
await new Promise<void>((r) => supa.listen(0, r));
await new Promise<void>((r) => evo.listen(0, r));
const url = (s: http.Server) => `http://127.0.0.1:${(s.address() as any).port}`;
process.env.SUPABASE_URL = process.env.VITE_SUPABASE_URL = url(supa);
process.env.SUPABASE_SERVICE_ROLE_KEY = "chave-de-teste";
process.env.MONITORAMENTO_USER_ID = DONO;
process.env.EVOLUTION_API_URL = url(evo);
process.env.EVOLUTION_API_KEY = "k";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";
const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const app = express();
app.use("/api", createMonitoramentoRouter((() => ({ id: "u", email: "a@a", isAdmin: true })) as any));
const srv = await new Promise<http.Server>((r) => { const s = app.listen(0, () => r(s)); });
const j: any = await (await fetch(`${url(srv)}/api/whatsapp/conversas`)).json();
const por = (jid: string) => j?.clientes?.find((c: any) => c.jid === jid);
teste("rota: nome aparece mesmo fora das 800", por(A)?.nome === "Ana", JSON.stringify(por(A)));
teste("rota: prévia continua sendo a última mensagem", por(A)?.ultima?.texto === "texto a2");
teste("rota: conversa que sumia volta", por(D)?.nome === "Davi" && por(D)?.ultima?.texto === "texto d1", JSON.stringify(por(D)));
teste("rota: nome vindo da Evolution", por(B)?.nome === "Bruno", JSON.stringify(por(B)));
teste("rota: sem conversa repetida", j?.clientes?.length === 3, String(j?.clientes?.length));

console.log(`\n${total - falhas}/${total} passaram`);
process.exit(falhas ? 1 : 0);
