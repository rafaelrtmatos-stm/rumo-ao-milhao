// Outro corretor marcou no grupo um lote que o Rafael tinha no Mapa de
// reservas: sai de lá e fica vermelho, na tela e no link do site
// (26/12/2026). Só na hora da mensagem: se depois ele puser o lote de
// volta, vale a escolha dele.
import { lerEmpreendimentosCopia } from "./copiaEmpreendimentos.js";
import { encontrarEmpreendimento } from "./cadastroMapaPontos.js";
import { chaveReserva } from "./mapaReservas.js";

const PRAZO_MS = 24 * 3600_000;
const ABERTAS = ["aguardando_confirmacao", "em_negociacao"];

export async function tirarReservaDoOutro(supabase: any, userId: string, linhaId: string): Promise<string[]> {
  const { data: marcas, error } = await supabase
    .from("mon_marcacoes")
    .select("id, mensagem_id, empreendimento_id, quadra, lote, estado, ocorrida_em, texto_original")
    .eq("user_id", userId).eq("mensagem_id", linhaId).in("estado", ABERTAS);
  if (error) throw new Error(error.message || String(error));
  if (!marcas?.length) return [];
  const deMim = async (ids: string[]): Promise<Set<string>> => {
    if (!ids.length) return new Set();
    const { data } = await supabase.from("mon_mensagens").select("id, resultado").in("id", ids);
    return new Set((data || []).filter((m: any) => m.resultado?.deMim === true).map((m: any) => m.id));
  };
  if ((await deMim([linhaId])).has(linhaId)) return [];

  const { data: mapas } = await supabase.from("mapas_reserva").select("empreendimento_id, lotes, versao");
  if (!mapas?.length) return [];
  const { data: emps } = await lerEmpreendimentosCopia(supabase);
  const emp = encontrarEmpreendimento(emps || [], marcas[0].empreendimento_id || "", marcas[0].texto_original || "", marcas);
  if (!emp || !mapas.some((m: any) => m.empreendimento_id === emp.id)) return [];

  // Ele marcou antes e ainda está no prazo: é duplicidade, a dele fica.
  const { data: outras } = await supabase
    .from("mon_marcacoes")
    .select("mensagem_id, quadra, lote, ocorrida_em")
    .eq("user_id", userId).eq("empreendimento_id", marcas[0].empreendimento_id).in("estado", ABERTAS);
  const minhas = await deMim([...new Set<string>((outras || []).map((m: any) => m.mensagem_id))].filter((id) => id !== linhaId));
  const sai = marcas
    .filter((m: any) => {
      const t = +new Date(m.ocorrida_em);
      return !(outras || []).some((o: any) => {
        const d = t - +new Date(o.ocorrida_em);
        return minhas.has(o.mensagem_id) && chaveReserva(o.quadra, o.lote) === chaveReserva(m.quadra, m.lote) && d >= 0 && d < PRAZO_MS;
      });
    })
    .map((m: any) => chaveReserva(m.quadra, m.lote));

  // Ele pode estar com a tela aberta mudando o mapa: grava só sobre a
  // versão que leu e, se mudou, lê de novo.
  for (let t = 0; t < 5 && sai.length; t++) {
    const { data: linha } = await supabase.from("mapas_reserva").select("lotes, versao").eq("empreendimento_id", emp.id).maybeSingle();
    const lotes = { ...(linha?.lotes || {}) };
    const tirou = sai.filter((k: string) => k in lotes);
    if (!tirou.length) return [];
    for (const k of tirou) delete lotes[k];
    const { data: ok } = await supabase.from("mapas_reserva")
      .update({ lotes, versao: Number(linha.versao || 0) + 1, atualizado_em: new Date().toISOString(), atualizado_por: "outro corretor marcou no grupo" })
      .eq("empreendimento_id", emp.id).eq("versao", linha.versao).select("empreendimento_id");
    if (ok?.length) return tirou;
  }
  return [];
}
