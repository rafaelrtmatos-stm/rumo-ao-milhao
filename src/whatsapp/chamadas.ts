// Histórico de chamadas da aba WhatsApp (29/12/2026): rótulos e
// formatação puros do painel que o botão de telefone abre. O desfecho
// vem pronto do servidor (desfechoLigacao, em server/whatsappExtras.ts)
// — é o que o evento da Evolution gravou, nada além disso.

export type DesfechoChamada = "tocando" | "atendida" | "recusada" | "nao_atendida" | "encerrada";

export interface ChamadaHistorico {
  id: string;
  jid: string;
  nome: string;
  numero: string;
  video: boolean;
  em: string;
  fimEm: string | null;
  desfecho: DesfechoChamada;
}

export const ROTULO_DESFECHO: Record<DesfechoChamada, string> = {
  tocando: "Tocando agora",
  atendida: "Atendida",
  recusada: "Recusada",
  nao_atendida: "Não atendida",
  encerrada: "Encerrada",
};

function mesmoDia(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "Hoje às 16:56", "Ontem às 09:12", "26/12 às 14:03" — no fuso do aparelho. */
export function quandoChamada(iso: string, agora: Date = new Date()): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (mesmoDia(d, agora)) return `Hoje às ${hora}`;
  const ontem = new Date(agora);
  ontem.setDate(ontem.getDate() - 1);
  if (mesmoDia(d, ontem)) return `Ontem às ${hora}`;
  const dia = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `${dia} às ${hora}`;
}

/** Nome de exibição: nome do contato; sem nome, o número; sem nada, desconhecido. */
export function nomeExibicao(c: Pick<ChamadaHistorico, "nome" | "numero">): string {
  return c.nome || c.numero || "Contato desconhecido";
}
