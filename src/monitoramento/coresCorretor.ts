// Uma cor por corretor no mapa (pedido do Rafael, 25/12/2026). Azul e
// vermelho ficam de fora: já querem dizer livre e vendido.
export const PALETA_CORRETOR = [
  "#ffc400", "#0b0b0c", "#ff4fb0", "#7a3e12", "#8b2be2", "#ff8a1f", "#0f5f52", "#d8b4fe",
  "#a3e635", "#67e8f9", "#9f1239", "#2dd4bf", "#fda4af", "#4d7c0f", "#c084fc", "#fde68a",
];

/** Cinza é só dele: "a minha é cinza" (26/12/2026). */
export const COR_DO_DONO = "#6b7280";

/** Cor de EXIBIÇÃO do dono: na tela a cor dele é PRETA (decisão dele
 *  de 27/12/2026 — "a minha cor, que seria preta"); o cinza de
 *  COR_DO_DONO é só a CHAVE de identidade dele na configuração.
 *  É o mesmo valor do PRETO de centralTela.ts (mapa principal). */
export const COR_EXIBICAO_DONO = "#111827";

/** Cor de exibição de um corretor a partir da cor guardada na
 *  configuração: a do dono vira PRETO; as demais ficam como estão. */
export function corDeExibicaoDoCorretor(cor: string | null | undefined): string | null {
  if (!cor) return null;
  return cor.toLowerCase() === COR_DO_DONO.toLowerCase() ? COR_EXIBICAO_DONO : cor;
}

/** Cor de cada corretor: a escolhida na Configuração manda; as outras
 *  saem da paleta, na ordem da lista, sem repetir enquanto der. */
export function coresDosCorretores(chaves: string[], escolhidas: Record<string, string> = {}): Record<string, string> {
  const saida: Record<string, string> = {};
  const usadas = new Set<string>();
  for (const k of chaves) {
    if (/^#[0-9a-f]{6}$/i.test(escolhidas[k] || "")) {
      saida[k] = escolhidas[k];
      usadas.add(escolhidas[k].toLowerCase());
    }
  }
  let i = 0;
  for (const k of chaves) {
    if (saida[k]) continue;
    const livre = PALETA_CORRETOR.find((c) => !usadas.has(c.toLowerCase()));
    saida[k] = livre || PALETA_CORRETOR[i++ % PALETA_CORRETOR.length];
    usadas.add(saida[k].toLowerCase());
  }
  return saida;
}
