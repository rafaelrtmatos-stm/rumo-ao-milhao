import { automaticaLigada, escolherPdfDoMapa, idDaEtapa, normalizarAtualizacao, pdfServeAoMapa, type DocMapa } from "./atualizacaoMapas.js";
import { mudarVezes, erroDaEscolha, resumoDaEscolha, rotuloQuando, textoDaAtualizacao, QUANDO_PADRAO } from "../src/monitoramento/atualizacaoMapa.js";
let n = 0, f = 0;
const ok = (c: unknown, t: string) => { n++; if (!c) { f++; console.error("FALHOU", t); } };

const q = normalizarAtualizacao({ modo: "horas", horas: ["20:00", "08:00", "25:00", "08:00"], dias: [6, 0, 9, 0] });
ok(q.modo === "horas" && q.horas.join() === "08:00,20:00" && q.dias.join() === "0,6", "limpa horários e dias");
ok(normalizarAtualizacao(null).modo === "manual", "sem escolha é manual");
ok(normalizarAtualizacao({ modo: "x" }).modo === "manual", "modo estranho é manual");
ok(normalizarAtualizacao({ modo: "auto", dias: [] }).dias.length === 0, "nenhum dia continua nenhum dia");

const sexta = new Date("2027-01-02T01:00:00Z"); // 22h de sexta em Santarém
const sabado = new Date("2027-01-02T04:00:00Z");
const auto = normalizarAtualizacao({ modo: "auto", ate: null });
ok(automaticaLigada(auto, sexta) && !automaticaLigada(auto, sabado), "fim de semana fora por padrão, no dia de Santarém");
ok(!automaticaLigada({ ...auto, ate: "2027-01-02T00:59:00Z" }, sexta), "passou das 24 horas, desliga");
ok(!automaticaLigada(undefined, sexta), "sem escolha não liga");

const pts = (qd: string, st: string, k = 3) => Array.from({ length: k }, (_, i) => ({ quadra: qd, lote: String(i + 1), status: st }));
const linhas = [
  { id: "p2", data: { nome: "PAES DE CARVALHO 2ª ETAPA", mapaPontos: pts("10", "disponivel") } },
  { id: "p3", data: { nome: "PAES DE CARVALHO 3ª ETAPA", mapaPontos: pts("1", "disponivel") } },
  { id: "j", data: { nome: "Jussaramia", mapaPontos: pts("1", "disponivel") } },
];
ok(pdfServeAoMapa("PAES DE CARVALHO", linhas[0], linhas) === "direto", "PDF sem etapa é o da 2ª");
ok(pdfServeAoMapa("PAES DE CARVALHO", linhas[1], linhas) === "familia", "e serve à 3ª como empreendimento inteiro");
ok(pdfServeAoMapa("Jussaramia", linhas[1], linhas) === null, "outro empreendimento não serve");

const doc = (id: string, em: string, emp: string, x: Partial<DocMapa> = {}): DocMapa => ({ id, recebida_em: em, arquivo: "paes_mapa_lotes.pdf", emp, lido: false, ...x });
const docs = [
  doc("g@g.us:B", "2027-01-01T12:00:00Z", "PAES DE CARVALHO", { lido: true }),
  doc("g@g.us:A", "2027-01-01T10:00:00Z", "PAES DE CARVALHO"),
  doc("g@g.us:X", "2027-01-01T13:00:00Z", "PAES DE CARVALHO", { apagada: true }),
  doc("g@g.us:T", "2027-01-01T14:00:00Z", "PAES DE CARVALHO", { arquivo: "Preço - Paes de Carvalho.pdf" }),
];
ok(escolherPdfDoMapa(docs, linhas[0], linhas)?.doc.id === "g@g.us:B" && escolherPdfDoMapa(docs, linhas[0], linhas)?.lido, "pega o último que não foi apagado nem é tabela de preço");
ok(escolherPdfDoMapa(docs, linhas[1], linhas)?.lido === false, "lido na 2ª não conta como lido na 3ª");
const comEtapa = [...docs, doc(`manual:${idDaEtapa("p3", "g@g.us:B")}`, "2027-01-01T12:00:00Z", "PAES DE CARVALHO 3ª ETAPA", { lido: true, origem: "g@g.us:B" })];
ok(escolherPdfDoMapa(comEtapa, linhas[1], linhas)?.lido === true, "depois de ler para a 3ª, não repete");
ok(escolherPdfDoMapa(docs, linhas[2], linhas) === null, "sem PDF, nada");

ok(mudarVezes(["09:00"], 3).join() === "09:00,08:00,12:00" && mudarVezes(["08:00", "12:00"], 1).join() === "08:00", "mudar vezes por dia mantém os escolhidos");
ok(erroDaEscolha({ ...QUANDO_PADRAO, modo: "auto", dias: [] }) !== "" && erroDaEscolha({ ...QUANDO_PADRAO, modo: "horas", horas: [""] }) !== "", "não salva sem dia nem com horário vazio");
ok(resumoDaEscolha({ ...QUANDO_PADRAO, modo: "horas" }) === "Atualiza às 08:00, 12:00 e 20:00, Seg, Ter, Qua, Qui e Sex.", "resumo dos horários");
ok(rotuloQuando({ ...QUANDO_PADRAO, modo: "auto", ate: new Date(Date.now() - 1000).toISOString() }) === "Só quando eu tocar", "automática vencida aparece desligada");
ok(textoDaAtualizacao("Paes", { estado: "atualizado", resumo: { novosVendidos: 2, parcial: { numeracao: ["1", "2"] } } }).includes("2 quadras não foram lidas"), "avisa quando a leitura foi parcial");
console.log(`${n - f}/${n}`);
process.exit(f ? 1 : 0);
