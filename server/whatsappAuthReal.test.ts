// ─────────────────────────────────────────────────────────────────────────────
// Teste de AUTENTICAÇÃO REAL da aba WhatsApp (rodada de correções,
// 22/12/2026 à noite — FRENTE 1).
//
// O bug: a aba WhatsApp respondia "Não autenticado" e nenhum grupo
// carregava, mesmo com o Rafael logado como admin. Causa: o front
// da aba lia o token de uma chave de localStorage que o login
// NUNCA grava ("localUsersAuthToken"; o login grava
// "rumo_auth_token"). A suíte antiga (whatsappAba.test.ts) não
// pegou porque identificava o usuário por um cabeçalho simulado
// (x-user-id), sem passar pelo login de verdade.
//
// ESTE teste usa o caminho REAL do app, copiado de api/index.ts:
//   - express-session com o mesmo segredo (SESSION_SECRET),
//   - a rota POST /api/auth/login igual à de produção (sessão +
//     JWT assinado com AUTH_SECRET via localUsersService),
//   - o resolvedor resolverUsuarioAdmin idêntico ao de produção
//     (Bearer JWT verificado, senão a sessão),
//   - o router de verdade (createMonitoramentoRouter).
// Rodar com:  npx tsx server/whatsappAuthReal.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aba-auth-real-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
process.env.SESSION_SECRET = "segredo-sessao-teste";
process.env.AUTH_SECRET = "segredo-auth-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

// ── Evolution simulada (só o que a lista/permissões consultam) ─────────────
const G1 = "120363000000000201@g.us"; // REALIZA ALENQUER
const stub = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (url.pathname.startsWith("/instance/connectionState/")) {
    return json({ instance: { instanceName: "monitoramento", state: "open" } });
  }
  if (url.pathname === "/instance/fetchInstances") {
    return json([
      { instance: { instanceName: "monitoramento", ownerJid: "5593999999999@s.whatsapp.net" } },
    ]);
  }
  if (url.pathname.startsWith("/group/fetchAllGroups/")) {
    return json([{ id: G1, subject: "REALIZA ALENQUER", size: 128 }]);
  }
  if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
    return json({ erro: "sem foto" }, 404);
  }
  return json({ erro: "rota desconhecida" }, 404);
});
await new Promise<void>((r) => stub.listen(0, r));
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(stub.address() as any).port}`;
process.env.EVOLUTION_API_KEY = "chave-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

// ── App montado como em produção (api/index.ts) ────────────────────────────
const express = (await import("express")).default;
const session = (await import("express-session")).default;
const jwt = (await import("jsonwebtoken")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const { localUsersService } = await import("./localUsersService.js");

const AUTH_SECRET = process.env.AUTH_SECRET || process.env.SESSION_SECRET || "segredo";

await localUsersService.create({
  id: "u-rafael",
  email: "rafael@teste.local",
  password: "senha-do-rafael",
  isAdmin: true,
});
await localUsersService.create({
  id: "u-daniel",
  email: "daniel@teste.local",
  password: "senha-do-daniel",
  isAdmin: false,
});

const app = express();
app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET || "segredo",
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: false, maxAge: 7 * 24 * 60 * 60 * 1000, sameSite: "lax" },
  })
);

// Rota de login — CÓPIA da de produção (api/index.ts).
app.post("/api/auth/login", async (req: any, res: any) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: "Preencha e-mail e senha." });
    const user = await localUsersService.findByEmail(email);
    if (!user) return res.status(401).json({ error: "E-mail ou senha incorretos." });
    const match = await localUsersService.verifyPassword(user, password);
    if (!match) return res.status(401).json({ error: "E-mail ou senha incorretos." });
    (req.session as any).localUser = { id: user.id, email: user.email, isAdmin: user.is_admin };
    await new Promise<void>((resolve, reject) => {
      req.session.save((err: any) => (err ? reject(err) : resolve()));
    });
    const token = jwt.sign(
      { id: user.id, email: user.email, isAdmin: user.is_admin },
      AUTH_SECRET,
      { expiresIn: "7d" }
    );
    res.json({
      id: user.id,
      email: user.email,
      isAdmin: user.is_admin,
      permissions: user.permissions ?? {},
      profile: user.profile ?? {},
      token,
    });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao entrar." });
  }
});

// Resolvedor — CÓPIA VERBATIM do resolverUsuarioAdmin de api/index.ts.
const resolverUsuarioAdmin = (req: any) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (token) {
    try {
      const decoded = jwt.verify(token, AUTH_SECRET) as any;
      if (decoded?.id) {
        return { id: decoded.id, email: decoded.email, isAdmin: !!decoded.isAdmin };
      }
    } catch {}
  }
  const u = (req.session as any)?.localUser;
  return u?.id ? { id: u.id, email: u.email, isAdmin: !!u.isAdmin } : null;
};
app.use("/api", createMonitoramentoRouter(resolverUsuarioAdmin));

const servidor = await new Promise<http.Server>((r) => {
  const s = app.listen(0, () => r(s));
});
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api`;

