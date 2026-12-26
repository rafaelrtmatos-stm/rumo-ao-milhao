// Contatos e fotos da aba WhatsApp (26/12/2026). Contas puras.

/** O que ele digitou → número com país. "" quando não dá um telefone. */
export function numeroParaWhatsapp(bruto: unknown): string {
  const s = String(bruto ?? "").trim();
  let d = s.replace(/\D/g, "").replace(/^0+/, "");
  if (!s.startsWith("+") && (d.length === 10 || d.length === 11)) d = `55${d}`;
  return d.length >= 11 && d.length <= 15 ? d : "";
}

/** Telefone do participante quando a Evolution informa junto do código. */
export function jidDoParticipante(p: any): string {
  for (const v of [p?.phoneNumber, p?.jid, p?.id, p?.participantAlt]) {
    const m = /^(\d{8,15})(?::\d+)?(?:@s\.whatsapp\.net)?$/.exec(String(v ?? ""));
    if (m) return `${m[1]}@s.whatsapp.net`;
  }
  return "";
}

/** A foto do WhatsApp tem validade no próprio endereço (oe=…). */
export function fotoValida(url: unknown, agora = Date.now()): url is string {
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) return false;
  const oe = /[?&]oe=([0-9a-f]{8})(?:&|$)/i.exec(url);
  return !oe || parseInt(oe[1], 16) * 1000 > agora + 3600_000;
}

const DIA = 86_400_000;
/** Quem precisa de foto nesta rodada, na ordem recebida. Poucas por vez:
 *  pedir centenas juntas faz o WhatsApp recusar todas. */
export function fotosParaBuscar(
  jids: string[], fotos: Record<string, string | null>, em: Record<string, string>, limite: number, agora = Date.now()
): string[] {
  return [...new Set(jids)].filter((j) => {
    const idade = agora - (Date.parse(em[j] || "") || 0);
    return fotoValida(fotos[j], agora) ? idade > 3 * DIA : idade > DIA / 4;
  }).slice(0, limite);
}

/** Endereço de foto que já veio nas listas da Evolution. */
export function fotosDasListas(...listas: any[][]): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const l of listas) for (const c of l) {
    const jid = String(c?.remoteJid || c?.id || "");
    const url = c?.profilePicUrl || c?.profilePictureUrl || c?.pictureUrl;
    if (/@(s\.whatsapp\.net|g\.us)$/.test(jid) && !saida[jid] && fotoValida(url)) saida[jid] = url;
  }
  return saida;
}

/** Executa em fila, no máximo `ao` por vez; para quando `parar` pedir. */
export async function emFila<T>(itens: T[], ao: number, fazer: (i: T) => Promise<void>, parar: () => boolean = () => false): Promise<void> {
  let n = 0;
  await Promise.all(Array.from({ length: Math.min(ao, itens.length) }, async () => {
    while (n < itens.length && !parar()) await fazer(itens[n++]);
  }));
}
