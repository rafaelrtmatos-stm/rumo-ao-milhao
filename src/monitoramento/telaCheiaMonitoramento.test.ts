// Testes da TELA CHEIA do mapa do Monitoramento (pedido do Rafael,
// 28/12/2026: "era pra ter uma opção de tela cheia, poder apertar em
// tela cheia, poder girar o mapa, pra eu ver melhor"). Rodar:
// ./node_modules/.bin/tsx src/monitoramento/telaCheiaMonitoramento.test.ts
//
// Sem infra de DOM neste projeto, estes testes travam a ORGANIZAÇÃO
// da tela lendo a estrutura do componente:
//   · o mapa do Monitoramento (MapaCorretor) tem o botão de expandir
//     no mesmo padrão visual dos botões +/− do MapaToque (caixa branca
//     arredondada com sombra, 44px de toque);
//   · a camada de tela cheia é o MESMO contêiner que envolve o mapa,
//     a linha de informação do lote tocado, o "Quem vendeu?" e a barra
//     de seleção (chips/Opções/Iniciar venda) — nada disso fica de
//     fora, então a seleção feita lá dentro é a mesma ao sair;
//   · entrar/sair é MECANISMO ÚNICO da própria tela (correção de
//     29/12/2026 13:23, bug no Android): a camada fixa + o giro
//     CSS — SEM Fullscreen API e SEM trava nativa de orientação
//     (lib/telaCheia), que disputavam com o giro CSS e deixavam a
//     conversão de toque divergente do mecanismo ativo. A lib
//     segue existindo pros outros mapas (Ver Mapa, Chegar), que
//     não têm o giro CSS. Retrato NUNCA é travado.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const lib = readFileSync(join(aqui, "../lib/telaCheia.ts"), "utf8");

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

// ── 1) O padrão da casa (lib/telaCheia) ─────────────────────────
ok(lib.includes('export async function entrarTelaCheiaPaisagem'), "1. a lib tem o entrar em tela cheia com paisagem");
ok(lib.includes('export function sairTelaCheiaPaisagem'), "1. a lib tem o sair da tela cheia");
ok(lib.includes('lock?.("landscape")'), "1. a trava é em PAISAGEM (nunca em retrato)");
ok(!lib.includes('lock?.("portrait")') && !tela.includes('lock?.("portrait")'), "1. retrato não é travado em lugar nenhum");

// ── 2) Estado e efeitos no MapaCorretor ─────────────────────────
const mapa = entre(tela, "function MapaCorretor", "/** Diz quem vendeu");
ok(mapa.length > 0, "2. a função MapaCorretor foi encontrada");
ok(mapa.includes("const [telaCheia, setTelaCheia] = useState(false);"), "2. estado telaCheia nasce desligado");
// Mecanismo ÚNICO (correção de 29/12/2026 13:23): nada de
// Fullscreen API nem de trava nativa nesta tela — era a mistura
// dos dois mecanismos (janela × camada) que quebrava o giro e os
// gestos no Android dele.
ok(!tela.includes('from "../lib/telaCheia"'), "2. a tela NÃO importa a lib de tela cheia nativa (mecanismo único: camada + giro CSS)");
ok(!tela.includes("entrarTelaCheiaPaisagem") && !tela.includes("sairTelaCheiaPaisagem"), "2. nenhuma chamada de fullscreen/trava nativa nesta tela");
ok(!tela.includes("fullscreenchange") && !tela.includes("fsRef"), "2. sem sincronização com fullscreen nativo e sem ref da camada");
ok(mapa.includes("const girar = telaCheia && retrato;"), "2. o mesmo booleano gira a camada e avisa o mapa (impossível divergir)");

// ── 3) A camada: mapa + informação + seleção, tudo dentro ───────
const camada = entre(mapa, '<div data-editando=', "<details");
ok(camada.includes('"fixed inset-0 z-[99999] bg-slate-100 flex flex-col'), "3. ligada, a camada ocupa a tela inteira (fixa, acima de tudo)");
ok(camada.includes("safe-area-inset-top"), "3. a camada respeita as safe-areas (entalhe do aparelho)");
ok(camada.includes("<MapaToque"), "3. o mapa está dentro da camada");
ok(camada.includes('role="status"'), "3. a linha de informação do lote tocado está dentro da camada");
ok(camada.includes("<DeQuem"), "3. o 'Quem vendeu?' está dentro da camada");
// Desde a correção do pulo do Reservar (28/12/2026 21:34) a barra
// mora na variável blocosReserva e é RENDERIZADA dentro do contêiner
// do mapa (que está dentro da camada). Desde 29/12/2026 11:43 a
// pilha NÃO entra na vista de tela cheia (o cartão do Reservar
// girava junto e cobria o mapa deitado): temBlocosReserva é falso
// em tela cheia — a seleção fica nos estados e ele sai pra confirmar.
ok(camada.includes("{avisosDoMapa}") && camada.includes("{!editando && blocoSelecao}"), "3. a pilha flutuante do fluxo (barra/confirmação/avisos) é renderizada dentro do contêiner do mapa");
ok(mapa.includes("const temBlocosReserva = !telaCheia &&"), "3. em tela cheia a pilha flutuante NÃO aparece (só o mapa, Sair, zoom e a faixa de informação)");
ok(entre(mapa, "const blocoSelecao", "const temBlocosReserva").includes("<PainelSelecaoLotes"), "3. a barra de seleção (chips/Opções/Iniciar venda) está na pilha flutuante");
ok(camada.includes('telaCheia ? "flex-1 min-h-0" : "h-[270px] sm:h-[360px] mapa-borda-a-borda max-lg:rounded-none"'), "3. na tela cheia o mapa estica; fora dela, a altura de sempre e o mapa de borda a borda da janela (29/12/2026)");

// ── 4) O botão ──────────────────────────────────────────────────
const botao = entre(camada, 'aria-label={telaCheia ? "Sair da tela cheia"', "</button>");
ok(botao.length > 0, "4. o botão de tela cheia existe sobre o mapa");
ok(camada.includes('onClick={() => setTelaCheia((v) => !v)}'), "4. o botão liga/desliga a tela cheia");
ok(botao.includes("<Maximize2"), "4. desligada, mostra o ícone de expandir");
ok(botao.includes("<Minimize2"), "4. ligada, mostra o ícone de recolher");
ok(botao.includes("Sair"), "4. ligada, o botão diz 'Sair' (bem visível)");
ok(botao.includes("rounded-xl bg-white shadow-md"), "4. mesmo padrão visual dos botões +/− do mapa");
ok(camada.includes("absolute left-2.5 top-2.5") && camada.includes("Último PDF"), "4. fica no canto oposto aos botões +/−, na pilha do canto sob o cartãozinho do Último PDF (prévia 29/12/2026)");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
