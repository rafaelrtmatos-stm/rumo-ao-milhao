// ─────────────────────────────────────────────────────────────────
// RÓTULO DE HORÁRIO DA LISTA DE CONVERSAS (23/12/2026) — regra do
// WhatsApp, pedida pelo Rafael: o canto de cada conversa mostra a
// HORA da última mensagem; a DATA só aparece quando passou mais de
// um dia. Fuso fixo America/Santarem (o do Rafael e dos grupos):
//   hoje        → "HH:MM"
//   ontem       → "Ontem"
//   mais antigo → "DD/MM/AAAA"
// Função pura (o "agora" é injetável) pra testar sem relógio real.
// ─────────────────────────────────────────────────────────────────

const FUSO = "America/Santarem";

const fmtPartes = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const fmtHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function partes(d: Date): { ano: number; mes: number; dia: number } {
  const ps = fmtPartes.formatToParts(d);
  const pega = (tipo: string) =>
    Number(ps.find((p) => p.type === tipo)?.value || "0");
  return { ano: pega("year"), mes: pega("month"), dia: pega("day") };
}

/** Número do dia corrido no fuso (pra diferenças em dias exatas,
 *  sem sofrer com horário de verão nem com a hora do aparelho). */
function numeroDia(d: Date): number {
  const { ano, mes, dia } = partes(d);
  return Math.floor(Date.UTC(ano, mes - 1, dia) / 86_400_000);
}

const dois = (n: number) => String(n).padStart(2, "0");

export function rotuloListaWhatsapp(
  iso?: string,
  agora: Date = new Date()
): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const diff = numeroDia(agora) - numeroDia(d);
  if (diff <= 0) return fmtHora.format(d);
  if (diff === 1) return "Ontem";
  const { ano, mes, dia } = partes(d);
  return `${dois(dia)}/${dois(mes)}/${ano}`;
}
