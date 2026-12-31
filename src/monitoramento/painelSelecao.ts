// Contas do painel da seleção (31/12/2026). Sem tela, para dar pra testar.
import type { TipoPonto } from "./centralTela";
import { corNoLink, situacaoDoLote, type ConfigMapaReservas, type TipoReserva } from "../../server/mapaReservas";
import type { BloqueioReserva } from "../lib/selecaoLotes";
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

// ── O lote no painel, igual no Mapa por corretor e em Empreendimentos ──
export const NOME_TIPO: Record<TipoReserva, string> = { cliente: "Já tem cliente", vender: "Para vender" };
export interface DadosDoLote {
  info: string;
  /** Segunda linha, em destaque: "Fica livre hoje às 18:40, se não confirmar". */
  aviso: string;
  /** Possível venda: avisa, e quem decide é ele. */
  alerta: string;
  link: { cor: "azul" | "preto" | "vermelho"; texto: string } | null;
  /** Reserva dele: dá para trocar o tipo e cancelar. */
  minha: TipoReserva | null;
  /** Reserva de outro correndo: nada mexe, só o administrador cancela. */
  deOutro: { nome: string } | null;
}
const TEXTO_LINK = { azul: "No link: azul, o cliente pode reservar", preto: "No link: preto, o cliente não toca", vermelho: "No link: vermelho, o cliente não toca" };

/** "hoje às 18:40", "amanhã às 09:30", "02/01 às 09:30" (hora de Santarém). */
export function quandoLibera(iso: string, agoraMs: number): string {
  const f = (t: number) => new Date(t - 3 * 3600_000).toISOString();
  const x = f(Date.parse(iso)), dia = x.slice(0, 10);
  const nome = dia === f(agoraMs).slice(0, 10) ? "hoje" : dia === f(agoraMs + 864e5).slice(0, 10) ? "amanhã" : `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  return `${nome} às ${x.slice(11, 16)}`;
}
/** `cfg` só vem quando o mapa tem link ligado no Automático: sem isso, a
 *  linha do link não aparece (seria palpite). */
export function dadosDoLote(ponto: any, o: { vendido?: string | null; possivel?: string | null; cfg?: ConfigMapaReservas | null; prazoHoras?: number; agoraMs: number }): DadosDoLote {
  const s = situacaoDoLote(ponto, o.agoraMs, o.prazoHoras || 24);
  const vendido = o.vendido != null || s.classe === "vendido";
  const cor = o.cfg ? (vendido ? "vermelho" : corNoLink(s.classe, o.cfg)) : null;
  const base: DadosDoLote = { info: "", aviso: "", alerta: "", link: cor && { cor, texto: TEXTO_LINK[cor] }, minha: null, deOutro: null };
  if (o.possivel != null) return { ...base, info: o.possivel ? `Possível venda de ${o.possivel}` : "Possível venda", alerta: "O mapa da equipe veio vermelho neste lote, mas a venda não está confirmada. Se for seu, você pode reservar." };
  if (vendido) return { ...base, info: o.vendido ? o.vendido.charAt(0).toUpperCase() + o.vendido.slice(1) : "Vendido" };
  if (s.classe === "livre") return { ...base, info: s.venceu ? `Livre · A reserva${s.venceu.corretor ? ` de ${s.venceu.corretor}` : ""} venceu` : "Livre" };
  if (s.classe === "outro") return { ...base, info: s.dono ? `Reservado por ${s.dono}` : "Reservado, sem corretor", aviso: s.venceEm ? `Fica livre ${quandoLibera(s.venceEm, o.agoraMs)}, se não confirmar` : "", deOutro: { nome: (s.dono || "").split(" ")[0] } };
  const minha: TipoReserva = s.classe === "dele" ? "vender" : "cliente";
  return { ...base, info: s.doSite ? "Um cliente reservou pelo link" : `Reservado por você · ${NOME_TIPO[minha]}`, minha };
}
/** Quem entra no Reservar. Possível venda não barra: a decisão é dele. */
export function bloqueioDoReservar(ponto: any, o: { vendido: boolean; possivel: boolean; agoraMs: number }): BloqueioReserva | null {
  if (o.possivel) return null;
  if (o.vendido) return "vendido";
  const c = situacaoDoLote(ponto, o.agoraMs).classe;
  return c === "vendido" ? "vendido" : c === "outro" ? "reserva_outro" : c === "livre" ? null : "ja_dele";
}
/** Nome que vai para a bolinha: o dele é sempre o mesmo, que o link conhece. */
export const nomeNaBolinha = (c: { nome: string; dono?: boolean } | undefined) => (c?.dono ? "Rafael Tavares" : c?.nome || "");
