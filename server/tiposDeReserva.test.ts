// Regras da reserva fechadas com o Rafael em 31/12/2026: já tem cliente,
// para vender, reserva de outro corretor e reserva vencida.
import { classificarPontoCliente as cl, corNoLink, pontoCancelado, pontoComTipo, pontoReservado, reservaVencidaDoPonto, situacaoDoLote, soltarVencida, trocarDono } from "./mapaReservas";
import { bloqueioDoReservar, dadosDoLote, nomeNaBolinha, quandoLibera } from "../src/monitoramento/painelSelecao";
import { montarHistoricoLote } from "../src/monitoramento/historicoLote";
let f = 0, n = 0;
const ok = (c: boolean, t: string, x?: unknown) => { n++; console.log(c ? "ok" : "FALHOU", t, c ? "" : JSON.stringify(x)); if (!c) f++; };
const T = (h: number) => new Date(Date.parse("2026-12-30T12:00:00Z") + h * 3600_000).toISOString(), M = (h: number) => Date.parse(T(h));
const livre = () => ({ quadra: "11", lote: "15", status: "disponivel", historico: [] as any[] });
const on = { automatico: true, venderMeusReservados: true, reservarAutomatico: false }, off = { ...on, venderMeusReservados: false };
const eu = (para: "cliente" | "vender") => pontoReservado(livre(), { para, dono: "Rafael Tavares", por: "Rafael Tavares" }, T(0));

ok(cl(eu("cliente"), M(1)) === "cliente" && corNoLink("cliente", on) === "vermelho" && corNoLink("cliente", off) === "vermelho", "já tem cliente: vermelho no link, com a chave ligada ou não");
ok(cl(eu("vender"), M(1)) === "dele" && corNoLink("dele", on) === "azul" && corNoLink("dele", off) === "preto", "para vender: azul só com a chave ligada");
ok(cl(eu("cliente"), M(500)) === "cliente" && cl(eu("vender"), M(500)) === "dele", "as dele não vencem sozinhas");
const daniel = pontoReservado(livre(), { para: "cliente", dono: "Daniel Andrade", por: "Rafael Tavares" }, T(0));
ok(cl(daniel, M(1)) === "outro" && daniel.historico.at(-1).usuario === "Rafael Tavares" && daniel.historico.at(-1).reservaDe === "Daniel Andrade", "no nome de outro: vermelho, e fica quem marcou");
ok(cl(daniel, M(23.9)) === "outro" && cl(daniel, M(24.1)) === "livre", "a de outro vale 24 horas");
ok(bloqueioDoReservar(daniel, { vendido: false, possivel: false, agoraMs: M(1) }) === "reserva_outro" && bloqueioDoReservar(daniel, { vendido: false, possivel: false, agoraMs: M(25) }) === null, "dentro do prazo ninguém reserva; depois pode");
ok(bloqueioDoReservar({ ...livre(), status: "vendido" }, { vendido: true, possivel: false, agoraMs: M(1) }) === "vendido" && bloqueioDoReservar({ ...livre(), status: "vendido" }, { vendido: true, possivel: true, agoraMs: M(1) }) === null, "vendido não reserva; possível venda avisa e deixa");

const troca = pontoComTipo(eu("cliente"), "vender", "Rafael Tavares", T(5));
ok(cl(troca, M(6)) === "dele" && situacaoDoLote(troca, M(6)).em === T(0), "troca o tipo sem cancelar e sem mudar a data");
ok(pontoComTipo(daniel, "vender", "x", T(1)) === daniel, "não troca o tipo da reserva de outro");

