// ─────────────────────────────────────────────────────────────────────────────
// Testes da DESCIDA AUTOMÁTICA do Monitoramento (rodada do
// mecanismo, 23/12/2026): a marcação classificada no grupo desce
// pra bolinha do cadastro-mãe (disponivel → reservado), conflitos
// viram alerta sem sobrescrever, e mensagem apagada desfaz.
//
// Rodar: ./node_modules/.bin/tsx server/monitoramentoDescida.test.ts
//
// Sem banco: Supabase falso em memória (mesmo padrão do teste da
// persistência) + o pipeline simulado com a derivação REAL — é a
// derivação que cria as linhas de mon_marcacoes antes da descida,
// como acontece no webhook.
//
// Fixtures: as mensagens REAIS de 23/12/2026 — venda simples do
// Rafael no Paes (Q40 L9, 14:32), reserva de quadra deduzida na
// Cumaru (Q2 L57, 10:54), duplicidade Q7 L1/L2 Rafael × Daniel.
// ─────────────────────────────────────────────────────────────────────────────

import {
  derivarRegistrosMonitoramento,
  gravarDerivacaoMonitoramento,
  sincronizarMensagemNasTabelas,
  type LinhaMensagemMon,
} from "./monitoramentoPersistencia.js";
import {
  aplicarDescidaDaMensagem,
  desfazerDescidaDaMensagem,
} from "./monitoramentoDescida.js";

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

// ── Supabase falso (mesma semântica do teste da persistência) ──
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
        // update().select() do PostgREST devolve as linhas afetadas
        // (é assim que a trava de versão detecta o conflito).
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
        // Filtro JSON da trava de versão: data->>_versao (legado sem
        // _versao vale "0", igual ao coalesce do servidor).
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
const GRUPO_ALENQUER = "120363428524531009@g.us";
const GRUPO_MONTE_ALEGRE = "120363425046306531@g.us";

function ponto(quadra: string, lote: string, status = "disponivel") {
  return { quadra, lote, status, xPercent: 10, yPercent: 10, historico: [] as any[] };
}

function semearCadastros(supa: any) {
  supa.tabelas.empreendimentos.set("1798049392345", {
    id: "1798049392345",
    data: {
      nome: "PAES DE CARVALHO 2ª ETAPA",
      mapaPontos: [
        ponto("40", "9"),
        ponto("7", "1"),
        ponto("7", "2"),
        ponto("12", "18"),
      ],
      lotesInfo: {},
    },
  });
  supa.tabelas.empreendimentos.set("1797970011360", {
    id: "1797970011360",
    data: {
      nome: "Chácara Cumaru",
      mapaPontos: [ponto("2", "57"), ponto("3", "15", "vendido")],
      lotesInfo: {},
    },
  });
}

function acharBolinha(supa: any, empId: string, quadra: string, lote: string) {
  const reg = supa.tabelas.empreendimentos.get(empId);
  return reg.data.mapaPontos.find(
    (p: any) => p.quadra === quadra && p.lote === lote
  );
}

function linha(parcial: Partial<LinhaMensagemMon>): LinhaMensagemMon {
  return {
    id: `${GRUPO_ALENQUER}:MSG`,
    grupo_jid: GRUPO_ALENQUER,
    mensagem_id: "MSG",
    remetente_jid: "5593999999999@s.whatsapp.net",
    remetente_nome: "Rafael Tavares",
    texto_original: "texto",
    tipo_midia: "texto",
    recebida_em: "2026-12-23T14:32:00.000Z",
    resultado: {},
    ...parcial,
  } as LinhaMensagemMon;
}

/** Simula o pipeline: grava a linha e roda a derivação REAL. */
async function processarComoPipeline(supa: any, l: LinhaMensagemMon) {
  supa.tabelas.mon_mensagens.set(l.id, { ...l, user_id: USER });
  const d = derivarRegistrosMonitoramento(l, USER, {
    prazoReservaHoras: 24,
  });
  await gravarDerivacaoMonitoramento(supa, d);
}

