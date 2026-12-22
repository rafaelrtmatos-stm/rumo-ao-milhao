// ─────────────────────────────────────────────────────────────────────────────
// Teste da TELA DE WHATSAPP do Monitoramento (22/12/2026): rotas
// /monitoramento/whatsapp/* do server/monitoramentoWebhook.ts.
// Rodar com:  npx tsx server/monitoramentoWhatsapp.test.ts
// Sobe um Express local + uma Evolution SIMULADA (HTTP local) e usa o
// localUsersService de verdade num diretório temporário (nada toca
// no banco, no WhatsApp real nem nos dados do Rafael).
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

// Diretório temporário ANTES de importar os serviços (o
// localUsersService lê data/ do cwd na carga do módulo).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mon-whats-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

// ── Evolution simulada ──────────────────────────────────────────────────────
const GRUPO = "120363000000000001@g.us";
const CLIENTE = "5593888888888@s.whatsapp.net";
const envios: any[] = [];
const stub = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (url.pathname.startsWith("/instance/connectionState/")) {
    return json({ instance: { instanceName: "monitoramento", state: "open" } });
  }
  if (url.pathname === "/instance/fetchInstances") {
    return json([
      { instance: { instanceName: "monitoramento", ownerJid: "5593999999999@s.whatsapp.net" } },
    ]);
  }
  if (url.pathname.startsWith("/group/fetchAllGroups/")) {
    return json([{ id: GRUPO, subject: "REALIZA ALENQUER", size: 12 }]);
  }
  if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
    return json({ profilePictureUrl: "https://exemplo.invalid/foto-grupo.jpg" });
  }
  if (url.pathname.startsWith("/message/sendText/")) {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => {
      envios.push(JSON.parse(corpo || "{}"));
      json({ key: { id: `ENV-${envios.length}`, remoteJid: GRUPO } });
    });
    return;
  }
  return json({ erro: "rota desconhecida" }, 404);
});
await new Promise<void>((r) => stub.listen(0, r));
const stubPorta = (stub.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${stubPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter, avaliarLoteNoCadastro } = await import(
  "./monitoramentoWebhook.js"
);
const { localUsersService } = await import("./localUsersService.js");

await localUsersService.create({ id: "u-admin", email: "admin@teste.local", password: "senha-teste", isAdmin: true });
await localUsersService.create({ id: "u-corretor", email: "corretor@teste.local", password: "senha-teste", isAdmin: false });
await localUsersService.create({ id: "u-sem", email: "sem@teste.local", password: "senha-teste", isAdmin: false });

const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
  "u-corretor": { id: "u-corretor", email: "corretor@teste.local", isAdmin: false },
  "u-sem": { id: "u-sem", email: "sem@teste.local", isAdmin: false },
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
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api`;

async function chamar(
  metodo: string,
  caminho: string,
  opts: { usuario?: string; corpo?: any; segredo?: string } = {}
) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  if (opts.segredo) headers["x-monitoramento-secret"] = opts.segredo;
  const r = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers,
    body: opts.corpo ? JSON.stringify(opts.corpo) : undefined,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}

// ── 1) Admin salva a seleção de grupos ──────────────────────────────────────
const sel = await chamar("POST", "/monitoramento/grupos", {
  usuario: "u-admin",
  corpo: {
    grupos: [{ jid: GRUPO, empreendimento: "PAES DE CARVALHO" }],
    todos: [GRUPO],
    nomes: { [GRUPO]: "REALIZA ALENQUER" },
    empreendimentosConhecidos: ["PAES DE CARVALHO"],
  },
});
teste("seleção de grupos salva pelo admin", sel.j?.ok === true, JSON.stringify(sel.j));

// ── 2) Webhook: mensagem de grupo + DM de cliente ───────────────────────────
const agora = Math.floor(Date.now() / 1000);
const whGrupo = await chamar("POST", "/monitoramento/webhook", {
  segredo: "segredo-de-teste",
  corpo: {
    event: "messages.upsert",
    data: {
      key: { id: "G1", remoteJid: GRUPO, fromMe: false, participant: "5593777777777@s.whatsapp.net" },
      pushName: "Daniel Andrade",
      message: { conversation: "Q31 L5 vendido" },
      messageTimestamp: agora,
    },
  },
});
teste("webhook: mensagem de grupo processada", whGrupo.j?.recebidas === 1, JSON.stringify(whGrupo.j));

const whDm = await chamar("POST", "/monitoramento/webhook", {
  segredo: "segredo-de-teste",
  corpo: {
    event: "messages.upsert",
    data: {
      key: { id: "DM1", remoteJid: CLIENTE, fromMe: false },
      pushName: "Maria Cliente",
      message: { conversation: "Oi, ainda tem lote no Paes?" },
      messageTimestamp: agora,
    },
  },
});
teste(
  "webhook: DM registrada como conversa de cliente (recebidas de grupo segue 0)",
  whDm.j?.recebidas === 0 && whDm.j?.clientesRegistradas === 1,
  JSON.stringify(whDm.j)
);

// ── 3) Lista de conversas: sem permissão × admin ────────────────────────────
const listaSem = await chamar("GET", "/monitoramento/whatsapp/conversas", { usuario: "u-sem" });
teste(
  "lista (sem permissão): grupo aparece, clientes NÃO vêm na resposta",
  listaSem.j?.grupos?.length === 1 && (listaSem.j?.clientes?.length ?? -1) === 0,
  JSON.stringify(listaSem.j)
);
teste(
  "lista (sem permissão): grupo com nome e última mensagem",
  listaSem.j?.grupos?.[0]?.nome === "REALIZA ALENQUER" &&
    listaSem.j?.grupos?.[0]?.ultimaMensagem?.texto === "Q31 L5 vendido"
);
teste(
  "lista (sem permissão): possoResponder = false",
  listaSem.j?.grupos?.[0]?.possoResponder === false
);

const listaAdmin = await chamar("GET", "/monitoramento/whatsapp/conversas", { usuario: "u-admin" });
teste(
  "lista (admin): cliente aparece com nome do pushName",
  listaAdmin.j?.clientes?.length === 1 && listaAdmin.j?.clientes?.[0]?.nome === "Maria Cliente",
  JSON.stringify(listaAdmin.j?.clientes)
);
teste(
  "lista (admin): conexão reportada como conectada (stub)",
  listaAdmin.j?.conexao?.conectado === true,
  JSON.stringify(listaAdmin.j?.conexao)
);

// ── 4) Mensagens do cliente: 403 no servidor sem permissão ──────────────────
const msgsSem = await chamar(
  "GET",
  `/monitoramento/whatsapp/conversas/${encodeURIComponent(CLIENTE)}/mensagens`,
  { usuario: "u-sem" }
);
teste("mensagens do cliente sem permissão = 403 no servidor", msgsSem.status === 403, `=${msgsSem.status}`);
const msgsAdmin = await chamar(
  "GET",
  `/monitoramento/whatsapp/conversas/${encodeURIComponent(CLIENTE)}/mensagens`,
  { usuario: "u-admin" }
);
teste(
  "mensagens do cliente pro admin = 200 com o texto",
  msgsAdmin.status === 200 && msgsAdmin.j?.mensagens?.some((m: any) => m.texto.includes("ainda tem lote")),
  JSON.stringify(msgsAdmin.j)
);

// ── 5) Enviar sem permissão = 403; grupo fora da seleção = 404 ─────────────
const envSem = await chamar("POST", "/monitoramento/whatsapp/enviar", {
  usuario: "u-sem",
  corpo: { jid: GRUPO, texto: "Q31 L5 é meu" },
});
teste("enviar sem permissão de responder = 403", envSem.status === 403, `=${envSem.status}`);
teste("nada foi enviado à Evolution", envios.length === 0);

const envFora = await chamar("POST", "/monitoramento/whatsapp/enviar", {
  usuario: "u-admin",
  corpo: { jid: "120363999999999999@g.us", texto: "oi" },
});
teste("enviar pra grupo fora da seleção = 404", envFora.status === 404, `=${envFora.status}`);

// ── 6) Admin concede permissões ─────────────────────────────────────────────
const perm = await chamar("POST", "/monitoramento/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { verClientes: { "u-corretor": true }, responder: { [GRUPO]: ["u-corretor"] } },
});
teste("permissões salvas pelo admin", perm.j?.ok === true, JSON.stringify(perm.j));

const permLeitura = await chamar("GET", "/monitoramento/whatsapp/permissoes", { usuario: "u-admin" });
teste(
  "leitura das permissões reflete as concessões",
  permLeitura.j?.usuarios?.find((x: any) => x.id === "u-corretor")?.verClientes === true &&
    permLeitura.j?.grupos?.[0]?.responder?.includes("u-corretor"),
  JSON.stringify(permLeitura.j)
);
const permNaoAdmin = await chamar("GET", "/monitoramento/whatsapp/permissoes", { usuario: "u-corretor" });
teste("tela de permissões é só do admin (corretor = 403)", permNaoAdmin.status === 403);

// ── 7) Corretor liberado: vê clientes e responde ────────────────────────────
const listaCorr = await chamar("GET", "/monitoramento/whatsapp/conversas", { usuario: "u-corretor" });
teste(
  "corretor liberado vê o cliente e pode responder no grupo",
  listaCorr.j?.clientes?.length === 1 && listaCorr.j?.grupos?.[0]?.possoResponder === true,
  JSON.stringify(listaCorr.j)
);
const envCorr = await chamar("POST", "/monitoramento/whatsapp/enviar", {
  usuario: "u-corretor",
  corpo: { jid: GRUPO, texto: "Pessoal, o Q31 L5 já foi vendido." },
});
teste("envio do corretor liberado = 200", envCorr.status === 200, JSON.stringify(envCorr.j));
teste(
  "Evolution simulada recebeu o sendText pro grupo certo",
  envios.length === 1 && envios[0].number === GRUPO && String(envios[0].text).includes("Q31 L5"),
  JSON.stringify(envios)
);

// ── 8) Trava do lote vendido (função pura sobre o cadastro) ─────────────────
const devs = [
  {
    data: {
      nome: "PAES DE CARVALHO",
      lotesInfo: {
        "31-5": { status: "vendido", clienteNome: "Cristiane", dataVenda: "2026-12-16" },
        "10-2": { status: "disponivel" },
      },
      mapaPontos: [],
    },
  },
];
const avVendido = avaliarLoteNoCadastro(devs, "Paes de Carvalho", "31", "05");
teste(
  "lote vendido localizado (grafia 05 = 5) com cliente e data",
  avVendido.encontrado && avVendido.status === "vendido" && avVendido.clienteNome === "Cristiane" && avVendido.dataVenda === "2026-12-16",
  JSON.stringify(avVendido)
);
const avLivre = avaliarLoteNoCadastro(devs, "PAES DE CARVALHO", "10", "2");
teste("lote disponível não bloqueia", avLivre.encontrado && avLivre.status === "disponivel");
const avNada = avaliarLoteNoCadastro(devs, "MARARU VILLE", "1", "1");
teste("empreendimento/lote não achado = não bloqueia (encontrado=false)", avNada.encontrado === false);

// Envio SOBRE lote sem cadastro no servidor de teste (sem Supabase):
// a rota não inventa bloqueio — responde loteVerificado=false.
const envLote = await chamar("POST", "/monitoramento/whatsapp/enviar", {
  usuario: "u-corretor",
  corpo: { jid: GRUPO, texto: "Q31 L5 vendido pra Cristiane", lote: { quadra: "31", lote: "5" } },
});
teste(
  "envio sobre lote sem persistência: segue com loteVerificado=false (sem fingir checagem)",
  envLote.status === 200 && envLote.j?.loteVerificado === false,
  JSON.stringify(envLote.j)
);

// ── 9) Modo colar: aplicar a conversa da prévia ─────────────────────────────
const conversaPrevia = `[07:12] Daniel Andrade: Q31 L5 vendido
[07:13] Rafael Sousa: Q10 L2 vendido
[07:15] Daniel Andrade: Q31 L5 vendido de novo
[07:16] Max Igor: Q22 L8 meu
[07:18] João 3.16: aquele da esquina foi embora
[07:20] Daniel Andrade: Q14 L6 vendido`;
const aplicar = await chamar("POST", "/monitoramento/whatsapp/aplicar-colagem", {
  usuario: "u-corretor",
  corpo: { grupoJid: GRUPO, texto: conversaPrevia },
});
teste("aplicar colagem = 200", aplicar.status === 200, JSON.stringify(aplicar.j));
teste(
  "interpretação: 4 marcações, 1 duplicidade, 1 não entendida",
  aplicar.j?.interpretacao?.marcacoes?.length === 4 &&
    aplicar.j?.interpretacao?.duplicidades?.length === 1 &&
    aplicar.j?.interpretacao?.naoEntendidas?.length === 1,
  JSON.stringify(aplicar.j?.interpretacao && {
    m: aplicar.j.interpretacao.marcacoes?.length,
    d: aplicar.j.interpretacao.duplicidades?.length,
    n: aplicar.j.interpretacao.naoEntendidas?.length,
  })
);
teste("aplicar: 6 mensagens novas gravadas", aplicar.j?.novas === 6, `=${aplicar.j?.novas}`);

const aplicar2 = await chamar("POST", "/monitoramento/whatsapp/aplicar-colagem", {
  usuario: "u-corretor",
  corpo: { grupoJid: GRUPO, texto: conversaPrevia },
});
teste(
  "aplicar a MESMA conversa de novo: 0 novas (dedup pelos ids determinísticos)",
  aplicar2.j?.novas === 0 && aplicar2.j?.jaExistiam === 6,
  JSON.stringify(aplicar2.j)
);

const msgsGrupo = await chamar(
  "GET",
  `/monitoramento/whatsapp/conversas/${encodeURIComponent(GRUPO)}/mensagens`,
  { usuario: "u-sem" }
);
teste(
  "histórico do grupo inclui a mensagem do webhook E as da colagem",
  msgsGrupo.j?.mensagens?.length >= 7 &&
    msgsGrupo.j?.mensagens?.some((m: any) => m.texto.includes("Q14 L6")),
  `=${msgsGrupo.j?.mensagens?.length}`
);

// ── 10) Sem login = 401 ─────────────────────────────────────────────────────
const semLogin = await chamar("GET", "/monitoramento/whatsapp/conversas", {});
teste("sem login = 401", semLogin.status === 401, `=${semLogin.status}`);

servidor.close();
stub.close();
console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
