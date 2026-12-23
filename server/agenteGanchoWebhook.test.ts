// ─────────────────────────────────────────────────────────────────────────────
// Testes do GANCHO AO VIVO do Agente no webhook (Fase 2, 23/12/2026):
// a camada de decisão (agenteMotor.ts) chamada sobre as saídas do
// pipeline — montarDecisoesAgenteAoVivo (pura) e
// registrarDecisoesAgenteAoVivo (com a trava de nunca lançar).
// Sem rede, sem banco: sem Supabase configurado, a busca do status
// do lote no cadastro é pulada e a decisão segue sem ele.
// Rodar com:  npx tsx server/agenteGanchoWebhook.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  montarDecisoesAgenteAoVivo,
  registrarDecisoesAgenteAoVivo,
  type SaidasPipelineAgente,
} from "./monitoramentoWebhook.js";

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

const GRUPO = "120363000000000001@g.us";
const selecaoLiberada = {
  configurada: true,
  jids: new Set([GRUPO]),
};
const agora = new Date(2026, 11, 23, 12, 0, 0);

function base(extra: Partial<SaidasPipelineAgente>): SaidasPipelineAgente {
  return {
    grupoJid: GRUPO,
    mensagemId: "MSG-1",
    selecao: selecaoLiberada,
    agora,
    ...extra,
  };
}

const marcacaoVenda: NonNullable<SaidasPipelineAgente["marcacao"]> = {
  mensagemId: "MSG-1",
  empreendimento: "MARARU VILLE 2",
  quadra: "16",
  lote: "6",
  chave: "16-6",
  tipo: "venda",
  clienteNome: "Cristiane",
  corretorNome: "Daniel Andrade",
};

