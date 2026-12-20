// ─────────────────────────────────────────────────────────────────────────────
// Paes de Carvalho — conversão entre os dois espaços de imagem do mapa.
//
// As coordenadas oficiais do cadastro (mapaPontos no Supabase) foram marcadas
// em % sobre a imagem webp do cadastro (6599×1599). A camada de TILES usada
// no detalhe de Empreendimentos e no Monitoramento vem de OUTRA renderização
// do mesmo mapa (13995×3375), com origem/escala ligeiramente diferentes:
// plotar o % cru do cadastro sobre os tiles desloca a bolinha (na quadra 17,
// −0,55…−0,72% da largura do mapa ≈ −26…−34% da largura do lote — a bolinha
// cai na borda do lote ou na rua).
//
// A conversão abaixo é a transformação afim medida lote a lote entre as duas
// imagens (208 lotes conferidos; resíduo típico de ~1px nos lotes regulares)
// — a MESMA que o site oficial aplica na página do Paes:
//   x_tiles = 1,009798·x_cadastro − 0,3470
//   y_tiles = 1,014043·y_cadastro − 0,5197
// Aplicar SOMENTE quando a camada exibida é a de tiles. Sobre a imagem webp
// do cadastro (motor antigo, aba Editar/Preços), o % cru é o correto.
// ─────────────────────────────────────────────────────────────────────────────

export const PAES_TILES_CONV = {
  ax: 1.009798,
  bx: -0.347,
  ay: 1.014043,
  by: -0.5197,
} as const;

export function paesCadastroParaTilesX(xPercent: number): number {
  return PAES_TILES_CONV.ax * xPercent + PAES_TILES_CONV.bx;
}

export function paesCadastroParaTilesY(yPercent: number): number {
  return PAES_TILES_CONV.ay * yPercent + PAES_TILES_CONV.by;
}

/** Nome (como aparece no Monitoramento) do único mapa exibido por tiles. */
export const PAES_NOME_TILES = "PAES DE CARVALHO";
