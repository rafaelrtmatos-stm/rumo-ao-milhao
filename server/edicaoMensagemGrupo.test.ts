// ─────────────────────────────────────────────────────────────────────────────
// Correção 28/12/2026 — EDIÇÃO de mensagem de marcação no grupo.
//
// Relato do Rafael: o corretor posta "Lote 16 / Quadra 2", o sistema
// registra Q2 L16; ele EDITA a mensagem pra "Lote 12 / Quadra 16" e
// o sistema NÃO reconhece — fica salva só a primeira postagem.
//
// Causa raiz: nas versões atuais a Evolution entrega a mensagem
// editada num evento PRÓPRIO, "messages.edited" (MESSAGES_EDITED),
// e NÃO mais dentro do messages.upsert como protocolMessage. O
// webhook (1) não assinava esse evento no cadastro da instância e
// (2) descartava qualquer evento fora de messages.upsert/apagada
// como "evento_nao_monitorado" — a edição nunca chegava ao
// reprocessamento que já existia desde 23/12 (na base de produção
// só constava 1 mensagem editada em 11.071: a de 23/12, do formato
// antigo).
//
// Este teste prova: extração nos formatos do messages.edited (e o
// defensivo em messages.update), o fluxo ponta a ponta postagem →
// edição movendo a marcação e a bolinha do lote antigo pro novo, e
// a regra irmã (mensagem apagada desfaz) intacta depois da edição.
// Carimbo da marcação corrigida: vale a hora ORIGINAL da postagem
// (recebida_em não muda) — a edição corrige o conteúdo, como no
// WhatsApp, que mantém a hora original com o selo "editada".
//
// Rodar com:  npx tsx server/edicaoMensagemGrupo.test.ts
// Supabase e Evolution simulados por HTTP, em memória.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import http from "http";
import {
  createMonitoramentoRouter,
  extrairEdicoesEvolution,
  extrairMensagensEvolution,
} from "./monitoramentoWebhook.js";
import { VINCULO_MULTI } from "../src/monitoramento/motor.js";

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

const G = "120363410645069872@g.us"; // Realiza Alenquer
const REMETENTE = "5593991112222@s.whatsapp.net";

// ══ PARTE A — extração do evento de edição ═══════════════════
const TEXTO_NOVO = "Lote 12\nQuadra 16\nPaes de Carvalho\nReservado";

// (a) messages.edited com protocolMessage MESSAGE_EDIT dentro.
const edProto = extrairEdicoesEvolution({
  event: "messages.edited",
  data: {
    key: { id: "EVT-EDIT-1", remoteJid: G, fromMe: false, participant: REMETENTE },
    pushName: "Corretor Teste",
    message: {
      protocolMessage: {
        type: "MESSAGE_EDIT",
        key: { id: "MSG-1", remoteJid: G },
        editedMessage: { conversation: TEXTO_NOVO },
      },
    },
    messageTimestamp: 1766934300,
  },
});
teste(
  "A1: messages.edited (protocolMessage) vira item de edição pro alvo certo",
  edProto.length === 1 &&
    edProto[0].edicao?.alvoId === "MSG-1" &&
    edProto[0].edicao?.novoTexto === TEXTO_NOVO &&
    edProto[0].grupoJid === G,
  JSON.stringify(edProto)
);

// (b) messages.edited com a mensagem cheia: key.id é o da ORIGINAL.
const edCheia = extrairEdicoesEvolution({
  event: "MESSAGES_EDITED",
  data: {
    key: { id: "MSG-2", remoteJid: G, fromMe: false, participant: REMETENTE },
    pushName: "Corretor Teste",
    message: { conversation: TEXTO_NOVO },
    messageTimestamp: 1766934300,
  },
});
teste(
  "A2: messages.edited (mensagem cheia) usa o key.id como alvo e o texto como novo",
  edCheia.length === 1 &&
    edCheia[0].edicao?.alvoId === "MSG-2" &&
    edCheia[0].edicao?.novoTexto === TEXTO_NOVO,
  JSON.stringify(edCheia)
);

// (b2) idem com extendedTextMessage.
const edExt = extrairEdicoesEvolution({
  event: "messages.edited",
  data: [
    {
      key: { id: "MSG-3", remoteJid: G, fromMe: false, participant: REMETENTE },
      message: { extendedTextMessage: { text: TEXTO_NOVO } },
      messageTimestamp: 1766934300,
    },
  ],
});
teste(
  "A3: messages.edited com extendedTextMessage também extrai",
  edExt.length === 1 && edExt[0].edicao?.alvoId === "MSG-3",
  JSON.stringify(edExt)
);

