// ─────────────────────────────────────────────────────────────
// Teste da ROTA de importar conversa (pedido do Rafael,
// 01/01/2027) sobre server/monitoramentoWebhook.ts, com
// Supabase/Evolution simulados por HTTP, em memória — NENHUM
// dado de produção é tocado. Trava o comportamento inteiro:
//   · importa o export e processa SÓ o novo: a mensagem já
//     conhecida (mesmo com o nome comprido do contato no
//     arquivo) é PULADA e a marcação dela NÃO duplica;
//   · marcação nova entra com o horário ORIGINAL do arquivo
//     (ocorrida_em), desce pra bolinha e ganha o selo de origem
//     "importacao"; mensagem dele entra com deMim;
//   · grupo multi sem nomear o empreendimento → Revisão;
//   · PDF do zip casa pelo NOME e entra na fila de mapas;
//   · "Mensagem apagada" com UM alvo conhecido REVERTE a
//     marcação dele (linha selada + marcação cancelada);
//   · "Mensagem apagada" com DOIS alvos → Revisão
//     (apagada_ambigua), sem desfazer nada;
//   · REIMPORTAR o mesmo arquivo não duplica nada;
//   · reimportar com uma importada virada "Mensagem apagada"
//     reverte a marcação dela e a bolinha volta a disponível.
// Rodar: ./node_modules/.bin/tsx server/importacaoConversaRota.test.ts
// ─────────────────────────────────────────────────────────────
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import AdmZip from "adm-zip";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome} ${detalhe}`); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "importar-conversa-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = ["seg", "redo", "-de-", "teste"].join("");
process.env.MONITORAMENTO_USER_ID = "lu-admin-1";
delete process.env.VITE_SUPABASE_URL;
const UUID_ADMIN = "11111111-2222-3333-4444-555555555555";
const G = "120363410645069872@g.us"; // Realiza Alenquer (multi)
const PDF_BYTES = Buffer.from("%PDF-1.4 mapa de teste da importacao");

const marcacaoSeed = (_id: string, mensagemId: string, chave: string, quadra: string, lote: string, corretor: string, em: string) => ({
  // Nas tabelas derivadas, o id da marcação E a coluna
  // mensagem_id guardam o ID DA LINHA (`grupo:mensagemId`) — a
  // convenção da derivação (é assim que a sincronização acha a
  // linha pra cancelar/corrigir).
  id: `${G}:${mensagemId}`, user_id: UUID_ADMIN, mensagem_id: `${G}:${mensagemId}`, grupo_jid: G,
  empreendimento_id: "Paes de Carvalho", quadra, lote, chave, tipo: "venda",
  corretor_nome: corretor, cliente_nome: null, estado: "aguardando_confirmacao",
  ocorrida_em: em, expira_em: null, data: {},
});
const mensagemSeed = (mensagemId: string, nome: string, jid: string, texto: string, em: string, chave: string) => ({
  id: `${G}:${mensagemId}`, user_id: UUID_ADMIN, grupo_jid: G, mensagem_id: mensagemId,
  remetente_nome: nome, remetente_jid: jid, texto_original: texto, tipo_midia: "texto",
  recebida_em: em,
  resultado: { tipo: "venda", chave, empreendimento: "Paes de Carvalho", lotes: [chave] },
});

const db: Record<string, any[]> = {
  app_config: [
    {
      user_id: "shared",
      data: {
        monitoramentoGruposSelecionados: {
          jids: [G],
          vinculos: { [G]: "__MULTI__" },
          empreendimentosConhecidos: ["Paes de Carvalho", "Jardim Alenquer"],
        },
        monitorCorretores: [
          { id: "rafael", nome: "Rafael Tavares", dono: true, nomes: ["Rafael Tavares Corretor"], jids: ["5593992332012@s.whatsapp.net"] },
          { id: "marcelo", nome: "Marcelo Silva", nomes: ["Marcelo Silva Corretor De Imoveis"], jids: [] },
        ],
        monitorAjustes: { grupos: { [G]: { ler: true, pdf: true, emps: [] } } },
      },
    },
  ],
  local_users: [
    { id: "lu-admin-1", email: "admin@teste.local", is_admin: true, profile: { nome: "Rafael Tavares" } },
  ],
  empreendimentos: [
    {
      id: "dev-paes",
      user_id: "shared",
      data: {
        nome: "Paes de Carvalho",
        _versao: 3,
        mapaPontos: [
          { quadra: "9", lote: "36", status: "vendido", x: 1, y: 1 },
          { quadra: "20", lote: "5", status: "disponivel", x: 2, y: 2 },
          { quadra: "3", lote: "14", status: "disponivel", x: 3, y: 3 },
          { quadra: "45", lote: "8", status: "disponivel", x: 4, y: 4 },
          { quadra: "45", lote: "9", status: "disponivel", x: 5, y: 5 },
        ],
        lotesInfo: {},
      },
    },
  ],
  mon_grupos: [],
  mon_mensagens: [
    mensagemSeed("wamid.marcelo36", "Marcelo Silva", "5593000000001@s.whatsapp.net", "Lote 36 Q09\nVendido", "2026-10-30T20:34:04.000Z", "9-36"),
    mensagemSeed("wamid.kari5", "Kari", "5593000000002@s.whatsapp.net", "Lote 5 quadra 20\nPaes de Carvalho\nVendido", "2026-10-30T21:00:00.000Z", "20-5"),
    mensagemSeed("wamid.max1", "Max Igor", "5593000000003@s.whatsapp.net", "Lote 8 quadra 45\nPaes de Carvalho\nVendido", "2026-10-30T21:10:00.000Z", "45-8"),
    mensagemSeed("wamid.max2", "Max Igor", "5593000000003@s.whatsapp.net", "Lote 9 quadra 45\nPaes de Carvalho\nVendido", "2026-10-30T21:10:40.000Z", "45-9"),
  ],
  mon_marcacoes: [
    marcacaoSeed("marc-marcelo36", "wamid.marcelo36", "9-36", "9", "36", "Marcelo Silva", "2026-10-30T20:34:04.000Z"),
    marcacaoSeed("marc-kari5", "wamid.kari5", "20-5", "20", "5", "Kari", "2026-10-30T21:00:00.000Z"),
    marcacaoSeed("marc-max1", "wamid.max1", "45-8", "45", "8", "Max Igor", "2026-10-30T21:10:00.000Z"),
    marcacaoSeed("marc-max2", "wamid.max2", "45-9", "45", "9", "Max Igor", "2026-10-30T21:10:40.000Z"),
  ],
  mon_alertas: [],
  mon_historico: [],
  mon_mapas_versoes: [],
};
const storageObjetos = new Map<string, Buffer>();

function valorDoCampo(l: any, chave: string): unknown {
  const seta = chave.indexOf("->>");
  if (seta > 0) {
    const col = chave.slice(0, seta);
    const campo = chave.slice(seta + 3);
    return l[col]?.[campo];
  }
  return l[chave];
}
function aplicarFiltros(linhas: any[], params: URLSearchParams): any[] {
  let saida = [...linhas];
  for (const [chave, valor] of params.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(chave)) continue;
    if (valor.startsWith("eq.")) {
      const alvo = valor.slice(3);
      saida = saida.filter((l) => String(valorDoCampo(l, chave) ?? "") === alvo);
    } else if (valor.startsWith("neq.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(valorDoCampo(l, chave) ?? "") !== alvo);
    } else if (valor.startsWith("gte.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(valorDoCampo(l, chave) ?? "") >= alvo);
    } else if (valor.startsWith("is.")) {
      const alvo = valor.slice(3);
      saida = saida.filter((l) => (alvo === "null" ? valorDoCampo(l, chave) == null : String(valorDoCampo(l, chave)) === alvo));
    } else if (valor.startsWith("in.(") && valor.endsWith(")")) {
      const alvos = valor.slice(4, -1).split(",");
      saida = saida.filter((l) => alvos.includes(String(valorDoCampo(l, chave) ?? "")));
    } else if (valor.startsWith("like.")) {
      const padrao = valor.slice(5).replace(/%/g, "");
      saida = saida.filter((l) => String(valorDoCampo(l, chave) ?? "").includes(padrao));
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
  const offset = Number(params.get("offset"));
  if (offset > 0) saida = saida.slice(offset);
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
      return json({ users: [{ id: UUID_ADMIN, email: "admin@teste.local", created_at: "2024-01-01T00:00:00.000Z" }] });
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
        if (!linhas.length) return json({ code: "PGRST116", details: "0 rows", message: "JSON object requested, no rows" }, 406);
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
        const idx = db[tabela].findIndex((l) => chavesConflito.every((k) => String(l[k] ?? "") === String(item[k] ?? "")));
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
      const prefer = String(req.headers.prefer || "");
      if (prefer.includes("return=representation")) return json(linhas);
      res.writeHead(204);
      return res.end();
    }
    if (req.method === "DELETE") {
      const linhas = aplicarFiltros(db[tabela], url.searchParams);
      db[tabela] = db[tabela].filter((l) => !linhas.includes(l));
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
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  (async () => {
    if (url.pathname.startsWith("/instance/connectionState/")) return json({ instance: { instanceName: "monitoramento", state: "open" } });
    if (url.pathname === "/instance/fetchInstances") return json([{ instance: { instanceName: "monitoramento", ownerJid: "5593992332012@s.whatsapp.net" } }]);
    if (url.pathname.startsWith("/group/fetchAllGroups/")) return json([{ id: G, subject: "REALIZA ALENQUER", size: 57 }]);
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
await localUsersService.create({ id: "u-admin", email: "admin@teste.local", password: "senha-teste", isAdmin: true });
const USUARIOS: Record<string, any> = { "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true } };
const app = express();
app.use(express.json({ limit: "50mb" }));
app.use("/api", createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null));
const servidor = app.listen(0);
await new Promise<void>((r) => servidor.on("listening", r));
const base = `http://127.0.0.1:${(servidor.address() as any).port}`;

