// Etapa 6 (25/12/2026): PDF do grupo → bolinhas → mapa do sistema.
// Rodar: ./node_modules/.bin/tsx server/leituraPdfGrupo.test.ts [pdf real do Paes]
import fs from "node:fs";
import { acharBolinhas, fotoDoPdf, lerPeloEncaixe, lerPeloGabarito, nomeDeArquivoEhTabelaPreco, nomeDeArquivoNaoEMapa, nomeDescartadoComoMapa, type Foto } from "./mapaBolinhas.js";
import { gabaritoDoMapa, gabaritosDoMapa } from "./gabaritosMapa.js";
import { escolherMapaPendente, lerMapaPendente, sincronizarJobDoMapaRelido } from "./monitoramentoMapasPendentes.js";
import { erroDeLeituraEhFinal } from "./importacaoJobs.js";
import { mapaDeDiaPosteriorMs } from "../src/monitoramento/reservas.js";

let falhas = 0;
function ok(c: boolean, nome: string, extra?: unknown) {
  if (c) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`, extra ?? ""); }
}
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
    from: (t: string) => consulta(t),
  };
}


const W = 900, H = 500;
type P = { quadra: string; lote: string; x: number; y: number };
const pontos: P[] = [];
for (let q = 1; q <= 5; q++) for (let l = 1; l <= 4 + q; l++) pontos.push({ quadra: String(q), lote: String(l), x: 0.1 + q * 0.12, y: 0.15 + l * 0.07 + q * 0.005 });
const cores: Record<string, number[]> = { vendido: [219, 38, 38], disponivel: [37, 99, 235] };
function foto(ps: P[], cor: (p: P) => string): Foto {
  const rgb = new Uint8Array(W * H * 3).fill(120);
  for (const p of ps) for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) if (x * x + y * y <= 64) {
    const k = ((Math.round(p.y * H) + y) * W + Math.round(p.x * W) + x) * 3;
    cores[cor(p)].forEach((v, i) => (rgb[k + i] = v));
  }
  // mancha vermelha grande não é bolinha
  for (let y = 0; y < 30; y++) for (let x = 0; x < 200; x++) rgb.set([219, 38, 38], (y * W + x) * 3);
  return { largura: W, altura: H, rgb };
}
const cor = (p: P) => (Number(p.lote) % 3 === 0 ? "vendido" : "disponivel");
const b = acharBolinhas(foto(pontos, cor));
ok(b.length === pontos.length, "acha todas as bolinhas e só elas", b.length);
const g = lerPeloGabarito(b, pontos, H / W);
ok(g.ok && g.lotes.length === pontos.length && g.lotes.every((l) => l.cor === cor(l as any)), "gabarito dá a cor certa de cada lote");
const mudou = lerPeloGabarito(b.map((x) => ({ ...x, x: x.x + 0.01 })), pontos, H / W);
ok(!mudou.ok, "desenho deslocado não é lido");
const outroRef = pontos.map((p) => ({ ...p, x: p.x * 1.7 + 0.05, y: p.y * 0.6 + 0.2 }));
const e = lerPeloEncaixe(b, outroRef, H / W);
ok(e.ok && e.lotes.every((l) => l.cor === cor(l as any)), "sem gabarito, encaixa o desenho inteiro", e);
const faltando = lerPeloEncaixe(b.slice(1), outroRef, H / W);
ok(faltando.ok && faltando.incertos.length === 1 && faltando.lotes.length === pontos.length - 1, "faltando uma bolinha: lê o resto (parcial) e o lote dela fica incerto (Revisão)", faltando);
const embaralhadas = b.map((x, i) => ({ ...x, x: ((i * 7919) % 997) / 997, y: ((i * 104729) % 991) / 991 }));
ok(!lerPeloEncaixe(embaralhadas, outroRef, H / W).ok, "desenho diferente (bolinhas embaralhadas) não lê");
ok(nomeDeArquivoNaoEMapa("Preço - Paes de Carvalho (1).pdf") && nomeDeArquivoNaoEMapa("Tabela de Preços.pdf") && !nomeDeArquivoNaoEMapa("paes_de_carvalho_mapa_lotes_24-12-2026_12h50.pdf"), "tabela de preço não é mapa");
const d = (id: string, em: string, nomeArquivo: string, extra = {}) => ({ id, recebida_em: em, documento: { empreendimento: "Paes", nomeArquivo, arquivoSalvo: true, storagePath: "x", ...extra } });
ok(escolherMapaPendente([d("a", "2026-12-24T11:00:00Z", "mapa1.pdf"), d("b", "2026-12-24T15:52:00Z", "mapa2.pdf", { status: "substituido" }), d("c", "2026-12-24T17:03:00Z", "Preço.pdf")])?.id === "b", "tabela de preço não tira o mapa da fila");
ok(nomeDeArquivoEhTabelaPreco("Tabela de Preços.pdf") && nomeDeArquivoEhTabelaPreco("Preço - Paes de Carvalho (1).pdf") && !nomeDeArquivoEhTabelaPreco("Contrato.pdf") && !nomeDeArquivoEhTabelaPreco("paes_mapa_lotes.pdf"), "só PREÇO/TABELA no nome é tabela de preço");
ok(nomeDescartadoComoMapa("Tabela de Preços.pdf") && nomeDescartadoComoMapa("Contrato.pdf") && !nomeDescartadoComoMapa("paes_mapa_lotes.pdf"), "chave ligada (padrão): tabela e contrato descartados, mapa não");
ok(!nomeDescartadoComoMapa("Tabela de Preços.pdf", false) && nomeDescartadoComoMapa("Contrato.pdf", false) && nomeDescartadoComoMapa("Licença.pdf", false) && !nomeDescartadoComoMapa("paes_mapa_lotes.pdf", false), "chave DESLIGADA: a tabela conta como mapa; contrato/licença seguem descartados");
ok(escolherMapaPendente([d("a", "2026-12-24T11:00:00Z", "mapa1.pdf"), d("c", "2026-12-24T17:03:00Z", "Preço.pdf")])?.id === "a", "chave ligada: a tabela é ignorada e o mapa anterior é o da fila");
ok(escolherMapaPendente([d("a", "2026-12-24T11:00:00Z", "mapa1.pdf"), d("c", "2026-12-24T17:03:00Z", "Preço.pdf")], Date.now(), false)?.id === "c", "chave desligada: a tabela de preço (mais nova) entra na fila como mapa");
ok(escolherMapaPendente([d("b", "2026-12-24T15:52:00Z", "mapa2.pdf", { leitorVersao: 99 })]) === null, "mapa já lido não repete");
const semCad = (tentadoEm: string) => [d("b", "2026-12-24T15:52:00Z", "mapa2.pdf", { leitorVersao: 99, tentadoEm, erroLeitura: 'empreendimento "PAES" não encontrado no cadastro' })];
ok(escolherMapaPendente(semCad("2026-12-24T15:52:00Z"), Date.parse("2026-12-24T16:10:00Z"))?.id === "b" && escolherMapaPendente(semCad("2026-12-24T16:05:00Z"), Date.parse("2026-12-24T16:10:00Z")) === null, "cadastro não achado: tenta de novo depois de 10 minutos");

// Prioridade do mapa MANUAL (01/01/2027): o importado à mão é o
// mais novo da fila e ficava atrás de todos os de grupo.
ok(escolherMapaPendente([d("grupo:1", "2026-12-24T11:00:00Z", "mapa1.pdf", { leitorVersao: 5 }), d("manual:imp-1", "2026-12-24T17:00:00Z", "mapa2.pdf", { empreendimento: "Outro", leitorVersao: 5 })])?.id === "manual:imp-1", "mapa manual passa na frente do mapa de grupo mais antigo");
ok(escolherMapaPendente([d("manual:imp-2", "2026-12-24T17:00:00Z", "mapa2.pdf", { empreendimento: "Outro", leitorVersao: 5 }), d("manual:imp-1", "2026-12-24T12:00:00Z", "mapa1.pdf", { empreendimento: "Terceiro", leitorVersao: 5 })])?.id === "manual:imp-1", "entre dois manuais, o mais antigo vai primeiro");
ok(escolherMapaPendente([d("grupo:1", "2026-12-24T11:00:00Z", "mapa1.pdf", { leitorVersao: 5 }), d("manual:imp-1", "2026-12-24T17:00:00Z", "mapa2.pdf", { empreendimento: "Outro", leitorVersao: 99 })])?.id === "grupo:1", "manual já lido pelo leitor atual não toma a frente");

// Erro de leitura: só o do leitor vigente é veredito final pro job.
ok(!erroDeLeituraEhFinal({ erroLeitura: "só 51 de 254 encaixaram", leitorVersao: 5 }, 6), "erro do leitor 5 com o 6 no ar NÃO é final: o job segue acompanhando");
ok(erroDeLeituraEhFinal({ erroLeitura: "mapa estranho", leitorVersao: 6 }, 6), "erro do leitor vigente É final");
ok(!erroDeLeituraEhFinal({ leitorVersao: 5 }, 6) && !erroDeLeituraEhFinal(null, 6), "sem erroLeitura, nada é final");

// Job morto na fase "lendo" é sincronizado pela releitura.
async function sincronizaJobMorto() {
  const supa: any = criarSupabaseFalso();
  supa.tabelas.mon_importacoes = new Map();
  const U = "u1";
  supa.tabelas.mon_importacoes.set("job-1", { id: "job-1", user_id: U, tipo: "mapa", status: "falhou", fase: "lendo", linha_id: "manual:imp-9", resumo: { horarioUsado: "2027-01-01T18:48:00.000Z" }, erro: "erro velho", vista: true });
  supa.tabelas.mon_mensagens.set("manual:imp-9", { id: "manual:imp-9", user_id: U, tipo_midia: "documento", recebida_em: "2027-01-01T18:48:00Z", documento: { processadoEm: "2027-01-01T20:30:00Z", leituraServidor: { lidos: 234 } }, resultado: { tipo: "documento_mapa" } });
  await sincronizarJobDoMapaRelido(supa, U, "manual:imp-9");
  const j1 = supa.tabelas.mon_importacoes.get("job-1");
  ok(j1.status === "concluida" && j1.resumo?.aplicado === true && j1.resumo?.resumo?.lidos === 234 && j1.erro === null && j1.vista === false, "releitura boa conclui o job morto com o resumo novo", j1);
  supa.tabelas.mon_importacoes.set("job-2", { id: "job-2", user_id: U, tipo: "mapa", status: "falhou", fase: "lendo", linha_id: "manual:imp-8", resumo: {}, erro: "erro velho", vista: true });
  supa.tabelas.mon_mensagens.set("manual:imp-8", { id: "manual:imp-8", user_id: U, tipo_midia: "documento", recebida_em: "2027-01-01T18:48:00Z", documento: { erroLeitura: "mapa de outro lugar", leitorVersao: 6 }, resultado: { tipo: "documento_mapa" } });
  await sincronizarJobDoMapaRelido(supa, U, "manual:imp-8");
  const j2 = supa.tabelas.mon_importacoes.get("job-2");
  ok(j2.status === "falhou" && /mapa de outro lugar/.test(j2.erro || "") && j2.vista === false, "releitura que falha de novo troca o motivo do job pelo erro atual", j2);
  supa.tabelas.mon_importacoes.set("job-3", { id: "job-3", user_id: U, tipo: "conversa", status: "falhou", fase: "lendo", linha_id: "manual:imp-9", resumo: {}, erro: "x" });
  await sincronizarJobDoMapaRelido(supa, U, "manual:imp-9");
  ok(supa.tabelas.mon_importacoes.get("job-3").status === "falhou", "job de conversa não é tocado pela sincronização do mapa");
}
const sincronizacaoJobMorto = sincronizaJobMorto();
ok(!mapaDeDiaPosteriorMs(Date.parse("2026-12-23T20:00:00Z"), Date.parse("2026-12-24T01:30:00Z")) && mapaDeDiaPosteriorMs(Date.parse("2026-12-24T01:30:00Z"), Date.parse("2026-12-24T11:00:00Z")), "dia seguinte pelo horário de Santarém");

{ // Cumaru redesenhada em 26/12/2026: cada PDF encaixa só no seu desenho.
  const [novo, velho] = gabaritosDoMapa("1797970011360");
  const bol = (g: typeof novo) => g.map((p, i) => ({ x: p.x, y: p.y, cor: (i ? "disponivel" : "vendido") as any }));
  const n = lerPeloGabarito(bol(novo), novo, 0.627), v = lerPeloGabarito(bol(velho), velho, 0.627);
  ok(novo.length === 119 && velho.length === 123 && new Set(novo.map((p) => `${p.quadra}-${p.lote}`)).size === 119, "119 lotes no desenho novo, 123 no antigo");
  ok(n.ok && v.ok && !lerPeloGabarito(bol(novo), velho, 0.627).ok && !lerPeloGabarito(bol(velho), novo, 0.627).ok, "um desenho não é lido pelo outro");
}

// Com o PDF real na mão, confere o caminho inteiro no banco simulado.
async function comPdfReal(caminho: string) {
  const bytes = new Uint8Array(fs.readFileSync(caminho));
  const ft = await fotoDoPdf(bytes);
  const gab = gabaritoDoMapa("1798049392345")!;
  const lido = lerPeloGabarito(acharBolinhas(ft!), gab, ft!.altura / ft!.largura);
  if (!lido.ok) return ok(false, "lê o PDF real", lido);
  const verm = lido.lotes.filter((l) => l.cor === "vendido"), livres = lido.lotes.filter((l) => l.cor === "disponivel");
  const supa: any = criarSupabaseFalso();
  supa.storage = { from: () => ({ download: async () => ({ data: bytes, error: null }) }) };
  const EM = "2026-12-24T15:52:00.000Z", U = "u1", NOME = "PAES DE CARVALHO";
  const st = new Map<string, any>(gab.map((p) => [`${p.quadra}-${p.lote}`, { quadra: p.quadra, lote: p.lote, status: "disponivel", atualizadoEm: "2026-12-23T18:00:00Z", historico: [] as any[] }]));
  const k = (l: any) => `${l.quadra}-${l.lote}`;
  const [resOutro, resDele, soltoDepois, venceuVerm, venceuGuardado] = verm.map(k), vendidoLivre = k(livres[0]), resAzul = k(livres[1]);
  st.get(resOutro)!.status = st.get(resDele)!.status = st.get(resAzul)!.status = st.get(venceuVerm)!.status = st.get(venceuGuardado)!.status = "reservado";
  st.get(vendidoLivre)!.status = "vendido";
  st.get(soltoDepois)!.atualizadoEm = "2026-12-24T20:00:00Z";
  supa.tabelas.empreendimentos.set("1", { id: "1", user_id: "shared", data: { nome: NOME, mapaPontos: [{ quadra: "1", lote: "1", status: "vendido" }] } });
  supa.tabelas.empreendimentos.set("1798049392345", { id: "1798049392345", user_id: "shared", data: { nome: NOME + " 2ª ETAPA", mapaPontos: [...st.values()], _versao: 7 } });
  const doc = { empreendimento: NOME, nomeArquivo: "paes_mapa.pdf", arquivoSalvo: true, storagePath: "x", status: "substituido" };
  supa.tabelas.mon_mensagens.set("pdf", { id: "pdf", user_id: U, tipo_midia: "documento", recebida_em: EM, documento: doc, resultado: { tipo: "documento_mapa" } });
  supa.tabelas.mon_mapas_versoes.set("pdf", { id: "pdf", leitura: {} });
  const marca = (id: string, chave: string, em: string, deMim: boolean) => {
    supa.tabelas.mon_mensagens.set(id, { id, user_id: U, tipo_midia: "texto", recebida_em: em, resultado: { deMim } });
    const [quadra, lote] = chave.split("-");
    supa.tabelas.mon_marcacoes.set(id, { id, user_id: U, mensagem_id: id, empreendimento_id: NOME, quadra, lote, chave, tipo: "venda", estado: "aguardando_confirmacao", ocorrida_em: em });
  };
  marca("m1", resOutro, "2026-12-23T18:00:00Z", false);
  marca("m2", resDele, "2026-12-23T18:00:00Z", true);
  for (const [id, c] of [["m3", venceuVerm], ["m4", venceuGuardado]]) {
    marca(id, c, "2026-12-22T18:00:00Z", false);
    Object.assign(supa.tabelas.mon_marcacoes.get(id), { estado: "liberada", data: { encerradaPor: "prazo_vencido" } });
  }
  supa.tabelas.mapas_reserva = new Map([["r", { id: "r", empreendimento_id: "1798049392345", lotes: { [venceuGuardado]: "livre" } }]]);
  const r = await lerMapaPendente(supa, U, { agora: () => new Date("2026-12-24T16:00:00Z") });
  const cad = supa.tabelas.empreendimentos.get("1798049392345").data, s = (c: string) => cad.mapaPontos.find((p: any) => k(p) === c).status;
  ok(!!r?.ok && r.lidos === 434, "lê os 434 lotes do PDF real", r);
  ok(verm.filter((l) => ![resOutro, resDele, soltoDepois, venceuGuardado].includes(k(l))).every((l) => s(k(l)) === "vendido"), "vermelho no PDF vira vendido");
  ok(s(resOutro) === "vendido", "reserva de ontem, vermelha hoje: confirmada");
  ok(s(venceuVerm) === "vendido" && s(venceuGuardado) === "vendido", "vermelho mata qualquer reserva: a vencida e até a guardada viram vendido");
  ok(s(resDele) === "reservado", "reserva do Rafael dentro do prazo continua amarela");
  ok(s(soltoDepois) === "disponivel", "o que mudou depois do PDF vale mais que ele");
  ok(s(vendidoLivre) === "disponivel" && [...supa.tabelas.mon_alertas.values()].some((a: any) => a.tipo === "mapa_divergente" && a.evidencias.lotes.includes(vendidoLivre)), "azul no PDF devolve o vendido a livre (o mapa é a lei) e avisa");
  ok(s(resAzul) === "reservado", "reserva em azul no PDF continua");
  ok(cad._versao === 8 && supa.tabelas.mon_mensagens.get("pdf").documento.status === "processado", "grava uma vez, com a trava");
  ok((await lerMapaPendente(supa, U, { agora: () => new Date("2026-12-24T16:05:00Z") })) === null, "não lê de novo");
}
(process.argv[2] ? comPdfReal(process.argv[2]) : Promise.resolve()).then(() => sincronizacaoJobMorto).then(() => {
  console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
  process.exit(falhas ? 1 : 0);
});
