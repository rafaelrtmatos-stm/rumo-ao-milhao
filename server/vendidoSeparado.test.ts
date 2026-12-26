// Casos reais do grupo do Paes em 26/12/2026 (nomes trocados).
import { CONFIG_PADRAO, processarMensagens, type MensagemEntrada } from "../src/monitoramento/motor.js";
let falhas = 0;
const ok = (c: unknown, nome: string, x?: unknown) => { if (c) console.log("ok", nome); else { falhas++; console.error("FALHOU", nome, x ?? ""); } };
const PAES = "PAES DE CARVALHO", BOM = "BOM SOSSEGO";
const pts = (qs: number[]) => qs.flatMap((q) => Array.from({ length: 24 }, (_, i) => ({ quadra: String(q), lote: String(i + 1) })));
const ctx: any = { modo: "multi", empreendimentosConhecidos: [PAES, BOM], todosEmpreendimentos: [PAES, BOM], lotesPorEmpreendimento: { [PAES]: pts([9, 12]), [BOM]: pts([9]) } };
const m = (id: string, quem: string, hora: string, texto: string): MensagemEntrada => ({ id, grupoId: "g", remetenteNome: quem, remetenteJid: `${quem}@lid`, texto, dataHora: `2026-12-26T${hora}:00Z` });
const roda = (...ms: MensagemEntrada[]) => processarMensagens([m("0", "Caio", "12:00", "Lote 1 quadra 12 Paes de Carvalho vendido"), ...ms], CONFIG_PADRAO, ctx);
const lotes = (r: ReturnType<typeof roda>, id: string) => r.marcacoes.filter((x) => x.mensagemId === id).map((x) => x.chave).join(" ");

const h = roda(m("1", "Hugo", "11:46", "Bom dia"), m("2", "Hugo", "12:45", "Lotes 11/12/13 quadra 9 vendido"));
ok(lotes(h, "2") === "9-11 9-12 9-13" && h.marcacoes.find((x) => x.mensagemId === "2")?.empreendimento === PAES, "bom dia não é Bom Sossego", h.revisao);
const s = roda(m("1", "Ivo", "12:49", "Lote  13,14,15,16\nQuadra 12"), m("2", "Ivo", "12:49", "Vendido"));
ok(lotes(s, "2") === "12-13 12-14 12-15 12-16", "lotes numa mensagem e vendido na outra", s.marcacoes);
ok(!lotes(roda(m("1", "Ivo", "12:49", "Lote 13 Quadra 12"), m("2", "Rui", "12:50", "Vendido")), "2"), "vendido de outra pessoa não junta");
ok(!lotes(roda(m("1", "Ivo", "12:49", "Lote 13 Quadra 12"), m("2", "Ivo", "13:30", "Vendido")), "2"), "muito tempo depois não junta");
ok(!lotes(roda(m("1", "Ivo", "12:49", "Lote 13 Quadra 12 tem?"), m("2", "Ivo", "12:50", "Vendido")), "2"), "pergunta não junta");
ok(!lotes(roda(m("1", "Ivo", "12:49", "Lote 13 Quadra 12"), m("2", "Ivo", "12:50", "Tá vendido")), "2"), "aviso de vendido não junta");
const so = roda(m("1", "Sol", "13:02", "Quadra 9 \n Lote 20"));
ok(lotes(so, "1") === "9-20" && so.marcacoes.find((x) => x.mensagemId === "1")?.tipo === "marcacao", "só quadra e lote: reserva", so);
for (const t of ["Quadra 9 lote 20 está livre?", "Quadra 9 lote 20 tá livre", "Alguém tem o contato do dono da quadra 9 lote 20", "Lote 20 quadra 9 cliente vai mandar os dados"]) ok(!lotes(roda(m("1", "Sol", "13:02", t)), "1"), `não marca: ${t}`);
ok(!lotes(roda({ ...m("1", "Sol", "13:02", "Quadra 9 lote 20"), citadaId: "zz" }), "1"), "resposta a outra mensagem não marca");
ok(!lotes(processarMensagens([m("1", "Sol", "13:02", "Quadra 9 lote 20")], CONFIG_PADRAO, ctx) as any, "1"), "sem saber o mapa, não chuta");
ok(processarMensagens([m("1", "Sol", "13:02", "Quadra 9 lote 20")], CONFIG_PADRAO, ctx).revisao.some((x) => x.mensagemId === "1"), "sem saber o mapa, pergunta para ele");
const du = s.marcacoes.filter((x) => x.estado === "aguardando_confirmacao" && x.chave === "12-13");
ok(du.length >= 1 && du.every((x) => x.corretorNome === "Ivo") && du.some((x) => x.tipo === "venda"), "lotes e depois vendido: vira venda", du);
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
process.exit(falhas ? 1 : 0);
