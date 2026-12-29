// ─────────────────────────────────────────────────────────────────────────────
// Testes da APLICAÇÃO AUTOMÁTICA DE MAPAS (rodada 27/12/2026,
// ordem do Rafael): leitura LIMPA de mapa de grupo aplica
// SOZINHA no cadastro — a versão aplicada vira "oficial", as
// anteriores do mesmo empreendimento viram "substituída" (só a
// mais nova fica vigente) e o estado do cadastro ANTES de
// aplicar fica guardado em mon_historico (backup_pre_mapa).
// LEITURA PARCIAL (28/12/2026): a incerteza não bloqueia mais o
// mapa inteiro — aplica o que leu com certeza, os lotes
// duvidosos ficam de fora (Revisão) e o parcial vai gravado na
// leitura pra fila avisar com o motivo real (caso B).
//
// Rodar: ./node_modules/.bin/tsx server/mapaAplicacaoAutomatica.test.ts
//
// Supabase FALSO em memória, dados sintéticos — nenhuma escrita
// no banco real. O dublê e as fixtures seguem o padrão de
// mapaLeituraServidor.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

import {
  processarMapaVersaoServidor,
  montarBackupDoCadastro,
  versaoQueDeveSerVigente,
  versaoSubstituidaParaRestaurar,
  planoDeRetencao,
} from "./mapaLeituraServidor.js";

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

