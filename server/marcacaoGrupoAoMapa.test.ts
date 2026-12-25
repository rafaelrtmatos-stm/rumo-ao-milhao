// Etapa 5 (25/12/2026): mensagem do grupo → motor → tabelas → bolinha do
// mapa, com as formas reais de escrever (nomes de corretor inventados).
// Rodar: ./node_modules/.bin/tsx server/marcacaoGrupoAoMapa.test.ts
import { processarMensagens, CONFIG_PADRAO, extrairLotes, type MensagemEntrada } from "../src/monitoramento/motor.js";
import { derivarRegistrosMonitoramento, gravarDerivacaoMonitoramento, sincronizarMensagemNasTabelas } from "./monitoramentoPersistencia.js";
import { aplicarDescidaDaMensagem, desfazerDescidaDaMensagem, liberarMarcacoes } from "./monitoramentoDescida.js";

let falhas = 0;
function ok(cond: boolean, nome: string, extra?: unknown) {
  if (cond) console.log(`PASS  ${nome}`);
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


const U = "u1", G = "g@g.us";
const formas: [string, string][] = [
  ["Lote 1/2/3\nQuadra 8", "8-1 8-2 8-3"],
  ["Quadra 7\nLote 7,8,9 é 10 vendido", "7-7 7-8 7-9 7-10"],
  ["Quadra 36\n8,9,10 vendido", "36-8 36-9 36-10"],
  ["20, 29 quadra 37", "37-20 37-29"],
  ["1,2  Quadra 8", "8-1 8-2"],
  ["Lote 11/12 Q 07", "07-11 07-12"],
  ["Lote 3\nDa quadra 10", "10-3"],
  ["Lote 29 QA", "A-29"],
  ["Lote 2 e 3 quadra E", "E-2 E-3"],
  ["Lote 08/09\nQD\nVendido", "D-08 D-09"],
  ["Lotes 1 a 4 quadra 9", "9-1 9-2 9-3 9-4"],
  ["Lote 1 quadra 2 e lote 5 quadra 3", "2-1 3-5"],
  ["Quadra 5 lote 1, quadra 6 lote 2", "5-1 6-2"],
  ["Lotes 3-9 quadra 2", ""],
  ["Lote 5 quadra 2 entrada de R$ 1.000,00 em 10x", "2-5"],
  ["Lote 5 quadra 3 2ª etapa", "3-5"],
];
for (const [t, e] of formas) {
  const v = extrairLotes(t).map((x) => `${x.quadra}-${x.lote}`).join(" ");
  ok(v === e, `lê "${t.replace(/\n/g, " / ")}"`, v);
}

const faixa = (q: string, n: number, s = "disponivel") =>
  Array.from({ length: n }, (_, i) => ({ quadra: q, lote: String(i + 1), status: s, historico: [] as any[] }));
const supa = criarSupabaseFalso();
const cad = (id: string, nome: string, mapaPontos: any[]) => supa.tabelas.empreendimentos.set(id, { id, user_id: "shared", data: { nome, mapaPontos, lotesInfo: {}, _versao: 1 } });
cad("e1", "PAES DE CARVALHO", [...faixa("7", 10, "vendido"), ...faixa("8", 20, "vendido")]);
cad("e2", "PAES DE CARVALHO 2ª ETAPA", [...faixa("7", 13), ...faixa("8", 20), ...faixa("10", 22), ...faixa("37", 20), ...faixa("40", 20)]);
cad("ja", "Jardim Alenquer", [...faixa("8", 43), ...faixa("10", 38)]);
const st = (id: string, q: string, l: string) => supa.tabelas.empreendimentos.get(id).data.mapaPontos.find((p: any) => p.quadra === q && p.lote === l).status;
const lotesPor: any = {};
for (const r of supa.tabelas.empreendimentos.values()) lotesPor[r.data.nome] = r.data.mapaPontos;
const ctx = { modo: "multi" as const, empreendimentosConhecidos: ["PAES DE CARVALHO"], todosEmpreendimentos: Object.keys(lotesPor), lotesPorEmpreendimento: lotesPor };
const hist: MensagemEntrada[] = [];
let n = 0, relogio = Date.parse("2026-12-23T12:00:00Z");
/** O mesmo caminho do webhook, uma mensagem por vez. */
async function chega(quem: string, texto: string, min = 1) {
  relogio += min * 60000;
  const id = `M${++n}`;
  hist.push({ id, grupoId: G, remetenteNome: quem, remetenteJid: quem, texto, dataHora: new Date(relogio) });
  const p = processarMensagens(hist, CONFIG_PADRAO, ctx);
  const minhas = p.marcacoes.filter((x) => x.mensagemId === id), rev = p.revisao.find((x) => x.mensagemId === id);
  const linha: any = { id: `${G}:${id}`, user_id: U, grupo_jid: G, mensagem_id: id, remetente_jid: quem, remetente_nome: quem, texto_original: texto, tipo_midia: "texto", recebida_em: new Date(relogio).toISOString(),
    resultado: minhas.length
      ? { tipo: minhas[0].tipo, chave: minhas[0].chave, confianca: "media", empreendimento: minhas[0].empreendimento, lotes: minhas.map((x) => x.chave), ...(rev?.motivo === "lote_inexistente" ? { lotesInexistentes: rev.candidatos } : {}) }
      : rev ? { tipo: "revisao", motivo: rev.motivo } : { tipo: "sem_marcacao" } };
  supa.tabelas.mon_mensagens.set(linha.id, linha);
  await gravarDerivacaoMonitoramento(supa, derivarRegistrosMonitoramento(linha, U, {}));
  const lib = p.liberacoes.filter((x) => x.mensagemId === id);
  if (lib.length) await liberarMarcacoes(supa, U, lib.map((x) => ({ origemLinhaId: `${G}:${x.origemMensagemId}`, chave: x.chave, tipo: x.tipo })), id);
  const d = minhas.length ? await aplicarDescidaDaMensagem(supa, U, linha.id) : null;
  return { id, d, rev: rev?.motivo };
}
async function apaga(id: string) {
  hist.find((x) => x.id === id)!.apagada = true;
  const l = supa.tabelas.mon_mensagens.get(`${G}:${id}`);
  l.tipo_midia = "apagada";
  l.resultado = { tipo: "revisao", motivo: "mensagem_apagada", chave: l.resultado.chave, empreendimento: l.resultado.empreendimento, marcacaoAnterior: { ...l.resultado } };
  await sincronizarMensagemNasTabelas(supa, U, l.id, {});
  return desfazerDescidaDaMensagem(supa, U, l.id);
}

let r = await chega("Ana", "Lote 14 quadra 8\nJardim Alenquer vendido");
ok(st("ja", "8", "14") === "reservado" && st("e2", "8", "14") === "disponivel", "outro empreendimento citado nunca cai no do grupo");
await chega("Ana", "Lote 4 quadra 10 vendido");
ok(st("ja", "10", "4") === "reservado", "sem nome: vale o último que o corretor citou");
await chega("Bia", "Lotes 01,02\nQuadra 40\nVendido\nEmpreendimento Paes de Carvalho");
ok(st("e2", "40", "1") === "reservado" && st("e2", "40", "2") === "reservado", "Paes de Carvalho marca na etapa aberta");
r = await chega("Ana", "Lote 5 quadra 10 vendido");
ok(r.rev === "empreendimento_ambiguo" && st("ja", "10", "5") === "disponivel" && st("e2", "10", "5") === "disponivel", "conversa com dois empreendimentos: conferência", r);
await chega("Caio", "Quadra 7 lote 1,2 paes de Carvalho venddio");
r = await chega("Bia", "Lote 1/2/3 Quadra 7\nPães de carvalho vendidos");
ok(st("e2", "7", "3") === "reservado" && r.d!.duplicidades.join() === "7-1,7-2", "lote repetido: primeiro fica, avisa duplicado, os livres marcam", r.d);
ok([...supa.tabelas.mon_alertas.values()].filter((a: any) => a.tipo === "duplicidade").length === 2, "um aviso por lote duplicado");
r = await chega("Caio", "Lote 5,6\nQuadra 8\nPaes de Carvalho");
ok(st("e2", "8", "5") === "reservado", "marcação curta, sem a palavra vendido");
r = await chega("Caio", "20, 29 quadra 37\nPaes de Carvalho\nVendido");
ok(st("e2", "37", "20") === "reservado" && r.rev === "lote_inexistente" && [...supa.tabelas.mon_alertas.values()].some((a: any) => /Lote 29/.test(a.resumo)), "lote que não existe vai pra conferência, o outro marca", r);
r = await chega("Davi", "Lote 24, está vendido");
ok(r.rev === "aviso_de_vendido", "aviso de vendido não marca");
r = await chega("Davi", "Os lotes 09,10 da quadra 37 do Paes de Carvalho estão ótimos");
ok(st("e2", "37", "9") === "disponivel", "conversa normal não marca");
r = await chega("Davi", "Lote 12 quadra 8 Paes de Carvalho ainda tem?");
ok(st("e2", "8", "12") === "disponivel", "pergunta não marca");
r = await chega("Davi", "Lote 5 Q 8 livre para venda");
ok(st("e2", "8", "5") === "reservado" && r.rev === "liberacao_sem_marcacao", "outra pessoa não libera", r);
await chega("Caio", "Lote 5 Q 8 livre para venda");
ok(st("e2", "8", "5") === "disponivel" && st("e2", "8", "6") === "reservado", "quem marcou libera só aquele lote");
r = await chega("Davi", "Lote 5 Quadra 8\nPaes de Carvalho vendido");
ok(st("e2", "8", "5") === "reservado" && !r.d!.duplicidades.length, "liberado e marcado de novo: não é duplicado", r.d);
await apaga(r.id);
ok(st("e2", "8", "5") === "disponivel", "mensagem apagada desfaz");
const varios = await chega("Davi", "Lote 10,11,12 Quadra 8\nPaes de Carvalho vendido");
await apaga(varios.id);
ok(["10", "11", "12"].every((l) => st("e2", "8", l) === "disponivel"), "apagada com vários lotes desfaz todos", ["10", "11", "12"].map((l) => st("e2", "8", l)));
const ed = await chega("Davi", "Lote 10,11 Quadra 8\nPaes de Carvalho vendido");
{
  const l = supa.tabelas.mon_mensagens.get(`${G}:${ed.id}`);
  l.texto_original = "Lote 13 Quadra 8\nPaes de Carvalho vendido";
  hist.find((x) => x.id === ed.id)!.texto = l.texto_original;
  l.resultado = { ...l.resultado, chave: "8-13", lotes: ["8-13"] };
  await sincronizarMensagemNasTabelas(supa, U, l.id, {});
  await desfazerDescidaDaMensagem(supa, U, l.id);
  await aplicarDescidaDaMensagem(supa, U, l.id);
}
ok(["10", "11", "13"].map((l) => st("e2", "8", l)).join() === "disponivel,disponivel,reservado", "mensagem editada troca os lotes no mapa", ["10", "11", "13"].map((l) => st("e2", "8", l)));
supa.tabelas.empreendimentos.get("e2").data.mapaPontos.find((p: any) => p.quadra === "8" && p.lote === "20").status = "vendido";
r = await chega("Davi", "Lote 20 Quadra 8\nPaes de Carvalho vendido");
ok(st("e2", "8", "20") === "vendido" && r.d!.divergencias.length === 1, "lote vendido nunca muda", r.d);
const hb = supa.tabelas.empreendimentos.get("e2").data.mapaPontos.find((p: any) => p.quadra === "40" && p.lote === "1").historico[0];
ok(hb.usuario === "Bia" && !!hb.data, "bolinha guarda corretor e hora");
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
process.exit(falhas ? 1 : 0);
