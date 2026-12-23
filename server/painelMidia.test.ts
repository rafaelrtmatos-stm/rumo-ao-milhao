// ─────────────────────────────────────────────────────────────────────────────
// Teste da rodada MONITORAMENTO COMPLETO (23/12/2026) — servidor:
//   FRENTE 1: GET /monitoramento/painel devolve as marcações
//     reais de mon_mensagens (incl. a DUPLICIDADE REAL do Realiza
//     Monte Alegre: Q D L5 da Jussaramia marcado por Alexandrea e
//     por Max Igor) + estado persistido editável.
//   FRENTE 2: POST /monitoramento/grupos grava a seleção ONDE O
//     WEBHOOK LÊ (app_config monitoramentoGruposSelecionados) —
//     prova funcional: depois de ligar o grupo, o webhook
//     processa a marcação dele e o PDF dele entra na fila.
//   FRENTE 3: etiqueta com VÁRIOS lotes no /whatsapp/enviar —
//     409 nomeando TODOS os vendidos; sucesso grava a marcação
//     estruturada (origem 'etiqueta') que aparece no painel.
//   FRENTE 4: mídia sob demanda (token curto → bytes da Evolution
//     → cache no bucket privado → Range 206) e transcrição Groq
//     gravada junto da mensagem (2ª vez não retranscreve).
//   ALERTA DO CORRETOR: envia pro número do cadastro (ou do
//     corretor que já marcou no grupo).
// Supabase/Evolution/Groq simulados por HTTP, em memória.
// Rodar com:  npx tsx server/painelMidia.test.ts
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "painel-midia-"));
process.chdir(tmp);
const SEGREDO_TESTE = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_WEBHOOK_SECRET = SEGREDO_TESTE;
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";
const GRUPO = "120363425046306531@g.us"; // Realiza Monte Alegre (real)
const OUTRO_GRUPO = "120363000000000999@g.us";

// ── Supabase simulado (REST + Auth Admin + Storage) ──────────
const db: Record<string, any[]> = {
  app_config: [
    {
      user_id: "shared",
      data: {
        monitoramentoWhatsappAceites: {
          grupos: [GRUPO],
          visibilidade: {},
        },
      },
    },
  ],
  local_users: [
    {
      id: "lu-admin-1",
      email: "admin@teste.local",
      is_admin: true,
      profile: { nome: "Rafael Tavares" },
    },
    {
      id: "lu-max",
      email: "max@teste.local",
      is_admin: false,
      profile: { nome: "Max Igor", telefone: "(93) 92222-2222" },
    },
  ],
  empreendimentos: [
    {
      id: 1797970011360,
      data: {
        nome: "Chácara Cumaru",
        mapaPontos: [
          { quadra: "2", lote: "60" },
          { quadra: "2", lote: "61" },
        ],
        lotesInfo: {
          "2-61": {
            status: "vendido",
            clienteNome: "Cliente do L61",
            dataVenda: "2026-12-20",
          },
        },
      },
    },
  ],
  mon_grupos: [
    {
      id: GRUPO,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      nome: "Realiza Monte Alegre",
      empreendimento_nome: null,
      ativo: true,
    },
  ],
  mon_mensagens: [
    // DUPLICIDADE REAL (exportação do Realiza Monte Alegre):
    // QD L5 da Jussaramia — Alexandrea marcou 06/11, Max Igor 07/12.
    {
      id: `${GRUPO}:EXP-DUP1`,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      mensagem_id: "EXP-DUP1",
      remetente_nome: "Alexandrea V. Kishi",
      remetente_jid: "5593111111111@s.whatsapp.net",
      texto_original: "Q D lote 5 vendido",
      tipo_midia: "texto",
      recebida_em: "2026-11-06T15:04:00.000Z",
      resultado: {
        tipo: "venda",
        empreendimento: "Jussaramia",
        quadra: "D",
        lote: "5",
        chave: "D-5",
        confianca: "alta",
        origem: "exportado",
      },
    },
    {
      id: `${GRUPO}:EXP-DUP2`,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      mensagem_id: "EXP-DUP2",
      remetente_nome: "Max Igor",
      remetente_jid: "5593222222222@s.whatsapp.net",
      texto_original: "QD 5 vendido",
      tipo_midia: "texto",
      recebida_em: "2026-12-07T11:20:00.000Z",
      resultado: {
        tipo: "venda",
        empreendimento: "Jussaramia",
        quadra: "D",
        lote: "5",
        chave: "D-5",
        confianca: "alta",
        origem: "exportado",
      },
    },
    {
      id: `${GRUPO}:EXP-RES1`,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      mensagem_id: "EXP-RES1",
      remetente_nome: "Marcelo Silva",
      remetente_jid: "5593333333333@s.whatsapp.net",
      texto_original: "QO L6 reservado",
      tipo_midia: "texto",
      recebida_em: new Date(Date.now() - 2 * 3600000).toISOString(),
      resultado: {
        tipo: "marcacao",
        empreendimento: "Jussaramia",
        quadra: "O",
        lote: "6",
        chave: "O-6",
        confianca: "alta",
        origem: "exportado",
      },
    },
    // Mídia (Frente 4)
    {
      id: `${GRUPO}:EVO-IMG-1`,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      mensagem_id: "EVO-IMG-1",
      remetente_nome: "Carol Andrade",
      remetente_jid: "5593444444444@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "imagem",
      recebida_em: new Date(Date.now() - 3600000).toISOString(),
      resultado: {},
    },
    {
      id: `${GRUPO}:EVO-AUD-1`,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      mensagem_id: "EVO-AUD-1",
      remetente_nome: "Carol Andrade",
      remetente_jid: "5593444444444@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "audio",
      recebida_em: new Date(Date.now() - 3500000).toISOString(),
      resultado: {},
    },
    {
      id: `${GRUPO}:EVO-DOC-1`,
      user_id: UUID_ADMIN,
      grupo_jid: GRUPO,
      mensagem_id: "EVO-DOC-1",
      remetente_nome: "Carol Andrade",
      remetente_jid: "5593444444444@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: new Date(Date.now() - 3400000).toISOString(),
      resultado: {},
      documento: { nomeArquivo: "mapa-jussaramia.pdf" },
    },
  ],
  mon_marcacoes: [],
};
const storageObjetos = new Map<string, Buffer>();

