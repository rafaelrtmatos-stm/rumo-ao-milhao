// ─────────────────────────────────────────────────────────────────────────────
// Teste da rodada 23/12/2026 (mapas não se identificavam + caixinha
// vazia) sobre server/monitoramentoWebhook.ts.
// Rodar com:  npx tsx server/nomesCadastroMapas.test.ts
//
// DEFEITO: nomesConhecidosMapas montava a lista SÓ da seleção de
// grupos salva — que está NULL (ele nunca conseguiu salvar).
// Lista vazia ⇒ nenhum mapa se identificava pelo nome e o GET
// /pdfs devolvia empreendimentosConhecidos vazio (a caixinha
// "Escolha o empreendimento…" abria sem nenhuma opção).
// CORREÇÃO: a lista vem do CADASTRO (tabela empreendimentos,
// data.nome), mesclada com a seleção. Aqui a seleção está
// AUSENTE de propósito (app_config sem a chave) e mesmo assim:
//  - o GET /pdfs devolve os nomes do cadastro (caixinha cheia);
//  - bela_vista/vitoria_regia se identificam pelo nome na
//    leitura (e gravam), com a Evolution FORA DO AR;
//  - chacara_cumaru vence "Cumaru" pelo casamento mais longo;
//  - nome ambíguo (casa com dois, sem desempate) NÃO identifica;
//  - documento que CHEGA pelo webhook também se identifica.
// Supabase/Evolution simulados por HTTP, em memória (mesmo
// padrão de gruposOfflinePdf.test.ts).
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nomes-cadastro-mapas-"));
process.chdir(tmp);
const SEGREDO_TESTE = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_WEBHOOK_SECRET = SEGREDO_TESTE;
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.VITE_SUPABASE_URL;
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";
const G_MAPAS = "120363410645069872@g.us";
const PDF_BYTES = Buffer.from("%PDF-1.4 mapa de teste da rodada");

const NOMES_CADASTRO = [
  "BELA VISTA DO MARARU",
  "VITORIA REGIA",
  "Cumaru",
  "Chácara Cumaru",
  "Flor de Lótus",
  "Porto Belo",
  "Ponte Alta",
];

