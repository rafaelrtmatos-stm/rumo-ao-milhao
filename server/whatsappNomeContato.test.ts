// ─────────────────────────────────────────────────────────────────────────────
// Teste da RODADA DA ABA WHATSAPP (24/12/2026) — item 1: nome e
// foto da conversa 1:1 são os do CONTATO, nunca os do dono da
// conta. Reproduz o print do Rafael: a última mensagem da conversa
// era DELE (remetenteNome = pushName dele) e o título mostrava
// "Rafael Tavares Corretor" com a foto da cliente. Rodar com:
//   npx tsx server/whatsappNomeContato.test.ts
// Express local + Evolution SIMULADA (HTTP local) + localUsersService
// em diretório temporário. Nada toca no banco nem no WhatsApp real.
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aba-nome-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

// ── Evolution simulada ──────────────────────────────────────────────────────
const G1 = "120363000000000101@g.us"; // REALIZA ALENQUER
const CLIENTE = "5593888888888@s.whatsapp.net"; // Maria Cliente
const CLIENTE2 = "5593777777777@s.whatsapp.net"; // só recebeu mensagem
const FOTO_CLIENTE = "https://foto.exemplo/maria.jpg";
const FOTO_GRUPO = "https://foto.exemplo/grupo.jpg";
const stub = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  const lerCorpo = (fn: (c: any) => void) => {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => fn(JSON.parse(corpo || "{}")));
  };
  if (url.pathname.startsWith("/instance/connectionState/")) {
    return json({
      instance: { instanceName: "monitoramento", state: "open" },
    });
  }
  if (url.pathname === "/instance/fetchInstances") {
    return json([
      {
        instance: {
          instanceName: "monitoramento",
          ownerJid: "5593999999999@s.whatsapp.net",
        },
      },
    ]);
  }
  if (url.pathname.startsWith("/group/fetchAllGroups/")) {
    return json([{ id: G1, subject: "REALIZA ALENQUER", size: 128 }]);
  }
  if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
    // Receita atual: POST com { number: jid }.
    return lerCorpo((c) => {
      if (c?.number === CLIENTE) return json({ profilePictureUrl: FOTO_CLIENTE });
      if (c?.number === G1) return json({ profilePictureUrl: FOTO_GRUPO });
      return json({ erro: "sem foto" }, 404);
    });
  }
  return json({ erro: "rota desconhecida" }, 404);
});
await new Promise<void>((r) => stub.listen(0, r));
const stubPorta = (stub.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${stubPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const { localUsersService } = await import("./localUsersService.js");

await localUsersService.create({ id: "u-admin", email: "admin@teste.local", password: "senha-teste", isAdmin: true });

const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
};
const app = express();
app.use(express.json());
app.use(
  "/api",
  createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null)
);
const servidor = await new Promise<http.Server>((r) => {
  const s = app.listen(0, () => r(s));
});
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api`;

async function chamar(
  metodo: string,
  caminho: string,
  opts: { usuario?: string; corpo?: any; segredo?: string } = {}
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  if (opts.segredo) headers["x-monitoramento-secret"] = opts.segredo;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}

const agora = Math.floor(Date.now() / 1000);
const webhook = (corpo: any) =>
  chamar("POST", "/monitoramento/webhook", { segredo: "segredo-de-teste", corpo });

// ── 1) A conversa do print: ela fala, depois ELE responde ────────────────────
// A mensagem mais recente com nome é a DELE (pushName do dono da
// conta) — era esse nome que vazava pro título da conversa.
await webhook({
  event: "messages.upsert",
  data: {
    key: { id: "DM1", remoteJid: CLIENTE, fromMe: false },
    pushName: "Maria Cliente",
    message: { conversation: "Oi, ainda tem lote na quadra 12?" },
    messageTimestamp: agora,
  },
});
const respRafael = await webhook({
  event: "messages.upsert",
  data: {
    key: { id: "DM2", remoteJid: CLIENTE, fromMe: true },
    pushName: "Rafael Tavares Corretor",
    message: { conversation: "Tem sim! Quadra 12: lotes 19, 20 e 21." },
    messageTimestamp: agora + 3600,
  },
});
teste(
  "webhook: as duas mensagens da conversa foram registradas",
  (respRafael.j?.clientesRegistradas ?? 0) >= 1,
  JSON.stringify(respRafael.j)
);

// ── 2) Lista: nome e foto são os da CLIENTE ──────────────────────────────────
const lista = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
const itemCliente = lista.j?.clientes?.find((c: any) => c.jid === CLIENTE);
teste(
  "lista: a conversa 1:1 aparece",
  !!itemCliente,
  JSON.stringify(lista.j?.clientes)
);
teste(
  "lista: o nome é o do contato (Maria Cliente), não o do dono da conta",
  itemCliente?.nome === "Maria Cliente",
  JSON.stringify(itemCliente)
);
teste(
  "lista: a foto é a do contato",
  itemCliente?.fotoUrl === FOTO_CLIENTE,
  JSON.stringify(itemCliente)
);

// ── 3) Cabeçalho da conversa aberta: idem ────────────────────────────────────
const aberta = await chamar(
  "GET",
  `/whatsapp/conversas/${encodeURIComponent(CLIENTE)}/mensagens`,
  { usuario: "u-admin" }
);
teste(
  "cabeçalho: o nome é o do contato",
  aberta.j?.nome === "Maria Cliente",
  JSON.stringify({ nome: aberta.j?.nome })
);
teste(
  "cabeçalho: a foto é a do contato",
  aberta.j?.fotoUrl === FOTO_CLIENTE,
  JSON.stringify({ fotoUrl: aberta.j?.fotoUrl })
);
teste(
  "cabeçalho: as mensagens seguem lá (a dele marcada deMim)",
  aberta.j?.mensagens?.some((m: any) => m.id === "DM2" && m.deMim === true) &&
    aberta.j?.mensagens?.some((m: any) => m.id === "DM1" && m.deMim === false),
  JSON.stringify(aberta.j?.mensagens)
);

// ── 4) Contato que NUNCA falou: nada de vazar o nome do dono ────────────────
// Só existe mensagem DELE pra esse número: sem nome do contato,
// o título cai pro rótulo pelo final do número.
await webhook({
  event: "messages.upsert",
  data: {
    key: { id: "DM3", remoteJid: CLIENTE2, fromMe: true },
    pushName: "Rafael Tavares Corretor",
    message: { conversation: "Oi! Vi seu interesse no loteamento." },
    messageTimestamp: agora + 3700,
  },
});
const lista2 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
const itemCliente2 = lista2.j?.clientes?.find((c: any) => c.jid === CLIENTE2);
teste(
  "sem mensagem do contato: título é o rótulo pelo final do número",
  itemCliente2?.nome === "Cliente · final 7777",
  JSON.stringify(itemCliente2)
);

// ── 5) Grupo segue com nome/foto do GRUPO ────────────────────────────────────
await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { gruposAceitos: [G1] },
});
await webhook({
  event: "messages.upsert",
  data: {
    key: { id: "W1", remoteJid: G1, fromMe: false, participant: "5593666666666@s.whatsapp.net" },
    pushName: "Daniel Andrade",
    message: { conversation: "Q22 L8 vendido" },
    messageTimestamp: agora + 3800,
  },
});
const lista3 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
const itemGrupo = lista3.j?.grupos?.find((g: any) => g.jid === G1);
teste(
  "grupo: nome continua o do grupo (instância), não o de quem falou",
  itemGrupo?.nome === "REALIZA ALENQUER",
  JSON.stringify(itemGrupo)
);
const grupoAberto = await chamar(
  "GET",
  `/whatsapp/conversas/${encodeURIComponent(G1)}/mensagens`,
  { usuario: "u-admin" }
);
// Foto do grupo NÃO entra aqui: ela vem do cache salvo da lista
// (rodada cache-whatsapp) e um grupo aceito depois da primeira
// carga entra com fotoUrl null até o cache vencer — desenho
// vigente, fora desta rodada. O que esta rodada garante pro
// grupo é o NOME: o do grupo, nunca o de quem falou por último.
teste(
  "grupo aberto: nome continua o do grupo",
  grupoAberto.j?.nome === "REALIZA ALENQUER",
  JSON.stringify({ nome: grupoAberto.j?.nome })
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
servidor.close();
stub.close();
process.exit(falhas ? 1 : 0);
