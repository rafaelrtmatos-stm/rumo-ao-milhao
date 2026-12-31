// Contas do painel da seleção (31/12/2026). Sem tela, para dar pra testar.
import type { TipoPonto } from "./centralTela";
export interface ContaSelecao { vendidos: number; contando: number; vencidas: number; livres: number }

export function contarSelecao(tipos: (TipoPonto | undefined)[]): ContaSelecao {
  const c: ContaSelecao = { vendidos: 0, contando: 0, vencidas: 0, livres: 0 };
  for (const t of tipos) {
    if (t === "vendido" || t === "possivel" || t === "semCorretor") c.vendidos++;
    else if (t === "contando" || t === "reservado") c.contando++;
    else if (t === "vencida") c.vencidas++;
    else c.livres++;
  }
  return c;
}
const um = (n: number, s: string, p: string) => (n ? [`${n} ${n === 1 ? s : p}`] : []);
export const resumoDaSelecao = (c: ContaSelecao) =>
  [...um(c.vendidos, "vendido", "vendidos"), ...um(c.contando, "reservado", "reservados"), ...um(c.vencidas, "reserva vencida", "reservas vencidas"), ...um(c.livres, "livre", "livres")].join(", ");

/** O que muda de verdade antes de marcar vários lotes. Vazio = pode ir direto. */
export function avisosDaMudanca(c: ContaSelecao, para: string): string[] {
  const vai = (n: number) => (para === "disponivel" ? (n === 1 ? "vai voltar a ficar livre" : "vão voltar a ficar livres") : n === 1 ? "vai virar reservado" : "vão virar reservados");
  if (para !== "disponivel" && para !== "reservado") return [];
  const a = c.vendidos ? [`${c.vendidos} ${c.vendidos === 1 ? "está vendido" : "estão vendidos"} e ${vai(c.vendidos)}.`] : [];
  if (para === "disponivel" && c.contando) a.push(`${c.contando} ${c.contando === 1 ? "está reservado" : "estão reservados"} e ${vai(c.contando)}.`);
  if (a.length && c.vencidas) a.push(`${c.vencidas} ${c.vencidas === 1 ? "está" : "estão"} com reserva vencida.`);
  return a;
}
/** Os lotes que cabem em uma linha do celular; o resto vira "+6". */
export function chipsDaLinha<T>(itens: T[], umaQuadra: boolean): { mostra: T[]; resto: number } {
  const cabe = umaQuadra ? 4 : 3;
  return itens.length <= cabe ? { mostra: itens, resto: 0 } : { mostra: itens.slice(0, cabe - (umaQuadra ? 0 : 1)), resto: itens.length - (umaQuadra ? cabe : cabe - 1) };
}
