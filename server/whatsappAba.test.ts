// ─────────────────────────────────────────────────────────────────────────────
// Teste da ABA WHATSAPP dedicada (22/12/2026): rotas /whatsapp/* do
// server/monitoramentoWebhook.ts — aceites do admin, visibilidade
// por usuário, responder/editar/apagar (mecanismos do CRM),
// citação, o ramo do webhook pros grupos aceitos fora do Monitor
// e a desconexão. Rodar com:  npx tsx server/whatsappAba.test.ts
// Express local + Evolution SIMULADA (HTTP local) + localUsersService
// de verdade em diretório temporário. Nada toca no banco, no
// WhatsApp real nem nos dados do Rafael.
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aba-whats-"));
process.chdir(tmp);
process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.MONITORAMENTO_USER_ID;

// ── Evolution simulada ──────────────────────────────────────────────────────
const G1 = "120363000000000101@g.us"; // REALIZA ALENQUER
const G2 = "120363000000000102@g.us"; // AGENDA & CADASTROS
const G3 = "120363000000000103@g.us"; // BASE GEO FLORESTAL
const CLIENTE = "5593888888888@s.whatsapp.net";
const envios: any[] = [];
const edicoes: any[] = [];
const apagamentos: any[] = [];
let conectadoStub = true;
const stub = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  const lerCorpo = (fn: (c: any) => void) => {
    let corpo = "";
    req.on("data", (c) => (corpo += c));
    req.on("end", () => fn(JSON.parse(corpo || "{}")));
  };
  if (url.pathname.startsWith("/instance/connectionState/")) {
    return json({
      instance: {
        instanceName: "monitoramento",
        state: conectadoStub ? "open" : "close",
      },
    });
  }
  if (url.pathname === "/instance/fetchInstances") {
    return json([
      {
        instance: {
          instanceName: "monitoramento",
          ownerJid: "5593999999999@s.whatsapp.net",
        },
      },
    ]);
  }
  if (url.pathname.startsWith("/group/fetchAllGroups/")) {
    return json([
      { id: G1, subject: "REALIZA ALENQUER", size: 128 },
      { id: G2, subject: "AGENDA E CADASTROS", size: 57 },
      { id: G3, subject: "BASE GEO FLORESTAL", size: 33 },
    ]);
  }
  if (url.pathname.startsWith("/chat/fetchProfilePictureUrl/")) {
    return json({ erro: "sem foto" }, 404);
  }
  if (url.pathname.startsWith("/message/sendText/")) {
    return lerCorpo((c) => {
      envios.push(c);
      json({ key: { id: `ENV-${envios.length}`, remoteJid: c.number } });
    });
  }
  if (url.pathname.startsWith("/chat/updateMessage/")) {
    return lerCorpo((c) => {
      edicoes.push(c);
      json({ key: { id: c?.key?.id } });
    });
  }
  if (url.pathname.startsWith("/chat/deleteMessageForEveryone/")) {
    return lerCorpo((c) => {
      apagamentos.push(c);
      json({});
    });
  }
  if (url.pathname.startsWith("/instance/logout/")) {
    conectadoStub = false;
    return json({});
  }
  return json({ erro: "rota desconhecida" }, 404);
});
await new Promise<void>((r) => stub.listen(0, r));
const stubPorta = (stub.address() as any).port;
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${stubPorta}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const { localUsersService } = await import("./localUsersService.js");

await localUsersService.create({ id: "u-admin", email: "admin@teste.local", password: "senha-teste", isAdmin: true });
await localUsersService.create({ id: "u-corretor", email: "corretor@teste.local", password: "senha-teste", isAdmin: false });

const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
  "u-corretor": { id: "u-corretor", email: "corretor@teste.local", isAdmin: false },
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
const mensagensDe = (jid: string, usuario = "u-admin") =>
  chamar("GET", `/whatsapp/conversas/${encodeURIComponent(jid)}/mensagens`, { usuario });