// ── Supabase falso (mesmo contrato do teste da leitura) ─────
type Tabela = Map<string, any>;
function criarSupabaseFalso() {
  const tabelas: Record<string, Tabela> = {
    mon_mensagens: new Map(),
    mon_marcacoes: new Map(),
    mon_mapas_versoes: new Map(),
    mon_historico: new Map(),
    empreendimentos: new Map(),
  };
  const arquivos = new Map<string, Uint8Array>();
  const updates: Record<string, number> = {};
  function consulta(tabela: string) {
    const filtros: Array<(r: any) => boolean> = [];
    let modo: "select" | "insert" | "upsert" | "update" | "delete" = "select";
    let payload: any = null;
    let opcoes: any = null;
    const executar = () => {
      const tab = tabelas[tabela];
      if (modo === "upsert" || modo === "insert") {
        const linhas = Array.isArray(payload) ? payload : [payload];
        for (const l of linhas) {
          if (tab.has(l.id) && (opcoes?.ignoreDuplicates || modo === "insert")) {
            continue;
          }
          tab.set(l.id, { ...(tab.get(l.id) || {}), ...l });
        }
        return { data: null, error: null };
      }
      if (modo === "update") {
        updates[tabela] = (updates[tabela] || 0) + 1;
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) tab.set(id, { ...r, ...payload });
        }
        return { data: null, error: null };
      }
      if (modo === "delete") {
        for (const [id, r] of [...tab]) {
          if (filtros.every((f) => f(r))) tab.delete(id);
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
      insert: (l: any) => {
        modo = "insert";
        payload = l;
        return builder;
      },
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
      delete: () => {
        modo = "delete";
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
      then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
    };
    return builder;
  }
  return {
    tabelas,
    arquivos,
    updates,
    from: (t: string) => consulta(t),
    storage: {
      from: (bucket: string) => ({
        remove: async (paths: string[]) => {
          for (const p of paths) arquivos.delete(`${bucket}/${p}`);
          return { data: [], error: null };
        },
        download: async (path: string) => {
          const bytes = arquivos.get(`${bucket}/${path}`);
          if (!bytes) {
            return { data: null, error: { message: "objeto não encontrado" } };
          }
          return {
            data: {
              arrayBuffer: async () =>
                bytes.buffer.slice(
                  bytes.byteOffset,
                  bytes.byteOffset + bytes.byteLength
                ),
            },
            error: null,
          };
        },
      }),
    },
  };
}

// ── Fixtures ────────────────────────────────────────────────
const USER = "00000000-0000-0000-0000-000000000001";
const VERMELHO = { r: 220, g: 38, b: 38 };
const VERDE = { r: 34, g: 197, b: 94 };
const CINZA = { r: 128, g: 128, b: 128 };

function cadastroPaes() {
  return {
    id: "emp-paes",
    data: {
      nome: "PAES DE CARVALHO",
      mapaPontos: [
        { quadra: "40", lote: "9", status: "reservado", xPercent: 20, yPercent: 30, historico: [] as any[] },
        { quadra: "40", lote: "10", status: "reservado", xPercent: 40, yPercent: 30, historico: [] as any[] },
        { quadra: "40", lote: "11", status: "reservado", xPercent: 60, yPercent: 30, historico: [] as any[] },
        { quadra: "40", lote: "12", status: "disponivel", xPercent: 80, yPercent: 30, historico: [] as any[] },
      ],
      lotesInfo: {
        "40-9": { status: "reservado", clienteNome: "Cliente Sintético" },
        "40-12": { status: "disponivel" },
      },
    },
  };
}

function semearMapa(
  fake: ReturnType<typeof criarSupabaseFalso>,
  opts: {
    id: string;
    recebida: string;
    statusDoc?: string;
    statusVersao?: string;
    processadoEm?: string;
  }
) {
  const { id, recebida } = opts;
  fake.tabelas.mon_mensagens.set(id, {
    id,
    user_id: USER,
    grupo_jid: "120363@g.us",
    mensagem_id: id.split(":").pop(),
    remetente_nome: "Corretor do grupo",
    texto_original: "",
    tipo_midia: "documento",
    recebida_em: recebida,
    resultado: { tipo: "documento_mapa" },
    documento: {
      empreendimento: "PAES DE CARVALHO",
      nomeArquivo: "Mapa de Lotes.pdf",
      bucket: "monitoramento-pdfs",
      storagePath: `grupo/${id}/mapa.pdf`,
      arquivoSalvo: true,
      status: opts.statusDoc || "pendente",
      mimeType: "application/pdf",
      ...(opts.processadoEm ? { processadoEm: opts.processadoEm } : {}),
    },
  });
  fake.tabelas.mon_mapas_versoes.set(id, {
    id,
    user_id: USER,
    empreendimento_id: "PAES DE CARVALHO",
    arquivo_nome: "Mapa de Lotes.pdf",
    arquivo_url: `monitoramento-pdfs/grupo/${id}/mapa.pdf`,
    status: opts.statusVersao || "aguardando_aprovacao",
    leitura: opts.processadoEm ? { processadoEm: opts.processadoEm } : {},
    created_at: recebida,
  });
  fake.arquivos.set(
    `monitoramento-pdfs/grupo/${id}/mapa.pdf`,
    new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
  );
}

function semearMarcacao(
  fake: ReturnType<typeof criarSupabaseFalso>,
  m: Record<string, any>
) {
  fake.tabelas.mon_marcacoes.set(m.id, {
    user_id: USER,
    mensagem_id: m.id,
    empreendimento_id: "PAES DE CARVALHO",
    estado: "aguardando_confirmacao",
    confirmada_em: null,
    expira_em: null,
    data: {},
    ...m,
  });
}

function renderizarFalso(pontos: any[], cores: Record<string, any>) {
  return async (_bytes: Uint8Array) => ({
    amostrar: (x: number, y: number) => {
      for (const p of pontos) {
        if (Math.abs(x - p.xPercent) < 3 && Math.abs(y - p.yPercent) < 3) {
          return cores[`${p.quadra}-${p.lote}`] ?? VERDE;
        }
      }
      return { r: 255, g: 255, b: 255 };
    },
    largura: 1000,
    altura: 700,
    retangulo: { x0: 0, y0: 0, x1: 1, y1: 1 },
  });
}

function pontoDo(fake: any, quadra: string, lote: string) {
  return fake.tabelas.empreendimentos
    .get("emp-paes")
    .data.mapaPontos.find((p: any) => p.quadra === quadra && p.lote === lote);
}

// ══ A) Mapa LIMPO aplica sozinho: oficial + substituídas + backup ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  // Duas versões anteriores do MESMO empreendimento ainda
  // "ativas": uma já processada mas parada em aguardando (o
  // buraco antigo) e uma oficial de uma aplicação anterior.
  const ANTIGA1 = "120363@g.us:MAPA-ANTIGO-1";
  semearMapa(fake, {
    id: ANTIGA1,
    recebida: "2026-12-23T09:00:00.000Z",
    statusDoc: "processado",
    processadoEm: "2026-12-23T10:00:00.000Z",
  });
  const ANTIGA2 = "120363@g.us:MAPA-ANTIGO-2";
  semearMapa(fake, {
    id: ANTIGA2,
    recebida: "2026-12-23T15:00:00.000Z",
    statusDoc: "processado",
    statusVersao: "oficial",
    processadoEm: "2026-12-23T16:00:00.000Z",
  });
  const NOVO = "120363@g.us:MAPA-NOVO";
  semearMapa(fake, { id: NOVO, recebida: "2026-12-24T15:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:VENDA1",
    tipo: "venda",
    quadra: "40",
    lote: "9",
    chave: "40-9",
    ocorrida_em: "2026-12-23T14:32:00.000Z",
  });
  const r = await processarMapaVersaoServidor(fake, USER, NOVO, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
  });
  ok(r.ok && r.confirmados === 1, `A. mapa limpo aplicou sozinho (venda confirmada): ${JSON.stringify(r)}`);
  ok(pontoDo(fake, "40", "9").status === "vendido", "A. bolinha virou vendido sem ninguém aprovar");
  const versaoNova = fake.tabelas.mon_mapas_versoes.get(NOVO);
  ok(
    versaoNova.status === "oficial" &&
      versaoNova.leitura.aplicadoEm === "2026-12-24T16:00:00.000Z",
    "A. versão aplicada virou OFICIAL com aplicadoEm"
  );
  ok(r.substituidas === 2, `A. resumo contou 2 substituídas: ${r.substituidas}`);
  // RETENÇÃO (decisão do Rafael): a imediatamente anterior
  // (ANTIGA2) fica como BACKUP, marcada substituída; a mais
  // antiga que as duas (ANTIGA1) é APAGADA — linha e PDF.
  ok(
    fake.tabelas.mon_mapas_versoes.get(ANTIGA2).status === "substituida",
    "A. versão imediatamente anterior ficou como backup (substituída)"
  );
  ok(
    fake.tabelas.mon_mapas_versoes.get(ANTIGA1) === undefined &&
      !fake.arquivos.has(`monitoramento-pdfs/grupo/${ANTIGA1}/mapa.pdf`) &&
      fake.arquivos.has(`monitoramento-pdfs/grupo/${ANTIGA2}/mapa.pdf`),
    "A. retenção apagou a mais antiga (linha + PDF) e manteve o backup"
  );
  ok(
    r.retencao?.apagadas === 1 && r.retencao?.pdfsApagados === 1,
    `A. resumo da retenção (1 linha + 1 PDF): ${JSON.stringify(r.retencao)}`
  );
  ok(
    [...fake.tabelas.mon_historico.values()].some(
      (h: any) => h.acao === "versao_apagada_retencao" && h.entidade_id === ANTIGA1
    ),
    "A. histórico registrou o apagamento da retenção"
  );
  for (const antiga of [ANTIGA1, ANTIGA2]) {
    const docAnt = fake.tabelas.mon_mensagens.get(antiga).documento;
    ok(
      docAnt.status === "substituido" &&
        docAnt.substituidoPor === "Mapa de Lotes.pdf" &&
        !!docAnt.processadoEm,
      `A. documento da anterior (${antiga.split(":").pop()}) marcado substituído, sem perder o processadoEm`
    );
  }
  const vigentes = [...fake.tabelas.mon_mapas_versoes.values()].filter(
    (v: any) => v.status !== "substituida"
  );
  ok(
    vigentes.length === 1 && vigentes[0].id === NOVO,
    "A. só a versão mais nova ficou vigente"
  );
  // Cópia de segurança: estado ANTES da aplicação.
  const backup = fake.tabelas.mon_historico.get(
    `hist:empreendimento:emp-paes:backup:${NOVO}`
  );
  ok(
    !!backup && backup.acao === "backup_pre_mapa" && backup.entidade === "empreendimento",
    "A. backup gravado em mon_historico (backup_pre_mapa)"
  );
  const pontoBackup = backup?.detalhe?.mapaPontos?.find(
    (p: any) => p.quadra === "40" && p.lote === "9"
  );
  ok(
    pontoBackup?.status === "reservado" && !("historico" in pontoBackup),
    "A. backup guarda o status de ANTES (reservado), sem o histórico da bolinha"
  );
  ok(
    backup?.detalhe?.lotesInfo?.["40-9"]?.clienteNome === "Cliente Sintético" &&
      backup?.detalhe?.mapaMensagemId === NOVO,
    "A. backup inclui as fichas (lotesInfo) e o mapa que aplicou"
  );
  ok(
    [...fake.tabelas.mon_historico.values()].filter(
      (h: any) => h.acao === "substituida"
    ).length === 2,
    "A. histórico registrou as duas substituições"
  );
}