async function chamar(
  metodo: string,
  caminho: string,
  opts: { token?: string; cookie?: string; corpo?: any; segredo?: string } = {}
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers["authorization"] = `Bearer ${opts.token}`;
  if (opts.cookie) headers["cookie"] = opts.cookie;
  if (opts.segredo) headers["x-monitoramento-secret"] = opts.segredo;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j, cookie: r.headers.get("set-cookie") || "" };
}

async function login(email: string, senha: string) {
  const r = await chamar("POST", "/auth/login", { corpo: { email, password: senha } });
  return r;
}

// ── 1) Sem token nenhum = 401 "Não autenticado" (o sintoma do print) ───────
const semAuth = await chamar("GET", "/whatsapp/conversas");
teste("sem login: 401", semAuth.status === 401, JSON.stringify(semAuth.j));
teste(
  "sem login: a mensagem é a do print ('Não autenticado')",
  /n[aã]o autenticado/i.test(String(semAuth.j?.error || "")),
  JSON.stringify(semAuth.j)
);

// ── 2) Token inválido = 401 ─────────────────────────────────────────────────
const tokenLixo = await chamar("GET", "/whatsapp/conversas", { token: "token-inventado" });
teste("Bearer inválido: 401", tokenLixo.status === 401, JSON.stringify(tokenLixo.j));

// ── 3) Login REAL do admin devolve o JWT ────────────────────────────────────
const loginRafael = await login("rafael@teste.local", "senha-do-rafael");
teste("login do admin: 200 com token", loginRafael.status === 200 && !!loginRafael.j?.token, JSON.stringify(loginRafael.j));
const tokenRafael: string = loginRafael.j?.token || "";
const cookieRafael = loginRafael.cookie.split(";")[0];

// ── 4) Com o token REAL, a lista de conversas CARREGA (o bug era aqui) ─────
const listaAdmin0 = await chamar("GET", "/whatsapp/conversas", { token: tokenRafael });
teste("admin com token real: lista responde 200", listaAdmin0.status === 200, JSON.stringify(listaAdmin0.j));
teste(
  "admin sem aceite: G1 pendente de aceite (a instância respondeu)",
  (listaAdmin0.j?.pendentesAceite || []).some((g: any) => g.jid === G1),
  JSON.stringify(listaAdmin0.j?.pendentesAceite)
);

// ── 5) Webhook grava uma mensagem no G1 ─────────────────────────────────────
const agora = Math.floor(Date.now() / 1000);
const wh = await chamar("POST", "/monitoramento/webhook", {
  segredo: "segredo-de-teste",
  corpo: {
    event: "messages.upsert",
    data: {
      key: { id: "WR1", remoteJid: G1, fromMe: false, participant: "5593777777777@s.whatsapp.net" },
      pushName: "Daniel Andrade",
      message: { conversation: "Q22 L8 vendido" },
      messageTimestamp: agora,
    },
  },
});
teste("webhook: mensagem registrada", wh.j?.recebidas === 1, JSON.stringify(wh.j));

