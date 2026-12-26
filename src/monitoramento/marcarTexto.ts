// Contas do Marcar lote na tela: situação de cada lote e texto que sai no
// grupo. Puro (testado em marcarTexto.test.ts).
import type { Bola } from "./MapaToque";

export interface GrupoMarcar {
  jid: string;
  nome: string;
  mapas: string[];
  pdf: Record<string, { mensagemId: string; arquivo: string; em: string; remetente: string }>;
}
export interface SituacaoMarcar { s: "contando" | "vencida" | "vendido"; corretor: string; jid: string; em: string; fim: string }
export interface ContextoMarcar {
  eu: { nome: string; jid: string };
  grupos: GrupoMarcar[];
  situacao: Record<string, Record<string, SituacaoMarcar>>;
  reservadosPorMim: Record<string, string[]>;
}
export interface Conferencia {
  k: string;
  tipo: "livre" | "meu" | "vencidaMinha" | "vencida" | "outro" | "vendido";
  titulo: string;
  detalhe: string;
  corretor: string;
  corTexto: string;
  bola: Bola;
}

const parte = (v: unknown) => String(v ?? "").trim().toUpperCase().replace(/^0+(?=\d)/, "");
export const chaveLoteMapa = (q: unknown, l: unknown) => `${parte(q)}-${parte(l)}`;

/** "Max igor | Corretor especializado" → "Max Igor". */
export function nomeDoCorretor(nome: string): string {
  const limpo = String(nome || "").replace(/\s*\|.*$/, "").replace(/\s*\bcorretora?\b.*$/i, "").trim() || String(nome || "");
  return limpo.split(/\s+/).map((p) => (/^[a-zà-ú]/.test(p) && !/^(d[aeo]s?|e)$/.test(p) ? p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1) : p)).join(" ");
}
export const nomeCurto = (nome: string) => String(nome || "").replace(/[^\p{L}\p{N} .&-]/gu, "").replace(/\s+/g, " ").trim();

/** "PAES DE CARVALHO 2ª ETAPA" → "Paes de Carvalho, 2ª etapa"; para a
 *  mensagem do grupo sai sem a etapa, como a equipe escreve. */
export function tituloMapa(nome: string, semEtapa = false): string {
  const bonito = (t: string) =>
    /[a-zà-ú]/.test(t) && !/^[A-ZÀ-Ú\s\d]+$/.test(t) ? t : t.toLocaleLowerCase("pt-BR").split(" ").map((p, i) => (i && /^(d[aeo]s?|e)$/.test(p) ? p : p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1))).join(" ");
  const m = String(nome || "").trim().match(/^(.*?)[\s,–-]*\(?(\d+)\s*[ªºaA]?\s*etapa\)?$/i);
  if (!m) return bonito(String(nome || "").trim());
  return semEtapa ? bonito(m[1]) : `${bonito(m[1])}, ${m[2]}ª etapa`;
}

export const quandoCurto = (iso: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Santarem", hourCycle: "h23" })
      .formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  );
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
};
const falta = (fim: string, agora: number) => {
  const min = Math.max(0, Math.floor((+new Date(fim) - agora) / 60000));
  return `Faltam ${Math.floor(min / 60)}h ${min % 60}min.`;
};

export function conferirLote(p: any, devId: string, ctx: ContextoMarcar, agora: number): Conferencia {
  const k = chaveLoteMapa(p?.quadra, p?.lote);
  const st = String(p?.status || "").toLowerCase();
  let s = ctx.situacao[devId]?.[k];
  // A tela aberta passa do prazo sem recarregar.
  if (s?.s === "contando" && +new Date(s.fim) <= agora) s = { ...s, s: "vencida" };
  const quem = s ? nomeDoCorretor(s.corretor) : "";
  const meu = !!s && !!ctx.eu.jid && s.jid === ctx.eu.jid;
  const base = { k, corretor: s?.corretor || "" };
  if (/vend|indisp|bloq/.test(st)) {
    return { ...base, tipo: "vendido", titulo: s ? `Vendido por ${quem}` : "Vendido", detalhe: s ? `Marcou ${quandoCurto(s.em)}.` : "", corTexto: "#b91c1c", bola: { cor: "#e02020" } };
  }
  if (s?.s === "contando") {
    return meu
      ? { ...base, tipo: "meu", titulo: "Reservado por você", detalhe: `${falta(s.fim, agora)} Não vai para o grupo, abre a Nova Venda.`, corTexto: "#1d4ed8", bola: { cor: "#ffc400", marca: "contando" } }
      : { ...base, tipo: "outro", titulo: `Reservado por ${quem}`, detalhe: `Marcou ${quandoCurto(s.em)}. ${falta(s.fim, agora)}`, corTexto: "#c2410c", bola: { cor: "#0b0b0c", marca: "contando" } };
  }
  const minhaNoMapa = (ctx.reservadosPorMim[devId] || []).includes(k);
  if (s?.s === "vencida" && !(minhaNoMapa && !meu)) {
    return meu
      ? { ...base, tipo: "vencidaMinha", titulo: "Sua reserva venceu", detalhe: `Venceu em ${quandoCurto(s.fim)}.`, corTexto: "#a16207", bola: { cor: "#ffc400", marca: "vencida" } }
      : { ...base, tipo: "vencida", titulo: `${quem} perdeu a reserva`, detalhe: `Venceu em ${quandoCurto(s.fim)}. Pode marcar.`, corTexto: "#a16207", bola: { cor: "#8b5a2b", marca: "vencida" } };
  }
  if (/reserv/.test(st)) {
    return minhaNoMapa
      ? { ...base, tipo: "meu", titulo: "Reservado por você", detalhe: "Não vai para o grupo, abre a Nova Venda.", corTexto: "#1d4ed8", bola: { cor: "#ffc400" } }
      : { ...base, tipo: "outro", corretor: "outra pessoa", titulo: "Reservado", detalhe: "O sistema não diz por quem.", corTexto: "#c2410c", bola: { cor: "#f59e0b" } };
  }
  return { ...base, tipo: "livre", titulo: "Livre", detalhe: "", corTexto: "#15803d", bola: { cor: "#1f5fe8" } };
}

const junta = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);

/** Uma mensagem por quadra, no formato que ele pediu. */
export function textosDaMarcacao<T extends { quadra: string; lote: string }>(itens: T[], empreendimento: string, tipo: "venda" | "marcacao", nome: string) {
  const q = new Map<string, T[]>();
  for (const i of itens) q.set(i.quadra, [...(q.get(i.quadra) || []), i]);
  const cmp = (a: string, b: string) => a.localeCompare(b, "pt", { numeric: true });
  return [...q.entries()].sort((a, b) => cmp(a[0], b[0])).map(([quadra, l]) => {
    const ordem = [...l].sort((a, b) => cmp(a.lote, b.lote));
    return { itens: ordem, texto: `Lote ${junta(ordem.map((i) => i.lote))}\nQuadra ${quadra}\n${empreendimento}\n${tipo === "venda" ? "Vendido" : "Reservado"}\n${nome}` };
  });
}