// (c) defensivo: messages.update com protocolMessage em update.message.
const edUpdate = extrairEdicoesEvolution({
  event: "messages.update",
  data: [
    {
      key: { id: "EVT-EDIT-9", remoteJid: G, fromMe: false },
      update: {
        message: {
          protocolMessage: {
            type: 14,
            key: { id: "MSG-1", remoteJid: G },
            editedMessage: { conversation: TEXTO_NOVO },
          },
        },
      },
    },
  ],
});
teste(
  "A4: messages.update com MESSAGE_EDIT (número 14) em update.message extrai",
  edUpdate.length === 1 && edUpdate[0].edicao?.alvoId === "MSG-1",
  JSON.stringify(edUpdate)
);

// Negativos: recibo em messages.update não é edição; REVOKE dentro
// de messages.edited não é edição (apagada tem o caminho dela);
// evento qualquer não é edição.
teste(
  "A5: negativos não viram edição",
  extrairEdicoesEvolution({
    event: "messages.update",
    data: [{ keyId: "MSG-1", remoteJid: G, status: "READ" }],
  }).length === 0 &&
    extrairEdicoesEvolution({
      event: "messages.edited",
      data: {
        key: { id: "EVT-REV", remoteJid: G },
        message: { protocolMessage: { type: "REVOKE", key: { id: "MSG-1" } } },
      },
    }).length === 0 &&
    extrairEdicoesEvolution({
      event: "messages.upsert",
      data: { key: { id: "MSG-9", remoteJid: G }, message: { conversation: "oi" } },
    }).length === 0,
  ""
);
// E o formato antigo (upsert com protocolMessage) segue extraindo
// pelo caminho de sempre — sem regressão.
teste(
  "A6: formato antigo no upsert segue reconhecido (sem regressão)",
  extrairMensagensEvolution({
    event: "messages.upsert",
    data: {
      key: { id: "EVT-OLD", remoteJid: G, fromMe: false, participant: REMETENTE },
      message: {
        protocolMessage: {
          type: "MESSAGE_EDIT",
          key: { id: "MSG-1", remoteJid: G },
          editedMessage: { conversation: TEXTO_NOVO },
        },
      },
      messageTimestamp: 1766934300,
    },
  })[0]?.edicao?.alvoId === "MSG-1",
  ""
);

// ══ PARTE B — webhook integrado: postagem → edição → apagada ═
const SEGREDO = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_WEBHOOK_SECRET = SEGREDO;
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.VITE_SUPABASE_URL;
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";

const PONTOS = [
  { quadra: "2", lote: "16", status: "disponivel", x: 10, y: 10 },
  { quadra: "2", lote: "15", status: "disponivel", x: 20, y: 10 },
  { quadra: "16", lote: "12", status: "disponivel", x: 30, y: 10 },
];
const db: Record<string, any[]> = {
  app_config: [
    {
      user_id: "shared",
      data: {
        monitoramentoGruposSelecionados: {
          jids: [G],
          vinculos: { [G]: VINCULO_MULTI },
          empreendimentosConhecidos: ["Paes de Carvalho"],
          atualizadoEm: "2026-12-28T10:00:00.000Z",
        },
        monitoramentoWhatsappAceites: { grupos: [G], visibilidade: {} },
      },
    },
  ],
  local_users: [
    { id: "lu-admin-1", email: "admin@teste.local", is_admin: true, profile: { nome: "Rafael Tavares" } },
  ],
  empreendimentos: [
    {
      id: "2001",
      data: {
        nome: "Paes de Carvalho",
        mapaPontos: PONTOS.map((p) => ({ ...p })),
        lotesInfo: {},
      },
    },
  ],
  mon_grupos: [],
  mon_mensagens: [
    {
      id: `${G}:MAPA-PAES`,
      user_id: UUID_ADMIN,
      grupo_jid: G,
      mensagem_id: "MAPA-PAES",
      remetente_nome: "Realiza Imobiliária",
      remetente_jid: "5593912477810@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-28T11:00:00.000Z",
      resultado: { tipo: "documento_mapa" },
      documento: {
        nomeArquivo: "paes_de_carvalho_mapa.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
        processadoEm: null,
        empreendimento: "Paes de Carvalho",
        identificadoPor: "nome",
      },
    },
  ],
  mon_marcacoes: [],
  mon_alertas: [],
  mon_historico: [],
  mon_mapas_versoes: [],
};