// ── Supabase simulado (REST + Auth Admin + Storage) ──────────
const db: Record<string, any[]> = {
  // SEM a chave monitoramentoGruposSelecionados: seleção NULL,
  // exatamente o estado real do banco hoje.
  app_config: [{ user_id: "shared", data: {} }],
  local_users: [
    { id: "lu-admin-1", email: "admin@teste.local", is_admin: true, profile: { nome: "Rafael Tavares" } },
  ],
  empreendimentos: NOMES_CADASTRO.map((nome, i) => ({
    id: `emp-${i + 1}`,
    data: { nome },
  })),
  mon_grupos: [],
  mon_mensagens: [
    {
      id: `${G_MAPAS}:DOC-BELA`,
      user_id: UUID_ADMIN,
      grupo_jid: G_MAPAS,
      mensagem_id: "DOC-BELA",
      remetente_nome: "Francinei M.",
      remetente_jid: "5593000000000@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-22T16:52:00.000Z",
      resultado: {},
      documento: {
        nomeArquivo: "bela_vista_do_mararu_mapa_lotes_22-12-2026_16h41.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
      },
    },
    {
      id: `${G_MAPAS}:DOC-VITORIA`,
      user_id: UUID_ADMIN,
      grupo_jid: G_MAPAS,
      mensagem_id: "DOC-VITORIA",
      remetente_nome: "Francinei M.",
      remetente_jid: "5593000000000@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-21T11:24:00.000Z",
      resultado: {},
      documento: {
        nomeArquivo: "vitoria_regia_mapa_lotes_21-12-2026_11h24.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
      },
    },
    {
      id: `${G_MAPAS}:DOC-CUMARU`,
      user_id: UUID_ADMIN,
      grupo_jid: G_MAPAS,
      mensagem_id: "DOC-CUMARU",
      remetente_nome: "Carol Andrade",
      remetente_jid: "5593000000000@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-22T15:51:00.000Z",
      resultado: {},
      documento: {
        nomeArquivo: "chacara_cumaru_mapa_lotes_22-12-2026_15h51.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
      },
    },
    {
      id: `${G_MAPAS}:DOC-AMBIGUO`,
      user_id: UUID_ADMIN,
      grupo_jid: G_MAPAS,
      mensagem_id: "DOC-AMBIGUO",
      remetente_nome: "Alguém",
      remetente_jid: "5593000000000@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-22T10:00:00.000Z",
      resultado: {},
      documento: {
        nomeArquivo: "porto_belo_ponte_alta_mapa_lotes_22-12-2026_10h00.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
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

// ── Evolution simulada: grupos FORA DO AR (500), mídia ok ────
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
        { instance: { instanceName: "monitoramento", ownerJid: "5593992332012@s.whatsapp.net" } },
      ]);
    if (url.pathname.startsWith("/group/fetchAllGroups/"))
      return json({ error: "sessao fechada" }, 500);
    if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
      if (req.method === "POST") await lerCorpo();
      return json({ profilePictureUrl: null });
    }
    if (url.pathname.startsWith("/chat/getBase64FromMediaMessage/")) {
      await lerCorpo();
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

const itemPorId = (j: any, id: string) =>
  (j?.itens || []).find((i: any) => i.id.endsWith(id));

// ══ 1) Caixinha alimentada pelo CADASTRO (seleção NULL) ═════
const f1 = await chamar("GET", "/monitoramento/pdfs", { usuario: "u-admin" });
teste("GET /pdfs responde 200", f1.status === 200, JSON.stringify(f1.j).slice(0, 200));
teste(
  "empreendimentosConhecidos vem do CADASTRO mesmo sem seleção salva",
  Array.isArray(f1.j?.empreendimentosConhecidos) &&
    NOMES_CADASTRO.every((n) => f1.j.empreendimentosConhecidos.includes(n)),
  JSON.stringify(f1.j?.empreendimentosConhecidos)
);

// ══ 2) Identificação na leitura (Evolution fora do ar) ══════
const bela = itemPorId(f1.j, "DOC-BELA");
teste(
  "bela_vista_do_mararu… identifica BELA VISTA DO MARARU pelo nome",
  bela?.empreendimento === "BELA VISTA DO MARARU" && bela?.identificadoPor === "nome",
  JSON.stringify(bela)
);
const vitoria = itemPorId(f1.j, "DOC-VITORIA");
teste(
  "vitoria_regia… identifica VITORIA REGIA pelo nome",
  vitoria?.empreendimento === "VITORIA REGIA",
  JSON.stringify(vitoria)
);
const cumaru = itemPorId(f1.j, "DOC-CUMARU");
teste(
  "chacara_cumaru… identifica 'Chácara Cumaru' (mais longo vence 'Cumaru')",
  cumaru?.empreendimento === "Chácara Cumaru",
  JSON.stringify(cumaru)
);
const ambiguo = itemPorId(f1.j, "DOC-AMBIGUO");
teste(
  "nome ambíguo (Porto Belo × Ponte Alta) NÃO é identificado sozinho",
  !ambiguo?.empreendimento,
  JSON.stringify(ambiguo)
);
teste(
  "a identificação da leitura foi GRAVADA no banco",
  db.mon_mensagens.find((l) => l.id.endsWith("DOC-BELA"))?.documento?.empreendimento ===
    "BELA VISTA DO MARARU" &&
    !db.mon_mensagens.find((l) => l.id.endsWith("DOC-AMBIGUO"))?.documento?.empreendimento,
  JSON.stringify(db.mon_mensagens.map((l) => l.documento?.empreendimento))
);

// ══ 3) Identificação na CHEGADA (webhook) ═══════════════════
const wh = await webhook(
  eventoDocumento(G_MAPAS, "DOC-VITORIA-NOVO", "vitoria_regia_mapa_lotes_23-12-2026_09h00.pdf")
);
teste("webhook do documento responde 200", wh.status === 200, JSON.stringify(wh.j).slice(0, 200));
const f2 = await chamar("GET", "/monitoramento/pdfs", { usuario: "u-admin" });
const novo = (f2.j?.itens || []).find((i: any) =>
  String(i.nomeArquivo || "").includes("23-12-2026")
);
teste(
  "documento que chegou pelo webhook já vem identificado (VITORIA REGIA)",
  novo?.empreendimento === "VITORIA REGIA",
  JSON.stringify(novo)
);
const velho = itemPorId(f2.j, "DOC-VITORIA");
teste(
  "regra do mais novo: o mapa de 21/12 virou 'substituido' com a chegada do de 23/12",
  velho?.status === "substituido",
  JSON.stringify(velho)
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
servidor.close();
stubSupabase.close();
stubEvo.close();
if (falhas > 0) process.exit(1);