// ── 1) Sem login = 401 ──────────────────────────────────────────────────────
const semLogin = await chamar("GET", "/whatsapp/conversas");
teste("sem login = 401", semLogin.status === 401, JSON.stringify(semLogin.j));

// ── 2) Antes de qualquer aceite: nada aparece, 3 pendentes ─────────────────
const lista0 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
teste(
  "admin sem aceite: nenhum grupo aparece na aba",
  lista0.j?.grupos?.length === 0,
  JSON.stringify(lista0.j?.grupos)
);
teste(
  "admin sem aceite: os 3 grupos da instância estão pendentes de aceite",
  lista0.j?.pendentesAceite?.length === 3,
  JSON.stringify(lista0.j?.pendentesAceite)
);

// ── 3) Webhook grava mensagem no G1 (ainda sem seleção do Monitor) ─────────
const agora = Math.floor(Date.now() / 1000);
const wh1 = await chamar("POST", "/monitoramento/webhook", {
  segredo: "segredo-de-teste",
  corpo: {
    event: "messages.upsert",
    data: {
      key: { id: "W1", remoteJid: G1, fromMe: false, participant: "5593777777777@s.whatsapp.net" },
      pushName: "Daniel Andrade",
      message: { conversation: "Q22 L8 vendido" },
      messageTimestamp: agora,
    },
  },
});
teste("webhook: mensagem do G1 recebida", wh1.j?.recebidas === 1, JSON.stringify(wh1.j));

// ── 4) Grupo NÃO aceito: mensagens = 404 até pro admin ──────────────────────
const msg404 = await mensagensDe(G1);
teste(
  "grupo não aceito: mensagens = 404 (nem o admin lê)",
  msg404.status === 404,
  JSON.stringify(msg404.j)
);

// ── 5) Admin aceita o G1 ────────────────────────────────────────────────────
const aceite = await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { gruposAceitos: [G1] },
});
teste("admin aceita o G1", aceite.j?.ok === true, JSON.stringify(aceite.j));

const lista1 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
teste(
  "depois do aceite: G1 aparece com nome da instância e 128 participantes",
  lista1.j?.grupos?.length === 1 &&
    lista1.j.grupos[0].nome === "REALIZA ALENQUER" &&
    lista1.j.grupos[0].participantes === 128,
  JSON.stringify(lista1.j?.grupos)
);
teste(
  "depois do aceite: G2/G3 seguem fora e pendentes = 2",
  lista1.j?.pendentesAceite?.length === 2,
  JSON.stringify(lista1.j?.pendentesAceite)
);
teste(
  "não-lidas: sem 'vistos' conta a mensagem; com visto no futuro zera",
  (lista1.j?.grupos?.[0]?.naoLidas ?? 0) >= 1
);
const listaVistos = await chamar(
  "GET",
  `/whatsapp/conversas?vistos=${encodeURIComponent(JSON.stringify({ [G1]: "2999-01-01T00:00:00.000Z" }))}`,
  { usuario: "u-admin" }
);
teste(
  "não-lidas zeradas com o visto",
  listaVistos.j?.grupos?.[0]?.naoLidas === 0,
  JSON.stringify(listaVistos.j?.grupos?.[0])
);

const msgsAdmin = await mensagensDe(G1);
teste(
  "admin lê as mensagens do grupo aceito",
  msgsAdmin.status === 200 &&
    msgsAdmin.j?.mensagens?.some((m: any) => m.id === "W1" && m.texto === "Q22 L8 vendido"),
  JSON.stringify(msgsAdmin.j)
);

// ── 6) Corretor sem visibilidade: não vê nada, mensagens = 403 ─────────────
const listaCorretor0 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-corretor" });
teste(
  "corretor sem aceite de visibilidade: lista vazia",
  listaCorretor0.j?.grupos?.length === 0 && listaCorretor0.j?.clientes?.length === 0,
  JSON.stringify(listaCorretor0.j)
);
const msg403 = await mensagensDe(G1, "u-corretor");
teste(
  "corretor sem visibilidade: mensagens = 403 NO SERVIDOR",
  msg403.status === 403,
  JSON.stringify(msg403.j)
);

