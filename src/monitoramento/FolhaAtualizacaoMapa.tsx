// Folha "Atualização do mapa" (prévia aprovada pelo Rafael, 01/01/2027):
// abre no cartãozinho do Último PDF. Atualizar agora, em horários ou
// automática, cada mapa com a sua escolha; o importar continua aqui.
import React, { useEffect, useState } from "react";
import { RefreshCw, Upload, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { DIAS, QUANDO_PADRAO, erroDaEscolha, mudarVezes, resumoDaEscolha } from "./atualizacaoMapa";
import type { QuandoAtualiza } from "./centralTela";

/** Barra que anda enquanto o servidor trabalha. O tempo é estimado: ela
 *  para perto do fim e some quando a resposta chega. */
export function BarraCarregando({ passos, grande }: { passos: string[]; grande?: boolean }) {
  const [s, setS] = useState(0);
  useEffect(() => { const t = setInterval(() => setS((x) => x + 0.4), 400); return () => clearInterval(t); }, []);
  const pct = Math.round(92 * (1 - Math.exp(-s / 6)));
  return (
    <div className={grande ? "text-center" : "mb-2"}>
      <p role="status" className={grande ? "text-[15px] font-bold text-slate-900" : "text-xs font-semibold text-slate-600"}>{passos[Math.min(passos.length - 1, Math.floor(s / 4))]}</p>
      <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-[#4d7c2a] transition-all duration-500" style={{ width: `${Math.max(6, pct)}%` }} /></div>
    </div>
  );
}

const Escolhas = ({ itens, ligado, onTocar }: { itens: string[]; ligado: (i: number) => boolean; onTocar: (i: number) => void }) => (
  <div className="flex gap-1.5">
    {itens.map((t, i) => (
      <button key={t} type="button" aria-pressed={ligado(i)} onClick={() => onTocar(i)}
        className={`min-h-[44px] min-w-0 flex-1 rounded-xl border text-[13px] font-semibold ${ligado(i) ? "border-[#2d5016] bg-[#2d5016] text-white" : "border-slate-300 bg-white text-slate-800"}`}>{t}</button>
    ))}
  </div>
);
const Rotulo = ({ children }: { children: React.ReactNode }) => <p className="mb-1.5 mt-3.5 text-[13px] font-bold text-slate-600">{children}</p>;

export function FolhaAtualizacaoMapa({ emp, nome, inicial, temNovo, onFechar, onSalvo, onAtualizar, onImportar }: {
  emp: string; nome: string; inicial?: QuandoAtualiza; temNovo: boolean;
  onFechar: () => void;
  /** Gravou a escolha; true quando acabou de ligar a automática. */
  onSalvo: (ligouAuto: boolean) => void;
  onAtualizar: () => void; onImportar: () => void;
}) {
  const vencida = !!inicial && inicial.modo === "auto" && !!inicial.ate && Date.parse(inicial.ate) <= Date.now();
  const comeco: QuandoAtualiza = { ...QUANDO_PADRAO, ...inicial, ...(vencida ? { modo: "manual" as const, ate: null } : {}) };
  const [q, setQ] = useState(comeco);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const mudou = JSON.stringify(q) !== JSON.stringify(comeco);
  const em24h = () => new Date(Date.now() + 24 * 3600_000).toISOString();
  const falta = erroDaEscolha(q);
  const salvar = async () => {
    if (falta || salvando) return;
    setSalvando(true); setErro("");
    try {
      const resp = await authFetch("/api/monitoramento/mapa/quando", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ emp, quando: q }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok || !j?.ok) throw new Error(j?.error || "Não consegui salvar. Tente de novo.");
      onFechar();
      onSalvo(q.modo === "auto" && comeco.modo !== "auto");
    } catch (e: any) {
      setErro(/Failed to fetch|Load failed|NetworkError/i.test(e?.message || "") ? "A internet falhou. Tente de novo." : e?.message || "Não consegui salvar.");
      setSalvando(false);
    }
  };
  const modos: [QuandoAtualiza["modo"], string, string][] = [
    ["manual", "Só quando eu tocar", "Não atualiza sozinho"],
    ["horas", "Em horários", "Uma, duas ou três vezes por dia"],
    ["auto", "Automática", "Sempre que chegar PDF novo no grupo"],
  ];
  return (
    <div className="fixed inset-0 z-[100000] flex items-end justify-center">
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-slate-950/50" />
      <div role="dialog" aria-modal="true" aria-label="Atualização do mapa" className="relative w-full max-w-lg rounded-t-3xl bg-white p-4 shadow-2xl max-h-[88dvh] overflow-y-auto" style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))" }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0"><h3 className="text-base font-bold text-slate-900">Atualização do mapa</h3><p className="mt-0.5 text-[13px] text-slate-500">Vale só para {nome}</p></div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="h-11 w-11 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-700"><X size={18} /></button>
        </div>
        {temNovo && <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">Tem mapa novo no grupo.</p>}
        <button type="button" onClick={onAtualizar} className="mt-3 w-full min-h-[52px] rounded-xl bg-[#2d5016] text-[15px] font-bold text-white flex items-center justify-center gap-2"><RefreshCw size={18} aria-hidden="true" />Atualizar agora</button>
        <Rotulo>Quando atualizar sozinho</Rotulo>
        <div className="space-y-2">
          {modos.map(([m, t, s]) => (
            <button key={m} type="button" aria-pressed={q.modo === m} onClick={() => setQ({ ...q, modo: m, ate: m === "auto" ? em24h() : null })}
              className={`block w-full min-h-[58px] rounded-2xl border-2 px-3.5 py-2 text-left ${q.modo === m ? "border-[#4d7c2a] bg-[#eef7e8]" : "border-slate-200 bg-white"}`}>
              <span className="block text-[15px] font-bold text-slate-900">{t}</span><span className="block text-[13px] text-slate-500">{s}</span>
            </button>
          ))}
        </div>
        {q.modo === "horas" && (
          <>
            <Rotulo>Vezes por dia</Rotulo>
            <Escolhas itens={["1 vez", "2 vezes", "3 vezes"]} ligado={(i) => q.horas.length === i + 1} onTocar={(i) => setQ({ ...q, horas: mudarVezes(q.horas, i + 1) })} />
            <Rotulo>Horários</Rotulo>
            <div className="flex gap-1.5">
              {q.horas.map((h, i) => <input key={i} type="time" aria-label={`Horário ${i + 1}`} value={h} onChange={(e) => setQ({ ...q, horas: q.horas.map((x, n) => (n === i ? e.target.value : x)) })} className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-1 text-center text-base font-semibold text-slate-900" />)}
            </div>
          </>
        )}
        {q.modo === "auto" && (<><Rotulo>Deixar ligada</Rotulo><Escolhas itens={["24 horas", "Até eu desligar"]} ligado={(i) => (i === 0) === !!q.ate} onTocar={(i) => setQ({ ...q, ate: i === 0 ? em24h() : null })} /></>)}
        {q.modo !== "manual" && (<><Rotulo>Dias da semana</Rotulo><Escolhas itens={DIAS} ligado={(i) => q.dias.includes(i)} onTocar={(i) => setQ({ ...q, dias: q.dias.includes(i) ? q.dias.filter((x) => x !== i) : [...q.dias, i].sort() })} /></>)}
        <p aria-live="polite" className={`mt-3.5 rounded-xl px-3 py-2.5 text-sm font-semibold ${falta ? "bg-red-50 text-red-800" : "bg-[#eef7e8] text-[#234d17]"}`}>{falta || resumoDaEscolha(q)}</p>
        {erro && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{erro}</p>}
        {mudou && <button type="button" disabled={salvando} onClick={() => void salvar()} className="mt-3 w-full min-h-[50px] rounded-xl bg-[#1f3010] text-[15px] font-bold text-white disabled:opacity-60">{salvando ? "Salvando…" : "Salvar escolha"}</button>}
        <button type="button" onClick={onImportar} className="mt-3 w-full min-h-[48px] rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 flex items-center justify-center gap-2"><Upload size={16} aria-hidden="true" />Importar mapa ou conversa</button>
        <p className="mt-2 text-xs text-slate-500">O PDF novo é lido direto do WhatsApp e não fica guardado.</p>
      </div>
    </div>
  );
}
