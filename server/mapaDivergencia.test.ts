// ─────────────────────────────────────────────────────────────────────────────
// Testes do SELO DE DIVERGÊNCIA (pedido do Rafael, 27/12/2026 —
// desenho aprovado na prévia v2):
//
//   Mapa oficial lê AZUL um lote vendido COM venda confirmada
//   (venda registrada no sistema ou marcação de corretor já
//   confirmada) → o sistema NÃO reverte: o lote fica VENDIDO e
//   a bolinha ganha a marca `divergencia`
//   (tipo "mapa_azul_venda_confirmada", quem vendeu, a cor de
//   quem vendeu, quando o mapa chegou). Sem venda confirmada,
//   vale a lei de sempre: reverte + alerta. Mapa VERMELHO
//   posterior no lote marcado confirma a venda e LIMPA a marca.
//
//   A cor de quem vendeu sai da configuração de corretores; a do
//   dono (Rafael) é PRETA na exibição (#111827) — o cinza de
//   COR_DO_DONO é só a chave de identidade dele.
//
// Rodar: ./node_modules/.bin/tsx server/mapaDivergencia.test.ts
//
// Supabase FALSO em memória, dados sintéticos — nenhuma escrita
// no banco real (o dublê segue o padrão de mapaLei.test.ts).
// ─────────────────────────────────────────────────────────────────────────────

import {
  processarMapaVersaoServidor,
  montarEvidenciasDivergencia,
  vendaConfirmadaDoLote,
  type EvidenciasDivergencia,
} from "./mapaLeituraServidor.js";
import {
  COR_DO_DONO,
  COR_EXIBICAO_DONO,
  corDeExibicaoDoCorretor,
} from "../src/monitoramento/coresCorretor.js";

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

// ── Supabase falso (o mesmo dublê de mapaLei.test.ts) ───────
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
        const afetadas: any[] = [];
        for (const [id, r] of tab) {
          if (filtros.every((f) => f(r))) {
            tab.set(id, { ...r, ...payload });
            afetadas.push({ id });
          }
        }
        return { data: afetadas, error: null };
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
      gte: (c: string, v: any) => {
        filtros.push((r) => String(r[c]) >= String(v));
        return builder;
      },
      order: () => builder,
      limit: () => builder,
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
const ANTES = "2026-12-24T10:00:00.000Z";
const MAPA_EM = "2026-12-25T10:00:00.000Z";

function ponto(lote: string, status: string, att: string, extra: any = {}) {
  const n = Number(lote);
  return {
    quadra: "1",
    lote,
    status,
    xPercent: 5 + (n - 1) * 9,
    yPercent: 30,
    atualizadoEm: att,
    historico: [] as any[],
    ...extra,
  };
}

function semearMapa(
  fake: ReturnType<typeof criarSupabaseFalso>,
  opts: { id: string; recebida: string; nomeArquivo?: string }
) {
  const { id, recebida } = opts;
  const nomeArquivo = opts.nomeArquivo || "Mapa de Lotes.pdf";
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
      nomeArquivo,
      bucket: "monitoramento-pdfs",
      storagePath: `grupo/${id}/mapa.pdf`,
      arquivoSalvo: true,
      status: "pendente",
      mimeType: "application/pdf",
    },
  });
  fake.tabelas.mon_mapas_versoes.set(id, {
    id,
    user_id: USER,
    empreendimento_id: "PAES DE CARVALHO",
    arquivo_nome: nomeArquivo,
    arquivo_url: `monitoramento-pdfs/grupo/${id}/mapa.pdf`,
    status: "aguardando_aprovacao",
    leitura: {},
    created_at: recebida,
  });
  fake.arquivos.set(
    `monitoramento-pdfs/grupo/${id}/mapa.pdf`,
    new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
  );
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

function pontoDo(fake: any, empId: string, quadra: string, lote: string) {
  return fake.tabelas.empreendimentos
    .get(empId)
    .data.mapaPontos.find((p: any) => p.quadra === quadra && p.lote === lote);
}

