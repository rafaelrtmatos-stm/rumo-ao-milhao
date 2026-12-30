// Lista de empreendimentos em ordem alfabética (pedido do Rafael, 30/12/2026).
// Só para MOSTRAR: devolve uma cópia, a lista original não muda de ordem.
import { emOrdem } from "./mapaLimpo";
export const porNome = <T extends { nome?: string | null }>(lista: readonly T[]): T[] =>
  [...lista].sort((a, b) => emOrdem(String(a.nome || "").trim(), String(b.nome || "").trim()));
