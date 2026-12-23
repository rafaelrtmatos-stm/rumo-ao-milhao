// ─────────────────────────────────────────────────────────────────────────────
// Testes da Fase 2 do Agente dos Mapas (23/12/2026):
// sessão/pacote de ligação, passagem de bastão, camada de decisão
// do motor e as rotas HTTP do agente. Sem rede externa, sem
// banco, sem Evolution: lojas em memória e relógio injetado.
// Rodar com:  npx tsx server/agenteFase2.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import express from "express";
import {
  criarGestorSessoesAgente,
  criarLojaMemoriaAgente,
  MENSAGEM_SESSAO_ENCERRADA,
} from "./agenteSessao.js";
import {
  decidirAcoesDaMensagem,
  decidirAcaoPdf,
  duracaoReservaHorasDaConfig,
  grupoLiberadoParaAgente,
} from "./agenteMotor.js";
import { documentoInstrucoesAgente } from "./agenteInstrucoes.js";
import {
  createAgenteRouter,
  __definirGestorAgenteParaTeste,
  __gestorMemoriaParaTeste,
} from "./agenteRouter.js";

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

const AGORA = new Date("2026-12-23T15:00:00.000Z");
const relogioFixo = () => new Date(AGORA);

// ── (a) Sessão nova revoga a antiga — e a antiga NÃO age mais ──
{
  const gestor = criarGestorSessoesAgente({
    loja: criarLojaMemoriaAgente(),
    agora: relogioFixo,
  });
  const pacoteA = await gestor.gerarPacote();
  const vA1 = await gestor.validarChave(pacoteA.chave, "conectar");
  teste("(a) chave A válida antes da troca", vA1.ok === true);

  const pacoteB = await gestor.gerarPacote();
  teste("(a) pacotes geram chaves diferentes", pacoteA.chave !== pacoteB.chave);
  teste(
    "(a) a chave crua nunca volta no status",
    JSON.stringify(await gestor.status()).includes(pacoteB.chave) === false
  );

  const vA2 = await gestor.validarChave(pacoteA.chave, "acao");
  teste(
    "(a) chave A vira 'sessao_encerrada' depois do pacote B",
    vA2.ok === false && vA2.motivo === "sessao_encerrada",
    JSON.stringify(vA2)
  );
  teste(
    "(a) mensagem é a da passagem de bastão",
    vA2.ok === false && vA2.mensagem === MENSAGEM_SESSAO_ENCERRADA
  );
  const progressoA = await gestor.registrarProgresso(pacoteA.chave, {
    grupoJid: "g1@g.us",
    ultimaMensagemId: "M1",
  });
  teste(
    "(a) sessão encerrada NÃO registra progresso (não grava mais)",
    progressoA.ok === false && progressoA.motivo === "sessao_encerrada"
  );
  const st = await gestor.status();
  teste(
    "(a) a tentativa da sessão morta ficou no histórico",
    st.tentativasSessaoEncerrada.length >= 2 &&
      st.tentativasSessaoEncerrada.every((t) => t.sessaoId === pacoteA.sessao.id),
    JSON.stringify(st.tentativasSessaoEncerrada)
  );
  teste(
    "(a) a sessão ativa é a B",
    st.sessaoAtiva?.id === pacoteB.sessao.id
  );
  const vB = await gestor.validarChave(pacoteB.chave, "conectar");
  teste("(a) chave B segue válida", vB.ok === true);

  // Revogação pelo admin: a chave morre na hora.
  await gestor.revogarSessao();
  const vB2 = await gestor.validarChave(pacoteB.chave, "conectar");
  teste(
    "(a) revogada pelo admin, a chave B também morre",
    vB2.ok === false && vB2.motivo === "sessao_encerrada"
  );
  const vX = await gestor.validarChave("agente_chave-que-nao-existe", "conectar");
  teste(
    "(a) chave inventada é inválida (não confunde com encerrada)",
    vX.ok === false && vX.motivo !== "sessao_encerrada"
  );
}

