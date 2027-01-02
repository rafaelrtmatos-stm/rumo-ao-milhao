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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "grupos-offline-pdf-"));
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
        monitoramentoWhatsappGruposCache: {
          grupos: [
            { jid: G_REALIZA, nome: "REALIZA ALENQUER", fotoUrl: null, participantes: 57 },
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

// ══ DEFEITO 1a: sugestão removida ════════════════════════════
const g1 = await chamar("GET", "/monitoramento/grupos", { usuario: "u-admin" });
teste("grupos ao vivo responde acessível", g1.j?.acessivel === true && g1.j?.fonte === "ao_vivo", JSON.stringify(g1.j).slice(0, 200));
teste(
  "sem seleção salva, NENHUM grupo vem marcado (sugestão do Paes removida)",
  Array.isArray(g1.j?.grupos) &&
    g1.j.grupos.length === 3 &&
    g1.j.grupos.every((g: any) => g.selecionado === false && g.empreendimento === ""),
  JSON.stringify(g1.j?.grupos)
);
teste("selecaoSugerida não existe mais como comportamento", g1.j?.selecaoSugerida === false);

// ══ DEFEITO 1b: salvar e reler do CACHE com a Evolution fora ═
const post = await chamar("POST", "/monitoramento/grupos", {
  usuario: "u-admin",
  corpo: {
    grupos: [{ jid: G_REALIZA, empreendimento: "PAES DE CARVALHO" }],
    todos: [G_REALIZA, G_AGENDA, G_OUTRO],
    nomes: { [G_REALIZA]: "REALIZA ALENQUER", [G_AGENDA]: "AGENDA & CADASTROS", [G_OUTRO]: "Grupo Qualquer" },
    empreendimentosConhecidos: ["PAES DE CARVALHO"],
  },
});
teste("salvar seleção persiste", post.j?.persistido === true, JSON.stringify(post.j));
teste(
  "seleção gravada na config compartilhada",
  db.app_config[0].data.monitoramentoGruposSelecionados?.jids?.includes(G_REALIZA) === true,
  JSON.stringify(db.app_config[0].data.monitoramentoGruposSelecionados)
);

evoGruposStatus = 500;
evoState = "close";
const g2 = await chamar("GET", "/monitoramento/grupos", { usuario: "u-admin" });
teste(
  "Evolution fora: lista vem do CACHE (acessível, fonte cache, sincronizadoEm)",
  g2.j?.acessivel === true && g2.j?.fonte === "cache" && g2.j?.sincronizadoEm === SYNC_CACHE,
  JSON.stringify(g2.j).slice(0, 250)
);
const porJid = new Map<string, any>(
  (g2.j?.grupos || []).map((g: any) => [g.jid, g] as [string, any])
);
teste(
  "cache: seleção salva aplicada (REALIZA marcado com vínculo; demais desmarcados)",
  porJid.get(G_REALIZA)?.selecionado === true &&
    porJid.get(G_REALIZA)?.empreendimento === "PAES DE CARVALHO" &&
    porJid.get(G_AGENDA)?.selecionado === false &&
    porJid.get(G_OUTRO)?.selecionado === false,
  JSON.stringify(g2.j?.grupos)
);
teste(
  "cache: grupo que só existe em mon_grupos entra como complemento",
  porJid.get(G_MON)?.nome === "Grupo So do Monitor" && porJid.get(G_MON)?.selecionado === false,
  JSON.stringify(g2.j?.grupos?.map((g: any) => g.jid))
);

// ══ DEFEITO 2a: bytes guardados na chegada (grupo só da aba) ═
evoMidiaOk = true;
const wh = await webhook(eventoDocumento(G_ABA, "DOC-ABA-1", "mapa-aba.pdf"));
teste("webhook do documento (grupo só da aba) responde 200", wh.status === 200, JSON.stringify(wh.j).slice(0, 200));
const chaveCacheAba = `whatsapp-midia/${G_ABA.replace(/[^0-9A-Za-z]+/g, "_")}/DOC-ABA-1`;
teste(
  "bytes do documento guardados na chegada (cache de mídia)",
  storageObjetos.get(chaveCacheAba)?.equals(PDF_BYTES) === true,
  `chaves: ${[...storageObjetos.keys()].join(", ")}`
);
const linhaAba = db.mon_mensagens.find((l) => l.id === `${G_ABA}:DOC-ABA-1`);
teste("mensagem do documento registrada", !!linhaAba && linhaAba.tipo_midia === "documento");

// ══ DEFEITO 2b: leitura da cópia com a Evolution caída ═══════
evoMidiaOk = false;
const tok = await chamar("POST", "/whatsapp/midia-token", {
  usuario: "u-admin",
  corpo: { jid: G_ABA, mensagemId: "DOC-ABA-1" },
});
teste("token de mídia emitido", tok.j?.ok === true && typeof tok.j?.url === "string", JSON.stringify(tok.j));
const midiaResp = await fetch(`${origem}${tok.j.url}`);
const midiaBytes = Buffer.from(await midiaResp.arrayBuffer());
teste(
  "mídia lida da CÓPIA guardada (Evolution fora, bytes íntegros)",
  midiaResp.status === 200 && midiaBytes.equals(PDF_BYTES),
  `status ${midiaResp.status}`
);

// ══ DEFEITO 2c: legado sem cópia + Evolution fora → honesto ══
const tokLeg = await chamar("POST", "/whatsapp/midia-token", {
  usuario: "u-admin",
  corpo: { jid: G_REALIZA, mensagemId: "DOC-LEGADO" },
});
const legResp = await fetch(`${origem}${tokLeg.j.url}`);
const legJson = await legResp.json().catch(() => null);
teste(
  "legado sem cópia: /whatsapp/midia responde a mensagem honesta",
  legResp.status === 404 &&
    typeof legJson?.error === "string" &&
    legJson.error.includes("reconectar"),
  `${legResp.status} ${JSON.stringify(legJson)}`
);
const filaUrl1 = await chamar("GET", `/monitoramento/pdfs/${encodeURIComponent(`${G_REALIZA}:DOC-LEGADO`)}/url`, {
  usuario: "u-admin",
});
teste(
  "legado sem cópia: /pdfs/:id/url responde a mensagem honesta",
  filaUrl1.status === 404 &&
    typeof filaUrl1.j?.error === "string" &&
    filaUrl1.j.error.includes("reconectar"),
  `${filaUrl1.status} ${JSON.stringify(filaUrl1.j)}`
);

// ══ DEFEITO 2b (fila): recuperação tardia busca e GUARDA ═════
evoMidiaOk = true;
const filaUrl2 = await chamar("GET", `/monitoramento/pdfs/${encodeURIComponent(`${G_REALIZA}:DOC-LEGADO`)}/url`, {
  usuario: "u-admin",
});
teste(
  "recuperação tardia: /pdfs/:id/url devolve o link assinado",
  filaUrl2.status === 200 && typeof filaUrl2.j?.url === "string",
  `${filaUrl2.status} ${JSON.stringify(filaUrl2.j)}`
);
const linhaLegado = db.mon_mensagens.find((l) => l.id === `${G_REALIZA}:DOC-LEGADO`);
teste(
  "recuperação tardia: a cópia ficou GRAVADA na fila (arquivoSalvo)",
  linhaLegado?.documento?.arquivoSalvo === true &&
    [...storageObjetos.keys()].some((k) => k.startsWith("monitoramento-pdfs/")),
  JSON.stringify(linhaLegado?.documento)
);

// ══ Regressão: PDF da fila em grupo SELECIONADO ══════════════
const wh2 = await webhook(eventoDocumento(G_REALIZA, "DOC-FILA-1", "mapa-realiza.pdf"));
teste("webhook do PDF (grupo selecionado) responde 200", wh2.status === 200);
const linhaFila = db.mon_mensagens.find((l) => l.id === `${G_REALIZA}:DOC-FILA-1`);
// 01/01/2027: o PDF do grupo fica no WhatsApp; nada é guardado na chegada.
teste(
  "PDF do grupo selecionado entra na fila SEM guardar o arquivo",
  linhaFila?.documento?.noWhatsapp === true && linhaFila?.documento?.arquivoSalvo === false && !linhaFila?.documento?.storagePath &&
    ![...storageObjetos.keys()].some((k) => k.includes("DOC-FILA-1")),
  JSON.stringify(linhaFila?.documento)
);
const urlFila = await chamar("GET", `/monitoramento/pdfs/${encodeURIComponent(`${G_REALIZA}:DOC-FILA-1`)}/url`, { usuario: "u-admin" });
const abertoFila = await fetch(`${origem}${urlFila.j?.url}`);
teste(
  "abrir o PDF do grupo busca no WhatsApp e continua sem guardar",
  abertoFila.status === 200 && Buffer.from(await abertoFila.arrayBuffer()).equals(PDF_BYTES) && ![...storageObjetos.keys()].some((k) => k.includes("DOC-FILA-1")),
  `status ${abertoFila.status} ${JSON.stringify(urlFila.j)}`
);

// ══ Atualização do mapa escolhida por ele (01/01/2027) ═══════
const quando = { modo: "horas", horas: ["08:00"], dias: [0, 1] };
const semLogin = await chamar("POST", "/monitoramento/mapa/quando", { corpo: { emp: "e1", quando } });
teste("quando atualizar: sem login não grava", semLogin.status === 401 || semLogin.status === 403, String(semLogin.status));
const semChave = await chamar("POST", "/monitoramento/mapa/agendado", { corpo: { emp: "e1" } });
teste("agendado: sem a chave do banco não roda", semChave.status === 401, String(semChave.status));
const semEmp = await chamar("POST", "/monitoramento/mapa/atualizar", { usuario: "u-admin", corpo: {} });
teste("atualizar: pede o mapa", semEmp.status === 400, String(semEmp.status));

console.log(`\n${total - falhas}/${total} verificações passaram.`);
servidor.close();
stubEvo.close();
stubSupabase.close();
process.exit(falhas ? 1 : 0);