// ══ A) Funções puras: evidência e cor ══
{
  const corDoNome = (nome: string) =>
    corDeExibicaoDoCorretor(nome === "Rafael Tavares" ? COR_DO_DONO : "#ffc400");
  const ev = montarEvidenciasDivergencia({
    vendas: [
      { id: "v-1", quadra: "36", lote: "8", vendedor: "Rafael Tavares", status: "ativa" },
      { id: "v-2", quadra: "36", lote: "9, 10", vendedor: "Rafael Tavares", status: "ativa" },
      { id: "v-3", quadra: "36", lote: "11", vendedor: "Daniel Andrade", status: "cancelada" },
      { id: "v-4", quadra: "36", lote: "12", vendedor: "Daniel Andrade", status: "concluida" },
    ],
    confirmadas: [
      { quadra: "36", lote: "12", corretor_nome: "Rafael Tavares" },
      { quadra: "36", lote: "13", corretor_nome: "Daniel Andrade" },
    ],
    corDoNome,
  });
  ok(ev.porChave.get("36-8")?.fonte === "venda" && ev.porChave.get("36-8")?.vendaId === "v-1",
    "A. venda registrada vira evidência do lote");
  ok(ev.porChave.has("36-9") && ev.porChave.has("36-10"),
    "A. venda de 2 lotes (\"9, 10\") gera evidência pros dois");
  ok(!ev.porChave.has("36-11"), "A. venda CANCELADA não é evidência");
  ok(ev.porChave.get("36-12")?.fonte === "venda" && ev.porChave.get("36-12")?.corretor === "Daniel Andrade",
    "A. havendo venda, a venda manda sobre a marcação confirmada do mesmo lote");
  ok(ev.porChave.get("36-13")?.fonte === "marcacao_confirmada",
    "A. sem venda, a marcação confirmada é a evidência");
  ok(ev.porChave.get("36-8")?.cor === COR_EXIBICAO_DONO && COR_EXIBICAO_DONO === "#111827",
    "A. a cor do Rafael na evidência é o PRETO de exibição (não o cinza da configuração)");
  ok(ev.porChave.get("36-12")?.cor === "#ffc400",
    "A. a cor de outro corretor passa como está");
  ok(corDeExibicaoDoCorretor(COR_DO_DONO) === "#111827" && corDeExibicaoDoCorretor("#ffc400") === "#ffc400" && corDeExibicaoDoCorretor(null) === null,
    "A. corDeExibicaoDoCorretor: dono → preto, demais intactas, vazio → vazio");

  const evVazia: EvidenciasDivergencia = { porChave: new Map() };
  ok(vendaConfirmadaDoLote({ quadra: "36", lote: "8", vendaId: "v-9" }, evVazia)?.vendaId === "v-9",
    "A. sem linha de venda, o vendaId gravado na bolinha já prova a venda");
  ok(vendaConfirmadaDoLote({ quadra: "36", lote: "8" }, evVazia) === null,
    "A. sem evidência nenhuma → null (vale a lei: reverte)");
  ok(vendaConfirmadaDoLote({ quadra: "36", lote: "8" }, ev)?.corretor === "Rafael Tavares",
    "A. a evidência do mapa é encontrada pela chave do lote");
}

// ══ B) Aplicação: azul protege quem tem venda confirmada ══
{
  const fake = criarSupabaseFalso();
  const emp = {
    id: "emp-div",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaPontos: [
        ponto("1", "indisponivel", ANTES, { vendaId: "v-1" }),
        ponto("2", "indisponivel", ANTES),
        ponto("3", "indisponivel", ANTES),
        ponto("4", "disponivel", ANTES),
      ],
      lotesInfo: {},
    },
  };
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-DIV";
  semearMapa(fake, { id: MAPA, recebida: MAPA_EM });
  const evidencias: EvidenciasDivergencia = {
    porChave: new Map([
      ["1-2", { corretor: "Rafael Tavares", cor: "#111827", fonte: "venda", vendaId: "v-2" }],
    ]),
  };
  // O mapa lê TUDO azul (verde no dublê = disponível).
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {}),
    evidencias,
  });
  ok(r.ok, `B. aplicação rodou: ${JSON.stringify(r)}`);
  const p1 = pontoDo(fake, "emp-div", "1", "1");
  const p2 = pontoDo(fake, "emp-div", "1", "2");
  const p3 = pontoDo(fake, "emp-div", "1", "3");
  ok(p1.status === "indisponivel" && p1.divergencia?.tipo === "mapa_azul_venda_confirmada" && p1.divergencia?.fonte === "venda",
    "B. azul + vendaId na bolinha → fica vendido COM o selo");
  ok(p2.status === "indisponivel" && p2.divergencia?.corretor === "Rafael Tavares" && p2.divergencia?.cor === "#111827",
    "B. azul + venda registrada → fica vendido, selo com quem vendeu e a cor dele (preta)");
  ok(p2.divergencia?.mapaMensagemId === MAPA && p2.divergencia?.mapaChegouEm === MAPA_EM,
    "B. o selo guarda qual mapa leu azul e quando ele chegou");
  ok(p3.status === "disponivel" && !p3.divergencia,
    "B. azul SEM venda confirmada → reverte como hoje (a lei), sem selo");
  ok((r.protegidos || []).join(",") === "1-1,1-2" && (r.revertidos || []).join(",") === "1-3",
    `B. resumo separa protegidos de revertidos: ${JSON.stringify({ protegidos: r.protegidos, revertidos: r.revertidos })}`);
  const alerta = [...fake.tabelas.mon_alertas.values()].find((a: any) => a.tipo === "mapa_divergente");
  ok(!!alerta && alerta.evidencias.lotes.join(",") === "1-3",
    "B. o alerta de divergência só lista quem REALMENTE voltou a disponível");
  ok(p1.historico.some((h: any) => h.tipo === "divergencia_mapa_azul") && p2.historico.some((h: any) => h.tipo === "divergencia_mapa_azul" && h.corretor === "Rafael Tavares"),
    "B. o histórico da bolinha registra o selo (e quem vendeu)");
  ok(fake.tabelas.empreendimentos.get("emp-div").data._versao === 2,
    "B. cadastro gravado uma vez, com a trava de versão (backup + trava intactos)");
}

