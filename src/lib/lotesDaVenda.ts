// ─────────────────────────────────────────────────────────────────────────────
// LOTES DA VENDA — campo principal + grupos de "lotes adicionais"
// (correção aprovada pelo Rafael, 29/12/2026).
//
// O formulário da Nova Venda tem DOIS canais de lote: o campo
// principal (Quadra/Lote) e os grupos de "Quadras/Lotes adicionais".
// Até esta correção, o salvamento lia SÓ o campo principal: o
// adicional aparecia na tela e no recibo, mas não virava registro
// nem bolinha. Caso real que expôs o buraco: a venda da Lilian
// (Q11, 29/12/2026) saiu com o valor de DOIS lotes e o registro de
// UM — o L16 gravou e virou; o L17, que estava no grupo adicional,
// ficou de fora.
//
// Aqui ficam as contas puras (sem React, sem gravação): quebrar os
// campos em pares {quadra, lote} e montar a lista COMPLETA da
// venda — principal primeiro, adicionais depois, na ordem dos
// grupos, sem repetir o mesmo lote duas vezes (o mesmo lote duas
// vezes no mesmo envio é sempre engano: a segunda gravação
// bateria na primeira). A gravação segue a de sempre: uma venda
// por lote (salvarTodosOsLotes no formulário → registrarVendaComLote
// no servidor vira a bolinha de cada registro).
//
// Rodar o teste: ./node_modules/.bin/tsx src/lib/lotesDaVenda.test.ts
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Quebra uma string de lotes em array de lotes individuais.
 * Suporta: "9,8" → ["9","8"], "9;8" → ["9","8"], "9 e 8" → ["9","8"]
 * NÃO expande intervalos — use normalizeLotsInput (App.tsx) para isso.
 */
export function parseLotesInput(input: string): string[] {
  return input
    .split(/[,;]|\se\s/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * A partir dos campos quadra e lote (que podem ser múltiplos),
 * retorna pares [{quadra, lote}] associando pela ordem quando ambos são múltiplos.
 * Se quadra for única, aplica a mesma quadra para todos os lotes.
 */
export function parseQuadrasLotesInput(quadraInput: string, loteInput: string): { quadra: string; lote: string }[] {
  const quadras = parseLotesInput(quadraInput);
  const lotes = parseLotesInput(loteInput);
  if (quadras.length === 0 || lotes.length === 0) return [];
  if (quadras.length === 1) {
    return lotes.map((lote) => ({ quadra: quadras[0], lote }));
  }
  // Associação por ordem (A,B com 9,8 → A/9, B/8)
  return lotes.map((lote, i) => ({ quadra: quadras[i] ?? quadras[quadras.length - 1], lote }));
}

/** Um grupo de "lotes adicionais" do formulário: a quadra dele e os
 *  lotes digitados nela ("3, 7"). É o mesmo formato que o Ver Mapa
 *  e o Monitoramento mandam no prefill (initialSaleData). */
export interface GrupoLotesAdicionais {
  quadra: string;
  lotes: string;
}

/**
 * A lista COMPLETA de lotes da venda: os pares do campo principal
 * + os pares de cada grupo adicional, na ordem (principal primeiro,
 * grupos na ordem em que estão no formulário). Grupo sem quadra ou
 * sem lote não gera par nenhum. Lote repetido (no principal e num
 * adicional, ou em dois grupos) entra UMA vez só — a primeira.
 */
export function montarParesDaVenda(
  quadraPrincipal: string,
  lotePrincipal: string,
  lotesAdicionais: GrupoLotesAdicionais[]
): { quadra: string; lote: string }[] {
  const pares: { quadra: string; lote: string }[] = [];
  const vistos = new Set<string>();
  const juntar = (novos: { quadra: string; lote: string }[]) => {
    for (const p of novos) {
      const chave = `${p.quadra.toUpperCase()}::${p.lote.toUpperCase()}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      pares.push(p);
    }
  };
  juntar(parseQuadrasLotesInput(quadraPrincipal || "", lotePrincipal || ""));
  for (const g of lotesAdicionais || []) {
    if (!g) continue;
    juntar(parseQuadrasLotesInput(String(g.quadra || ""), String(g.lotes || "")));
  }
  return pares;
}
