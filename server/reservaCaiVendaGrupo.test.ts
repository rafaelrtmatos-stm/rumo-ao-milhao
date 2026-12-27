// ─────────────────────────────────────────────────────────────────────────────
// REGRA DO RAFAEL (27/12/2026, prévia aprovada — caso Q37 L12):
// lote RESERVADO por ele (marcação ativa dele) + outro corretor
// marca o mesmo lote como VENDIDO no grupo → a reserva dele CAI e
// o lote fica VENDIDO na hora, com o vendedor = quem marcou; a
// marcação dele é liberada (encerradaPor "venda_no_grupo"), a do
// vendedor é confirmada, e o alerta de duplicidade é gravado
// explicando a queda.
//
// Controles: detentor que NÃO é ele → duplicidade de sempre;
// marcação comum (sem venda) sobre a reserva dele → duplicidade
// de sempre; ele mesmo vendendo sobre a própria reserva → mantém;
// lote com contrato amarrado → não vira.
//
// Rodar: ./node_modules/.bin/tsx server/reservaCaiVendaGrupo.test.ts
// ─────────────────────────────────────────────────────────────────────────────

import {
  derivarRegistrosMonitoramento,
  gravarDerivacaoMonitoramento,
  type LinhaMensagemMon,
} from "./monitoramentoPersistencia.js";
import { aplicarDescidaDaMensagem } from "./monitoramentoDescida.js";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

// ── Supabase falso (mesma semântica do teste da descida) ──
type Tabela = Map<string, any>;
function criarSupabaseFalso() {
  const tabelas: Record<string, Tabela> = {
    mon_mensagens: new Map(),
    mon_marcacoes: new Map(),
    mon_alertas: new Map(),
    mon_mapas_versoes: new Map(),
    mon_historico: new Map(),
    empreendimentos: new Map(),
  };
  function consulta(tabela: string) {
    const filtros: Array<(r: any) => boolean> = [];
    let modo: "select" | "upsert" | "update" = "select";
    let payload: any = null;
    let opcoes: any = null;
    const executar = () => {
      const tab = tabelas[tabela];
      if (modo === "upsert") {
        const linhas = Array.isArray(payload) ? payload : [payload];
        for (const l of linhas) {
          if (tab.has(l.id) && opcoes?.ignoreDuplicates) continue;
          tab.set(l.id, { ...(tab.get(l.id) || {}), ...l });
        }
        return { data: null, error: null };
      }
      if (modo === "update") {
        const afetadas: any[] = [];
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) {
            tab.set(id, { ...r, ...payload });
            afetadas.push({ id });
          }
        }
        return { data: afetadas, error: null };
      }
      const linhas = [...tab.values()].filter((r) =>
        filtros.every((f) => f(r))
      );
      return { data: linhas, error: null };
    };
    const builder: any = {
      select: () => builder,
      upsert: (l: any, o: any) => {
        modo = "upsert";
        payload = l;
        opcoes = o;
        return builder;
      },
      update: (p: any) => {
        modo = "update";
        payload = p;
        return builder;
      },
      eq: (c: string, v: any) => {
        if (c === "data->>_versao") {
          filtros.push((r) => String(r.data?._versao ?? 0) === String(v));
        } else {
          filtros.push((r) => r[c] === v);
        }
        return builder;
      },
      is: (c: string, v: any) => {
        if (c === "data->_versao") {
          filtros.push((r) => (r.data?._versao ?? null) === v);
        } else {
          filtros.push((r) => (r[c] ?? null) === v);
        }
        return builder;
      },
      neq: (c: string, v: any) => {
        filtros.push((r) => r[c] !== v);
        return builder;
      },
      in: (c: string, vs: any[]) => {
        filtros.push((r) => vs.includes(r[c]));
        return builder;
      },
      maybeSingle: async () => {
        const { data } = executar();
        return { data: (data as any[])[0] ?? null, error: null };
      },
      then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
    };
    return builder;
  }
  return {
    tabelas,
    from: (t: string) => consulta(t),
  };
}

const USER = "00000000-0000-0000-0000-000000000001";
const GRUPO = "120363410645069872@g.us";
const EMP_ID = "1798049392345";

function ponto(quadra: string, lote: string, status = "disponivel") {
  return { quadra, lote, status, xPercent: 10, yPercent: 10, historico: [] as any[] };
}

function semear(supa: any) {
  supa.tabelas.empreendimentos.set(EMP_ID, {
    id: EMP_ID,
    data: {
      nome: "PAES DE CARVALHO 2ª ETAPA",
      mapaPontos: [ponto("37", "11"), ponto("37", "12"), ponto("37", "13")],
      lotesInfo: {},
    },
  });
}

