// ─────────────────────────────────────────────────────────────────────────────
// Testes do ACRÉSCIMO do Rafael (27/12/2026) à rodada do mapa
// automático — as duas regras sobre a APLICAÇÃO do mapa:
//
//   REGRA 1 — O MAPA É A LEI: a aplicação substitui o status de
//   cada lote lido pelo status do mapa (vermelho → vendido;
//   azul → disponível, INCLUSIVE devolvendo a disponível lote
//   vendido por outro caminho, com o alerta de divergência),
//   mantendo o ARQUIVO ORIGINAL do cadastro (mapaImagemUrl/
//   mapaPdfUrl nunca mudam — só a camada de status). Lote fora
//   da leitura (ou sem leitura segura) não é tocado; o que mudou
//   no cadastro DEPOIS que o mapa chegou vale mais que ele.
//
//   REGRA 2 — VERMELHO MATA A RESERVA: lote reservado lido
//   vermelho vira vendido e a reserva cai no mesmo ato —
//   qualquer reserva sem marcação aberta (no prazo, com
//   contrato). Com marcação aberta decide o laço de
//   reconciliação (a exceção do mesmo dia segue valendo).
//   Reservado lido AZUL não muda: o azul da reserva é do ciclo
//   de vida dela.
//
// Rodar: ./node_modules/.bin/tsx server/mapaLei.test.ts
//
// Supabase FALSO em memória, dados sintéticos — nenhuma escrita
// no banco real. O dublê segue o padrão de leituraPdfGrupo.test.ts
// (com o filtro da trava de versão) + storage em memória.
// ─────────────────────────────────────────────────────────────────────────────

import { processarMapaVersaoServidor } from "./mapaLeituraServidor.js";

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

