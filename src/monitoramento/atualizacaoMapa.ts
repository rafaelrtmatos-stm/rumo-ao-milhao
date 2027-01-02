// Textos e escolhas da atualização do mapa (01/01/2027), sem tela.
import type { QuandoAtualiza } from "./centralTela";

export const DIAS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const QUANDO_PADRAO: QuandoAtualiza = { modo: "manual", horas: ["08:00", "12:00", "20:00"], dias: [0, 1, 2, 3, 4], ate: null };
export const juntar = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}`);

/** Mais ou menos horários, mantendo os que ele já escolheu. */
export function mudarVezes(horas: string[], n: number): string[] {
  const r = horas.slice(0, n);
  for (const h of [...QUANDO_PADRAO.horas, "16:00", "18:00"]) if (r.length < n && !r.includes(h)) r.push(h);
  return r;
}

const acabou = (q: QuandoAtualiza, agora: number) => q.modo === "auto" && !!q.ate && Date.parse(q.ate) <= agora;
/** O rótulo curto do modo de atualização. Era a linha de baixo do
 *  cartãozinho do Último PDF até 01/01/2027; o cartãozinho virou
 *  uma linha só (ordem dele) e o modo passou a morar só dentro da
 *  folha de atualização — a função segue como a tradução única do
 *  modo pros textos do servidor/testes. */
export function rotuloQuando(q: QuandoAtualiza | undefined, agora = Date.now()): string {
  if (!q || q.modo === "manual" || acabou(q, agora)) return "Só quando eu tocar";
  return q.modo === "auto" ? "Automática ligada" : `Em horários, ${q.horas.length}x por dia`;
}
export function erroDaEscolha(q: QuandoAtualiza): string {
  if (q.modo === "manual") return "";
  if (!q.dias.length) return "Escolha pelo menos um dia da semana.";
  return q.modo === "horas" && q.horas.some((h) => !h) ? "Preencha todos os horários." : "";
}
export function resumoDaEscolha(q: QuandoAtualiza): string {
  if (q.modo === "manual") return "O mapa só muda quando você tocar em Atualizar agora.";
  const dias = q.dias.length === 7 ? "todos os dias" : juntar(q.dias.map((d) => DIAS[d]));
  if (q.modo === "horas") return `Atualiza às ${juntar([...new Set(q.horas)].sort())}, ${dias}.`;
  return `Atualiza a cada PDF novo, ${dias}${q.ate ? ". Desliga sozinha em 24 horas." : ", até você desligar."}`;
}
/** O que dizer depois de atualizar. */
export function textoDaAtualizacao(nome: string, j: { estado: string; mensagem?: string; resumo?: any }): string {
  if (j.estado !== "atualizado") return `${nome}: ${j.mensagem || "não consegui atualizar."}`;
  const r = j.resumo || {}, vendidos = Number(r.novosVendidos) || 0, revisao = Number(r.incertos) || 0;
  const pulados = Array.isArray(r.parcial?.numeracao) ? r.parcial.numeracao.length : 0;
  return [
    `${nome} atualizado.`,
    vendidos ? `${vendidos} ${vendidos > 1 ? "lotes viraram vendidos" : "lote virou vendido"}.` : "Nenhum vendido novo.",
    pulados ? `${pulados} ${pulados > 1 ? "quadras não foram lidas" : "quadra não foi lida"} com segurança e ficaram como estavam.` : revisao ? `${revisao} ${revisao > 1 ? "lotes ficaram" : "lote ficou"} para conferir.` : "",
  ].filter(Boolean).join(" ");
}
