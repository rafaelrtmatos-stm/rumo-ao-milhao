import { avisosDeMapa, lotesPorExtenso, mudancaDoMapa, type PdfDoMapa } from "./avisoMapa.js";
const ok = (c: unknown, t: string) => { if (!c) { console.error("FALHOU", t); process.exit(1); } console.log("ok", t); };
const m = mudancaDoMapa(["1-1", "1-38", "2-59", "2-60", "3-25"], ["1-1"])!;
ok(m.de === 5 && m.para === 1 && m.sairam.length === 4 && !m.entraram.length, "vê os lotes que saíram");
ok(mudancaDoMapa(["1-1", "1-2"], ["1-2", "1-1"]) === null, "mesmo mapa não avisa");
ok(lotesPorExtenso(["2-60", "1-38", "2-59"]) === "Q1, LT38 · Q2, LT59 e 60" || /^Q1, LT38 · Q2, LT59/.test(lotesPorExtenso(["2-60", "1-38", "2-59"])), "lotes por extenso");
const p = (id: string, x: Partial<PdfDoMapa> = {}): PdfDoMapa => ({ id: `g:${id}`, jid: "g", em: "2026-12-26T12:00:00Z", emp: "C", nome: "Cumaru", erro: "", mudanca: null, novosLotes: null, novos: 0, ...x });
let a = avisosDeMapa([p("2", { mudanca: m, novosLotes: ["1-18", "2-43"] }), p("1", { novos: 8 })], {});
ok(a.pendencias.length === 1 && /tinha 5 lotes, agora tem 1/.test(a.pendencias[0].titulo) && a.pendencias[0].conversa!.mensagemId === "2", "avisa do mapa que mudou");
ok(a.historico.length === 2 && /^2 novos vendidos: Q1, LT18/.test(a.historico[0].titulo) && a.historico[1].titulo === "8 novos vendidos", "vendidos novos no histórico");
const id = a.pendencias[0].id;
ok(!avisosDeMapa([p("3", { mudanca: m })], { [id]: 1 }).pendencias.length, "já visto: não repete no PDF seguinte");
ok(avisosDeMapa([p("4", { mudanca: { ...m, sairam: ["1-1"] } })], { [id]: 1 }).pendencias.length === 1, "outra mudança avisa de novo");
ok(!avisosDeMapa([p("2"), p("1", { mudanca: m })], {}).pendencias.length, "só o PDF mais novo conta");
ok(avisosDeMapa([p("5", { erro: "O desenho deste mapa mudou: só 0 de 123 lotes" })], {}).pendencias.length === 1 && !avisosDeMapa([p("5", { erro: "não é mapa de lotes (tabela)" })], {}).pendencias.length, "desenho que não leu também avisa");
// ALERTA HONESTO (28/12/2026): a falha mostra o motivo REAL, sem chutar "desenho mudou".
const falha = avisosDeMapa([p("6", { erro: "só 300 de 421 bolinhas encaixaram (71%) — abaixo do mínimo. Nada foi lido." })], {}).pendencias;
ok(falha.length === 1 && falha[0].titulo === "Não consegui ler o mapa" && /só 300 de 421 bolinhas/.test(falha[0].detalhe), "falha avisa com o motivo real no detalhe");
// LEITURA PARCIAL: quantas não encaixaram + lotes na Revisão; o mesmo conjunto não repete.
const parcial = avisosDeMapa([p("7", { incertos: ["9-15", "9-14"] })], {}).pendencias;
ok(parcial.length === 1 && /Mapa lido em parte: 2 bolinhas não encaixaram/.test(parcial[0].titulo) && /Lotes na Revisão: Q9, LT14 e 15/.test(parcial[0].detalhe) && /O resto do mapa foi aplicado/.test(parcial[0].detalhe), "parcial avisa com os lotes na Revisão");
ok(!avisosDeMapa([p("8", { incertos: ["9-14", "9-15"] })], { [parcial[0].id]: 1 }).pendencias.length, "mesmo parcial não repete depois de visto");
ok(avisosDeMapa([p("9", { incertos: ["9-14"] })], { [parcial[0].id]: 1 }).pendencias.length === 1, "parcial diferente avisa de novo");
ok(avisosDeMapa([p("10", { erro: "falha real", incertos: ["9-14"] })], {}).pendencias[0].titulo === "Não consegui ler o mapa", "com erro, o aviso é o da falha (o parcial não esconde)");
// NUMERAÇÃO TROCADA (30/12/2026): aviso próprio, no lugar do parcial.
const num = avisosDeMapa([p("11", { incertos: ["1-14", "2-8"], numeracao: ["1", "2"] })], {}).pendencias;
ok(num.length === 1 && num[0].titulo === "Numeração pode estar trocada: quadras 1 e 2" && /não mudou/.test(num[0].detalhe), "avisa a numeração trocada");
ok(!avisosDeMapa([p("12", { incertos: ["1-14"], numeracao: ["2", "1"] })], { [num[0].id]: 1 }).pendencias.length, "já visto não repete");
