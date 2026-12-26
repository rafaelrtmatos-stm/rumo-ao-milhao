import { tirarReservaDoOutro } from "./reservaDeOutro.js";
let falhas = 0;
const ok = (c: unknown, nome: string, x?: unknown) => { if (c) console.log("ok", nome); else { falhas++; console.error("FALHOU", nome, x ?? ""); } };
function banco(marcas: any[], msgs: any[], corrida = false) {
  const T: Record<string, any[]> = {
    mon_marcacoes: marcas, mon_mensagens: msgs,
    empreendimentos: [{ id: "e1", data: { nome: "VILA TESTE", mapaPontos: [{ quadra: "36", lote: "9" }] } }],
    mapas_reserva: [{ empreendimento_id: "e1", versao: 3, lotes: { "36-9": "reservado", "36-11": "livre", "36-12": "livre" } }],
  };
  return { T, from(t: string) {
    const f: ((r: any) => boolean)[] = []; let up: any = null;
    const roda = () => {
      if (up && corrida) { corrida = false; T[t][0].versao++; T[t][0].lotes = { ...T[t][0].lotes, "1-1": "livre" }; }
      const r = T[t].filter((x) => f.every((g) => g(x)));
      if (up) r.forEach((x) => Object.assign(x, up));
      return { data: r.map((x) => ({ ...x })), error: null };
    };
    const b: any = { select: () => b, update: (u: any) => ((up = u), b), eq: (k: string, v: any) => (f.push((r) => r[k] === v), b), in: (k: string, v: any[]) => (f.push((r) => v.includes(r[k])), b), maybeSingle: async () => ({ data: roda().data[0] || null }), then: (a: any, c: any) => Promise.resolve(roda()).then(a, c) };
    return b;
  } };
}
const m = (id: string, lote: string, em: string, estado = "aguardando_confirmacao") => ({ id: id + lote, user_id: "u", mensagem_id: id, empreendimento_id: "VILA TESTE", quadra: "36", lote, estado, ocorrida_em: em });
const msg = (id: string, deMim: boolean) => ({ id, resultado: deMim ? { deMim: true } : {} });
const L = (s: any) => Object.keys(s.T.mapas_reserva[0].lotes).join(" ");
let s: any = banco([m("d", "09", "2026-12-26T13:00:00Z"), m("d", "12", "2026-12-26T13:00:00Z")], [msg("d", false)]);
ok((await tirarReservaDoOutro(s, "u", "d")).length === 2 && L(s) === "36-11" && s.T.mapas_reserva[0].versao === 4, "outro marcou: sai do mapa de reservas", L(s));
s = banco([m("r", "11", "2026-12-26T13:00:00Z")], [msg("r", true)]);
ok(!(await tirarReservaDoOutro(s, "u", "r")).length && L(s).includes("36-11"), "a marcação dele não tira");
s = banco([m("r", "11", "2026-12-26T12:00:00Z"), m("d", "11", "2026-12-26T13:00:00Z")], [msg("r", true), msg("d", false)]);
ok(!(await tirarReservaDoOutro(s, "u", "d")).length, "ele marcou antes, no prazo: a dele fica");
s = banco([m("r", "11", "2026-12-24T12:00:00Z"), m("d", "11", "2026-12-26T13:00:00Z")], [msg("r", true), msg("d", false)]);
ok((await tirarReservaDoOutro(s, "u", "d")).length === 1, "a dele já tinha vencido: sai");
s = banco([m("d", "12", "2026-12-26T13:00:00Z")], [msg("d", false)], true);
ok((await tirarReservaDoOutro(s, "u", "d")).length === 1 && L(s) === "36-9 36-11 1-1", "mudou no meio: lê de novo e não apaga o que ele pôs", L(s));
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO OK");
process.exit(falhas ? 1 : 0);
