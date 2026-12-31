// ─────────────────────────────────────────────────────────────────────────────
// Teste do BUG DO PULO NO RESERVAR PELO MONITORAMENTO (relato do
// Rafael, 28/12/2026 21:34): "ao reservar lote pelo Monitoramento,
// o clique não se comporta igual ao clique de Iniciar venda —
// quando ele clica pra reservar, às vezes a página volta pro meio.
// No Iniciar venda o clique fica no lugar."
//
// A CAUSA (provada numericamente na seção 1, com as fórmulas do
// próprio MapaToque): na tela cheia, o contêiner do mapa é flex-1 e
// os blocos do fluxo (barra da seleção → cartão de confirmação →
// aviso) ocupavam espaço NO LAYOUT da camada, embaixo do mapa. A
// cada passo do Reservar o mapa ENCOLHIA/CRESCIA, e a cada repintada
// no tamanho novo (pintar/enquadrar) a janela visível se movia — a
// vista "voltava pro meio". No Ver Mapa a barra do Iniciar venda
// FLUTUA sobre o mapa (App.tsx: "se ela ocupasse espaço no layout,
// o mapa encolheria a cada seleção e as bolinhas sairiam do
// lugar"), por isso lá o clique fica no lugar.
//
// A CORREÇÃO: no MapaCorretor, os blocos do fluxo (blocosReserva)
// flutuam sobre o rodapé do mapa, dentro do contêiner do mapa —
// nunca ocupam layout, na tela cheia nem fora dela. O mapa não
// muda de tamanho e a página não muda de altura durante o fluxo.
//
// Rodar: ./node_modules/.bin/tsx src/monitoramento/reservarSemPulo.test.ts
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const aqui = dirname(fileURLToPath(import.meta.url));
const central = readFileSync(join(aqui, "CentralMonitoramento.tsx"), "utf8");
const mapaToque = readFileSync(join(aqui, "MapaToque.tsx"), "utf8");

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}
function entre(texto: string, a: string, b?: string): string {
  const i = texto.indexOf(a);
  if (i < 0) return "";
  const j = b ? texto.indexOf(b, i + a.length) : texto.length;
  return texto.slice(i, j < 0 ? texto.length : j);
}
const contar = (texto: string, trecho: string) => texto.split(trecho).length - 1;

// ── 1) O mecanismo, com os números do mapa real dele ────────────
// Espelho fiel das fórmulas de enquadrar() e pintar() do
// MapaToque.tsx (conferido na seção 3): a vista é um viewBox
// (x, y, w, h); pintar() segura x/y dentro das bordas conforme o
// tamanho ATUAL do contêiner. Se o contêiner muda de altura, a
// janela visível (e o centro dela no mapa) muda junto — o pulo.
const ALTURA_PAES = (1000 * 1650) / 6621; // mapa 6621×1650 → ≈249,2
type Vista = { e: number; x: number; y: number };
function enquadrar(cw: number, ch: number): Vista {
  const a = 20, b = 980, p = ALTURA_PAES * 0.05, q = ALTURA_PAES * 0.95; // pontos de 2%–98% × 5%–95%
  const s: Vista = { e: 0, x: 0, y: 0 };
  s.e = Math.max(cw / (b - a + 40), Math.min(ch / (q - p + 30), (3.2 * cw) / 1000));
  s.x = (b - a) * s.e > cw ? a - 12 : (a + b) / 2 - cw / s.e / 2;
  s.y = (p + q) / 2 - ch / s.e / 2;
  return s;
}
function pintar(s: Vista, cw: number, ch: number): Vista {
  const w = cw / s.e, h = ch / s.e;
  return { e: s.e, x: Math.min(1000 - w / 2, Math.max(-w / 2, s.x)), y: Math.min(ALTURA_PAES - h / 2, Math.max(-h / 2, s.y)) };
}
const centro = (s: Vista, cw: number, ch: number) => ({ cx: s.x + cw / s.e / 2, cy: s.y + ch / s.e / 2 });

