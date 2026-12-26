// De quem é cada lote no mapa principal (26/12/2026). Vem da mesma conta do
// Monitoramento e se atualiza sozinho enquanto o mapa está aberto.
import { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { bolaDoMapaPrincipal, VERMELHO, type CentralTela } from "../monitoramento/centralTela";
import { COR_DO_DONO } from "../monitoramento/coresCorretor";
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
    const id = window.setInterval(ler, 60_000);
    return () => { vivo = false; window.clearInterval(id); };
  }, [ligado]);
  return central;
}

export function LegendaCorretores({ central, dev }: { central: CentralTela | null; dev: any }) {
  const nomes = useMemo(() => {
    const conta = new Map<string, number>();
    for (const p of (dev?.mapaPontos || []) as any[]) {
      const b = bolaDoMapaPrincipal(central, dev, p);
      if (b) conta.set(b.cor, (conta.get(b.cor) || 0) + 1);
    }
    return (central?.corretores || []).filter((c) => conta.has(c.cor)).sort((a, b) => conta.get(b.cor)! - conta.get(a.cor)!);
  }, [central, dev]);
  if (!nomes.length) return null;
  const primeiro = (n: string) => {
    const p = n.split(" ");
    return nomes.filter((c) => c.nome.split(" ")[0].toLowerCase() === p[0].toLowerCase()).length > 1 ? p.slice(0, 2).join(" ") : p[0];
  };
  const item = (k: string, bola: Bola, t: string) => (
    <span key={k} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-slate-700">
      <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true"><DesenhoBola bola={bola} r={8} /></svg>{t}
    </span>
  );
  return (
    <div className="flex sm:flex-wrap overflow-x-auto max-sm:mr-[72px] gap-x-3 gap-y-1.5 bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-2.5 mb-4 shrink-0">
      {item("pdf", { cor: nomes[0].cor, metade: VERMELHO }, "Confirmado no PDF")}
      {nomes.map((c) => item(c.id, { cor: c.cor }, c.cor === COR_DO_DONO ? "Você" : primeiro(c.nome)))}
      {item("sem", { cor: VERMELHO }, "Vendido, sem corretor")}
    </div>
  );
}
