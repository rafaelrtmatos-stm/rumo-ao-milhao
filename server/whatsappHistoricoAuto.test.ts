// ─────────────────────────────────────────────────────────────────────────────
// Teste da rodada GRAVAÇÃO + HISTÓRICO — continuação (22/12/2026):
// HISTÓRICO AUTOMÁTICO PROGRESSIVO (pedido do Rafael às 22:42:
// "enquanto eu vou usando o sistema, ele vai puxando as conversas
// antigas; primeiro puxa da semana, aí depois vai puxando mais
// pra trás") + a prova de gravação que faltava.
//
// As suítes antigas apagavam as envs de persistência — foi assim
// que o defeito do dono não-UUID passou invisível. ESTA suíte
// roda com um Supabase SIMULADO FIEL (PostgREST + Auth Admin por
// HTTP, em memória): o resolvedor de dono, o upsert em
// mon_mensagens, a config compartilhada (aceites + cursor do
// histórico automático) e a leitura da conversa exercitam os
// caminhos REAIS de gravação, com o valor EXATO do defeito de
// produção no env (MONITORAMENTO_USER_ID='lu-admin-1').
//
// Provas:
//   1) Status: dono RESOLVIDO (UUID do Supabase Auth pelo e-mail
//      do admin local), mesmo com o env não-UUID.
//   2) Webhook de cliente grava a linha em mon_mensagens com o
//      user_id UUID resolvido (a gravação que nunca funcionou).
//   3) Automático: abrir a conversa puxa a janela de 7 dias;
//      abrir de novo recua 30 dias por vez, sem repetir nem
//      pular, até concluir; grupo vazio conclui sem martelar a
//      Evolution; travas 401/404/403 iguais às da leitura.
//   4) Manual depois do automático: 0 novas, 8 já existiam — e
//      NENHUMA importada virou marcação (mon_marcacoes vazio).
// Rodar com:  npx tsx server/whatsappHistoricoAuto.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hist-auto-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
process.env.MONITORAMENTO_USER_ID = "lu-admin-1"; // o defeito de produção
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";

