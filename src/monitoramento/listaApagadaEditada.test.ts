// Testes da trilha de APAGADA/EDITADA nas LISTAS do Monitoramento
// (pedido do Rafael, 28/12/2026, prévia aprovada). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/listaApagadaEditada.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a ESTRUTURA
// da tela lendo o componente (a regra dos dados em si — quem ganha
// selo, a cadeia de versões, o item da apagada — é testada de
// verdade em server/listaApagadaEditada.test.ts):
//   · a APAGADA continua na lista: caixa avermelhada, conteúdo
//     OPACO (opacity-60), selo APAGADA e a hora em que apagou em
//     destaque, com a frase do desfecho (desfeita + lote liberado);
//   · a EDITADA: caixa âmbar, selo EDITADA, a hora da edição, e as
//     versões anteriores LOGO ABAIXO (selo VERSÃO ANTERIOR, barra
//     âmbar à esquerda, bloco esmaecido);
//   · na aba Contando a linha segue a de sempre (a guarda
//     qual !== "contando" — o relógio manda lá);
//   · os tipos da tela carregam os campos novos, e o histórico do
//     lote do PR #27 (apagada opaca lá também) segue intacto — os
//     dois lugares coerentes.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const tipos = readFileSync(join(aqui, "centralTela.ts"), "utf8");
const servidor = readFileSync(join(aqui, "../../server/monitoramentoCentral.ts"), "utf8");
const historicoLote = readFileSync(join(aqui, "historicoLote.ts"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}

const linhaFn = entre(tela, "const linha = (", "\n  );");

// ── 1) APAGADA na lista ────────────────────────────────────────
ok(linhaFn.includes("h.apagadaEm"), "1. a linha tem o ramo da apagada");
ok(linhaFn.includes("bg-red-50") && linhaFn.includes(">APAGADA<"), "1. caixa avermelhada com o selo APAGADA");
ok(linhaFn.includes("apagada no grupo") && linhaFn.includes("quandoCurto(h.apagadaEm)"), "1. mostra a hora em que apagou");
ok((linhaFn.match(/opacity-60/g) || []).length >= 2, "1. o conteúdo da apagada fica OPACO (título e texto esmaecidos)");
ok(linhaFn.includes("a reserva foi desfeita") && linhaFn.includes("a venda foi desfeita") && linhaFn.includes("e o lote liberado"), "1. a frase do desfecho: desfeita e lote liberado");

// ── 2) EDITADA na lista ────────────────────────────────────────
ok(linhaFn.includes("bg-amber-50") && linhaFn.includes(">EDITADA<"), "2. caixa âmbar com o selo EDITADA");
ok(linhaFn.includes("editada <b") && linhaFn.includes("quandoCurto(h.editadaEm)"), "2. mostra a hora da edição em destaque");
ok(linhaFn.includes("VERSÃO ANTERIOR") && linhaFn.includes("border-amber-400"), "2. a versão anterior logo abaixo, com a barra âmbar");
ok(linhaFn.includes("h.anteriores") && linhaFn.includes("porQuadra(a.lotes)"), "2. as anteriores vêm da cadeia do servidor, com os lotes que valiam");
ok(linhaFn.includes('qual !== "contando"'), "2. na aba Contando a linha segue a de sempre (o relógio manda)");

// ── 3) Tipos e servidor ────────────────────────────────────────
ok(tipos.includes("apagadaEm?: string") && tipos.includes("editadaEm?: string") && tipos.includes("anteriores?:"), "3. HorarioTela carrega os campos da trilha");
ok(servidor.includes("eventosPorMensagem") && servidor.includes("apagadaEm: ap.em"), "3. o servidor monta o item da apagada e enriquece a editada");
ok(servidor.includes("apagadasPorMensagem") && servidor.includes("corrigidasPorMensagem"), "3. os textos vêm das linhas que o banco já guarda (cancelada/corrigida)");

// ── 4) Coerência com o PR #27 (histórico do lote) ─────────────
ok(historicoLote.includes("opaco: true") && historicoLote.includes("tipo: \"apagada\""), "4. o histórico do lote segue com a apagada opaca (PR #27 intacto)");

console.log(falhas ? `\n${falhas} FALHAS` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
