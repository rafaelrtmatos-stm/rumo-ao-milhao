// ─────────────────────────────────────────────────────────────────────────────
// Testes da PONTE DE PERSISTÊNCIA do Monitoramento (rodada
// 23/12/2026): a classificação grava nas tabelas mon_marcacoes,
// mon_alertas, mon_mapas_versoes e mon_historico — não vive mais
// só no `resultado` de mon_mensagens.
//
// Rodar: ./node_modules/.bin/tsx server/monitoramentoPersistencia.test.ts
//
// Sem banco: um Supabase FALSO em memória honra a semântica que a
// ponte usa (upsert por id, ignoreDuplicates, update por filtro)
// — é ele que prova a IDEMPOTÊNCIA (derivar+gravar 2x = as
// mesmas linhas, uma de cada).
// ─────────────────────────────────────────────────────────────────────────────

import {
  derivarRegistrosMonitoramento,
  gravarDerivacaoMonitoramento,
  sincronizarMensagemNasTabelas,
  dividirChaveMon,
  type LinhaMensagemMon,
} from "./monitoramentoPersistencia.js";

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

// ── Supabase falso ────────────────────────────────────────────
type Tabela = Map<string, any>;
function criarSupabaseFalso() {
  const tabelas: Record<string, Tabela> = {
    mon_mensagens: new Map(),
    mon_marcacoes: new Map(),
    mon_alertas: new Map(),
    mon_mapas_versoes: new Map(),
    mon_historico: new Map(),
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
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) tab.set(id, { ...r, ...payload });
        }
        return { data: null, error: null };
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
        filtros.push((r) => r[c] === v);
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
      then: (res: any, rej: any) =>
        Promise.resolve(executar()).then(res, rej),
    };
    return builder;
  }
  return {
    tabelas,
    from: (t: string) => consulta(t),
  };
}

const USER = "00000000-0000-0000-0000-000000000001";
function linha(parcial: Partial<LinhaMensagemMon>): LinhaMensagemMon {
  return {
    id: "120@g.us:MSG1",
    grupo_jid: "120@g.us",
    mensagem_id: "MSG1",
    remetente_jid: "5511@s.whatsapp.net",
    remetente_nome: "Corretor A",
    texto_original: "texto",
    tipo_midia: "texto",
    recebida_em: "2026-12-23T14:00:00.000Z",
    resultado: {},
    ...parcial,
  };
}

// ── 1) dividirChaveMon ────────────────────────────────────────
ok(dividirChaveMon("2-57")?.quadra === "2" && dividirChaveMon("2-57")?.lote === "57", "1. chave 2-57 divide");
ok(dividirChaveMon("57") === null && dividirChaveMon("") === null && dividirChaveMon(null) === null, "1. chave inválida → null");

// ── 2) venda → mon_marcacoes aguardando + histórico ───────────
{
  const d = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "venda", chave: "2-57", confianca: "alta", empreendimento: "Chácara Cumaru", clienteNome: "Cliente X" } }),
    USER
  );
  ok(d.marcacoes.length === 1, "2. venda gera 1 marcação");
  const m = d.marcacoes[0];
  ok(m.id === "120@g.us:MSG1" && m.mensagem_id === "120@g.us:MSG1", "2. id = id da mensagem (determinístico)");
  ok(m.estado === "aguardando_confirmacao" && m.tipo === "venda", "2. nasce aguardando confirmação (amarela)");
  ok(m.expira_em === null, "2. venda não tem expira_em");
  ok(m.quadra === "2" && m.lote === "57" && m.chave === "2-57", "2. quadra/lote da chave");
  ok(m.cliente_nome === "Cliente X" && m.corretor_nome === "Corretor A", "2. cliente e corretor");
  ok(m.empreendimento_id === "Chácara Cumaru", "2. empreendimento");
  ok(d.historico.length === 1 && d.historico[0].entidade === "marcacao" && d.historico[0].acao === "registrada", "2. histórico da marcação");
  ok(d.alertas.length === 0 && d.mapas.length === 0, "2. sem alerta/mapa");
}

