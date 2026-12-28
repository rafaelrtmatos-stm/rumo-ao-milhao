// ─────────────────────────────────────────────────────────────────────────────
// Trilha de EDITADA/APAGADA no histórico do lote (28/12/2026, prévia
// aprovada pelo Rafael): dá pra VER no sistema que a marcação foi
// editada — e quando — e quando foi apagada. Não na conversa: no
// histórico do lote, com o registro durável em mon_historico.
//
// O PR #25 fez o pipeline reconhecer a edição (desfaz a antiga e
// aplica o texto novo) e apagar já desfazia. Faltava a TRILHA:
// quando o pipeline processa uma edição de mensagem de marcação,
// grava o evento (lotes de → para, hora da edição, quem marcou e
// quando marcou); quando processa uma apagada, grava o evento
// (quem marcou, quando marcou, hora em que apagou). Insert-only e
// idempotente: replay do mesmo webhook não duplica. A rota da
// central devolve os eventos resolvidos pro empreendimento — é
// deles que o histórico do lote e o selo da linha de informação
// nascem. Edição/apagada de ANTES desta publicação não tem
// registro: nada aqui retroinventa.
//
// Rodar com:  npx tsx server/trilhaEditadaApagada.test.ts
// Supabase e Evolution simulados por HTTP, em memória.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import http from "http";
import { createMonitoramentoRouter } from "./monitoramentoWebhook.js";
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
  vendas: [],
  mapas_reserva: [],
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

/** Projeção do select como o PostgREST faz (aliases com ->> e ->):
 *  sem isso, consultas como "nome:data->>nome" voltariam vazias no
 *  stub e a rota da central não enxergaria os empreendimentos. */
function projetar(linhas: any[], select: string | null): any[] {
  if (!select || select.trim() === "*") return linhas;
  const itens = select.split(",").map((s) => s.trim()).filter(Boolean);
  if (!itens.length || itens.some((i) => i.includes("("))) return linhas;
  return linhas.map((l) => {
    const out: Record<string, any> = {};
    for (const item of itens) {
      const ci = item.indexOf(":");
      const alias = ci > 0 ? item.slice(0, ci) : item;
      const expr = ci > 0 ? item.slice(ci + 1) : item;
      const setaTexto = expr.indexOf("->>");
      const seta = expr.indexOf("->");
      if (setaTexto > 0) {
        const campo = expr.slice(0, setaTexto);
        const sub = expr.slice(setaTexto + 3);
        const v = l[campo]?.[sub];
        out[alias] = v == null ? null : String(v);
      } else if (seta > 0) {
        const campo = expr.slice(0, seta);
        const sub = expr.slice(seta + 2);
        out[alias] = l[campo]?.[sub] ?? null;
      } else {
        out[alias] = l[expr] ?? null;
      }
    }
    return out;
  });
}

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
      const alvos = valor.slice(4, -1).split(",").map((x) => x.replace(/^"|"$/g, ""));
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
      const linhas = projetar(
        aplicarFiltros(db[tabela], url.searchParams),
        url.searchParams.get("select")
      );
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
function eventoEdicao(alvoId: string, textoNovo: string, iso: string, evtId: string) {
  return {
    event: "messages.edited",
    data: {
      key: { id: evtId, remoteJid: G, fromMe: false, participant: REMETENTE },
      pushName: "Corretor Teste",
      message: {
        protocolMessage: {
          type: "MESSAGE_EDIT",
          key: { id: alvoId, remoteJid: G },
          editedMessage: { conversation: textoNovo },
        },
      },
      messageTimestamp: ts(iso),
    },
  };
}
function eventoApagada(alvoId: string, iso: string, evtId: string) {
  return {
    event: "messages.upsert",
    data: {
      key: { id: evtId, remoteJid: G, fromMe: false, participant: REMETENTE },
      pushName: "Corretor Teste",
      message: { protocolMessage: { type: "REVOKE", key: { id: alvoId, remoteJid: G } } },
      messageTimestamp: ts(iso),
    },
  };
}
const eventosDe = (mensagemId: string, acao: string) =>
  db.mon_historico.filter(
    (h) => h.entidade_id === `${G}:${mensagemId}` && h.acao === acao
  );

// ── Postagem → edição: a trilha grava o evento completo ────────
await webhook(eventoTexto("MSG-1", "Lote 16\nQuadra 2\nPaes de Carvalho\nReservado", "2026-12-28T13:00:00.000Z"));
await webhook(eventoEdicao("MSG-1", "Lote 12\nQuadra 16\nPaes de Carvalho\nReservado", "2026-12-28T13:05:00.000Z", "EVT-EDIT-1"));
const ed1 = eventosDe("MSG-1", "editada");
teste(
  "C1: a edição grava UM evento na trilha, com de → para e a hora da edição",
  ed1.length === 1 &&
    ed1[0].detalhe?.deChaves?.join() === "2-16" &&
    ed1[0].detalhe?.paraChaves?.join() === "16-12" &&
    ed1[0].created_at === "2026-12-28T13:05:00.000Z",
  JSON.stringify(ed1)
);
teste(
  "C2: o evento guarda quem marcou e quando marcou (a postagem original)",
  ed1[0]?.detalhe?.corretorNome === "Corretor Teste" &&
    String(ed1[0]?.detalhe?.marcadaEm || "").startsWith("2026-12-28T13:00") &&
    ed1[0]?.detalhe?.empreendimento === "Paes de Carvalho",
  JSON.stringify(ed1[0]?.detalhe)
);