function aplicarFiltros(linhas: any[], params: URLSearchParams): any[] {
  let saida = [...linhas];
  for (const [chave, valor] of params.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(chave)) continue;
    const seta = chave.indexOf("->>");
    if (valor.startsWith("eq.")) {
      const alvo = valor.slice(3);
      if (seta > 0) {
        const [campo, sub] = [chave.slice(0, seta), chave.slice(seta + 3)];
        saida = saida.filter((l) => String(l[campo]?.[sub] ?? "") === alvo);
      } else {
        saida = saida.filter((l) => String(l[chave] ?? "") === alvo);
      }
    } else if (valor.startsWith("neq.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(l[chave] ?? "") !== alvo);
    } else if (valor === "is.null" && seta > 0) {
      const [campo, sub] = [chave.slice(0, seta), chave.slice(seta + 3).replace(/^_/, "")];
      saida = saida.filter((l) => l[campo]?.[sub] == null && l[campo]?.[`_${sub}`] == null);
    } else if (valor.startsWith("in.(") && valor.endsWith(")")) {
      const alvos = valor.slice(4, -1).split(",");
      saida = saida.filter((l) => alvos.includes(String(l[chave] ?? "")));
    }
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
    new Promise<Buffer>((resolve) => {
      const partes: Buffer[] = [];
      req.on("data", (c) => partes.push(c as Buffer));
      req.on("end", () => resolve(Buffer.concat(partes)));
    });
  (async () => {
    if (url.pathname === "/auth/v1/admin/users") {
      return json({ users: [{ id: UUID_ADMIN, email: "admin@teste.local", created_at: "2024-01-01T00:00:00.000Z" }] });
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
          return json({ code: "PGRST116", details: "0 rows", message: "JSON object requested, no rows" }, 406);
        return json(linhas[0]);
      }
      return json(linhas);
    }
    if (req.method === "POST") {
      const corpo = JSON.parse((await lerCorpo()).toString() || "{}");
      const itens = Array.isArray(corpo) ? corpo : [corpo];
      const onConflict = url.searchParams.get("on_conflict") || "id";
      const prefer = String(req.headers.prefer || "");
      const ignorar = prefer.includes("resolution=ignore-duplicates");
      for (const item of itens) {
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
      const corpo = JSON.parse((await lerCorpo()).toString() || "{}");
      const linhas = aplicarFiltros(db[tabela], url.searchParams);
      for (const l of linhas) Object.assign(l, corpo);
      const prefer = String(req.headers.prefer || "");
      if (prefer.includes("return=representation")) return json(linhas);
      res.writeHead(204);
      return res.end();
    }
    return json({ erro: "metodo" }, 405);
  })();
});
await new Promise<void>((r) => stubSupabase.listen(0, r));
process.env.SUPABASE_URL = `http://127.0.0.1:${(stubSupabase.address() as any).port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-de-teste";

const stubEvo = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  if ((req.url || "").includes("connectionState")) {
    return res.end(JSON.stringify({ instance: { instanceName: "monitoramento", state: "open" } }));
  }
  res.end(JSON.stringify({}));
});
await new Promise<void>((r) => stubEvo.listen(0, r));
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(stubEvo.address() as any).port}`;
process.env.EVOLUTION_API_KEY = "evo-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const USUARIOS: Record<string, any> = {
  admin: { id: "lu-admin-1", email: "admin@teste.local", isAdmin: true, nome: "Rafael Tavares" },
};
const app = express();
app.use(express.json());
app.use("/api", createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null));
const servidor = await new Promise<http.Server>((r) => {
  const s = app.listen(0, () => r(s));
});
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api/monitoramento`;

async function webhook(corpo: any) {
  const r = await fetch(`${base}/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-monitoramento-secret": SEGREDO },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, json: await r.json() };
}
const ts = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
function eventoTexto(id: string, texto: string, iso: string) {
  return {
    event: "messages.upsert",
    data: {
      key: { id, remoteJid: G, fromMe: false, participant: REMETENTE },
      pushName: "Corretor Teste",
      message: { conversation: texto },
      messageTimestamp: ts(iso),
    },
  };
}
const linhaDb = (mensagemId: string) => db.mon_mensagens.find((l) => l.mensagem_id === mensagemId);
const marcacoesDaMensagem = (mensagemId: string) =>
  db.mon_marcacoes.filter((l) => l.mensagem_id === `${G}:${mensagemId}`);
const ponto = (q: string, l: string) =>
  db.empreendimentos[0].data.mapaPontos.find((p: any) => p.quadra === q && p.lote === l);

// ── Postagem original: o exemplo do Rafael (Lote 16, Quadra 2) ──
const TEXTO_ORIGINAL = "Lote 16\nQuadra 2\nPaes de Carvalho\nReservado";
const r1 = await webhook(eventoTexto("MSG-1", TEXTO_ORIGINAL, "2026-12-28T13:00:00.000Z"));
teste(
  "B1: postagem registra a marcação Q2 L16",
  linhaDb("MSG-1")?.resultado?.chave === "2-16" &&
    marcacoesDaMensagem("MSG-1").some((m) => m.chave === "2-16" && m.estado === "aguardando_confirmacao"),
  JSON.stringify({ r: r1.json.resultados, m: marcacoesDaMensagem("MSG-1") })
);
teste(
  "B2: a bolinha do Q2 L16 desce pra reservado",
  ponto("2", "16")?.status === "reservado",
  JSON.stringify(ponto("2", "16"))
);

