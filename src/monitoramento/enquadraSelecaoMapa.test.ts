// Testes do ENQUADRAMENTO DA SELEÇÃO + BARRA COMPACTA (pedido do
// Rafael, 29/12/2026 13:21, com print): ao selecionar lote(s), ele
// não via o lote marcado — o cartão de seleção cobre o rodapé do
// mapa e a vista não se ajustava; e os botões eram "muito
// grandes". Rodar:
// ./node_modules/.bin/tsx src/monitoramento/enquadraSelecaoMapa.test.ts
//
// A conta do enquadramento é testada de verdade em
// src/lib/enquadrarSelecao.test.ts (geometria pura) e o
// comportamento no componente, em navegador (prova de gestos).
// Aqui, sem infra de DOM, trava-se a ORGANIZAÇÃO:
//   · o MapaToque expõe enquadrarSelecao(ks, reservaBaixoPx) e
//     anima pelo voo (transform), confirmando no fim — nunca
//     viewBox por quadro;
//   · a tela mede a pilha flutuante no DOM (pilhaRef) e chama o
//     enquadramento quando a SELEÇÃO muda (ou o cartão de
//     confirmação abre) — em tela cheia a reserva é 0 e a troca
//     de tela cheia/giro não dispara este ajuste (a entrada na
//     tela cheia enquadra o mapa inteiro);
//   · a barra de seleção ficou mais compacta (botões 52→44px,
//     respiros menores), sem mudar textos nem funções.
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const mapa = readFileSync(join(aqui, "MapaToque.tsx"), "utf8");
const tela = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const barra = readFileSync(join(aqui, "../components/BarraSelecaoLotes.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  console.log((cond ? "✓ " : "✗ FALHOU: ") + nome);
  if (!cond) falhas++;
}
const entre = (s: string, a: string, b: string) => { const i = s.indexOf(a); if (i < 0) return ""; const j = s.indexOf(b, i + a.length); return j < 0 ? s.slice(i) : s.slice(i, j); };

// ── 1) O mapa expõe e anima o enquadramento da seleção ─────────
ok(mapa.includes("enquadrarSelecao: (ks: string[], reservaBaixoPx: number) => void;"), "1. a ref do mapa expõe enquadrarSelecao(ks, reservaBaixoPx)");
ok(mapa.includes('import { vistaParaSelecao } from "../lib/enquadrarSelecao";'), "1. a conta vem da lib pura (testada à parte)");
ok(mapa.includes("const alvo = vistaParaSelecao({"), "1. o método resolve o alvo pela lib");
ok(mapa.includes("if (alvo) animarVista(alvo);"), "1. sem alvo (já visível), não mexe; com alvo, anima");
ok(mapa.includes("const animarVista = (alvo: { e: number; x: number; y: number }) => {"), "1. existe a animação de vista");
ok(entre(mapa, "const animarVista", "const descartarVoo").includes("voo.current = { k: 1 + (k - 1) * u, dx: dx * u, dy: dy * u, ativo: true };"), "1. a animação anda pelo voo (transform CSS), como os gestos");
ok(entre(mapa, "const animarVista", "const descartarVoo").includes("confirmarVoo(); pintar();"), "1. a animação confirma o voo no fim (viewBox gravado uma vez)");
ok(mapa.includes("if (animVoo.current) { cancelarAnimVoo(); confirmarVoo(); pintar(); }"), "1. dedo ou roda no meio da animação: para na posição visual e segue o gesto");

// ── 2) A tela dispara na mudança de seleção e mede o cartão ────
ok(tela.includes("const pilhaRef = useRef<HTMLDivElement>(null);"), "2. a tela tem a ref da pilha flutuante");
ok(tela.includes("<div ref={pilhaRef} className=\"pointer-events-none absolute inset-x-2 bottom-2"), "2. a pilha flutuante é medida por essa ref");
ok(tela.includes("pilhaRef.current.offsetHeight + 8"), "2. a reserva embaixo é a altura real da pilha (+ a distância da base)");
ok(tela.includes("mapaRef.current?.enquadrarSelecao(alvo, reserva);"), "2. a tela chama o enquadramento com a seleção e a reserva medida");
ok(tela.includes("const reserva = telaCheia ? 0 :"), "2. em tela cheia a reserva é 0 (área livre = a tela toda)");
ok(tela.includes("if (mudouFs || !alvo.length) return;"), "2. troca de tela cheia/giro NÃO dispara este ajuste (a entrada enquadra o mapa inteiro)");
ok(entre(tela, "// Enquadramento da SELEÇÃO", "const [per, setPer]").includes("[selChave, confirmandoReserva, telaCheia, girar, editando]"), "2. o efeito roda na mudança da seleção e na abertura do cartão de confirmação");

// ── 3) Barra de seleção compacta ────────────────────────────────
ok(!barra.includes("min-h-[52px]"), "3. os botões grandes (52px) saíram da barra");
ok((barra.match(/min-h-\[44px\]/g) || []).length >= 3, "3. Opções/Reservar/Iniciar venda agora têm 44px");
ok(barra.includes('className="bg-white rounded-2xl border border-slate-200 shadow-sm p-2.5 space-y-2"'), "3. respiros do cartão menores (p-2.5, space-y-2)");
ok(barra.includes("Opções {menu ?") && barra.includes("Iniciar venda") && barra.includes("Reservar"), "3. textos e funções da barra intactos");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
