// ─────────────────────────────────────────────────────────────────────────────
// Rodada 23/12/2026 — TRÊS frentes (autorizada pelo Rafael 09:35):
//   FRENTE A: mensagem APAGADA no WhatsApp (protocolMessage REVOKE)
//     ganha selo na conversa e DESFAZ a marcação que tinha gerado,
//     sinalizando na Revisão (motivo "mensagem_apagada"). O evento
//     NÃO vira bolha nem registro novo.
//   FRENTE B: marcação com LISTA de lotes na mesma mensagem
//     ("Lote 09, 10 / Quadra 03 / Cumaru / Vendido") — o parser
//     aceita vírgula (e "e" antes do último) e gera uma marcação
//     por lote. SEM correção de dados: os testes mostram o que o
//     parser extrairia das duas mensagens reais de 23/12 (o lote
//     10 aparece nas duas — a duplicidade é decisão do Rafael).
//   FRENTE C: pré-carregamento forte da aba WhatsApp em IndexedDB
//     (preloadStore) — aqui, a lógica pura de tetos/LRU/poda e o
//     fallback sem IndexedDB (no Node não há IDB: tudo vira no-op).
// Rodar com:  npx tsx server/rodada-apagada-lotes-preload-23dez.test.ts
// Supabase e Evolution simulados por HTTP, em memória.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import http from "http";
import {
  createMonitoramentoRouter,
  extrairMensagensEvolution,
} from "./monitoramentoWebhook.js";
import {
  classificarMensagem,
  extrairLotes,
  processarMensagens,
  restringirAosDoGrupo,
  CONFIG_PADRAO,
  VINCULO_MULTI,
  type MensagemEntrada,
} from "../src/monitoramento/motor.js";
import {
  PRELOAD_MAX_CONVERSAS,
  PRELOAD_MAX_MIDIA_BYTES,
  PRELOAD_TETO_MIDIA_BYTES,
  gravarMidiaPreload,
  lerListaPreload,
  lerMidiaPreload,
  podarMapaConversas,
  selecionarEviccao,
} from "../src/whatsapp/preloadStore.js";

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

// ══ PARTE A — FRENTE B: lista de lotes (motor puro) ══════════
const REAL_0859 = "Lote 09, 10\nQuadra 03\nCumaru\nVendido";
const REAL_0900 = "Lote 10, 11\nQuadra 03\nCumaru\nVendido";

const lotes0859 = extrairLotes(REAL_0859);
teste(
  "FB: 'Lote 09, 10 / Quadra 03' (real 08:59) → quadra 03, lotes 09 e 10",
  JSON.stringify(lotes0859) ===
    JSON.stringify([
      { quadra: "03", lote: "09" },
      { quadra: "03", lote: "10" },
    ]),
  JSON.stringify(lotes0859)
);
const lotes0900 = extrairLotes(REAL_0900);
teste(
  "FB: 'Lote 10, 11 / Quadra 03' (real 09:00) → quadra 03, lotes 10 e 11",
  JSON.stringify(lotes0900) ===
    JSON.stringify([
      { quadra: "03", lote: "10" },
      { quadra: "03", lote: "11" },
    ]),
  JSON.stringify(lotes0900)
);
teste(
  "FB: lista com 'e' antes do último ('Lotes 09, 10 e 11') → 3 lotes",
  JSON.stringify(extrairLotes("Lotes 09, 10 e 11\nQuadra 03\nVendido")) ===
    JSON.stringify([
      { quadra: "03", lote: "09" },
      { quadra: "03", lote: "10" },
      { quadra: "03", lote: "11" },
    ]),
  JSON.stringify(extrairLotes("Lotes 09, 10 e 11\nQuadra 03\nVendido"))
);
teste(
  "FB: lista só com 'e' ('Lote 09 e 10') → 2 lotes",
  JSON.stringify(extrairLotes("Lote 09 e 10\nQuadra 03\nVendido")) ===
    JSON.stringify([
      { quadra: "03", lote: "09" },
      { quadra: "03", lote: "10" },
    ]),
  JSON.stringify(extrairLotes("Lote 09 e 10\nQuadra 03\nVendido"))
);
teste(
  "FB: lote ÚNICO segue igual ('Lote 05 / Quadra 03') → 1 lote",
  JSON.stringify(extrairLotes("Lote 05\nQuadra 03\nCumaru\nVendido")) ===
    JSON.stringify([{ quadra: "03", lote: "05" }]),
  JSON.stringify(extrairLotes("Lote 05\nQuadra 03\nCumaru\nVendido"))
);
teste(
  "FB: formato com barra segue igual ('Lote 4/5 Quadra 34') → 2 lotes",
  JSON.stringify(extrairLotes("Lote 4/5 Quadra 34")) ===
    JSON.stringify([
      { quadra: "34", lote: "4" },
      { quadra: "34", lote: "5" },
    ]),
  JSON.stringify(extrairLotes("Lote 4/5 Quadra 34"))
);
const cls0859 = classificarMensagem(REAL_0859);
const cls0900 = classificarMensagem(REAL_0900);
teste(
  "FB: as duas reais classificam como VENDA com 2 lotes cada",
  cls0859.tipo === "venda" &&
    cls0859.lotes.length === 2 &&
    cls0900.tipo === "venda" &&
    cls0900.lotes.length === 2,
  JSON.stringify({ cls0859, cls0900 })
);

