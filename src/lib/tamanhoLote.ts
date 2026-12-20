// ─────────────────────────────────────────────────────────────────────────────
// Tamanho do lote (frente × fundo + área) — campos gravados no lotesInfo do
// empreendimento (frente, fundo, area_m2, area_aproximada). A ficha do lote
// (detalhe de Empreendimentos e Monitoramento) mostra o tamanho SOMENTE
// quando o cadastro tem o dado; lote sem tamanho não exibe nada.
// Áreas marcadas com area_aproximada são exibidas com "≈" (leitura da arte
// oficial em que os decimais estavam cobertos pela bolinha impressa).
// ─────────────────────────────────────────────────────────────────────────────

export interface TamanhoLoteInfo {
  frente?: number | null;
  fundo?: number | null;
  area_m2?: number | null;
  area_aproximada?: boolean;
}

const fmtMedida = (v: number): string =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "10,63 × 30,00 m · ≈ 313 m²" — ou null quando o lote não tem tamanho. */
export function formatarTamanhoLote(info?: TamanhoLoteInfo | null): string | null {
  if (!info) return null;
  const frente = info.frente != null ? Number(info.frente) : NaN;
  const fundo = info.fundo != null ? Number(info.fundo) : NaN;
  if (!Number.isFinite(frente) || !Number.isFinite(fundo)) return null;
  let texto = `${fmtMedida(frente)} × ${fmtMedida(fundo)} m`;
  const area = info.area_m2 != null ? Number(info.area_m2) : NaN;
  if (Number.isFinite(area)) {
    const areaFmt = area.toLocaleString("pt-BR", {
      minimumFractionDigits: Number.isInteger(area) ? 0 : 2,
      maximumFractionDigits: 2,
    });
    texto += ` · ${info.area_aproximada ? "≈ " : ""}${areaFmt} m²`;
  }
  return texto;
}
