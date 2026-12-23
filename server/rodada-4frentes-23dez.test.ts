// ─────────────────────────────────────────────────────────────────────────────
// Rodada 23/12/2026 — QUATRO frentes (autorizada pelo Rafael 08:58):
//   FRENTE 1: prévia de PDF pelo TIPO do arquivo — o payload da
//     conversa expõe mimeArquivo (da coluna documento / do
//     resultado), pra bolha reconhecer PDF mesmo sem nome.
//   FRENTE 2: TRAVA POR GRUPO — "Cumaru" no Realiza Monte Alegre
//     (só Jussaramia + Chácara Cumaru) é Chácara Cumaru, nunca o
//     "Cumaru" de Santarém do cadastro inteiro.
//   FRENTE 3: mensagem EDITADA reprocessa — a marcação das 08:24
//     do Max Igor (que só ganhou o "Cumaru" na edição) sai da
//     Revisão e vira venda na Chácara Cumaru; o evento de edição
//     NÃO vira bolha nem registro novo.
//   FRENTE 4: (App.tsx) guarda de gesto no editor de mapas —
//     coberto por revisão de código + build (sem harness de DOM).
// Rodar com:  npx tsx server/rodada-4frentes-23dez.test.ts
// Supabase e Evolution simulados por HTTP, em memória.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import http from "http";
import {
  createMonitoramentoRouter,
  extrairMensagensEvolution,
} from "./monitoramentoWebhook.js";
import {
  identificarEmpreendimentoNoTexto,
  identificarEmpreendimentoNoNomeArquivo,
  restringirAosDoGrupo,
  processarMensagens,
  CONFIG_PADRAO,
  VINCULO_MULTI,
  type MensagemEntrada,
} from "../src/monitoramento/motor.js";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) {
    console.log(`PASS  ${nome}`);
  } else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

// ══ PARTE A — motor puro (Frente 2) ══════════════════════════
const LISTA_CADASTRO = [
  "BELA VISTA DO MARARU",
  "Chácara Cumaru",
  "Cumaru",
  "Jussaramia",
  "MARARU VILLE",
  "MARARU VILLE 2",
  "PAES DE CARVALHO",
];
const DO_GRUPO_REALIZA = ["Jussaramia", "Chácara Cumaru"];
const restrita = restringirAosDoGrupo(LISTA_CADASTRO, DO_GRUPO_REALIZA);

teste(
  "F2: restrição devolve só os empreendimentos do grupo (grafia do cadastro)",
  JSON.stringify(restrita) === JSON.stringify(["Chácara Cumaru", "Jussaramia"]) ||
    JSON.stringify([...restrita].sort()) ===
      JSON.stringify(["Chácara Cumaru", "Jussaramia"]),
  JSON.stringify(restrita)
);
teste(
  "F2: grupo sem conhecido → lista geral intacta",
  restringirAosDoGrupo(LISTA_CADASTRO, []).length === LISTA_CADASTRO.length
);

const TEXTO_0827 = "Lote 05\nQuadra 03\nCumaru\nVendido";
const idRestrita = identificarEmpreendimentoNoTexto(TEXTO_0827, restrita);
teste(
  "F2: 'Cumaru' com a trava do grupo → Chácara Cumaru",
  !!idRestrita && "nome" in idRestrita && idRestrita.nome === "Chácara Cumaru",
  JSON.stringify(idRestrita)
);
const idGeral = identificarEmpreendimentoNoTexto(TEXTO_0827, LISTA_CADASTRO);
teste(
  "F2: 'Cumaru' SEM a trava (cadastro inteiro) → 'Cumaru' de Santarém (o defeito)",
  !!idGeral && "nome" in idGeral && idGeral.nome === "Cumaru",
  JSON.stringify(idGeral)
);
const idMapa = identificarEmpreendimentoNoNomeArquivo(
  "cumaru_mapa_lotes_23-12-2026_08h09.pdf",
  restrita
);
teste(
  "F2: nome de arquivo 'cumaru_mapa...' com a trava → Chácara Cumaru",
  !!idMapa && "nome" in idMapa && idMapa.nome === "Chácara Cumaru",
  JSON.stringify(idMapa)
);