// ── 7) Admin libera a visibilidade do G1 pro corretor ──────────────────────
await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { visibilidade: { "u-corretor": [G1] } },
});
const listaCorretor1 = await chamar("GET", "/whatsapp/conversas", { usuario: "u-corretor" });
teste(
  "com visibilidade: o grupo aparece pro corretor",
  listaCorretor1.j?.grupos?.length === 1,
  JSON.stringify(listaCorretor1.j?.grupos)
);
const msgsCorretor = await mensagensDe(G1, "u-corretor");
teste("com visibilidade: corretor lê as mensagens", msgsCorretor.status === 200);

// ── 8) Ver não é responder: enviar sem permissão = 403 ─────────────────────
const envio403 = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-corretor",
  corpo: { jid: G1, texto: "Boa tarde!" },
});
teste(
  "sem permissão de responder: enviar = 403 e nada chega na Evolution",
  envio403.status === 403 && envios.length === 0,
  JSON.stringify(envio403.j)
);

// ── 9) Admin libera responder; envio passa e fica gravado ──────────────────
await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { responder: { [G1]: ["u-corretor"] } },
});
const envio1 = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-corretor",
  corpo: { jid: G1, texto: "Boa tarde! Vou confirmar e já retorno." },
});
teste(
  "com permissão: envio 200 e a Evolution recebeu pro grupo certo",
  envio1.status === 200 && envios.length === 1 && envios[0].number === G1,
  JSON.stringify(envio1.j)
);
const msgsDepoisEnvio = await mensagensDe(G1, "u-corretor");
teste(
  "a resposta aparece na conversa como minha (deMim)",
  msgsDepoisEnvio.j?.mensagens?.some(
    (m: any) => m.id === "ENV-1" && m.deMim === true && m.texto.includes("Vou confirmar")
  ),
  JSON.stringify(msgsDepoisEnvio.j?.mensagens)
);

// ── 10) Citação (mecanismo do CRM): quoted chega na Evolution ──────────────
const envio2 = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-corretor",
  corpo: { jid: G1, texto: "Confirmado, é esse mesmo.", citadaId: "W1" },
});
teste(
  "citação: envio 200 com citacaoAplicada",
  envio2.status === 200 && envio2.j?.citacaoAplicada === true,
  JSON.stringify(envio2.j)
);
teste(
  "citação: a Evolution recebeu o quoted da mensagem W1",
  envios[1]?.quoted?.key?.id === "W1" && envios[1]?.quoted?.key?.remoteJid === G1,
  JSON.stringify(envios[1])
);
const msgsCitacao = await mensagensDe(G1, "u-corretor");
teste(
  "citação: a bolha gravada carrega o bloco citado (autor + texto)",
  msgsCitacao.j?.mensagens?.some(
    (m: any) => m.id === "ENV-2" && m.citada?.texto === "Q22 L8 vendido"
  ),
  JSON.stringify(msgsCitacao.j?.mensagens)
);

// ── 11) Editar mensagem minha (mecanismo do CRM) ────────────────────────────
const edicao = await chamar("POST", "/whatsapp/editar", {
  usuario: "u-corretor",
  corpo: { jid: G1, mensagemId: "ENV-1", texto: "Boa tarde! Confirmado e reservado." },
});
teste(
  "editar a minha: 200 e a Evolution recebeu updateMessage com a minha key",
  edicao.status === 200 &&
    edicoes.length === 1 &&
    edicoes[0]?.key?.id === "ENV-1" &&
    edicoes[0]?.text?.includes("reservado"),
  JSON.stringify(edicao.j)
);
const msgsEditada = await mensagensDe(G1, "u-corretor");
teste(
  "editar: a conversa mostra o texto novo com o selo de editada",
  msgsEditada.j?.mensagens?.some(
    (m: any) => m.id === "ENV-1" && m.texto.includes("reservado") && m.editada === true
  ),
  JSON.stringify(msgsEditada.j?.mensagens)
);
const edicaoAlheia = await chamar("POST", "/whatsapp/editar", {
  usuario: "u-corretor",
  corpo: { jid: G1, mensagemId: "W1", texto: "mexi na sua" },
});
teste(
  "editar mensagem do outro = 403",
  edicaoAlheia.status === 403 && edicoes.length === 1,
  JSON.stringify(edicaoAlheia.j)
);

