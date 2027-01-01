// ─────────────────────────────────────────────────────────────
// RESERVA MANUAL COM HORÁRIO (pedido do Rafael, 01/01/2027)
// A folha "Quem reservou?" do Mapa por corretor ganhou o campo de
// data/hora: nasce com o agora, e ele troca pro horário em que o
// corretor reservou de verdade. Este teste trava a conta:
//   · pontoReservado grava reserva.em = horário informado (é dele
//     que contando/vencida contam) e a entrada do histórico nasce
//     com data = informado + registradoEm = lançamento;
//   · a Central mostra contando com fim = informado + 24h — e
//     vencida depois disso, nunca +24h do lançamento;
//   · sem mexer no campo, vale o agora, como sempre foi;
//   · horário no futuro é travado no agora;
//   · o carimbo de idempotência do post no grupo amarra no
//     LANÇAMENTO (registradoEm): dois lançamentos com o mesmo
//     horário informado NÃO se confundem.
// Rodar: ./node_modules/.bin/tsx server/reservaManualHorario.test.ts
// ─────────────────────────────────────────────────────────────
import {
  classificarPontoCliente,
  pontoReservado,
  reservaDoPainel,
  reservaVencidaDoPonto,
  situacaoDoLote,
} from "./mapaReservas.js";
import { carimboDaEntradaReserva, chavePostagemReserva } from "./reservaAutomatica.js";
import { montarCentral, type EntradaCentral } from "./monitoramentoCentral.js";

let falhas = 0, total = 0;
const ok = (c: unknown, nome: string, extra?: unknown) => {
  total++;
  if (c) console.log("PASS ", nome);
  else { falhas++; console.log("FAIL ", nome, extra !== undefined ? JSON.stringify(extra) : ""); }
};

const AGORA = "2027-01-01T17:00:00.000Z";           // o lançamento (14h no fuso dele)
const INFORMADO = "2027-01-01T14:00:00.000Z";       // o corretor reservou 3h antes
const base = () => ({ quadra: "44", lote: "7", status: "disponivel", historico: [] as any[] });

// ── 1) Com horário informado: o relógio conta DELE ───────────
{
  const p = pontoReservado(base(), { para: "cliente", dono: "Daniel Andrade", por: "Rafael Tavares", em: INFORMADO }, AGORA);
  ok(p.status === "reservado" && p.reserva?.em === INFORMADO && p.reserva?.dono === "Daniel Andrade", "1. reserva.em é o horário informado", p.reserva);
  const h = p.historico[p.historico.length - 1];
  ok(h.data === INFORMADO && h.registradoEm === AGORA && h.aguardandoGrupo === true && h.reservaDe === "Daniel Andrade", "1. histórico: data = informado, registradoEm = lançamento", h);
  ok(p.atualizadoEm === AGORA, "1. atualizadoEm segue o lançamento");
  ok(reservaDoPainel(p)?.em === INFORMADO, "1. reservaDoPainel enxerga a reserva (a guarda não a mata)");
  const s = situacaoDoLote(p, Date.parse(AGORA));
  ok(s.classe === "outro" && s.dono === "Daniel Andrade" && s.em === INFORMADO && s.venceEm === "2027-01-02T14:00:00.000Z", "1. situação no lançamento: outro, vence em informado + 24h", s);
  ok(classificarPontoCliente(p, Date.parse(AGORA)) === "outro", "1. no link, reserva de outro (vermelha) no lançamento");
  ok(reservaVencidaDoPonto(p, Date.parse("2027-01-02T13:59:59.000Z")) === false, "1. às 23h59 do prazo: ainda NÃO venceu");
  ok(reservaVencidaDoPonto(p, Date.parse("2027-01-02T14:00:01.000Z")) === true, "1. passou de informado + 24h: venceu");
  ok(classificarPontoCliente(p, Date.parse("2027-01-02T15:00:00.000Z")) === "livre", "1. vencida, o lote volta a livre no link");
}