function msg(id: string, texto: string, hora: string): MensagemEntrada {
  return {
    id,
    grupoId: "120363425046306531@g.us",
    remetenteNome: "Max igor | Corretor especializado",
    remetenteJid: "5593840000000@s.whatsapp.net",
    texto,
    dataHora: new Date(`2026-12-23T${hora}:00`),
  };
}
const procRestrito = processarMensagens(
  [
    msg("M1", "Lote 57\nQuadra 2\nCumaru\nVendido", "08:24"),
    msg("M2", TEXTO_0827, "08:27"),
  ],
  CONFIG_PADRAO,
  { modo: "multi", empreendimentosConhecidos: restrita }
);
const m1 = procRestrito.marcacoes.find((x) => x.mensagemId === "M1");
const m2 = procRestrito.marcacoes.find((x) => x.mensagemId === "M2");
teste(
  "F2: motor MULTI restrito marca Q2 L57 na Chácara Cumaru",
  !!m1 && m1.chave === "2-57" && m1.empreendimento === "Chácara Cumaru",
  JSON.stringify(m1)
);
teste(
  "F2: motor MULTI restrito marca Q3 L05 na Chácara Cumaru",
  !!m2 && m2.chave === "3-5" && m2.empreendimento === "Chácara Cumaru",
  JSON.stringify(m2)
);
const procAmbiguo = processarMensagens(
  [msg("M3", "Lote 1\nQuadra 1\nCumaru\nJussaramia\nVendido", "09:00")],
  CONFIG_PADRAO,
  { modo: "multi", empreendimentosConhecidos: restrita }
);
teste(
  "F2: texto citando os DOIS do grupo → Revisão (ambíguo, nunca chuta)",
  procAmbiguo.marcacoes.length === 0 &&
    procAmbiguo.revisao.length === 1 &&
    procAmbiguo.revisao[0].motivo === "empreendimento_ambiguo",
  JSON.stringify(procAmbiguo.revisao)
);

// ══ PARTE B — extrator de edição (Frente 3) ══════════════════
function eventoEdicao(tipo: any, idEvento: string, alvoId: string, textoNovo: string) {
  return {
    event: "messages.upsert",
    data: {
      key: {
        id: idEvento,
        remoteJid: "120363425046306531@g.us",
        fromMe: false,
        participant: "5593840000000@s.whatsapp.net",
      },
      pushName: "Max igor | Corretor especializado",
      message: {
        protocolMessage: {
          type: tipo,
          key: { id: alvoId, remoteJid: "120363425046306531@g.us" },
          editedMessage: { conversation: textoNovo },
        },
      },
      messageTimestamp: Math.floor(new Date(2026, 11, 23, 8, 25).getTime() / 1000),
    },
  };
}
const extraidas = extrairMensagensEvolution(
  eventoEdicao("MESSAGE_EDIT", "EDIT-EVT-1", "MSG-ORIG-1", "Lote 57\nQuadra 2\nCumaru\nVendido")
);
teste(
  "F3: MESSAGE_EDIT (string) vira item de edição com alvo e texto novo",
  extraidas.length === 1 &&
    extraidas[0].edicao?.alvoId === "MSG-ORIG-1" &&
    extraidas[0].edicao?.novoTexto.includes("Cumaru"),
  JSON.stringify(extraidas)
);
const extraidas14 = extrairMensagensEvolution(
  eventoEdicao(14, "EDIT-EVT-2", "MSG-ORIG-1", "Lote 57\nQuadra 2\nCumaru\nVendido")
);
teste(
  "F3: MESSAGE_EDIT (número 14) também é reconhecido",
  extraidas14.length === 1 && !!extraidas14[0].edicao,
  JSON.stringify(extraidas14)
);
const extraidasRevoke = extrairMensagensEvolution({
  event: "messages.upsert",
  data: {
    key: { id: "REV-1", remoteJid: "120363425046306531@g.us", fromMe: false },
    message: { protocolMessage: { type: "REVOKE", key: { id: "MSG-ORIG-1" } } },
    messageTimestamp: Math.floor(Date.now() / 1000),
  },
});
teste(
  "F3: REVOKE segue como apagada (sem regressão)",
  extraidasRevoke.length === 1 && extraidasRevoke[0].apagada === true,
  JSON.stringify(extraidasRevoke)
);

