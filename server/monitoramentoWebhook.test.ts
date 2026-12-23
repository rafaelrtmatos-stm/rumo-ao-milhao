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

  // 8) Mensagem apagada (protocolMessage REVOKE): aplicada na
  // original (selo + reconciliação) — comportamento corrigido em
  // 23/12/2026; antes o evento era só "ignorado" e a original
  // seguia contando.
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
    // CORREÇÃO 23/12/2026: o REVOKE deixou de ser "ignorado" — ele
    // é APLICADO na mensagem original (selo de apagada + marcação
    // desfeita/sinalizada; cobertura completa na suíte
    // rodada-apagada-lotes-preload-23dez). Aqui, sem banco, vale o
    // caminho da memória: alvo localizado e selo aplicado.
    "mensagem apagada (REVOKE) é aplicada na original (selo), sem gerar marcação",
    revogada.resultados?.[0]?.revogada?.alvo === "MSG-TESTE-1" &&
      revogada.resultados?.[0]?.revogada?.aplicada === true &&
      !revogada.resultados?.[0]?.marcacao,
    JSON.stringify(revogada.resultados)
  );

  // ── Rodada 22/12/2026: conexão no sistema + seleção de grupos ──
  // Sem Supabase no ambiente de teste: a persistência fica desligada
  // de propósito (a seleção vale em memória) e a Evolution não está
  // configurada — os estados têm que ser os honestos.
  delete process.env.EVOLUTION_API_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.VITE_SUPABASE_URL;
  delete process.env.SUPABASE_URL;

  // 9) Rotas de admin SEM resolvedor ligado → 503
  const semResolvedor = await fetch(`${base}/conexao`);
  teste("conexao sem resolvedor de usuário responde 503", semResolvedor.status === 503, `veio ${semResolvedor.status}`);

  // Segundo app, COM resolvedor: header x-teste-user decide a identidade.
  const app2 = express();
  app2.use(express.json());
  app2.use(
    "/api",
    createMonitoramentoRouter((req: any) => {
      const quem = req.headers["x-teste-user"];
      if (quem === "admin") return { id: "u-admin", email: "admin@teste", isAdmin: true };
      if (quem === "comum") return { id: "u-comum", email: "comum@teste", isAdmin: false };
      return null;
    })
  );
  const server2 = app2.listen(0);
  const base2 = `http://127.0.0.1:${(server2.address() as any).port}/api/monitoramento`;

  // 10) Sem login → 401; logado não-admin → 403; admin → 200 honesto
  const anon = await fetch(`${base2}/conexao`);
  teste("conexao sem login responde 401", anon.status === 401, `veio ${anon.status}`);
  const comum = await fetch(`${base2}/conexao`, { headers: { "x-teste-user": "comum" } });
  teste("conexao de não-admin responde 403", comum.status === 403, `veio ${comum.status}`);
  const conexaoAdmin = await (await fetch(`${base2}/conexao`, { headers: { "x-teste-user": "admin" } })).json();
  teste(
    "conexao do admin sem Evolution configurada diz configurada=false",
    conexaoAdmin.configurada === false && conexaoAdmin.conectado === false,
    JSON.stringify(conexaoAdmin)
  );
  const gruposAdmin = await (await fetch(`${base2}/grupos`, { headers: { "x-teste-user": "admin" } })).json();
  teste(
    "grupos do admin sem Evolution vem vazios e honestos",
    gruposAdmin.configurada === false && Array.isArray(gruposAdmin.grupos) && gruposAdmin.grupos.length === 0,
    JSON.stringify(gruposAdmin)
  );

  // 11) Admin salva a seleção (só o grupo ...111) → webhook filtra
  const salvou = await (
    await fetch(`${base2}/grupos`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-teste-user": "admin" },
      body: JSON.stringify({
        grupos: [{ jid: "120363111111111111@g.us", empreendimento: "PAES DE CARVALHO" }],
        todos: ["120363111111111111@g.us", "120363000000000000@g.us"],
      }),
    })
  ).json();
  teste(
    "salvar seleção responde ok com 1 grupo (persistido=false sem banco no teste)",
    salvou.ok === true && salvou.totalSelecionados === 1 && salvou.persistido === false,
    JSON.stringify(salvou)
  );

  const foraDaSelecao = await (
    await fetch(`${base2}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        data: {
          key: { id: "MSG-FORA-1", remoteJid: "120363000000000000@g.us", fromMe: false, participant: "5593999999999@s.whatsapp.net" },
          pushName: "Daniel Andrade",
          message: { conversation: "Q20 L10 reservado para Maria" },
          messageTimestamp: Math.floor(Date.now() / 1000),
        },
      }),
    })
  ).json();
  teste(
    "grupo fora da seleção é ignorado pelo webhook",
    foraDaSelecao.resultados?.[0]?.ignorada === "grupo_nao_selecionado",
    JSON.stringify(foraDaSelecao.resultados)
  );

  const dentroDaSelecao = await (
    await fetch(`${base2}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        data: {
          key: { id: "MSG-DENTRO-1", remoteJid: "120363111111111111@g.us", fromMe: false, participant: "5593999999999@s.whatsapp.net" },
          pushName: "Daniel Andrade",
          message: { conversation: "Q20 L10 reservado para Maria" },
          messageTimestamp: Math.floor(Date.now() / 1000),
        },
      }),
    })
  ).json();
  teste(
    "grupo da seleção segue processado normalmente",
    dentroDaSelecao.resultados?.[0]?.marcacao?.quadra === "20" && dentroDaSelecao.resultados?.[0]?.marcacao?.lote === "10",
    JSON.stringify(dentroDaSelecao.resultados)
  );

  // 12) Status reflete a seleção salva
  const status2 = await (await fetch(`${base2}/status`)).json();
  teste(
    "status mostra selecaoGruposConfigurada=true e 1 grupo",
    status2.selecaoGruposConfigurada === true && status2.gruposSelecionados === 1,
    JSON.stringify(status2)
  );

  // 13) PDF de grupo SELECIONADO entra na fila (sem Evolution no
  // teste, o arquivo não baixa — mas enfileira com o motivo honesto)
  const pdfSelecionado = await (
    await fetch(`${base2}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        data: {
          key: { id: "MSG-PDF-1", remoteJid: "120363111111111111@g.us", fromMe: false, participant: "5593999999999@s.whatsapp.net" },
          pushName: "Daniel Andrade",
          message: {
            documentMessage: {
              caption: "",
              fileName: "mapa-paes-atualizado.pdf",
              mimetype: "application/pdf",
            },
          },
          messageTimestamp: Math.floor(Date.now() / 1000),
        },
      }),
    })
  ).json();
  teste(
    "PDF de grupo selecionado entra na fila (arquivoSalvo=false sem Evolution no teste)",
    pdfSelecionado.resultados?.[0]?.pdf?.enfileirado === true &&
      pdfSelecionado.resultados?.[0]?.pdf?.arquivoSalvo === false &&
      pdfSelecionado.resultados?.[0]?.pdf?.nomeArquivo === "mapa-paes-atualizado.pdf",
    JSON.stringify(pdfSelecionado.resultados)
  );

  // 14) PDF de grupo FORA da seleção é ignorado, igual ao texto
  const pdfFora = await (
    await fetch(`${base2}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
      body: JSON.stringify({
        event: "messages.upsert",
        data: {
          key: { id: "MSG-PDF-2", remoteJid: "120363000000000000@g.us", fromMe: false, participant: "5593999999999@s.whatsapp.net" },
          pushName: "Daniel Andrade",
          message: {
            documentMessage: { caption: "", fileName: "mapa-outro.pdf", mimetype: "application/pdf" },
          },
          messageTimestamp: Math.floor(Date.now() / 1000),
        },
      }),
    })
  ).json();
  teste(
    "PDF de grupo fora da seleção é ignorado",
    pdfFora.resultados?.[0]?.ignorada === "grupo_nao_selecionado" && !pdfFora.resultados?.[0]?.pdf,
    JSON.stringify(pdfFora.resultados)
  );

  // 15) Fila de PDFs sem persistência no teste → estado honesto
  const fila = await (await fetch(`${base2}/pdfs`, { headers: { "x-teste-user": "admin" } })).json();
  teste(
    "fila de PDFs sem persistência configurada responde configurada=false e vazia",
    fila.configurada === false && Array.isArray(fila.itens) && fila.itens.length === 0,
    JSON.stringify(fila)
  );

  // 16) GRUPO MULTI (22/12/2026): admin salva a seleção com o grupo
  // geral ...222 vinculado como "__MULTI__" + a lista de nomes
  const salvouMulti = await (
    await fetch(`${base2}/grupos`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-teste-user": "admin" },
      body: JSON.stringify({
        grupos: [
          { jid: "120363111111111111@g.us", empreendimento: "PAES DE CARVALHO" },
          { jid: "120363222222222222@g.us", empreendimento: "__MULTI__" },
        ],
        todos: ["120363111111111111@g.us", "120363222222222222@g.us"],
        empreendimentosConhecidos: ["PAES DE CARVALHO", "JARDIM CIPOAL", "MARARU VILLE 2"],
      }),
    })
  ).json();
  teste(
    "seleção com grupo multi (__MULTI__) salva com 2 grupos",
    salvouMulti.ok === true && salvouMulti.totalSelecionados === 2,
    JSON.stringify(salvouMulti)
  );

  const eventoMulti = (id: string, texto: string) => ({
    event: "messages.upsert",
    data: {
      key: { id, remoteJid: "120363222222222222@g.us", fromMe: false, participant: "5593999999999@s.whatsapp.net" },
      pushName: "Daniel Andrade",
      message: { conversation: texto },
      messageTimestamp: Math.floor(Date.now() / 1000),
    },
  });
  const postWebhook2 = async (corpo: unknown) =>
    (
      await fetch(`${base2}/webhook`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-monitoramento-secret": "segredo-de-teste" },
        body: JSON.stringify(corpo),
      })
    ).json();

  // 17) MULTI (k): mensagem nomeando o empreendimento marca nele
  const multiComNome = await postWebhook2(
    eventoMulti("MSG-MULTI-1", "Paes de Carvalho Q16 L06 vendido para Cristiane")
  );
  teste(
    "grupo multi: mensagem com o nome marca no empreendimento identificado",
    multiComNome.resultados?.[0]?.marcacao?.quadra === "16" &&
      multiComNome.resultados?.[0]?.marcacao?.empreendimento === "PAES DE CARVALHO",
    JSON.stringify(multiComNome.resultados)
  );

  // 18) MULTI (l): mensagem com lote e SEM nome → nada marcado + revisão
  const multiSemNome = await postWebhook2(eventoMulti("MSG-MULTI-2", "Q10 L05 vendido para Alguem"));
  teste(
    "grupo multi: sem o nome, nada marca e a mensagem cai na revisão",
    multiSemNome.resultados?.[0]?.marcacao === null &&
      multiSemNome.resultados?.[0]?.revisao?.motivo === "sem_empreendimento_identificado",
    JSON.stringify(multiSemNome.resultados)
  );

  // 19) A área de revisão (GET, admin) lista o item com texto/remetente
  const revisao = await (
    await fetch(`${base2}/revisao`, { headers: { "x-teste-user": "admin" } })
  ).json();
  teste(
    "GET /revisao lista a mensagem sem empreendimento (texto e remetente)",
    Array.isArray(revisao.itens) &&
      revisao.itens.some(
        (i: any) =>
          i.mensagemId === "MSG-MULTI-2" &&
          i.texto === "Q10 L05 vendido para Alguem" &&
          i.remetenteNome === "Daniel Andrade" &&
          i.motivo === "sem_empreendimento_identificado"
      ),
    JSON.stringify(revisao)
  );

  // 20) ÚNICO (m): o grupo de um empreendimento só segue SEM precisar
  // do nome na mensagem (comportamento de sempre)
  const unicoSemNome = await postWebhook2({
    event: "messages.upsert",
    data: {
      key: { id: "MSG-UNICO-1", remoteJid: "120363111111111111@g.us", fromMe: false, participant: "5593999999999@s.whatsapp.net" },
      pushName: "Daniel Andrade",
      message: { conversation: "Q15 L06 reservado para Ze" },
      messageTimestamp: Math.floor(Date.now() / 1000),
    },
  });
  teste(
    "grupo único: sem nome na mensagem, marca como sempre",
    unicoSemNome.resultados?.[0]?.marcacao?.quadra === "15" &&
      unicoSemNome.resultados?.[0]?.marcacao?.lote === "06",
    JSON.stringify(unicoSemNome.resultados)
  );

  server2.close();
  server.close();
  console.log(`\n${total - falhas}/${total} testes do webhook passaram.`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
