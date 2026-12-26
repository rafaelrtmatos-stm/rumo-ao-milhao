// Transmissão (26/12/2026): classificação, leitura da IA, agenda e texto.
// Nada é enviado. Rodar com: npx tsx src/whatsapp/transmissao.test.ts
import { chaveTelefone, criarTransmissao, lerRespostaIa, pendentes, situacaoDe, type Contato } from "../../server/transmissao";
import { duracao, montarAgenda, montarMensagem, noPeriodo, semCumprimento } from "./transmissaoRegras";
import { taxaDeVideo, tamanhoDeVideo } from "./anexoTransmissao";

let falhas = 0;
const teste = (nome: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"}  ${nome}`); if (!ok) falhas++; };
const H = 3_600_000, agora = Date.parse("2026-12-26T15:00:00Z"), em = (h: number) => new Date(agora - h * H).toISOString();
const c = (o: Partial<Contato> = {}): Contato => ({ jid: "a", tipo: "interesse", precisa_resposta: false, nome: "", resumo: "", frase: "", lida_ate: em(1), audios_faltando: 0, manual: null, atualizado_em: em(1), ...o });
const v = (h: number, minha: boolean, jid = "a") => ({ jid, em: em(h), minha });

teste("telefone com e sem 9 é o mesmo", chaveTelefone("5593992332012@s.whatsapp.net") === "9392332012".slice(0, 2) + "92332012" && chaveTelefone("559392332012") === chaveTelefone("(93) 99233-2012"));
teste("telefone sem DDD não casa com ninguém", chaveTelefone("99233-2012") === "");
teste("não lida", situacaoDe(undefined, v(1, false), false, agora) === "lendo");
teste("venda cadastrada vale mais que a IA", situacaoDe(c(), v(1, true), true, agora) === "comprou");
teste("correção dele vale mais que a venda", situacaoDe(c({ manual: "interesse" }), v(1, true), true, agora) === "interesse");
teste("pediu para não receber fica fora mesmo com venda", situacaoDe(c({ tipo: "nao_quer" }), v(1, true), true, agora) === "nao_quer");
teste("última minha há mais de um dia = parou", situacaoDe(c(), v(30, true), false, agora) === "parou");
teste("última minha recente = interesse", situacaoDe(c(), v(3, true), false, agora) === "interesse");
teste("mensagem nova do cliente = esperando", situacaoDe(c({ lida_ate: em(5) }), v(1, false), false, agora) === "espera");
teste("'ok, obrigado' do cliente não é esperando", situacaoDe(c({ lida_ate: em(1) }), v(1, false), false, agora) === "interesse");
teste("dúvida vai para conferir", situacaoDe(c({ tipo: "duvida" }), v(1, false), false, agora) === "conferir");

const m = new Map([["b", c({ jid: "b", lida_ate: em(2) })], ["d", c({ jid: "d", audios_faltando: 2, atualizado_em: em(2) })], ["e", c({ jid: "e", audios_faltando: 2, atualizado_em: em(0.5) })], ["f", c({ jid: "f" })]]);
teste("fila: nunca lida, nova, áudio que faltou; a pronta não entra", pendentes([v(1, true, "f"), v(1, true, "d"), v(1, true, "e"), v(0.5, true, "b"), v(9, true, "z")], m, agora).map((x) => x.jid).join() === "z,b,d");

const ia = lerRespostaIa(JSON.stringify([
  { n: 1, tipo: "interesse", precisaResposta: true, nome: "Ana 🌹 Maria", resumo: "Quer lote", frase: "Você me perguntou sobre o lote de esquina." },
  { n: 2, tipo: "interesse", nome: "", resumo: "x", frase: "Veja em https://golpe.com." }, { n: 3, tipo: "interesse", frase: "O lote custa R$ 100." },
  { n: 4, tipo: "hackear" }, { n: 9, tipo: "interesse" }]), 5);
teste("IA: aceita o certo", ia.get(1)?.nome === "Ana" && ia.get(1)?.precisa_resposta === true && !!ia.get(1)?.frase);
teste("IA: link e preço não entram na mensagem", ia.get(2)?.frase === "" && ia.get(3)?.frase === "");
teste("IA: tipo inventado e número que não existe são ignorados", ia.size === 3);
teste("IA: resposta quebrada não derruba", lerRespostaIa("desculpe", 3).size === 0);

const t0 = new Date(2026, 11, 26, 17, 58).getTime(), ag = montarAgenda(4, 60, "08:00", "18:00", t0);
teste("agenda: intervalo fixo e pula para o dia seguinte", ag[1] - ag[0] === 60_000 && new Date(ag[2]).getDate() === 27 && new Date(ag[2]).getHours() === 8 && ag[3] - ag[2] === 60_000);
teste("agenda: antes da hora espera abrir", new Date(montarAgenda(1, 60, "08:00", "18:00", new Date(2026, 11, 26, 5).getTime())[0]).getHours() === 8);
teste("agenda: horário trocado não monta", montarAgenda(3, 60, "18:00", "08:00", t0).length === 0);
teste("duração", duracao(37 * 60_000) === "37 min" && duracao(125 * 60_000) === "2h05");
teste("período de 7 dias e datas", noPeriodo("2026-12-20T12:00:00", "7", "", "", new Date(2026, 11, 26, 12)) && !noPeriodo("2026-12-10T12:00:00", "7", "", "", new Date(2026, 11, 26, 12)) && noPeriodo("2026-12-10T12:00:00", "datas", "2026-12-10", "2026-12-10"));
teste("mensagem junta cumprimento, nome, assunto e recado", montarMensagem({ chama: "Ana", frase: "Você pediu o mapa." }, "Bom dia! sábado tem visita.", true, new Date(2026, 11, 26, 14).getTime()) === "Boa tarde, Ana! Você pediu o mapa. Sábado tem visita.");
teste("sem nome não fica vírgula solta", montarMensagem({ chama: "", frase: "x" }, "Tem visita.", false, new Date(2026, 11, 26, 9).getTime()) === "Bom dia! Tem visita.");
teste("cumprimento não come palavra", semCumprimento("Oito lotes livres") === "Oito lotes livres");
teste("1 minuto de vídeo cabe em 16 MB", ((taxaDeVideo(60, true) + 200_000) * 60) / 8 < 16 * 1024 * 1024 && taxaDeVideo(60, true) > 1_800_000);
teste("vídeo 4K em pé vira 720x1280 e pequeno não aumenta", JSON.stringify(tamanhoDeVideo(2160, 3840)) === '{"width":720,"height":1280}' && tamanhoDeVideo(640, 360).width === 640);

// Quem não é administrador não passa de nenhuma rota.
const rotas: Array<[string, any]> = [];
const r: any = { get: (p: string, f: any) => rotas.push([p, f]), post: (p: string, f: any) => rotas.push([p, f]) };
let tocou = false;
criarTransmissao(r, { exigirAdmin: (_q, s) => { s.status(403); return null; }, dono: async () => { tocou = true; return "x"; }, nomes: async () => () => "", transcrever: async () => { tocou = true; return ""; } });
let codigos = 0;
for (const [, f] of rotas) await f({ body: { jid: "5593999999999@s.whatsapp.net", situacao: "fora", recado: "um recado" } }, { status: (n: number) => { if (n === 403) codigos++; return { json() {} }; }, json() {} });
teste("rotas só para administrador, e nenhuma envia", codigos === 4 && rotas.length === 4 && !tocou && !rotas.some(([p]) => /envi|dispar/.test(p)));
process.exit(falhas ? 1 : 0);