// ── Supabase falso ──────────────────────────────────────────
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
        // update().select() do PostgREST devolve as linhas
        // afetadas (é assim que a trava de versão detecta).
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
        // Filtro JSON da trava de versão: data->>_versao (legado
        // sem _versao vale "0", igual ao coalesce do servidor).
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
const CINZA = { r: 128, g: 128, b: 128 };
const ANTES = "2026-12-24T10:00:00.000Z"; // antes do mapa chegar
const DEPOIS = "2026-12-25T12:00:00.000Z"; // depois do mapa chegar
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
  opts: { id: string; recebida: string }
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
      status: "pendente",
      mimeType: "application/pdf",
    },
  });
  fake.tabelas.mon_mapas_versoes.set(id, {
    id,
    user_id: USER,
    empreendimento_id: "PAES DE CARVALHO",
    arquivo_nome: "Mapa de Lotes.pdf",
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

// ══ A) As duas regras na aplicação (caminho da substituição) ══
{
  const fake = criarSupabaseFalso();
  const emp = {
    id: "emp-lei",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaImagemUrl: "https://exemplo.invalid/mapas/emp-lei_base.jpg",
      mapaPdfUrl: "https://exemplo.invalid/mapas/emp-lei_base.pdf",
      mapaImagemBase64: "data:image/jpeg;base64,QUJDT0JJR05BTg==",
      mapaPontos: [
        ponto("1", "disponivel", ANTES),
        ponto("2", "vendido", ANTES),
        ponto("3", "indisponivel", ANTES),
        ponto("4", "reservado", ANTES),
        ponto("5", "reservado", ANTES, { contratoReservaId: "ct-1" }),
        ponto("6", "reservado", ANTES),
        ponto("7", "reservado", ANTES),
        ponto("8", "disponivel", DEPOIS),
        ponto("9", "vendido", DEPOIS),
        ponto("10", "reservado", DEPOIS),
        ponto("11", "disponivel", ANTES),
      ],
      lotesInfo: {},
    },
  };
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-LEI";
  semearMapa(fake, { id: MAPA, recebida: MAPA_EM });
  // Marcação aberta no lote 7 (reserva de HOJE, mapa de HOJE):
  // quem decide é o laço de reconciliação, não a substituição.
  fake.tabelas.mon_marcacoes.set("120363@g.us:MARCA-7", {
    id: "120363@g.us:MARCA-7",
    user_id: USER,
    mensagem_id: "120363@g.us:MARCA-7",
    empreendimento_id: "PAES DE CARVALHO",
    quadra: "1",
    lote: "7",
    chave: "1-7",
    tipo: "marcacao",
    estado: "aguardando_confirmacao",
    confirmada_em: null,
    ocorrida_em: "2026-12-25T09:00:00.000Z",
    expira_em: null,
    data: {},
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, {
      "1-1": VERMELHO,
      "1-4": VERMELHO,
      "1-5": VERMELHO,
      "1-7": VERMELHO,
      "1-8": VERMELHO,
      "1-10": VERMELHO,
      "1-11": CINZA,
    }),
  });
  ok(r.ok, `A. aplicação rodou: ${JSON.stringify(r)}`);
  ok(pontoDo(fake, "emp-lei", "1", "1").status === "vendido", "A. disponível lido vermelho → vendido");
  ok(
    pontoDo(fake, "emp-lei", "1", "2").status === "disponivel",
    "A. REGRA 1: vendido (status 'vendido') lido azul → volta a disponível"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "3").status === "disponivel",
    "A. REGRA 1: vendido pelo app (status 'indisponivel') lido azul → volta a disponível"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "4").status === "vendido",
    "A. REGRA 2: reservado sem marcação lido vermelho → vendido (a reserva cai)"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "5").status === "vendido",
    "A. REGRA 2: reservado COM contrato lido vermelho → vendido (qualquer reserva cai)"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "6").status === "reservado",
    "A. reservado lido AZUL não muda (o azul da reserva é do ciclo de vida dela)"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "7").status === "reservado" &&
      fake.tabelas.mon_marcacoes.get("120363@g.us:MARCA-7").estado === "em_negociacao",
    "A. lote com marcação aberta de HOJE + mapa de HOJE: o laço decide (em negociação), a substituição não atropela"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "8").status === "disponivel",
    "A. lote mexido DEPOIS que o mapa chegou não é tocado (disponível lido vermelho)"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "9").status === "vendido",
    "A. lote mexido DEPOIS que o mapa chegou não é tocado (vendido lido azul)"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "10").status === "reservado",
    "A. reserva feita DEPOIS que o mapa chegou sobrevive a ESTE mapa (cai no seguinte)"
  );
  ok(
    pontoDo(fake, "emp-lei", "1", "11").status === "disponivel",
    "A. lote sem leitura segura (cinza) não é tocado"
  );
  ok(
    r.novosVendidos === 3 &&
      (r.novosLotes || []).join(",") === "1-1,1-4,1-5",
    `A. resumo: 3 novos vendidos (1 livre + 2 reservas caídas): ${JSON.stringify(r.novosLotes)}`
  );
  ok(
    (r.reservasCaidas || []).join(",") === "1-4,1-5",
    `A. resumo lista as reservas caídas pelo vermelho: ${JSON.stringify(r.reservasCaidas)}`
  );
  ok(
    (r.revertidos || []).join(",") === "1-2,1-3",
    `A. resumo lista os vendidos devolvidos pelo azul: ${JSON.stringify(r.revertidos)}`
  );
  const alerta = [...fake.tabelas.mon_alertas.values()].find(
    (a: any) => a.tipo === "mapa_divergente"
  );
  ok(
    !!alerta &&
      alerta.evidencias.lotes.includes("1-2") &&
      alerta.evidencias.lotes.includes("1-3") &&
      /voltaram a disponível/.test(alerta.resumo),
    "A. alerta de divergência registra os devolvidos pelo azul"
  );
  const gravado = fake.tabelas.empreendimentos.get("emp-lei").data;
  ok(
    gravado.mapaImagemUrl === "https://exemplo.invalid/mapas/emp-lei_base.jpg" &&
      gravado.mapaPdfUrl === "https://exemplo.invalid/mapas/emp-lei_base.pdf" &&
      gravado.mapaImagemBase64 === "data:image/jpeg;base64,QUJDT0JJR05BTg==" &&
      gravado.nome === "PAES DE CARVALHO",
    "A. REGRA 1: a BASE do cadastro (imagem/PDF originais) NÃO foi tocada — só a camada de status"
  );
  ok(gravado._versao === 2, "A. cadastro gravado uma vez, com a trava de versão");
  const h4 = pontoDo(fake, "emp-lei", "1", "4").historico;
  const h2 = pontoDo(fake, "emp-lei", "1", "2").historico;
  ok(
    h4.some((h: any) => h.para === "vendido" && h.motivo === "reserva_caiu_mapa_vermelho") &&
      h2.some((h: any) => h.para === "disponivel" && h.motivo === "mapa_azul_reverteu_venda"),
    "A. histórico das bolinhas registra o motivo de cada substituição"
  );
  const backup = fake.tabelas.mon_historico.get(
    `hist:empreendimento:emp-lei:backup:${MAPA}`
  );
  ok(
    backup?.detalhe?.mapaPontos?.find((p: any) => p.lote === "4")?.status === "reservado",
    "A. backup pré-mapa guarda o estado de antes (lote 4 reservado)"
  );
}

