import { comODono, montarCentral, normalizarAjustes, normalizarCorretores, partesDaMensagem, sugestoesDaMensagem, type EntradaCentral } from "./monitoramentoCentral.js";
import { extrairLotes, leituraIncerta, classificarMensagem } from "../src/monitoramento/motor.js";
import { bolaDoMapaPrincipal, bolaDoPonto, FILTRO_INICIAL, contarPontos, dividirSelecaoQuemVendeu, faixaDoPeriodo, juntarLotes, ordenarHorarios, pontosNoPeriodo, pontosPorCorretor, ranking } from "../src/monitoramento/centralTela.js";

let falhas = 0;
const ok = (c: unknown, nome: string) => { if (c) console.log("ok", nome); else { falhas++; console.error("FALHOU", nome); } };
const p = (quadra: string, lote: string, status: string) => ({ quadra, lote, status, xPercent: 1, yPercent: 1 });
const linhas = [
  { id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: ["1", "2", "3", "4", "5", "6"].map((l) => p("1", l, l === "4" ? "disponivel" : l === "5" ? "reservado" : "vendido")) } },
  { id: "A1", data: { nome: "VILA TESTE", mapaPontos: [p("1", "1", "vendido"), p("1", "6", "vendido")] } },
];
const marca = (id: string, lote: string, nome: string, em: string, estado: string, extra: any = {}) => ({
  id, empreendimento_id: "VILA TESTE 2ª ETAPA", quadra: "1", lote, corretor_nome: nome, corretor_jid: `${nome}@lid`, estado,
  ocorrida_em: em, expira_em: null, mensagem_id: `9@g.us:${id}`, texto_original: "", data: { grupoJid: "9@g.us", ...(estado === "liberada" ? { encerradaPor: "prazo_vencido" } : {}) }, ...extra,
});
const base: EntradaCentral = {
  linhas, vendas: [{ id: "v1", empreendimentoId: "A1", quadra: "1", lote: "6", vendedor: "Ana Silva Matos", status: "ativo", data: "2026-01-02T12:00:00Z" }],
  corretores: [{ id: "ana", nome: "Ana Silva", cor: "#112233", nomes: ["Ana Silva Matos"], jids: ["Ana Silva@lid"] }],
  decisoes: {}, agora: new Date("2026-01-10T12:00:00Z"), prazoHoras: 24, nomeMapa: (l) => l.data.nome,
  marcacoes: [
    marca("m1", "1", "Ana Silva", "2026-01-08T10:00:00Z", "confirmada"),
    marca("m2", "1", "Beto", "2026-01-08T11:00:00Z", "liberada", { data: { grupoJid: "9@g.us", encerradaPor: "prazo_vencido", descida: { aplicada: true, em: "2026-01-08T11:00:05Z", chave: "1-1", statusAnterior: "disponivel" } } }),
    marca("m3", "2", "Beto", "2026-01-05T10:00:00Z", "liberada", { data: { grupoJid: "9@g.us", encerradaPor: "prazo_vencido", descida: { aplicada: true, em: "2026-01-05T10:00:05Z", chave: "1-2", statusAnterior: "disponivel" } } }),
    marca("m4", "4", "Beto", "2026-01-05T10:00:00Z", "liberada", { data: { grupoJid: "9@g.us", encerradaPor: "prazo_vencido", descida: { aplicada: true, em: "2026-01-05T10:00:05Z", chave: "1-4", statusAnterior: "disponivel" } } }),
    marca("m5", "5", "Beto", "2026-01-10T10:00:00Z", "aguardando_confirmacao", { data: { grupoJid: "9@g.us", descida: { aplicada: true, em: "2026-01-10T10:00:05Z", chave: "1-5", statusAnterior: "disponivel" } } }),
    marca("m6", "3", "Beto", "2026-01-05T10:00:00Z", "cancelada"),
  ] as any,
};
const c = montarCentral(base);
const lote = (x: ReturnType<typeof montarCentral>, l: string) => x.lotes.find((y) => y.k === `1-${l}`);
const beto = c.corretores.find((x) => x.nome === "Beto")!.id;
ok(lote(c, "1")?.c === "ana" && lote(c, "1")?.s === "vendido", "vale quem marcou primeiro");
ok(c.pendencias.some((x) => x.t === "dup" && x.opcoes.length === 2), "dois no prazo = duplicidade");
ok(lote(c, "2")?.s === "possivel" && lote(c, "2")?.c === beto, "venceu, saiu vendido e só ele marcou = ?");
ok(lote(c, "4")?.s === "vencida", "venceu e está livre = perdeu");
ok(lote(c, "5")?.s === "contando", "no prazo = contando");
ok(!lote(c, "3"), "cancelada não conta");
ok(lote(c, "6")?.c === "ana" && lote(c, "6")?.emp === "A2" && c.absorvidos.includes("A1"), "venda da 1ª etapa cai no mapa da 2ª, com o nome juntado");
const comPdf = montarCentral({ ...base, vermelhosPdf: [{ empreendimento: "VILA TESTE 2ª ETAPA", em: "2026-01-06T09:00:00Z", lotes: ["1-2", "1-5"] }] });
ok(lote(comPdf, "2")?.s === "vendido", "vermelho no PDF dentro do prazo confirma");
const guard = montarCentral({ ...base, agora: new Date("2026-01-12T12:00:00Z"), guardados: ["A2|1-5"], vermelhosPdf: [{ empreendimento: "VILA TESTE 2ª ETAPA", em: "2026-01-10T12:00:00Z", lotes: ["1-5"] }] });
ok(lote(guard, "5")?.s === "vencida", "lote guardado por ele não vira vendido pelo PDF");
const dec = montarCentral({ ...base, decisoes: { "dup:A2|1-1": { r: beto, em: "" }, "pos:A2|1-2": { r: "", em: "" }, "dono:A2|1-3": { r: "ana", em: "" } } });
ok(lote(dec, "1")?.c === beto && !dec.pendencias.length, "decisão dele manda e some da lista");
ok(!lote(dec, "2") && lote(dec, "3")?.c === "ana", "não foi ele / quem vendeu");
const tela: any = { ...c, admin: true, agora: base.agora.toISOString(), empreendimentos: [], mapas: [], historico: [], grupos: [], ajustes: normalizarAjustes(null) };
const rk = ranking(tela, FILTRO_INICIAL, +base.agora);
ok(rk[0].c.id === "ana" && rk[0].total === 2 && rk[1].possiveis.length === 1 && rk[1].perdeu.length === 1 && rk[1].total === 0, "ranking");
ok(ranking({ ...tela, ajustes: normalizarAjustes({ contarDuvida: true }) }, FILTRO_INICIAL, +base.agora)[1].total === 1, "contar o ? como venda");
ok(ranking({ ...tela, ajustes: normalizarAjustes({ contarDuvida: true, mostrarDuvida: false }) }, FILTRO_INICIAL, +base.agora)[1].total === 1, "contar vale com o ? escondido no mapa");
{
  const bolas = (duvida: boolean) => Object.values(pontosPorCorretor(linhas[0].data && { id: "A2", ...linhas[0].data }, c.lotes, true, duvida)).map((x) => bolaDoPonto(x, () => "#112233", duvida));
  ok(bolas(false).every((b) => b.marca !== "duvida") && bolas(false).some((b) => b.metade), "chave desligada: nenhum ? no mapa e a metade do corretor fica");
  ok(bolas(true).filter((b) => b.marca === "duvida").length === 2, "chave ligada: possível venda e sem corretor com ?");
}
ok(ranking(tela, { ...FILTRO_INICIAL, periodo: "Personalizado", de: "2026-01-08", ate: "2026-01-08" }, +base.agora).length === 1, "período personalizado");
ok(faixaDoPeriodo({ periodo: "Ontem", de: "", ate: "" }, +new Date("2026-01-10T02:00:00Z"))![0] === "2026-01-08", "dia de Santarém");
ok(juntarLotes(["10", "2", "1", "3", "7", "8"]) === "1 a 3, 7, 8, 10", "junta lotes");
const pts = pontosPorCorretor(linhas[0].data && { id: "A2", ...linhas[0].data }, c.lotes, true, true);
ok(pts["1-3"].tipo === "semCorretor" && pts["1-4"].tipo === "vencida" && pontosPorCorretor({ id: "A2", ...linhas[0].data }, c.lotes, false, true)["1-4"].tipo === "livre", "bolinhas do mapa");
{ // Período do mapa: vale o dia de Santarém; sem data só em "Tudo".
  const p: any = { a: { tipo: "vendido", c: "x", lote: { em: "2026-12-26T02:00:00Z" } }, b: { tipo: "contando", c: "x", lote: { em: "2026-12-26T12:00:00Z" } }, c: { tipo: "vendido", c: "x", lote: { em: "" } }, d: { tipo: "livre", c: "" } };
  const so = (de: string, ate: string) => Object.keys(pontosNoPeriodo(p, [de, ate])).join();
  ok(so("2026-12-25", "2026-12-25") === "a" && so("2026-12-26", "2026-12-26") === "b" && so("2026-12-25", "2026-12-26") === "a,b" && Object.keys(pontosNoPeriodo(p, null)).length === 4, "mapa por período");
}
ok(normalizarCorretores([{ id: "a", nome: "A", cor: "red" }, { id: "a", nome: "B" }, { nome: "x" }]).length === 1, "corretores sem repetir");
{ // Chaves do cartão "Mapa e bolinhas" (29/12/2026): nascem LIGADAS
  // (= o comportamento de sempre) e desligam uma a uma.
  const padrao = normalizarAjustes(null);
  ok(padrao.ignorarTabelaPreco === true && padrao.vendidoNuncaVolta === true, "mapa e bolinhas: as duas chaves novas nascem ligadas");
  const so1 = normalizarAjustes({ ignorarTabelaPreco: false });
  ok(so1.ignorarTabelaPreco === false && so1.vendidoNuncaVolta === true, "desligar a tabela não mexe na do vendido");
  const so2 = normalizarAjustes({ vendidoNuncaVolta: false });
  ok(so2.vendidoNuncaVolta === false && so2.ignorarTabelaPreco === true, "desligar a do vendido não mexe na da tabela");
}
// Cores no mapa principal
{
  const jid = "Ana Silva@lid";
  const lista = comODono([], [{ nome: "Ana Silva Corretora", jid }, { nome: "Ana Silva Matos" }, { nome: "Ana Matos (Administrador)" }, { nome: "Ana Souza", jid: "s@lid" }], [jid]);
  ok(lista.length === 1 && lista[0].nomes!.length === 3 && lista[0].cor === "#6b7280", "ela com três nomes é uma pessoa só, em cinza");
  const cc = montarCentral({ ...base, corretores: comODono(base.corretores.map(({ cor, ...x }) => x), [{ nome: "Ana Silva", jid }], [jid]), vermelhosPdf: [{ empreendimento: "VILA TESTE 2ª ETAPA", em: "2026-01-08T12:00:00Z", lotes: ["1-1", "1-3"] }] });
  const t: any = { ...tela, ...cc }, dev = { id: "A2", ...linhas[0].data }, b = (l: string) => bolaDoMapaPrincipal(t, dev, dev.mapaPontos.find((x) => x.lote === l));
  ok(b("1")?.cor === "#111827" && b("1")?.metade, "dela e confirmado no PDF: metade preta, metade vermelha");
  ok(b("6")?.cor === "#111827" && !b("6")?.metade, "venda dela sem PDF: preta inteira");
  ok(b("5") && b("5")!.cor !== "#6b7280" && !b("5")!.metade, "reserva de outro: inteira na cor dele");
  ok(b("4") === null && b("3") === null, "livre e vendido sem corretor ficam como sempre");
  ok(bolaDoMapaPrincipal({ ...t, comPdf: [] }, dev, dev.mapaPontos[0]) === null, "mapa sem PDF não muda");
}
// Leitor
const L = (t: string) => extrairLotes(t).map((x) => `${x.quadra}-${x.lote}`).join(" ");
ok(L("Vendi 10 da 2") === "2-10" && classificarMensagem("Vendi 10 da 2").tipo === "venda", "vendi 10 da 2");
ok(L("Vendi o lote vinte e cinco da quadra dois") === "2-25" && L("lote dez e onze quadra trinta e sete vendido") === "37-10 37-11", "número por extenso");
ok(L("Lote 5 quadra 2/3 vendido") === "" && leituraIncerta("Lote 5 quadra 2/3 vendido"), "quadra 2/3 vai para conferência");
ok(L("Lote 5 quadra 2, 10 parcelas vendido") === "2-5" && L("Vendi 10 da 2ª etapa") === "" && L("Vendi um lote na quadra 5") === "", "não inventa lote");
ok(partesDaMensagem("Lote 5 quadra 2/3 vendido").quadras.join() === "2,3", "separa as duas quadras");
const lq = [{ id: "Z", data: { nome: "Z", mapaPontos: [p("2", "5", "disponivel"), p("3", "5", "disponivel")] } }];
ok(sugestoesDaMensagem("Lote 5 quadra 2/3 vendido", [{ id: "Z", nome: "Z" }], lq).map((s) => s.rotulo).join() === "Quadra 2,Quadra 3,As duas", "botões da quadra dupla");
ok(sugestoesDaMensagem("Lote 5 quadra 2 vendido", [{ id: "Z", nome: "Z" }], lq)[0].emp === "Z" && !sugestoesDaMensagem("Lote 9 quadra 2 vendido", [{ id: "Z", nome: "Z" }], lq).length, "só sugere mapa que tem o lote");
const hs = [{ t: "2026-12-26T12:00:00Z" }, { t: "2026-12-25T12:00:00Z" }, { t: "2026-12-27T12:00:00Z" }];
const dias = (o: "crescente" | "decrescente") => ordenarHorarios(hs, (x) => x.t, o).map((x) => x.t.slice(8, 10)).join();
ok(dias("crescente") === "25,26,27" && dias("decrescente") === "27,26,25" && hs[0].t.startsWith("2026-12-26"), "horários crescente e decrescente, sem mexer na lista original");
// ── Aba "Reservas vencidas" (27/12/2026): só a vencida SEM destino ──
const hor = (x: ReturnType<typeof montarCentral>, id: string) => x.horarios.find((y) => y.id === id);
ok(hor(c, "m4")?.semDestino === true && hor(c, "m4")?.s === "vencida", "venceu e o lote ficou livre = vencida sem destino");
ok(!hor(c, "m3")?.semDestino, "venceu, mas o lote saiu vendido (possível) = fora das vencidas");
ok(!hor(c, "m2")?.semDestino, "venceu, mas o lote vendeu pela marcação de outro = fora das vencidas");
ok(!hor(c, "m5")?.semDestino && !hor(c, "m1")?.semDestino, "contando e confirmada nunca são vencidas sem destino");
const base2: EntradaCentral = {
  ...base, vendas: [], decisoes: { "dono:A2|1-3": { r: "", em: "" } },
  linhas: [{ id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: [p("1", "1", "disponivel"), p("1", "2", "reservado"), p("1", "3", "vendido")] } }],
  marcacoes: [
    marca("r1", "1", "Beto", "2026-01-05T10:00:00Z", "liberada"),
    marca("r2", "1", "Ana Silva", "2026-01-09T10:00:00Z", "aguardando_confirmacao", { expira_em: "2026-01-11T10:00:00Z", data: { grupoJid: "9@g.us", descida: { aplicada: true, em: "2026-01-09T10:00:05Z", chave: "1-1", statusAnterior: "disponivel" } } }),
    marca("r3", "2", "Beto", "2026-01-05T10:00:00Z", "liberada"),
    marca("r4", "3", "Beto", "2026-01-05T10:00:00Z", "liberada"),
  ] as any,
};
const c2 = montarCentral(base2);
ok(!hor(c2, "r1")?.semDestino && hor(c2, "r2")?.s === "contando", "venceu e outro reservou de novo (contando) = fora das vencidas");
ok(!hor(c2, "r3")?.semDestino && hor(c2, "r3")?.s === "vencida", "lote reservado no mapa sem marcação nova = fora das vencidas (o s sozinho diria vencida)");
ok(!hor(c2, "r4")?.semDestino, "lote vendido, decidido sem corretor = fora das vencidas");
// ── Reservas canceladas (28/12/2026): o conjunto de chaves ────────
// A marcação cancelada não segura o lote (sem LoteCentral), mas a
// chave fica no conjunto que a classificação do mapa usa pra separar
// os livres que já tiveram uma reserva cancelada. O conjunto guarda
// TODA marcação cancelada do mapa (lote livre ou não); quem decide a
// linha da classificação é a bolinha de hoje (teste do cliente).
const baseC: EntradaCentral = {
  ...base,
  linhas: [
    { id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: [...["1", "2", "3", "4", "5", "6"].map((l) => p("1", l, l === "4" ? "disponivel" : l === "5" ? "reservado" : "vendido")), p("1", "7", "disponivel")] } },
    linhas[1],
  ],
  marcacoes: [...base.marcacoes, marca("m7", "7", "Beto", "2026-01-06T10:00:00Z", "cancelada")] as any,
};
const cC = montarCentral(baseC);
ok(cC.canceladas.includes("A2|1-7"), "cancelada em lote livre entra no conjunto das canceladas");
ok(cC.canceladas.includes("A2|1-3"), "cancelada em lote vendido também fica guardada (a linha é da bolinha de hoje)");
ok(!lote(cC, "7"), "cancelada não segura o lote (sem situação na central)");
ok(!cC.canceladas.some((x) => x.endsWith("|1-4")), "vencida por prazo NÃO é cancelada");

