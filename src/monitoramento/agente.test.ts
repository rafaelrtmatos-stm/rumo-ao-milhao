// ─────────────────────────────────────────────────────────────────────────────
// Testes do AGENTE DOS MAPAS (Fase 1, 23/12/2026): regras do Rafael
// viradas em verificações — grupos só liberados, alertas pra decidir
// (duplicidade sem nome de cliente, divergência, reserva vencendo),
// PDFs travados e o histórico de atualizações.
// Rodar com:  npx tsx src/monitoramento/agente.test.ts
// Não toca em rede, banco nem WhatsApp: só as funções puras.
// ─────────────────────────────────────────────────────────────────────────────

import {
  REGRAS_AGENTE,
  alertaDeConexao,
  alertasDePdfs,
  gruposMonitoradosDoAgente,
  montarAlertasAgente,
  montarHistoricoAtualizacoes,
  ultimoMapaRecebido,
  type ItemPdfAgente,
} from "./agente.js";
import { VINCULO_MULTI } from "./motor.js";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) {
    console.log(`PASS  ${nome}`);
  } else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

// ── Regra 1: o agente só enxerga grupo LIBERADO ─────────────────────────────
{
  const grupos = gruposMonitoradosDoAgente(
    {
      configurada: true,
      vinculos: {
        "111@g.us": "PAES DE CARVALHO",
        "222@g.us": VINCULO_MULTI,
      },
    },
    [{ jid: "111@g.us", nome: "Realiza Alenquer", vinculo: "PAES DE CARVALHO" }],
    [
      { grupoJid: "222@g.us", grupoNome: "Realiza Monte Alegre" },
      // Grupo com marcação mas FORA da seleção: não pode entrar.
      { grupoJid: "999@g.us", grupoNome: "Grupo Qualquer" },
    ]
  );
  ok(grupos.length === 2, "grupos monitorados = só os da seleção liberada");
  ok(
    grupos.every((g) => g.jid !== "999@g.us"),
    "grupo fora da seleção NÃO é monitorado, mesmo com marcação"
  );
  ok(
    grupos.find((g) => g.jid === "111@g.us")?.nome === "Realiza Alenquer",
    "nome resolvido pelo servidor manda"
  );
  ok(
    grupos.find((g) => g.jid === "222@g.us")?.rotuloVinculo.includes("Vários empreendimentos"),
    "vínculo MULTI ganha o rótulo de vários empreendimentos"
  );
  const semNome = gruposMonitoradosDoAgente(
    { configurada: true, vinculos: { "5511998887777@g.us": "MARARU" } },
    [],
    []
  );
  ok(
    semNome[0].nome === "Grupo · final 7777",
    "grupo sem nome resolvido vira 'Grupo · final XXXX', nunca 'Grupo' seco"
  );
  ok(REGRAS_AGENTE.somenteGruposLiberados === true, "regra 1 registrada na configuração");
}

// ── Alertas: duplicidade e divergência ───────────────────────────────────────
const dupDois = {
  id: "dup|paes|15|23|daniel+rafael",
  tipo: "dois_corretores" as const,
  empreendimento: "PAES DE CARVALHO",
  quadra: "15",
  lote: "23",
  lados: [
    { corretorNome: "Daniel Andrade", dataHora: "2026-12-23T13:00:00-03:00", grupoNome: "Realiza Alenquer" },
    { corretorNome: "Rafael Tavares", dataHora: "2026-12-23T13:04:00-03:00", grupoNome: "Realiza Alenquer" },
  ],
  diferencaMin: 4,
};
const dupMapa = {
  id: "mapa|paes|3|10|max",
  tipo: "ja_vendido_no_mapa" as const,
  empreendimento: "CHÁCARA CUMARU",
  quadra: "3",
  lote: "10",
  lados: [
    { corretorNome: "Max Igor", dataHora: "2026-12-23T12:00:00-03:00", grupoNome: "Realiza Monte Alegre" },
  ],
};
{
  const alertas = montarAlertasAgente({
    duplicidades: [dupDois, dupMapa],
    statusDup: () => "pendente",
    reservas: [],
    agoraMs: Date.now(),
    avisoReservaMin: 60,
  });
  ok(alertas.length === 2, "duplicidade pendente e divergência viram alerta");
  const aDup = alertas.find((a) => a.tipo === "duplicidade");
  ok(
    !!aDup &&
      aDup.titulo.includes("Quadra 15, Lote 23") &&
      aDup.detalhe.includes("Daniel Andrade × Rafael Tavares") &&
      aDup.secao === "duplicidades",
    "alerta de duplicidade: corretor × corretor, decisão na seção Duplicidades"
  );
  ok(
    alertas.every((a) => !/cliente/i.test(a.detalhe.replace("nome de cliente", ""))),
    "alerta de duplicidade não carrega nome de cliente"
  );
  const aDiv = alertas.find((a) => a.tipo === "divergencia_mapa");
  ok(
    !!aDiv && aDiv.titulo.includes("Divergência com o mapa oficial"),
    "já vendido no mapa vira alerta de divergência com o mapa oficial"
  );
  const resolvidas = montarAlertasAgente({
    duplicidades: [dupDois],
    statusDup: () => "resolvido",
    reservas: [],
    agoraMs: Date.now(),
    avisoReservaMin: 60,
  });
  ok(resolvidas.length === 0, "duplicidade já decidida some dos alertas");
}