// ── 3) reserva → expira pelo relógio único ────────────────────
{
  const d = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "marcacao", chave: "3-5", empreendimento: "Chácara Cumaru" } }),
    USER,
    { prazoReservaHoras: 8 }
  );
  const m = d.marcacoes[0];
  ok(m.tipo === "marcacao" && m.expira_em === "2026-12-23T22:00:00.000Z", "3. reserva expira em +8h (prazo injetado)");
  const dPadrao = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "marcacao", chave: "3-5" } }),
    USER
  );
  ok(dPadrao.marcacoes[0].expira_em === "2026-12-24T14:00:00.000Z", "3. sem prazo injetado: 24h do relógio único");
}

// ── 4) revisão → alerta (sem marcação) ────────────────────────
{
  const d = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "revisao", motivo: "quadra_ambigua", chave: "1-10", candidatos: ["Quadra 1", "Quadra 2"] } }),
    USER
  );
  ok(d.marcacoes.length === 0, "4. revisão não marca nada");
  ok(d.alertas.length === 1 && d.alertas[0].tipo === "revisao" && d.alertas[0].estado === "pendente", "4. alerta de revisão pendente");
  ok(d.alertas[0].id === "rev:120@g.us:MSG1", "4. id do alerta determinístico");
  ok(d.alertas[0].quadra === "1" && d.alertas[0].lote === "10", "4. quadra/lote do alerta");
  ok(Array.isArray(d.alertas[0].evidencias.candidatos), "4. candidatos nas evidências");
  ok(d.historico.length === 1 && d.historico[0].entidade === "alerta", "4. histórico do alerta");
}

// ── 5) apagada que era marcação → cancelada + alerta ──────────
{
  const d = derivarRegistrosMonitoramento(
    linha({
      resultado: {
        tipo: "revisao",
        motivo: "mensagem_apagada",
        chave: "2-57",
        empreendimento: "Chácara Cumaru",
        marcacaoAnterior: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru", confianca: "media" },
      },
    }),
    USER
  );
  ok(d.marcacoes.length === 1 && d.marcacoes[0].estado === "cancelada" && d.marcacoes[0].tipo === "venda", "5. marcação desfeita fica como cancelada");
  ok(d.historico.some((h) => h.acao === "cancelada"), "5. histórico registra o cancelamento");
  ok(d.alertas.length === 1 && d.alertas[0].tipo === "revisao", "5. alerta de revisão abre junto");
}

// ── 6) documento de mapa → mon_mapas_versoes ──────────────────
{
  const d = derivarRegistrosMonitoramento(
    linha({
      tipo_midia: "documento",
      resultado: { tipo: "documento_mapa" },
      documento: { nomeArquivo: "cumaru_mapa.pdf", bucket: "monitoramento-pdfs", storagePath: "g/MSG1/cumaru_mapa.pdf", status: "substituido", empreendimento: "Chácara Cumaru", substituidoPor: "novo.pdf" },
    }),
    USER
  );
  ok(d.mapas.length === 1, "6. documento gera 1 versão");
  ok(d.mapas[0].status === "substituida", "6. status substituido → substituida");
  ok(d.mapas[0].arquivo_url === "monitoramento-pdfs/g/MSG1/cumaru_mapa.pdf", "6. arquivo_url = bucket/caminho");
  ok(d.mapas[0].leitura?.substituidoPor === "novo.pdf", "6. leitura carrega o substituidoPor");
  const d2 = derivarRegistrosMonitoramento(
    linha({ tipo_midia: "documento", resultado: { tipo: "documento_mapa" }, documento: { nomeArquivo: "x.pdf", status: "pendente" } }),
    USER
  );
  ok(d2.mapas[0].status === "aguardando_aprovacao", "6. pendente → aguardando_aprovacao");
}