// ══ C) Vermelho posterior limpa o selo; azul de novo atualiza ══
{
  const seloAntigo = {
    tipo: "mapa_azul_venda_confirmada",
    corretor: "Rafael Tavares",
    cor: "#111827",
    fonte: "venda",
    vendaId: "v-1",
    mapaChegouEm: ANTES,
    mapaMensagemId: "mapa-antigo",
  };
  // C1: o mapa seguinte lê VERMELHO → confirma e limpa.
  const fake = criarSupabaseFalso();
  const emp = {
    id: "emp-div-c",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaPontos: [ponto("1", "indisponivel", ANTES, { vendaId: "v-1", divergencia: structuredClone(seloAntigo) })],
      lotesInfo: {},
    },
  };
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-DIV-C";
  semearMapa(fake, { id: MAPA, recebida: MAPA_EM });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "1-1": VERMELHO }),
    evidencias: { porChave: new Map() },
  });
  const p1 = pontoDo(fake, "emp-div-c", "1", "1");
  ok(r.ok && p1.status === "indisponivel" && !("divergencia" in p1),
    "C. vermelho no lote selado → venda confirmada, o selo SOME e o lote segue vendido");
  ok(p1.historico.some((h: any) => h.tipo === "divergencia_resolvida" && h.motivo === "mapa_vermelho_confirmou"),
    "C. o histórico registra a resolução da divergência");

  // C2: o mapa seguinte lê AZUL de novo → o selo aponta pro mapa novo.
  const fake2 = criarSupabaseFalso();
  const emp2 = {
    id: "emp-div-c2",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaPontos: [ponto("1", "indisponivel", ANTES, { vendaId: "v-1", divergencia: structuredClone(seloAntigo) })],
      lotesInfo: {},
    },
  };
  fake2.tabelas.empreendimentos.set(emp2.id, structuredClone(emp2));
  const MAPA2 = "120363@g.us:MAPA-DIV-C2";
  semearMapa(fake2, { id: MAPA2, recebida: MAPA_EM });
  const r2 = await processarMapaVersaoServidor(fake2, USER, MAPA2, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp2.data.mapaPontos, {}),
    evidencias: { porChave: new Map() },
  });
  const q1 = pontoDo(fake2, "emp-div-c2", "1", "1");
  ok(r2.ok && q1.status === "indisponivel" && q1.divergencia?.mapaMensagemId === MAPA2,
    "C. azul de novo (outro mapa) → segue vendido e o selo aponta pro mapa mais novo");
}

