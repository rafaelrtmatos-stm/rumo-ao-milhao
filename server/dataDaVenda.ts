// ─────────────────────────────────────────────────────────────
// DATA DA VENDA (pedido do Rafael, 31/12/2026) — regra pura, usada
// pela tela e pelo servidor. O dia é sempre o de Santarém (UTC-3):
// depois das 21h o dia em UTC já é o seguinte.
// ─────────────────────────────────────────────────────────────
const FUSO_MS = 3 * 3600_000;

const diaValido = (dia: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return false;
  const d = new Date(`${dia}T12:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dia;
};

/** Dia (AAAA-MM-DD) em Santarém de uma data gravada. Vazio se não há data. */
export function diaDaVenda(data?: string | null): string {
  const t = String(data || "").trim();
  if (diaValido(t)) return t;
  const d = new Date(t);
  return !t || Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - FUSO_MS).toISOString().slice(0, 10);
}

export const hojeDaVenda = (agora: Date = new Date()): string => diaDaVenda(agora.toISOString());

/** Mensagem de erro, ou vazio quando o dia vale. */
export function erroDoDia(dia: string, agora: Date = new Date()): string {
  if (!diaValido(dia) || dia < "2000-01-01") return "Confira a data da venda.";
  if (dia > hojeDaVenda(agora)) return "A data da venda não pode ser depois de hoje.";
  return "";
}

/** O que fica gravado: hoje guarda a hora; outro dia fica ao meio-dia. */
export function gravarDia(dia: string, agora: Date = new Date()): string {
  return !dia || dia === hojeDaVenda(agora) ? agora.toISOString() : new Date(`${dia}T12:00:00-03:00`).toISOString();
}