const CHAT = [
  "[09/06/2026, 16:59:51] Realiza Alenquer: As mensagens e ligações são protegidas com a criptografia de ponta a ponta.",
  "[30/10/2026, 08:08:08] Genilson Corretor: mapa_teste.pdf • 1 página documento omitido",
  "[30/10/2026, 17:34:04] Marcelo Silva Corretor De Imoveis: Lote 36 Q09",
  "Vendido",
  "[30/10/2026, 17:40:00] Ivanilson Arruda Alenquer: Lote 08 ",
  "Quadra 45",
  " Lote 14 quadra 03 ",
  "Vendido",
  "[30/10/2026, 17:50:00] Marcelo Silva Corretor De Imoveis: Lote 5 quadra 20",
  "Paes de Carvalho",
  "Vendido",
  "[30/10/2026, 18:00:00] Kari: Mensagem apagada",
  "[30/10/2026, 18:10:20] Max Igor: Mensagem apagada",
  "[30/10/2026, 19:00:00] Rafael Tavares Corretor: Lote 14 quadra 03",
  "Paes de Carvalho",
  "Vendido",
].join("\n");

function zipDaConversa(chat: string): Buffer {
  const zip = new AdmZip();
  zip.addFile("_chat.txt", Buffer.from(chat, "utf8"));
  zip.addFile("mapa_teste.pdf", PDF_BYTES);
  return zip.toBuffer();
}
async function importar(arquivo: Buffer, nome = "Conversa.zip", grupoJid: string = G) {
  const r = await fetch(`${base}/api/monitoramento/importar-conversa`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "u-admin" },
    body: JSON.stringify({ grupoJid, nomeArquivo: nome, arquivoBase64: arquivo.toString("base64") }),
  });
  return { status: r.status, corpo: await r.json().catch(() => ({})) };
}
const marcacoesDe = (mensagemId: string) => db.mon_marcacoes.filter((m) => m.mensagem_id === `${G}:${mensagemId}`);
const linhaDe = (mensagemId: string) => db.mon_mensagens.find((m) => m.mensagem_id === mensagemId);
const ponto = (q: string, l: string) => db.empreendimentos[0].data.mapaPontos.find((p: any) => p.quadra === q && p.lote === l);

