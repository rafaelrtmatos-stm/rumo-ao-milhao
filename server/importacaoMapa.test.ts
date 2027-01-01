// ─────────────────────────────────────────────────────────────
// IMPORTAÇÃO MANUAL DE MAPA (pedido do Rafael, 01/01/2027)
// A porta manual da fila de mapas: ele escolhe o arquivo e o
// HORÁRIO em que o mapa foi salvo; o arquivo entra na mesma
// tubulação dos mapas de grupo. Este teste trava:
//   · as peças puras (horário validado/travado, documento da
//     fila, nome do arquivo, id da linha);
//   · a derivação grava origem "manual" na versão (a de grupo
//     segue "grupo");
//   · a REGRA DO MAPA MAIS NOVO com o horário informado: importar
//     com horário MAIS ANTIGO que o vigente nasce substituído e
//     NÃO entra por cima; importar mais novo substitui o
//     pendente antigo, sem tocar no já processado;
//   · o LEITOR lê a linha manual igual à de grupo (confirma a
//     venda, grava o backup pré-mapa, marca processado) e se
//     RECUSA a ler a linha substituída — nada muda no cadastro.
// Rodar: ./node_modules/.bin/tsx server/importacaoMapa.test.ts
// ─────────────────────────────────────────────────────────────
import {
  GRUPO_IMPORTACAO_MANUAL,
  montarDocumentoImportacaoManual,
  montarIdImportacao,
  nomeLimpoDoArquivoImportado,
  validarHorarioImportacao,
} from "./importacaoMapa.js";
import { derivarRegistrosMonitoramento } from "./monitoramentoPersistencia.js";
import { processarMapaVersaoServidor } from "./mapaLeituraServidor.js";

let falhas = 0, total = 0;
const ok = (c: unknown, nome: string, extra?: unknown) => {
  total++;
  if (c) console.log("PASS ", nome);
  else { falhas++; console.log("FAIL ", nome, extra !== undefined ? JSON.stringify(extra) : ""); }
};

const USER = "00000000-0000-0000-0000-000000000001";
const AGORA = new Date("2027-01-01T17:00:00.000Z");

// ── 1) Peças puras ───────────────────────────────────────────
{
  const v = validarHorarioImportacao("2027-01-01T14:00:00.000Z", AGORA);
  ok(v.ok && v.horario.toISOString() === "2027-01-01T14:00:00.000Z" && v.ajustado === false, "1. horário no passado vale como veio", v);
  const f = validarHorarioImportacao("2027-01-01T19:00:00.000Z", AGORA);
  ok(f.ok && f.ajustado === true && f.horario.toISOString() === AGORA.toISOString(), "1. horário no futuro é travado no agora (e avisado)", f);
  ok(validarHorarioImportacao("não é data", AGORA).ok === false, "1. horário inválido é erro");
  ok(validarHorarioImportacao("", AGORA).ok === false, "1. horário vazio é erro");
  ok(nomeLimpoDoArquivoImportado("Mapa de Lotes.jpg") === "Mapa_de_Lotes.pdf", "1. imagem ganha nome .pdf limpo");
  ok(nomeLimpoDoArquivoImportado("mapa.pdf") === "mapa.pdf", "1. PDF segue .pdf");
  const doc = montarDocumentoImportacaoManual({ nomeArquivo: "mapa.pdf", bucket: "monitoramento-pdfs", storagePath: "manual/imp-x/mapa.pdf", empreendimento: "PAES DE CARVALHO" });
  ok(doc.arquivoSalvo === true && doc.status === "pendente" && doc.empreendimento === "PAES DE CARVALHO" && doc.storagePath === "manual/imp-x/mapa.pdf", "1. documento da fila nasce pendente, salvo e identificado", doc);
  const id1 = montarIdImportacao(AGORA.getTime(), 0.123), id2 = montarIdImportacao(AGORA.getTime(), 0.987);
  ok(id1.startsWith("imp-") && id1 !== id2, "1. ids de importação únicos por sorteio");
}

// ── 2) A derivação marca a origem ────────────────────────────
{
  const docBase = { empreendimento: "PAES DE CARVALHO", nomeArquivo: "mapa.pdf", bucket: "monitoramento-pdfs", arquivoSalvo: true, status: "pendente" };
  const manual = derivarRegistrosMonitoramento({
    id: "manual:imp-1", user_id: USER, grupo_jid: GRUPO_IMPORTACAO_MANUAL, mensagem_id: "imp-1",
    recebida_em: "2027-01-01T14:00:00.000Z",
    resultado: { tipo: "documento_mapa", origem: "manual" },
    documento: { ...docBase, storagePath: "manual/imp-1/mapa.pdf" },
  }, USER);
  ok(manual.mapas.length === 1 && manual.mapas[0].origem === "manual", "2. versão da importação manual nasce com origem 'manual'", manual.mapas);
  const grupo = derivarRegistrosMonitoramento({
    id: "120363@g.us:M1", user_id: USER, grupo_jid: "120363@g.us", mensagem_id: "M1",
    recebida_em: "2027-01-01T14:00:00.000Z",
    resultado: { tipo: "documento_mapa" },
    documento: { ...docBase, storagePath: "grupo/M1/mapa.pdf" },
  }, USER);
  ok(grupo.mapas.length === 1 && grupo.mapas[0].origem === "grupo", "2. versão de grupo segue com origem 'grupo'", grupo.mapas);
}

