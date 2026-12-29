// Testes do ENQUADRAMENTO DA SELEÇÃO (pedido do Rafael, 29/12/2026
// 13:21): ao selecionar, a vista do mapa se ajusta pra seleção
// caber na ÁREA LIVRE (a parte que o cartão flutuante não cobre).
// Rodar: ./node_modules/.bin/tsx src/lib/enquadrarSelecao.test.ts
//
// Cenário-base (o aparelho dele): mapa de 390×270px, cartão da
// seleção cobrindo 150px da base → área livre de 390×120px; mundo
// de 1000×250 unidades (proporção do mapa do Paes, 6621×1650).
import { vistaParaSelecao, LIMITE_PAN_SEM_ZOOM, type VistaMapa } from "./enquadrarSelecao";

let falhas = 0;
function ok(cond: boolean, nome: string, extra = "") {
  console.log((cond ? "✓ " : "✗ FALHOU: ") + nome + (extra ? " — " + extra : ""));
  if (!cond) falhas++;
}
const BASE = { telaW: 390, telaH: 270, reservaBaixo: 150, mundoW: 1000, mundoH: 250 };
const LIVRE = { w: 390, h: 120, margem: 14 };
/** A caixa cai inteira na área livre na vista dada? */
function naAreaLivre(v: VistaMapa, caixa: { x0: number; y0: number; x1: number; y1: number }) {
  const sx0 = (caixa.x0 - v.x) * v.e, sy0 = (caixa.y0 - v.y) * v.e;
  const sx1 = (caixa.x1 - v.x) * v.e, sy1 = (caixa.y1 - v.y) * v.e;
  return sx0 >= LIVRE.margem - 1e-6 && sy0 >= LIVRE.margem - 1e-6 && sx1 <= LIVRE.w - LIVRE.margem + 1e-6 && sy1 <= LIVRE.h - LIVRE.margem + 1e-6;
}
const ponto = (x: number, y: number) => ({ x0: x, y0: y, x1: x, y1: y });

// ── A) Seleção FORA da vista → a vista ajusta e o lote entra na área livre ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = ponto(880, 190); // na tela atual: (1760, 380) — fora do mapa
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 1 });
  ok(!!alvo, "A. seleção fora da vista gera ajuste");
  ok(!!alvo && naAreaLivre(alvo, caixa), "A. o lote termina dentro da área livre", alvo ? JSON.stringify(alvo) : "");
  ok(!!alvo && alvo.e === 2, "A. 1 lote: só deslocou, zoom mantido");
}

// ── B) Seleção já visível na área livre → NÃO mexe ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = ponto(60, 30); // na tela: (120, 60) — dentro da área livre
  ok(vistaParaSelecao({ ...BASE, vista, caixa, n: 1 }) === null, "B. já visível na área livre: vista não se move");
}

// ── C) Visível no mapa, mas ATRÁS do cartão → ajusta (a queixa dele) ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = ponto(60, 100); // na tela: (120, 200) — no mapa, mas sob o cartão (livre vai até 120)
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 1 });
  ok(!!alvo, "C. lote atrás do cartão gera ajuste");
  ok(!!alvo && naAreaLivre(alvo, caixa), "C. o lote sobe pra área livre");
  ok(!!alvo && alvo.e === 2, "C. 1 lote: só deslocou, zoom mantido");
}

// ── D) 6+ lotes espalhados → afasta o zoom até o conjunto caber ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = { x0: 300, y0: 60, x1: 700, y1: 180 }; // 400×120 do mundo (algumas quadras)
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 8 });
  ok(!!alvo, "D. 8 lotes espalhados geram ajuste");
  ok(!!alvo && alvo.e < vista.e, "D. o zoom afastou", alvo ? `e=${alvo.e.toFixed(3)}` : "");
  ok(!!alvo && naAreaLivre(alvo, caixa), "D. o conjunto inteiro cabe na área livre");
}