// ══ PARTE C — webhook integrado (Frentes 1, 2 e 3) ═══════════
const SEGREDO = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_WEBHOOK_SECRET = SEGREDO;
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.VITE_SUPABASE_URL;
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";
const G = "120363425046306531@g.us";

const db: Record<string, any[]> = {
  app_config: [
    {
      user_id: "shared",
      data: {
        monitoramentoGruposSelecionados: {
          jids: [G],
          vinculos: { [G]: VINCULO_MULTI },
          empreendimentosConhecidos: LISTA_CADASTRO,
          atualizadoEm: "2026-12-23T08:05:00.000Z",
        },
        monitoramentoWhatsappAceites: { grupos: [G], visibilidade: {} },
      },
    },
  ],
  local_users: [
    { id: "lu-admin-1", email: "admin@teste.local", is_admin: true, profile: { nome: "Rafael Tavares" } },
  ],
  empreendimentos: LISTA_CADASTRO.map((nome, i) => ({
    id: String(1000 + i),
    data: { nome },
  })),
  mon_grupos: [],
  mon_mensagens: [
    // Mapas já postados no grupo → o sistema conhece os dois
    // empreendimentos DESTE grupo (base da trava por grupo).
    {
      id: `${G}:MAPA-JUSSARA`,
      user_id: UUID_ADMIN,
      grupo_jid: G,
      mensagem_id: "MAPA-JUSSARA",
      remetente_nome: "Realiza Imobiliária",
      remetente_jid: "5593912477810@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-23T11:09:00.000Z",
      resultado: { tipo: "documento_mapa" },
      documento: {
        nomeArquivo: "jussaramia_mapa_lotes_23-12-2026_08h09.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
        processadoEm: null,
        empreendimento: "Jussaramia",
        identificadoPor: "nome",
      },
    },
    {
      id: `${G}:MAPA-CUMARU`,
      user_id: UUID_ADMIN,
      grupo_jid: G,
      mensagem_id: "MAPA-CUMARU",
      remetente_nome: "Realiza Imobiliária",
      remetente_jid: "5593912477810@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-22T20:00:00.000Z",
      resultado: { tipo: "documento_mapa" },
      documento: {
        nomeArquivo: "chacara_cumaru_mapa.pdf",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
        processadoEm: null,
        empreendimento: "Chácara Cumaru",
        identificadoPor: "nome",
      },
    },
    // FRENTE 1: documento PDF que chegou SEM nome de arquivo —
    // documento tem mimeType, mas nomeArquivo vazio.
    {
      id: `${G}:DOC-SEMNOME`,
      user_id: UUID_ADMIN,
      grupo_jid: G,
      mensagem_id: "DOC-SEMNOME",
      remetente_nome: "Realiza Imobiliária",
      remetente_jid: "5593912477810@s.whatsapp.net",
      texto_original: "",
      tipo_midia: "documento",
      recebida_em: "2026-12-23T11:10:00.000Z",
      resultado: { tipo: "documento_mapa" },
      documento: {
        nomeArquivo: "",
        mimeType: "application/pdf",
        arquivoSalvo: true,
        status: "pendente",
        processadoEm: null,
      },
    },
  ],
  mon_marcacoes: [],
};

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
  const lerCorpo = () =>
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

// Evolution simulada mínima (só connectionState; o resto nem é chamado).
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
app.use(
  "/api",
  createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null)
);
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
function eventoTexto(id: string, texto: string, horaIso: string) {
  return {
    event: "messages.upsert",
    data: {
      key: {
        id,
        remoteJid: G,
        fromMe: false,
        participant: "5593840000000@s.whatsapp.net",
      },
      pushName: "Max igor | Corretor especializado",
      message: { conversation: texto },
      messageTimestamp: Math.floor(new Date(horaIso).getTime() / 1000),
    },
  };
}
const linhaDb = (mensagemId: string) =>
  db.mon_mensagens.find((l) => l.mensagem_id === mensagemId);

