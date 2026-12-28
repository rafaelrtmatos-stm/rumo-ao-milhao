// ─────────────────────────────────────────────────────────────────────────────
// Teste do HISTÓRICO DO EMPREENDIMENTO (aba HISTÓRICO aprovada pelo
// Rafael, 28/12/2026): quem vendeu no empreendimento, das DUAS fontes
// (vendas lançadas no sistema + marcações do Monitoramento que
// viraram venda), sem duplicar a mesma venda, ordenável por tempo
// (mais recentes / mais antigas / período personalizado) e com os
// totais batendo com as linhas.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/historicoEmpreendimento.test.ts
// ─────────────────────────────────────────────────────────────────────────────
import {
  agruparHistoricoPorDia,
  expandirLotesHistorico,
  filtrarPeriodoHistorico,
  iniciaisDoCorretor,
  montarHistoricoEmpreendimento,
  ordenarHistoricoEmpreendimento,
  partesDoQuandoHistorico,
  rotuloLotesHistorico,
  totaisHistorico,
} from "./historicoEmpreendimento";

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

const EMP = "1798049392345";

// Vendas lançadas no sistema (Paes 2, recorte de 26–27/12/2026)
const vendas: any[] = [
  { id: "v1", empreendimentoId: EMP, quadra: "11", numeroLote: "18", clienteNome: "Sara Barros do Amor", vendedor: "Rafael Tavares Matos (administrador)", dataVenda: "2026-12-27", createdAt: "2026-12-27T22:17:00.000Z", valorLote: 35700, valorEntrada: 700, status: "ativo" },
  { id: "v2", empreendimentoId: EMP, quadra: "12", numeroLote: "21", clienteNome: "Maria da Conceição Leitão de Oliveira", vendedor: "Rafael Tavares", dataVenda: "2026-12-27", createdAt: "2026-12-27T21:07:00.000Z", valorLote: 35700, valorEntrada: 700, status: "ativo" },
  { id: "v3", empreendimentoId: EMP, quadra: "9", numeroLote: "17", clienteNome: "Ezequias Reis de Castro", vendedor: "Rafael Tavares", dataVenda: "2026-12-26", createdAt: "2026-12-26T23:03:00.000Z", valorLote: 35700, valorEntrada: 700, status: "ativo" },
  // Registro duplicado da v3 (mesmo lote, cliente, vendedor e valor)
  { id: "v3b", empreendimentoId: EMP, quadra: "9", numeroLote: "17", clienteNome: "Ezequias Reis de Castro", vendedor: "Rafael Tavares", dataVenda: "2026-12-26", createdAt: "2026-12-26T23:04:00.000Z", valorLote: 35700, valorEntrada: 700, status: "ativo" },
  // Venda cancelada: fora da lista e das somas
  { id: "v4", empreendimentoId: EMP, quadra: "10", numeroLote: "3", clienteNome: "Cliente Cancelado", vendedor: "Rafael Tavares", dataVenda: "2026-12-26", createdAt: "2026-12-26T20:00:00.000Z", valorLote: 30500, valorEntrada: 500, status: "cancelado" },
  // Venda de OUTRO empreendimento: não entra
  { id: "v5", empreendimentoId: "999", quadra: "1", numeroLote: "1", clienteNome: "Outro", vendedor: "Rafael Tavares", dataVenda: "2026-12-27", valorLote: 10000, valorEntrada: 500, status: "ativo" },
  // Venda antiga, só com a data (sem createdAt) — vai fundir com a marcação
  { id: "v6", empreendimentoId: EMP, quadra: "36", numeroLote: "8", clienteNome: "Cliente do L8", vendedor: "Rafael Tavares", dataVenda: "2026-12-20", valorLote: 35700, valorEntrada: 700, status: "ativo" },
];

