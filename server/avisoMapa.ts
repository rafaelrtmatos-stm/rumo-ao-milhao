// ============================================================
// AVISO DE MAPA QUE MUDOU (27/12/2026).
//
// Pedido do Rafael: avisar quando o mapa da equipe mudar. Desenho novo
// (lotes que saíram ou entraram) vai pro "Precisa de você", uma vez só;
// os vendidos novos de cada PDF ficam no histórico.
// ALERTA HONESTO (28/12/2026): falha de leitura e leitura parcial
// também avisam, com o MOTIVO REAL (o erro do leitor / os lotes que
// ficaram na Revisão) — nunca o chute "o desenho mudou".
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
  /** LEITURA PARCIAL (28/12/2026): chaves dos lotes que ficaram
   *  sem leitura segura neste PDF (Revisão), vindas de
   *  leituraServidor.parcial.incertosLeitura. */
  incertos?: string[] | null;
  /** Quadras em que a numeração parece trocada (30/12/2026). */
  numeracao?: string[] | null;
  /** Quadra que sumiu ou entrou neste desenho (31/12/2026). */
  desenho?: { sumiram: Array<{ quadra: string; lotes: number }>; novas: number; perto: string } | null;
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
    const m = p.mudanca;
    // ALERTA HONESTO (28/12/2026): nada de chutar "o desenho
    // mudou" — a fila diz o motivo REAL: a falha mostra o erro
    // que o leitor registrou, e a leitura parcial mostra quantas
    // bolinhas não encaixaram e quais lotes ficaram na Revisão.
    const naoLeu = !m && !!p.erro && !/não é mapa de lotes/i.test(p.erro);
    const des = !naoLeu ? p.desenho : null, foram = new Set((des?.sumiram || []).map((s) => s.quadra));
    if (des && (des.sumiram.length || des.novas)) {
      const qs = des.sumiram.map((s) => s.quadra).sort(cmpLote), n = des.sumiram.reduce((t, s) => t + s.lotes, 0);
      const id = `desenho:${p.emp}:${qs.join(",")}|${des.novas}`;
      const saiu = qs.length ? `${qs.length === 1 ? "A quadra" : "As quadras"} ${juntaLotes(qs)} ${qs.length === 1 ? "sumiu" : "sumiram"} do mapa novo (${conta(n, "lote", "lotes")})` : "";
      const entrou = des.novas ? `${des.novas === 1 ? "Entrou" : "Entraram"} ${conta(des.novas, "bolinha nova", "bolinhas novas")}${des.perto ? ` perto da quadra ${des.perto}` : ""}` : "";
      if (!decisoes[id]) pendencias.push({
        id, ids: [id], t: "msg", mapa: p.nome, em: p.em, opcoes: [], soVer: true,
        titulo: saiu || entrou,
        detalhe: [saiu && entrou, qs.length && "Nada foi apagado: esses lotes ficam como estavam até você decidir", des.novas && "Para cadastrar as novas, abra o empreendimento e toque em Ler mapa", "O resto do mapa foi atualizado"].filter(Boolean).join(". ") + ".",
        conversa: p.jid ? { jid: p.jid, mensagemId: p.id.slice(p.jid.length + 1) } : null,
      });
    }
    // O lote da quadra que sumiu já foi avisado acima.
    const semAviso = (Array.isArray(p.incertos) ? p.incertos : []).filter((k) => !foram.has(k.slice(0, k.indexOf("-"))));
    const incertos = !m && !naoLeu && semAviso.length ? semAviso : null;
    if (!m && !naoLeu && !incertos) continue;
    if (incertos && p.numeracao?.length) {
      const qs = p.numeracao, chaveQ = `numeracao:${p.emp}:${[...qs].sort().join(",")}`;
      if (!decisoes[chaveQ]) pendencias.push({
        id: chaveQ, ids: [chaveQ], t: "msg", mapa: p.nome, em: p.em, opcoes: [], soVer: true,
        titulo: `Numeração pode estar trocada: ${qs.length === 1 ? "quadra" : "quadras"} ${juntaLotes(qs)}`,
        detalhe: `Sobrou bolinha sem lote e lote sem bolinha ${qs.length === 1 ? "nessa quadra. A cor dela não mudou" : "nessas quadras. A cor delas não mudou"}. Abra o empreendimento e toque em Ler mapa para conferir os números.`,
        conversa: p.jid ? { jid: p.jid, mensagemId: p.id.slice(p.jid.length + 1) } : null,
      });
      continue;
    }
    // O mesmo desenho não avisa de novo a cada PDF.
    const id = m
      ? `mapa:${p.emp}:${[...m.sairam].sort().join(",")}|${[...m.entraram].sort().join(",")}`
      : naoLeu
        ? `mapa:${p.id}`
        : `parcial:${p.emp}:${[...incertos!].sort().join(",")}`;
    if (decisoes[id]) continue;
    pendencias.push({
      id, ids: [id], t: "msg", mapa: p.nome, em: p.em, opcoes: [], soVer: true,
      titulo: m
        ? (m.de === m.para ? "O mapa mudou de lotes" : `O mapa mudou: tinha ${m.de} lotes, agora tem ${m.para}`)
        : naoLeu
          ? "Não consegui ler o mapa"
          : `Mapa lido em parte: ${conta(incertos!.length, "bolinha não encaixou", "bolinhas não encaixaram")}`,
      detalhe: m
        ? [m.sairam.length && `Saíram: ${lotesPorExtenso(m.sairam)}`, m.entraram.length && `Entraram: ${lotesPorExtenso(m.entraram)}`].filter(Boolean).join(". ")
        : naoLeu
          ? p.erro
          : `Lotes na Revisão: ${lotesPorExtenso(incertos!)}. O resto do mapa foi aplicado.`,
      conversa: p.jid ? { jid: p.jid, mensagemId: p.id.slice(p.jid.length + 1) } : null,
    });
  }
  return { pendencias, historico };
}