function aplicarFiltros(linhas: any[], params: URLSearchParams): any[] {
  let saida = [...linhas];
  for (const [chave, valor] of params.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(chave))
      continue;
    if (valor.startsWith("eq.")) {
      const alvo = valor.slice(3);
      saida = saida.filter((l) => String(l[chave] ?? "") === alvo);
    } else if (valor.startsWith("gte.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(l[chave] ?? "") >= alvo);
    } else if (valor.startsWith("lte.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(l[chave] ?? "") <= alvo);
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
          {
            id: UUID_ADMIN,
            email: "admin@teste.local",
            created_at: "2024-01-01T00:00:00.000Z",
          },
        ],
      });
    }
    // Storage: /storage/v1/object/<bucket>/<caminho>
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
            {
              code: "PGRST116",
              details: "The result contains 0 rows",
              message: "JSON object requested, multiple (or no) rows returned",
            },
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

// ── Evolution simulada ───────────────────────────────────────
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const OGG_BYTES = Buffer.from("OggS-audio-de-teste-0123456789");
const PDF_BYTES = Buffer.from("%PDF-1.4 documento de teste");
let chamadasGetBase64 = 0;
const enviosTexto: any[] = [];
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
      return json({ instance: { instanceName: "monitoramento", state: "open" } });
    if (url.pathname === "/instance/fetchInstances")
      return json([
        {
          instance: {
            instanceName: "monitoramento",
            ownerJid: "5593999999999@s.whatsapp.net",
          },
        },
      ]);
    if (url.pathname.startsWith("/group/fetchAllGroups/"))
      return json([
        { id: GRUPO, subject: "Realiza Monte Alegre", size: 30 },
        { id: OUTRO_GRUPO, subject: "Grupo Fora", size: 5 },
      ]);
    if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
      if (req.method === "POST") await lerCorpo();
      return json({ profilePictureUrl: null });
    }
    if (url.pathname.startsWith("/group/findGroupInfos/"))
      return json({ erro: "sem infos" }, 404);
    if (url.pathname.startsWith("/chat/findChats/")) return json([]);
    if (url.pathname.startsWith("/chat/findMessages/")) {
      await lerCorpo();
      return json({ messages: { records: [], total: 0, pages: 1, currentPage: 1 } });
    }
    if (url.pathname.startsWith("/chat/getBase64FromMediaMessage/")) {
      const corpo = await lerCorpo();
      chamadasGetBase64++;
      const id = String(corpo?.message?.key?.id || "");
      const bytes =
        id === "EVO-AUD-1" ? OGG_BYTES : id === "EVO-DOC-1" ? PDF_BYTES : PNG_BYTES;
      const mime =
        id === "EVO-AUD-1"
          ? "audio/ogg; codecs=opus"
          : id === "EVO-DOC-1"
            ? "application/pdf"
            : "image/jpeg";
      return json({ base64: bytes.toString("base64"), mimetype: mime });
    }
    if (url.pathname.startsWith("/message/sendText/")) {
      const corpo = await lerCorpo();
      enviosTexto.push(corpo);
      return json({ key: { id: `ENV-${enviosTexto.length}` } });
    }
    return json({ erro: "rota desconhecida" }, 404);
  })();
});
await new Promise<void>((r) => stubEvo.listen(0, r));
const evoPorta = (stubEvo.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${evoPorta}`;
process.env.EVOLUTION_API_KEY = ["chave", "de", "teste"].join("-");
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

// ── Groq simulada ────────────────────────────────────────────
let chamadasGroq = 0;
const stubGroq = http.createServer((req, res) => {
  const partes: Buffer[] = [];
  req.on("data", (c) => partes.push(c as Buffer));
  req.on("end", () => {
    chamadasGroq++;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ text: "Transcrição de teste do áudio do grupo." }));
  });
});
await new Promise<void>((r) => stubGroq.listen(0, r));
const groqPorta = (stubGroq.address() as any).port;
process.env.GROQ_API_KEY = "groq-de-teste";
process.env.GROQ_API_URL = `http://127.0.0.1:${groqPorta}/openai/v1`;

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
await localUsersService.create({
  id: "u-corretor",
  email: "corretor@teste.local",
  password: "senha-teste",
  isAdmin: false,
});
const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
  "u-corretor": { id: "u-corretor", email: "corretor@teste.local", isAdmin: false },
};
const app = express();
app.use(express.json({ limit: "25mb" }));
app.use(
  "/api",
  createMonitoramentoRouter(
    (req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null
  )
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
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(opts.headers || {}),
  };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}