// Tela cheia em paisagem (iPhone): 844×390. A barra/cartão em fluxo
// tomava ≈150px da coluna flex — o mapa ia de 390 pra ≈240 e voltava.
const W = 844, H_CHEIA = 390, H_COM_BARRA = 240;
const v0 = enquadrar(W, H_CHEIA);
const c0 = centro(v0, W, H_CHEIA);
const vBarra = pintar({ ...v0 }, W, H_COM_BARRA);
const cBarra = centro(vBarra, W, H_COM_BARRA);
ok(Math.abs(cBarra.cy - c0.cy) > 30, `1. ANTES: com a barra em fluxo, o centro da vista salta ${(cBarra.cy - c0.cy).toFixed(1)} unidades do mapa (o "volta pro meio")`);
const vVolta = pintar({ ...vBarra }, W, H_CHEIA);
const cVolta = centro(vVolta, W, H_CHEIA);
ok(Math.abs(cVolta.cy - cBarra.cy) > 30, "1. ANTES: ao sumir o bloco no fim do fluxo, a vista salta de novo, no sentido contrário");
// Arrastado pra baixo até o limite: o clamp arrasta a vista junto.
const vArrastada: Vista = { ...v0, y: ALTURA_PAES - H_COM_BARRA / v0.e / 2 }; // encostada no limite com a altura menor
const vArrastadaDepois = pintar({ ...vArrastada }, W, H_CHEIA);
ok(Math.abs(vArrastadaDepois.y - vArrastada.y) > 30, "1. ANTES: arrastado pro canto, o clamp do pintar() arrasta a vista quando a altura muda");
// DEPOIS (a correção): os blocos flutuam — a altura do contêiner é
// a MESMA em todos os passos do fluxo, então pintar() não move nada.
let vDepois = enquadrar(W, H_CHEIA);
for (let passo = 0; passo < 4; passo++) vDepois = pintar({ ...vDepois }, W, H_CHEIA); // barra → cartão → some → aviso
const cDepois = centro(vDepois, W, H_CHEIA);
ok(vDepois.x === v0.x && vDepois.y === v0.y && cDepois.cx === c0.cx && cDepois.cy === c0.cy, "1. DEPOIS: com os blocos flutuando (altura constante), a vista fica EXATAMENTE onde estava em todos os passos do fluxo");

// ── 2) A estrutura da correção no MapaCorretor ───────────────────
const mapa = entre(central, "function MapaCorretor", "/** Diz quem vendeu");
ok(mapa.length > 0, "2. a função MapaCorretor foi encontrada");
const pilha = entre(mapa, "const avisosDoMapa", "const temBlocosReserva");
ok(pilha.includes("<PainelSelecaoLotes"), "2. a barra da seleção está na pilha flutuante");
ok(pilha.includes("Reservar estes lotes?") && pilha.includes("Confirmar reserva"), "2. o cartão de confirmação da reserva está na pilha flutuante");
ok(pilha.includes("avisoReserva &&") && pilha.includes("postPendente &&"), "2. o aviso de sucesso e o cartão de falha do post estão na pilha flutuante");
ok(pilha.includes("onReservar={d.admin && onMarcarStatusLotes && onPostarReserva ? pedirReservaSel : undefined}"), "2. o botão Reservar segue na barra, com o fluxo de sempre");
ok(pilha.includes("onIniciarVenda={iniciarVendaSel}"), "2. o Iniciar venda segue na mesma barra, intocado");
const conteinerMapa = entre(mapa, '<div className={`relative overflow-hidden', '{fx && <p className="mt-2 text-xs text-slate-500">');
ok(conteinerMapa.includes("{avisosDoMapa}") && conteinerMapa.includes("{!editando && blocoSelecao}"), "2. a pilha é renderizada DENTRO do contêiner do mapa");
ok(conteinerMapa.includes("absolute inset-x-2 bottom-2") && conteinerMapa.includes("pointer-events-none"), "2. a pilha flutua sobre o rodapé do mapa e o toque atravessa fora dos cartões");
ok(contar(mapa, "{avisosDoMapa}") === 1, "2. a pilha é renderizada UMA vez só (nenhuma cópia em fluxo sobrou embaixo do mapa)");
ok(contar(mapa, "<PainelSelecaoLotes") === 1 && contar(mapa, "Reservar estes lotes?") === 1, "2. barra e cartão de confirmação existem uma vez só na tela");
const depoisDoMapa = entre(mapa, '{fx && <p className="mt-2 text-xs text-slate-500">', "</Cartao>");
ok(!depoisDoMapa.includes("avisoReserva &&") && !depoisDoMapa.includes("postPendente &&") && !depoisDoMapa.includes("itensSel.length > 0"), "2. embaixo do mapa (em fluxo) não restou nenhum bloco do fluxo — nada muda a altura da página");
ok(pilha.includes("pointer-events-auto"), "2. os cartões da pilha recebem o toque (pointer-events-auto)");

// ── 3) As fórmulas espelhadas são as do MapaToque mesmo ─────────
ok(mapaToque.includes("s.x = Math.min(1000 - w / 2, Math.max(-w / 2, s.x));") && mapaToque.includes("s.y = Math.min(altura - h / 2, Math.max(-h / 2, s.y));"), "3. o clamp espelhado na seção 1 é o do pintar() do MapaToque");
ok(mapaToque.includes("const ro = new ResizeObserver(() => (v.current.pronto ? pintar() : enquadrar()));"), "3. é o ResizeObserver que repinta a vista quando o contêiner muda de tamanho (o gatilho do pulo)");

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
