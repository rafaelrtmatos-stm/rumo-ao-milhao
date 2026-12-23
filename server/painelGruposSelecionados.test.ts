// ─────────────────────────────────────────────────────────────────────────────
// Teste da rodada 23/12/2026 (seleção de grupos que "não salvava" +
// PDF sem prévia) sobre server/monitoramentoWebhook.ts.
// Rodar com:  npx tsx server/gruposOfflinePdf.test.ts
//
// DEFEITO 1: (a) sem seleção salva, NENHUM grupo vem pré-marcado
//   (a sugestão por nome da época do Paes — REALIZA ALENQUER e
//   AGENDA & CADASTROS marcados sozinhos — foi removida);
//   (b) com a Evolution fora do ar, GET /monitoramento/grupos
//   devolve a lista do CACHE do servidor (fonte "cache" + data da
//   última sincronização), com a seleção salva aplicada — marcar
//   e salvar funcionam desconectado.
// DEFEITO 2: (a) documento que chega em grupo aceito só na aba
//   WhatsApp tem os bytes guardados NA CHEGADA (cache de mídia);
//   (b) a leitura usa a cópia guardada mesmo com a Evolution
//   caída, e a fila de PDFs recupera e guarda a cópia ao abrir;
//   (c) item legado sem cópia + Evolution fora → mensagem honesta
//   ("chega quando o WhatsApp reconectar"), nunca tela em branco.
// Supabase/Evolution simulados por HTTP, em memória.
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "painel-grupos-sel-"));
process.chdir(tmp);
const SEGREDO_TESTE = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_WEBHOOK_SECRET = SEGREDO_TESTE;
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.VITE_SUPABASE_URL;
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";
const G_REALIZA = "120363425046306531@g.us";
const G_AGENDA = "120363428524531009@g.us";
const G_OUTRO = "120363416808425770@g.us";
const G_MON = "120363410645069872@g.us"; // só existe em mon_grupos
const G_ABA = "120363429367263137@g.us"; // aceito só na aba WhatsApp
const G_SEMNOME = "120363400000009999@g.us"; // selecionado sem nome em fonte nenhuma
const SYNC_CACHE = "2026-12-22T23:00:00.000Z";
const PDF_BYTES = Buffer.from("%PDF-1.4 mapa de teste da rodada");

// ── Supabase simulado (REST + Auth Admin + Storage) ──────────
const db: Record<string, any[]> = {
  app_config: [
    {
      user_id: "shared",
      data: {
        monitoramentoWhatsappAceites: {
          grupos: [G_ABA, G_REALIZA],
          visibilidade: {},
        },
        monitoramentoGruposSelecionados: {
          jids: [G_REALIZA, G_SEMNOME],
          vinculos: { [G_REALIZA]: "Chácara Cumaru", [G_SEMNOME]: "__MULTI__" },
          empreendimentosConhecidos: [],
        },
        monitoramentoWhatsappGruposCache: {
          grupos: [
            { jid: G_REALIZA, nome: "REALIZA MONTE ALEGRE", fotoUrl: "https://foto.teste/realiza.jpg", participantes: 57 },
            { jid: G_AGENDA, nome: "AGENDA & CADASTROS", fotoUrl: null, participantes: 12 },
            { jid: G_OUTRO, nome: "Grupo Qualquer", fotoUrl: null },
          ],
          fotosClientes: {},
          atualizadoEm: SYNC_CACHE,
        },
      },
    },
  ],
  local_users: [
    { id: "lu-admin-1", email: "admin@teste.local", is_admin: true, profile: { nome: "Rafael Tavares" } },
  ],
  empreendimentos: [],
  mon_grupos: [
    {
      id: G_MON,
      user_id: UUID_ADMIN,
      grupo_jid: G_MON,
      nome: "Grupo So do Monitor",
      empreendimento_nome: null,
      ativo: false,
    },
  ],
  mon_mensagens: [
    {
      id: `${G_REALIZA}:DOC-LEGADO`,
      user_id: UUID_ADMIN,
      grupo_jid: G_REALIZA,
      mensagem_id: "DOC-LEGADO",
      remetente_nome: "Alguém",
      remetente_jid: "5593000000000@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-20T10:00:00.000Z",
      resultado: {},
      documento: {
        nomeArquivo: "mapa-legado.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: false,
        erroDownload: "A Evolution não devolveu o arquivo (HTTP 500).",
      },
    },
  ],
  mon_marcacoes: [],
};
const storageObjetos = new Map<string, Buffer>();

