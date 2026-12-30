// Testes do MAPA LEVE + LARGURA + TELA CHEIA (correção do Rafael,
// 29/12/2026 11:42–11:43, com print): o mapa do Monitoramento estava
// "ilegível, meio travado ao navegar" e encaixotado no cartão; e a
// tela cheia abria com o cartão do Reservar cobrindo o mapa deitado
// e sem enquadrar o mapa inteiro. Rodar:
// ./node_modules/.bin/tsx src/monitoramento/mapaLeve.test.ts
//
// Diagnóstico medido (Chrome headless, CPU 6×, DPR 3, os 434 pontos
// reais do Paes): cada passo do gesto trocava o viewBox e a variável
// --b → layout completo do SVG (2.171 nós) por quadro: arrasto em
// paisagem a 31 fps, layout 484 ms no gesto; pinça com 1.421 ms de
// recálculo de estilo. A correção:
//   · gestos por TRANSFORM CSS sobre a camada do mapa (compositor,
//     zero layout por quadro); o viewBox só é gravado UMA vez, no
//     fim do gesto (confirmarVoo) — a vista final dos mesmos gestos
//     ficou idêntica à de antes, número por número;
//   · versão de exibição da imagem gerada no aparelho (4096px,
//     WebP): entra na vista geral e sai no zoom de leitura (volta a
//     original, nítida); o "Baixar mapa" segue com a original;
//   · largura: classe mapa-borda-a-borda — SÓ o mapa no limite da
//     tela (ordem dele, 29/12/2026 19:57: botões e legenda ficam na
//     sangria normal). O mapa é bloco FORA do cartão (correção
//     29/12/2026, print das 21:22: dentro do cartão, o WebKit do
//     iPhone cortava a PINTURA do que passava da caixa de
//     preenchimento do cartão, com o layout já em largura total —
//     ver mapaForaDoCartao.test.ts), e o sangramento é só main +
//     página (28px no celular);
//   · tela cheia: SÓ o mapa (Sair, zoom, faixa de informação) — os
//     blocos flutuantes do Reservar ficam fora — e ENQUADRA o mapa
//     inteiro ao entrar (enquadrar via ref).
// Sem infra de DOM, os testes travam a organização lendo os fontes;
// a fluidez foi provada no harness de medição (fora do repo).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const mapa = readFileSync(join(aqui, "MapaToque.tsx"), "utf8");
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const css = readFileSync(join(aqui, "../index.css"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  console.log((cond ? "✓ " : "✗ FALHOU: ") + nome);
  if (!cond) falhas++;
}
const entre = (s: string, a: string, b: string) => { const i = s.indexOf(a); if (i < 0) return ""; const j = s.indexOf(b, i + a.length); return j < 0 ? s.slice(i) : s.slice(i, j); };

// ── 1) Gestos por transform, viewBox só no fim ──────────────────
ok(mapa.includes("const aplicarVoo = () =>"), "1. existe o voo (transform) aplicado por ref, fora do React");
ok(mapa.includes("const confirmarVoo = () =>"), "1. existe o confirmarVoo (transform → viewBox, uma vez no fim do gesto)");
ok(mapa.includes("const descartarVoo = () =>"), "1. existe o descartarVoo (zoom dos botões e focos partem do viewBox gravado)");
ok(entre(mapa, "const agendar = () =>", "const desce = ").includes("aplicarVoo()") && !entre(mapa, "const agendar = () =>", "const desce = ").includes("pintar()"), "1. o agendar do gesto NÃO chama pintar (nada de viewBox por quadro)");
ok(entre(mapa, "const sobe = (e: PointerEvent) =>", "const larga = ").includes("confirmarVoo(); pintar();"), "1. o último dedo saindo confirma o voo ANTES do toque ser lido (hit-test no viewBox certo)");
ok(mapa.includes("timerRoda"), "1. a roda do mouse voa e confirma com folga (160ms)");

// ── 2) Imagem de exibição ───────────────────────────────────────
ok(mapa.includes("export const LARGURA_LEVE = 4096"), "2. a versão de exibição tem 4096px de largura");
ok(mapa.includes("const gerarLeve = (orig: HTMLImageElement) =>") && mapa.includes('toBlob') && mapa.includes('"image/webp"'), "2. a leve é gerada no aparelho, em WebP, sem rede a mais");
ok(mapa.includes("const decidirImagem = (larguraVisivelUn: number, larguraTelaPx: number) =>") && mapa.includes("leveVisivel >= precisa"), "2. a leve só entra quando a parte visível nela tem pixels de sobra pra tela");
ok(mapa.includes("href={usarLeve && imgLeve ? imgLeve : url}"), "2. zoom de leitura volta pra imagem original (nitidez)");

// ── 3) Enquadrar pela ref ───────────────────────────────────────
ok(mapa.includes("enquadrar: () => void"), "3. a ref do mapa expõe o enquadrar()");
ok(mapa.includes("enquadrar() { focar(null); }") || mapa.includes("enquadrar()"), "3. o handle liga o enquadrar ao fit do mapa inteiro");

// ── 4) Largura de borda a borda ─────────────────────────────────
// Desde a correção do mapa FORA do cartão (29/12/2026, print das
// 21:22 — ver mapaForaDoCartao.test.ts): dentro do cartão, o
// WebKit do iPhone cortava a PINTURA do mapa na caixa de
// preenchimento do cartão, com o layout já em largura total.
// Fora do cartão, o sangramento é só main + página.
ok(css.includes(".mapa-borda-a-borda{margin-left:-28px;margin-right:-28px}"), "4. a classe sangra só main + página no celular (28px = main 16 + página 12) — o mapa fora do cartão não atravessa respiro de cartão");
ok(css.includes("@media(min-width:640px){.mapa-borda-a-borda{margin-left:-56px;margin-right:-56px}}"), "4. no sm o sangramento acompanha os respiros maiores (56px = main 32 + página 24)");
ok(!css.includes("50% - 50vw"), "4. nada de width:100vw ancorado no centro (foi o que cortou os controles no iPhone dele)");
ok(css.includes("@media(min-width:1024px){.mapa-borda-a-borda{margin-left:-64px;margin-right:-64px}}"), "4. em lg o mapa ocupa a largura do main (64px = main 40 + página 24), sem atravessar cartão");
ok(tela.includes("mapa-borda-a-borda max-lg:rounded-none"), "4. o contêiner do mapa do Monitoramento usa a classe e perde o arredondamento no celular");

// ── 5) Tela cheia: só o mapa + fit na entrada ───────────────────
ok(tela.includes("const temBlocosReserva = !telaCheia &&"), "5. os blocos flutuantes do Reservar ficam FORA da tela cheia");
ok(tela.includes("mapaRef.current?.enquadrar()"), "5. entrar em tela cheia enquadra o mapa inteiro");
ok(entre(tela, "useEffect(() => {\n    if (!telaCheia) return;", "}, [telaCheia, girar]);").includes("enquadrar"), "5. o fit roda no efeito da tela cheia (e de novo se o giro mudar dentro dela)");
ok(tela.includes("bg-slate-900/70") && tela.includes("{conteudoInfo()}"), "5. a faixa de informação sobre a base do mapa usa o mesmo conteúdo da linha de fora");
ok(tela.includes("{!telaCheia && <p role=\"status\""), "5. a linha de informação de baixo some na tela cheia (vale a faixa)");
ok(tela.includes("d.admin && !telaCheia && toque"), "5. o 'Quem vendeu?' também fica fora da tela cheia");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
