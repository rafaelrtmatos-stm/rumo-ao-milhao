// ============================================================
// QUANDO O MAPA ATUALIZA (pedido do Rafael, 01/01/2027).
//
// O PDF que chega no grupo não é mais baixado nem guardado: fica no
// WhatsApp. Cada mapa tem a sua escolha — só quando ele toca, em
// horários, ou automático a cada PDF novo. Aqui ficam as regras puras;
// a busca no WhatsApp e as rotas moram em monitoramentoWebhook.ts, e
// quem olha o relógio é o banco (supabase/agenda_mapas.sql).
// ============================================================
import { nomeDescartadoComoMapa } from "./mapaBolinhas.js";
import { encontrarEmpreendimento } from "./cadastroMapaPontos.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";

export const CHAVE_ATUALIZACAO_MAPAS = "monitorAtualizacaoMapas";

export interface AtualizacaoMapa {
  modo: "manual" | "horas" | "auto";
  /** "HH:MM", hora de Santarém. */
  horas: string[];
  /** 0 = segunda … 6 = domingo. */
  dias: number[];
  /** Automática ligada só até esta hora; null = até ele desligar. */
  ate: string | null;
}
export const ATUALIZACAO_PADRAO: AtualizacaoMapa = { modo: "manual", horas: ["08:00", "12:00", "20:00"], dias: [0, 1, 2, 3, 4], ate: null };

export function normalizarAtualizacao(b: any): AtualizacaoMapa {
  const horas = [...new Set((Array.isArray(b?.horas) ? b.horas : []).filter((h: unknown): h is string => typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))].sort().slice(0, 3) as string[];
  const dias = [...new Set((Array.isArray(b?.dias) ? b.dias : ATUALIZACAO_PADRAO.dias).filter((d: unknown) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort() as number[];
  const ate = typeof b?.ate === "string" && Number.isFinite(Date.parse(b.ate)) ? new Date(b.ate).toISOString() : null;
  const modo = b?.modo === "horas" || b?.modo === "auto" ? b.modo : "manual";
  return { modo, horas: horas.length ? horas : [...ATUALIZACAO_PADRAO.horas], dias, ate: modo === "auto" ? ate : null };
}
export function normalizarAtualizacoes(b: any): Record<string, AtualizacaoMapa> {
  const r: Record<string, AtualizacaoMapa> = {};
  if (b && typeof b === "object" && !Array.isArray(b)) for (const [id, c] of Object.entries(b)) r[id] = normalizarAtualizacao(c);
  return r;
}

/** Dia da semana em Santarém (UTC-3 o ano todo): 0 = segunda. */
export const diaEmSantarem = (agora: Date) => (new Date(agora.getTime() - 3 * 3600_000).getUTCDay() + 6) % 7;

/** A automática vale agora para este mapa? */
export function automaticaLigada(c: AtualizacaoMapa | undefined, agora: Date): boolean {
  return !!c && c.modo === "auto" && c.dias.includes(diaEmSantarem(agora)) && (!c.ate || Date.parse(c.ate) > agora.getTime());
}

export interface DocMapa {
  id: string;
  recebida_em: string;
  apagada?: boolean;
  arquivo: string;
  emp: string;
  lido: boolean;
  erro?: string;
  salvo?: boolean;
  /** Linha criada para a etapa, a partir do PDF do grupo. */
  origem?: string;
}
type LinhaEmp = { id: string; data: any };

/** "PAES DE CARVALHO 3ª ETAPA" → "PAES DE CARVALHO". */
const semEtapa = (nome: string) => normalizarTexto(nome).replace(/\s+\d+\s*[ªº°A]?\s*ETAPA$/, "");

/** O PDF é deste mapa ("direto") ou do empreendimento inteiro, que traz
 *  as etapas juntas ("familia")? */
export function pdfServeAoMapa(docEmp: string, emp: LinhaEmp, linhas: LinhaEmp[]): "direto" | "familia" | null {
  if (!docEmp) return null;
  if (encontrarEmpreendimento(linhas, docEmp)?.id === emp.id) return "direto";
  const nome = normalizarTexto(emp.data?.nome || ""), alvo = normalizarTexto(docEmp);
  if (alvo === nome) return "direto";
  const base = semEtapa(nome);
  return base !== nome && alvo === base ? "familia" : null;
}

/** Id da linha da etapa: um por PDF do grupo, sem repetir. */
export const idDaEtapa = (empId: string, docId: string) => `etapa-${empId}-${docId.slice(docId.indexOf(":") + 1)}`;

/** O PDF mais novo que serve a este mapa e se ele já foi lido. */
export function escolherPdfDoMapa(docs: DocMapa[], emp: LinhaEmp, linhas: LinhaEmp[], ignorarTabelaPreco = true): { doc: DocMapa; familia: boolean; lido: boolean; erro: string } | null {
  let melhor: { doc: DocMapa; familia: boolean } | null = null;
  const cache = new Map<string, "direto" | "familia" | null>();
  for (const doc of docs) {
    if (doc.apagada || doc.origem || !doc.arquivo || nomeDescartadoComoMapa(doc.arquivo, ignorarTabelaPreco)) continue;
    if (!cache.has(doc.emp)) cache.set(doc.emp, pdfServeAoMapa(doc.emp, emp, linhas));
    const serve = cache.get(doc.emp);
    if (serve && (!melhor || new Date(doc.recebida_em) > new Date(melhor.doc.recebida_em))) melhor = { doc, familia: serve === "familia" };
  }
  if (!melhor) return null;
  const leitura = melhor.familia ? docs.find((d) => d.id.endsWith(`:${idDaEtapa(emp.id, melhor!.doc.id)}`)) : melhor.doc;
  return { ...melhor, lido: !!leitura?.lido, erro: leitura?.erro || "" };
}