// ══ B) Leitura PARCIAL (28/12/2026): aplica o certo, o
// duvidoso fica de fora (Revisão) ═══════════════════════════
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-INCERTO";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-24T15:00:00.000Z" });
  semearMarcacao(fake, {
    id: "120363@g.us:VENDA-INCERTA",
    tipo: "venda",
    quadra: "40",
    lote: "9",
    chave: "40-9",
    ocorrida_em: "2026-12-23T14:32:00.000Z",
  });
  // O lote da marcação sai CINZA (sem cor clara): a validação
  // grossa passa (1 de 4), mas esse lote NÃO tem leitura segura.
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": CINZA }),
  });
  ok(
    r.ok && r.incertos === 1 &&
      r.parcial?.incertosLeitura.join(",") === "40-9" &&
      r.parcial?.incertosMarcacoes === 1,
    `B. leitura parcial aplicou e registrou o parcial: ${JSON.stringify(r.parcial)}`
  );
  ok(
    pontoDo(fake, "40", "9").status === "reservado" &&
      fake.tabelas.mon_marcacoes.get("120363@g.us:VENDA-INCERTA").estado ===
        "aguardando_confirmacao",
    "B. o lote incerto NÃO foi tocado: bolinha segue reservada e a marcação segue aberta (Revisão)"
  );
  const versao = fake.tabelas.mon_mapas_versoes.get(MAPA);
  const doc = fake.tabelas.mon_mensagens.get(MAPA).documento;
  ok(
    versao.status === "oficial" &&
      versao.leitura.leituraServidor?.parcial?.incertosLeitura.join(",") === "40-9" &&
      versao.leitura.pendenteConferencia === undefined &&
      !!versao.leitura.processadoEm,
    "B. versão aplicada (oficial) com o parcial gravado na leitura, sem pendenteConferencia"
  );
  ok(
    doc.leituraServidor?.parcial?.incertosMarcacoes === 1 && !!doc.processadoEm,
    "B. parcial também no documento da mensagem (é dele que a fila monta o aviso honesto)"
  );
  ok(
    ![...fake.tabelas.mon_historico.values()].some(
      (h: any) => h.acao === "leitura_incerta"
    ) &&
      [...fake.tabelas.mon_historico.values()].some(
        (h: any) => h.acao === "lida"
      ),
    "B. histórico ganhou a leitura aplicada, sem leitura_incerta"
  );
}