// O que o motor geraria de cada uma no Realiza Monte Alegre (com a
// trava por grupo da rodada anterior) — SÓ leitura, nada é gravado
// no banco de produção por este teste (o banco aqui é simulado e
// o webhook nem é chamado com estes textos).
const LISTA_CADASTRO = [
  "BELA VISTA DO MARARU",
  "Chácara Cumaru",
  "Cumaru",
  "Jussaramia",
  "MARARU VILLE",
  "MARARU VILLE 2",
  "PAES DE CARVALHO",
];
const RESTRITA = restringirAosDoGrupo(LISTA_CADASTRO, [
  "Jussaramia",
  "Chácara Cumaru",
]);
function msgReal(id: string, texto: string, hora: string): MensagemEntrada {
  return {
    id,
    grupoId: "120363425046306531@g.us",
    remetenteNome: "Max igor | Corretor especializado",
    remetenteJid: "5593840000000@s.whatsapp.net",
    texto,
    dataHora: new Date(`2026-12-23T${hora}:00`),
  };
}
const proc0859 = processarMensagens([msgReal("R0859", REAL_0859, "08:59")], CONFIG_PADRAO, {
  modo: "multi",
  empreendimentosConhecidos: RESTRITA,
});
teste(
  "FB: motor geraria da 08:59 as marcações 3-9 e 3-10 na Chácara Cumaru",
  proc0859.marcacoes.length === 2 &&
    proc0859.marcacoes.every(
      (x) => x.empreendimento === "Chácara Cumaru" && x.tipo === "venda"
    ) &&
    proc0859.marcacoes.map((x) => x.chave).sort().join(",") === "3-10,3-9",
  JSON.stringify(proc0859.marcacoes)
);
const proc0900 = processarMensagens([msgReal("R0900", REAL_0900, "09:00")], CONFIG_PADRAO, {
  modo: "multi",
  empreendimentosConhecidos: RESTRITA,
});
teste(
  "FB: motor geraria da 09:00 as marcações 3-10 e 3-11 na Chácara Cumaru (lote 10 nas duas — duplicidade pro Rafael decidir)",
  proc0900.marcacoes.length === 2 &&
    proc0900.marcacoes.every(
      (x) => x.empreendimento === "Chácara Cumaru" && x.tipo === "venda"
    ) &&
    proc0900.marcacoes.map((x) => x.chave).sort().join(",") === "3-10,3-11",
  JSON.stringify(proc0900.marcacoes)
);

// ══ PARTE B — FRENTE A: extração do REVOKE ═══════════════════
function eventoRevoke(tipo: any, idEvento: string, alvoId: string) {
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
        },
      },
      messageTimestamp: Math.floor(new Date(2026, 11, 23, 8, 46).getTime() / 1000),
    },
  };
}
const extRevokeStr = extrairMensagensEvolution(eventoRevoke("REVOKE", "REV-EVT-A", "MSG-ALVO"));
teste(
  "FA: REVOKE (string) extrai como apagada com o alvo em citadaId",
  extRevokeStr.length === 1 &&
    extRevokeStr[0].apagada === true &&
    extRevokeStr[0].citadaId === "MSG-ALVO",
  JSON.stringify(extRevokeStr)
);
const extRevokeNum = extrairMensagensEvolution(eventoRevoke(0, "REV-EVT-B", "MSG-ALVO"));
teste(
  "FA: REVOKE (número 0) também é reconhecido",
  extRevokeNum.length === 1 &&
    extRevokeNum[0].apagada === true &&
    extRevokeNum[0].citadaId === "MSG-ALVO",
  JSON.stringify(extRevokeNum)
);