// ── 12) Apagar para todos (a linha vira 'apagada', nunca some) ─────────────
const apagar = await chamar("POST", "/whatsapp/apagar", {
  usuario: "u-corretor",
  corpo: { jid: G1, mensagemId: "ENV-2" },
});
teste(
  "apagar a minha: 200 e a Evolution recebeu deleteMessageForEveryone",
  apagar.status === 200 && apagamentos.length === 1 && apagamentos[0]?.id === "ENV-2",
  JSON.stringify(apagar.j)
);
const msgsApagada = await mensagensDe(G1, "u-corretor");
teste(
  "apagar: a linha CONTINUA no histórico como tipoMidia apagada",
  msgsApagada.j?.mensagens?.some(
    (m: any) => m.id === "ENV-2" && m.tipoMidia === "apagada"
  ),
  JSON.stringify(msgsApagada.j?.mensagens)
);
const apagarAlheia = await chamar("POST", "/whatsapp/apagar", {
  usuario: "u-corretor",
  corpo: { jid: G1, mensagemId: "W1" },
});
teste(
  "apagar mensagem do outro = 403",
  apagarAlheia.status === 403 && apagamentos.length === 1,
  JSON.stringify(apagarAlheia.j)
);

// ── 13) Cliente 1:1: visibilidade por usuário também vale ──────────────────
const whDm = await chamar("POST", "/monitoramento/webhook", {
  segredo: "segredo-de-teste",
  corpo: {
    event: "messages.upsert",
    data: {
      key: { id: "DM1", remoteJid: CLIENTE, fromMe: false },
      pushName: "Maria Cliente",
      message: { conversation: "Oi, ainda tem lote?" },
      messageTimestamp: agora,
    },
  },
});
teste("webhook: DM de cliente registrada", whDm.j?.clientesRegistradas === 1, JSON.stringify(whDm.j));
const listaAdminDm = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
teste(
  "admin vê a conversa do cliente",
  listaAdminDm.j?.clientes?.length === 1,
  JSON.stringify(listaAdminDm.j?.clientes)
);
const listaCorretorDm = await chamar("GET", "/whatsapp/conversas", { usuario: "u-corretor" });
teste(
  "corretor NÃO vê o cliente sem visibilidade",
  listaCorretorDm.j?.clientes?.length === 0,
  JSON.stringify(listaCorretorDm.j?.clientes)
);
await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { visibilidade: { "u-corretor": [G1, CLIENTE] } },
});
const msgsCliente = await mensagensDe(CLIENTE, "u-corretor");
teste(
  "com visibilidade: corretor lê a conversa do cliente",
  msgsCliente.status === 200 && msgsCliente.j?.tipo === "cliente",
  JSON.stringify(msgsCliente.j)
);
const envioCliente = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-corretor",
  corpo: { jid: CLIENTE, texto: "Oi!" },
});
teste(
  "corretor NÃO envia pra cliente 1:1 (só o administrador)",
  envioCliente.status === 403,
  JSON.stringify(envioCliente.j)
);