// ── 1ª importação ────────────────────────────────────────────
const r1 = await importar(zipDaConversa(CHAT));
teste("rota responde 200", r1.status === 200, JSON.stringify(r1.corpo));
const s = r1.corpo;
teste("lidas = 8", s.lidas === 8, JSON.stringify(s));
teste("jaExistiam = 1 (a do Marcelo, nome comprido do contato)", s.jaExistiam === 1, JSON.stringify(s));
teste("novas = 5", s.novas === 5, JSON.stringify(s));
teste("marcacoes = 2 (Marcelo L5 + Rafael)", s.marcacoes === 2, JSON.stringify(s));
teste("mapasEnfileirados = 1 (o PDF casou pelo nome)", s.mapasEnfileirados === 1, JSON.stringify(s));
teste("apagadasRevertidas = 1 (a da Kari)", s.apagadasRevertidas === 1, JSON.stringify(s));
teste("apagadasAmbiguas = 1 (a do Max)", s.apagadasAmbiguas === 1, JSON.stringify(s));
teste("praRevisao = 2 (Ivanilson sem empreendimento + Max ambígua)", s.praRevisao === 2, JSON.stringify(s));
teste("falhas = 0", s.falhas === 0, JSON.stringify(s));

// A conhecida NÃO duplicou.
teste("marcação conhecida do Marcelo (9-36) segue ÚNICA", marcacoesDe("wamid.marcelo36").length === 1, JSON.stringify(marcacoesDe("wamid.marcelo36")));