// ── FRENTE 1: painel ─────────────────────────────────────────
const painel = await chamar("GET", "/monitoramento/painel?de=2026-01-01T00:00:00.000Z", { usuario: "u-admin" });
teste("painel responde 200 pro admin", painel.status === 200 && painel.j?.ok === true, JSON.stringify(painel.j).slice(0, 200));
const marc = painel.j?.marcacoes || [];
const dupAlex = marc.find((m: any) => m.id?.includes("EXP-DUP1") || m.mensagemId === "EXP-DUP1");
const dupMax = marc.find((m: any) => m.mensagemId === "EXP-DUP2");
teste(
  "painel traz a duplicidade real QD L5 (Alexandrea × Max Igor)",
  !!dupAlex && !!dupMax &&
    dupAlex.quadra === "D" && dupAlex.lote === "5" &&
    dupMax.corretorNome === "Max Igor" &&
    dupAlex.empreendimento === "Jussaramia",
  JSON.stringify(marc).slice(0, 300)
);
teste(
  "painel traz a reserva (tipo marcacao)",
  marc.some((m: any) => m.tipo === "marcacao" && m.lote === "6")
);
teste(
  "leitura do painel pede login; ESCRITA no estado é só do admin",
  (await chamar("GET", "/monitoramento/painel")).status === 401 &&
    (await chamar("POST", "/monitoramento/painel/estado", {
      usuario: "u-corretor",
      corpo: { config: { prazoReservaHoras: 12 } },
    })).status === 403
);
const est = await chamar("POST", "/monitoramento/painel/estado", {
  usuario: "u-admin",
  corpo: { config: { prazoReservaHoras: 48 } },
});
const painel2 = await chamar("GET", "/monitoramento/painel?de=2026-01-01T00:00:00.000Z", { usuario: "u-admin" });
teste(
  "estado do painel persiste (prazo 24 → 48)",
  est.j?.ok === true && painel2.j?.estado?.config?.prazoReservaHoras === 48,
  JSON.stringify(painel2.j?.estado)
);