// ── Trilha de editadas/apagadas (28/12/2026) ─────────────────────
// Os eventos brutos de mon_historico viram eventos resolvidos pro
// empreendimento canônico, com de/para separados por quadra e lote.
// Empreendimento desconhecido não entra — nada é inventado.
const cE = montarCentral({
  ...base,
  eventos: [
    { acao: "editada", em: "2026-01-09T15:02:00Z", detalhe: { empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["1-2"], paraChaves: ["1-3"], corretorNome: "Beto", marcadaEm: "2026-01-09T14:47:00Z", tipoMarcacao: "marcacao" } },
    { acao: "apagada", em: "2026-01-09T16:40:00Z", detalhe: { empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["1-4"], paraChaves: [], corretorNome: "Beto", marcadaEm: "2026-01-09T15:37:00Z", tipoMarcacao: "venda" } },
    { acao: "editada", em: "2026-01-09T17:00:00Z", detalhe: { empreendimento: "MAPA QUE NAO EXISTE", deChaves: ["1-1"], paraChaves: ["1-2"] } },
    { acao: "registrada", em: "2026-01-09T18:00:00Z", detalhe: { empreendimento: "VILA TESTE 2ª ETAPA", deChaves: ["1-1"], paraChaves: [] } },
  ],
});
ok(cE.eventos.length === 2, "trilha: só editada/apagada com empreendimento conhecido entram");
ok(cE.eventos[0].tipo === "apagada" && cE.eventos[1].tipo === "editada", "trilha: eventos do mais novo pro mais antigo");
const evEd = cE.eventos.find((x) => x.tipo === "editada")!;
ok(evEd.emp === "A2" && evEd.de[0].q === "1" && evEd.de[0].l === "2" && evEd.para[0].q === "1" && evEd.para[0].l === "3" && evEd.por === "Beto" && evEd.marcadaEm.startsWith("2026-01-09T14:47"), "trilha: edição resolvida com de/para, quem marcou e quando marcou");
const evAp = cE.eventos.find((x) => x.tipo === "apagada")!;
ok(evAp.de[0].l === "4" && evAp.para.length === 0 && evAp.tipoMarcacao === "venda", "trilha: apagada sem destino, com o tipo da marcação original");
ok(montarCentral(base).eventos.length === 0, "trilha: sem eventos brutos, lista vazia");
// ── Contando só com o que DESCEU pro cadastro (29/12/2026) ───
// O caso real da Q11 do Paes: a marcação pendente que NÃO desceu
// não gera timer — nem a de outro corretor barrada porque o lote
// já estava reservado (L16 do Ivanilson: a reserva do cadastro
// era a do Rafael), nem o recado posterior que o cadastro não
// acolheu (L17: a reserva real era a das 13:49, já vencida).
// Quem desceu conta normal, com o prazo da hora original; e a
// prova no histórico da bolinha vale quando a derivação apagou
// o carimbo da linha (L18).
const pontoH = (quadra: string, lote: string, status: string, historico: any[] = []) => ({ quadra, lote, status, xPercent: 1, yPercent: 1, historico });
const histDescida = (usuario: string, data: string, mensagemId: string, chave: string) => ({ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario, data, origem: "monitoramento", mensagemId, chave });
const marcaQ = (id: string, lote: string, nome: string, em: string, estado: string, data: any = { grupoJid: "9@g.us" }) => ({
  id, empreendimento_id: "PAES TESTE", quadra: "11", lote, corretor_nome: nome, corretor_jid: `${nome}@lid`, estado,
  ocorrida_em: em, expira_em: null, mensagem_id: `9@g.us:${id}`, texto_original: "", data,
});
const baseQ: EntradaCentral = {
  linhas: [{ id: "P1", data: { nome: "PAES TESTE", mapaPontos: [
    pontoH("11", "15", "reservado", [histDescida("Ivanilson Arruda", "2026-12-28T19:11:53Z", "i15", "11-15")]),
    pontoH("11", "16", "reservado", [histDescida("Rafael Tavares Corretor", "2026-12-27T14:46:58Z", "r16a", "11-16")]),
    pontoH("11", "17", "reservado", [histDescida("Rafael Tavares Corretor", "2026-12-28T16:49:26Z", "r17a", "11-17")]),
    pontoH("11", "18", "reservado", [histDescida("Duda Prado", "2026-12-29T10:00:00Z", "d18", "11-18")]),
  ] } }],
  vendas: [], corretores: [], decisoes: {}, agora: new Date("2026-12-29T15:00:00Z"), prazoHoras: 24, nomeMapa: (l) => l.data.nome,
  marcacoes: [
    marcaQ("i15", "15", "Ivanilson Arruda", "2026-12-28T19:11:53Z", "aguardando_confirmacao", { grupoJid: "9@g.us", descida: { aplicada: true, em: "2026-12-28T19:11:59Z", chave: "11-15", statusAnterior: "disponivel" } }),
    marcaQ("r16", "16", "Rafael Tavares Corretor", "2026-12-27T14:46:58Z", "liberada", { grupoJid: "9@g.us", encerradaPor: "prazo_vencido", descida: { aplicada: true, em: "2026-12-27T14:47:01Z", chave: "11-16", statusAnterior: "disponivel" } }),
    marcaQ("i16", "16", "Ivanilson Arruda", "2026-12-28T19:11:53Z", "aguardando_confirmacao"),
    marcaQ("r17", "17", "Rafael Tavares Corretor", "2026-12-28T19:14:50Z", "aguardando_confirmacao"),
    marcaQ("d18", "18", "Duda Prado", "2026-12-29T10:00:00Z", "aguardando_confirmacao"),
  ] as any,
};
const cQ = montarCentral(baseQ);
const loteQ = (l: string) => cQ.lotes.find((y) => y.k === `11-${l}`);
ok(loteQ("15")?.s === "contando" && hor(cQ, "i15")?.s === "contando", "Q11 L15: desceu = contando");
ok(hor(cQ, "i15")?.fim === "2026-12-29T19:11:53.000Z", "Q11 L15: o timer de quem desceu acaba na hora original + 24h");
ok(loteQ("16")?.fonte === "voce" && hor(cQ, "i16")?.s !== "contando", "Q11 L16: marcação que NÃO desceu (a reserva do cadastro era de outro) = sem timer");
ok(loteQ("17")?.fonte === "voce" && hor(cQ, "r17")?.s !== "contando", "Q11 L17: recado que não desceu = sem timer fantasma");
ok(loteQ("18")?.s === "contando" && hor(cQ, "d18")?.s === "contando", "Q11 L18: sem o carimbo na linha, a prova no histórico da bolinha faz contar");
ok(cQ.horarios.filter((h) => h.s === "contando").length === 2, "Q11: no Contando só entram os dois que desceram");
// ── "Editar quem vendeu" nas RESERVAS (30/12/2026) ─────────────
// A decisão dono: passa a governar também a autoria da bolinha
// reservada (contando/vencida), sem mexer em status, prazo nem no
// dono da marcação original (o histórico segue com quem marcou).
const donoCont = montarCentral({ ...base, decisoes: { "dono:A2|1-5": { r: "ana", em: "" } } });
ok(lote(donoCont, "5")?.s === "contando" && lote(donoCont, "5")?.c === "ana" && lote(donoCont, "5")?.fonte === "voce", "dono: na contando troca o corretor e segue contando");
ok(hor(donoCont, "m5")?.c === beto, "dono: na contando NÃO muda quem marcou (histórico intacto)");
const donoVenc = montarCentral({ ...base, decisoes: { "dono:A2|1-4": { r: "ana", em: "" } } });
ok(lote(donoVenc, "4")?.s === "vencida" && lote(donoVenc, "4")?.c === "ana", "dono: na vencida troca o corretor e segue vencida");
const donoSem = montarCentral({ ...base, decisoes: { "dono:A2|1-5": { r: "", em: "" } } });
ok(lote(donoSem, "5")?.s === "contando" && lote(donoSem, "5")?.c === "", "dono: vazio na contando = reserva segue, sem corretor");
const donoPoss = montarCentral({ ...base, decisoes: { "dono:A2|1-2": { r: "ana", em: "" } } });
ok(lote(donoPoss, "2")?.s === "vendido" && lote(donoPoss, "2")?.c === "ana", "dono: na possível venda segue a regra das vendidas");
const donoMisto = montarCentral({ ...base, decisoes: { "dono:A2|1-5": { r: "ana", em: "" }, "dono:A2|1-4": { r: "ana", em: "" } } });
const ptsMisto = pontosPorCorretor({ id: "A2", ...linhas[0].data }, donoMisto.lotes, true, true);
ok(ptsMisto["1-5"].tipo === "contando" && ptsMisto["1-5"].c === "ana" && ptsMisto["1-4"].tipo === "vencida" && ptsMisto["1-4"].c === "ana", "mapa por corretor: metade das reservadas muda com a decisão");
const contMisto = contarPontos(ptsMisto);
ok(contMisto.porC.get("ana")?.contando === 1 && contMisto.porC.get("ana")?.vencida === 1 && !contMisto.porC.get(beto)?.contando, "contando/contagens por corretor refletem a troca");
// Seleção mista do "Editar quem vendeu": entram vendida, possível,
// sem corretor, contando e vencida; livre e reservada sem marcação
// ficam de fora.
const divQuem = dividirSelecaoQuemVendeu([
  { k: "1-1", tipo: "vendido" as const }, { k: "1-2", tipo: "possivel" as const }, { k: "1-3", tipo: "semCorretor" as const },
  { k: "1-5", tipo: "contando" as const }, { k: "1-4", tipo: "vencida" as const },
  { k: "1-6", tipo: "livre" as const }, { k: "1-7", tipo: "reservado" as const },
]);
ok(divQuem.entram.map((x) => x.k).join() === "1-1,1-2,1-3,1-5,1-4" && divQuem.fora.map((x) => x.k).join() === "1-6,1-7", "seleção mista: quem entra e quem fica de fora no Editar quem vendeu");
// ── Quem vendeu/reservou AO MARCAR (30/12/2026) ────────────────
// A folha de corretores entrou nas ações de marcar da barra:
// "Marcar como vendido" e o botão Reservar gravam a decisão
// dono: na hora da marcação. Pras VENDIDAS, o ramo dono: de
// sempre resolve (a bolinha vermelha — testes acima). Pras
// RESERVAS DO PAINEL — gravadas direto no cadastro pelo botão
// Reservar, sem marcação do grupo por trás — o motor ganha o
// ramo da reserva do cadastro: a autoria é a decisão, a data é
// a do histórico da bolinha e o prazo é o de sempre.
const histPainel = (data: string) => [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data, aguardandoGrupo: true }];
const linhasPainel = [
  { id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: [
    { quadra: "1", lote: "7", status: "reservado", xPercent: 1, yPercent: 1, historico: histPainel("2026-01-10T10:00:00Z") },
    { quadra: "1", lote: "8", status: "reservado", xPercent: 1, yPercent: 1, historico: histPainel("2026-01-05T10:00:00Z") },
    { quadra: "1", lote: "9", status: "reservado", xPercent: 1, yPercent: 1 },
  ] } },
];
const basePainel: EntradaCentral = { ...base, linhas: linhasPainel, vendas: [], marcacoes: [] as any, decisoes: {} };
const loteP = (x: ReturnType<typeof montarCentral>, l: string) => x.lotes.find((y) => y.k === `1-${l}`);
const semDecisao = montarCentral(basePainel);
ok(loteP(semDecisao, "7")?.s === "contando" && loteP(semDecisao, "8")?.s === "contando" && !loteP(semDecisao, "9"), "reserva dele sem decisão: conta como dele e não vence; sem histórico, nada");
const painelAna = montarCentral({ ...basePainel, decisoes: { "dono:A2|1-7": { r: "ana", em: "" } } });
ok(loteP(painelAna, "7")?.s === "contando" && loteP(painelAna, "7")?.c === "ana" && loteP(painelAna, "7")?.fonte === "voce" && loteP(painelAna, "7")?.em === "2026-01-10T10:00:00Z", "reserva do painel com corretor escolhido ao reservar: contando dele, da data do histórico");
const painelSem = montarCentral({ ...basePainel, decisoes: { "dono:A2|1-7": { r: "", em: "" } } });
ok(loteP(painelSem, "7")?.s === "contando" && loteP(painelSem, "7")?.c === "", "reserva do painel 'sem corretor': contando, sem atribuição");
const painelVenc = montarCentral({ ...basePainel, decisoes: { "dono:A2|1-8": { r: "ana", em: "" } } });
ok(loteP(painelVenc, "8")?.s === "vencida" && loteP(painelVenc, "8")?.c === "ana", "reserva do painel fora do prazo com decisão: vencida do escolhido");
ok(!loteP(montarCentral({ ...basePainel, decisoes: { "dono:A2|1-9": { r: "ana", em: "" } } }), "9"), "bolinha reservada sem histórico: a decisão não inventa reserva");
const ptsPainel = pontosPorCorretor({ id: "A2", ...linhasPainel[0].data }, painelAna.lotes, true, true);
ok(ptsPainel["1-7"].tipo === "contando" && ptsPainel["1-7"].c === "ana" && ptsPainel["1-8"].tipo === "contando", "mapa por corretor: reserva atribuída pinta na cor dele; a do Rafael também conta");
ok(contarPontos(ptsPainel).porC.get("ana")?.contando === 1, "contagens: a reserva atribuída ao marcar conta pro corretor escolhido");
// Marcação válida do grupo continua mandando (a decisão governa
// ELA, pelo ramo do PR #59): a data é a da marcação, não a do
// histórico da bolinha — mesmo com o histórico mais novo.
const linhasGrupo = [
  { id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: [
    { quadra: "1", lote: "5", status: "reservado", xPercent: 1, yPercent: 1, historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Beto", data: "2026-01-10T11:30:00Z", origem: "monitoramento", mensagemId: "9@g.us:m5" }] },
  ] } },
];
const donoGrupo = montarCentral({ ...base, linhas: linhasGrupo, decisoes: { "dono:A2|1-5": { r: "ana", em: "" } } });
ok(lote(donoGrupo, "5")?.s === "contando" && lote(donoGrupo, "5")?.c === "ana" && lote(donoGrupo, "5")?.em === "2026-01-10T10:00:00Z", "marcação válida do grupo + decisão: governa a marcação (data dela), com o corretor da decisão");
// Renovação no painel de uma reserva vencida de outro: a reserva
// NOVA (histórico fresco do cadastro) manda — contando do
// escolhido, não a vencida da marcação antiga.
const linhasRenova = [
  { id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: [
    { quadra: "1", lote: "4", status: "reservado", xPercent: 1, yPercent: 1, historico: histPainel("2026-01-10T10:00:00Z") },
  ] } },
];
const renova = montarCentral({ ...base, linhas: linhasRenova, decisoes: { "dono:A2|1-4": { r: "ana", em: "" } } });
ok(lote(renova, "4")?.s === "contando" && lote(renova, "4")?.c === "ana", "renovou no painel a reserva vencida de outro: contando do escolhido (a reserva nova manda)");
// ── Aberta no prazo SEM descida NÃO é vencida (31/12/2026) ────
// O caso real da Q44 do Paes 3ª: a marcação dele (A50C) chegou
// com a bolinha já reservada pela marcação anterior, nunca
// ganhou a prova de descida e a Central a selava "vencida" com
// 2 minutos de vida — o prazo (24h) estava longe de acabar.
// Vencida é só com o prazo estourado (ou liberada/prazo_vencido);
// aberta dentro do prazo sem descida é pendência: sem situação
// na camada do corretor e "outro" nos Horários.
const linhasSD = [
  { id: "A2", data: { nome: "VILA TESTE 2ª ETAPA", mapaPontos: [p("1", "20", "disponivel"), p("1", "21", "disponivel")] } },
];
const semDescida = montarCentral({ ...base, linhas: linhasSD, vendas: [], decisoes: {}, marcacoes: [
  marca("s1", "20", "Beto", "2026-01-10T10:00:00Z", "aguardando_confirmacao"),
] as any });
ok(!lote(semDescida, "20"), "sem descida no prazo: lote NÃO sai vencida (sem situação na camada)");
ok(hor(semDescida, "s1")?.s === "outro" && hor(semDescida, "s1")?.semDestino === false, "sem descida no prazo: horário é 'outro', fora das Reservas vencidas");
const semDescidaDec = montarCentral({ ...base, linhas: linhasSD, vendas: [], decisoes: { "dono:A2|1-20": { r: "ana", em: "" } }, marcacoes: [
  marca("s1", "20", "Beto", "2026-01-10T10:00:00Z", "aguardando_confirmacao"),
] as any });
ok(!lote(semDescidaDec, "20"), "sem descida no prazo COM decisão dono:: também não sai vencida");
const semDescidaVelha = montarCentral({ ...base, linhas: linhasSD, vendas: [], decisoes: {}, marcacoes: [
  marca("s2", "21", "Beto", "2026-01-08T10:00:00Z", "aguardando_confirmacao"),
] as any });
ok(lote(semDescidaVelha, "21")?.s === "vencida" && hor(semDescidaVelha, "s2")?.s === "vencida", "sem descida mas com o prazo ESTOURADO: vencida de verdade, como sempre");
// O caso Q44 inteiro, com a bolinha completa que a rota
// /central agora entrega (reserva do painel + histórico): a
// reserva dele pelo painel segura o "contando" mesmo com a
// marcação do grupo sem descida e a decisão dono: por cima.
const pontoQ44 = {
  quadra: "44", lote: "7", status: "reservado", xPercent: 1, yPercent: 1,
  reserva: { para: "vender", dono: "Rafael Tavares", em: "2026-12-31T20:19:11.886Z", por: "Rafael Tavares" },
  historico: [
    { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data: "2026-12-31T19:40:48.346Z", aguardandoGrupo: true, reservaDe: "Rafael Tavares", tipoReserva: "vender" },
    { tipo: "alteracao_status", de: "reservado", para: "reservado", usuario: "Rafael Tavares Corretor", data: "2026-12-31T19:41:01.457Z", origem: "monitoramento", mensagemId: "3EB0Q44", chave: "44-7", fundidaComCadastro: true },
    { tipo: "alteracao_status", de: "reservado", para: "disponivel", usuario: "Rafael Tavares", data: "2026-12-31T20:19:00.904Z" },
    { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data: "2026-12-31T20:19:11.886Z", aguardandoGrupo: true, reservaDe: "Rafael Tavares", tipoReserva: "vender" },
  ],
};
const marcaQ44 = {
  id: "a50c", empreendimento_id: "PAES TESTE 3", quadra: "44", lote: "7", corretor_nome: "Rafael Tavares Corretor", corretor_jid: "Rafael Tavares Corretor@lid", estado: "aguardando_confirmacao",
  ocorrida_em: "2026-12-31T20:17:39.000Z", expira_em: null, mensagem_id: "9@g.us:a50c", texto_original: "Lote 7, 8, 21 Quadra 44", data: { grupoJid: "9@g.us" },
};
const cQ44 = montarCentral({
  linhas: [{ id: "P3", data: { nome: "PAES TESTE 3", mapaPontos: [pontoQ44] } }],
  vendas: [], decisoes: { "dono:P3|44-7": { r: "rafa", em: "" } }, agora: new Date("2026-12-31T20:25:00.000Z"), prazoHoras: 24, nomeMapa: (l) => l.data.nome,
  corretores: [{ id: "rafa", nome: "Rafael Tavares", dono: true, nomes: ["Rafael Tavares Corretor"], jids: ["Rafael Tavares Corretor@lid"] }],
  marcacoes: [marcaQ44] as any,
});
const loteQ44 = cQ44.lotes.find((y) => y.k === "44-7");
ok(loteQ44?.s === "contando" && loteQ44?.c === "rafa" && loteQ44?.fonte === "voce", "Q44: reserva do painel dele segura o contando (marcação sem descida não derruba pra vencida)");
ok(hor(cQ44, "a50c")?.s !== "vencida", "Q44: a marcação sem descida não é chamada de vencida nos Horários");
if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1); }
