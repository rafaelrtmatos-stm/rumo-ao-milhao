// ─────────────────────────────────────────────────────────────────────────────
// Testes da FICHA DO CORRETOR (fichaCorretor.ts).
// Rodar com:  npx tsx src/monitoramento/fichaCorretor.test.ts
//
// A invariante central: para TODO corretor e TODO período, os totais da
// ficha BATEM com a linha do ranking em exibição (mesma conta que a tela
// faz em MonitoramentoApp: RANKING_BASE/aplicarPeriodoPersonalizado +
// aplicarRegraPrazo). Também confere as sementes reais do Paes (as duas
// duplicidades, as vendas confirmadas do Rafael e o LOTE LIVRE do Rafael
// Sousa no Mararu 2) e o determinismo da geração.
// ─────────────────────────────────────────────────────────────────────────────

import {
  RANKING_BASE,
  aplicarPeriodoPersonalizado,
  aplicarRegraPrazo,
  type BolinhasPorMapa,
  type LinhaRanking,
  type PontoBruto,
} from "./dados.js";
import { CONFIG_PADRAO } from "./motor.js";
import { AGUARDANDO_DEMO, rodarPipelineLocal } from "./pipelineLocal.js";
import { gerarFichaCorretor } from "./fichaCorretor.js";

let falhas = 0;
let total = 0;

function teste(nome: string, fn: () => void) {
  total++;
  try {
    fn();
    console.log(`PASS  ${nome}`);
  } catch (e: any) {
    falhas++;
    console.log(`FAIL  ${nome}\n      ${e?.message || e}`);
  }
}

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

function assertEq(a: unknown, b: unknown, msg: string) {
  if (a !== b) throw new Error(`${msg} (esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)})`);
}

// ── Dados sintéticos (mesmo formato das bolinhas reais) ─────────────────────

function pontos(qtd: number, status: PontoBruto[2], qIni = 1): PontoBruto[] {
  const lista: PontoBruto[] = [];
  for (let i = 0; i < qtd; i++) {
    lista.push([String(qIni + Math.floor(i / 20)), String((i % 20) + 1), status, 10 + (i % 80), 10 + (i % 85)]);
  }
  return lista;
}

const paes: PontoBruto[] = [
  ["16", "3", "vendido", 40, 40],
  ["16", "6", "vendido", 42, 40],
  ["17", "11", "vendido", 50, 50],
  ["33", "14", "vendido", 60, 60],
  ...pontos(80, "vendido", 20),
  ...pontos(30, "disponivel", 40),
];
const mararu2: PontoBruto[] = [
  ["16", "14", "disponivel", 30, 30],
  ...pontos(60, "indisponivel", 1),
  ...pontos(40, "disponivel", 30),
];
const DADOS: BolinhasPorMapa = {
  "PAES DE CARVALHO": paes,
  "MARARU VILLE 2": mararu2,
  "JARDIM ALENQUER": [...pontos(50, "indisponivel", 1), ...pontos(30, "disponivel", 15)],
};

const pipeline = rodarPipelineLocal(DADOS, CONFIG_PADRAO);
const agora = new Date();

function linhasDoPeriodo(periodo: "hoje" | "7dias" | "30dias" | "personalizado", dias = 10): LinhaRanking[] {
  const base =
    periodo === "personalizado"
      ? aplicarPeriodoPersonalizado(RANKING_BASE["30dias"], dias)
      : RANKING_BASE[periodo];
  return aplicarRegraPrazo(base, CONFIG_PADRAO.prazoConfirmacaoHoras);
}

function periodoDatas(tipo: "hoje" | "7dias" | "30dias" | "pers10" | "passado") {
  const fim = new Date(agora);
  fim.setHours(23, 59, 59, 999);
  const inicio = new Date(agora);
  inicio.setHours(0, 0, 0, 0);
  if (tipo === "7dias") inicio.setDate(inicio.getDate() - 6);
  if (tipo === "30dias") inicio.setDate(inicio.getDate() - 29);
  if (tipo === "pers10") inicio.setDate(inicio.getDate() - 9);
  if (tipo === "passado") {
    inicio.setDate(inicio.getDate() - 40);
    fim.setDate(fim.getDate() - 31);
  }
  return { inicio, fim };
}

function fichaDe(linha: LinhaRanking, tipo: Parameters<typeof periodoDatas>[0]) {
  return gerarFichaCorretor({
    linha,
    periodo: periodoDatas(tipo),
    dados: DADOS,
    marcacoes: pipeline.marcacoes,
    alertas: pipeline.alertas,
    aguardandoDemo: AGUARDANDO_DEMO,
    agora,
  });
}

const PERIODOS: { tipo: Parameters<typeof periodoDatas>[0]; chave: "hoje" | "7dias" | "30dias" | "personalizado" }[] = [
  { tipo: "hoje", chave: "hoje" },
  { tipo: "7dias", chave: "7dias" },
  { tipo: "30dias", chave: "30dias" },
  { tipo: "pers10", chave: "personalizado" },
  { tipo: "passado", chave: "personalizado" },
];

// ── Invariante: ficha × ranking, todos os corretores e períodos ────────────

