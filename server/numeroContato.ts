/** Número legível do contato a partir do JID do WhatsApp.
 *  JID "@lid" é código interno, não telefone: devolve "". */
export function numeroDoContato(jid: string): string {
  const [usuario, dominio] = String(jid || "").split("@");
  if (dominio !== "s.whatsapp.net" && dominio !== "c.us") return "";
  const d = usuario.split(":")[0].replace(/\D/g, "");
  if (d.length < 8) return "";
  if (!/^55\d{10,11}$/.test(d)) return `+${d}`;
  const ddd = d.slice(2, 4);
  let n = d.slice(4);
  // O WhatsApp guarda muito celular do Brasil sem o 9 da frente.
  if (n.length === 8 && /^[6-9]/.test(n)) n = `9${n}`;
  return `(${ddd}) ${n.slice(0, -4)}-${n.slice(-4)}`;
}