// ── (c) Relato de passagem: a sessão nova herda o ponto exato ──
{
  const gestor = criarGestorSessoesAgente({
    loja: criarLojaMemoriaAgente(),
    agora: relogioFixo,
  });
  const pacoteA = await gestor.gerarPacote();
  await gestor.registrarProgresso(pacoteA.chave, {
    grupoJid: "120363111@g.us",
    ultimaMensagemId: "MSG-1042",
    ultimaEm: "2026-12-23T14:58:00.000Z",
    pendencias: ["PDF do Mararu Ville 2ª aguardando identificação do Rafael"],
    ultimaAtualizacao: "2026-12-23T14:58:00.000Z",
  });
  await gestor.registrarProgresso(pacoteA.chave, {
    grupoJid: "120363222@g.us",
    ultimaMensagemId: "MSG-77",
    ultimaEm: "2026-12-23T14:59:00.000Z",
  });
  const pacoteB = await gestor.gerarPacote();
  const relato = pacoteB.relato;
  teste(
    "(c) o pacote novo nasce com o relato da sessão anterior",
    relato.porGrupo["120363111@g.us"]?.ultimaMensagemId === "MSG-1042" &&
      relato.porGrupo["120363222@g.us"]?.ultimaMensagemId === "MSG-77",
    JSON.stringify(relato.porGrupo)
  );
  teste(
    "(c) pendências atravessam a passagem de bastão",
    relato.pendencias.some((p) => p.includes("Mararu Ville"))
  );
  teste(
    "(c) total processado atravessa a passagem",
    relato.totalProcessadas === 2,
    `total=${relato.totalProcessadas}`
  );
  const st = await gestor.status();
  teste(
    "(c) status mostra a mesma última atualização do relato",
    st.relato.ultimaAtualizacao === "2026-12-23T14:58:00.000Z"
  );
}

// ── (b) Grupo NÃO liberado é ignorado por completo ─────────────
{
  const selecao = { configurada: true, jids: new Set(["grupo-liberado@g.us"]) };
  teste(
    "(b) grupo liberado passa",
    grupoLiberadoParaAgente(selecao, "grupo-liberado@g.us") === true
  );
  teste(
    "(b) grupo fora da lista NÃO passa",
    grupoLiberadoParaAgente(selecao, "grupo-qualquer@g.us") === false
  );
  teste(
    "(b) sem seleção configurada, o agente não monitora nada",
    grupoLiberadoParaAgente({ configurada: false, jids: new Set<string>() }, "grupo-liberado@g.us") === false &&
      grupoLiberadoParaAgente(null, "grupo-liberado@g.us") === false
  );
  const acoes = decidirAcoesDaMensagem({
    grupoLiberado: false,
    marcacao: {
      mensagemId: "M1",
      quadra: "1",
      lote: "10",
      chave: "1-10",
      tipo: "venda",
      clienteNome: "Cliente Teste",
      corretorNome: "Corretor Teste",
    },
    duracaoReservaHoras: 4,
    agora: AGORA,
  });
  teste(
    "(b) marcação de grupo não liberado vira UMA ação: ignorar",
    acoes.length === 1 && acoes[0].tipo === "ignorar",
    JSON.stringify(acoes)
  );
}