// ── Falso pra regra do mapa mais novo ────────────────────────
function criarFalsoRegra() {
  const linhas = new Map<string, any>();
  function consulta() {
    const filtros: Array<(r: any) => boolean> = [];
    let ordem: { campo: string; asc: boolean } | null = null;
    let limite = Infinity;
    let modo: "select" | "update" = "select";
    let payload: any = null;
    const executar = () => {
      if (modo === "update") {
        for (const [id, r] of linhas) if (filtros.every((f) => f(r))) linhas.set(id, { ...r, ...payload });
        return { data: null, error: null };
      }
      let saida = [...linhas.values()].filter((r) => filtros.every((f) => f(r)));
      if (ordem) saida.sort((a, b) => (String(a[ordem!.campo]) < String(b[ordem!.campo]) ? -1 : 1) * (ordem.asc ? 1 : -1));
      saida = saida.slice(0, limite);
      return { data: saida, error: null };
    };
    const b: any = {
      select: () => b,
      update: (p: any) => { modo = "update"; payload = p; return b; },
      eq: (c: string, v: any) => { filtros.push((r) => r[c] === v); return b; },
      gte: (c: string, v: any) => { filtros.push((r) => String(r[c]) >= String(v)); return b; },
      order: (c: string, o: any) => { ordem = { campo: c, asc: !!o?.ascending }; return b; },
      limit: (n: number) => { limite = n; return b; },
      then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
    };
    return b;
  }
  return { linhas, from: (_t: string) => consulta() };
}
const linhaMapa = (id: string, recebida: string, status: string, grupo = "120363@g.us") => ({
  id, user_id: USER, grupo_jid: grupo, mensagem_id: id.split(":").pop(), tipo_midia: "documento",
  recebida_em: recebida, resultado: { tipo: "documento_mapa" },
  documento: { empreendimento: "PAES DE CARVALHO", nomeArquivo: "mapa.pdf", arquivoSalvo: true, status },
});

// ── Falso completo pro leitor (mesmo padrão da suíte dele) ──
type Tabela = Map<string, any>;
function criarSupabaseFalso() {
  const tabelas: Record<string, Tabela> = {
    mon_mensagens: new Map(), mon_marcacoes: new Map(), mon_mapas_versoes: new Map(),
    mon_historico: new Map(), empreendimentos: new Map(),
  };
  const arquivos = new Map<string, Uint8Array>();
  function consulta(tabela: string) {
    const filtros: Array<(r: any) => boolean> = [];
    let modo: "select" | "insert" | "upsert" | "update" = "select";
    let payload: any = null, opcoes: any = null;
    const executar = () => {
      const tab = tabelas[tabela];
      if (modo === "upsert" || modo === "insert") {
        for (const l of Array.isArray(payload) ? payload : [payload]) {
          if (tab.has(l.id) && (opcoes?.ignoreDuplicates || modo === "insert")) continue;
          tab.set(l.id, { ...(tab.get(l.id) || {}), ...l });
        }
        return { data: null, error: null };
      }
      if (modo === "update") {
        for (const [id, r] of tab) if (filtros.every((f) => f(r))) tab.set(id, { ...r, ...payload });
        return { data: null, error: null };
      }
      return { data: [...tab.values()].filter((r) => filtros.every((f) => f(r))), error: null };
    };
    const b: any = {
      select: () => b,
      insert: (l: any) => { modo = "insert"; payload = l; return b; },
      upsert: (l: any, o: any) => { modo = "upsert"; payload = l; opcoes = o; return b; },
      update: (p: any) => { modo = "update"; payload = p; return b; },
      eq: (c: string, v: any) => { filtros.push((r) => r[c] === v); return b; },
      neq: (c: string, v: any) => { filtros.push((r) => r[c] !== v); return b; },
      in: (c: string, vs: any[]) => { filtros.push((r) => vs.includes(r[c])); return b; },
      maybeSingle: async () => { const { data } = executar(); return { data: (data as any[])[0] ?? null, error: null }; },
      then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
    };
    return b;
  }
  return {
    tabelas, arquivos,
    from: (t: string) => consulta(t),
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const bytes = arquivos.get(`${bucket}/${path}`);
          if (!bytes) return { data: null, error: { message: "objeto não encontrado" } };
          return { data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }, error: null };
        },
      }),
    },
  };
}
const VERMELHO = { r: 220, g: 38, b: 38 };
const VERDE = { r: 34, g: 197, b: 94 };
function renderizarFalso(pontos: any[], cores: Record<string, any>) {
  return async (_bytes: Uint8Array) => ({
    amostrar: (x: number, y: number) => {
      for (const p of pontos) {
        if (Math.abs(x - p.xPercent) < 3 && Math.abs(y - p.yPercent) < 3) return cores[`${p.quadra}-${p.lote}`] ?? VERDE;
      }
      return { r: 255, g: 255, b: 255 };
    },
    largura: 1000, altura: 700, retangulo: { x0: 0, y0: 0, x1: 1, y1: 1 },
  });
}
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
    },
  };
}

