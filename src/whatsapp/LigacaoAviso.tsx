// Cartão "Ligação recebida" em qualquer tela (26/12/2026). Só avisa: quem
// atende é o celular. Aparece só para o administrador, dono do número.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageCircle } from "lucide-react";
import { authFetch } from "../lib/authFetch";

interface Ligacao { id: string; jid: string; nome: string; numero: string; video: boolean; em: string; fotoUrl?: string | null }

export function LigacaoAviso({ onAbrir }: { onAbrir: (jid: string) => void }) {
  const [l, setL] = useState<Ligacao | null>(null);
  const [semFoto, setSemFoto] = useState(false);
  const dispensadas = useRef(new Set<string>());

  useEffect(() => {
    let vivo = true, sair = () => {};
    const buscar = async () => {
      try {
        const r = await authFetch("/api/whatsapp/ligacao");
        const j = await r.json();
        if (vivo && r.ok) { setSemFoto(false); setL(j.ligacao && !dispensadas.current.has(j.ligacao.id) ? j.ligacao : null); }
      } catch { /* sem rede: a próxima campainha tenta de novo */ }
    };
    const voltou = () => { if (document.visibilityState === "visible") void buscar(); };
    document.addEventListener("visibilitychange", voltou);
    void buscar();
    const url = import.meta.env.VITE_SUPABASE_URL, chave = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (url && chave) {
      void import("@supabase/supabase-js").then(({ createClient }) => {
        if (!vivo) return;
        const c = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false, storageKey: "wa-avisos" } });
        c.channel("wa-avisos").on("broadcast", { event: "ligacao" }, () => void buscar()).subscribe();
        sair = () => void c.removeAllChannels();
      }).catch(() => {});
    }
    return () => { vivo = false; sair(); document.removeEventListener("visibilitychange", voltou); };
  }, []);

  // Toque na notificação: com o sistema aberto vem recado; fechado, vem no endereço.
  const abrir = useRef(onAbrir);
  abrir.current = onAbrir;
  useEffect(() => {
    const jid = /^#conversa=(.+)$/.exec(window.location.hash)?.[1];
    if (jid) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
      abrir.current(decodeURIComponent(jid));
    }
    const recado = (e: MessageEvent) => { if (e.data?.type === "ABRIR_CONVERSA" && typeof e.data.jid === "string") abrir.current(e.data.jid); };
    navigator.serviceWorker?.addEventListener("message", recado);
    return () => navigator.serviceWorker?.removeEventListener("message", recado);
  }, []);

  // Se o "parou de tocar" se perder, o cartão some sozinho.
  useEffect(() => {
    if (!l) return;
    const t = setTimeout(() => setL(null), 60_000);
    return () => clearTimeout(t);
  }, [l?.id]);

  if (!l) return null;
  const nome = l.nome || l.numero || "Contato desconhecido";
  const fechar = () => { dispensadas.current.add(l.id); setL(null); };
  return createPortal(
    <div role="alert" className="fixed left-3 right-3 sm:right-auto sm:w-[360px] z-[100000] rounded-2xl p-3.5 text-white shadow-2xl" style={{ top: "calc(env(safe-area-inset-top, 0px) + 40px)", backgroundColor: "#0d1f1a" }}>
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-full overflow-hidden shrink-0 flex items-center justify-center text-[19px] font-bold border-2" style={{ backgroundColor: "#0f7a5c", borderColor: "#34d399" }}>
          {l.fotoUrl && !semFoto ? <img src={l.fotoUrl} alt="" className="w-full h-full object-cover" onError={() => setSemFoto(true)} /> : nome.trim().charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold" style={{ color: "#7ee2bd" }}>
            Ligação {l.video ? "de vídeo " : ""}recebida, {new Date(l.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </div>
          <div className="text-[17px] font-semibold truncate">{nome}</div>
          {l.nome && l.numero && <div className="text-[13.5px]" style={{ color: "#c3cfca" }}>{l.numero}</div>}
        </div>
      </div>
      <div className="flex gap-2 mt-3.5">
        {l.jid && (
          <button type="button" onClick={() => { fechar(); onAbrir(l.jid); }} className="flex-1 rounded-full min-h-[46px] text-[15px] font-semibold flex items-center justify-center gap-2" style={{ backgroundColor: "#10b981", color: "#06231a" }}>
            <MessageCircle size={17} /> Abrir conversa
          </button>
        )}
        <button type="button" onClick={fechar} className="flex-1 rounded-full min-h-[46px] text-[15px] font-semibold" style={{ backgroundColor: "rgba(255,255,255,.12)" }}>Dispensar</button>
      </div>
    </div>,
    document.body
  );
}