// Replay do MESMO webhook de edição: não duplica.
await webhook(eventoEdicao("MSG-1", "Lote 12\nQuadra 16\nPaes de Carvalho\nReservado", "2026-12-28T13:05:00.000Z", "EVT-EDIT-1"));
teste(
  "C3: replay da mesma edição NÃO duplica o evento",
  eventosDe("MSG-1", "editada").length === 1,
  JSON.stringify(eventosDe("MSG-1", "editada").map((h) => h.id))
);

// Segunda edição, diferente (volta pra Q2 L16): é outro evento.
await webhook(eventoEdicao("MSG-1", "Lote 16\nQuadra 2\nPaes de Carvalho\nReservado", "2026-12-28T13:07:00.000Z", "EVT-EDIT-2"));
const ed2 = eventosDe("MSG-1", "editada");
teste(
  "C4: uma segunda edição (diferente) vira um segundo evento",
  ed2.length === 2 &&
    ed2.some((h) => h.detalhe?.deChaves?.join() === "16-12" && h.detalhe?.paraChaves?.join() === "2-16"),
  JSON.stringify(ed2.map((h) => h.detalhe))
);

// ── Postagem → apagada: o evento guarda quem/quando marcou ─────
await webhook(eventoTexto("MSG-2", "Lote 15\nQuadra 2\nPaes de Carvalho\nReservado", "2026-12-28T13:10:00.000Z"));
await webhook(eventoApagada("MSG-2", "2026-12-28T13:20:00.000Z", "EVT-REV-2"));
const ap2 = eventosDe("MSG-2", "apagada");
teste(
  "C5: a apagada grava o evento com o lote, quem marcou, quando marcou e quando apagou",
  ap2.length === 1 &&
    ap2[0].detalhe?.deChaves?.join() === "2-15" &&
    ap2[0].detalhe?.corretorNome === "Corretor Teste" &&
    String(ap2[0].detalhe?.marcadaEm || "").startsWith("2026-12-28T13:10") &&
    ap2[0].created_at === "2026-12-28T13:20:00.000Z",
  JSON.stringify(ap2)
);

// Mensagem comum apagada (nunca foi marcação): nenhum evento.
await webhook(eventoTexto("MSG-3", "Bom dia, pessoal!", "2026-12-28T13:25:00.000Z"));
await webhook(eventoApagada("MSG-3", "2026-12-28T13:26:00.000Z", "EVT-REV-3"));
teste(
  "C6: apagar mensagem que não era marcação NÃO grava evento",
  eventosDe("MSG-3", "apagada").length === 0,
  JSON.stringify(eventosDe("MSG-3", "apagada"))
);

// ── Edição sem troca de lote (só o tipo): evento com de = para ─
await webhook(eventoTexto("MSG-4", "Lote 12\nQuadra 16\nPaes de Carvalho\nReservado", "2026-12-28T13:30:00.000Z"));
await webhook(eventoEdicao("MSG-4", "Lote 12\nQuadra 16\nPaes de Carvalho\nVendido", "2026-12-28T13:35:00.000Z", "EVT-EDIT-4"));
const ed4 = eventosDe("MSG-4", "editada");
teste(
  "C7: edição que mantém o lote (reserva → venda) grava o evento com de = para",
  ed4.length === 1 &&
    ed4[0].detalhe?.deChaves?.join() === "16-12" &&
    ed4[0].detalhe?.paraChaves?.join() === "16-12" &&
    ed4[0].detalhe?.tipoMarcacao === "venda",
  JSON.stringify(ed4)
);

// ── A central devolve os eventos resolvidos pro empreendimento ─
const rc = await fetch(`${base}/central`, { headers: { "x-user-id": "admin" } });
const central = await rc.json();
const evs: any[] = central.eventos || [];
const evEditada = evs.find(
  (e) => e.tipo === "editada" && e.de?.[0]?.q === "2" && e.de?.[0]?.l === "16" && e.para?.[0]?.q === "16"
);
const evApagada = evs.find((e) => e.tipo === "apagada");
teste(
  "C8: a central resolve os eventos pro empreendimento, com de/para por quadra e lote",
  rc.status === 200 &&
    evEditada?.emp === "2001" &&
    evEditada?.de?.[0]?.q === "2" && evEditada?.de?.[0]?.l === "16" &&
    evEditada?.para?.[0]?.q === "16" && evEditada?.para?.[0]?.l === "12" &&
    evEditada?.por === "Corretor Teste" &&
    !!evApagada && evApagada.de?.[0]?.q === "2" && evApagada.de?.[0]?.l === "15",
  JSON.stringify({ status: rc.status, evs })
);

servidor.close();
stubSupabase.close();
stubEvo.close();
console.log(`\n${total - falhas}/${total} testes passaram`);
process.exit(falhas ? 1 : 0);