// ── FRENTE 2: ativação grava onde o webhook lê ───────────────
const antes = db.app_config[0].data.monitoramentoGruposSelecionados;
teste("antes: seleção do robô vazia", !antes || !antes.vinculos || Object.keys(antes.vinculos).length === 0);
const ativ = await chamar("POST", "/monitoramento/grupos", {
  usuario: "u-admin",
  corpo: {
    grupos: [{ jid: GRUPO, empreendimento: "__MULTI__" }],
    todos: [GRUPO],
    nomes: { [GRUPO]: "Realiza Monte Alegre" },
    empreendimentosConhecidos: ["Jussaramia", "Chácara Cumaru"],
  },
});
teste("ativação responde ok", ativ.status === 200 && ativ.j?.ok === true, JSON.stringify(ativ.j).slice(0, 200));
const gruposDepois = await chamar("GET", "/monitoramento/grupos", { usuario: "u-admin" });
teste(
  "vínculo MULTI persistiu e relê",
  gruposDepois.j?.grupos?.find((g: any) => g.jid === GRUPO)?.empreendimento === "__MULTI__",
  JSON.stringify(gruposDepois.j).slice(0, 300)
);
teste(
  "seleção gravada no app_config (onde o webhook lê)",
  db.app_config[0].data.monitoramentoGruposSelecionados?.vinculos?.[GRUPO] === "__MULTI__",
  JSON.stringify(db.app_config[0].data.monitoramentoGruposSelecionados)
);

// Webhook: marcação de texto no grupo recém-ligado (MULTI
// nomeando o empreendimento) é processada e gravada.
const wh = await fetch(`${base}/monitoramento/webhook`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-monitoramento-secret": SEGREDO_TESTE,
  },
  body: JSON.stringify({
    event: "messages.upsert",
    data: {
      key: {
        id: "WH-MARC-1",
        remoteJid: GRUPO,
        fromMe: false,
        participant: "5593555555555@s.whatsapp.net",
      },
      pushName: "Marcelo Silva",
      message: { conversation: "Chácara Cumaru Q2 L60 vendido" },
      messageTimestamp: Math.floor(Date.now() / 1000),
    },
  }),
});
const whJ = await wh.json().catch(() => null);
teste(
  "webhook processa a marcação do grupo ligado (não ignora)",
  whJ?.resultados?.[0]?.ignorada === undefined,
  JSON.stringify(whJ).slice(0, 300)
);
teste(
  "marcação do webhook gravada em mon_mensagens como venda da Cumaru",
  db.mon_mensagens.some(
    (l) =>
      l.mensagem_id === "WH-MARC-1" &&
      l.resultado?.tipo === "venda" &&
      l.resultado?.empreendimento === "Chácara Cumaru"
  ),
  JSON.stringify(db.mon_mensagens.filter((l) => l.mensagem_id === "WH-MARC-1"))
);

// Webhook: PDF no grupo ligado entra na fila.
const whPdf = await fetch(`${base}/monitoramento/webhook`, {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-monitoramento-secret": SEGREDO_TESTE,
  },
  body: JSON.stringify({
    event: "messages.upsert",
    data: {
      key: {
        id: "WH-PDF-1",
        remoteJid: GRUPO,
        fromMe: false,
        participant: "5593555555555@s.whatsapp.net",
      },
      pushName: "Marcelo Silva",
      message: {
        documentMessage: {
          caption: "",
          fileName: "mapa-cumaru.pdf",
          mimetype: "application/pdf",
        },
      },
      messageTimestamp: Math.floor(Date.now() / 1000),
    },
  }),
});
const whPdfJ = await whPdf.json().catch(() => null);
teste(
  "PDF do grupo ligado entra na fila do Monitoramento",
  whPdfJ?.resultados?.[0]?.pdf?.enfileirado === true,
  JSON.stringify(whPdfJ).slice(0, 300)
);
teste(
  "linha do PDF gravada com documento pendente",
  db.mon_mensagens.some(
    (l) => l.mensagem_id === "WH-PDF-1" && l.documento?.status === "pendente"
  ),
  JSON.stringify(db.mon_mensagens.filter((l) => l.mensagem_id === "WH-PDF-1"))
);

