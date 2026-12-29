// Testes da conversão de coordenadas do mapa GIRADO (29/12/2026).
// Rodar: ./node_modules/.bin/tsx src/lib/rotacaoMapa.test.ts
//
// Trava a geometria que faz toque, arrasto e pinça acertarem a
// bolinha certa com a tela cheia girada 90° por CSS:
// · sem giro, a conversão é a de sempre (identidade menos a origem);
// · com giro, os cantos e o centro do espaço local caem nos cantos
//   certos da caixa girada (a caixa envolvente que o navegador
//   devolve em getBoundingClientRect);
// · um arrasto na direção que o olho vê como "pra direita" na vista
//   deitada anda no eixo certo do espaço local — é o que faz o mapa
//   acompanhar o dedo em vez de fugir pro lado trocado.
import { pontoDaVisao, tamanhoDaVisao, type CaixaTela } from "./rotacaoMapa";

let falhas = 0;
function ok(cond: boolean, nome: string) {
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome}`); }
}
const perto = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// Aparelho em retrato 390×844; a camada girada ocupa a tela toda e o
// elemento do mapa, no espaço local, mede 844×390 (deitado).
const caixa: CaixaTela = { esq: 0, topo: 0, largura: 390, altura: 844 }; // caixa girada (envolvente)
const LW = 844, LH = 390;

// ── Sem giro: identidade de sempre ──────────────────────────────
{
  const t = tamanhoDaVisao(false, caixa, LW, LH);
  ok(t.w === 390 && t.h === 844, "sem giro: tamanho é o da caixa");
  const p = pontoDaVisao(false, caixa, LH, 100, 200);
  ok(p.x === 100 && p.y === 200, "sem giro: ponto é client menos a origem");
  const q = pontoDaVisao(false, { esq: 30, topo: 50, largura: 300, altura: 500 }, LH, 130, 250);
  ok(q.x === 100 && q.y === 200, "sem giro: respeita a origem deslocada");
}

// ── Com giro: tamanho é o LOCAL (deitado), não o da caixa ───────
{
  const t = tamanhoDaVisao(true, caixa, LW, LH);
  ok(t.w === LW && t.h === LH, "girado: tamanho é o local (844×390), não o da caixa girada");
}

// ── Com giro: os cantos do espaço local ─────────────────────────
// local (0,0) = canto superior DIREITO da caixa girada.
ok((() => { const p = pontoDaVisao(true, caixa, LH, 390, 0); return perto(p.x, 0) && perto(p.y, 0); })(), "girado: canto superior direito da tela = local (0,0)");
// local (L,A) = canto inferior ESQUERDO da caixa girada.
ok((() => { const p = pontoDaVisao(true, caixa, LH, 0, 844); return perto(p.x, LW) && perto(p.y, LH); })(), "girado: canto inferior esquerdo da tela = local (L,A)");
// local (L,0) = canto inferior direito; local (0,A) = superior esquerdo.
ok((() => { const p = pontoDaVisao(true, caixa, LH, 390, 844); return perto(p.x, LW) && perto(p.y, 0); })(), "girado: canto inferior direito da tela = local (L,0)");
ok((() => { const p = pontoDaVisao(true, caixa, LH, 0, 0); return perto(p.x, 0) && perto(p.y, LH); })(), "girado: canto superior esquerdo da tela = local (0,A)");
// O centro é o centro nos dois espaços.
ok((() => { const p = pontoDaVisao(true, caixa, LH, 195, 422); return perto(p.x, LW / 2) && perto(p.y, LH / 2); })(), "girado: o centro da tela é o centro do mapa");
// Com a camada deslocada (margem), a origem acompanha.
ok((() => { const c: CaixaTela = { esq: 10, topo: 20, largura: 390, altura: 844 }; const p = pontoDaVisao(true, c, LH, 400, 20); return perto(p.x, 0) && perto(p.y, 0); })(), "girado: respeita a origem deslocada da caixa");

// ── Arrasto: o mapa acompanha o dedo na vista deitada ───────────
// Na vista deitada, "pra direita" do olho é a direção da tela pra
// BAIXO (clientY cresce); no espaço local isso é +x. E "pra baixo"
// do olho é a direção da tela pra ESQUERDA (clientX diminui); no
// espaço local isso é +y. Se estas contas trocassem, o arrasto
// andaria de lado/ao contrário sob a rotação.
{
  const a = pontoDaVisao(true, caixa, LH, 200, 400);
  const direita = pontoDaVisao(true, caixa, LH, 200, 460); // dedo desceu 60px na tela = "direita" na vista
  ok(perto(direita.x - a.x, 60) && perto(direita.y - a.y, 0), "arrasto: 'direita' na vista deitada = +60 no x local, 0 no y");
  const baixo = pontoDaVisao(true, caixa, LH, 140, 400); // dedo foi 60px pra esquerda na tela = "baixo" na vista
  ok(perto(baixo.x - a.x, 0) && perto(baixo.y - a.y, 60), "arrasto: 'baixo' na vista deitada = +60 no y local, 0 no x");
}

// ── Pinça: distância entre dois dedos não muda com a rotação ────
{
  const a1 = pontoDaVisao(true, caixa, LH, 100, 300), b1 = pontoDaVisao(true, caixa, LH, 300, 500);
  const dTela = Math.hypot(300 - 100, 500 - 300);
  const dLocal = Math.hypot(b1.x - a1.x, b1.y - a1.y);
  ok(perto(dTela, dLocal), "pinça: a distância entre os dedos é a mesma nos dois espaços");
  // E o meio dos dedos convertido é o meio dos pontos convertidos.
  const mTela = pontoDaVisao(true, caixa, LH, 200, 400);
  ok(perto(mTela.x, (a1.x + b1.x) / 2) && perto(mTela.y, (a1.y + b1.y) / 2), "pinça: o meio dos dedos converte pro meio local (âncora do zoom)");
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
