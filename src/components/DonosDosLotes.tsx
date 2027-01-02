// De quem é cada lote no mapa principal (26/12/2026). Vem da mesma conta do
// Monitoramento e se atualiza quando o servidor avisa que mudou.
import { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { buscaPorAviso, ouvirAvisos } from "../lib/avisosTela";
import { bolaDoMapaPrincipal, VERMELHO, PRETO, AMARELO_OUTROS, type CentralTela } from "../monitoramento/centralTela";
import { DesenhoBola, type Bola } from "../monitoramento/MapaToque";

export function useDonosDosLotes(ligado: boolean): CentralTela | null {
  const [central, setCentral] = useState<CentralTela | null>(null);
  useEffect(() => {
    if (!ligado) return;
    let vivo = true, texto = "";
    const ler = async () => {
      if (document.hidden) return;
      try {
        const r = await authFetch("/api/monitoramento/central");
        if (!r.ok) return;
        const j = await r.json();
        // Só troca quando mudou de verdade: trocar à toa redesenha o mapa.
        const t = JSON.stringify([j.lotes, j.corretores, j.comPdf]);
        if (vivo && t !== texto) { texto = t; setCentral(j); }
      } catch { /* fica com a cor de sempre */ }
    };
    void ler();
    // Só busca de novo quando um grupo marca lote ou um mapa é lido
    // (01/01/2027); antes perguntava a cada minuto.
    const [pedir, parar] = buscaPorAviso(() => void ler(), 10_000);
    const sair = ouvirAvisos((t) => { if (t === "marcacao" || t === "mapa_lido" || t === "voltou") pedir(); });
    return () => { vivo = false; sair(); parar(); };
  }, [ligado]);
  return central;
}

export function LegendaCorretores({ central, dev }: { central: CentralTela | null; dev: any }) {
  const cores = useMemo(
    () => new Set(((dev?.mapaPontos || []) as any[]).map((p) => bolaDoMapaPrincipal(central, dev, p)?.cor)),
    [central, dev]
  );
  if (!cores.has(PRETO) && !cores.has(AMARELO_OUTROS)) return null;
  const item = (k: string, bola: Bola, t: string) => (
    <span key={k} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-700">
      <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><DesenhoBola bola={bola} r={8} /></svg>{t}
    </span>
  );
  return (
    <div className="flex sm:flex-wrap overflow-x-auto max-sm:mr-[72px] gap-x-3 gap-y-1.5 bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-2.5 mb-4 shrink-0">
      {item("eu", { cor: PRETO }, "Você")}
      {item("outros", { cor: AMARELO_OUTROS }, "Outros corretores")}
      {item("sem", { cor: VERMELHO }, "Vendido")}
    </div>
  );
}