// ══ C) Mapa limpo sem mudança: aplica (oficial) e não gera backup ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-QUIETO";
  semearMapa(fake, { id: MAPA, recebida: "2026-12-24T15:00:00.000Z" });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-24T16:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {}),
  });
  const versao = fake.tabelas.mon_mapas_versoes.get(MAPA);
  ok(
    r.ok && versao.status === "oficial",
    `C. mapa limpo sem mudança também fica oficial: ${JSON.stringify(r)}`
  );
  ok(
    ![...fake.tabelas.mon_historico.values()].some(
      (h: any) => h.acao === "backup_pre_mapa"
    ) && (fake.updates.empreendimentos || 0) === 0,
    "C. sem gravação no cadastro, sem backup"
  );
}

// ══ D) montarBackupDoCadastro (puro) ═══════════════════════
{
  const data = {
    mapaPontos: [
      { quadra: "1", lote: "2", status: "vendido", xPercent: 10, yPercent: 20, historico: [{ tipo: "x" }] },
    ],
    lotesInfo: { "1-2": { status: "vendido" } },
  };
  const b = montarBackupDoCadastro(data, "msg-1", "2026-12-27T00:00:00.000Z");
  ok(
    b.mapaPontos[0].status === "vendido" &&
      b.mapaPontos[0].xPercent === 10 &&
      !("historico" in b.mapaPontos[0]) &&
      b.lotesInfo["1-2"].status === "vendido" &&
      b.mapaMensagemId === "msg-1",
    "D. backup: ponto sem histórico, com status/posição; fichas copiadas"
  );
  const vazio = montarBackupDoCadastro({}, "msg-2", "2026-12-27T00:00:00.000Z");
  ok(
    Array.isArray(vazio.mapaPontos) && vazio.mapaPontos.length === 0 &&
      Object.keys(vazio.lotesInfo).length === 0,
    "D. cadastro sem pontos/fichas → backup vazio válido"
  );
}