for (const { tipo, chave } of PERIODOS) {
  teste(`totais da ficha batem com o ranking (${tipo})`, () => {
    for (const linha of linhasDoPeriodo(chave, 10)) {
      const ficha = fichaDe(linha, tipo);
      const c = ficha.corretor;
      assertEq(ficha.totais.confirmadas, linha.confirmadas, `${c}: confirmadas`);
      assertEq(ficha.totais.aguardando, linha.aguardando, `${c}: aguardando`);
      assertEq(ficha.totais.loteLivre, linha.naoEntrou, `${c}: lote livre (não entrou)`);
      assertEq(ficha.totais.marcacoes, ficha.historico.length, `${c}: total = itens`);
      const somaBuckets =
        ficha.historico.filter((i) => i.situacao === "confirmada").length +
        ficha.historico.filter((i) => i.situacao === "aguardando").length +
        ficha.historico.filter((i) => i.situacao === "lote_livre").length +
        ficha.historico.filter((i) => i.situacao === "duplicidade").length +
        ficha.historico.filter((i) => i.situacao === "cancelada").length;
      assertEq(somaBuckets, ficha.historico.length, `${c}: situações cobrem o histórico`);
      assertEq(
        ficha.totais.duplicidades,
        ficha.historico.filter((i) => i.situacao === "duplicidade").length,
        `${c}: duplicidades`
      );
      assertEq(
        ficha.totais.cancelamentos,
        ficha.historico.filter((i) => i.situacao === "cancelada").length,
        `${c}: cancelamentos`
      );
      // Ordenado do mais recente para o mais antigo, tudo dentro do período.
      const { inicio, fim } = periodoDatas(tipo);
      for (let i = 0; i < ficha.historico.length; i++) {
        const item = ficha.historico[i];
        assert(item.textoOriginal.length > 0, `${c}: item sem mensagem original`);
        const t = new Date(item.dataHoraISO).getTime();
        assert(t >= inicio.getTime() - 3600000 && t <= fim.getTime(), `${c}: item fora do período (${item.dataHoraISO})`);
        if (i > 0) {
          assert(
            ficha.historico[i - 1].dataHoraISO >= item.dataHoraISO,
            `${c}: histórico fora de ordem`
          );
        }
      }
    }
  });
}

// ── Sementes reais do Paes ──────────────────────────────────────────────────

teste("Daniel Andrade (hoje): as duas duplicidades reais com as mensagens originais", () => {
  const linha = linhasDoPeriodo("hoje").find((l) => l.corretor === "Daniel Andrade")!;
  const ficha = fichaDe(linha, "hoje");
  const dups = ficha.historico.filter((i) => i.situacao === "duplicidade");
  assertEq(dups.length, 2, "duplicidades do Daniel");
  assert(
    dups.some((i) => i.textoOriginal === "Q16 L06 vendido para Ruthe" && i.cliente === "Ruthe"),
    "falta a duplicidade Q16 L06 (Ruthe)"
  );
  const gildo = dups.find((i) => i.quadra === "33" && i.lote === "14");
  assert(!!gildo && gildo.cliente === "Gildo", "falta a duplicidade Q33 L14 (Gildo)");
  assert(!!gildo?.marcadaEmISO, "Q33 L14 do Daniel devia carregar o início do prazo (cronômetro)");
});

teste("Rafael Tavares (hoje): vendas confirmadas reais Q16 L03 e Q17 L11", () => {
  const linha = linhasDoPeriodo("hoje").find((l) => l.corretor === "Rafael Tavares")!;
  const ficha = fichaDe(linha, "hoje");
  const conf = ficha.historico.filter((i) => i.situacao === "confirmada" && i.real);
  assertEq(conf.length, 2, "confirmadas reais do Rafael");
  assert(conf.some((i) => Number(i.quadra) === 16 && Number(i.lote) === 3 && i.cliente === "Dozineide"), "falta Q16 L03 Dozineide");
  assert(conf.some((i) => Number(i.quadra) === 17 && Number(i.lote) === 11 && i.cliente === "Gildo"), "falta Q17 L11 Gildo");
});

teste("Rafael Sousa (hoje): LOTE LIVRE real do Mararu Ville 2 no histórico", () => {
  const linha = linhasDoPeriodo("hoje").find((l) => l.corretor === "Rafael Sousa")!;
  const ficha = fichaDe(linha, "hoje");
  const livre = ficha.historico.find((i) => i.real && i.situacao === "lote_livre");
  assert(!!livre, "falta o item real de lote livre");
  assertEq(livre!.empreendimento, "MARARU VILLE 2", "empreendimento do lote livre");
  assertEq(livre!.cliente, "Marta", "cliente do lote livre (extraído da mensagem)");
});

teste("período passado (sem hoje): nenhuma semente real entra na ficha", () => {
  const linha = linhasDoPeriodo("personalizado", 10).find((l) => l.corretor === "Rafael Tavares")!;
  const ficha = fichaDe(linha, "passado");
  assert(ficha.historico.every((i) => !i.real), "semente real vazou para o período passado");
  assertEq(ficha.totais.duplicidades, 0, "duplicidades no período passado");
});

teste("determinismo: gerar duas vezes produz a mesma ficha", () => {
  const linha = linhasDoPeriodo("30dias").find((l) => l.corretor === "Daniel Andrade")!;
  const a = fichaDe(linha, "30dias");
  const b = fichaDe(linha, "30dias");
  assertEq(JSON.stringify(a), JSON.stringify(b), "fichas diferentes em gerações idênticas");
});

console.log(`\n${total - falhas}/${total} testes passaram`);
if (falhas > 0) process.exit(1);