async function main() {
  // 1) Grupo FORA da seleção liberada: o agente nem lê — e nem o
  // PDF gera decisão.
  {
    const d = montarDecisoesAgenteAoVivo(
      base({
        selecao: { configurada: true, jids: new Set(["outro@g.us"]) },
        marcacao: marcacaoVenda,
        pdf: { empreendimentoIdentificado: "MARARU VILLE 2", nomeArquivo: "mapa.pdf" },
      })
    );
    teste(
      "grupo fora da seleção → só ignorar (nem PDF decide)",
      d.length === 1 && d[0].tipo === "ignorar",
      JSON.stringify(d)
    );
  }

  // 2) Sem seleção configurada: o agente não monitora nada.
  {
    const d = montarDecisoesAgenteAoVivo(
      base({ selecao: { configurada: false, jids: new Set() }, marcacao: marcacaoVenda })
    );
    teste(
      "sem seleção configurada → ignorar",
      d.length === 1 && d[0].tipo === "ignorar",
      JSON.stringify(d)
    );
  }

  // 3) Venda normal em grupo liberado → aplicar_vendido.
  {
    const d = montarDecisoesAgenteAoVivo(base({ marcacao: marcacaoVenda }));
    teste(
      "venda em grupo liberado → aplicar_vendido",
      d.length === 1 && d[0].tipo === "aplicar_vendido",
      JSON.stringify(d)
    );
  }

  // 4) Marcação (reserva) → aplicar_reserva com o prazo do
  // CONFIG_PADRAO correndo a partir de agora. RELÓGIO ÚNICO
  // (23/12/2026): o padrão do sistema é o do Painel — 24h (o
  // fallback do CONFIG_PADRAO carrega as mesmas 24h, não 48h).
  {
    const d = montarDecisoesAgenteAoVivo(
      base({ marcacao: { ...marcacaoVenda, tipo: "marcacao" } })
    );
    const esperado = new Date(agora.getTime() + 24 * 3600_000).toISOString();
    teste(
      "marcação → aplicar_reserva com expiraEm = agora + 24h (padrão único do Painel)",
      d.length === 1 &&
        d[0].tipo === "aplicar_reserva" &&
        (d[0] as any).expiraEm === esperado,
      JSON.stringify(d)
    );
  }

  // 4b) RELÓGIO ÚNICO: com o prazo lido da config persistida do
  // Painel (duracaoReservaHoras passado por quem chama), é ELE
  // que corre — mudar o prazo no Painel muda o agente junto.
  {
    const d = montarDecisoesAgenteAoVivo(
      base({
        marcacao: { ...marcacaoVenda, tipo: "marcacao" },
        duracaoReservaHoras: 8,
      })
    );
    const esperado = new Date(agora.getTime() + 8 * 3600_000).toISOString();
    teste(
      "marcação com prazo do Painel (8h) → expiraEm = agora + 8h",
      d.length === 1 &&
        d[0].tipo === "aplicar_reserva" &&
        (d[0] as any).expiraEm === esperado,
      JSON.stringify(d)
    );
  }

  // 5) Mesmo lote já marcado pra OUTRO cliente → só alerta de
  // duplicidade (a bolinha não muda por causa disso).
  {
    const d = montarDecisoesAgenteAoVivo(
      base({
        marcacao: marcacaoVenda,
        marcacoesAtivasDoLote: [
          { mensagemId: "MSG-0", clienteNome: "Ruthe", tipo: "venda" },
        ],
      })
    );
    teste(
      "duplicidade (clientes diferentes) → alerta, sem aplicar",
      d.length === 1 && d[0].tipo === "alerta" && (d[0] as any).alerta === "duplicidade",
      JSON.stringify(d)
    );
  }

  // 6) Lote já vendido no cadastro → só alerta de divergência.
  {
    const d = montarDecisoesAgenteAoVivo(
      base({ marcacao: marcacaoVenda, statusLoteCadastro: "vendido" })
    );
    teste(
      "lote já vendido no cadastro → alerta de divergência",
      d.length === 1 && d[0].tipo === "alerta" && (d[0] as any).alerta === "divergencia_mapa",
      JSON.stringify(d)
    );
  }

  // 7) Item de revisão do motor → decisão de revisão, mapa intocado.
  {
    const d = montarDecisoesAgenteAoVivo(
      base({ revisao: { motivo: "multi_sem_empreendimento" } })
    );
    teste(
      "revisão do motor → decisão revisao",
      d.length === 1 && d[0].tipo === "revisao",
      JSON.stringify(d)
    );
  }

  // 8) REVOKE de uma marcação → desfazer + Revisão.
  {
    const d = montarDecisoesAgenteAoVivo(base({ apagadaQueEraMarcacao: true }));
    teste(
      "apagada que era marcação → desfazer_marcacao",
      d.length === 1 && d[0].tipo === "desfazer_marcacao",
      JSON.stringify(d)
    );
  }

  // 9) PDF identificado → atualizar bolinhas; não identificado →
  // só alerta.
  {
    const d1 = montarDecisoesAgenteAoVivo(
      base({
        pdf: { empreendimentoIdentificado: "MARARU VILLE 2", nomeArquivo: "mapa.pdf" },
      })
    );
    const d2 = montarDecisoesAgenteAoVivo(
      base({
        pdf: { empreendimentoIdentificado: null, nomeArquivo: "documento.pdf" },
      })
    );
    teste(
      "PDF identificado → atualizar_bolinhas",
      d1.length === 1 && d1[0].tipo === "atualizar_bolinhas",
      JSON.stringify(d1)
    );
    teste(
      "PDF não identificado → alerta pdf_nao_identificado",
      d2.length === 1 && d2[0].tipo === "alerta" && (d2[0] as any).alerta === "pdf_nao_identificado",
      JSON.stringify(d2)
    );
  }

  // 10) O registrador ao vivo: grupo não liberado → [] sem tocar
  // em nada; grupo liberado → devolve a decisão (sem banco, o
  // status do cadastro é pulado e a decisão segue). E NUNCA lança.
  {
    const dFora = await registrarDecisoesAgenteAoVivo(
      base({
        selecao: { configurada: true, jids: new Set(["outro@g.us"]) },
        marcacao: marcacaoVenda,
      })
    );
    teste("registrador: grupo não liberado → []", dFora.length === 0, JSON.stringify(dFora));
    const dDentro = await registrarDecisoesAgenteAoVivo(base({ marcacao: marcacaoVenda }));
    teste(
      "registrador: venda em grupo liberado → [aplicar_vendido]",
      dDentro.length === 1 && dDentro[0].tipo === "aplicar_vendido",
      JSON.stringify(dDentro)
    );
  }

  console.log(`\n${total - falhas}/${total} testes do gancho do agente no webhook passaram.`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
