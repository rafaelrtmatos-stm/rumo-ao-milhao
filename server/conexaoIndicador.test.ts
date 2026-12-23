// ─────────────────────────────────────────────────────────────────────────────
// Teste da rodada 23/12/2026 (botão CONECTAR / erro dos grupos /
// indicador de conexão) sobre server/monitoramentoWebhook.ts.
// Rodar com:  npx tsx server/conexaoIndicador.test.ts
// Evolution SIMULADA (HTTP local): sessão fechada + fetchAllGroups
// 500 tem que virar "WhatsApp desconectado" (não "confira a chave");
// 401/404 ganham textos próprios; /monitoramento/status expõe
// numeroPareado/ultimaConexaoEm (null sem registro — nada
// inventado); conexão aberta devolve número + carimbo fresco.
// Sem Supabase de verdade: a gravação do indicador vira no-op.
// ─────────────────────────────────────────────────────────────────────────────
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "smoke-conexao-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

let estadoSimulado = "close";
let gruposStatus = 500;
const stub = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (url.pathname.startsWith("/instance/connectionState/")) {
    return json({ instance: { instanceName: "monitoramento", state: estadoSimulado } });
  }
  if (url.pathname === "/instance/fetchInstances") {
    return json([
      { instance: { instanceName: "monitoramento", ownerJid: "5593992332012@s.whatsapp.net" } },
    ]);
  }
  if (url.pathname.startsWith("/group/fetchAllGroups/")) {
    if (gruposStatus !== 200) return json({ error: "falha simulada" }, gruposStatus);
    return json([{ id: "120363000000000001@g.us", subject: "REALIZA ALENQUER", size: 12 }]);
  }
  return json({ erro: "rota desconhecida" }, 404);
});
await new Promise<void>((r) => stub.listen(0, r));
const stubPorta = (stub.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${stubPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import(
  "./monitoramentoWebhook.js"
);
const app = express();
app.use(express.json());
app.use(
  "/api",
  createMonitoramentoRouter((req: any) =>
    req.headers["x-user-id"] === "u-admin"
      ? { id: "u-admin", email: "admin@teste.local", isAdmin: true }
      : null
  )
);
const servidor = await new Promise<http.Server>((r) => {
  const s = app.listen(0, () => r(s));
});
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api`;
async function chamar(caminho: string) {
  const r = await fetch(`${base}${caminho}`, { headers: { "x-user-id": "u-admin" } });
  return { status: r.status, j: await r.json().catch(() => null) };
}

// 1) Sessão FECHADA + fetchAllGroups 500 → texto novo (não é chave/instância)
const g1 = await chamar("/monitoramento/grupos");
teste(
  "grupos 500 com sessão fechada → 'WhatsApp desconectado'",
  g1.j?.mensagem === "WhatsApp desconectado — conecte de novo pra ver os grupos da conta",
  JSON.stringify(g1.j?.mensagem)
);

// 2) Status público expõe os campos do indicador (null = sem registro)
const st = await chamar("/monitoramento/status");
teste(
  "status tem numeroPareado e ultimaConexaoEm",
  st.j && "numeroPareado" in st.j && "ultimaConexaoEm" in st.j,
  JSON.stringify(st.j && Object.keys(st.j))
);
teste(
  "sem Supabase no teste: campos null (sem inventar)",
  st.j?.numeroPareado === null && st.j?.ultimaConexaoEm === null,
  JSON.stringify({ n: st.j?.numeroPareado, u: st.j?.ultimaConexaoEm })
);

// 3) Conexão fechada: payload sem numeroPareado (nada guardado ainda)
const c1 = await chamar("/monitoramento/conexao");
teste(
  "conexao fechada responde desconectado",
  c1.j?.conectado === false && c1.j?.estado === "desconectado",
  JSON.stringify(c1.j)
);

// 4) Sessão ABERTA: numero vem do ownerJid, numeroPareado acompanha e
//    ultimaConexaoEm é o agora (conexão de pé neste instante)
estadoSimulado = "open";
const c2 = await chamar("/monitoramento/conexao");
teste(
  "conexao aberta: numero + numeroPareado + carimbo fresco",
  c2.j?.conectado === true &&
    c2.j?.numero === "5593992332012" &&
    c2.j?.numeroPareado === "5593992332012" &&
    typeof c2.j?.ultimaConexaoEm === "string" &&
    Math.abs(Date.now() - new Date(c2.j.ultimaConexaoEm).getTime()) < 60_000,
  JSON.stringify(c2.j)
);

// 5) fetchAllGroups 401 → texto de chave (honesto, separado do 500)
estadoSimulado = "close";
gruposStatus = 401;
const g2 = await chamar("/monitoramento/grupos");
teste(
  "grupos 401 → texto da chave da API",
  typeof g2.j?.mensagem === "string" && g2.j.mensagem.includes("HTTP 401") && g2.j.mensagem.includes("chave"),
  JSON.stringify(g2.j?.mensagem)
);

// 6) fetchAllGroups 404 → texto da instância
gruposStatus = 404;
const g3 = await chamar("/monitoramento/grupos");
teste(
  "grupos 404 → texto da instância",
  typeof g3.j?.mensagem === "string" && g3.j.mensagem.includes("HTTP 404") && g3.j.mensagem.includes("instância"),
  JSON.stringify(g3.j?.mensagem)
);

console.log(`\n${total - falhas}/${total} verificações da fumaça passaram.`);
servidor.close();
stub.close();
process.exit(falhas ? 1 : 0);