// ── (d) Duplicidade e divergência: SÓ alerta, bolinha intocada ─
{
  const base = {
    grupoLiberado: true,
    duracaoReservaHoras: 4,
    agora: AGORA,
  };
  const acoesDup = decidirAcoesDaMensagem({
    ...base,
    marcacao: {
      mensagemId: "M-NOVA",
      empreendimento: "Paes de Carvalho",
      quadra: "15",
      lote: "23",
      chave: "15-23",
      tipo: "marcacao",
      clienteNome: "Cliente Novo",
      corretorNome: "Corretor B",
    },
    marcacoesAtivasDoLote: [
      { mensagemId: "M-ANTIGA", clienteNome: "Cliente Antigo", tipo: "marcacao" },
    ],
    statusLoteCadastro: "reservado",
  });
  teste(
    "(d) duplicidade gera SOMENTE o alerta (nenhuma ação de aplicar)",
    acoesDup.length === 1 &&
      acoesDup[0].tipo === "alerta" &&
      (acoesDup[0] as any).alerta === "duplicidade",
    JSON.stringify(acoesDup)
  );
  teste(
    "(d) o alerta de duplicidade NÃO carrega nome de cliente",
    acoesDup[0].tipo === "alerta" &&
      !(acoesDup[0] as any).resumo.includes("Cliente Novo") &&
      !(acoesDup[0] as any).resumo.includes("Cliente Antigo")
  );

  const acoesDiv = decidirAcoesDaMensagem({
    ...base,
    marcacao: {
      mensagemId: "M2",
      quadra: "3",
      lote: "10",
      chave: "3-10",
      tipo: "marcacao",
      clienteNome: "Alguém",
      corretorNome: "Corretor A",
    },
    statusLoteCadastro: "vendido",
  });
  teste(
    "(d) lote já vendido no mapa + marcação nova = só alerta de divergência",
    acoesDiv.length === 1 &&
      acoesDiv[0].tipo === "alerta" &&
      (acoesDiv[0] as any).alerta === "divergencia_mapa",
    JSON.stringify(acoesDiv)
  );

  // Caminho normal segue aplicando sozinho.
  const acoesVenda = decidirAcoesDaMensagem({
    ...base,
    marcacao: {
      mensagemId: "M3",
      quadra: "1",
      lote: "5",
      chave: "1-5",
      tipo: "venda",
      clienteNome: "Comprador",
      corretorNome: "Corretor A",
    },
    statusLoteCadastro: "disponivel",
  });
  teste(
    "(d) venda normal aplica sozinha (bolinha vermelha)",
    acoesVenda.length === 1 && acoesVenda[0].tipo === "aplicar_vendido"
  );
  const acoesReserva = decidirAcoesDaMensagem({
    ...base,
    marcacao: {
      mensagemId: "M4",
      quadra: "2",
      lote: "7",
      chave: "2-7",
      tipo: "marcacao",
      clienteNome: "Interessado",
      corretorNome: "Corretor A",
    },
    statusLoteCadastro: "disponivel",
  });
  teste(
    "(d) reserva aplica com o prazo configurado correndo (4h)",
    acoesReserva.length === 1 &&
      acoesReserva[0].tipo === "aplicar_reserva" &&
      (acoesReserva[0] as any).expiraEm ===
        new Date(AGORA.getTime() + 4 * 3600_000).toISOString(),
    JSON.stringify(acoesReserva)
  );
  // Mesmo cliente marcando de novo (reenvio) NÃO é duplicidade.
  const acoesMesmoCliente = decidirAcoesDaMensagem({
    ...base,
    marcacao: {
      mensagemId: "M5",
      quadra: "2",
      lote: "7",
      chave: "2-7",
      tipo: "marcacao",
      clienteNome: "Interessado",
      corretorNome: "Corretor A",
    },
    marcacoesAtivasDoLote: [
      { mensagemId: "M4", clienteNome: "Interessado", tipo: "marcacao" },
    ],
    statusLoteCadastro: "reservado",
  });
  teste(
    "(d) mesmo cliente repetindo NÃO vira duplicidade",
    acoesMesmoCliente.length === 1 && acoesMesmoCliente[0].tipo === "aplicar_reserva"
  );

  // Apagada, liberação, revisão e PDF.
  const acoesApagada = decidirAcoesDaMensagem({
    ...base,
    apagadaQueEraMarcacao: true,
  });
  teste(
    "(d) mensagem apagada desfaz a marcação e vai pra Revisão",
    acoesApagada.length === 1 &&
      acoesApagada[0].tipo === "desfazer_marcacao" &&
      (acoesApagada[0] as any).irParaRevisao === true
  );
  const acoesLiberacao = decidirAcoesDaMensagem({
    ...base,
    liberacao: { chave: "9-9" },
  });
  teste(
    "(d) liberação na conversa volta o lote pra disponível",
    acoesLiberacao.length === 1 && acoesLiberacao[0].tipo === "aplicar_liberacao"
  );
  const acoesRevisao = decidirAcoesDaMensagem({
    ...base,
    revisao: { motivo: "multi_sem_empreendimento" },
  });
  teste(
    "(d) MULTI sem nomear vai pra Revisão, mapa intocado",
    acoesRevisao.length === 1 && acoesRevisao[0].tipo === "revisao"
  );
  const acaoPdfOk = decidirAcaoPdf({
    empreendimentoIdentificado: "Chácara Cumaru",
    nomeArquivo: "mapa-cumaru.pdf",
  });
  teste(
    "(d) PDF identificado atualiza as bolinhas",
    acaoPdfOk.length === 1 && acaoPdfOk[0].tipo === "atualizar_bolinhas"
  );
  const acaoPdfNao = decidirAcaoPdf({
    empreendimentoIdentificado: null,
    nomeArquivo: "foto-mapa.jpg",
  });
  teste(
    "(d) PDF não identificado SÓ alerta (não marca nada)",
    acaoPdfNao.length === 1 &&
      acaoPdfNao[0].tipo === "alerta" &&
      (acaoPdfNao[0] as any).alerta === "pdf_nao_identificado"
  );
  teste(
    "duração da reserva: config 4/8/24h em horas; dias multiplica por 24",
    duracaoReservaHorasDaConfig({ reservaValidade: { modo: "horas", valor: 8 } }) === 8 &&
      duracaoReservaHorasDaConfig({ reservaValidade: { modo: "dias", valor: 2 } }) === 48
  );
}

