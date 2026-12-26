// Código Pix (BR Code) do QR e do "copia e cola". O banco recusa chave com
// ponto e barra e texto com acento (caso real, 26/12/2026): aqui sai tudo
// no padrão do Banco Central.
const semAcento = (t: string) =>
  String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function cpfValido(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    return ((s * 10) % 11) % 10;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

/** Chave como o banco espera: CNPJ e CPF só números, celular com +55. */
export function normalizarChavePix(chave: string): string {
  const c = String(chave || "").trim();
  if (c.includes("@")) return c.toLowerCase();
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(c)) return c.toLowerCase();
  const d = c.replace(/\D/g, "");
  if (c.startsWith("+")) return `+${d}`;
  if (d.length === 14) return d;
  if (d.length === 11 && !c.includes("(") && cpfValido(d)) return d;
  if (d.length === 10 || d.length === 11) return `+55${d}`;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return `+${d}`;
  return c;
}

export function gerarPixPayload(params: {
  chavePix: string;
  nomeBeneficiario: string;
  cidadeBeneficiario: string;
  /** Zero = sem valor: quem paga digita. */
  valor: number;
  descricao: string;
  txid?: string;
}): string {
  const campo = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;
  const chave = normalizarChavePix(params.chavePix);
  const nome = semAcento(params.nomeBeneficiario).toUpperCase().slice(0, 25).trim() || "RECEBEDOR";
  const cidade = semAcento(params.cidadeBeneficiario).toUpperCase().slice(0, 15).trim() || "SANTAREM";
  const base = campo("00", "BR.GOV.BCB.PIX") + campo("01", chave);
  // O campo inteiro da conta cabe em 99 letras.
  const desc = semAcento(params.descricao).slice(0, Math.max(0, Math.min(50, 99 - base.length - 4))).trim();
  const valor = Number(params.valor) || 0;
  const semCRC =
    campo("00", "01") + campo("26", base + (desc ? campo("02", desc) : "")) + campo("52", "0000") + campo("53", "986") +
    (valor > 0 ? campo("54", valor.toFixed(2)) : "") + campo("58", "BR") + campo("59", nome) + campo("60", cidade) +
    campo("62", campo("05", params.txid || "***")) + "6304";
  let crc = 0xffff;
  for (let i = 0; i < semCRC.length; i++) {
    crc ^= semCRC.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return semCRC + crc.toString(16).toUpperCase().padStart(4, "0");
}