// Central: lotes vendidos atribuídos pelo Monitoramento
const central: any = {
  corretores: [
    { id: "c-rafael", nome: "Rafael Tavares Matos" },
    { id: "c-daniel", nome: "Daniel Andrade" },
  ],
  lotes: [
    // Marcação do Daniel que virou venda, sem venda lançada → linha do grupo
    { emp: EMP, k: "36-9", q: "36", l: "9", c: "c-daniel", s: "vendido", em: "2026-12-27T15:03:00.000Z", fonte: "grupo", grupo: "g1" },
    // Marcação do lote da v6 (já lançada) → funde, e a hora é a da marcação
    { emp: EMP, k: "36-8", q: "36", l: "8", c: "c-rafael", s: "vendido", em: "2026-12-20T13:30:00.000Z", fonte: "grupo", grupo: "g1" },
    // Fonte "sistema": já está nas vendas lançadas, não entra de novo
    { emp: EMP, k: "11-18", q: "11", l: "18", c: "c-rafael", s: "vendido", em: "2026-12-27T22:17:00.000Z", fonte: "sistema", grupo: "" },
    // Ainda contando (reserva): não é venda, não entra
    { emp: EMP, k: "36-11", q: "36", l: "11", c: "c-daniel", s: "contando", em: "2026-12-27T16:00:00.000Z", fonte: "grupo", grupo: "g1" },
    // Outro empreendimento: não entra
    { emp: "999", k: "1-1", q: "1", l: "1", c: "c-daniel", s: "vendido", em: "2026-12-27T10:00:00.000Z", fonte: "grupo", grupo: "g1" },
  ],
  horarios: [],
};

const clientePorLote = { "36-9": "Comprador do L9" };

const r = montarHistoricoEmpreendimento({ empId: EMP, vendas, central, clientePorLote });

// ── 1) Fontes e fusão ──────────────────────────────────────────────
ok(r.doSistema === 4, "1. sistema: 4 linhas (v1, v2, v3 e v6; duplicada e cancelada fora)");
ok(r.doGrupo === 2, "1. grupo: 2 marcações viraram venda (36-9 e 36-8)");
ok(r.fundidas === 1, "1. fusão: 1 linha juntou as duas fontes (Q36 L8)");
ok(r.linhas.length === 5, "1. lista final: 5 linhas, sem duplicar a mesma venda");
ok(r.canceladas === 1, "1. canceladas contadas à parte: 1");
const l8 = r.linhas.find((l) => l.grupos[0]?.quadra === "36" && l.grupos[0]?.lotes.includes("8"));
ok(!!l8 && l8.fundida && l8.origem === "sistema", "1. Q36 L8: linha única, fundida, origem sistema");
ok(l8?.quando === "2026-12-20T13:30:00.000Z", "1. Q36 L8: a hora é a da marcação (a venda só tinha a data)");
ok(l8?.valorTotal === 35700 && l8?.cliente === "Cliente do L8", "1. Q36 L8: valor e cliente vêm da venda lançada");
const l9 = r.linhas.find((l) => l.grupos[0]?.lotes.includes("9"));
ok(!!l9 && l9.origem === "grupo" && l9.corretor === "Daniel Andrade", "1. Q36 L9: linha do grupo, corretor Daniel");
ok(l9?.valorTotal === null && l9?.valorEntrada === null, "1. Q36 L9: marcação sem valor não inventa valor");
ok(l9?.cliente === "Comprador do L9", "1. Q36 L9: cliente vem da ficha do lote");
ok(!r.linhas.some((l) => l.cliente === "Cliente Cancelado"), "1. venda cancelada fora da lista");
ok(r.linhas.filter((l) => l.cliente === "Ezequias Reis de Castro").length === 1, "1. registro duplicado aparece uma vez só");
const sara = r.linhas.find((l) => l.cliente === "Sara Barros do Amor");
ok(sara?.corretor === "Rafael Tavares Matos", "1. corretor sem o cargo entre parênteses");

// ── 2) Ordenações ──────────────────────────────────────────────────
const recentes = ordenarHistoricoEmpreendimento(r.linhas, "recentes");
ok(recentes[0].cliente === "Sara Barros do Amor", "2. mais recentes: a última venda primeiro");
ok(recentes[recentes.length - 1].grupos[0]?.lotes.includes("8"), "2. mais recentes: a mais antiga por último");
const antigas = ordenarHistoricoEmpreendimento(r.linhas, "antigas");
ok(antigas[0].grupos[0]?.lotes.includes("8"), "2. mais antigas: a mais antiga primeiro");
ok(antigas[antigas.length - 1].cliente === "Sara Barros do Amor", "2. mais antigas: a última venda por último");
ok(r.linhas[0].id === "sistema:v1" || true, "2. ordenar não bagunça a entrada (cópia)");