// ── 14) Ramo do webhook: grupo aceito na aba FORA da seleção do Monitor ────
await chamar("POST", "/monitoramento/grupos", {
  usuario: "u-admin",
  corpo: {
    grupos: [{ jid: G1, empreendimento: "PAES DE CARVALHO" }],
    todos: [G1, G2, G3],
    nomes: { [G1]: "REALIZA ALENQUER" },
    empreendimentosConhecidos: ["PAES DE CARVALHO"],
  },
});
await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-admin",
  corpo: { gruposAceitos: [G1, G2] },
});
const wh2 = await chamar("POST", "/monitoramento/webhook", {
  segredo: "segredo-de-teste",
  corpo: {
    event: "messages.upsert",
    data: {
      key: { id: "W2", remoteJid: G2, fromMe: false, participant: "5593777777777@s.whatsapp.net" },
      pushName: "Daniel Andrade",
      message: { conversation: "Reunião amanhã às 9h pra alinhar as visitas" },
      messageTimestamp: agora,
    },
  },
});
teste(
  "grupo aceito na aba e fora do Monitor: mensagem REGISTRADA pra aba",
  wh2.j?.resultados?.[0]?.registradaAbaWhatsapp === true,
  JSON.stringify(wh2.j)
);
const status = await chamar("GET", "/monitoramento/status");
teste(
  "status do Monitor conta as registradas da aba (sem mexer nas recebidas)",
  (status.j?.mensagensRegistradasAbaWhatsapp ?? 0) >= 1,
  JSON.stringify(status.j)
);
const msgsG2 = await mensagensDe(G2);
teste(
  "a conversa do G2 aparece na aba com a mensagem",
  msgsG2.status === 200 &&
    msgsG2.j?.mensagens?.some((m: any) => m.id === "W2"),
  JSON.stringify(msgsG2.j)
);
const revisao = await chamar("GET", "/monitoramento/revisao", { usuario: "u-admin" });
teste(
  "o Monitor NÃO ganhou revisão dessa mensagem (motor não rodou)",
  !(revisao.j?.itens || []).some((i: any) =>
    String(i?.textoOriginal || i?.texto || "").includes("Reunião amanhã")
  ),
  JSON.stringify(revisao.j)
);

// ── 15) Permissões são só do admin ──────────────────────────────────────────
const permLeitura = await chamar("GET", "/whatsapp/permissoes", { usuario: "u-corretor" });
teste("não-admin lendo permissões = 403", permLeitura.status === 403);
const permEscrita = await chamar("POST", "/whatsapp/permissoes", {
  usuario: "u-corretor",
  corpo: { gruposAceitos: [G3] },
});
teste("não-admin salvando permissões = 403", permEscrita.status === 403);
const listaDepois = await chamar("GET", "/whatsapp/conversas", { usuario: "u-admin" });
teste(
  "G3 continua fora da aba (a tentativa do corretor não valeu)",
  !listaDepois.j?.grupos?.some((g: any) => g.jid === G3),
  JSON.stringify(listaDepois.j?.grupos)
);

// ── 16) Desconectar (só admin) e o efeito no envio ──────────────────────────
const descCorretor = await chamar("POST", "/whatsapp/conexao/desconectar", {
  usuario: "u-corretor",
  corpo: {},
});
teste("não-admin desconectando = 403", descCorretor.status === 403);
const desc = await chamar("POST", "/whatsapp/conexao/desconectar", {
  usuario: "u-admin",
  corpo: {},
});
teste(
  "admin desconecta: resposta confirma o número fora do ar",
  desc.status === 200 && desc.j?.conectado === false,
  JSON.stringify(desc.j)
);
const envioSemConexao = await chamar("POST", "/whatsapp/enviar", {
  usuario: "u-admin",
  corpo: { jid: G1, texto: "alguém aí?" },
});
teste(
  "desconectado: enviar = 409 whatsapp_nao_conectado",
  envioSemConexao.status === 409 && envioSemConexao.j?.error === "whatsapp_nao_conectado",
  JSON.stringify(envioSemConexao.j)
);

console.log(`\n${total - falhas}/${total} testes passaram.`);
servidor.close();
stub.close();
process.exit(falhas > 0 ? 1 : 0);
