// ============================================================
// AVISO DE MAPA QUE MUDOU (27/12/2026).
//
// Pedido do Rafael: avisar quando o mapa da equipe mudar. Desenho novo
// (lotes que saíram ou entraram) vai pro "Precisa de você", uma vez só;
// os vendidos novos de cada PDF ficam no histórico.
// ============================================================
import { juntaLotes, cmpLote, type PendenciaCentral } from "./monitoramentoCentral.js";

export interface MudancaMapa { de: number; para: number; sairam: string[]; entraram: string[] }

/** Puro: null quando o PDF tem os mesmos lotes do sistema. */
export function mudancaDoMapa(sistema: string[], pdf: string[]): MudancaMapa | null {
  const a = new Set(sistema), b = new Set(pdf);
  const sairam = [...a].filter((k) => !b.has(k)), entraram = [...b].filter((k) => !a.has(k));
  return sairam.length || entraram.length ? { de: a.size, para: b.size, sairam, entraram } : null;
}

/** "Q1, LT38 · Q2, LT59 e 60" */
export function lotesPorExtenso(chaves: string[]): string {
  const m = new Map<string, string[]>();
  for (const k of chaves) { const [q, l] = k.split("-"); m.set(q, [...(m.get(q) || []), l]); }
  return [...m.entries()].sort((x, y) => cmpLote(x[0], y[0])).map(([q, l]) => `Q${q}, LT${juntaLotes(l)}`).join(" · ");
}
const conta = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export interface PdfDoMapa {
  id: string; jid: string; em: string; emp: string; nome: string; erro: string;
  mudanca: MudancaMapa | null; novosLotes: string[] | null; novos: number;
}

/** `pdfs` do mais novo ao mais antigo. */
export function avisosDeMapa(pdfs: PdfDoMapa[], decisoes: Record<string, unknown>, adminHistorico = true) {
  const pendencias: PendenciaCentral[] = [], historico: any[] = [], vistos = new Set<string>();
  for (const p of pdfs) {
    const total = p.novosLotes?.length || p.novos || 0;
    if (total && adminHistorico) {
      historico.push({
        id: `novos:${p.id}`, r: "", em: p.em, por: "", lote: `novos:${p.id}`, mapa: p.nome, rotulo: "Mapa em PDF", fixo: true,
        titulo: `${conta(total, "novo vendido", "novos vendidos")}${p.novosLotes?.length ? `: ${lotesPorExtenso(p.novosLotes)}` : ""}`,
      });
    }
    // Só o PDF mais novo de cada mapa avisa do desenho.
    if (vistos.has(p.emp)) continue;
    vistos.add(p.emp);
    const naoLeu = /desenho deste mapa mudou|desenho do PDF está diferente|bolinhas e o sistema tem|não encaixam/i.test(p.erro);
    const m = p.mudanca;
    if (!m && !naoLeu) continue;
    // O mesmo desenho não avisa de novo a cada PDF.
    const id = m ? `mapa:${p.emp}:${[...m.sairam].sort().join(",")}|${[...m.entraram].sort().join(",")}` : `mapa:${p.id}`;
    if (decisoes[id]) continue;
    pendencias.push({
      id, ids: [id], t: "msg", mapa: p.nome, em: p.em, opcoes: [], soVer: true,
      titulo: m ? (m.de === m.para ? "O mapa mudou de lotes" : `O mapa mudou: tinha ${m.de} lotes, agora tem ${m.para}`) : "O desenho do mapa mudou e não consegui ler",
      detalhe: m
        ? [m.sairam.length && `Saíram: ${lotesPorExtenso(m.sairam)}`, m.entraram.length && `Entraram: ${lotesPorExtenso(m.entraram)}`].filter(Boolean).join(". ")
        : "As bolinhas não foram atualizadas por esse PDF",
      conversa: p.jid ? { jid: p.jid, mensagemId: p.id.slice(p.jid.length + 1) } : null,
    });
  }
  return { pendencias, historico };
}
