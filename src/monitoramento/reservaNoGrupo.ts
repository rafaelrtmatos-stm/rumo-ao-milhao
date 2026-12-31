// Reservar em Empreendimentos usa as mesmas rotas do Mapa por corretor.
import { authFetch } from "../lib/authFetch";
import { chaveReserva } from "../../server/mapaReservas";
type Lote = { quadra: string; lote: string };
const post = async (rota: string, corpo: unknown) => {
  const r = await authFetch(`/api/monitoramento/${rota}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.ok === false) throw new Error(j?.error || "Não consegui salvar.");
  return j;
};
/** De quem é a reserva, para o Monitoramento contar certo. */
export const gravarDonoDaReserva = (devId: string, mapa: string, lotes: Lote[], c: { id: string; nome: string }, dono: string) =>
  post("central/decidir", { ids: lotes.map((l) => `dono:${devId}|${chaveReserva(l.quadra, l.lote)}`), r: c.id, dono, titulo: `${lotes.length} ${lotes.length === 1 ? "lote" : "lotes"}`, mapa, rotulo: `Quem reservou: ${c.nome}` });
/** Posta como "Vendido". Devolve o recado para ele. */
export async function postarNoGrupo(devId: string, lotes: Lote[]): Promise<{ ok: boolean; texto: string }> {
  try {
    const r = await post("reservar-grupo", { empreendimentoId: devId, lotes });
    if (r.postado) return { ok: true, texto: `Mensagem enviada no grupo ${(r.grupos || []).join(", ")}.` };
    const f = (r.envios || []).filter((e: any) => !e.ok);
    return { ok: false, texto: `A reserva foi feita, mas a mensagem do grupo não saiu: ${r.motivo === "sem_grupo" ? "não achei o grupo deste empreendimento" : f[0]?.erro || "o envio falhou"}.` };
  } catch (e: any) {
    return { ok: false, texto: `A reserva foi feita, mas a mensagem do grupo não saiu: ${e?.message || "o envio falhou"}.` };
  }
}