// ── 7) duplicidade: só alerta, sem nome de cliente ────────────
{
  const base = linha({ resultado: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru", clienteNome: "Cliente Novo" } });
  const dup = derivarRegistrosMonitoramento(base, USER, {
    marcacoesDoLote: [{ mensagemId: "OUTRA", clienteNome: "Cliente Antigo", corretorNome: "Corretor B" }],
  });
  ok(dup.alertas.length === 1 && dup.alertas[0].tipo === "duplicidade", "7. cliente diferente no mesmo lote → alerta de duplicidade");
  ok(!/Cliente/.test(dup.alertas[0].resumo), "7. resumo SEM nome de cliente");
  const mesmo = derivarRegistrosMonitoramento(base, USER, {
    marcacoesDoLote: [{ mensagemId: "OUTRA", clienteNome: "Cliente Novo", corretorNome: "Corretor B" }],
  });
  ok(mesmo.alertas.length === 0, "7. mesmo cliente repetindo → sem alerta");
  const semCliente = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru" } }),
    USER,
    { marcacoesDoLote: [{ mensagemId: "OUTRA", clienteNome: null, corretorNome: "Corretor B" }] }
  );
  ok(semCliente.alertas.length === 1, "7. sem cliente: corretor diferente → alerta");
  const mesmoCorretor = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru" } }),
    USER,
    { marcacoesDoLote: [{ mensagemId: "OUTRA", clienteNome: null, corretorNome: "Corretor A" }] }
  );
  ok(mesmoCorretor.alertas.length === 0, "7. mesmo corretor repetindo → sem alerta");
}

// ── 8) divergência com o mapa oficial → só alerta ─────────────
{
  const d = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "marcacao", chave: "2-57", empreendimento: "Chácara Cumaru" } }),
    USER,
    { statusLoteCadastro: "vendido" }
  );
  ok(d.alertas.length === 1 && d.alertas[0].tipo === "lote_indisponivel_marcado", "8. lote vendido no cadastro + marcação nova → alerta de divergência");
  ok(d.marcacoes.length === 1 && d.marcacoes[0].estado === "aguardando_confirmacao", "8. a marcação fica aguardando (quem decide é o Rafael)");
}

// ── 9) importado e sem_marcacao não derivam nada ──────────────
{
  const imp = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "venda", chave: "2-57", origem: "importado" } }),
    USER
  );
  ok(imp.marcacoes.length === 0 && imp.alertas.length === 0, "9. importado nunca vira marcação");
  const sem = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "sem_marcacao" } }),
    USER
  );
  ok(sem.marcacoes.length + sem.alertas.length + sem.mapas.length === 0, "9. sem_marcacao não deriva");
}

// ── 10) etiqueta: uma marcação por lote ───────────────────────
{
  const d = derivarRegistrosMonitoramento(
    linha({
      resultado: {
        tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru",
        etiqueta: { empreendimento: "Chácara Cumaru", itens: [{ quadra: "2", lote: "58" }, { quadra: "2", lote: "59" }] },
      },
    }),
    USER
  );
  ok(d.marcacoes.length === 3, "10. principal + 2 da etiqueta");
  ok(d.marcacoes[1].id === "120@g.us:MSG1:etq:2-58" && d.marcacoes[1].data.origem === "etiqueta", "10. id/origem da etiqueta");
}

