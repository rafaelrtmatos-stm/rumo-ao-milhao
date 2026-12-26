import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { RESPIRO_TOPO_IOS, ehAppInstaladoIos } from "../whatsapp/areaSegura";

// GEO CORRETOR DENTRO DO RUMO (pedido do Rafael, 25/12/2026): é o próprio
// aplicativo, numa moldura — nada é copiado para cá. A tela de onde ele
// veio continua aberta por baixo: "voltar" só fecha a moldura.
export interface DestinoGeo {
  empId?: string;
  titulo?: string;
}

const FUNDO_TOPO = "linear-gradient(90deg,#033d20,#04512b)";

export const GeoCorretorDentro: React.FC<{ destino: DestinoGeo; onVoltar: () => void }> = ({ destino, onVoltar }) => {
  const [url, setUrl] = useState("");
  const [erro, setErro] = useState("");
  const [abriu, setAbriu] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  // O botão de voltar fica no cabeçalho do próprio Geo Corretor (25/12/2026:
  // "deve ser apenas um botão voltar"). O daqui só aparece enquanto ele não
  // abriu, para nunca faltar como sair.
  const [pronto, setPronto] = useState(false);
  const moldura = useRef<HTMLIFrameElement>(null);
  const voltar = useRef(onVoltar);
  voltar.current = onVoltar;
  useEffect(() => {
    const ouvir = (e: MessageEvent) => {
      if (!moldura.current || e.source !== moldura.current.contentWindow) return;
      if (e.data?.geoCorretor === "pronto") setPronto(true);
      if (e.data?.geoCorretor === "voltar") voltar.current();
    };
    window.addEventListener("message", ouvir);
    return () => window.removeEventListener("message", ouvir);
  }, []);

  useEffect(() => {
    let vivo = true;
    setErro("");
    setUrl("");
    setAbriu(false);
    setPronto(false);
    (async () => {
      const r = await authFetch("/api/geo-corretor/passe", { method: "POST" }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      if (!vivo) return;
      if (!r?.ok) return setErro(j.error || "Sem conexão. Confira a internet e tente de novo.");
      const p = new URLSearchParams({ token: j.passe });
      if (destino.empId) {
        p.set("emp", destino.empId);
        p.set("foco", "fotos");
      }
      setUrl(`${j.url}#rumo?${p}`);
    })();
    return () => {
      vivo = false;
    };
  }, [destino.empId, tentativa]);

  // A tela de baixo não rola enquanto a moldura está aberta, e arrastar a
  // barra ou o aviso não puxa a tela para cima (no iPhone só o overflow não
  // basta). O toque dentro do Geo Corretor não passa por aqui.
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const raiz = document.documentElement;
    const antes = [document.body.style.overflow, raiz.style.overflow];
    document.body.style.overflow = "hidden";
    raiz.style.overflow = "hidden";
    const segurar = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    const el = caixa.current;
    el?.addEventListener("touchmove", segurar, { passive: false });
    return () => {
      [document.body.style.overflow, raiz.style.overflow] = antes;
      el?.removeEventListener("touchmove", segurar);
    };
  }, []);
  // No app instalado do iPhone a faixa logo abaixo do relógio é desfocada.
  const respiro = ehAppInstaladoIos() ? RESPIRO_TOPO_IOS - 8 : 0; // o cabeçalho já tem 8px de folga

  return (
    <div ref={caixa} className="fixed inset-0 z-[9995] bg-white flex flex-col overflow-hidden overscroll-none" style={{ height: "100dvh" }} role="dialog" aria-modal="true" aria-label="Geo Corretor">
      {/* Só a faixa do relógio, na cor do cabeçalho do Geo Corretor. */}
      <div className="shrink-0" style={{ height: `calc(env(safe-area-inset-top, 0px) + ${respiro}px)`, background: FUNDO_TOPO }} />
      {!pronto && (
        <button
          onClick={onVoltar}
          aria-label="Voltar ao Rumo ao Milhão"
          className="absolute left-3 z-20 w-11 h-11 rounded-full bg-[#0b5a34] text-white flex items-center justify-center shadow-md ring-1 ring-white/30"
          style={{ top: `calc(env(safe-area-inset-top, 0px) + ${respiro + 8}px)` }}
        >
          <ArrowLeft size={22} />
        </button>
      )}
      <div className="flex-1 min-h-0 relative">
        {url && (
          <iframe
            ref={moldura}
            title="Geo Corretor"
            src={url}
            onLoad={() => setAbriu(true)}
            allow="clipboard-write; web-share; fullscreen; geolocation"
            allowFullScreen
            className="absolute inset-0 w-full h-full border-0"
          />
        )}
        {!abriu && !erro && (
          <div className="absolute inset-0 bg-white flex flex-col items-center justify-center gap-3 text-slate-600">
            <Loader2 size={28} className="animate-spin text-primary-main" />
            <p className="text-sm font-semibold">{destino.titulo ? `Abrindo a galeria: ${destino.titulo}` : "Abrindo o Geo Corretor"}</p>
          </div>
        )}
        {erro && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p role="alert" className="text-slate-700">{erro}</p>
            <button onClick={() => setTentativa((n) => n + 1)} className="px-6 h-12 rounded-2xl bg-primary-main text-white font-bold text-sm">Tentar de novo</button>
          </div>
        )}
      </div>
    </div>
  );
};
