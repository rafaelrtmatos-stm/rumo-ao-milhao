// Campainha das telas abertas (01/01/2027): em vez de a tela perguntar ao
// servidor de tempo em tempo, o servidor avisa que mudou e ela busca com o
// login de quem está usando. O canal é público: vai SÓ o tipo do aviso e,
// no mapa, o id do empreendimento. Nunca nome, número ou texto.
export type AvisoTela = { event: "mensagem" | "recibo" | "marcacao" | "mapa" | "mapa_lido"; payload?: { emp?: string } };

export async function avisarTelas(avisos: AvisoTela[]): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL, chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave || !avisos.length) return;
  await fetch(`${url}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { apikey: chave, authorization: `Bearer ${chave}`, "content-type": "application/json" },
    body: JSON.stringify({ messages: avisos.map((a) => ({ topic: "wa-avisos", event: a.event, payload: a.payload || {} })) }),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
}
