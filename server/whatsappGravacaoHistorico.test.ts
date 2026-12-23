// ─────────────────────────────────────────────────────────────────────────────
// Teste da rodada GRAVAÇÃO + HISTÓRICO (22/12/2026):
// o Rafael testou ao vivo e (1) mensagem nova de grupo NÃO aparecia
// na aba, (2) a foto dos grupos não aparecia, (3) não havia
// conversas antigas. Diagnóstico via SQL em produção:
// mon_mensagens/mon_grupos/mon_marcacoes com ZERO linhas desde a
// instalação e o cache de grupos com fotoUrl null em TODOS os 31
// grupos. Causas provadas:
//   a) user_id das tabelas mon_* é UUID, mas o
//      MONITORAMENTO_USER_ID da Vercel é 'lu-admin-1' (id local,
//      NÃO-UUID) → todo insert quebra (Postgres 22P02) e toda
//      leitura filtra por um dono inexistente.
//   b) a foto era buscada por GET ?number= — nesta Evolution o
//      que funciona é o POST { number } (receita do CRM), com
//      fallback pro pictureUrl do findGroupInfos.
//
// Provas deste teste (Express local + Evolution SIMULADA no
// comportamento de produção + localUsersService de verdade):
//   1) Status expõe o diagnóstico: env presente, envUuidValido
//      FALSE com 'lu-admin-1', dono não resolvido sem service
//      role — nada finge estar gravando.
//   2) O resolvedor devolve o env quando ele É um UUID válido.
//   3) Foto do grupo vem do POST (GET devolvendo null, como em
//      produção): G1 pela rota de perfil, G2 pelo findGroupInfos.
//   4) Importar histórico é só-admin (401/403) e, sem
//      persistência disponível, responde 503 com erro claro —
//      nunca um sucesso falso.
// A prova de gravação REAL (linha em mon_mensagens) é pós-deploy,
// via SQL — este ambiente não tem a service role de produção, e
// as suítes antigas apagavam as envs de persistência (foi assim
// que o defeito passou invisível por todas elas).
// Rodar com:  npx tsx server/whatsappGravacaoHistorico.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gravacao-hist-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
// O valor EXATO do defeito em produção:
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

// ── Evolution simulada (comportamento de produção) ──────────────────────────
const G1 = "120363000000000201@g.us"; // foto pela rota de perfil (POST)
const G2 = "120363000000000202@g.us"; // foto só pelo findGroupInfos
const G3 = "120363000000000203@g.us"; // sem foto em lugar nenhum
const FOTO_G1 = "https://pps.whatsapp.net/foto-g1.jpg";
const FOTO_G2 = "https://pps.whatsapp.net/foto-g2-grupo.jpg";
let chamadasFotoPost = 0;
let chamadasFotoGet = 0;
const stub = http.createServer((req, res) => {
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
      return json([
        { id: G1, subject: "REALIZA ALENQUER", size: 128 },
        { id: G2, subject: "AGENDA E CADASTROS", size: 57 },
        { id: G3, subject: "BASE GEO FLORESTAL", size: 33 },
      ]);
    }
    if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
      if (req.method === "POST") {
        chamadasFotoPost++;
        const corpo = await lerCorpo();
        if (corpo?.number === G1) return json({ profilePictureUrl: FOTO_G1 });
        return json({ erro: "sem foto" }, 404);
      }
      // GET: comportamento de produção — 200 com null pra todos.
      chamadasFotoGet++;
      return json({ profilePictureUrl: null });
    }
    if (url.pathname.startsWith("/group/findGroupInfos/")) {
      const jid = url.searchParams.get("groupJid") || "";
      if (jid === G2) return json({ id: G2, subject: "AGENDA E CADASTROS", pictureUrl: FOTO_G2 });
      return json({ erro: "nao achou" }, 404);
    }
    if (url.pathname.startsWith("/chat/findChats/")) {
      return json([
        { remoteJid: "5593888888888@s.whatsapp.net", pushName: "Cliente Teste" },
      ]);
    }
    if (url.pathname.startsWith("/chat/findMessages/")) {
      return json({ messages: { records: [], total: 0, pages: 0, currentPage: 1 } });
    }
    return json({ erro: "rota desconhecida" }, 404);
  })();
});
await new Promise<void>((r) => stub.listen(0, r));
const stubPorta = (stub.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${stubPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter, resolverUsuarioDonoMonitoramento } =
  await import("./monitoramentoWebhook.js");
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
  opts: { usuario?: string; corpo?: any } = {}
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}