// 29/12 Heder reservou no grupo, 30/12 venceu, 31/12 o Rafael reservou.
const heder: any = { ...livre(), status: "reservado", historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "heder andrade", data: T(-24), origem: "monitoramento" }] };
const dados: any = { mapaPontos: [heder], lotesInfo: { "11-15": { status: "reservado", preco: 1 } } };
ok(soltarVencida(dados, heder, T(-1)) === null, "antes da hora não solta");
ok(soltarVencida(dados, heder, T(0.1)) === "11-15" && heder.status === "disponivel" && dados.lotesInfo["11-15"].status === "disponivel" && dados.lotesInfo["11-15"].preco === 1, "venceu: azul na bolinha e na ficha", heder);
ok(dadosDoLote(heder, { agoraMs: M(1), cfg: on }).info === "Livre · A reserva de heder andrade venceu" && dadosDoLote(heder, { agoraMs: M(1), cfg: on }).link?.cor === "azul", "painel diz de quem era", dadosDoLote(heder, { agoraMs: M(1) }));
const meu = pontoReservado(heder, { para: "cliente", dono: "Rafael Tavares", por: "Rafael Tavares" }, T(13));
const h = montarHistoricoLote({ ponto: meu, empId: "e" }).map((x) => `${x.titulo} ${x.detalhe}`);
ok(cl(meu, M(14)) === "cliente" && h.length === 3 && /Rafael/.test(h[0]) && /vencida.*heder/i.test(h[1]) && /heder/.test(h[2]), "o histórico guarda os três passos", h);
const velha: any = { ...livre(), status: "reservado", reservaVencida: { corretor: "Ana", marcadaEm: T(-50), venceuEm: T(-26) }, historico: [{ para: "reservado", usuario: "Ana", data: T(-50), origem: "monitoramento" }, { para: "reservado", motivo: "prazo_vencido", data: T(-26) }] };
ok(soltarVencida({ mapaPontos: [velha] }, velha, T(0)) === "11-15" && velha.reservaVencida.corretor === "Ana", "as que já estavam paradas também soltam");
ok(soltarVencida({}, { ...velha, status: "reservado", vendaId: "v" }, T(0)) === null && soltarVencida({}, { ...velha, status: "reservado", contratoReservaId: "c" }, T(0)) === null, "com venda ou contrato não solta");
ok(soltarVencida({}, eu("cliente"), T(900)) === null, "a dele nunca é solta");

ok(cl({ ...livre(), status: "reservado", historico: [{ para: "reservado", usuario: "Rafael Tavares Corretor", data: T(0), origem: "monitoramento" }] }, M(90)) === "cliente", "anunciou vendido no grupo: já tem cliente, não vence");
ok(cl({ ...livre(), status: "reservado", historico: [{ para: "reservado", usuario: "Rafael Tavares", data: T(0) }] }, M(90)) === "dele", "reserva antiga dele sem tipo: como hoje");
const fundida = { ...eu("vender") }; fundida.historico = [...fundida.historico, { para: "reservado", usuario: "Rafael Tavares Corretor", data: T(0.1), origem: "monitoramento", fundidaComCadastro: true }];
ok(cl(fundida, M(2)) === "dele", "a mensagem do grupo que volta não muda o tipo escolhido");
const novoDono = { ...eu("vender") };
ok(trocarDono(novoDono, "Daniel Andrade", "x", T(100)) && cl(novoDono, M(101)) === "outro" && cl(novoDono, M(125)) === "livre", "editar quem vendeu passa a valer no link, com 24 h da troca");
ok(!trocarDono(eu("cliente"), "Rafael Tavares", "x", T(1)) && !trocarDono(livre(), "Daniel", "x", T(1)), "sem troca de verdade, nada grava");
const canc = pontoCancelado(daniel, "Rafael Tavares", T(3));
ok(canc.status === "disponivel" && !canc.reserva && cl(canc, M(4)) === "livre" && /cancelada por Rafael/.test(montarHistoricoLote({ ponto: canc, empId: "e" })[0].detalhe), "cancelar solta e anota quem cancelou");
const site = { ...livre(), status: "reservado", reserva: { para: "cliente", dono: "Cliente do site", em: T(0), origem: "site" }, historico: [{ para: "reservado", usuario: "Cliente do site", data: T(0), origem: "site" }] };
ok(cl(site, M(99)) === "cliente" && dadosDoLote(site, { agoraMs: M(1) }).minha === "cliente" && !reservaVencidaDoPonto(site, M(99)), "cliente reservou pelo link: vermelho, e é do Rafael resolver");
const dd = dadosDoLote(daniel, { agoraMs: M(1), cfg: on });
ok(dd.info === "Reservado por Daniel Andrade" && dd.aviso === "Fica livre amanhã às 09:00, se não confirmar" && dd.link?.cor === "vermelho" && dd.deOutro?.nome === "Daniel", "painel da reserva de outro", dd);
ok(quandoLibera("2026-12-31T02:30:00Z", Date.parse("2026-12-30T12:00:00Z")) === "hoje às 23:30" && quandoLibera("2027-01-02T12:00:00Z", M(0)) === "02/01 às 09:00", "a hora é a de Santarém");
ok(dadosDoLote(livre(), { agoraMs: M(1) }).link === null, "sem link ligado, a linha do link não aparece");
ok(nomeNaBolinha({ nome: "Rafa Matos", dono: true }) === "Rafael Tavares", "o nome dele na bolinha é sempre o que o link conhece");
console.log(f ? `${f} FALHA(S)` : `tudo certo (${n})`); if (f) process.exit(1);
