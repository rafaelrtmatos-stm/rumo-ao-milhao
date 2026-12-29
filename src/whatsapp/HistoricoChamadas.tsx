// Painel "Histórico de chamadas" da aba WhatsApp (29/12/2026): abre
// pelo botão de telefone ao lado do "+" no topo. Lista quem ligou,
// quando e o desfecho que o evento gravou (GET /api/whatsapp/ligacoes,
// que lê a mon_ligacoes — a captura roda no servidor, com o sistema
// fechado). Tocar numa linha abre a conversa da pessoa. Atender é
// pelo celular: aqui é só histórico, sem botão de atender nem de
// recusar — nada aqui fala com a ligação de verdade.
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Phone, Video, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { ROTULO_DESFECHO, nomeExibicao, quandoChamada, type ChamadaHistorico, type DesfechoChamada } from "./chamadas";

const COR_DESFECHO: Record<DesfechoChamada, { fundo: string; texto: string }> = {
  tocando: { fundo: "#d3f8e3", texto: "#05603a" },
  atendida: { fundo: "#d3f8e3", texto: "#05603a" },
  recusada: { fundo: "#fde7e4", texto: "#b3261e" },
  nao_atendida: { fundo: "#e9edef", texto: "#54656f" },
  encerrada: { fundo: "#e9edef", texto: "#54656f" },
};

export function HistoricoChamadas({ onFechar, onAbrirConversa }: { onFechar: () => void; onAbrirConversa: (jid: string) => void }) {
  const [itens, setItens] = useState<ChamadaHistorico[] | null>(null);
  const [erro, setErro] = useState("");

  const carregar = async () => {
    setErro("");
    try {
      const r = await authFetch("/api/whatsapp/ligacoes");
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || "falhou");
      setItens(Array.isArray(j.ligacoes) ? j.ligacoes : []);
    } catch {
      setItens([]);
      setErro("Não consegui carregar as chamadas agora.");
    }
  };
  useEffect(() => { void carregar(); }, []);

  return createPortal(
    <div className="fixed inset-0 z-[260] flex items-start sm:items-center justify-center bg-black/45 p-4 pt-[max(4rem,env(safe-area-inset-top))]" onClick={onFechar}>
      <div
        role="dialog"
        aria-label="Histórico de chamadas"
        className="bg-white rounded-xl max-w-md w-full shadow-xl text-[#111b21] flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-3">
          <span className="w-10 h-10 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: "#00a884", color: "#fff" }}>
            <Phone size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-semibold leading-tight">Histórico de chamadas</div>
            <div className="text-[13px] text-[#54656f]">Ligações recebidas no seu WhatsApp</div>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-[#54656f] active:scale-95" style={{ backgroundColor: "#e9edef" }}>
            <X size={19} />
          </button>
        </div>

        <div className="overflow-y-auto px-2 pb-2">
          {itens === null && <div className="py-10 text-center text-[15px] text-[#54656f]">Carregando…</div>}
          {itens !== null && erro && (
            <div className="py-8 text-center px-4">
              <p className="text-[14.5px] text-[#b3261e]" role="alert">{erro}</p>
              <button type="button" onClick={() => { setItens(null); void carregar(); }} className="mt-3 rounded-full px-5 min-h-[44px] text-[14px] font-semibold text-white" style={{ backgroundColor: "#00a884" }}>
                Tentar de novo
              </button>
            </div>
          )}
          {itens !== null && !erro && itens.length === 0 && (
            <div className="py-10 text-center text-[15px] text-[#54656f] px-6">
              Nenhuma chamada registrada ainda.<br />Quando alguém ligar, aparece aqui.
            </div>
          )}
          {itens?.map((c) => {
            const cor = COR_DESFECHO[c.desfecho];
            const nome = nomeExibicao(c);
            return (
              <button
                key={c.id}
                type="button"
                disabled={!c.jid}
                onClick={() => c.jid && onAbrirConversa(c.jid)}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left enabled:active:bg-[#f0f2f5] disabled:cursor-default"
              >
                <span className="w-11 h-11 rounded-full shrink-0 flex items-center justify-center text-[17px] font-bold text-white" style={{ backgroundColor: "#00a884" }}>
                  {nome.trim().charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15.5px] font-medium truncate">{nome}</span>
                  <span className="block text-[13px] text-[#54656f] truncate">
                    {quandoChamada(c.em)}
                    {c.nome && c.numero ? ` · ${c.numero}` : ""}
                    {" · "}
                    {c.video ? "Vídeo" : "Voz"}
                  </span>
                </span>
                {c.video
                  ? <Video size={17} className="shrink-0 text-[#54656f]" />
                  : <Phone size={16} className="shrink-0 text-[#54656f]" />}
                <span className="shrink-0 text-[12px] font-semibold rounded-full px-2.5 py-1" style={{ backgroundColor: cor.fundo, color: cor.texto }}>
                  {ROTULO_DESFECHO[c.desfecho]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-[#e9edef] text-[12.5px] text-[#54656f]">
          Atender é pelo celular — aqui fica só o histórico de quem ligou.
        </div>
      </div>
    </div>,
    document.body
  );
}