// ── Instruções: completas e SEM segredo ────────────────────────
{
  const doc = documentoInstrucoesAgente();
  teste(
    "instruções explicam os mapas (mapa oficial intocável, bolinha é camada)",
    doc.includes("INTOCÁVEL") && doc.includes("camada separada")
  );
  teste(
    "instruções trazem a passagem de bastão e o relato",
    doc.includes("RELATO DE PASSAGEM") && doc.includes(MENSAGEM_SESSAO_ENCERRADA)
  );
  teste(
    "instruções NÃO carregam chave/token algum",
    !/agente_[A-Za-z0-9_-]{20,}/.test(doc) &&
      !/eyJ[A-Za-z0-9_-]{20,}/.test(doc) &&
      !/sb_(secret|publishable)_[A-Za-z0-9_-]+/.test(doc)
  );
}

// ── HTTP: rotas do agente (admin × sessão × usuário comum) ─────
{
  __definirGestorAgenteParaTeste(__gestorMemoriaParaTeste());
  const app = express();
  app.use(express.json());
  const resolver = (req: any) => {
    const papel = req.headers["x-papel-teste"];
    if (papel === "admin") return { id: "admin-1", isAdmin: true };
    if (papel === "comum") return { id: "user-2", isAdmin: false };
    return null;
  };
  app.use("/api", createAgenteRouter(resolver as any));
  const servidor = app.listen(0);
  const porta = (servidor.address() as any).port;
  const base = `http://127.0.0.1:${porta}/api/monitoramento/agente`;
  try {
    const semLogin = await fetch(`${base}/pacote`, { method: "POST", body: "{}" });
    teste("HTTP pacote sem login = 401", semLogin.status === 401);
    const comum = await fetch(`${base}/pacote`, {
      method: "POST",
      headers: { "x-papel-teste": "comum", "content-type": "application/json" },
      body: "{}",
    });
    teste("HTTP pacote com usuário comum = 403 (admin-only no servidor)", comum.status === 403);

    const rPacote = await fetch(`${base}/pacote`, {
      method: "POST",
      headers: { "x-papel-teste": "admin", "content-type": "application/json" },
      body: "{}",
    });
    const pacote = await rPacote.json();
    teste(
      "HTTP admin gera o pacote (chave uma vez + instruções)",
      rPacote.status === 200 && typeof pacote.chave === "string" && pacote.chave.startsWith("agente_") && pacote.instrucoes.includes("AGENTE DOS MAPAS")
    );

    const rSessao = await fetch(`${base}/sessao`, { headers: { "x-papel-teste": "admin" } });
    const sessaoJson = await rSessao.json();
    teste(
      "HTTP status da sessão NÃO vaza hash nem chave",
      rSessao.status === 200 &&
        !JSON.stringify(sessaoJson).includes("hashChave") &&
        !JSON.stringify(sessaoJson).includes(pacote.chave) &&
        !!sessaoJson.sessaoAtiva
    );

    const rConectar = await fetch(`${base}/conectar`, {
      method: "POST",
      headers: { "x-agente-chave": pacote.chave, "content-type": "application/json" },
      body: "{}",
    });
    const conectarJson = await rConectar.json();
    teste(
      "HTTP conectar com a chave devolve relato + instruções",
      rConectar.status === 200 && !!conectarJson.relato && typeof conectarJson.instrucoes === "string"
    );

    // Progresso com a sessão viva; depois a passagem de bastão.
    const rProgresso = await fetch(`${base}/acao`, {
      method: "POST",
      headers: { "x-agente-chave": pacote.chave, "content-type": "application/json" },
      body: JSON.stringify({
        progresso: { grupoJid: "g@g.us", ultimaMensagemId: "M-1", ultimaEm: AGORA.toISOString() },
      }),
    });
    teste("HTTP progresso da sessão ativa = 200", rProgresso.status === 200);

    const rPacote2 = await fetch(`${base}/pacote`, {
      method: "POST",
      headers: { "x-papel-teste": "admin", "content-type": "application/json" },
      body: "{}",
    });
    const pacote2 = await rPacote2.json();
    const rAcaoVelha = await fetch(`${base}/acao`, {
      method: "POST",
      headers: { "x-agente-chave": pacote.chave, "content-type": "application/json" },
      body: JSON.stringify({ progresso: { grupoJid: "g@g.us", ultimaMensagemId: "M-2" } }),
    });
    const acaoVelhaJson = await rAcaoVelha.json();
    teste(
      "HTTP sessão antiga agindo depois da troca = 401 'sessão encerrada — outro agente assumiu'",
      rAcaoVelha.status === 401 && acaoVelhaJson.error === MENSAGEM_SESSAO_ENCERRADA,
      JSON.stringify(acaoVelhaJson)
    );
    const rConectar2 = await fetch(`${base}/conectar`, {
      method: "POST",
      headers: { "x-agente-chave": pacote2.chave, "content-type": "application/json" },
      body: "{}",
    });
    const conectar2Json = await rConectar2.json();
    teste(
      "HTTP sessão nova herda o relato (grupo g@g.us até M-1)",
      rConectar2.status === 200 &&
        conectar2Json.relato?.porGrupo?.["g@g.us"]?.ultimaMensagemId === "M-1",
      JSON.stringify(conectar2Json.relato)
    );
    const rDecisao = await fetch(`${base}/acao`, {
      method: "POST",
      headers: { "x-agente-chave": pacote2.chave, "content-type": "application/json" },
      body: JSON.stringify({
        contextoMarcacao: {
          grupoLiberado: true,
          duracaoReservaHoras: 4,
          marcacao: {
            mensagemId: "M-9",
            quadra: "1",
            lote: "1",
            chave: "1-1",
            tipo: "venda",
            clienteNome: "X",
            corretorNome: "Y",
          },
          statusLoteCadastro: "disponivel",
        },
      }),
    });
    const decisaoJson = await rDecisao.json();
    teste(
      "HTTP decisão do motor via sessão ativa (venda aplica)",
      rDecisao.status === 200 && decisaoJson.decisoes?.[0]?.tipo === "aplicar_vendido",
      JSON.stringify(decisaoJson)
    );
  } finally {
    servidor.close();
    __definirGestorAgenteParaTeste(null);
  }
}

console.log(`\n${total - falhas}/${total} testes passaram.`);
if (falhas > 0) process.exit(1);