// ── Alertas: reserva só quando vence/vencida ─────────────────────────────────
{
  const agora = new Date("2026-12-23T13:00:00-03:00").getTime();
  const base = {
    empreendimento: "MARARU VILLE 2",
    quadra: "9",
    lote: "12",
    corretorNome: "Rafael Tavares",
    criadaEm: "2026-12-23T10:00:00-03:00",
  };
  const montar = (expiraEm: number) =>
    montarAlertasAgente({
      duplicidades: [],
      statusDup: () => "pendente",
      reservas: [{ ...base, expiraEm }],
      agoraMs: agora,
      avisoReservaMin: 60,
    });
  ok(montar(agora + 30 * 60000)[0]?.tipo === "reserva_vencendo", "reserva a 30 min do prazo (aviso 60) alerta vencendo");
  ok(montar(agora - 60000)[0]?.tipo === "reserva_vencida", "reserva passada do prazo alerta vencida");
  ok(montar(agora + 5 * 3600000).length === 0, "reserva longe do prazo NÃO alerta");
  ok(
    montar(agora - 60000)[0]?.detalhe.includes("NÃO libera o lote sozinha"),
    "reserva vencida: o alerta diz que ela não libera o lote sozinha"
  );
}

// ── Alertas de PDF: só o que travou ──────────────────────────────────────────
const pdfBase: ItemPdfAgente = {
  id: "p1",
  grupoJid: "222@g.us",
  grupoNome: "Realiza Monte Alegre",
  nomeArquivo: "mapa-cumaru.pdf",
  recebidaEm: "2026-12-23T12:47:00-03:00",
  status: "pendente",
  arquivoSalvo: true,
};
{
  const naoIdent = alertasDePdfs([pdfBase]);
  ok(
    naoIdent.length === 1 && naoIdent[0].tipo === "pdf_nao_identificado",
    "PDF salvo sem empreendimento identificado vira alerta (mapa não é marcado)"
  );
  const identificado = alertasDePdfs([{ ...pdfBase, empreendimento: "CHÁCARA CUMARU" }]);
  ok(identificado.length === 0, "PDF identificado aguardando leitura não é alerta");
  const falhou = alertasDePdfs([
    { ...pdfBase, id: "p2", arquivoSalvo: false, erroDownload: "timeout" },
  ]);
  ok(falhou[0]?.tipo === "pdf_falhou", "PDF com erro de download vira alerta de falha");
  const aguardando = alertasDePdfs([{ ...pdfBase, id: "p3", arquivoSalvo: false }]);
  ok(
    aguardando[0]?.tipo === "pdf_aguardando_conexao",
    "PDF legado sem bytes vira alerta de aguardando conexão"
  );
  const processado = alertasDePdfs([
    { ...pdfBase, id: "p4", status: "processado", empreendimento: "CHÁCARA CUMARU" },
  ]);
  ok(processado.length === 0, "PDF processado não é alerta — é histórico");
}

// ── Histórico de atualizações ────────────────────────────────────────────────
{
  const itens: ItemPdfAgente[] = [
    {
      ...pdfBase,
      id: "antigo",
      recebidaEm: "2026-12-22T10:00:00-03:00",
      status: "substituido",
      empreendimento: "CHÁCARA CUMARU",
    },
    {
      ...pdfBase,
      id: "novo",
      recebidaEm: "2026-12-23T12:47:00-03:00",
      status: "processado",
      empreendimento: "CHÁCARA CUMARU",
      atual: true,
      bolinhasAtualizadas: 6,
    },
  ];
  const hist = montarHistoricoAtualizacoes(itens);
  ok(hist[0].id === "novo", "histórico ordena do mais novo pro mais velho");
  ok(
    hist[0].texto.includes("CHÁCARA CUMARU") &&
      hist[0].texto.includes("6 bolinha(s) atualizada(s)"),
    "linha do histórico: empreendimento + quantas bolinhas atualizaram"
  );
  ok(
    hist[1].texto.includes("substituído por um mapa mais novo"),
    "mapa antigo entra como substituído — só o último vale"
  );
  ok(ultimoMapaRecebido(itens)?.id === "novo", "último mapa recebido = o vigente mais recente");
  const semContagem = montarHistoricoAtualizacoes([
    { ...pdfBase, id: "x", status: "processado", empreendimento: "PAES DE CARVALHO", atual: true },
  ]);
  ok(
    !/\d+ bolinha/.test(semContagem[0].texto),
    "sem contagem de bolinhas (antes da Fase 2), a linha NÃO inventa número"
  );
}

// ── Conexão caída ────────────────────────────────────────────────────────────
{
  ok(alertaDeConexao(null) === null, "sem leitura de conexão, sem alerta (nada é fingido)");
  ok(
    alertaDeConexao({ configurada: true, acessivel: true, conectado: true, estado: "open" }) === null,
    "conectado não alerta"
  );
  const caida = alertaDeConexao({
    configurada: true,
    acessivel: true,
    conectado: false,
    estado: "close",
    ultimaConexaoEm: "2026-12-22T22:12:00-03:00",
  });
  ok(
    !!caida && caida.tipo === "conexao_caida" && caida.detalhe.includes("22/12 às 22:12"),
    "conexão caída alerta com a última conexão real"
  );
}

console.log(
  falhas === 0
    ? "\nTodos os testes do agente passaram."
    : `\n${falhas} teste(s) do agente FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
