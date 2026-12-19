// ─────────────────────────────────────────────────────────────────────────────
// Teste de fumaça do webhook do Monitoramento (sem Evolution de verdade).
// Rodar com:  npx tsx server/monitoramentoWebhook.test.ts
// Sobe um Express local em porta aleatória e manda eventos simulados no
// formato da Evolution API (messages.upsert). Não toca em rede externa,
// banco nem WhatsApp.
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import { createMonitoramentoRouter } from "./monitoramentoWebhook.js";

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

const eventoMarcacao = {
  event: "messages.upsert",
  instance: "rumo-monitoramento",
  data: {
    key: {
      id: "MSG-TESTE-1",
      remoteJid: "120363000000000000@g.us",
      fromMe: false,
      participant: "5593999999999@s.whatsapp.net",
    },
    pushName: "Daniel Andrade",
    message: { conversation: "Q16 L06 reservado para Cristiane" },
    messageTimestamp: Math.floor(new Date(2026, 11, 15, 10, 0).getTime() / 1000),
  },
};

async function main() {
  delete process.env.MONITORAMENTO_WEBHOOK_SECRET;
  delete process.env.EVOLUTION_API_URL;

  const app = express();
  app.use(express.json());
  app.use("/api", createMonitoramentoRouter());
  const server = app.listen(0);
  const porta = (server.address() as any).port;
  const base = `http://127.0.0.1:${porta}/api/monitoramento`;

  // 1) Status sem nada configurado → aguardando conexão
  const status = await (await fetch(`${base}/status`)).json();
  teste("status responde aguardando_conexao", status.estado === "aguardando_conexao", JSON.stringify(status));
  teste("status diz conectado=false", status.conectado === false);

  // 2) Webhook sem segredo configurado → 503
  const semSegredo = await fetch(`${base}/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(eventoMarcacao),
  });
  teste("webhook sem MONITORAMENTO_WEBHOOK_SECRET responde 503", semSegredo.status === 503, `veio ${semSegredo.status}`);

  // 3) Segredo errado → 401
  process.env.MONITORAMENTO_WEBHOOK_SECRET = "segredo-de-teste";
  const errado = await fetch(`${base}/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-monitoramento-secret": "errado" },
    body: JSON.stringify(eventoMarcacao),
  });
  teste("webhook com segredo errado responde 401", errado.status === 401, `veio ${errado.status}`);

  // 4) Segredo certo + marcação → 200 com a marcação extraída
  const certo = await fetch(`${base}/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
    body: JSON.stringify(eventoMarcacao),
  });
  const corpo = await certo.json();
  teste("webhook com segredo certo responde 200", certo.status === 200, `veio ${certo.status}`);
  teste(
    "marcação extraída do evento (Q16 L06 / Cristiane)",
    corpo.resultados?.[0]?.marcacao?.quadra === "16" &&
      corpo.resultados?.[0]?.marcacao?.lote === "06" &&
      corpo.resultados?.[0]?.marcacao?.cliente === "Cristiane",
    JSON.stringify(corpo.resultados)
  );

  // 5) Mesmo evento de novo → ignorado como duplicado
  const repetido = await (
    await fetch(`${base}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify(eventoMarcacao),
    })
  ).json();
  teste(
    "mesmo ID de mensagem não é processado 2x",
    repetido.resultados?.[0]?.ignorada === "duplicada",
    JSON.stringify(repetido.resultados)
  );

  // 6) Mensagem direta (não é grupo) é ignorada
  const dm = await (
    await fetch(`${base}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        data: {
          key: { id: "MSG-DM-1", remoteJid: "5593999999999@s.whatsapp.net", fromMe: false },
          pushName: "Alguém",
          message: { conversation: "Q15 L06 reservado para Ze" },
          messageTimestamp: Math.floor(Date.now() / 1000),
        },
      }),
    })
  ).json();
  teste("mensagem direta (fora de grupo) é ignorada", dm.recebidas === 0, JSON.stringify(dm));

  // 7) Resposta citando a mensagem da venda NÃO cria 2ª marcação
  const citacao = await (
    await fetch(`${base}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "rumo-monitoramento",
        data: {
          key: {
            id: "MSG-TESTE-2",
            remoteJid: "120363000000000000@g.us",
            fromMe: false,
            participant: "5593888888888@s.whatsapp.net",
          },
          pushName: "Rafael Tavares",
          message: {
            extendedTextMessage: {
              text: "Q16 L06 reservado para Cristiane",
              contextInfo: { stanzaId: "MSG-TESTE-1" },
            },
          },
          messageTimestamp: Math.floor(new Date(2026, 11, 15, 10, 5).getTime() / 1000),
        },
      }),
    })
  ).json();
  teste(
    "resposta citando a venda original não cria 2ª marcação",
    citacao.resultados?.[0]?.marcacao === null,
    JSON.stringify(citacao.resultados)
  );

  // 8) Mensagem apagada (protocolMessage REVOKE) é ignorada
  const revogada = await (
    await fetch(`${base}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "rumo-monitoramento",
        data: {
          key: {
            id: "MSG-REVOKE-1",
            remoteJid: "120363000000000000@g.us",
            fromMe: false,
            participant: "5593999999999@s.whatsapp.net",
          },
          pushName: "Daniel Andrade",
          message: {
            protocolMessage: {
              type: "REVOKE",
              key: {
                id: "MSG-TESTE-1",
                remoteJid: "120363000000000000@g.us",
                participant: "5593999999999@s.whatsapp.net",
              },
            },
          },
          messageTimestamp: Math.floor(new Date(2026, 11, 15, 10, 10).getTime() / 1000),
        },
      }),
    })
  ).json();
  teste(
    "mensagem apagada (REVOKE) é ignorada",
    revogada.resultados?.[0]?.ignorada === "apagada",
    JSON.stringify(revogada.resultados)
  );

  server.close();
  console.log(`\n${total - falhas}/${total} testes do webhook passaram.`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
