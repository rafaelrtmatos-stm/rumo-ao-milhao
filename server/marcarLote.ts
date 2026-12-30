// ============================================================
// MARCAR LOTE PELO MAPA (pedido do Rafael, 25/12/2026): ele toca no
// lote no mapa do sistema e a marcação sai no grupo, respondendo em
// cima do último PDF. Aqui ficam só as contas puras:
//   · de qual empreendimento é um PDF, pelo nome do arquivo;
//   · qual nome a marcação leva (o mesmo que o leitor do grupo usa);
//   · quem está segurando cada lote, e quem perdeu a reserva.
// ============================================================
import { encontrarEmpreendimento, parteLoteComparavel, type LinhaEmpreendimento } from "./cadastroMapaPontos.js";
import { nomeDeArquivoNaoEMapa } from "./mapaBolinhas.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";

const LIGACAO = new Set(["DE", "DO", "DA", "DOS", "DAS", "E", "ETAPA", "MAPA", "MAPAS", "LOTE", "LOTES", "ATUALIZADO", "EMPREENDIMENTO", "PDF"]);
const TROCAS: Record<string, string> = { STA: "SANTA", STO: "SANTO", BRAS: "BRAZ", I: "1", II: "2", III: "3" };

function palavras(texto: string): { nomes: string[]; numeros: string[] } {
  const limpo = normalizarTexto(texto)
    .replace(/_/g, " ")
    .replace(/(\d)\s*[ªº°]/g, "$1 ")
    .replace(/[^A-Z0-9 ]/g, " ");
  const nomes: string[] = [];
  const numeros: string[] = [];
  for (const bruta of limpo.split(/\s+/).filter(Boolean)) {
    const p = TROCAS[bruta] || bruta.replace(/^(\d+)A$/, "$1");
    if (LIGACAO.has(p)) continue;
    if (/^\d+$/.test(p)) {
      if (p !== "1") numeros.push(p); // "1ª etapa" é o nome sem número
    } else nomes.push(p);
  }
  return { nomes, numeros };
}

/** "mararu_2_etapa_mapa_lotes_21-12-2026_11h26.pdf" → MARARU VILLE 2.
 *  Só responde quando sobra UM; na dúvida, null (melhor não ligar o PDF
 *  a ninguém do que ligar ao empreendimento errado). */