async function main() {
  // ── 1) Venda simples desce: disponivel → reservado ──────────
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const l = linha({
      id: `${GRUPO_ALENQUER}:W1`,
      mensagem_id: "W1",
      texto_original: "Lote 9 Quadra 40 / Paes de Carvalho vendido",
      resultado: {
        tipo: "venda",
        chave: "40-9",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "40", "9");
    ok(r.aplicadas.join() === "40-9", "1. venda simples: aplicada 40-9");
    ok(b.status === "reservado", "1. bolinha virou reservado (amarelo)");
    ok(
      b.historico.length === 1 &&
        b.historico[0].de === "disponivel" &&
        b.historico[0].para === "reservado" &&
        b.historico[0].usuario === "Rafael Tavares" &&
        b.historico[0].origem === "monitoramento",
      "1. histórico da bolinha com corretor e origem"
    );
    const marc = supa.tabelas.mon_marcacoes.get(l.id);
    ok(marc?.data?.descida?.aplicada === true, "1. mon_marcacoes registra a descida");
    ok(marc?.estado === "aguardando_confirmacao", "1. marcação segue aguardando confirmação");

    // Replay da mesma mensagem: nada muda de novo.
    const r2 = await aplicarDescidaDaMensagem(supa, USER, l.id);
    ok(r2.aplicadas.length === 0 && b.historico.length === 1, "1. replay não reaplica (idempotente)");
    ok(supa.tabelas.mon_alertas.size === 0, "1. replay não gera alerta");
  }

  // ── 2) Sem-quadra deduzido desce igual ──────────────────────
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const l = linha({
      id: `${GRUPO_MONTE_ALEGRE}:W2`,
      grupo_jid: GRUPO_MONTE_ALEGRE,
      mensagem_id: "W2",
      remetente_nome: "Max Igor",
      texto_original: "Lote 57 vendido / Chácara Cumaru",
      recebida_em: "2026-12-23T10:54:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "2-57",
        confianca: "media",
        empreendimento: "CHÁCARA CUMARU",
        origem: "quadra_deduzida",
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1797970011360", "2", "57");
    ok(r.aplicadas.join() === "2-57" && b.status === "reservado", "2. quadra deduzida: bolinha reservada");
  }

  // ── 3) Duplicidade Q7 L1/L2: Rafael × Daniel ────────────────
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const daniel = linha({
      id: `${GRUPO_ALENQUER}:W3`,
      mensagem_id: "W3",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 1, 2 Quadra 7 / Paes de Carvalho vendido",
      recebida_em: "2026-12-23T14:51:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "7-1",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    const rd = await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    ok(rd.aplicadas.length === 2, "3. Daniel: os dois lotes descem");

    const rafael = linha({
      id: `${GRUPO_ALENQUER}:W4`,
      mensagem_id: "W4",
      remetente_nome: "Rafael Tavares",
      texto_original: "Lote 1, 2 Quadra 7 / Paes de Carvalho vendido",
      recebida_em: "2026-12-23T15:52:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "7-1",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, rafael);
    const rr = await aplicarDescidaDaMensagem(supa, USER, rafael.id);
    ok(rr.aplicadas.length === 0, "3. Rafael: nada é sobrescrito");
    ok(rr.duplicidades.length === 2, "3. duplicidade nos dois lotes (7-1 e 7-2)");
    const alertas = [...supa.tabelas.mon_alertas.values()].filter(
      (a: any) => a.tipo === "duplicidade"
    );
    ok(alertas.length === 2, "3. dois alertas de duplicidade gravados");
    ok(
      alertas.every((a: any) => !/cliente/i.test(a.resumo)),
      "3. resumo sem nome de cliente (corretor × corretor)"
    );
    const b1 = acharBolinha(supa, "1798049392345", "7", "1");
    ok(
      b1.status === "reservado" &&
        b1.historico.length === 1 &&
        b1.historico[0].usuario === "Daniel Andrade",
      "3. bolinha segue do Daniel (primeiro que marcou)"
    );
  }

  // ── 4) Mesmo corretor marca de novo: mantém, sem alerta ─────
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const m1 = linha({
      id: `${GRUPO_ALENQUER}:W5`,
      mensagem_id: "W5",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 18 Quadra 12 / Paes de Carvalho vendido",
      resultado: {
        tipo: "venda",
        chave: "12-18",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, m1);
    await aplicarDescidaDaMensagem(supa, USER, m1.id);
    const m2 = linha({
      ...m1,
      id: `${GRUPO_ALENQUER}:W6`,
      mensagem_id: "W6",
      recebida_em: "2026-12-23T16:00:00.000Z",
    });
    await processarComoPipeline(supa, m2);
    const r = await aplicarDescidaDaMensagem(supa, USER, m2.id);
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.mantidas.join() === "12-18" && r.duplicidades.length === 0, "4. mesmo corretor: mantém sem alerta");
    ok(b.historico.length === 1, "4. histórico não ganha entrada nova");
  }

  // ── 5) Mensagem apagada desfaz a descida ────────────────────
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const l = linha({
      id: `${GRUPO_ALENQUER}:W7`,
      mensagem_id: "W7",
      texto_original: "Lote 9 Quadra 40 / Paes de Carvalho vendido",
      resultado: {
        tipo: "venda",
        chave: "40-9",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, l);
    await aplicarDescidaDaMensagem(supa, USER, l.id);
    // Apagada: o resultado é reescrito (como processarMensagemApagada
    // faz) e a sincronização deriva a marcação cancelada.
    const gravada = supa.tabelas.mon_mensagens.get(l.id);
    supa.tabelas.mon_mensagens.set(l.id, {
      ...gravada,
      resultado: {
        tipo: "revisao",
        motivo: "mensagem_apagada",
        marcacaoAnterior: {
          tipo: "venda",
          chave: "40-9",
          empreendimento: "PAES DE CARVALHO",
          confianca: "alta",
        },
      },
    });
    await sincronizarMensagemNasTabelas(supa, USER, l.id);
    const marc = supa.tabelas.mon_marcacoes.get(l.id);
    ok(marc?.estado === "cancelada", "5. sincronização marca a marcação cancelada");
    const r = await desfazerDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "40", "9");
    ok(r.desfeitas.join() === "40-9", "5. descida desfeita");
    ok(b.status === "disponivel", "5. bolinha voltou a disponivel (azul)");
    ok(
      b.historico.some((h: any) => h.motivo === "mensagem_apagada"),
      "5. histórico registra o desfazer"
    );
    const r2 = await desfazerDescidaDaMensagem(supa, USER, l.id);
    ok(r2.desfeitas.length === 0, "5. desfazer é idempotente");
  }

  // ── 6) Importado não aplica nada ────────────────────────────
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const l = linha({
      id: `${GRUPO_ALENQUER}:W8`,
      mensagem_id: "W8",
      texto_original: "Lote 9 Quadra 40 / Paes de Carvalho vendido",
      resultado: {
        tipo: "venda",
        chave: "40-9",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        origem: "importado",
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "40", "9");
    ok(r.aplicadas.length === 0 && b.status === "disponivel", "6. importado: bolinha intocada");
  }

  // ── 7) Lote já vendido no cadastro: divergência, sem tocar ──
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const l = linha({
      id: `${GRUPO_MONTE_ALEGRE}:W9`,
      grupo_jid: GRUPO_MONTE_ALEGRE,
      mensagem_id: "W9",
      remetente_nome: "Max Igor",
      texto_original: "Lote 15 Quadra 3 / Chácara Cumaru vendido",
      resultado: {
        tipo: "venda",
        chave: "3-15",
        confianca: "alta",
        empreendimento: "CHÁCARA CUMARU",
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1797970011360", "3", "15");
    ok(r.divergencias.join() === "3-15" && b.status === "vendido", "7. vendido no cadastro: divergência, bolinha intacta");
    const alertas = [...supa.tabelas.mon_alertas.values()].filter(
      (a: any) => a.tipo === "lote_indisponivel_marcado"
    );
    ok(alertas.length === 1, "7. alerta de divergência gravado");
  }

  // ── 8) Revisão (grupo multi sem empreendimento): nada desce ─
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const l = linha({
      id: `${GRUPO_ALENQUER}:W10`,
      mensagem_id: "W10",
      texto_original: "Lote 9 Quadra 40 vendido",
      resultado: { tipo: "revisao", motivo: "sem_empreendimento_identificado" },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    ok(
      r.aplicadas.length === 0 && r.erros.length === 0,
      "8. revisão: descida não aplica nem erra"
    );
  }

  // ── 9) Reservar pelo Monitoramento: a marcação postada FUNDE ─
  // O botão Reservar grava a reserva no cadastro primeiro (bolinha
  // reservado + carimbo aguardandoGrupo no histórico) e posta a
  // marcação no grupo logo depois. Quando ela volta pelo feed, é a
  // MESMA reserva: sem duplicar, sem alerta contra ele mesmo.
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const b0 = acharBolinha(supa, "1798049392345", "12", "18");
    b0.status = "reservado";
    b0.historico.push({
      tipo: "alteracao_status",
      de: "disponivel",
      para: "reservado",
      usuario: "Rafael Tavares Corretor",
      data: "2026-12-23T14:30:00.000Z",
      aguardandoGrupo: true,
    });
    const l = linha({
      id: `${GRUPO_ALENQUER}:W11`,
      mensagem_id: "W11",
      texto_original: "Lote 18\nQuadra 12\nPaes de Carvalho\nReservado\nRafael Tavares",
      recebida_em: "2026-12-23T14:32:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "12-18",
        lotes: ["12-18"],
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        origem: "mapa",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.duplicidades.length === 0, "9. fusão: nenhuma duplicidade contra ele mesmo");
    ok(supa.tabelas.mon_alertas.size === 0, "9. fusão: nenhum alerta gravado");
    ok(b.status === "reservado", "9. fusão: a bolinha segue reservada (a mesma reserva)");
    ok(
      b.historico.some((h: any) => h.fundidaComCadastro === true && h.mensagemId === "W11"),
      "9. fusão: o histórico da bolinha registra a prova da fusão"
    );
    const marc = supa.tabelas.mon_marcacoes.get(l.id);
    ok(
      marc?.data?.descida?.aplicada === true &&
        marc?.data?.descida?.statusAnterior === "reservado" &&
        marc?.data?.descida?.fundidaComCadastro === true,
      "9. fusão: a marcação carimba a descida com statusAnterior reservado"
    );
    // Replay da mesma mensagem: nada muda de novo.
    const histAntes = b.historico.length;
    const r2 = await aplicarDescidaDaMensagem(supa, USER, l.id);
    ok(r2.duplicidades.length === 0 && b.historico.length === histAntes, "9. fusão: replay não refunde nem alerta");
    // Mensagem apagada depois: o desfazer devolve "reservado" —
    // a reserva gravada pelo sistema NÃO cai junto com o post.
    const gravada = supa.tabelas.mon_mensagens.get(l.id);
    supa.tabelas.mon_mensagens.set(l.id, {
      ...gravada,
      resultado: {
        tipo: "revisao",
        motivo: "mensagem_apagada",
        marcacaoAnterior: {
          tipo: "marcacao",
          chave: "12-18",
          empreendimento: "PAES DE CARVALHO",
          confianca: "alta",
        },
      },
    });
    await sincronizarMensagemNasTabelas(supa, USER, l.id);
    await desfazerDescidaDaMensagem(supa, USER, l.id);
    ok(b.status === "reservado", "9. fusão: apagar o post NÃO derruba a reserva do sistema");
  }

  // ── 9b) A mesma fusão com o post dizendo "Vendido" ─────────
  // Desde a caixinha "Enviar no grupo" do Reservar (28/12/2026;
  // de volta em 29/12/2026 como opção manual dele, marcada a cada
  // reserva — automático segue proibido), o post do Reservar sai
  // com a palavra "Vendido" na 4ª linha. O
  // que manda na descida é o resultado persistido pelo envio
  // (tipo "marcacao", origem "mapa") — a palavra do texto não
  // reclassifica a marcação: funde igual e o desfazer devolve
  // "reservado" igual.
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const b0 = acharBolinha(supa, "1798049392345", "12", "18");
    b0.status = "reservado";
    b0.historico.push({
      tipo: "alteracao_status",
      de: "disponivel",
      para: "reservado",
      usuario: "Rafael Tavares Corretor",
      data: "2026-12-23T14:30:00.000Z",
      aguardandoGrupo: true,
    });
    const l = linha({
      id: `${GRUPO_ALENQUER}:W11V`,
      mensagem_id: "W11V",
      texto_original: "Lote 18\nQuadra 12\nPaes de Carvalho\nVendido\nRafael Tavares",
      recebida_em: "2026-12-23T14:32:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "12-18",
        lotes: ["12-18"],
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        origem: "mapa",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.duplicidades.length === 0, "9b. fusão com 'Vendido': nenhuma duplicidade contra ele mesmo");
    ok(supa.tabelas.mon_alertas.size === 0, "9b. fusão com 'Vendido': nenhum alerta gravado");
    ok(b.status === "reservado", "9b. fusão com 'Vendido': a bolinha segue reservada — NÃO vira vendida pelo texto");
    ok(
      b.historico.some((h: any) => h.fundidaComCadastro === true && h.mensagemId === "W11V"),
      "9b. fusão com 'Vendido': o histórico registra a prova da fusão"
    );
    const gravada = supa.tabelas.mon_mensagens.get(l.id);
    supa.tabelas.mon_mensagens.set(l.id, {
      ...gravada,
      resultado: {
        tipo: "revisao",
        motivo: "mensagem_apagada",
        marcacaoAnterior: {
          tipo: "marcacao",
          chave: "12-18",
          empreendimento: "PAES DE CARVALHO",
          confianca: "alta",
        },
      },
    });
    await sincronizarMensagemNasTabelas(supa, USER, l.id);
    await desfazerDescidaDaMensagem(supa, USER, l.id);
    ok(b.status === "reservado", "9b. fusão com 'Vendido': apagar o post NÃO derruba a reserva do sistema");
  }

  // ── 9c) Horário informado antigo NÃO quebra a fusão ────────
  // Reserva manual com horário (01/01/2027): ele lança a reserva
  // de um corretor com o horário em que o corretor reservou —
  // aqui 30h antes do post. O `data` da entrada é o horário
  // informado; quem ancora a janela da fusão é o LANÇAMENTO
  // (`registradoEm`, 2 min antes do post): funde igual.
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const b0 = acharBolinha(supa, "1798049392345", "12", "18");
    b0.status = "reservado";
    b0.historico.push({
      tipo: "alteracao_status",
      de: "disponivel",
      para: "reservado",
      usuario: "Rafael Tavares Corretor",
      data: "2026-12-22T08:30:00.000Z",
      registradoEm: "2026-12-23T14:30:00.000Z",
      aguardandoGrupo: true,
    });
    const l = linha({
      id: `${GRUPO_ALENQUER}:W11H`,
      mensagem_id: "W11H",
      texto_original: "Lote 18\nQuadra 12\nPaes de Carvalho\nVendido\nRafael Tavares",
      recebida_em: "2026-12-23T14:32:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "12-18",
        lotes: ["12-18"],
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        origem: "mapa",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.duplicidades.length === 0, "9c. horário informado de 30h atrás: fusão acontece (âncora no lançamento)");
    ok(supa.tabelas.mon_alertas.size === 0, "9c. nenhum alerta gravado");
    ok(b.status === "reservado", "9c. a bolinha segue reservada (a mesma reserva)");
    ok(
      b.historico.some((h: any) => h.fundidaComCadastro === true && h.mensagemId === "W11H"),
      "9c. o histórico registra a prova da fusão"
    );
  }

  // ── 9d) Entrada ANTIGA (sem registradoEm) não muda nada ─────
  // Lançamento de antes do horário informado: sem `registradoEm`,
  // a janela segue medida do `data` — 30h depois do `data`, o
  // post NÃO funde (é o comportamento de sempre).
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const b0 = acharBolinha(supa, "1798049392345", "12", "18");
    b0.status = "reservado";
    b0.historico.push({
      tipo: "alteracao_status",
      de: "disponivel",
      para: "reservado",
      usuario: "Rafael Tavares Corretor",
      data: "2026-12-22T08:30:00.000Z",
      aguardandoGrupo: true,
    });
    const l = linha({
      id: `${GRUPO_ALENQUER}:W11A`,
      mensagem_id: "W11A",
      texto_original: "Lote 18\nQuadra 12\nPaes de Carvalho\nVendido\nRafael Tavares",
      recebida_em: "2026-12-23T14:32:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "12-18",
        lotes: ["12-18"],
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        origem: "mapa",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    ok(r.duplicidades.join() === "12-18", "9d. sem registradoEm, 30h depois do data: NÃO funde (como sempre foi)");
  }

  // ── 10) Sem o carimbo, a mesma cena segue duplicidade ───────
  // Reserva feita por fora (sem aguardandoGrupo): a marcação dele
  // no grupo continua alertando como duplicidade contra o cadastro
  // — é o carimbo que distingue a reserva do botão.
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const b0 = acharBolinha(supa, "1798049392345", "12", "18");
    b0.status = "reservado";
    b0.historico.push({
      tipo: "alteracao_status",
      de: "disponivel",
      para: "reservado",
      usuario: "Rafael Tavares Corretor",
      data: "2026-12-23T14:30:00.000Z",
    });
    const l = linha({
      id: `${GRUPO_ALENQUER}:W12`,
      mensagem_id: "W12",
      texto_original: "Lote 18\nQuadra 12\nPaes de Carvalho\nReservado\nRafael Tavares",
      recebida_em: "2026-12-23T14:32:00.000Z",
      resultado: {
        tipo: "marcacao",
        chave: "12-18",
        lotes: ["12-18"],
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
        origem: "mapa",
        deMim: true,
      },
    });
    await processarComoPipeline(supa, l);
    const r = await aplicarDescidaDaMensagem(supa, USER, l.id);
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.duplicidades.join() === "12-18", "10. sem carimbo: duplicidade contra o cadastro, como sempre");
    ok(b.status === "reservado" && !b.historico.some((h: any) => h.fundidaComCadastro), "10. sem carimbo: nada funde");
  }

  // ── 11) Mesmo corretor marca de novo: a 2ª marcação CARIMBA ──
  // Correção 31/12/2026 (caso Q44 do Paes): a marcação que chega
  // com a bolinha já reservada por outra marcação DO MESMO
  // corretor saía "mantida" mas SEM a prova de descida — e a
  // Central a chamava de vencida. Agora ela carimba a descida
  // com statusAnterior "reservado" (a reserva não muda).
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const m1 = linha({
      id: `${GRUPO_ALENQUER}:W60`,
      mensagem_id: "W60",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 18 Quadra 12 / Paes de Carvalho vendido",
      resultado: {
        tipo: "venda",
        chave: "12-18",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, m1);
    await aplicarDescidaDaMensagem(supa, USER, m1.id);
    const m2 = linha({
      ...m1,
      id: `${GRUPO_ALENQUER}:W61`,
      mensagem_id: "W61",
      recebida_em: "2026-12-23T16:00:00.000Z",
    });
    await processarComoPipeline(supa, m2);
    const r = await aplicarDescidaDaMensagem(supa, USER, m2.id);
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.mantidas.join() === "12-18" && r.duplicidades.length === 0, "11. mesmo corretor: mantém sem alerta");
    const marc2 = supa.tabelas.mon_marcacoes.get(m2.id);
    ok(
      marc2?.data?.descida?.aplicada === true &&
        marc2?.data?.descida?.statusAnterior === "reservado",
      "11. a marcação mantida CARIMBA a descida (statusAnterior reservado)"
    );
    ok(b.historico.length === 1, "11. histórico da bolinha não ganha entrada nova");
  }

  // ── 12) Apagada com detentora ativa: a descida PASSA pra ela ─
  // Correção 31/12/2026: Daniel desceu; Rafael marcou por cima
  // (duplicidade, aberta sem descida). A mensagem do Daniel é
  // apagada: a bolinha NÃO cai (a do Rafael segura), e a
  // marcação do Rafael ganha a prova de descida — é ela que
  // assume a reserva, em vez de ficar órfã "sem descida".
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const daniel = linha({
      id: `${GRUPO_ALENQUER}:W70`,
      mensagem_id: "W70",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 18 Quadra 12 / Paes de Carvalho vendido",
      recebida_em: "2026-12-23T14:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "12-18",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    const rafael = linha({
      id: `${GRUPO_ALENQUER}:W71`,
      mensagem_id: "W71",
      remetente_nome: "Rafael Tavares",
      texto_original: "Lote 18 Quadra 12 / Paes de Carvalho vendido",
      recebida_em: "2026-12-23T15:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "12-18",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, rafael);
    const rdup = await aplicarDescidaDaMensagem(supa, USER, rafael.id);
    ok(rdup.duplicidades.join() === "12-18", "12. preparação: a do Rafael é duplicidade, sem descida");
    const gravada = supa.tabelas.mon_mensagens.get(daniel.id);
    supa.tabelas.mon_mensagens.set(daniel.id, {
      ...gravada,
      resultado: {
        tipo: "revisao",
        motivo: "mensagem_apagada",
        marcacaoAnterior: {
          tipo: "venda",
          chave: "12-18",
          empreendimento: "PAES DE CARVALHO",
          confianca: "alta",
        },
      },
    });
    await sincronizarMensagemNasTabelas(supa, USER, daniel.id);
    const r = await desfazerDescidaDaMensagem(supa, USER, daniel.id, {
      agora: new Date("2026-12-23T15:30:00.000Z"),
    });
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(b.status === "reservado", "12. bolinha segue reservada (a detentora segura)");
    ok(r.desfeitas.length === 0, "12. nada foi solto: a reserva mudou de mãos, não caiu");
    const marcR = supa.tabelas.mon_marcacoes.get(rafael.id);
    ok(
      marcR?.data?.descida?.aplicada === true &&
        marcR?.data?.descida?.statusAnterior === "reservado",
      "12. a marcação detentora ganha a prova de descida (assumiu a reserva)"
    );
  }

  // ── 13) Apagada solta e a seguinte ASSUME descendo ──────────
  // Correção 31/12/2026: a marcação seguinte já passou da janela
  // de 24h que o desfazer usa pra reconhecer detentora (o job de
  // vencimento ainda não rodou, ela segue aberta). A apagada
  // solta a bolinha e o REPROCESSO roda a descida da seguinte
  // sobre o lote livre: ela assume a reserva de verdade.
  {
    const supa = criarSupabaseFalso();
    semearCadastros(supa);
    const daniel = linha({
      id: `${GRUPO_ALENQUER}:W80`,
      mensagem_id: "W80",
      remetente_nome: "Daniel Andrade",
      texto_original: "Lote 18 Quadra 12 / Paes de Carvalho vendido",
      recebida_em: "2026-12-23T14:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "12-18",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, daniel);
    await aplicarDescidaDaMensagem(supa, USER, daniel.id);
    const rafael = linha({
      id: `${GRUPO_ALENQUER}:W81`,
      mensagem_id: "W81",
      remetente_nome: "Rafael Tavares",
      texto_original: "Lote 18 Quadra 12 / Paes de Carvalho vendido",
      recebida_em: "2026-12-23T15:00:00.000Z",
      resultado: {
        tipo: "venda",
        chave: "12-18",
        confianca: "alta",
        empreendimento: "PAES DE CARVALHO",
      },
    });
    await processarComoPipeline(supa, rafael);
    await aplicarDescidaDaMensagem(supa, USER, rafael.id);
    const gravada = supa.tabelas.mon_mensagens.get(daniel.id);
    supa.tabelas.mon_mensagens.set(daniel.id, {
      ...gravada,
      resultado: {
        tipo: "revisao",
        motivo: "mensagem_apagada",
        marcacaoAnterior: {
          tipo: "venda",
          chave: "12-18",
          empreendimento: "PAES DE CARVALHO",
          confianca: "alta",
        },
      },
    });
    await sincronizarMensagemNasTabelas(supa, USER, daniel.id);
    const r = await desfazerDescidaDaMensagem(supa, USER, daniel.id, {
      agora: new Date("2026-12-25T15:30:00.000Z"),
    });
    const b = acharBolinha(supa, "1798049392345", "12", "18");
    ok(r.desfeitas.join() === "12-18", "13. o desfazer soltou a bolinha da apagada");
    ok(r.aplicadas.join() === "12-18", "13. o reprocesso desceu a marcação seguinte");
    ok(b.status === "reservado", "13. bolinha reservada de novo — agora pela seguinte");
    const marcR = supa.tabelas.mon_marcacoes.get(rafael.id);
    ok(marcR?.data?.descida?.aplicada === true, "13. a seguinte carimbou a descida de verdade");
    ok(
      b.historico.some(
        (h: any) => h.origem === "monitoramento" && h.mensagemId === "W81" && h.para === "reservado"
      ),
      "13. o histórico da bolinha prova que foi a seguinte que reservou"
    );
  }

  console.log(`\n${total - falhas}/${total} testes passaram`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
