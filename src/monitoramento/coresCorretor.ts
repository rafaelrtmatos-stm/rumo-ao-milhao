// Uma cor por corretor no mapa (pedido do Rafael, 25/12/2026). Azul e
// vermelho ficam de fora: já querem dizer livre e vendido.
export const PALETA_CORRETOR = [
  "#ffc400", "#0b0b0c", "#ff4fb0", "#7a3e12", "#8b2be2", "#ff8a1f", "#0f5f52", "#d8b4fe",
  "#a3e635", "#67e8f9", "#9f1239", "#2dd4bf", "#fda4af", "#4d7c0f", "#c084fc", "#fde68a",
];

/** Cinza é só dele: "a minha é cinza" (26/12/2026). */
export const COR_DO_DONO = "#6b7280";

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
