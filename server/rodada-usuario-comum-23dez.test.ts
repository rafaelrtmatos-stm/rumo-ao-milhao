// ─────────────────────────────────────────────────────────────────────────────
// Rodada 23/12/2026 — USUÁRIO COMUM + PRÉVIA REAL + SEM QUADRA
// (autorizada pelo Rafael 11:27):
//   FRENTE 1: usuário comum não recebe o número conectado no
//     payload da lista (a trava da tela é no cliente; aqui é a do
//     servidor). Admin recebe o número normalmente.
//   FRENTE 2: a prévia da lista é a ÚLTIMA MENSAGEM DE VERDADE da
//     conversa (a rota pegava a mais antiga da janela — "Bom dia"
//     de 17/11 no Realiza Monte Alegre) e traz o AUTOR pro prefixo
//     "Max: ..." do grupo.
//   FRENTE 4: marcação SEM QUADRA — empreendimento certo + lotes
//     que só existem numa quadra do cadastro → RESERVA (amarela,
//     tipo "marcacao", origem "quadra_deduzida"), NUNCA venda;
//     lotes em mais de uma quadra → Revisão "quadra_ambigua";
//     reconciliação pelo mapa é a de sempre (cruzarComMapa).
//   FRENTE 3 (posição de leitura) é lógica pura em
//     src/whatsapp/posicaoLeitura.test.ts; o rótulo de horário em
//     src/whatsapp/rotuloLista.test.ts.
// Rodar com:  npx tsx server/rodada-usuario-comum-23dez.test.ts
// Supabase e Evolution simulados por HTTP, em memória.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import http from "http";
import {
  createMonitoramentoRouter,
} from "./monitoramentoWebhook.js";
import {
  CONFIG_PADRAO,
  VINCULO_MULTI,
  classificarMensagem,
  cruzarComMapa,
  deduzirQuadraUnica,
  extrairLotesSemQuadra,
  filtrarMarcacoesAposMapa,
  processarMensagens,
  type ContextoGrupoMotor,
  type MensagemEntrada,
  type PontoOficial,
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

// ══ PARTE A — motor puro (Frente 4) ══════════════════════════
const PONTOS_CUMARU: Array<{ quadra: string; lote: string }> = [
  ...Array.from({ length: 38 }, (_, i) => ({ quadra: "1", lote: String(i + 1) })),
  ...Array.from({ length: 60 }, (_, i) => ({ quadra: "2", lote: String(i + 1) })),
  ...Array.from({ length: 25 }, (_, i) => ({ quadra: "3", lote: String(i + 1) })),
];
const TEXTO_1054 = "Lote 60, 59, 58, 57\nChácara cumaru \nVendido";

teste(
  "F4: extrairLotesSemQuadra lê a lista por vírgula na ordem do texto",
  JSON.stringify(extrairLotesSemQuadra(TEXTO_1054)) ===
    JSON.stringify(["60", "59", "58", "57"]),
  JSON.stringify(extrairLotesSemQuadra(TEXTO_1054))
);
teste(
  "F4: extrairLotesSemQuadra lê 'Lotes 09 e 10'",
  JSON.stringify(extrairLotesSemQuadra("Lotes 09 e 10 vendidos")) ===
    JSON.stringify(["09", "10"])
);
teste(
  "F4: extrairLotesSemQuadra sem lote → []",
  extrairLotesSemQuadra("Bom dia, grupo!").length === 0
);

const dedUnica = deduzirQuadraUnica(["57", "58", "59", "60"], PONTOS_CUMARU);
teste(
  "F4: dedução — 57..60 só existem na quadra 2",
  !!dedUnica && "quadra" in dedUnica && dedUnica.quadra === "2",
  JSON.stringify(dedUnica)
);
teste(
  "F4: dedução — lote 40 também é só da quadra 2 (Q1 vai até 38, Q3 até 25)",
  (() => {
    const d = deduzirQuadraUnica(["40"], PONTOS_CUMARU);
    return !!d && "quadra" in d && d.quadra === "2";
  })()
);
const dedAmbigua = deduzirQuadraUnica(["9", "10"], PONTOS_CUMARU);
teste(
  "F4: dedução — 9 e 10 existem nas 3 quadras → ambígua com as candidatas",
  !!dedAmbigua &&
    "ambiguas" in dedAmbigua &&
    JSON.stringify(dedAmbigua.ambiguas) === JSON.stringify(["1", "2", "3"]),
  JSON.stringify(dedAmbigua)
);
const dedFora = deduzirQuadraUnica(["99"], PONTOS_CUMARU);
teste(
  "F4: dedução — lote fora do cadastro → ambígua sem candidatas (nada de chute)",
  !!dedFora && "ambiguas" in dedFora && dedFora.ambiguas.length === 0,
  JSON.stringify(dedFora)
);
teste(
  "F4: dedução — sem pontos do cadastro → null",
  deduzirQuadraUnica(["10"], []) === null
);

const classif1054 = classificarMensagem(TEXTO_1054);
teste(
  "F4: a mensagem das 10:54 classifica venda, sem lotes com quadra, com os 4 sem quadra",
  classif1054.tipo === "venda" &&
    classif1054.lotes.length === 0 &&
    JSON.stringify(classif1054.lotesSemQuadra) ===
      JSON.stringify(["60", "59", "58", "57"]),
  JSON.stringify(classif1054)
);
const classifComQuadra = classificarMensagem(
  "Lote 09, 10\nQuadra 03\nCumaru\nVendido"
);
teste(
  "F4: caminho antigo intacto — com quadra, lotes vêm com quadra e semQuadra fica vazio",
  classifComQuadra.tipo === "venda" &&
    classifComQuadra.lotes.length === 2 &&
    classifComQuadra.lotesSemQuadra.length === 0,
  JSON.stringify(classifComQuadra)
);

const G = "120363425046306531@g.us";
function msg(
  id: string,
  texto: string,
  horaIso: string,
  extra?: Partial<MensagemEntrada>
): MensagemEntrada {
  return {
    id,
    grupoId: G,
    remetenteNome: "Max igor | Corretor especializado",
    remetenteJid: "5593840000000@s.whatsapp.net",
    texto,
    dataHora: new Date(horaIso),
    ...extra,
  };
}
const CTX_MULTI: ContextoGrupoMotor = {
  modo: "multi",
  empreendimentosConhecidos: ["Jussaramia", "Chácara Cumaru"],
  lotesPorEmpreendimento: { "Chácara Cumaru": PONTOS_CUMARU },
};

const proc1054 = processarMensagens(
  [msg("M1054", TEXTO_1054, "2026-12-23T13:54:27.000Z")],
  CONFIG_PADRAO,
  CTX_MULTI
);
teste(
  "F4: 10:54 vira 4 RESERVAS deduzidas na quadra 2 (nenhuma venda)",
  proc1054.marcacoes.length === 4 &&
    proc1054.marcacoes.every(
      (m) =>
        m.tipo === "marcacao" &&
        m.quadraDeduzida === true &&
        m.quadra === "2" &&
        m.estado === "aguardando_confirmacao" &&
        m.empreendimento === "Chácara Cumaru"
    ) &&
    JSON.stringify(proc1054.marcacoes.map((m) => m.chave).sort()) ===
      JSON.stringify(["2-57", "2-58", "2-59", "2-60"]),
  JSON.stringify(proc1054.marcacoes)
);
teste(
  "F4: 10:54 NÃO cai na Revisão (a quadra foi deduzida)",
  !proc1054.revisao.some((r) => r.mensagemId === "M1054")
);

const procAmbigua = processarMensagens(
  [msg("MAMB", "Lote 09, 10\nChácara Cumaru\nVendido", "2026-12-23T13:50:00.000Z")],
  CONFIG_PADRAO,
  CTX_MULTI
);
teste(
  "F4: lotes em mais de uma quadra → Revisão quadra_ambigua, NADA marcado",
  procAmbigua.marcacoes.length === 0 &&
    procAmbigua.revisao.length === 1 &&
    procAmbigua.revisao[0].motivo === "quadra_ambigua" &&
    JSON.stringify(procAmbigua.revisao[0].candidatos) ===
      JSON.stringify(["Quadra 1", "Quadra 2", "Quadra 3"]),
  JSON.stringify(procAmbigua.revisao)
);

const procSemEmp = processarMensagens(
  [msg("MSEMP", "Lote 57\nVendido", "2026-12-23T13:52:00.000Z")],
  CONFIG_PADRAO,
  CTX_MULTI
);
teste(
  "F4: sem empreendimento na mensagem (MULTI) → Revisão de sempre, nada marcado",
  procSemEmp.marcacoes.length === 0 &&
    procSemEmp.revisao.length === 1 &&
    procSemEmp.revisao[0].motivo === "sem_empreendimento_identificado",
  JSON.stringify(procSemEmp.revisao)
);

const procSemCadastro = processarMensagens(
  [msg("M1054", TEXTO_1054, "2026-12-23T13:54:27.000Z")],
  CONFIG_PADRAO,
  { modo: "multi", empreendimentosConhecidos: ["Jussaramia", "Chácara Cumaru"] }
);
teste(
  "F4: sem o cadastro no contexto → Revisão quadra_ambigua (nunca chute)",
  procSemCadastro.marcacoes.length === 0 &&
    procSemCadastro.revisao.length === 1 &&
    procSemCadastro.revisao[0].motivo === "quadra_ambigua",
  JSON.stringify(procSemCadastro.revisao)
);

const procSemContexto = processarMensagens(
  [msg("M1054", TEXTO_1054, "2026-12-23T13:54:27.000Z")],
  CONFIG_PADRAO
);
teste(
  "F4: sem contexto de grupo monitorado → comportamento antigo (nada marcado, nada na Revisão)",
  procSemContexto.marcacoes.length === 0 && procSemContexto.revisao.length === 0
);

const procUnico = processarMensagens(
  [msg("MUNI", "Lote 60, 59\nVendido", "2026-12-23T13:55:00.000Z")],
  CONFIG_PADRAO,
  {
    modo: "unico",
    empreendimento: "Chácara Cumaru",
    lotesPorEmpreendimento: { "Chácara Cumaru": PONTOS_CUMARU },
  }
);
teste(
  "F4: grupo de empreendimento único também deduz (reserva Q2 sem nome na mensagem)",
  procUnico.marcacoes.length === 2 &&
    procUnico.marcacoes.every(
      (m) => m.tipo === "marcacao" && m.quadraDeduzida === true && m.quadra === "2"
    ),
  JSON.stringify(procUnico.marcacoes)
);

const procApagada = processarMensagens(
  [msg("M1054", TEXTO_1054, "2026-12-23T13:54:27.000Z", { apagada: true })],
  CONFIG_PADRAO,
  CTX_MULTI
);
teste(
  "F4: mensagem apagada segue ignorada por completo (não regressão da rodada das apagadas)",
  procApagada.marcacoes.length === 0 && procApagada.ignoradasApagadas === 1
);

// Reconciliação pelo mapa: o fluxo de sempre (filtrarMarcacoesAposMapa
// + cruzarComMapa) firma a reserva deduzida quando o mapa novo traz
// os lotes vermelhos — MAS, pela exceção do Rafael (23/12/2026,
// ~16:39), o mapa do MESMO dia da marcação ainda não confirma: a
// confirmação só vale no mapa de dia posterior.
const pontosMapaNovo: PontoOficial[] = PONTOS_CUMARU.map((p) => ({
  quadra: p.quadra,
  lote: p.lote,
  status:
    p.quadra === "2" && ["57", "58", "59", "60"].includes(p.lote)
      ? "vendido"
      : "disponivel",
  xPercent: 0,
  yPercent: 0,
}));
const pontosMapaAnterior: PontoOficial[] = PONTOS_CUMARU.map((p) => ({
  quadra: p.quadra,
  lote: p.lote,
  status: "disponivel",
  xPercent: 0,
  yPercent: 0,
}));
const aposMapa = filtrarMarcacoesAposMapa(
  proc1054.marcacoes,
  new Date("2026-12-23T12:00:00.000Z")
);
teste(
  "F4: marcações posteriores ao mapa anterior seguem valendo pro cruzamento",
  aposMapa.length === 4
);
const cruz = cruzarComMapa(proc1054.marcacoes, pontosMapaNovo, CONFIG_PADRAO, {
  pontosAnteriores: pontosMapaAnterior,
  ultimaVersaoMapaEm: new Date("2026-12-23T15:00:00.000Z"),
  agora: new Date("2026-12-23T15:30:00.000Z"),
});
teste(
  "F4: mapa de HOJE com os lotes vermelhos NÃO confirma as reservas deduzidas (exceção 23/12/2026: ficam em negociação)",
  cruz.marcacoes.length === 4 &&
    cruz.marcacoes.every(
      (m) => m.estado === "em_negociacao" && m.confirmadaEm === null
    ),
  JSON.stringify(cruz.marcacoes.map((m) => [m.chave, m.estado]))
);
const cruzAmanha = cruzarComMapa(
  cruz.marcacoes.map((m) => ({ ...m })),
  pontosMapaNovo,
  CONFIG_PADRAO,
  {
    pontosAnteriores: pontosMapaAnterior,
    ultimaVersaoMapaEm: new Date("2026-12-24T15:00:00.000Z"),
    agora: new Date("2026-12-24T15:30:00.000Z"),
  }
);
teste(
  "F4: mapa do dia SEGUINTE com os lotes vermelhos CONFIRMA as reservas deduzidas (pendência encerrada)",
  cruzAmanha.marcacoes.length === 4 &&
    cruzAmanha.marcacoes.every(
      (m) => m.estado === "confirmada" && m.confirmadaEm !== null
    ),
  JSON.stringify(cruzAmanha.marcacoes.map((m) => [m.chave, m.estado]))
);

// ══ PARTE B — webhook integrado (F4 + F2 + F1) ══════════════
const SEGREDO = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_WEBHOOK_SECRET = SEGREDO;
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.VITE_SUPABASE_URL;
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";
const LISTA_CADASTRO = [
  "BELA VISTA DO MARARU",
  "Chácara Cumaru",
  "Cumaru",
  "Jussaramia",
  "MARARU VILLE",
  "PAES DE CARVALHO",
];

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
        monitoramentoWhatsappAceites: {
          grupos: [G],
          visibilidade: { "lu-user-2": [G] },
        },
      },
    },
  ],
  local_users: [
    { id: "lu-admin-1", email: "admin@teste.local", is_admin: true, profile: { nome: "Rafael Tavares" } },
    { id: "lu-user-2", email: "daniel@teste.local", is_admin: false, profile: { nome: "Daniel Andrade" } },
  ],
  empreendimentos: [
    ...LISTA_CADASTRO.filter((n) => n !== "Chácara Cumaru").map((nome, i) => ({
      id: String(1000 + i),
      data: { nome },
    })),
    {
      id: "1797970011360",
      data: { nome: "Chácara Cumaru", mapaPontos: PONTOS_CUMARU },
    },
  ],
  mon_grupos: [],
  mon_mensagens: [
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
    {
      // A prévia velha do print do Rafael: "Bom dia" de 17/11.
      id: `${G}:MSG-ANTIGA`,
      user_id: UUID_ADMIN,
      grupo_jid: G,
      mensagem_id: "MSG-ANTIGA",
      remetente_nome: "Max igor | Corretor especializado",
      remetente_jid: "5593840000000@s.whatsapp.net",
      texto_original: "Bom dia 😃",
      tipo_midia: "texto",
      recebida_em: "2026-11-17T12:00:00.000Z",
      resultado: { tipo: "sem_marcacao" },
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

const stubEvo = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  const url = req.url || "";
  if (url.includes("connectionState")) {
    return res.end(JSON.stringify({ instance: { instanceName: "monitoramento", state: "open" } }));
  }
  if (url.includes("fetchInstances")) {
    return res.end(
      JSON.stringify([
        {
          instance: {
            instanceName: "monitoramento",
            ownerJid: "5593992332012@s.whatsapp.net",
          },
        },
      ])
    );
  }
  res.end(JSON.stringify({}));
});
await new Promise<void>((r) => stubEvo.listen(0, r));
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(stubEvo.address() as any).port}`;
process.env.EVOLUTION_API_KEY = "evo-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const USUARIOS: Record<string, any> = {
  admin: { id: "lu-admin-1", email: "admin@teste.local", isAdmin: true, nome: "Rafael Tavares" },
  comum: { id: "lu-user-2", email: "daniel@teste.local", isAdmin: false, nome: "Daniel Andrade" },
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
const baseApi = `http://127.0.0.1:${(servidor.address() as any).port}/api`;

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