// A nova do Marcelo: horário ORIGINAL + selo + descida.
const linhaMarcelo = db.mon_mensagens.find((m) => m.texto_original?.includes("Lote 5 quadra 20") && m.mensagem_id.startsWith("imp-conv-"));
teste("linha importada do Marcelo existe", !!linhaMarcelo, JSON.stringify(db.mon_mensagens.map((m) => m.mensagem_id)));
const marcMarcelo = linhaMarcelo ? marcacoesDe(linhaMarcelo.mensagem_id) : [];
teste("marcação nova criada pra ela", marcMarcelo.length === 1, JSON.stringify(marcMarcelo));
teste("ocorrida_em = horário ORIGINAL do arquivo (20:50Z), não o da importação", marcMarcelo[0]?.ocorrida_em === "2026-10-30T20:50:00.000Z", marcMarcelo[0]?.ocorrida_em);
teste("linha tem o selo de origem 'importacao'", linhaMarcelo?.resultado?.origem === "importacao", JSON.stringify(linhaMarcelo?.resultado));
teste("a marcação DESCEU (descida aplicada)", marcMarcelo[0]?.data?.descida?.aplicada === true, JSON.stringify(marcMarcelo[0]?.data));
teste("bolinha 20-5 ficou RESERVADA no cadastro", ponto("20", "5")?.status === "reservado", JSON.stringify(ponto("20", "5")));

// A dele: deMim + descida.
const linhaRafael = db.mon_mensagens.find((m) => m.remetente_nome?.includes("Rafael") && m.mensagem_id.startsWith("imp-conv-"));
teste("mensagem dele entrou com deMim (nome do cadastro de dono)", linhaRafael?.resultado?.deMim === true, JSON.stringify(linhaRafael?.resultado));
teste("bolinha 3-14 ficou RESERVADA", ponto("3", "14")?.status === "reservado", JSON.stringify(ponto("3", "14")));

// Ivanilson: Revisão, sem marcação.
const linhaIvan = db.mon_mensagens.find((m) => m.remetente_nome?.includes("Ivanilson"));
teste("Ivanilson (multi sem nomear) caiu pra Revisão", linhaIvan?.resultado?.tipo === "revisao" && linhaIvan?.resultado?.motivo === "sem_empreendimento_identificado", JSON.stringify(linhaIvan?.resultado));
teste("Ivanilson não gerou marcação", linhaIvan ? marcacoesDe(linhaIvan.mensagem_id).length === 0 : false);

// O PDF: linha com documento salvo + versão na fila.
const linhaDoc = db.mon_mensagens.find((m) => m.tipo_midia === "documento");
teste("linha do documento tem o arquivo salvo", linhaDoc?.documento?.arquivoSalvo === true, JSON.stringify(linhaDoc?.documento));
teste("o PDF subiu pro Storage", [...storageObjetos.keys()].some((k) => k.includes("mapa_teste.pdf")), [...storageObjetos.keys()].join(","));
teste("versão entrou na fila de mapas (mon_mapas_versoes)", db.mon_mapas_versoes.some((v) => v.id === linhaDoc?.id && v.arquivo_nome === "mapa_teste.pdf"), JSON.stringify(db.mon_mapas_versoes));