// ══ B) Reserva de depois do último mapa cai no mapa SEGUINTE ══
{
  const fake = criarSupabaseFalso();
  const emp = {
    id: "emp-lei-b",
    data: {
      nome: "PAES DE CARVALHO",
      _versao: 1,
      mapaPontos: [
        { quadra: "2", lote: "1", status: "reservado", xPercent: 20, yPercent: 30, atualizadoEm: ANTES, historico: [] as any[] },
        { quadra: "2", lote: "2", status: "disponivel", xPercent: 60, yPercent: 30, atualizadoEm: ANTES, historico: [] as any[] },
      ],
      lotesInfo: {},
    },
  };
  fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
  const MAPA = "120363@g.us:MAPA-LEI-B";
  semearMapa(fake, { id: MAPA, recebida: MAPA_EM });
  // A reserva (marcação) é de ONTEM — feita depois do mapa
  // anterior; ESTE é o mapa seguinte, de dia posterior, e lê o
  // lote vermelho: a reserva cai na aplicação.
  fake.tabelas.mon_marcacoes.set("120363@g.us:MARCA-B1", {
    id: "120363@g.us:MARCA-B1",
    user_id: USER,
    mensagem_id: "120363@g.us:MARCA-B1",
    empreendimento_id: "PAES DE CARVALHO",
    quadra: "2",
    lote: "1",
    chave: "2-1",
    tipo: "marcacao",
    estado: "aguardando_confirmacao",
    confirmada_em: null,
    ocorrida_em: "2026-12-24T09:00:00.000Z",
    expira_em: null,
    data: {},
  });
  const r = await processarMapaVersaoServidor(fake, USER, MAPA, {
    agora: () => new Date("2026-12-25T11:00:00.000Z"),
    renderizar: renderizarFalso(emp.data.mapaPontos, { "2-1": VERMELHO }),
  });
  ok(
    r.ok && r.confirmados === 1,
    `B. mapa seguinte (dia posterior) confirmou a reserva: ${JSON.stringify(r)}`
  );
  ok(
    pontoDo(fake, "emp-lei-b", "2", "1").status === "vendido" &&
      fake.tabelas.mon_marcacoes.get("120363@g.us:MARCA-B1").estado === "confirmada",
    "B. REGRA 2: a reserva caiu na aplicação — bolinha vendida, marcação confirmada"
  );
  ok(
    pontoDo(fake, "emp-lei-b", "2", "2").status === "disponivel",
    "B. lote lido azul e já disponível não muda"
  );
}

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes das regras do mapa (lei + vermelho mata a reserva) passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