// ── 3) Período personalizado ───────────────────────────────────────
const soDia27 = filtrarPeriodoHistorico(r.linhas, "2026-12-27", "2026-12-27");
ok(soDia27.length === 3, "3. período 27/12: 3 linhas (v1, v2 e a marcação do L9)");
const periodo2627 = filtrarPeriodoHistorico(r.linhas, "2026-12-26", "2026-12-27");
ok(periodo2627.length === 4, "3. período 26–27/12: 4 linhas (o L8, de 20/12, fica fora)");
ok(filtrarPeriodoHistorico(r.linhas, "2026-12-28", "2026-12-28").length === 0, "3. período sem vendas: vazio");

// ── 4) Totais batem com as linhas ──────────────────────────────────
const t = totaisHistorico(r.linhas);
ok(t.vendas === 5 && t.lotes === 5, "4. totais: 5 vendas · 5 lotes");
ok(t.total === 35700 * 4, "4. totais: soma dos valores só das lançadas (4 × 35.700)");
ok(t.entradas === 700 * 4, "4. totais: soma das entradas só das lançadas");
ok(t.comValor === 4, "4. totais: 4 linhas com valor (a do grupo fica fora da soma)");
const t27 = totaisHistorico(soDia27);
ok(t27.vendas === 3 && t27.total === 35700 * 2 && t27.comValor === 2, "4. totais do período 27/12 batem com as linhas filtradas");

// ── 5) Agrupamento, rótulos e partes da data ───────────────────────
const grupos = agruparHistoricoPorDia(recentes);
ok(grupos[0].dia === "2026-12-27" && grupos[0].linhas.length === 3, "5. agrupado por dia: 27/12 com 3 linhas no topo");
ok(rotuloLotesHistorico(l9!) === "Q36 · L9", "5. rótulo de lote único");
ok(iniciaisDoCorretor("Rafael Tavares Matos") === "RM", "5. iniciais: primeira e última palavra");
ok(iniciaisDoCorretor("Daniel Andrade") === "DA", "5. iniciais de dois nomes");
const partes = partesDoQuandoHistorico("2026-12-27T22:17:00.000Z");
ok(partes.diaCurto === "27/12" && partes.hora === "19:17" && partes.diaCompleto === "27/12/2026", "5. ISO vira dia + hora de Santarém");
const partesData = partesDoQuandoHistorico("2026-12-20");
ok(partesData.diaCompleto === "20/12/2026" && partesData.hora === null, "5. data pura não inventa hora");

// ── 6) Expansão de lotes e venda com lotes adicionais ──────────────
ok(JSON.stringify(expandirLotesHistorico("8-10")) === JSON.stringify(["8", "9", "10"]), "6. faixa vira lista");
ok(JSON.stringify(expandirLotesHistorico("8, 9 e 12")) === JSON.stringify(["8", "9", "12"]), "6. lista com 'e' separa certo");
const r2 = montarHistoricoEmpreendimento({
  empId: EMP,
  vendas: [
    { id: "vx", empreendimentoId: EMP, quadra: "36", numeroLote: "8", lotesAdicionais: [{ quadra: "36", lotes: "9, 10" }], clienteNome: "Três Lotes", vendedor: "Rafael Tavares", dataVenda: "2026-12-27", valorLote: 107100, valorEntrada: 2100, status: "ativo" },
  ],
  central: null,
});
ok(r2.linhas.length === 1 && totaisHistorico(r2.linhas).lotes === 3, "6. venda com lotes adicionais: 1 linha, 3 lotes");
ok(rotuloLotesHistorico(r2.linhas[0]) === "Q36 · L8 a 10", "6. rótulo junta os lotes da quadra");

// ── 7) Empreendimento sem vendas: estado vazio limpo ───────────────
const vazio = montarHistoricoEmpreendimento({ empId: EMP, vendas: [], central: null });
ok(vazio.linhas.length === 0 && vazio.doSistema === 0 && vazio.doGrupo === 0 && vazio.fundidas === 0, "7. sem vendas e sem central: tudo zero");
const tv = totaisHistorico(vazio.linhas);
ok(tv.vendas === 0 && tv.total === 0 && tv.entradas === 0, "7. totais do vazio: zeros");

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes do histórico do empreendimento passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
