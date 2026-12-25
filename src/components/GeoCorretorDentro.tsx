import React, { useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { authFetch } from "../lib/authFetch";

// GEO CORRETOR DENTRO DO RUMO (pedido do Rafael, 25/12/2026): é o próprio
// aplicativo, numa moldura — nada é copiado para cá. A tela de onde ele
// veio continua aberta por baixo: "voltar" só fecha a moldura.
export interface DestinoGeo {
  empId?: string;
  titulo?: string;
}

export const GeoCorretorDentro: React.FC<{ destino: DestinoGeo; onVoltar: () => void }> = ({ destino, onVoltar }) => {
  const [url, setUrl] = useState("");
  const [erro, setErro] = useState("");
  const [abriu, setAbriu] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setErro("");
    setUrl("");
    setAbriu(false);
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

  // A tela de baixo não rola enquanto a moldura está aberta.
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[9995] bg-white flex flex-col" style={{ height: "100dvh" }} role="dialog" aria-modal="true" aria-label="Geo Corretor">
      <div className="bg-[#1a4a1a] text-white shrink-0" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <button onClick={onVoltar} className="w-full h-12 px-3 flex items-center gap-2 text-left active:bg-white/10">
          <ArrowLeft size={20} className="shrink-0" />
          <span className="font-bold text-[15px] whitespace-nowrap">Voltar ao Rumo ao Milhão</span>
        </button>
      </div>
      <div className="flex-1 min-h-0 relative">
        {url && (
          <iframe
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