// ══ D) Chave "Vendido nunca volta a livre sozinho" DESLIGADA ══
// (29/12/2026: a chave desligada, o azul reverte TAMBÉM a venda
// confirmada — sem selo; o alerta de divergência continua.)
{
  const fake = criarSupabaseFalso();
  const emp = {
    id: "emp-div-d",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaPontos: [
        ponto("1", "indisponivel", ANTES, { vendaId: "v-1" }),
        ponto("2", "indisponivel", ANTES),
        ponto("3", "indisponivel", ANTES),
      ],
      lotesInfo: {},
    },
  };
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-DIV-D";
  semearMapa(fake, { id: MAPA, recebida: MAPA_EM });
  const evidencias: EvidenciasDivergencia = {
    porChave: new Map([
      ["1-2", { corretor: "Rafael Tavares", cor: "#111827", fonte: "venda", vendaId: "v-2" }],
    ]),
  };
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {}),
    evidencias,
    vendidoNuncaVolta: false,
  });
  ok(r.ok, `D. aplicação com a chave desligada rodou: ${JSON.stringify(r)}`);
  const p1 = pontoDo(fake, "emp-div-d", "1", "1");
  const p2 = pontoDo(fake, "emp-div-d", "1", "2");
  const p3 = pontoDo(fake, "emp-div-d", "1", "3");
  ok(p1.status === "disponivel" && !p1.divergencia,
    "D. chave desligada: azul reverte até a venda do vendaId na bolinha, sem selo");
  ok(p2.status === "disponivel" && !p2.divergencia,
    "D. chave desligada: azul reverte a venda registrada, sem selo");
  ok(p3.status === "disponivel" && !p3.divergencia,
    "D. chave desligada: sem venda confirmada, reverte como sempre");
  ok((r.protegidos || []).length === 0 && (r.revertidos || []).join(",") === "1-1,1-2,1-3",
    `D. resumo: ninguém protegido, os três revertidos: ${JSON.stringify({ protegidos: r.protegidos, revertidos: r.revertidos })}`);
  const alerta = [...fake.tabelas.mon_alertas.values()].find((a: any) => a.tipo === "mapa_divergente");
  ok(!!alerta && alerta.evidencias.lotes.join(",") === "1-1,1-2,1-3",
    "D. o alerta de divergência continua, listando os três que voltaram");

  // D2: lote que JÁ tinha o selo perde o selo ao reverter.
  const fake2 = criarSupabaseFalso();
  const selo = {
    tipo: "mapa_azul_venda_confirmada",
    corretor: "Rafael Tavares",
    cor: "#111827",
    fonte: "venda",
    vendaId: "v-1",
    mapaChegouEm: ANTES,
    mapaMensagemId: "mapa-antigo",
  };
  const emp2 = {
    id: "emp-div-d2",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaPontos: [ponto("1", "indisponivel", ANTES, { vendaId: "v-1", divergencia: structuredClone(selo) })],
      lotesInfo: {},
    },
  };
  fake2.tabelas.empreendimentos.set(emp2.id, structuredClone(emp2));
  const MAPA2 = "120363@g.us:MAPA-DIV-D2";
  semearMapa(fake2, { id: MAPA2, recebida: MAPA_EM });
  const r2 = await processarMapaVersaoServidor(fake2, USER, MAPA2, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp2.data.mapaPontos, {}),
    evidencias: { porChave: new Map() },
    vendidoNuncaVolta: false,
  });
  const q1 = pontoDo(fake2, "emp-div-d2", "1", "1");
  ok(r2.ok && q1.status === "disponivel" && !("divergencia" in q1),
    "D. lote já selado + chave desligada: reverte e o selo sai junto (sem marca órfã)");
}

// ══ E) Chave "Ignorar tabela de preço" no portão do leitor ══
// (29/12/2026: ligada/padrão, a tabela é recusada na classificação;
// desligada, ela é LIDA como mapa; outro documento segue recusado.)
{
  const montar = (nomeArquivo: string) => {
    const fake = criarSupabaseFalso();
    const emp = {
      id: "emp-div-e",
      data: {
        nome: "PAES DE CARVALHO",
        _versao: 1,
        mapaPontos: [ponto("1", "indisponivel", ANTES)],
        lotesInfo: {},
      },
    };
    fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
    const MAPA = `120363@g.us:MAPA-DIV-E-${nomeArquivo}`;
    semearMapa(fake, { id: MAPA, recebida: MAPA_EM, nomeArquivo });
    return { fake, emp, MAPA };
  };
  const deps = (emp: any) => ({
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {}),
    evidencias: { porChave: new Map() } as EvidenciasDivergencia,
  });

  const e1 = montar("Tabela de Preços.pdf");
  const r1 = await processarMapaVersaoServidor(e1.fake, USER, e1.MAPA, deps(e1.emp));
  ok(!r1.ok && /não é mapa de lotes/.test(r1.motivo || ""),
    `E. chave ligada (padrão): a tabela de preço é recusada na classificação: ${JSON.stringify(r1.motivo)}`);
  ok(pontoDo(e1.fake, "emp-div-e", "1", "1").status === "indisponivel",
    "E. chave ligada: nada muda na bolinha");

  const e2 = montar("Tabela de Preços.pdf");
  const r2 = await processarMapaVersaoServidor(e2.fake, USER, e2.MAPA, { ...deps(e2.emp), ignorarTabelaPreco: false });
  ok(r2.ok, `E. chave DESLIGADA: a tabela de preço é lida como mapa: ${JSON.stringify(r2)}`);
  ok(pontoDo(e2.fake, "emp-div-e", "1", "1").status === "disponivel",
    "E. chave desligada: a leitura da 'tabela' aplica o azul e a bolinha volta a livre");

  const e3 = montar("Contrato.pdf");
  const r3 = await processarMapaVersaoServidor(e3.fake, USER, e3.MAPA, { ...deps(e3.emp), ignorarTabelaPreco: false });
  ok(!r3.ok && /não é mapa de lotes/.test(r3.motivo || ""),
    "E. chave desligada: CONTRATO segue recusado (só a tabela de preço vira mapa)");
}

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes do selo de divergência passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