// ══ PARTE C — FRENTE C: lógica pura do preload ═══════════════
const MB = 1024 * 1024;
teste(
  "FC: tetos declarados — 15 conversas, 40 MB total, 12 MB por arquivo",
  PRELOAD_MAX_CONVERSAS === 15 &&
    PRELOAD_TETO_MIDIA_BYTES === 40 * MB &&
    PRELOAD_MAX_MIDIA_BYTES === 12 * MB
);
const evCabe = selecionarEviccao(
  [{ chave: "a", tamanho: 10 * MB, acessoEm: 1 }],
  PRELOAD_TETO_MIDIA_BYTES,
  5 * MB
);
teste(
  "FC: cabe sem expulsar → guardar, remover vazio",
  evCabe.guardar === true && evCabe.remover.length === 0,
  JSON.stringify(evCabe)
);
const evLru = selecionarEviccao(
  [
    { chave: "velha", tamanho: 20 * MB, acessoEm: 1 },
    { chave: "nova", tamanho: 20 * MB, acessoEm: 2 },
  ],
  PRELOAD_TETO_MIDIA_BYTES,
  10 * MB
);
teste(
  "FC: estouro expulsa a MAIS ANTIGA primeiro (LRU)",
  evLru.guardar === true && JSON.stringify(evLru.remover) === JSON.stringify(["velha"]),
  JSON.stringify(evLru)
);
teste(
  "FC: arquivo maior que o teto total não é guardado",
  selecionarEviccao([], PRELOAD_TETO_MIDIA_BYTES, 45 * MB).guardar === false
);
teste(
  "FC: arquivo maior que o máximo por arquivo (12 MB) não é guardado",
  selecionarEviccao([], PRELOAD_TETO_MIDIA_BYTES, 13 * MB).guardar === false
);
const mapa20: Record<string, { salvaEm: string }> = {};
for (let i = 1; i <= 20; i++) {
  mapa20[`G${i}`] = {
    salvaEm: `2026-12-23T10:${String(i).padStart(2, "0")}:00.000Z`,
  };
}
const podado = podarMapaConversas(mapa20);
teste(
  "FC: poda mantém as 15 conversas mais recentes e tira as 5 mais velhas",
  Object.keys(podado).length === 15 &&
    !!podado["G20"] &&
    !!podado["G6"] &&
    !podado["G5"] &&
    !podado["G1"],
  Object.keys(podado).join(",")
);
teste(
  "FC: sem IndexedDB (Node), leitura de mídia/lista vira no-op seguro (null)",
  (await lerMidiaPreload("u1", "g@g.us", "m1")) === null &&
    (await lerListaPreload("u1")) === null
);
teste(
  "FC: sem IndexedDB, gravar mídia devolve false sem erro",
  (await gravarMidiaPreload("u1", "g@g.us", "m1", new Blob(["x"]))) === false
);

// ══ PARTE D — FRENTE A: webhook integrado ════════════════════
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
    // Mapas já postados no grupo → a trava por grupo conhece os
    // dois empreendimentos do Realiza Monte Alegre.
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
async function painel() {
  const r = await fetch(`${base}/painel`, { headers: { "x-user-id": "admin" } });
  return r.json();
}
async function revisao() {
  const r = await fetch(`${base}/revisao`, { headers: { "x-user-id": "admin" } });
  return r.json();
}

// 1) Marcação real das 08:27 entra como venda na Chácara Cumaru.
const TEXTO_0827 = "Lote 05\nQuadra 03\nCumaru\nVendido";
const wVenda = await webhook(eventoTexto("MSG-VENDA", TEXTO_0827, "2026-12-23T11:27:00.000Z"));
teste(
  "FA: marcação original entra como venda (chave 3-5, Chácara Cumaru)",
  wVenda.json.resultados?.[0]?.marcacao?.tipo === "venda" &&
    wVenda.json.resultados?.[0]?.marcacao?.empreendimento === "Chácara Cumaru" &&
    linhaDb("MSG-VENDA")?.resultado?.tipo === "venda" &&
    linhaDb("MSG-VENDA")?.resultado?.chave === "3-5",
  JSON.stringify(wVenda.json.resultados)
);
const painelAntes = await painel();
teste(
  "FA: painel mostra a marcação 3-5 ANTES da exclusão",
  (painelAntes.marcacoes || []).some((x: any) => x.chave === "3-5"),
  JSON.stringify((painelAntes.marcacoes || []).map((x: any) => x.chave))
);