// ══ E) Vigência por definição + plano de retenção (puros) ══
{
  const vs = [
    { id: "v1", status: "oficial", created_at: "2026-12-20T00:00:00.000Z" },
    { id: "v2", status: "substituida", created_at: "2026-12-22T00:00:00.000Z" },
    { id: "v3", status: "substituida", created_at: "2026-12-24T00:00:00.000Z" },
  ];
  ok(versaoQueDeveSerVigente(vs)?.id === "v3", "E. a vigente por definição é a mais nova");
  ok(
    versaoSubstituidaParaRestaurar(vs)?.id === "v3",
    "E. anomalia detectada: a mais nova está substituída sem nada por cima"
  );
  const comRejeitada = [
    ...vs,
    { id: "v4", status: "rejeitada", created_at: "2026-12-26T00:00:00.000Z" },
  ];
  ok(
    versaoQueDeveSerVigente(comRejeitada)?.id === "v3",
    "E. rejeitada não vira vigente: vale a mais nova utilizável"
  );
  ok(
    versaoSubstituidaParaRestaurar([
      { id: "v1", status: "oficial", created_at: "2026-12-20T00:00:00.000Z" },
    ]) === null,
    "E. vigente oficial não é anomalia"
  );
  const quatro = [
    { id: "v0", status: "substituida", created_at: "2026-12-18T00:00:00.000Z" },
    ...vs,
  ];
  const plano = planoDeRetencao(quatro);
  ok(
    plano.manter.join(",") === "v3,v2" && plano.apagar.join(",") === "v1,v0",
    `E. retenção: ficam a mais nova + a anterior; apagam as demais: ${JSON.stringify(plano)}`
  );
  ok(planoDeRetencao(vs.slice(0, 2)).apagar.length === 0, "E. com 2 versões, nada apaga");
  ok(
    !planoDeRetencao(quatro, "v0").apagar.includes("v0"),
    "E. a versão protegida (a que aplicou) nunca é apagada"
  );
}

// ══ F) Anomalia: a MAIS NOVA está "substituída" → o fluxo restaura ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const VELHO = "120363@g.us:MAPA-VELHO";
  semearMapa(fake, { id: VELHO, recebida: "2026-12-20T09:00:00.000Z" });
  // O caso dos 5 empreendimentos: ATÉ a mais nova está
  // "substituída" — nenhuma vigente.
  const NOVO = "120363@g.us:MAPA-MAIS-NOVO";
  semearMapa(fake, {
    id: NOVO,
    recebida: "2026-12-26T09:00:00.000Z",
    statusDoc: "substituido",
    statusVersao: "substituida",
  });
  const r = await processarMapaVersaoServidor(fake, USER, VELHO, {
    agora: () => new Date("2026-12-26T12:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {}),
  });
  const versaoNova = fake.tabelas.mon_mapas_versoes.get(NOVO);
  ok(
    r.ok && r.vigenteRestaurada === true,
    `F. aplicação restaurou a vigente anômala: ${JSON.stringify(r)}`
  );
  ok(
    versaoNova.status === "aguardando_aprovacao" &&
      !!versaoNova.leitura.vigenteRestauradaEm,
    "F. a mais nova voltou a ser vigente (aguardando_aprovacao; nunca tinha aplicado)"
  );
  ok(
    fake.tabelas.mon_mensagens.get(NOVO).documento.status === "pendente",
    "F. documento da mais nova saiu de substituído pra pendente"
  );
  ok(
    fake.tabelas.mon_mapas_versoes.get(VELHO).status === "oficial" &&
      fake.tabelas.mon_mapas_versoes.size === 2,
    "F. a aplicada ficou oficial e a retenção manteve as duas versões"
  );
  ok(
    [...fake.tabelas.mon_historico.values()].some(
      (h: any) => h.acao === "vigente_restaurada" && h.entidade_id === NOVO
    ),
    "F. histórico registrou a restauração da vigente"
  );
}

