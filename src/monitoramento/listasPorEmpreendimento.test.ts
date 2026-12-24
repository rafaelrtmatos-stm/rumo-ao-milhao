// Testes das LISTAS POR EMPREENDIMENTO do Painel (rodada
// 23/12/2026): vendidos e reservados lote a lote — quadra/lote,
// corretor, hora — agrupados por empreendimento.
// Rodar: ./node_modules/.bin/tsx src/monitoramento/listasPorEmpreendimento.test.ts

import { montarListasPorEmpreendimento } from "./listasPorEmpreendimento.js";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

const marcacoes = [
  { tipo: "venda" as const, empreendimento: "Chácara Cumaru", quadra: "2", lote: "57", corretorNome: "Max Igor", dataHora: "2026-12-23T14:00:00.000Z" },
  { tipo: "venda" as const, empreendimento: "Chácara Cumaru", quadra: "3", lote: "5", corretorNome: "Rafael Tavares", dataHora: "2026-12-23T15:30:00.000Z" },
  { tipo: "venda" as const, empreendimento: "PAES DE CARVALHO", quadra: "9", lote: "1", corretorNome: "Daniel Andrade", dataHora: "2026-12-23T13:00:00.000Z" },
  // marcação (reserva) NÃO entra na lista de vendidos:
  { tipo: "marcacao" as const, empreendimento: "Chácara Cumaru", quadra: "2", lote: "60", corretorNome: "Max Igor", dataHora: "2026-12-23T16:00:00.000Z" },
  // sem empreendimento não entra em lista nenhuma:
  { tipo: "venda" as const, empreendimento: "", quadra: "1", lote: "1", corretorNome: "X", dataHora: "2026-12-23T10:00:00.000Z" },
];
const reservas = [
  { empreendimento: "Chácara Cumaru", quadra: "2", lote: "60", corretorNome: "Max Igor", criadaEm: "2026-12-23T16:00:00.000Z", estadoCiclo: "ativa" },
  { empreendimento: "Chácara Cumaru", quadra: "1", lote: "9", corretorNome: "Rafael Tavares", criadaEm: "2026-12-23T12:00:00.000Z", estadoCiclo: "em_negociacao" },
  // encerradas NÃO entram:
  { empreendimento: "Chácara Cumaru", quadra: "1", lote: "10", corretorNome: "Rafael Tavares", criadaEm: "2026-12-23T11:00:00.000Z", estadoCiclo: "liberada" },
  { empreendimento: "Chácara Cumaru", quadra: "1", lote: "11", corretorNome: "Rafael Tavares", criadaEm: "2026-12-23T11:30:00.000Z", estadoCiclo: "confirmada" },
  // vencida a confirmar SEGUE correndo:
  { empreendimento: "PAES DE CARVALHO", quadra: "9", lote: "2", corretorNome: "Daniel Andrade", criadaEm: "2026-12-23T09:00:00.000Z", estadoCiclo: "vencida" },
];

const listas = montarListasPorEmpreendimento(marcacoes, reservas);
ok(listas.length === 2, "dois empreendimentos com lista");
const cumaru = listas.find((l) => l.empreendimento === "Chácara Cumaru")!;
ok(cumaru.vendidos.length === 2, "Cumaru: 2 vendidos (marcação de reserva fora)");
ok(cumaru.vendidos[0].lote === "5" && cumaru.vendidos[1].lote === "57", "vendidos: mais recente primeiro");
ok(cumaru.vendidos[0].corretorNome === "Rafael Tavares" && cumaru.vendidos[0].quadra === "3", "linha carrega corretor e quadra");
ok(cumaru.reservados.length === 2, "Cumaru: 2 reservados correndo (liberada/confirmada fora)");
ok(cumaru.reservados[0].lote === "9" && cumaru.reservados[1].lote === "60", "reservados: ordem de colocação (antiga primeiro)");
const paes = listas.find((l) => l.empreendimento === "PAES DE CARVALHO")!;
ok(paes.vendidos.length === 1 && paes.reservados.length === 1, "Paes: 1 vendido + 1 reservado (vencida correndo)");
ok(montarListasPorEmpreendimento([], []).length === 0, "vazio → nenhuma lista");

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes das listas por empreendimento passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
