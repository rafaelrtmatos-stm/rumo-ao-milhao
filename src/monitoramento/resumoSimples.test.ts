// Rodar: ./node_modules/.bin/tsx src/monitoramento/resumoSimples.test.ts
import { relogioRegressivo, rankingDeCorretores, reservasDeAgora, type MarcacaoResumo } from "./resumoSimples.js";
let falhas = 0;
const ok = (c: boolean, n: string, e?: unknown) => { if (c) console.log(`PASS  ${n}`); else { falhas++; console.log(`FAIL  ${n}`, e ?? ""); } };
const h = (n: number) => new Date(Date.parse("2026-12-25T12:00:00Z") + n * 3600_000).toISOString();
const m = (corretor: string, lote: string, em: number, estado = "aguardando_confirmacao"): MarcacaoResumo => ({ id: corretor + lote + em, empreendimento: "Paes", quadra: "8", lote, corretor, estado, ocorridaEm: h(em) });
const L = [m("Bia", "1", 2), m("Ana", "1", 0), m("Ana", "01", 5), m("Ana", "2", 0, "confirmada"), m("Caio", "3", 1, "cancelada"), m("Bia", "4", -30)];
const r = reservasDeAgora(L, new Date(h(6)));
ok(r.length === 1 && r[0].corretor === "Ana" && r[0].repetidos.map((x) => x.corretor).join() === "Bia", "uma linha por lote, do primeiro, com quem repetiu", r);
ok(r[0].acabaEm === h(24), "repetir não renova o prazo");
ok(reservasDeAgora(L, new Date(h(24.5))).map((x) => x.corretor).join() === "Bia", "passadas as 24h do primeiro, só aparece quem ainda está no prazo");
const k = rankingDeCorretores(L);
ok(k[0].corretor === "Ana" && k[0].marcados === 2 && k[0].vendidos === 1 && k[1].corretor === "Bia" && k[1].marcados === 1 && k.length === 2, "ranking por lote, repetido e apagado não contam", k);
ok(relogioRegressivo(h(3.5), Date.parse(h(0))) === "03:30:00", "relógio em horas, minutos e segundos");
ok(relogioRegressivo(h(3.5), Date.parse(h(0)) + 1000) === "03:29:59", "relógio diminui um segundo");
ok(relogioRegressivo(h(0), Date.parse(h(1))) === "00:00:00", "relógio para no zero");
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
process.exit(falhas ? 1 : 0);