// ── D2) Espalhamento extremo (quase o mapa todo): afasta e ancora
// no topo da área livre — o resto é o limite da trava de borda do
// pintar() (ver o comentário na lib); em TELA CHEIA o mesmo
// conjunto cabe inteiro. ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = { x0: 100, y0: 20, x1: 900, y1: 230 }; // 800×210 do mundo
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 12 });
  ok(!!alvo && alvo.e < vista.e, "D2. 12 lotes pelo mapa todo: o zoom afastou");
  const sy0 = alvo ? (caixa.y0 - alvo.y) * alvo.e : -1;
  ok(sy0 >= LIVRE.margem - 1e-6 && sy0 <= LIVRE.h / 2, "D2. o topo do conjunto entra na área livre (máximo que a trava permite)", `sy0=${sy0.toFixed(1)}`);
  const alvoCheia = vistaParaSelecao({ vista, caixa, n: 12, telaW: 844, telaH: 390, reservaBaixo: 0, mundoW: 1000, mundoH: 250 });
  const cabeCheia = !!alvoCheia && (() => {
    const sx0 = (caixa.x0 - alvoCheia.x) * alvoCheia.e, sy0b = (caixa.y0 - alvoCheia.y) * alvoCheia.e;
    const sx1 = (caixa.x1 - alvoCheia.x) * alvoCheia.e, sy1 = (caixa.y1 - alvoCheia.y) * alvoCheia.e;
    return sx0 >= 14 - 0.5 && sy0b >= 14 - 0.5 && sx1 <= 844 - 14 + 0.5 && sy1 <= 390 - 14 + 0.5;
  })();
  ok(cabeCheia, "D2. em tela cheia (área livre = tela toda), o mesmo conjunto cabe inteiro");
}

// ── E) 6+ lotes JUNTOS, cabendo com pan → NÃO afasta à toa ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = { x0: 700, y0: 150, x1: 760, y1: 190 }; // cluster fora da vista
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 6 });
  ok(!!alvo && alvo.e === vista.e, "E. 6 lotes que cabem no zoom atual: só desloca (afastar é permissão, não obrigação)");
  ok(!!alvo && naAreaLivre(alvo, caixa), "E. o cluster entra na área livre");
}

// ── F) Até 5 lotes que NÃO cabem no zoom atual → afasta o necessário ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = { x0: 0, y0: 0, x1: 300, y1: 100 }; // 600×200px na tela > área livre
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: LIMITE_PAN_SEM_ZOOM });
  ok(!!alvo && alvo.e < vista.e, "F. 5 lotes grandes demais pro zoom atual: afasta");
  ok(!!alvo && naAreaLivre(alvo, caixa), "F. o conjunto cabe na área livre depois do afastamento");
}

// ── G) Trava do zoom mínimo (a dos gestos: vista ≤ 1400 un de largura) ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = { x0: 0, y0: 0, x1: 1000, y1: 250 }; // o mapa inteiro
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 40, reservaBaixo: 230 });
  ok(!!alvo && Math.abs(alvo.e - 390 / 1400) < 1e-9, "G. o afastamento para na trava de zoom mínimo dos gestos", alvo ? `e=${alvo.e}` : "");
}

// ── H) Sem cartão (tela cheia): a área livre é a tela toda ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = ponto(60, 100); // (120, 200): atrás do cartão na tela normal…
  ok(vistaParaSelecao({ ...BASE, vista, caixa, n: 1, reservaBaixo: 0 }) === null, "H. sem reserva embaixo (tela cheia), o mesmo lote já está visível: não mexe");
}

// ── I) A vista alvo respeita as travas de borda do pintar() ──
{
  const vista = { e: 2, x: 0, y: 0 };
  const caixa = ponto(995, 245); // canto extremo do mundo
  const alvo = vistaParaSelecao({ ...BASE, vista, caixa, n: 1 });
  const w2 = alvo ? BASE.telaW / alvo.e : 0, h2 = alvo ? BASE.telaH / alvo.e : 0;
  ok(!!alvo && alvo.x >= -w2 / 2 - 1e-9 && alvo.x <= BASE.mundoW - w2 / 2 + 1e-9 && alvo.y >= -h2 / 2 - 1e-9 && alvo.y <= BASE.mundoH - h2 / 2 + 1e-9,
    "I. o alvo não passa de meia tela além das bordas do mundo");
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\nTUDO PASSOU");
process.exit(falhas ? 1 : 0);