// 1) A mensagem ambígua entra ANTES (13:50) — vai pra Revisão.
const wAmbigua = await webhook(
  eventoTexto("MSG-AMBIGUA", "Lote 09, 10\nChácara Cumaru\nVendido", "2026-12-23T13:50:00.000Z")
);
teste(
  "F4: webhook — lotes em 3 quadras caem na Revisão quadra_ambigua, sem marcação",
  wAmbigua.json.resultados?.[0]?.marcacao == null &&
    wAmbigua.json.resultados?.[0]?.revisao?.motivo === "quadra_ambigua" &&
    linhaDb("MSG-AMBIGUA")?.resultado?.tipo === "revisao" &&
    linhaDb("MSG-AMBIGUA")?.resultado?.motivo === "quadra_ambigua",
  JSON.stringify(wAmbigua.json.resultados)
);

// 2) A mensagem real das 10:54 (13:54Z) — reserva deduzida Q2.
const w1054 = await webhook(eventoTexto("MSG-1054", TEXTO_1054, "2026-12-23T13:54:27.000Z"));
teste(
  "F4: webhook — 10:54 vira RESERVA (tipo marcacao) na quadra 2, não venda",
  w1054.json.resultados?.[0]?.marcacao?.tipo === "marcacao" &&
    w1054.json.resultados?.[0]?.marcacao?.quadra === "2" &&
    w1054.json.resultados?.[0]?.marcacao?.empreendimento === "Chácara Cumaru",
  JSON.stringify(w1054.json.resultados)
);
teste(
  "F4: resultado persistido da 10:54 = marcacao + origem quadra_deduzida + chave 2-60",
  linhaDb("MSG-1054")?.resultado?.tipo === "marcacao" &&
    linhaDb("MSG-1054")?.resultado?.origem === "quadra_deduzida" &&
    linhaDb("MSG-1054")?.resultado?.chave === "2-60" &&
    linhaDb("MSG-1054")?.resultado?.empreendimento === "Chácara Cumaru",
  JSON.stringify(linhaDb("MSG-1054")?.resultado)
);