async function main() {
  // O resolvedor do dono lê o env antes de qualquer cache.
  process.env.MONITORAMENTO_USER_ID = USER;
  const { aplicarRegraMapaMaisNovo } = await import("./monitoramentoWebhook.js");

  // ── 3) Regra do mapa mais novo com o horário INFORMADO ────
  {
    const fake = criarFalsoRegra();
    // Vigente: mapa de grupo das 12:00, já processado.
    fake.linhas.set("120363@g.us:VIG", linhaMapa("120363@g.us:VIG", "2027-01-01T12:00:00.000Z", "processado"));
    // Pendente das 11:00 (ainda não lido).
    fake.linhas.set("120363@g.us:PEN", linhaMapa("120363@g.us:PEN", "2027-01-01T11:00:00.000Z", "pendente"));
    // Importação manual com horário das 10:00 (MAIS ANTIGO).
    fake.linhas.set("manual:imp-velho", { ...linhaMapa("manual:imp-velho", "2027-01-01T10:00:00.000Z", "pendente", GRUPO_IMPORTACAO_MANUAL), resultado: { tipo: "documento_mapa", origem: "manual" } });
    const r1 = await aplicarRegraMapaMaisNovo({
      empreendimento: "PAES DE CARVALHO", grupoJid: GRUPO_IMPORTACAO_MANUAL, mensagemId: "imp-velho",
      recebidaEm: new Date("2027-01-01T10:00:00.000Z"), nomeArquivo: "mapa.pdf", supabaseCliente: fake,
    });
    ok(r1.superado === true, "3. importar com horário mais antigo que o vigente: nasce superado", r1);
    ok(fake.linhas.get("manual:imp-velho").documento.status === "substituido", "3. a linha importada fica 'substituido'");
    ok(fake.linhas.get("120363@g.us:VIG").documento.status === "processado", "3. o vigente NÃO é tocado");
    ok(fake.linhas.get("120363@g.us:PEN").documento.status === "pendente", "3. o pendente das 11:00 segue pendente (é mais novo que o importado)");

    // Importação manual com horário das 14:00 (MAIS NOVO).
    fake.linhas.set("manual:imp-novo", { ...linhaMapa("manual:imp-novo", "2027-01-01T14:00:00.000Z", "pendente", GRUPO_IMPORTACAO_MANUAL), resultado: { tipo: "documento_mapa", origem: "manual" } });
    const r2 = await aplicarRegraMapaMaisNovo({
      empreendimento: "PAES DE CARVALHO", grupoJid: GRUPO_IMPORTACAO_MANUAL, mensagemId: "imp-novo",
      recebidaEm: new Date("2027-01-01T14:00:00.000Z"), nomeArquivo: "mapa.pdf", supabaseCliente: fake,
    });
    ok(r2.superado === false, "3. importar com horário mais novo: NÃO é superado", r2);
    ok(fake.linhas.get("manual:imp-novo").documento.status === "pendente", "3. a importação nova segue pendente (pronta pra ler)");
    ok(fake.linhas.get("120363@g.us:PEN").documento.status === "substituido", "3. o pendente antigo (11:00) é substituído pela importação");
    ok(fake.linhas.get("120363@g.us:VIG").documento.status === "processado", "3. o já processado (12:00) NUNCA é substituído");
  }

  // ── 4) O leitor lê a linha manual igual à de grupo ────────
  {
    const fake = criarSupabaseFalso();
    const emp = cadastroPaes();
    fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
    const ID = "manual:imp-leitura";
    const doc = montarDocumentoImportacaoManual({ nomeArquivo: "mapa.pdf", bucket: "monitoramento-pdfs", storagePath: "manual/imp-leitura/mapa.pdf", empreendimento: "PAES DE CARVALHO" });
    fake.tabelas.mon_mensagens.set(ID, {
      id: ID, user_id: USER, grupo_jid: GRUPO_IMPORTACAO_MANUAL, mensagem_id: "imp-leitura",
      remetente_nome: "Importação manual", texto_original: "", tipo_midia: "documento",
      recebida_em: "2026-12-24T15:00:00.000Z", resultado: { tipo: "documento_mapa", origem: "manual" }, documento: doc,
    });
    fake.tabelas.mon_mapas_versoes.set(ID, {
      id: ID, user_id: USER, empreendimento_id: "PAES DE CARVALHO", arquivo_nome: "mapa.pdf",
      arquivo_url: "monitoramento-pdfs/manual/imp-leitura/mapa.pdf", status: "aguardando_aprovacao", leitura: {}, created_at: "2026-12-24T15:00:00.000Z",
    });
    fake.tabelas.mon_marcacoes.set("120363@g.us:V1", {
      id: "120363@g.us:V1", user_id: USER, mensagem_id: "120363@g.us:V1", empreendimento_id: "PAES DE CARVALHO",
      tipo: "venda", quadra: "40", lote: "9", chave: "40-9", estado: "aguardando_confirmacao",
      confirmada_em: null, expira_em: null, ocorrida_em: "2026-12-23T14:32:00.000Z", data: {},
    });
    fake.arquivos.set("monitoramento-pdfs/manual/imp-leitura/mapa.pdf", new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]));
    const r = await processarMapaVersaoServidor(fake, USER, ID, {
      agora: () => new Date("2026-12-24T16:00:00.000Z"),
      renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
    });
    ok(r.ok && r.confirmados === 1 && r.lidos === 4, `4. linha manual lida como a de grupo (confirmados 1, lidos 4): ${JSON.stringify(r)}`);
    const ponto = fake.tabelas.empreendimentos.get("emp-paes").data.mapaPontos.find((p: any) => p.quadra === "40" && p.lote === "9");
    ok(ponto.status === "vendido", "4. a bolinha virou vendido pela importação manual");
    ok(
      [...fake.tabelas.mon_historico.values()].some((h: any) => h.entidade === "empreendimento" && h.acao === "backup_pre_mapa"),
      "4. o backup pré-mapa foi gravado antes de aplicar"
    );
    ok(fake.tabelas.mon_mensagens.get(ID).documento.processadoEm === "2026-12-24T16:00:00.000Z", "4. documento marcado como processado");
  }

  // ── 5) Linha substituída: o leitor se recusa ───────────────
  {
    const fake = criarSupabaseFalso();
    const emp = cadastroPaes();
    fake.tabelas.empreendimentos.set(emp.id, structuredClone(emp));
    const ID = "manual:imp-velho";
    const doc = { ...montarDocumentoImportacaoManual({ nomeArquivo: "mapa.pdf", bucket: "monitoramento-pdfs", storagePath: "manual/imp-velho/mapa.pdf", empreendimento: "PAES DE CARVALHO" }), status: "substituido" };
    fake.tabelas.mon_mensagens.set(ID, {
      id: ID, user_id: USER, grupo_jid: GRUPO_IMPORTACAO_MANUAL, mensagem_id: "imp-velho",
      remetente_nome: "Importação manual", texto_original: "", tipo_midia: "documento",
      recebida_em: "2026-12-24T10:00:00.000Z", resultado: { tipo: "documento_mapa", origem: "manual" }, documento: doc,
    });
    fake.tabelas.mon_mapas_versoes.set(ID, {
      id: ID, user_id: USER, empreendimento_id: "PAES DE CARVALHO", arquivo_nome: "mapa.pdf",
      arquivo_url: "monitoramento-pdfs/manual/imp-velho/mapa.pdf", status: "aguardando_aprovacao", leitura: {}, created_at: "2026-12-24T10:00:00.000Z",
    });
    fake.arquivos.set("monitoramento-pdfs/manual/imp-velho/mapa.pdf", new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]));
    const r = await processarMapaVersaoServidor(fake, USER, ID, {
      agora: () => new Date("2026-12-24T16:00:00.000Z"),
      renderizar: renderizarFalso(emp.data.mapaPontos, { "40-9": VERMELHO }),
    });
    ok(!r.ok && /substitu/i.test(r.motivo || ""), `5. mapa substituído não é lido: ${JSON.stringify(r)}`);
    const ponto = fake.tabelas.empreendimentos.get("emp-paes").data.mapaPontos.find((p: any) => p.quadra === "40" && p.lote === "9");
    ok(ponto.status === "reservado", "5. nada mudou no cadastro (a venda NÃO desceu)");
  }

  console.log(`\n${total - falhas}/${total}`);
  if (falhas) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