// ── 11) gravação idempotente (derivar+gravar 2x) ─────────────
{
  const fake = criarSupabaseFalso();
  const l = linha({ resultado: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru" } });
  const d = derivarRegistrosMonitoramento(l, USER);
  await gravarDerivacaoMonitoramento(fake, d);
  await gravarDerivacaoMonitoramento(fake, d);
  ok(fake.tabelas.mon_marcacoes.size === 1, "11. 2x a mesma venda = 1 marcação");
  ok(fake.tabelas.mon_historico.size === 1, "11. 2x = 1 histórico");
  // Replay com a mensagem APAGADA depois: a marcação muda de
  // estado (upsert atualiza), sem criar linha nova.
  const dApagada = derivarRegistrosMonitoramento(
    linha({ resultado: { tipo: "revisao", motivo: "mensagem_apagada", chave: "2-57", marcacaoAnterior: { tipo: "venda", chave: "2-57" } } }),
    USER
  );
  await gravarDerivacaoMonitoramento(fake, dApagada);
  ok(fake.tabelas.mon_marcacoes.size === 1 && fake.tabelas.mon_marcacoes.get(l.id)?.estado === "cancelada", "11. apagada atualiza a MESMA linha pra cancelada");
  ok(fake.tabelas.mon_alertas.size === 1, "11. alerta de revisão gravado uma vez");
  // O alerta NÃO volta a pendente se já foi resolvido:
  fake.tabelas.mon_alertas.get("rev:120@g.us:MSG1").estado = "resolvido";
  await gravarDerivacaoMonitoramento(fake, dApagada);
  ok(fake.tabelas.mon_alertas.get("rev:120@g.us:MSG1")?.estado === "resolvido", "11. alerta resolvido não é sobrescrito");
}

// ── 12) mapa substituído não anda pra trás ────────────────────
{
  const fake = criarSupabaseFalso();
  const lSub = linha({ tipo_midia: "documento", resultado: { tipo: "documento_mapa" }, documento: { nomeArquivo: "x.pdf", status: "substituido" } });
  await gravarDerivacaoMonitoramento(fake, derivarRegistrosMonitoramento(lSub, USER));
  const lPend = linha({ tipo_midia: "documento", resultado: { tipo: "documento_mapa" }, documento: { nomeArquivo: "x.pdf", status: "pendente" } });
  await gravarDerivacaoMonitoramento(fake, derivarRegistrosMonitoramento(lPend, USER));
  ok(fake.tabelas.mon_mapas_versoes.get(lSub.id)?.status === "substituida", "12. substituída não volta a aguardando");
  // E o caminho normal anda pra frente:
  const fake2 = criarSupabaseFalso();
  await gravarDerivacaoMonitoramento(fake2, derivarRegistrosMonitoramento(lPend, USER));
  await gravarDerivacaoMonitoramento(fake2, derivarRegistrosMonitoramento(lSub, USER));
  ok(fake2.tabelas.mon_mapas_versoes.get(lSub.id)?.status === "substituida", "12. aguardando → substituída quando o mais novo chega");
}

// ── 13) sincronização: editada sem marcação → corrigida ───────
{
  const fake = criarSupabaseFalso();
  const l = linha({ resultado: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru", clienteNome: "Cliente X" } });
  fake.tabelas.mon_mensagens.set(l.id, { ...l, user_id: USER });
  await gravarDerivacaoMonitoramento(fake, derivarRegistrosMonitoramento(l, USER));
  ok(fake.tabelas.mon_marcacoes.get(l.id)?.estado === "aguardando_confirmacao", "13. antes da edição: aguardando");
  // A mensagem é EDITADA e a classificação nova não é marcação:
  fake.tabelas.mon_mensagens.set(l.id, { ...l, user_id: USER, resultado: { tipo: "sem_marcacao" } });
  await sincronizarMensagemNasTabelas(fake, USER, l.id);
  ok(fake.tabelas.mon_marcacoes.get(l.id)?.estado === "corrigida", "13. editada sem marcação → antiga vira corrigida (não some)");
  // Sincronizar de novo não muda mais nada:
  await sincronizarMensagemNasTabelas(fake, USER, l.id);
  ok(fake.tabelas.mon_marcacoes.size === 1, "13. sincronização repetida é idempotente");
  // E o cliente gravado ao vivo sobrevive a uma sincronização
  // (o resultado do banco não carrega clienteNome):
  const l2 = linha({ id: "120@g.us:MSG2", mensagem_id: "MSG2", resultado: { tipo: "venda", chave: "3-5", empreendimento: "Chácara Cumaru" } });
  fake.tabelas.mon_mensagens.set(l2.id, { ...l2, user_id: USER });
  await gravarDerivacaoMonitoramento(fake, derivarRegistrosMonitoramento(
    linha({ id: "120@g.us:MSG2", mensagem_id: "MSG2", resultado: { tipo: "venda", chave: "3-5", empreendimento: "Chácara Cumaru", clienteNome: "Cliente Y" } }),
    USER
  ));
  await sincronizarMensagemNasTabelas(fake, USER, l2.id);
  ok(fake.tabelas.mon_marcacoes.get(l2.id)?.cliente_nome === "Cliente Y", "13. sincronização preserva o cliente gravado ao vivo");
}

// ── 14) EXPANSÃO POR LOTE na derivação (reconciliação 23/12) ──
// A mensagem do Max Igor das 11:38 marcou 4 lotes e o resultado
// só guardou o primeiro (2-56): a tabela tem que ganhar UMA
// LINHA POR LOTE, senão o Painel conta mensagem onde o Rafael
// conta lote.
{
  const l = linha({
    texto_original: "Lote 56, 55,54, 53 \nQuadra 02 \nCumaru \nVendido",
    resultado: { tipo: "venda", chave: "2-56", confianca: "alta", empreendimento: "Chácara Cumaru" },
  });
  const d = derivarRegistrosMonitoramento(l, USER);
  ok(d.marcacoes.length === 4, `14. venda em lista gera 4 marcações (veio ${d.marcacoes.length})`);
  ok(
    d.marcacoes.map((m) => m.id).join("|") ===
      [l.id, `${l.id}:2-55`, `${l.id}:2-54`, `${l.id}:2-53`].join("|"),
    "14. ids determinísticos: mensagem + mensagem:chave"
  );
  ok(
    d.marcacoes.every((m) => m.estado === "aguardando_confirmacao" && m.tipo === "venda" && m.mensagem_id === l.id),
    "14. todas aguardando confirmação, ligadas à mesma mensagem"
  );
  // Idempotência: derivar de novo produz os MESMOS ids.
  const d2 = derivarRegistrosMonitoramento(l, USER);
  ok(
    JSON.stringify(d2.marcacoes.map((m) => m.id)) === JSON.stringify(d.marcacoes.map((m) => m.id)),
    "14. derivação repetida = mesmos ids (sem duplicar)"
  );
  // Reserva em lista: cada lote ganha o próprio relógio.
  const lr = linha({
    id: "120@g.us:MSG9",
    mensagem_id: "MSG9",
    texto_original: "Lote 60, 59, 58, 57\nChácara cumaru \nVendido",
    resultado: { tipo: "marcacao", chave: "2-60", origem: "quadra_deduzida", empreendimento: "Chácara Cumaru" },
  });
  const dr = derivarRegistrosMonitoramento(lr, USER);
  ok(
    dr.marcacoes.length === 4 && dr.marcacoes.every((m) => m.expira_em !== null),
    "14. reserva em lista: 4 linhas, cada uma com expira_em"
  );
  // Trava de fé: texto que não bate com a chave gravada NÃO
  // inventa lote — fica só a principal.
  const lx = linha({
    texto_original: "conversa qualquer sem lote nenhum",
    resultado: { tipo: "venda", chave: "2-57", empreendimento: "Chácara Cumaru" },
  });
  const dx = derivarRegistrosMonitoramento(lx, USER);
  ok(dx.marcacoes.length === 1 && dx.marcacoes[0].chave === "2-57", "14. sem lista no texto, só a chave gravada");
}

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da persistência do Monitoramento passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