// 2) Max Igor apaga a mensagem (REVOKE) → selo + marcação desfeita.
const totalAntesRevoke = db.mon_mensagens.length;
const wRevoke = await webhook(eventoRevoke("REVOKE", "REV-EVT-1", "MSG-VENDA"));
teste(
  "FA: REVOKE é aplicado na mensagem original (aplicada=true)",
  wRevoke.json.resultados?.[0]?.revogada?.aplicada === true,
  JSON.stringify(wRevoke.json.resultados)
);
teste(
  "FA: o evento de exclusão NÃO cria registro novo nem linha com o ID dele",
  db.mon_mensagens.length === totalAntesRevoke && !linhaDb("REV-EVT-1"),
  `linhas=${db.mon_mensagens.length} antes=${totalAntesRevoke}`
);
const lVenda = linhaDb("MSG-VENDA");
teste(
  "FA: alvo ganha o selo (tipo_midia=apagada) e a marcação vira Revisão 'mensagem_apagada' com o antes guardado",
  !!lVenda &&
    lVenda.tipo_midia === "apagada" &&
    lVenda.resultado?.tipo === "revisao" &&
    lVenda.resultado?.motivo === "mensagem_apagada" &&
    lVenda.resultado?.apagada === true &&
    lVenda.resultado?.marcacaoAnterior?.chave === "3-5" &&
    lVenda.resultado?.marcacaoAnterior?.empreendimento === "Chácara Cumaru",
  JSON.stringify(lVenda)
);
const painelDepois = await painel();
teste(
  "FA: painel NÃO conta mais a marcação 3-5 depois da exclusão",
  !(painelDepois.marcacoes || []).some((x: any) => x.chave === "3-5"),
  JSON.stringify((painelDepois.marcacoes || []).map((x: any) => x.chave))
);
const rev1 = await revisao();
teste(
  "FA: Revisão sinaliza o caso com motivo 'mensagem_apagada'",
  (rev1.itens || []).some(
    (x: any) => x.mensagemId === "MSG-VENDA" && x.motivo === "mensagem_apagada"
  ),
  JSON.stringify(rev1.itens)
);

// 3) Payload da conversa da aba: a bolha vem como apagada (o selo).
const convR = await fetch(
  `${baseApi}/whatsapp/conversas/${encodeURIComponent(G)}/mensagens?limite=50`,
  { headers: { "x-user-id": "admin" } }
);
const convJson: any = await convR.json();
const itemApagada = (convJson.mensagens || []).find((x: any) => x.id === "MSG-VENDA");
teste(
  "FA: conversa da aba entrega a mensagem com tipoMidia 'apagada' (fonte do selo)",
  !!itemApagada && itemApagada.tipoMidia === "apagada",
  JSON.stringify(itemApagada)
);

// 4) Revoke de texto comum: só o selo, sem Revisão.
await webhook(eventoTexto("MSG-BOMDIA", "Bom dia", "2026-12-23T11:30:00.000Z"));
const wRevokeTexto = await webhook(eventoRevoke("REVOKE", "REV-EVT-2", "MSG-BOMDIA"));
const lBomdia = linhaDb("MSG-BOMDIA");
teste(
  "FA: revoke de texto comum aplica só o selo (tipo segue sem_marcacao, flag apagada)",
  wRevokeTexto.json.resultados?.[0]?.revogada?.aplicada === true &&
    !!lBomdia &&
    lBomdia.tipo_midia === "apagada" &&
    lBomdia.resultado?.tipo === "sem_marcacao" &&
    lBomdia.resultado?.apagada === true,
  JSON.stringify({ r: wRevokeTexto.json.resultados, l: lBomdia })
);
const rev2 = await revisao();
teste(
  "FA: texto comum apagado NÃO entra na Revisão",
  !(rev2.itens || []).some((x: any) => x.mensagemId === "MSG-BOMDIA"),
  JSON.stringify(rev2.itens)
);

// 5) Revoke de mensagem inexistente: ignora sem erro, nada muda.
const totalAntesInex = db.mon_mensagens.length;
const wRevokeInex = await webhook(eventoRevoke("REVOKE", "REV-EVT-3", "NAO-EXISTE"));
teste(
  "FA: revoke de alvo inexistente é ignorado sem erro (200, aplicada=false, sem linha nova)",
  wRevokeInex.status === 200 &&
    wRevokeInex.json.resultados?.[0]?.revogada?.aplicada === false &&
    db.mon_mensagens.length === totalAntesInex,
  JSON.stringify(wRevokeInex.json.resultados)
);

console.log(
  `\n${total - falhas}/${total} verificações da rodada apagada+lotes+preload passaram.`
);
servidor.close();
stubSupabase.close();
stubEvo.close();
process.exit(falhas > 0 ? 1 : 0);