function bolinha(supa: any, quadra: string, lote: string) {
  return supa.tabelas.empreendimentos
    .get(EMP_ID)
    .data.mapaPontos.find((p: any) => p.quadra === quadra && p.lote === lote);
}

function linha(parcial: Partial<LinhaMensagemMon>): LinhaMensagemMon {
  return {
    id: `${GRUPO}:MSG`,
    grupo_jid: GRUPO,
    mensagem_id: "MSG",
    remetente_jid: "5593999999999@s.whatsapp.net",
    remetente_nome: "Rafael Tavares",
    texto_original: "texto",
    tipo_midia: "texto",
    recebida_em: "2026-12-27T12:03:00.000Z",
    resultado: {},
    ...parcial,
  } as LinhaMensagemMon;
}

async function processarComoPipeline(supa: any, l: LinhaMensagemMon) {
  supa.tabelas.mon_mensagens.set(l.id, { ...l, user_id: USER });
  const d = derivarRegistrosMonitoramento(l, USER, { prazoReservaHoras: 24 });
  await gravarDerivacaoMonitoramento(supa, d);
}

const reservaDele = (idMsg: string, chave: string, lote: string) =>
  linha({
    id: `${GRUPO}:${idMsg}`,
    mensagem_id: idMsg,
    remetente_nome: "Rafael Tavares",
    remetente_jid: "5593992332012@lid",
    texto_original: `Lote ${lote} Quadra 37 / Paes de Carvalho`,
    recebida_em: "2026-12-27T12:03:00.000Z",
    resultado: {
      tipo: "marcacao",
      chave,
      confianca: "alta",
      empreendimento: "PAES DE CARVALHO",
      deMim: true,
    },
  });