// Kari: revertida de verdade.
const linhaKari = linhaDe("wamid.kari5");
teste("linha da Kari ganhou o selo de apagada", linhaKari?.tipo_midia === "apagada" && linhaKari?.resultado?.motivo === "mensagem_apagada", JSON.stringify(linhaKari?.resultado));
teste("marcação da Kari foi CANCELADA", marcacoesDe("wamid.kari5")[0]?.estado === "cancelada", JSON.stringify(marcacoesDe("wamid.kari5")));

// Max: ambígua — nada desfeito, Revisão aberta.
teste("marcações do Max seguem intactas", marcacoesDe("wamid.max1")[0]?.estado === "aguardando_confirmacao" && marcacoesDe("wamid.max2")[0]?.estado === "aguardando_confirmacao");
const linhaAmbigua = db.mon_mensagens.find((m) => m.resultado?.motivo === "apagada_ambigua");
teste("a apagada ambígua virou linha de Revisão", !!linhaAmbigua && linhaAmbigua.resultado?.origem === "importacao", JSON.stringify(linhaAmbigua?.resultado));
teste("alerta da Revisão foi derivado", db.mon_alertas.some((a) => a.mensagem_id === linhaAmbigua?.mensagem_id || a.resumo?.includes("mais de uma")), JSON.stringify(db.mon_alertas.map((a) => a.tipo)));

// ── Reimportação do MESMO arquivo: nada duplica ─────────────
const totalMarcAntes = db.mon_marcacoes.length;
const r2 = await importar(zipDaConversa(CHAT));
teste("reimportação responde 200", r2.status === 200, JSON.stringify(r2.corpo));
teste("reimportação: novas = 0", r2.corpo.novas === 0, JSON.stringify(r2.corpo));
teste("reimportação: marcações = 0", r2.corpo.marcacoes === 0, JSON.stringify(r2.corpo));
teste("reimportação: revertidas = 0", r2.corpo.apagadasRevertidas === 0, JSON.stringify(r2.corpo));
teste("reimportação: total de marcações NÃO mudou", db.mon_marcacoes.length === totalMarcAntes, `${totalMarcAntes} → ${db.mon_marcacoes.length}`);

// ── Reimportação com a importada virada apagada: reverte ────
const CHAT2 = "[30/10/2026, 17:50:00] Marcelo Silva Corretor De Imoveis: Mensagem apagada";
const r3 = await importar(zipDaConversa(CHAT2));
teste("reimportação-apagada responde 200", r3.status === 200, JSON.stringify(r3.corpo));
teste("revertidas = 1 (a importada do Marcelo)", r3.corpo.apagadasRevertidas === 1, JSON.stringify(r3.corpo));
teste("marcação importada foi CANCELADA", !!linhaMarcelo && marcacoesDe(linhaMarcelo.mensagem_id)[0]?.estado === "cancelada", JSON.stringify(linhaMarcelo ? marcacoesDe(linhaMarcelo.mensagem_id) : null));
teste("bolinha 20-5 voltou a DISPONÍVEL", ponto("20", "5")?.status === "disponivel", JSON.stringify(ponto("20", "5")));

// ── Erros honestos ───────────────────────────────────────────
const rFora = await importar(zipDaConversa(CHAT), "Conversa.zip", "120363999999999999@g.us");
teste("grupo fora da seleção → 404 grupo_nao_monitorado", rFora.status === 404 && rFora.corpo.error === "grupo_nao_monitorado", JSON.stringify(rFora));
const rRuim = await importar(Buffer.from("isto não é exportação nenhuma"), "arquivo.txt");
teste("arquivo que não é exportação → 400", rRuim.status === 400, JSON.stringify(rRuim));

console.log(`\n${total - falhas}/${total}`);
servidor.close();
stubSupabase.close();
stubEvo.close();
if (falhas) process.exit(1);