// ── FRENTE 3: etiqueta com vários lotes ──────────────────────
const etq409 = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-admin",
  corpo: {
    jid: GRUPO,
    texto: "Q2 L60 e L61 vendidos",
    lotes: [
      { quadra: "2", lote: "60" },
      { quadra: "2", lote: "61" },
    ],
    empreendimento: "Chácara Cumaru",
  },
});
teste(
  "etiqueta com lote vendido → 409 nomeando SÓ o vendido (L61, com comprador)",
  etq409.status === 409 &&
    etq409.j?.error === "lote_ja_vendido" &&
    Array.isArray(etq409.j?.lotesVendidos) &&
    etq409.j.lotesVendidos.length === 1 &&
    etq409.j.lotesVendidos[0].lote === "61" &&
    etq409.j.lotesVendidos[0].clienteNome === "Cliente do L61",
  JSON.stringify(etq409.j).slice(0, 300)
);
const etqOk = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-admin",
  corpo: {
    jid: GRUPO,
    texto: "Q2 L60 vendido",
    lotes: [{ quadra: "2", lote: "60" }],
    empreendimento: "Chácara Cumaru",
  },
});
teste("etiqueta válida envia (200)", etqOk.status === 200 && etqOk.j?.ok === true, JSON.stringify(etqOk.j).slice(0, 200));
teste(
  "marcação estruturada da etiqueta gravada (origem etiqueta)",
  db.mon_mensagens.some(
    (l) =>
      l.resultado?.etiqueta?.origem === "etiqueta" &&
      l.resultado?.etiqueta?.itens?.some(
        (i: any) => i.quadra === "2" && i.lote === "60"
      )
  ),
  JSON.stringify(db.mon_mensagens.filter((l) => l.resultado?.etiqueta)).slice(0, 300)
);
const painel3 = await chamar("GET", "/monitoramento/painel?de=2026-01-01T00:00:00.000Z", { usuario: "u-admin" });
teste(
  "marcação da etiqueta aparece no painel",
  (painel3.j?.marcacoes || []).some(
    (m: any) => m.origem === "etiqueta" && m.lote === "60"
  )
);

// ── ALERTA DO CORRETOR ───────────────────────────────────────
await chamar("POST", "/monitoramento/painel/estado", {
  usuario: "u-admin",
  corpo: { alertaCorretor: { "MAX IGOR": true, "CORRETOR INEXISTENTE": true } },
});
const alerta = await chamar("POST", "/monitoramento/alertar-corretor", {
  usuario: "u-admin",
  corpo: { corretorNome: "Max Igor", texto: "Aviso de teste" },
});
teste(
  "alerta pro Max Igor sai pelo número do cadastro",
  alerta.j?.enviado === true &&
    enviosTexto.some((e) => String(e.number) === "5593222222222@s.whatsapp.net"),
  JSON.stringify({ alerta: alerta.j, envios: enviosTexto }).slice(0, 300)
);
const alertaSem = await chamar("POST", "/monitoramento/alertar-corretor", {
  usuario: "u-admin",
  corpo: { corretorNome: "Corretor Inexistente", texto: "x" },
});
teste(
  "corretor sem número → enviado=false honesto",
  alertaSem.j?.enviado === false && alertaSem.j?.motivo === "sem_numero",
  JSON.stringify(alertaSem.j)
);