// ── 1) Status: diagnóstico honesto da persistência ──────────────────────────
const st = await chamar("GET", "/monitoramento/status");
teste(
  "status: env do dono presente mas NÃO é UUID (o defeito de produção)",
  st.j?.persistenciaConfigurada === true && st.j?.donoMonitoramento?.envUuidValido === false,
  JSON.stringify(st.j?.donoMonitoramento)
);
teste(
  "status: dono não resolvido sem service role (nada finge gravar)",
  st.j?.donoMonitoramento?.resolvido === false,
  JSON.stringify(st.j?.donoMonitoramento)
);
teste(
  "status: contadores de persistência começam em zero",
  st.j?.mensagensPersistidasBanco === 0 && st.j?.falhasPersistenciaBanco === 0,
  JSON.stringify({ p: st.j?.mensagensPersistidasBanco, f: st.j?.falhasPersistenciaBanco })
);

// ── 2) Resolvedor: env UUID válido é usado direto ───────────────────────────
const donoSemUuid = await resolverUsuarioDonoMonitoramento();
teste(
  "resolvedor: 'lu-admin-1' sem service role → null (sem inventar dono)",
  donoSemUuid === null,
  String(donoSemUuid)
);
const UUID_TESTE = "a02e9603-a770-4be6-8f9b-b1c48b631969";
process.env.MONITORAMENTO_USER_ID = UUID_TESTE;
const donoUuid = await resolverUsuarioDonoMonitoramento();
teste(
  "resolvedor: env UUID válido é devolvido como dono",
  donoUuid === UUID_TESTE,
  String(donoUuid)
);
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";

// ── 3) Foto dos grupos: receita do CRM (POST + findGroupInfos) ──────────────
const aceite = await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { gruposAceitos: [G1, G2, G3] },
});
teste("admin aceita G1, G2 e G3", aceite.j?.ok === true, JSON.stringify(aceite.j));
const lista = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
const g1 = (lista.j?.grupos || []).find((g: any) => g.jid === G1);
const g2 = (lista.j?.grupos || []).find((g: any) => g.jid === G2);
const g3 = (lista.j?.grupos || []).find((g: any) => g.jid === G3);
teste(
  "G1: foto veio do POST fetchProfilePictureUrl (GET devolvia null)",
  g1?.fotoUrl === FOTO_G1,
  JSON.stringify(g1)
);
teste(
  "G1: a busca de foto tentou o POST",
  chamadasFotoPost >= 1,
  `post=${chamadasFotoPost} get=${chamadasFotoGet}`
);
teste(
  "G2: foto veio do fallback findGroupInfos (pictureUrl)",
  g2?.fotoUrl === FOTO_G2,
  JSON.stringify(g2)
);
teste(
  "G3: sem foto em lugar nenhum → fotoUrl null (iniciais na tela)",
  !!g3 && (g3.fotoUrl === null || g3.fotoUrl === undefined),
  JSON.stringify(g3)
);
const conv2 = await chamar(
  "GET",
  `/whatsapp/conversas/${encodeURIComponent(G2)}/mensagens`,
  { usuario: "u-admin" }
);
teste(
  "conversa do G2: cabeçalho traz a foto salva no cache",
  conv2.j?.fotoUrl === FOTO_G2,
  JSON.stringify({ foto: conv2.j?.fotoUrl })
);

// ── 4) Importar histórico: só admin + sem sucesso falso ─────────────────────
const impAnon = await chamar("POST", "/whatsapp/importar-historico", {
  corpo: { listar: true },
});
teste(
  "importar sem login → 401",
  impAnon.status === 401,
  `status=${impAnon.status}`
);
const impCorretor = await chamar("POST", "/whatsapp/importar-historico", {
  usuario: "u-corretor",
  corpo: { listar: true },
});
teste(
  "importar como corretor (não-admin) → 403",
  impCorretor.status === 403,
  `status=${impCorretor.status}`
);
const impAdmin = await chamar("POST", "/whatsapp/importar-historico", {
  usuario: "u-admin",
  corpo: { listar: true },
});
teste(
  "importar como admin sem persistência → 503 com erro claro (nada importado)",
  impAdmin.status === 503 && /indisponível/.test(String(impAdmin.j?.error || "")),
  `status=${impAdmin.status} ${JSON.stringify(impAdmin.j)}`
);

console.log(`\n${total - falhas}/${total} testes passaram`);
servidor.close();
stub.close();
process.exit(falhas ? 1 : 0);