// F2 ponta a ponta: "Cumaru" no Realiza cai na Chácara Cumaru.
const r1 = await webhook(eventoTexto("MSG-L05", TEXTO_0827, "2026-12-23T11:27:00.000Z"));
teste(
  "F2 (webhook): marcação 'Cumaru' sai como Chácara Cumaru",
  r1.json.resultados?.[0]?.marcacao?.empreendimento === "Chácara Cumaru",
  JSON.stringify(r1.json.resultados)
);
teste(
  "F2 (webhook): resultado gravado com empreendimento Chácara Cumaru",
  linhaDb("MSG-L05")?.resultado?.empreendimento === "Chácara Cumaru" &&
    linhaDb("MSG-L05")?.resultado?.chave === "3-5",
  JSON.stringify(linhaDb("MSG-L05")?.resultado)
);

// F3: mensagem sem empreendimento → Revisão; edição acrescenta
// "Cumaru" → reprocessa e vira venda na Chácara Cumaru.
const r2 = await webhook(
  eventoTexto("MSG-L57", "Lote 57\nQuadra 2\nVendido", "2026-12-23T11:24:00.000Z")
);
teste(
  "F3: marcação sem empreendimento cai na Revisão",
  !!r2.json.resultados?.[0]?.revisao &&
    linhaDb("MSG-L57")?.resultado?.tipo === "revisao",
  JSON.stringify(r2.json.resultados)
);
const totalAntes = db.mon_mensagens.length;
const r3 = await webhook(
  eventoEdicao("MESSAGE_EDIT", "EDIT-EVT-9", "MSG-L57", "Lote 57\nQuadra 2\nCumaru\nVendido")
);
teste(
  "F3: evento de edição é aplicado na mensagem original",
  r3.json.resultados?.[0]?.edicao?.aplicada === true,
  JSON.stringify(r3.json.resultados)
);
teste(
  "F3: edição NÃO cria registro novo (nenhuma linha pro ID do evento)",
  db.mon_mensagens.length === totalAntes && !linhaDb("EDIT-EVT-9"),
  `linhas=${db.mon_mensagens.length} antes=${totalAntes}`
);
const l57 = linhaDb("MSG-L57");
teste(
  "F3: texto original atualizado e resultado vira VENDA na Chácara Cumaru (sai da Revisão)",
  !!l57 &&
    String(l57.texto_original).includes("Cumaru") &&
    l57.resultado?.tipo === "venda" &&
    l57.resultado?.chave === "2-57" &&
    l57.resultado?.empreendimento === "Chácara Cumaru" &&
    l57.resultado?.editada === true,
  JSON.stringify(l57)
);

// F1: payload da conversa expõe mimeArquivo do documento sem nome.
// (a rota da ABA é /api/whatsapp/conversas/:jid/mensagens — o
// router é montado em /api, igual à produção.)
const conv = await fetch(
  `http://127.0.0.1:${(servidor.address() as any).port}/api/whatsapp/conversas/${encodeURIComponent(G)}/mensagens?limite=50`,
  { headers: { "x-user-id": "admin" } }
);
const convJson: any = await conv.json();
const docSemNome = (convJson.mensagens || []).find((x: any) => x.id === "DOC-SEMNOME");
teste(
  "F1: documento sem nome expõe mimeArquivo=application/pdf no payload",
  !!docSemNome && docSemNome.mimeArquivo === "application/pdf" && !docSemNome.nomeArquivo,
  JSON.stringify(docSemNome)
);
const docMapa = (convJson.mensagens || []).find((x: any) => x.id === "MAPA-JUSSARA");
teste(
  "F1: documento com nome segue expondo nome + mime",
  !!docMapa &&
    docMapa.nomeArquivo === "jussaramia_mapa_lotes_23-12-2026_08h09.pdf" &&
    docMapa.mimeArquivo === "application/pdf",
  JSON.stringify(docMapa)
);

servidor.close();
stubSupabase.close();
stubEvo.close();
console.log(`\n${total - falhas}/${total} verificações da rodada 4-frentes passaram.`);
if (falhas) process.exit(1);