// ── 2) Sem mexer no campo: vale o agora, como sempre ─────────
{
  const p = pontoReservado(base(), { para: "cliente", dono: "Daniel Andrade", por: "Rafael Tavares" }, AGORA);
  ok(p.reserva?.em === AGORA, "2. sem horário informado, reserva.em = agora");
  const h = p.historico[p.historico.length - 1];
  ok(h.data === AGORA && h.registradoEm === AGORA, "2. histórico: data = registradoEm = agora", h);
  ok(situacaoDoLote(p, Date.parse(AGORA)).venceEm === "2027-01-02T17:00:00.000Z", "2. vence em agora + 24h");
}

// ── 3) Horário no futuro: travado no agora ───────────────────
{
  const p = pontoReservado(base(), { para: "cliente", dono: "Daniel Andrade", por: "Rafael Tavares", em: "2027-01-01T19:00:00.000Z" }, AGORA);
  ok(p.reserva?.em === AGORA, "3. horário no futuro cai pro agora", p.reserva);
}

// ── 4) Reserva DELE com horário informado: não vence ─────────
{
  const p = pontoReservado(base(), { para: "vender", dono: "Rafael Tavares", por: "Rafael Tavares", em: INFORMADO }, AGORA);
  const s = situacaoDoLote(p, Date.parse("2027-01-04T17:00:00.000Z"));
  ok(s.classe === "dele" && s.em === INFORMADO && reservaVencidaDoPonto(p, Date.parse("2027-01-04T17:00:00.000Z")) === false, "4. dele: 3 dias depois segue dele, com o horário informado", s);
}

// ── 5) A Central: contando com o fim pelo horário informado ──
{
  const ponto = pontoReservado(base(), { para: "cliente", dono: "Daniel Andrade", por: "Rafael Tavares", em: INFORMADO }, AGORA);
  const entrada: EntradaCentral = {
    linhas: [{ id: "EMP", data: { nome: "PAES TESTE", mapaPontos: [ponto] } }],
    vendas: [],
    decisoes: { "dono:EMP|44-7": { r: "daniel", em: "" } },
    agora: new Date(AGORA), prazoHoras: 24, nomeMapa: (l: any) => l.data.nome,
    corretores: [
      { id: "rafa", nome: "Rafael Tavares", dono: true, nomes: ["Rafael Tavares"], jids: [] },
      { id: "daniel", nome: "Daniel Andrade", nomes: ["Daniel Andrade"], jids: [] },
    ] as any,
    marcacoes: [] as any,
  };
  const c = montarCentral(entrada);
  const lote = c.lotes.find((y) => y.k === "44-7");
  ok(lote?.s === "contando" && lote?.c === "daniel" && lote?.em === INFORMADO, "5. Central no lançamento: contando do Daniel, desde o horário informado", lote);
  const depois = montarCentral({ ...entrada, agora: new Date("2027-01-02T15:00:00.000Z") });
  const loteDepois = depois.lotes.find((y) => y.k === "44-7");
  ok(loteDepois?.s === "vencida" && loteDepois?.c === "daniel", "5. Central em informado + 25h: vencida (não em lançamento + 24h)", loteDepois);
}

// ── 6) O carimbo do post amarra no lançamento ────────────────
{
  const e1 = { aguardandoGrupo: true, data: INFORMADO, registradoEm: AGORA };
  const e2 = { aguardandoGrupo: true, data: INFORMADO, registradoEm: "2027-01-01T18:30:00.000Z" };
  ok(carimboDaEntradaReserva(e1) === AGORA && carimboDaEntradaReserva(e2) === "2027-01-01T18:30:00.000Z", "6. carimbo da entrada = registradoEm");
  ok(carimboDaEntradaReserva({ data: INFORMADO }) === INFORMADO, "6. entrada antiga (sem registradoEm) usa o data");
  const lotes = [{ quadra: "44", lote: "7" }];
  ok(
    chavePostagemReserva("EMP", lotes, carimboDaEntradaReserva(e1)) !== chavePostagemReserva("EMP", lotes, carimboDaEntradaReserva(e2)),
    "6. mesmo horário informado, lançamentos diferentes = chaves de postagem diferentes"
  );
  ok(
    chavePostagemReserva("EMP", lotes, carimboDaEntradaReserva(e1)) === chavePostagemReserva("EMP", lotes, AGORA),
    "6. a repetição do MESMO lançamento cai na mesma chave (não duplica o post)"
  );
}

console.log(`\n${total - falhas}/${total}`);
if (falhas) process.exit(1);