async function main() {
  // ── 1) O CASO APROVADO: reserva dele + venda do Daniel ─────
  {
    const supa = criarSupabaseFalso();
    semear(supa);
    const dele = reservaDele("R1", "37-12", "12");
    await processarComoPipeline(supa, dele);
    await aplicarDescidaDaMensagem(supa, USER, dele.id);
    ok(bolinha(supa, "37", "12").status === "reservado", "1. reserva dele desce: bolinha amarela");

    const daniel = linha({
      id: `${GRUPO}:D1`,
      mensagem_id: "D1",
      remetente_nome: "Daniel Andrade",
      remetente_jid: "5593888888888@s.whatsapp.net",
      texto_original: "Lote 12 Quadra 37 / Paes de Carvalho vendido",
      recebida_em: "2026-12-27T15:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "37-12",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    const r = await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    const b = bolinha(supa, "37", "12");
    ok(r.vendasNoGrupo.join() === "37-12", "1. regra disparou (vendasNoGrupo = 37-12)");
    ok(r.erros.length === 0, "1. sem erros");
    ok(b.status === "vendido", "1. bolinha ficou VENDIDA na hora (sem PDF)");
    const h = b.historico[b.historico.length - 1];
    ok(
      h?.para === "vendido" &&
        h?.motivo === "venda_no_grupo" &&
        h?.usuario === "Daniel Andrade" &&
        h?.reservaCaidaDe === "Rafael Tavares",
      "1. histórico: venda_no_grupo, vendedor Daniel, reserva caída do Rafael"
    );
    const marcDaniel = supa.tabelas.mon_marcacoes.get(daniel.id);
    ok(
      marcDaniel?.estado === "confirmada" &&
        !!marcDaniel?.confirmada_em &&
        marcDaniel?.data?.vendaNoGrupo?.sobreReservaDe === "Rafael Tavares",
      "1. marcação do vendedor confirmada, com a origem registrada"
    );
    const marcDele = supa.tabelas.mon_marcacoes.get(dele.id);
    ok(
      marcDele?.estado === "liberada" &&
        marcDele?.data?.encerradaPor === "venda_no_grupo" &&
        marcDele?.data?.vendaDoCorretor === "Daniel Andrade",
      "1. marcação dele liberada com o motivo venda_no_grupo"
    );
    const alertas = [...supa.tabelas.mon_alertas.values()].filter(
      (a: any) => a.tipo === "duplicidade"
    );
    ok(alertas.length === 1, "1. um alerta gravado");
    ok(
      alertas[0]?.evidencias?.regra === "venda_no_grupo" &&
        /reserva caiu/i.test(alertas[0]?.resumo || "") &&
        /Daniel Andrade/.test(alertas[0]?.resumo || ""),
      "1. alerta explica: reserva caiu, lote vendido, vendedor Daniel"
    );

    // Replay da mesma mensagem: nada muda de novo.
    const histAntes = b.historico.length;
    const r2 = await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    ok(
      r2.vendasNoGrupo.length === 0 &&
        r2.mantidas.join() === "37-12" &&
        b.historico.length === histAntes &&
        [...supa.tabelas.mon_alertas.values()].length === alertas.length,
      "1. replay idempotente (mantida, sem histórico/alerta novo)"
    );
  }

  // ── 2) Controle: detentor NÃO é ele → duplicidade de sempre ─
  {
    const supa = criarSupabaseFalso();
    semear(supa);
    const daniel = linha({
      id: `${GRUPO}:D2`,
      mensagem_id: "D2",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 12 Quadra 37 / Paes de Carvalho",
      recebida_em: "2026-12-27T12:03:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "37-12",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    await aplicarDescidaDaMensagem(supa, USER, daniel.id);

    const dele = linha({
      id: `${GRUPO}:R2`,
      mensagem_id: "R2",
      remetente_nome: "Rafael Tavares",
      remetente_jid: "5593992332012@lid",
      texto_original: "Lote 12 Quadra 37 / Paes de Carvalho vendido",
      recebida_em: "2026-12-27T15:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "37-12",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, dele);
    const r = await aplicarDescidaDaMensagem(supa, USER, dele.id);
    ok(r.vendasNoGrupo.length === 0, "2. reserva de outro: regra NÃO dispara");
    ok(r.duplicidades.join() === "37-12", "2. duplicidade de sempre");
    ok(bolinha(supa, "37", "12").status === "reservado", "2. bolinha segue reservada (do Daniel)");
    ok(
      supa.tabelas.mon_marcacoes.get(daniel.id)?.estado === "aguardando_confirmacao",
      "2. marcação do detentor intacta"
    );
  }

  // ── 3) Controle: marcação comum (sem venda) sobre a reserva dele
  {
    const supa = criarSupabaseFalso();
    semear(supa);
    const dele = reservaDele("R3", "37-12", "12");
    await processarComoPipeline(supa, dele);
    await aplicarDescidaDaMensagem(supa, USER, dele.id);

    const daniel = linha({
      id: `${GRUPO}:D3`,
      mensagem_id: "D3",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 12 Quadra 37 / Paes de Carvalho",
      recebida_em: "2026-12-27T15:00:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "37-12",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    const r = await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    ok(r.vendasNoGrupo.length === 0, "3. marcação comum: regra NÃO dispara");
    ok(r.duplicidades.join() === "37-12", "3. duplicidade de sempre");
    ok(bolinha(supa, "37", "12").status === "reservado", "3. bolinha segue reservada (dele)");
    ok(
      supa.tabelas.mon_marcacoes.get(dele.id)?.estado === "aguardando_confirmacao",
      "3. reserva dele intacta"
    );
  }

  // ── 4) Controle: ELE vende sobre a própria reserva → mantém ─
  {
    const supa = criarSupabaseFalso();
    semear(supa);
    const dele = reservaDele("R4", "37-12", "12");
    await processarComoPipeline(supa, dele);
    await aplicarDescidaDaMensagem(supa, USER, dele.id);

    const vendaDele = linha({
      id: `${GRUPO}:R4B`,
      mensagem_id: "R4B",
      remetente_nome: "Rafael Tavares",
      remetente_jid: "5593992332012@lid",
      texto_original: "Lote 12 Quadra 37 / Paes de Carvalho vendido",
      recebida_em: "2026-12-27T15:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "37-12",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, vendaDele);
    const r = await aplicarDescidaDaMensagem(supa, USER, vendaDele.id);
    ok(r.vendasNoGrupo.length === 0, "4. venda dele sobre a reserva dele: regra NÃO dispara");
    ok(r.mantidas.join() === "37-12" && r.duplicidades.length === 0, "4. mantém, sem alerta");
    ok(bolinha(supa, "37", "12").status === "reservado", "4. bolinha segue reservada");
  }

  // ── 5) Controle: lote com contrato amarrado → não vira ─────
  {
    const supa = criarSupabaseFalso();
    semear(supa);
    const dele = reservaDele("R5", "37-13", "13");
    await processarComoPipeline(supa, dele);
    await aplicarDescidaDaMensagem(supa, USER, dele.id);
    bolinha(supa, "37", "13").contratoReservaId = "contrato-qualquer";

    const daniel = linha({
      id: `${GRUPO}:D5`,
      mensagem_id: "D5",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 13 Quadra 37 / Paes de Carvalho vendido",
      recebida_em: "2026-12-27T15:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "37-13",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    const r = await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    ok(r.vendasNoGrupo.length === 0, "5. contrato amarrado: regra NÃO dispara");
    ok(r.duplicidades.join() === "37-13", "5. duplicidade de sempre");
    ok(bolinha(supa, "37", "13").status === "reservado", "5. bolinha segue reservada");
    ok(
      supa.tabelas.mon_marcacoes.get(dele.id)?.estado === "aguardando_confirmacao",
      "5. reserva dele intacta"
    );
  }

  console.log(`\n${total - falhas}/${total} testes passaram`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
