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
/** Conferência da postagem (bug do falso fracasso, 31/12/2026):
 *  pergunta à rota reservar-grupo/verificar se a marcação desta
 *  reserva está mesmo no grupo — algumas tentativas, porque o
 *  feed e o assento do registro podem demorar segundos. Devolve
 *  o veredito, ou null se nem a conferência respondeu. */
async function verificarNoGrupo(devId: string, lotes: Lote[]): Promise<any | null> {
  let ultimo: any | null = null;
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    if (tentativa > 0) await new Promise((r) => setTimeout(r, 3000));
    try {
      const r = await authFetch("/api/monitoramento/reservar-grupo/verificar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empreendimentoId: devId, lotes }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) continue;
      ultimo = j;
      if (j?.verificado !== "incerto") break;
    } catch { /* rede ainda caída: tenta de novo até acabar */ }
  }
  return ultimo;
}

/** Posta como "Vendido". Devolve o recado para ele. */
export async function postarNoGrupo(devId: string, lotes: Lote[]): Promise<{ ok: boolean; texto: string }> {
  let erroDoServidor: string | null = null;
  try {
    const r = await authFetch("/api/monitoramento/reservar-grupo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ empreendimentoId: devId, lotes }) });
    const j = await r.json().catch(() => ({}));
    // Resposta recebida = veredito do servidor, mesmo quando é
    // erro: ele diz no corpo se postou ou não.
    if (!r.ok || j?.ok === false) { erroDoServidor = j?.error || "o envio falhou"; throw new Error(erroDoServidor); }
    if (j.postado) return { ok: true, texto: `Mensagem enviada no grupo ${(j.grupos || []).join(", ")}.` };
    const f = (j.envios || []).filter((e: any) => !e.ok);
    return { ok: false, texto: `A reserva foi feita, mas a mensagem do grupo não saiu: ${j.motivo === "sem_grupo" ? "não achei o grupo deste empreendimento" : f[0]?.erro || "o envio falhou"}.` };
  } catch (e: any) {
    if (erroDoServidor) return { ok: false, texto: `A reserva foi feita, mas a mensagem do grupo não saiu: ${erroDoServidor}.` };
    // Sem resposta (a conexão caiu no meio — "Load failed"): a
    // postagem pode ter saído mesmo assim (31/12/2026: saiu).
    // Verificar ANTES de dizer que não saiu.
    const v = await verificarNoGrupo(devId, lotes);
    if (v?.verificado === "postado") return { ok: true, texto: `Mensagem enviada no grupo ${(v.grupos || []).join(", ")}.` };
    if (v && v.verificado === "nao_postado") return { ok: false, texto: `A reserva foi feita, mas a mensagem do grupo não saiu: ${e?.message || "o envio falhou"}.` };
    return { ok: false, texto: "A reserva foi feita. Não consegui confirmar se a mensagem saiu no grupo — a resposta se perdeu na conexão e ela pode já estar lá. Confira o grupo antes de postar de novo." };
  }
}