// 3) FRENTE 2: a lista (admin) mostra a ÚLTIMA mensagem de verdade.
const listaAdminR = await fetch(`${baseApi}/whatsapp/conversas`, {
  headers: { "x-user-id": "admin" },
});
const listaAdmin: any = await listaAdminR.json();
const grupoAdmin = (listaAdmin.grupos || []).find((g: any) => g.jid === G);
teste(
  "F2: prévia da lista é a mensagem das 10:54 (não o 'Bom dia' de 17/11)",
  !!grupoAdmin &&
    typeof grupoAdmin.ultima?.texto === "string" &&
    grupoAdmin.ultima.texto.includes("Lote 60, 59, 58, 57") &&
    String(grupoAdmin.ultima.em).startsWith("2026-12-23T13:54"),
  JSON.stringify(grupoAdmin?.ultima)
);
teste(
  "F2: prévia traz o AUTOR pra montar o prefixo 'Max: ...'",
  grupoAdmin?.ultima?.autor === "Max igor | Corretor especializado",
  JSON.stringify(grupoAdmin?.ultima)
);
teste(
  "F1: admin recebe o número conectado no payload (a vista dele não muda)",
  listaAdmin.conexao?.numero === "5593992332012",
  JSON.stringify(listaAdmin.conexao)
);

// 4) FRENTE 1: o usuário comum NÃO recebe o número.
const listaComumR = await fetch(`${baseApi}/whatsapp/conversas`, {
  headers: { "x-user-id": "comum" },
});
const listaComum: any = await listaComumR.json();
teste(
  "F1: usuário comum — payload sem o número conectado",
  listaComum.eu?.isAdmin === false &&
    (listaComum.conexao?.numero === null || listaComum.conexao?.numero === undefined),
  JSON.stringify(listaComum.conexao)
);
teste(
  "F1/F2: usuário comum vê o grupo liberado, com a mesma prévia real",
  (listaComum.grupos || []).some(
    (g: any) =>
      g.jid === G &&
      typeof g.ultima?.texto === "string" &&
      g.ultima.texto.includes("Lote 60, 59, 58, 57")
  ),
  JSON.stringify((listaComum.grupos || []).map((g: any) => g.ultima))
);

console.log(`\n${total - falhas}/${total} verificações da rodada usuário-comum passaram.`);
servidor.close();
stubSupabase.close();
stubEvo.close();
if (falhas > 0) process.exit(1);