// ── Supabase simulado (PostgREST + Auth Admin, em memória) ──────────────────
const db: Record<string, any[]> = {
  app_config: [{ user_id: "shared", data: {} }],
  mon_mensagens: [],
  mon_grupos: [],
  mon_marcacoes: [],
};
function aplicarFiltros(linhas: any[], params: URLSearchParams): any[] {
  let saida = [...linhas];
  for (const [chave, valor] of params.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(chave)) continue;
    if (valor.startsWith("eq.")) {
      const alvo = valor.slice(3);
      saida = saida.filter((l) => String(l[chave] ?? "") === alvo);
    } else if (valor.startsWith("in.(") && valor.endsWith(")")) {
      const alvos = valor.slice(4, -1).split(",");
      saida = saida.filter((l) => alvos.includes(String(l[chave] ?? "")));
    }
  }
  const ordem = params.get("order");
  if (ordem) {
    const [campo, dir] = ordem.split(".");
    saida.sort((a, b) =>
      dir === "desc"
        ? String(b[campo] ?? "").localeCompare(String(a[campo] ?? ""))
        : String(a[campo] ?? "").localeCompare(String(b[campo] ?? ""))
    );
  }
  const limite = Number(params.get("limit"));
  if (limite > 0) saida = saida.slice(0, limite);
  return saida;
}
const stubSupabase = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(typeof obj === "string" ? obj : JSON.stringify(obj));
  };
  const lerCorpo = () =>
    new Promise<any>((resolve) => {
      let bruto = "";
      req.on("data", (c) => (bruto += c));
      req.on("end", () => {
        try {
          resolve(JSON.parse(bruto || "{}"));
        } catch {
          resolve({});
        }
      });
    });
  (async () => {
    if (url.pathname === "/auth/v1/admin/users") {
      return json({
        users: [
          { id: UUID_ADMIN, email: "admin@teste.local", created_at: "2024-01-01T00:00:00.000Z" },
        ],
      });
    }
    const m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!m) return json({ erro: "rota desconhecida" }, 404);
    const tabela = m[1];
    if (!db[tabela]) return json({ erro: "tabela desconhecida" }, 404);
    if (req.method === "GET") {
      const linhas = aplicarFiltros(db[tabela], url.searchParams);
      const accept = String(req.headers.accept || "");
      if (accept.includes("vnd.pgrst.object")) {
        if (!linhas.length)
          return json({ code: "PGRST116", details: "The result contains 0 rows", message: "JSON object requested, multiple (or no) rows returned" }, 406);
        return json(linhas[0]);
      }
      return json(linhas);
    }
    if (req.method === "POST") {
      const corpo = await lerCorpo();
      const itens = Array.isArray(corpo) ? corpo : [corpo];
      const onConflict = url.searchParams.get("on_conflict") || "id";
      const prefer = String(req.headers.prefer || "");
      const ignorar = prefer.includes("resolution=ignore-duplicates");
      for (const item of itens) {
        const idx = db[tabela].findIndex(
          (l) => String(l[onConflict]) === String(item[onConflict])
        );
        if (idx >= 0) {
          if (!ignorar) db[tabela][idx] = { ...db[tabela][idx], ...item };
        } else {
          db[tabela].push({ ...item });
        }
      }
      if (prefer.includes("return=representation")) return json(itens, 201);
      res.writeHead(201);
      return res.end();
    }
    if (req.method === "PATCH") {
      const corpo = await lerCorpo();
      const linhas = aplicarFiltros(db[tabela], url.searchParams);
      for (const l of linhas) Object.assign(l, corpo);
      res.writeHead(204);
      return res.end();
    }
    return json({ erro: "metodo" }, 405);
  })();
});
await new Promise<void>((r) => stubSupabase.listen(0, r));
const supaPorta = (stubSupabase.address() as any).port;
process.env.SUPABASE_URL = `http://127.0.0.1:${supaPorta}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-de-teste";

// ── Evolution simulada ──────────────────────────────────────────────────────
const GA = "120363000000000301@g.us"; // histórico em camadas de tempo
const GB = "120363000000000302@g.us"; // vazio na Evolution
const GC = "120363000000000303@g.us"; // existe, mas NÃO aceito na aba
const CLIENTE = "5593777777777@s.whatsapp.net";
const agoraS = () => Math.floor(Date.now() / 1000);
const diasAtras = (d: number) => agoraS() - d * 86400;
const REGISTROS_GA = [
  { id: "A1", dias: 1, texto: "Q1 L1 vendido", autor: "Daniel Andrade" },
  { id: "A2", dias: 3, texto: "Q2 L3 vendido", autor: "Daniel Andrade" },
  { id: "A3", dias: 10, texto: "Q3 L2 meu", autor: "Rafael Tavares" },
  { id: "A4", dias: 20, texto: "Q4 L5 vendido", autor: "Max Igor" },
  { id: "A5", dias: 36, texto: "Q5 L1 vendido", autor: "Daniel Andrade" },
  { id: "A6", dias: 50, texto: "Q6 L7 vendido", autor: "Kari" },
  { id: "A7", dias: 80, texto: "Q7 L9 meu", autor: "Rafael Tavares" },
  { id: "A8", dias: 200, texto: "Q8 L4 vendido", autor: "Daniel Andrade" },
];
let chamadasFindMessages: Record<string, number> = {};
const stubEvo = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  const lerCorpo = () =>
    new Promise<any>((resolve) => {
      let bruto = "";
      req.on("data", (c) => (bruto += c));
      req.on("end", () => {
        try {
          resolve(JSON.parse(bruto || "{}"));
        } catch {
          resolve({});
        }
      });
    });
  (async () => {
    if (url.pathname.startsWith("/instance/connectionState/")) {
      return json({ instance: { instanceName: "monitoramento", state: "open" } });
    }
    if (url.pathname === "/instance/fetchInstances") {
      return json([
        { instance: { instanceName: "monitoramento", ownerJid: "5593999999999@s.whatsapp.net" } },
      ]);
    }
    if (url.pathname.startsWith("/group/fetchAllGroups/")) {
      return json([
        { id: GA, subject: "REALIZA TESTE", size: 42 },
        { id: GB, subject: "GRUPO VAZIO", size: 12 },
        { id: GC, subject: "GRUPO NAO ACEITO", size: 9 },
      ]);
    }
    if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
      if (req.method === "POST") await lerCorpo();
      return json({ profilePictureUrl: null });
    }
    if (url.pathname.startsWith("/group/findGroupInfos/")) {
      return json({ erro: "sem infos" }, 404);
    }
    if (url.pathname.startsWith("/chat/findChats/")) {
      return json([]);
    }
    if (url.pathname.startsWith("/chat/findMessages/")) {
      const corpo = await lerCorpo();
      const jid = String(corpo?.where?.key?.remoteJid || "");
      chamadasFindMessages[jid] = (chamadasFindMessages[jid] || 0) + 1;
      const pagina = Number(corpo?.page) || 1;
      const limite = Number(corpo?.limit) || 100;
      let records: any[] = [];
      if (jid === GA) {
        records = REGISTROS_GA.map((r) => ({
          key: { id: r.id, remoteJid: GA, fromMe: r.autor === "Rafael Tavares", participant: "5593666666666@s.whatsapp.net" },
          pushName: r.autor,
          messageType: "conversation",
          message: { conversation: r.texto },
          messageTimestamp: diasAtras(r.dias),
        })).sort((a, b) => b.messageTimestamp - a.messageTimestamp);
      }
      const totalPaginas = Math.max(1, Math.ceil(records.length / limite));
      const fatia = records.slice((pagina - 1) * limite, pagina * limite);
      return json({
        messages: { records: fatia, total: records.length, pages: totalPaginas, currentPage: pagina },
      });
    }
    return json({ erro: "rota desconhecida" }, 404);
  })();
});
await new Promise<void>((r) => stubEvo.listen(0, r));
const evoPorta = (stubEvo.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${evoPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const { localUsersService } = await import("./localUsersService.js");

await localUsersService.create({ id: "u-admin", email: "admin@teste.local", password: "senha-teste", isAdmin: true });
await localUsersService.create({ id: "u-corretor", email: "corretor@teste.local", password: "senha-teste", isAdmin: false });

const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
  "u-corretor": { id: "u-corretor", email: "corretor@teste.local", isAdmin: false },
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
  opts: { usuario?: string; corpo?: any; headers?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = { "content-type": "application/json", ...(opts.headers || {}) };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}
const auto = (jid: string, usuario = "u-admin") =>
  chamar("POST", "/whatsapp/importar-historico-auto", { usuario, corpo: { jid } });
const mensagensDoChat = (jid: string) =>
  db.mon_mensagens.filter((l) => l.grupo_jid === jid);

// ── 1) Status: o dono agora RESOLVE (UUID pelo e-mail do admin) ─────────────
const st = await chamar("GET", "/monitoramento/status");
teste(
  "status: env não-UUID mas dono RESOLVIDO via Supabase Auth",
  st.j?.donoMonitoramento?.envUuidValido === false && st.j?.donoMonitoramento?.resolvido === true,
  JSON.stringify(st.j?.donoMonitoramento)
);

// ── 2) Webhook grava de verdade (a prova que faltava) ───────────────────────
const wh = await chamar("POST", "/monitoramento/webhook", {
  headers: { "x-monitoramento-secret": "segredo-de-teste" },
  corpo: {
    event: "messages.upsert",
    instance: "monitoramento",
    data: [
      {
        key: { id: "W1", remoteJid: CLIENTE, fromMe: false },
        pushName: "Cliente Webhook",
        messageTimestamp: agoraS(),
        message: { conversation: "Oi, quero um lote" },
      },
    ],
  },
});
const linhaW = db.mon_mensagens.find((l) => l.mensagem_id === "W1");
teste("webhook respondeu ok", wh.status === 200 && wh.j?.ok === true, `status=${wh.status}`);
teste(
  "webhook GRAVOU em mon_mensagens com o user_id UUID resolvido",
  !!linhaW && linhaW.user_id === UUID_ADMIN && linhaW.resultado?.tipo === "conversa_cliente",
  JSON.stringify(linhaW || null)
);
const st2 = await chamar("GET", "/monitoramento/status");
teste(
  "status contou a mensagem persistida no banco",
  st2.j?.mensagensPersistidasBanco >= 1 && st2.j?.falhasPersistenciaBanco === 0,
  JSON.stringify({ p: st2.j?.mensagensPersistidasBanco, f: st2.j?.falhasPersistenciaBanco })
);

// ── 3) Aceites + travas do automático ───────────────────────────────────────
const aceite = await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { gruposAceitos: [GA, GB] },
});
teste("admin aceita GA e GB", aceite.j?.ok === true, JSON.stringify(aceite.j));
const autoAnon = await chamar("POST", "/whatsapp/importar-historico-auto", { corpo: { jid: GA } });
teste("automático sem login → 401", autoAnon.status === 401, `status=${autoAnon.status}`);
const autoGC = await auto(GC);
teste("automático em grupo NÃO aceito → 404", autoGC.status === 404, `status=${autoGC.status}`);
const autoCorretor = await auto(GA, "u-corretor");
teste(
  "automático como corretor sem visibilidade → 403",
  autoCorretor.status === 403,
  `status=${autoCorretor.status}`
);

// ── 4) Progressivo: 7 dias, depois blocos de 30 ─────────────────────────────
const a1 = await auto(GA);
teste(
  "abertura 1: janela de 7 dias importou as 2 recentes",
  a1.j?.importadas === 2 && a1.j?.concluido === false,
  JSON.stringify(a1.j)
);
const conv1 = await chamar("GET", `/whatsapp/conversas/${encodeURIComponent(GA)}/mensagens`, { usuario: "u-admin" });
teste(
  "conversa mostra as 2 mensagens da 1ª janela",
  (conv1.j?.mensagens || []).length === 2,
  `n=${(conv1.j?.mensagens || []).length}`
);
const a2 = await auto(GA);
teste(
  "abertura 2: recuou 30 dias e importou +3 (10, 20 e 36 dias)",
  a2.j?.importadas === 3 && a2.j?.concluido === false,
  JSON.stringify(a2.j)
);
const a3 = await auto(GA);
teste("abertura 3: +1 (50 dias)", a3.j?.importadas === 1, JSON.stringify(a3.j));
const a4 = await auto(GA);
teste("abertura 4: +1 (80 dias)", a4.j?.importadas === 1, JSON.stringify(a4.j));
const a5 = await auto(GA);
teste(
  "abertura 5: janela vazia no meio do passado NÃO conclui (ainda há a de 200 dias)",
  a5.j?.importadas === 0 && a5.j?.concluido === false,
  JSON.stringify(a5.j)
);
await auto(GA);
await auto(GA);
const a8 = await auto(GA);
teste(
  "abertura 8: importou a última (200 dias) e CONCLUIU",
  a8.j?.importadas === 1 && a8.j?.concluido === true,
  JSON.stringify(a8.j)
);
teste(
  "GA tem as 8 mensagens no banco, todas com origem 'importado'",
  mensagensDoChat(GA).length === 8 &&
    mensagensDoChat(GA).every((l) => l.resultado?.origem === "importado"),
  `n=${mensagensDoChat(GA).length}`
);
const convFim = await chamar("GET", `/whatsapp/conversas/${encodeURIComponent(GA)}/mensagens`, { usuario: "u-admin" });
const textos = (convFim.j?.mensagens || []).map((m: any) => m.texto);
teste(
  "conversa final: 8 mensagens da mais antiga pra mais nova",
  textos.length === 8 && textos[0] === "Q8 L4 vendido" && textos[7] === "Q1 L1 vendido",
  JSON.stringify(textos)
);
const chamadasAntes = chamadasFindMessages[GA] || 0;
const a9 = await auto(GA);
teste(
  "concluído: abrir de novo NÃO chama a Evolution de novo",
  a9.j?.concluido === true && a9.j?.importadas === 0 && (chamadasFindMessages[GA] || 0) === chamadasAntes,
  JSON.stringify({ chamadas: chamadasFindMessages[GA], antes: chamadasAntes })
);
const cursor = (db.app_config[0].data as any)?.monitoramentoWhatsappHistAuto?.[GA];
teste(
  "cursor do GA salvo no servidor como concluído",
  cursor?.concluido === true,
  JSON.stringify(cursor || null)
);

// ── 5) Grupo vazio conclui de cara ──────────────────────────────────────────
const b1 = await auto(GB);
teste(
  "grupo vazio na Evolution: 0 importadas e concluído na 1ª abertura",
  b1.j?.importadas === 0 && b1.j?.concluido === true,
  JSON.stringify(b1.j)
);

// ── 6) Manual depois do automático + nada vira marcação ─────────────────────
const man = await chamar("POST", "/whatsapp/importar-historico", {
  usuario: "u-admin",
  corpo: { jid: GA },
});
teste(
  "manual no GA já importado: 0 novas, 8 já existiam (dedupe)",
  man.j?.importadas === 0 && man.j?.jaExistiam === 8,
  JSON.stringify(man.j)
);
teste(
  "mon_marcacoes segue VAZIO: importado é leitura, não marcação",
  db.mon_marcacoes.length === 0,
  `n=${db.mon_marcacoes.length}`
);

console.log(`\n${total - falhas}/${total} testes passaram`);
servidor.close();
stubEvo.close();
stubSupabase.close();
process.exit(falhas ? 1 : 0);