// ── A EDIÇÃO pelo evento novo (messages.edited, formato a) ─────
const r2 = await webhook({
  event: "messages.edited",
  data: {
    key: { id: "EVT-EDIT-1", remoteJid: G, fromMe: false, participant: REMETENTE },
    pushName: "Corretor Teste",
    message: {
      protocolMessage: {
        type: "MESSAGE_EDIT",
        key: { id: "MSG-1", remoteJid: G },
        editedMessage: { conversation: TEXTO_NOVO },
      },
    },
    messageTimestamp: ts("2026-12-28T13:05:00.000Z"),
  },
});
teste(
  "B3: o evento messages.edited é aceito e aplicado na mensagem original",
  r2.json.resultados?.[0]?.edicao?.aplicada === true,
  JSON.stringify(r2.json)
);
const l1 = linhaDb("MSG-1");
teste(
  "B4: texto e resultado viram o lote NOVO (Q16 L12), com o selo de editada",
  !!l1 &&
    String(l1.texto_original).includes("Quadra 16") &&
    l1.resultado?.chave === "16-12" &&
    l1.resultado?.editada === true,
  JSON.stringify(l1)
);
teste(
  "B5: a hora da marcação segue a da POSTAGEM original (13:00, não a da edição)",
  String(l1?.recebida_em || "").startsWith("2026-12-28T13:00"),
  String(l1?.recebida_em)
);
teste(
  "B6: nas tabelas, a marcação ativa é a do lote novo — a do antigo não fica ativa",
  marcacoesDaMensagem("MSG-1").some((m) => m.chave === "16-12" && m.estado === "aguardando_confirmacao") &&
    !marcacoesDaMensagem("MSG-1").some((m) => m.chave === "2-16" && m.estado === "aguardando_confirmacao"),
  JSON.stringify(marcacoesDaMensagem("MSG-1"))
);
teste(
  "B7: a bolinha do lote ANTIGO volta pra disponivel e a do NOVO fica reservada",
  ponto("2", "16")?.status === "disponivel" && ponto("16", "12")?.status === "reservado",
  JSON.stringify(db.empreendimentos[0].data.mapaPontos)
);
teste(
  "B8: a edição NÃO cria registro novo (nenhuma linha pro ID do evento)",
  !linhaDb("EVT-EDIT-1"),
  ""
);

// ── Edição no formato (b): mensagem cheia, em outra marcação ───
await webhook(eventoTexto("MSG-2", "Lote 15\nQuadra 2\nPaes de Carvalho\nReservado", "2026-12-28T13:10:00.000Z"));
const r3 = await webhook({
  event: "MESSAGES_EDITED",
  data: {
    key: { id: "MSG-2", remoteJid: G, fromMe: false, participant: REMETENTE },
    pushName: "Corretor Teste",
    message: { conversation: "Lote 16\nQuadra 2\nPaes de Carvalho\nReservado" },
    messageTimestamp: ts("2026-12-28T13:12:00.000Z"),
  },
});
teste(
  "B9: edição em mensagem cheia (MESSAGES_EDITED) também move a marcação",
  r3.json.resultados?.[0]?.edicao?.aplicada === true &&
    linhaDb("MSG-2")?.resultado?.chave === "2-16" &&
    ponto("2", "15")?.status === "disponivel" &&
    ponto("2", "16")?.status === "reservado",
  JSON.stringify({ r: r3.json.resultados, p: db.empreendimentos[0].data.mapaPontos })
);

// ── Regra irmã: apagar a mensagem editada desfaz a marcação ───
const r4 = await webhook({
  event: "messages.upsert",
  data: {
    key: { id: "EVT-REV-2", remoteJid: G, fromMe: false, participant: REMETENTE },
    pushName: "Corretor Teste",
    message: { protocolMessage: { type: "REVOKE", key: { id: "MSG-2", remoteJid: G } } },
    messageTimestamp: ts("2026-12-28T13:20:00.000Z"),
  },
});
teste(
  "B10: mensagem apagada DEPOIS da edição desfaz a marcação (bolinha libera)",
  r4.json.resultados?.[0]?.revogada?.aplicada === true &&
    linhaDb("MSG-2")?.resultado?.tipo === "revisao" &&
    linhaDb("MSG-2")?.resultado?.motivo === "mensagem_apagada" &&
    ponto("2", "16")?.status === "disponivel",
  JSON.stringify({ r: r4.json.resultados, res: linhaDb("MSG-2")?.resultado })
);

servidor.close();
stubSupabase.close();
stubEvo.close();
console.log(`\n${total - falhas}/${total} testes passaram`);
process.exit(falhas ? 1 : 0);
