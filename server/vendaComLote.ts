// ─────────────────────────────────────────────────────────────
// VENDA E LOTE JUNTOS (Rafael, 25/12/2026) — regra pura, sem banco.
// Antes a venda era gravada e o mapa ia depois, pelo aparelho: com a
// tela antiga a venda ficava no banco e o lote continuava livre.
// Quem chama entrega os registros LIDOS NA HORA, travados na
// transação: ou gravam os dois, ou nenhum. O mapa que estava aberto
// no aparelho nunca é enviado.
// ─────────────────────────────────────────────────────────────
import { chaveLote, mudarLote, normLote, situacaoDoLote, vendaAtiva } from "./edicaoVenda.js";

export type ResultadoVendaLote =
  | { ok: true; venda: any; dev: any | null; liberou?: boolean }
  | { ok: false; status: number; codigo: string; erro: string };

const falha = (status: number, codigo: string, erro: string): ResultadoVendaLote => ({ ok: false, status, codigo, erro });

const donas = (vendas: any[], venda: any) =>
  (vendas || []).filter(
    (v) =>
      v?.id !== venda.id &&
      v?.empreendimentoId === venda.empreendimentoId &&
      vendaAtiva(v) &&
      chaveLote(v.quadra, v.numeroLote) === chaveLote(venda.quadra, venda.numeroLote),
  );

/** Lote que ainda não existe no cadastro (o usuário confirmou na tela):
 *  entra na lista da quadra sem mexer nos outros lotes dela. */
function incluirLote(dev: any, quadra: any, lote: any): any {
  const q = String(quadra).trim();
  const l = normLote(lote);
  const porQuadra: Record<string, any> = { ...(dev.lotesPorQuadra || {}) };
  const chave = Object.keys(porQuadra).find((k) => normLote(k) === normLote(q)) ?? q;
  const atual = porQuadra[chave];
  if (atual && typeof atual === "object") {
    const lista = String(atual.especificos || "").split(",").map((x) => x.trim()).filter(Boolean);
    porQuadra[chave] = { ...atual, especificos: [...lista, l].join(",") };
  } else {
    porQuadra[chave] = [...String(atual || "").split(",").map((x) => x.trim()).filter(Boolean), l].join(",");
  }
  const quadras = String(dev.quadras || "").split(",").map((x) => x.trim()).filter(Boolean);
  if (!quadras.some((x) => normLote(x) === normLote(q))) quadras.push(q);
  return { ...dev, lotesPorQuadra: porQuadra, quadras: quadras.join(", ") };
}

export function registrarVendaComLote(e: {
  venda: any;
  dev: any | null;
  vendas: any[];
  /** Vendas deste lote que a tela já mostrava (revenda confirmada). */
  conhecidas?: string[];
  /** Situação do lote na tela ao salvar. Vazio = não conferir. */
  situacaoVista?: string | null;
  usuario?: string | null;
  agora: string;
  origem?: string;
}): ResultadoVendaLote {
  const { venda, dev } = e;
  if (!venda?.id) return falha(400, "dados", "Venda sem dados.");
  // Rascunho, cancelada ou sem lote/empreendimento: não mexe no mapa.
  if (!vendaAtiva(venda) || !dev || !venda.quadra || !venda.numeroLote) return { ok: true, venda, dev: null };

  const nome = `Quadra ${venda.quadra} Lote ${venda.numeroLote}`;
  const nova = donas(e.vendas, venda).find((v) => !(e.conhecidas || []).includes(v.id));
  if (nova) {
    return falha(409, "vendido", `${nome} já está vendido para ${nova.clienteNome || "outro cliente"}. Esta venda NÃO foi salva.`);
  }
  const sit = situacaoDoLote(dev, venda.quadra, venda.numeroLote);
  const grupo = (s: string) => (s === "vendido" || s === "indisponivel" ? "fora" : s === "inexistente" ? "disponivel" : s);
  if (e.situacaoVista && sit !== "disponivel" && sit !== "inexistente" && grupo(sit) !== grupo(e.situacaoVista)) {
    return falha(
      409,
      "mudou",
      `${nome} mudou em outro aparelho: agora está ${sit === "reservado" ? "reservado" : "fora da oferta (vermelho)"}. Esta venda NÃO foi salva.`,
    );
  }
  const base = sit === "inexistente" ? incluirLote(dev, venda.quadra, venda.numeroLote) : dev;
  const novoDev = mudarLote(base, venda.quadra, venda.numeroLote, "vendido", venda, venda, e.agora, e.usuario, e.origem || "venda");
  if (sit === "inexistente" && typeof dev.totalLotes === "number") novoDev.totalLotes = dev.totalLotes + 1;
  return { ok: true, venda, dev: novoDev };
}

export function excluirVendaComLote(e: {
  venda: any;
  dev: any | null;
  vendas: any[];
  liberarLote: boolean;
  usuario?: string | null;
  agora: string;
}): ResultadoVendaLote {
  const { venda, dev, agora } = e;
  if (!venda) return { ok: true, venda: null, dev: null, liberou: false };
  // O lote só volta a ficar livre se nenhuma outra venda ativa o segura.
  if (!e.liberarLote || !dev || !vendaAtiva(venda) || !venda.quadra || !venda.numeroLote || donas(e.vendas, venda).length > 0) {
    return { ok: true, venda, dev: null, liberou: false };
  }
  const alvo = chaveLote(venda.quadra, venda.numeroLote);
  const novo = mudarLote(dev, venda.quadra, venda.numeroLote, "disponivel", venda, venda, agora, e.usuario, "exclusao_contrato");
  // Histórico de quem desistiu, como a tela sempre guardou.
  for (const k of Object.keys(novo.lotesInfo || {})) {
    const i = k.indexOf("-");
    if (chaveLote(k.slice(0, i), k.slice(i + 1)) !== alvo) continue;
    const info = novo.lotesInfo[k];
    info.historicoLiberacao = [
      ...(Array.isArray(info.historicoLiberacao) ? info.historicoLiberacao : []),
      {
        vendaId: venda.id, clienteId: venda.clienteId || "", clienteNome: venda.clienteNome || "Cliente não informado",
        empreendimentoId: dev.id, empreendimentoNome: venda.empreendimentoNome || dev.nome,
        quadra: String(venda.quadra), lote: normLote(venda.numeroLote), dataVenda: venda.dataVenda || "", dataLiberacao: agora,
      },
    ];
    info.desistente = {
      clienteId: venda.clienteId || "", clienteNome: venda.clienteNome || "Cliente não informado",
      dataDesistencia: agora.split("T")[0], dataVenda: venda.dataVenda || "", vendaId: venda.id,
    };
  }
  novo.mapaPontos = (novo.mapaPontos || []).map((p: any) =>
    chaveLote(p?.quadra, p?.lote) !== alvo
      ? p
      : {
          ...p,
          historico: [
            ...(Array.isArray(p.historico) ? p.historico : []),
            { clienteAnterior: venda.clienteNome || "Cliente não informado", vendaIdAnterior: venda.id, dataVenda: venda.dataVenda || "", dataLiberacao: agora, status: "liberado/desistiu" },
          ],
        },
  );
  return { ok: true, venda, dev: novo, liberou: true };
}