function aplicarFiltros(linhas: any[], params: URLSearchParams): any[] {
  let saida = [...linhas];
  for (const [chave, valor] of params.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(chave)) continue;
    if (valor.startsWith("eq.")) {
      const alvo = valor.slice(3);
      saida = saida.filter((l) => String(l[chave] ?? "") === alvo);
    } else if (valor.startsWith("gte.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(l[chave] ?? "") >= alvo);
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
  const lerCorpoBruto = () =>
    new Promise<Buffer>((resolve) => {
      const partes: Buffer[] = [];
      req.on("data", (c) => partes.push(c as Buffer));
      req.on("end", () => resolve(Buffer.concat(partes)));
    });
  (async () => {
    if (url.pathname === "/auth/v1/admin/users") {
      return json({
        users: [
          { id: UUID_ADMIN, email: "admin@teste.local", created_at: "2024-01-01T00:00:00.000Z" },
        ],
      });
    }
    // Assinatura de URL do Storage: /storage/v1/object/sign/<bucket>/<caminho>
    const msign = url.pathname.match(/^\/storage\/v1\/object\/sign\/(.+)$/);
    if (msign && req.method === "POST") {
      await lerCorpoBruto();
      return json({ signedURL: `/storage/v1/object/sign/${msign[1]}?token=teste` });
    }
    const ms = url.pathname.match(/^\/storage\/v1\/object\/(.+)$/);
    if (ms) {
      const chave = decodeURIComponent(ms[1]);
      if (req.method === "POST" || req.method === "PUT") {
        storageObjetos.set(chave, await lerCorpoBruto());
        return json({ Key: chave });
      }
      if (req.method === "GET") {
        const bytes = storageObjetos.get(chave);
        if (!bytes) return json({ error: "not_found" }, 404);
        res.writeHead(200, { "content-type": "application/octet-stream" });
        return res.end(bytes);
      }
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
          return json(
            { code: "PGRST116", details: "0 rows", message: "JSON object requested, no rows" },
            406
          );
        return json(linhas[0]);
      }
      return json(linhas);
    }
    if (req.method === "POST") {
      const corpo = JSON.parse((await lerCorpoBruto()).toString() || "{}");
      const itens = Array.isArray(corpo) ? corpo : [corpo];
      const onConflict = url.searchParams.get("on_conflict") || "id";
      const prefer = String(req.headers.prefer || "");
      const ignorar = prefer.includes("resolution=ignore-duplicates");
      for (const item of itens) {
        if (!item.id && tabela.startsWith("mon_")) item.id = `auto-${db[tabela].length + 1}-${Date.now()}`;
        const chavesConflito = onConflict.split(",");
        const idx = db[tabela].findIndex((l) =>
          chavesConflito.every((k) => String(l[k] ?? "") === String(item[k] ?? ""))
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
      const corpo = JSON.parse((await lerCorpoBruto()).toString() || "{}");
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

// ── Evolution simulada (comportamento mutável) ───────────────
let evoGruposStatus = 200;
let evoState = "open";
let evoMidiaOk = true;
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
    if (url.pathname.startsWith("/instance/connectionState/"))
      return json({ instance: { instanceName: "monitoramento", state: evoState } });
    if (url.pathname === "/instance/fetchInstances")
      return json([
        { instance: { instanceName: "monitoramento", ownerJid: "5593992332012@s.whatsapp.net" } },
      ]);
    if (url.pathname.startsWith("/group/fetchAllGroups/")) {
      if (evoGruposStatus !== 200) return json({ error: "sessao fechada" }, evoGruposStatus);
      return json([
        { id: G_REALIZA, subject: "REALIZA ALENQUER", size: 57 },
        { id: G_AGENDA, subject: "AGENDA & CADASTROS", size: 12 },
        { id: G_OUTRO, subject: "Grupo Qualquer", size: 3 },
      ]);
    }
    if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
      if (req.method === "POST") await lerCorpo();
      return json({ profilePictureUrl: null });
    }
    if (url.pathname.startsWith("/chat/getBase64FromMediaMessage/")) {
      await lerCorpo();
      if (!evoMidiaOk) return json({ error: "sessao fechada" }, 500);
      return json({ base64: PDF_BYTES.toString("base64"), mimetype: "application/pdf" });
    }
    return json({ erro: "rota desconhecida" }, 404);
  })();
});
await new Promise<void>((r) => stubEvo.listen(0, r));
const evoPorta = (stubEvo.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${evoPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

// ── App sob teste ────────────────────────────────────────────
const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const { localUsersService } = await import("./localUsersService.js");
await localUsersService.create({
  id: "u-admin",
  email: "admin@teste.local",
  password: "senha-teste",
  isAdmin: true,
});
const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
};
const app = express();
app.use(express.json({ limit: "25mb" }));
app.use(
  "/api",
  createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null)
);
const servidor = await new Promise<http.Server>((r) => {
  const s = app.listen(0, () => r(s));
});
const porta = (servidor.address() as any).port;
const base = `http://127.0.0.1:${porta}/api`;
const origem = `http://127.0.0.1:${porta}`;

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

function eventoDocumento(grupoJid: string, id: string, nomeArquivo: string) {
  return {
    event: "messages.upsert",
    instance: "monitoramento",
    data: {
      key: {
        id,
        remoteJid: grupoJid,
        fromMe: false,
        participant: "5593000000000@s.whatsapp.net",
      },
      pushName: "Remetente Teste",
      message: {
        documentMessage: { fileName: nomeArquivo, mimetype: "application/pdf" },
      },
      messageTimestamp: Math.floor(Date.now() / 1000),
    },
  };
}

async function webhook(corpo: any) {
  const r = await fetch(`${base}/monitoramento/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-monitoramento-secret": SEGREDO_TESTE },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, j: await r.json().catch(() => null) };
}

// ══ ACRÉSCIMO 3 (23/12/2026): Painel lista os SELECIONADOS ══
// Seleção salva com 2 grupos; Evolution FORA DO AR (500).
// G_REALIZA tem nome+foto no CACHE (nome diferente do subject
// da Evolution, pra provar que o cache manda). G_SEMNOME não
// tem nome em fonte nenhuma → "Grupo sem nome · final 9999".
evoGruposStatus = 500;
const painel = await chamar("GET", "/monitoramento/painel", { usuario: "u-admin" });
teste("painel responde ok", painel.j?.ok === true, JSON.stringify(painel.j).slice(0, 200));
const sel = Array.isArray(painel.j?.gruposSelecionados) ? painel.j.gruposSelecionados : [];
teste("gruposSelecionados traz os 2 da seleção salva", sel.length === 2, JSON.stringify(sel).slice(0, 300));
const itemRealiza = sel.find((g: any) => g.jid === G_REALIZA);
teste(
  "selecionado com nome do CACHE (não o da Evolution)",
  itemRealiza?.nome === "REALIZA MONTE ALEGRE",
  JSON.stringify(itemRealiza)
);
teste(
  "selecionado traz a foto do cache e o vínculo",
  itemRealiza?.fotoUrl === "https://foto.teste/realiza.jpg" &&
    itemRealiza?.vinculo === "Chácara Cumaru",
  JSON.stringify(itemRealiza)
);
const itemSemNome = sel.find((g: any) => g.jid === G_SEMNOME);
teste(
  "sem nome em fonte nenhuma → 'Grupo sem nome · final 9999'",
  itemSemNome?.nome === "Grupo sem nome · final 9999" &&
    itemSemNome?.vinculo === "__MULTI__",
  JSON.stringify(itemSemNome)
);
teste(
  "nenhum selecionado com o nome seco 'Grupo'",
  sel.every((g: any) => g.nome && g.nome !== "Grupo"),
  JSON.stringify(sel).slice(0, 200)
);

console.log(`\n${total - falhas}/${total} testes passaram`);
process.exit(falhas ? 1 : 0);