// ── 6) Admin aceita o G1 (pelo endpoint que o Usuários usa) ─────────────────
const aceite = await chamar("POST", "/whatsapp/permissoes", {
  token: tokenRafael,
  corpo: { gruposAceitos: [G1] },
});
teste("admin aceita o G1: ok", aceite.j?.ok === true, JSON.stringify(aceite.j));

const listaAdmin = await chamar("GET", "/whatsapp/conversas", { token: tokenRafael });
teste(
  "admin com token real: o grupo ACEITO aparece na lista",
  (listaAdmin.j?.grupos || []).some((g: any) => g.jid === G1),
  JSON.stringify(listaAdmin.j?.grupos)
);

// ── 7) O caminho do COOKIE de sessão também autentica ───────────────────────
const listaCookie = await chamar("GET", "/whatsapp/conversas", { cookie: cookieRafael });
teste(
  "admin pelo cookie de sessão: lista 200 com o grupo",
  listaCookie.status === 200 && (listaCookie.j?.grupos || []).some((g: any) => g.jid === G1),
  JSON.stringify(listaCookie.j)
);

// ── 8) Daniel (login real) NÃO vê o grupo sem liberação ─────────────────────
const loginDaniel = await login("daniel@teste.local", "senha-do-daniel");
const tokenDaniel: string = loginDaniel.j?.token || "";
teste("login do Daniel: 200 com token", loginDaniel.status === 200 && !!tokenDaniel);
const listaDaniel0 = await chamar("GET", "/whatsapp/conversas", { token: tokenDaniel });
teste("Daniel autenticado: lista responde 200", listaDaniel0.status === 200, JSON.stringify(listaDaniel0.j));
teste(
  "Daniel sem liberação: NÃO vê o grupo aceito",
  !(listaDaniel0.j?.grupos || []).some((g: any) => g.jid === G1),
  JSON.stringify(listaDaniel0.j?.grupos)
);
const msgDaniel0 = await chamar("GET", `/whatsapp/conversas/${encodeURIComponent(G1)}/mensagens`, { token: tokenDaniel });
teste("Daniel sem liberação: mensagens do grupo = 403", msgDaniel0.status === 403, JSON.stringify(msgDaniel0.j));

// ── 9) Admin libera o grupo pro Daniel (Configurações → Usuários) ──────────
const liberar = await chamar("POST", "/whatsapp/permissoes", {
  token: tokenRafael,
  corpo: { visibilidade: { "u-daniel": [G1] } },
});
teste("admin libera o G1 pro Daniel: ok", liberar.j?.ok === true, JSON.stringify(liberar.j));
const listaDaniel1 = await chamar("GET", "/whatsapp/conversas", { token: tokenDaniel });
teste(
  "Daniel liberado: agora VÊ o grupo",
  (listaDaniel1.j?.grupos || []).some((g: any) => g.jid === G1),
  JSON.stringify(listaDaniel1.j?.grupos)
);
const msgDaniel1 = await chamar("GET", `/whatsapp/conversas/${encodeURIComponent(G1)}/mensagens`, { token: tokenDaniel });
teste("Daniel liberado: lê as mensagens (200)", msgDaniel1.status === 200, JSON.stringify(msgDaniel1.j));

// ── 10) Daniel NÃO salva permissões (só admin) ───────────────────────────────
const danielSalva = await chamar("POST", "/whatsapp/permissoes", {
  token: tokenDaniel,
  corpo: { gruposAceitos: [] },
});
teste("Daniel tentando salvar permissões: 403", danielSalva.status === 403, JSON.stringify(danielSalva.j));

console.log(`\n${total - falhas}/${total} passaram`);
servidor.close();
stub.close();
process.exit(falhas > 0 ? 1 : 0);