// ── FRENTE 4: mídia sob demanda + cache + Range ──────────────
const tok = await chamar("POST", "/whatsapp/midia-token", {
  usuario: "u-admin",
  corpo: { jid: GRUPO, mensagemId: "EVO-IMG-1" },
});
teste("midia-token emitido", tok.status === 200 && !!tok.j?.url, JSON.stringify(tok.j));
const urlMidia = new URL(tok.j.url as string, base.replace(/\/api$/, "")).toString();
const r1 = await fetch(urlMidia);
const bytes1 = Buffer.from(await r1.arrayBuffer());
teste(
  "GET da mídia devolve os bytes da Evolution",
  r1.status === 200 && bytes1.equals(PNG_BYTES) && (r1.headers.get("content-type") || "").includes("image/"),
  `status=${r1.status} ct=${r1.headers.get("content-type")}`
);
teste("bytes foram pra cache no bucket privado", storageObjetos.has("whatsapp-midia/" + GRUPO.replace(/[^a-zA-Z0-9]/g, "_") + "/EVO-IMG-1") || [...storageObjetos.keys()].some((k) => k.includes("EVO-IMG-1")), [...storageObjetos.keys()].join(","));
const chamadasApos1 = chamadasGetBase64;
const r2 = await fetch(urlMidia);
await r2.arrayBuffer();
teste(
  "2º GET vem do cache (Evolution não é chamada de novo)",
  r2.status === 200 && chamadasGetBase64 === chamadasApos1,
  `chamadas=${chamadasGetBase64} vs ${chamadasApos1}`
);
const rRange = await fetch(urlMidia, { headers: { range: "bytes=0-3" } });
const bytesRange = Buffer.from(await rRange.arrayBuffer());
teste(
  "Range devolve 206 com a fatia certa (Safari)",
  rRange.status === 206 &&
    bytesRange.equals(PNG_BYTES.subarray(0, 4)) &&
    (rRange.headers.get("content-range") || "").startsWith("bytes 0-3/"),
  `status=${rRange.status} cr=${rRange.headers.get("content-range")}`
);
const tokFora = await chamar("POST", "/whatsapp/midia-token", {
  usuario: "u-admin",
  corpo: { jid: OUTRO_GRUPO, mensagemId: "EVO-IMG-1" },
});
teste("grupo não aceito → midia-token 404", tokFora.status === 404, JSON.stringify(tokFora.j));

// ── FRENTE 4: transcrição ────────────────────────────────────
const tr1 = await chamar("POST", "/whatsapp/transcrever", {
  usuario: "u-admin",
  corpo: { jid: GRUPO, mensagemId: "EVO-AUD-1" },
});
teste(
  "transcrição devolve o texto da Groq",
  tr1.status === 200 && tr1.j?.texto === "Transcrição de teste do áudio do grupo.",
  JSON.stringify(tr1.j)
);
teste(
  "transcrição gravada junto da mensagem (objeto com texto)",
  db.mon_mensagens.find((l) => l.id === `${GRUPO}:EVO-AUD-1`)?.resultado
    ?.transcricao?.texto === "Transcrição de teste do áudio do grupo."
);
const tr2 = await chamar("POST", "/whatsapp/transcrever", {
  usuario: "u-admin",
  corpo: { jid: GRUPO, mensagemId: "EVO-AUD-1" },
});
teste(
  "2ª transcrição vem do gravado (Groq não chama de novo)",
  tr2.j?.gravada === true && chamadasGroq === 1,
  `groq=${chamadasGroq}`
);

// Conversa expõe nomeArquivo e transcricao pras bolhas.
const conv = await chamar("GET", `/whatsapp/conversas/${encodeURIComponent(GRUPO)}/mensagens`, {
  usuario: "u-admin",
});
const msgs = conv.j?.mensagens || [];
teste(
  "conversa expõe nomeArquivo do documento",
  msgs.find((m: any) => m.id === "EVO-DOC-1")?.nomeArquivo === "mapa-jussaramia.pdf",
  JSON.stringify(msgs).slice(0, 300)
);
teste(
  "conversa expõe a transcrição do áudio",
  msgs.find((m: any) => m.id === "EVO-AUD-1")?.transcricao ===
    "Transcrição de teste do áudio do grupo."
);

console.log(`\n${total - falhas}/${total} testes passaram`);
servidor.close();
process.exit(falhas > 0 ? 1 : 0);