// ══ G) Guarda: aplicar uma versão ANTIGA não substitui a mais nova ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const ANTIGO = "120363@g.us:MAPA-G-ANTIGO";
  semearMapa(fake, { id: ANTIGO, recebida: "2026-12-18T09:00:00.000Z" });
  const VELHO = "120363@g.us:MAPA-G-VELHO";
  semearMapa(fake, { id: VELHO, recebida: "2026-12-20T09:00:00.000Z" });
  const NOVO = "120363@g.us:MAPA-G-NOVO";
  semearMapa(fake, { id: NOVO, recebida: "2026-12-26T09:00:00.000Z" });
  const r = await processarMapaVersaoServidor(fake, USER, VELHO, {
    agora: () => new Date("2026-12-26T12:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {}),
  });
  ok(
    r.ok && r.substituidas === 1,
    `G. só a mais antiga foi substituída (a mais nova, nunca): ${JSON.stringify(r)}`
  );
  ok(
    fake.tabelas.mon_mapas_versoes.get(NOVO).status === "aguardando_aprovacao" &&
      fake.tabelas.mon_mapas_versoes.get(VELHO).status === "oficial",
    "G. a mais nova segue vigente (aguardando) mesmo com a aplicação de uma antiga"
  );
  ok(
    fake.tabelas.mon_mapas_versoes.get(ANTIGO) === undefined &&
      r.retencao?.apagadas === 1,
    "G. retenção apagou a que passou de mais nova + backup"
  );
  ok(r.vigenteRestaurada === false, "G. sem anomalia, nada foi restaurado");
}

// ══ H) Retenção em sequência: entram 4 versões, restam 2 ══
{
  const fake = criarSupabaseFalso();
  const emp = cadastroPaes();
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const ids = ["MAPA-H-1", "MAPA-H-2", "MAPA-H-3", "MAPA-H-4"].map(
    (s) => `120363@g.us:${s}`
  );
  const recebidas = [
    "2026-12-20T09:00:00.000Z",
    "2026-12-22T09:00:00.000Z",
    "2026-12-24T09:00:00.000Z",
    "2026-12-26T09:00:00.000Z",
  ];
  const processar = (i: number) =>
    processarMapaVersaoServidor(fake, USER, ids[i], {
      agora: () => new Date(recebidas[i]),
      renderizar: renderizarFalso(emp.data.mapaPontos, {}),
    });
  semearMapa(fake, { id: ids[0], recebida: recebidas[0] });
  await processar(0);
  semearMapa(fake, { id: ids[1], recebida: recebidas[1] });
  const r2 = await processar(1);
  ok(
    r2.ok &&
      fake.tabelas.mon_mapas_versoes.size === 2 &&
      (r2.retencao?.apagadas || 0) === 0,
    "H. com 2 versões (vigente + backup), nada é apagado ainda"
  );
  semearMapa(fake, { id: ids[2], recebida: recebidas[2] });
  await processar(2);
  semearMapa(fake, { id: ids[3], recebida: recebidas[3] });
  const r4 = await processar(3);
  const restantes = [...fake.tabelas.mon_mapas_versoes.keys()].sort();
  ok(
    r4.ok && restantes.join("|") === [ids[2], ids[3]].sort().join("|"),
    `H. entraram 4 versões seguidas, restaram 2: ${restantes.join(", ")}`
  );
  ok(
    fake.tabelas.mon_mapas_versoes.get(ids[3]).status === "oficial" &&
      fake.tabelas.mon_mapas_versoes.get(ids[2]).status === "substituida",
    "H. a mais nova é a vigente (oficial); o backup é a imediatamente anterior"
  );
  ok(
    !fake.arquivos.has(`monitoramento-pdfs/grupo/${ids[0]}/mapa.pdf`) &&
      !fake.arquivos.has(`monitoramento-pdfs/grupo/${ids[1]}/mapa.pdf`) &&
      fake.arquivos.has(`monitoramento-pdfs/grupo/${ids[2]}/mapa.pdf`) &&
      fake.arquivos.has(`monitoramento-pdfs/grupo/${ids[3]}/mapa.pdf`),
    "H. PDFs das apagadas sumiram do bucket; os das mantidas ficaram"
  );
  ok(
    [...fake.tabelas.mon_historico.values()].filter(
      (h: any) => h.acao === "versao_apagada_retencao"
    ).length === 2,
    "H. histórico registrou os dois apagamentos da retenção"
  );
}

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da aplicação automática de mapas passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