export function empreendimentoDoArquivo(
  nomeArquivo: unknown,
  linhas: LinhaEmpreendimento[]
): LinhaEmpreendimento | null {
  const arq = String(nomeArquivo || "");
  if (!arq || nomeDeArquivoNaoEMapa(arq)) return null;
  const miolo = normalizarTexto(arq)
    .replace(/\.PDF$/i, "")
    .replace(/[\s_-]*MAPA[\s_-]*LOTES.*$/, "")
    .replace(/\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/g, " ")
    .replace(/\(\d+\)|\s\d+$/g, (m) => (/\(/.test(m) ? " " : m));
  const a = palavras(miolo);
  if (!a.nomes.length) return null;
  const cand = (Array.isArray(linhas) ? linhas : [])
    .filter((l) => l?.data?.nome)
    .map((l) => ({ l, p: palavras(l.data.nome) }))
    .filter(
      ({ p }) =>
        a.nomes.every((n) => p.nomes.includes(n)) &&
        a.numeros.length === p.numeros.length &&
        a.numeros.every((n) => p.numeros.includes(n))
    );
  const exatos = cand.filter(({ p }) => p.nomes.length === a.nomes.length);
  const comeca = cand.filter(({ p }) => p.nomes[0] === a.nomes[0]);
  const escolha = exatos.length ? exatos : cand.length > 1 ? comeca : cand;
  if (escolha.length !== 1) return null;
  // Etapas: "paes_de_carvalho" é a etapa que ainda está à venda.
  return encontrarEmpreendimento(linhas, escolha[0].l.data.nome) || escolha[0].l;
}

/** Nome que a marcação leva: "PAES DE CARVALHO" (sem a etapa), igual ao
 *  das marcações que chegam do grupo — senão o mesmo lote contaria como
 *  dois. A etapa só fica quando o nome sem ela acharia outro registro. */
export function nomeDaMarcacao(
  alvo: LinhaEmpreendimento,
  linhas: LinhaEmpreendimento[],
  lotes: ReadonlyArray<{ quadra: unknown; lote: unknown }> = []
): string {
  const nome = String(alvo?.data?.nome || "");
  const base = nome.replace(/\s*[-–(]?\s*\d+\s*[ªºaA]?\s*etapa\)?\s*$/i, "").trim();
  if (!base || base === nome) return nome;
  return encontrarEmpreendimento(linhas, base, "", lotes)?.id === alvo.id ? base : nome;
}

export const chaveDoLote = (quadra: unknown, lote: unknown) =>
  `${parteLoteComparavel(quadra)}-${parteLoteComparavel(lote)}`;

export interface MarcacaoBanco {
  id: string;
  empreendimento_id: string | null;
  quadra: unknown;
  lote: unknown;
  corretor_nome: string | null;
  corretor_jid: string | null;
  estado: string;
  ocorrida_em: string;
  expira_em?: string | null;
  mensagem_id?: string | null;
  texto_original?: string | null;
  data?: any;
}
export interface SituacaoLote {
  s: "contando" | "vencida" | "vendido";
  corretor: string;
  jid: string;
  em: string;
  fim: string;
}

const ABERTA = new Set(["aguardando_confirmacao", "em_negociacao"]);

/** Quem marcou cada lote. Contando = o PRIMEIRO dentro do prazo. */
export function situacaoDosLotes(
  marcacoes: MarcacaoBanco[],
  linhas: LinhaEmpreendimento[],
  agora: Date,
  prazoHoras = 24
): Record<string, Record<string, SituacaoLote>> {
  const saida: Record<string, Record<string, SituacaoLote>> = {};
  const donos = new Map<string, LinhaEmpreendimento | null>();
  const dono = (m: MarcacaoBanco) => {
    const texto = /etapa/i.test(m.texto_original || "") ? m.texto_original || "" : "";
    const k = `${m.empreendimento_id}|${texto}|${chaveDoLote(m.quadra, m.lote)}`;
    if (!donos.has(k)) donos.set(k, encontrarEmpreendimento(linhas, m.empreendimento_id || "", texto, [m]));
    return donos.get(k);
  };
  for (const m of [...marcacoes].sort((a, b) => +new Date(a.ocorrida_em) - +new Date(b.ocorrida_em))) {
    const l = dono(m);
    if (!l) continue;
    const fimMs = m.expira_em ? +new Date(m.expira_em) : +new Date(m.ocorrida_em) + prazoHoras * 3600_000;
    const aberta = ABERTA.has(m.estado);
    const venceu = m.estado === "liberada" && m.data?.encerradaPor === "prazo_vencido";
    const s: SituacaoLote["s"] | null =
      m.estado === "confirmada" ? "vendido" : aberta && fimMs > agora.getTime() ? "contando" : aberta || venceu ? "vencida" : null;
    if (!s) continue;
    const doEmp = (saida[l.id] ||= {});
    const k = chaveDoLote(m.quadra, m.lote);
    const atual = doEmp[k];
    if (atual?.s === "vendido" || (atual?.s === "contando" && s !== "vendido")) continue;
    doEmp[k] = {
      s,
      corretor: m.corretor_nome || "Sem nome",
      jid: m.corretor_jid || "",
      em: m.ocorrida_em,
      fim: new Date(fimMs).toISOString(),
    };
  }
  return saida;
}

/** A bolinha está segura por uma reserva que já venceu? */
export const reservaVencidaDoPonto = (p: any): { corretor?: string | null; marcadaEm?: string; venceuEm?: string } | null =>
  p && String(p.status || "").toLowerCase().includes("reserv") && p.reservaVencida && !p.vendaId && !p.contratoReservaId
    ? p.reservaVencida
    : null;
