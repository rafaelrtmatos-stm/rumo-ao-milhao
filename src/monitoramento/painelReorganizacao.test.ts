// Testes ESTRUTURAIS da REORGANIZAÇÃO do Painel do
// Monitoramento (24/12/2026). Rodar:
//   ./node_modules/.bin/tsx src/monitoramento/painelReorganizacao.test.ts
//
// Queixa do Rafael: "antes eu via um projeto bom de
// monitoramento, agora eu só vejo lista, lista, lista". O Painel
// reorganizado trava aqui:
//   · TRÊS blocos em barrinhas recolhíveis (Marcações de lotes,
//     Ranking geral, Mapas) + a barrinha compacta de alertas —
//     TODAS nascem FECHADAS; a lista só abre no toque;
//   · histórico ÚNICO de marcações (sem pastas de grupos, sem
//     históricos picados) com estado do ciclo e reloginho;
//   · ranking com expansão dos lotes por corretor;
//   · bloco Mapas com o mapa vigente de cada empreendimento e o
//     histórico dentro dele (a FilaPdfs mora lá, não como seção);
//   · textos explicativos só via "?" (padrão das Reservas).
//
// Sem DOM: lê a estrutura dos fontes, como os demais testes do
// monitoramento.

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const painel = readFileSync(join(aqui, "PainelMonitoramento.tsx"), "utf8");
const bloco = readFileSync(join(aqui, "BlocoAgente.tsx"), "utf8");

const ini = painel.indexOf("{naPrincipal && (");
const fim = painel.indexOf("{naConfig && (");
const principal = painel.slice(ini, fim);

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

// ── 1) As barrinhas e o estado inicial ────────────────────────
ok(
  painel.includes("barraAberta") && painel.includes("alternarBarra"),
  "1. estado das barrinhas existe (barraAberta/alternarBarra)"
);
ok(
  /alertas: false,\s*\n\s*marcacoes: false,\s*\n\s*ranking: false,\s*\n\s*mapas: false/.test(
    painel
  ),
  "1. as quatro barrinhas nascem FECHADAS"
);
ok(
  principal.includes('"Duplicidades e revisão"') &&
    principal.includes('"Marcações de lotes"') &&
    principal.includes('"Ranking geral"') &&
    principal.includes('"Mapas"'),
  "1. os quatro cabeçalhos estão na aba Painel"
);
ok(
  painel.includes("cabecalhoBarra"),
  "1. cabeçalho de barrinha compartilhado (título + resumo + chevron)"
);

// ── 2) Alertas compactos no topo ──────────────────────────────
ok(
  principal.indexOf('"Duplicidades e revisão"') <
    principal.indexOf('"Marcações de lotes"'),
  "2. a barrinha de alertas vem ANTES dos três blocos"
);
ok(
  painel.includes("dupsPendentes.length + revisaoBanco.length"),
  "2. a contagem da barrinha soma duplicidades + revisão"
);
ok(
  painel.includes("secoesRef.current.duplicidades = el") &&
    painel.includes("secoesRef.current.alertas = el"),
  "2. os destinos de navegação dos cartões caem na barrinha de alertas"
);

// ── 3) Marcações: histórico único ─────────────────────────────
ok(
  painel.includes("itensMarcacoes") && painel.includes("ItemMarcacoes"),
  "3. a lista única mistura marcações de grupo e reservas manuais"
);
ok(
  painel.includes("estadoDaMarcacao") &&
    painel.includes('"aguardando mapa"') &&
    painel.includes('"? em negociação"') &&
    painel.includes('"confirmada no mapa"') &&
    painel.includes('"liberada"') &&
    painel.includes('"vencida — a confirmar"'),
  "3. estados visíveis: aguardando mapa / em negociação / confirmada / liberada / vencida"
);
ok(
  painel.includes("chipRelogioReserva"),
  "3. o reloginho da rodada das Reservas é reusado na lista única"
);
ok(
  painel.includes("filtroEmpMarcacoes") && painel.includes('"TODOS"'),
  "3. filtro por empreendimento em chips (sem virar pasta)"
);
ok(
  !principal.includes("Grupos de vários empreendimentos") &&
    !principal.includes("blocoGrupo"),
  "3. pastas de grupos FORA da aba Painel"
);
ok(
  painel.includes("ajudaReservas") &&
    principal.includes("O relógio corre da marcação no grupo"),
  "3. as regras do relógio seguem atrás do \"?\" do bloco Marcações"
);

// ── 4) Ranking geral com expansão ─────────────────────────────
ok(
  painel.includes("resumoRanking") &&
    principal.includes("corretor(es)") &&
    principal.includes("confirmada(s) hoje"),
  "4. o cabeçalho do Ranking mostra o resumo (corretores · confirmadas hoje · aguardando)"
);
ok(
  principal.includes("corretorAberto ===") &&
    principal.includes(".map(linhaMarcacao)"),
  "4. tocar no corretor expande os lotes dele (mesma linha da lista única)"
);

// ── 5) Mapas: vigentes + histórico dentro do bloco ────────────
ok(
  painel.includes("mapasBloco") && painel.includes("MapaVigenteBloco"),
  "5. o bloco Mapas monta o mapa vigente por empreendimento"
);
ok(
  principal.includes('id="mon-historico-pdfs"'),
  "5. o id de destino dos alertas de PDF segue no bloco Mapas"
);
ok(
  principal.includes("<FilaPdfs />") &&
    principal.indexOf("<FilaPdfs />") > principal.indexOf('"Mapas"'),
  "5. a fila de PDFs vive DENTRO do bloco Mapas (não é seção solta)"
);
ok(
  !principal.includes("<HistoricoAtualizacoes"),
  "5. o histórico solto saiu da principal (mini-lista dentro do bloco Mapas)"
);
ok(
  bloco.includes("export function usePdfsDoMonitoramento"),
  "5. o hook de PDFs é compartilhado (BlocoAgente exporta, Painel consome)"
);
ok(
  painel.includes('"lido pelo servidor"') &&
    painel.includes('"aguardando leitura"'),
  "5. o estado de leitura do mapa aparece no bloco (lido/aguardando)"
);

// ── 6) Navegação interna coerente com os blocos ───────────────
ok(
  painel.includes('reservas: "marcacoes"') &&
    painel.includes('empreendimentos: "marcacoes"') &&
    painel.includes('vendidos: "marcacoes"'),
  "6. destinos antigos (reservas/empreendimentos/vendidos) caem no bloco Marcações"
);
ok(
  painel.includes('classificacao: "ranking"'),
  "6. o destino do ranking cai no bloco Ranking geral"
);

console.log(
  falhas === 0
    ? `\nTodos os ${total} testes da reorganização do Painel passaram.`
    : `\n${falhas} de ${total} teste(s) FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
