// Testes das TRÊS ABAS do cartão "Horários das reservas" (pedido do
// Rafael, 27/12/2026). Rodar: ./node_modules/.bin/tsx src/monitoramento/horariosTresAbas.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a ORGANIZAÇÃO
// da tela lendo a estrutura do componente:
//   · o cartão tem TRÊS abas — Contando · Histórico · Reservas
//     vencidas — e a terceira lista SÓ as vencidas sem destino
//     (campo semDestino que o servidor calcula em montarCentral:
//     venceu pelo prazo e o lote não vendeu nem foi reservado de
//     novo; a regra em si é testada em server/monitoramentoCentral.test.ts);
//   · as três abas desenham a linha pelo MESMO componente (a função
//     `linha` de Horarios), que sempre mostra "Marcou <hora> · prazo
//     até <hora>" e a mensagem original — mesmo desenho, só muda o
//     conteúdo e o que vai à direita;
//   · a aba Contando mantém a contagem regressiva (Relogio).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const tipos = readFileSync(join(aqui, "centralTela.ts"), "utf8");
const servidor = readFileSync(join(aqui, "../../server/monitoramentoCentral.ts"), "utf8");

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
const contar = (texto: string, trecho: string) => texto.split(trecho).length - 1;

// ── 1) As três abas ───────────────────────────────────────────
const abas = entre(tela, '<Abas valor={qual}', "/>");
ok(abas.includes('{ v: "contando", t: `Contando ${contando.length}` }'), "1. aba Contando com a contagem");
ok(abas.includes('{ v: "historico", t: `Histórico ${historico.length}` }'), "1. aba Histórico com a contagem");
ok(abas.includes('{ v: "vencidas", t: `Reservas vencidas ${vencidas.length}` }'), "1. aba Reservas vencidas com a contagem");
ok(tela.includes('vencidas: "decrescente"'), "1. ordem própria da aba de vencidas (mais novas primeiro)");

// ── 2) Vencidas = só as sem destino, agrupadas como o histórico ─
ok(tela.includes("base.filter((h) => h.semDestino)"), "2. a aba filtra pelo semDestino do servidor");
ok(tela.includes("base.filter((h) => h.s !== \"contando\")"), "2. o histórico segue com tudo que não está contando");
ok(contar(tela, "agrupar(base.filter(") === 2 && tela.includes("const agrupar = ("), "2. histórico e vencidas usam o MESMO agrupamento por mensagem");
ok(tipos.includes("semDestino?: boolean") && servidor.includes("semDestino"), "2. o campo semDestino existe no servidor e no tipo da tela");

// ── 3) A mesma linha nas três abas, sempre com o horário ──────
const linhaFn = entre(tela, "const linha = (", "return (");
ok(linhaFn.length > 0, "3. a função de linha única existe");
ok(linhaFn.includes("Marcou {quandoCurto(h.em)} · prazo até {quandoCurto(h.fim)}"), "3. TODA linha mostra quando marcou e o prazo (Marcou 27/12 16:09)");
ok(linhaFn.includes("h.texto") && linhaFn.includes("replace(/\\s+/g, \" \")"), "3. a linha mostra a mensagem original");
ok(contar(tela, "linha(h, ") === 3, "3. contando, histórico e vencidas renderizam pela MESMA linha");
ok(tela.includes("SITUACAO.vencida[0]") && tela.includes("SITUACAO[h.s][0]"), "3. vencidas com o selo Vencida; histórico com o selo da situação");

// ── 4) Contando mantém a contagem regressiva ──────────────────
ok(tela.includes("linha(h, h.l, <Relogio fim={h.fim} aviso={d.avisoMin} />)"), "4. contando mantém o relógio regressivo à direita da linha");
ok(tela.includes("relogioRegressivo"), "4. o relógio regressivo continua importado/usado");

console.log(
  falhas === 0
    ? "\nTodos os testes das três abas dos Horários passaram."
    : `\n${falhas} teste(s) das três abas FALHARAM.`
);
process.exit(falhas === 0 ? 0 : 1);
