// Período do "Mapa por corretor" (aprovado pelo Rafael em 26/12/2026):
// janelinha clara no lugar da lista do aparelho.
// Redesenho de 29/12/2026 (prévia aprovada): o campo virou um BOTÃO
// DE DATA compacto (ícone de calendário + nome do período) na linha
// única de controles do painel, e os atalhos moram EMBAIXO do
// calendário: Tudo · Hoje · 7 dias · 30 dias.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calendar } from "lucide-react";
import { diaDe } from "./centralTela";

export type Per = { periodo: string; de: string; ate: string };
export const PER_TUDO: Per = { periodo: "Tudo", de: "", ate: "" };
const dm = (x: string) => x.split("-").reverse().slice(0, 2).join("/");
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
/** "Hoje", "23/12" ou "23/12 a 25/12". */
export const nomeDoPeriodo = (p: Per) => (p.periodo !== "Personalizado" ? p.periodo : p.de === p.ate ? dm(p.de) : `${dm(p.de)} a ${dm(p.ate)}`);
/** "Hoje, 26/12" ou "24/12". */
export const tituloDoDia = (x: string, agora: number) => (x === diaDe(agora) ? `Hoje, ${dm(x)}` : x === diaDe(agora - 86_400_000) ? `Ontem, ${dm(x)}` : dm(x));
/** Escolhe o período: atalhos em cima e um calendário com quantos lotes tem em cada dia. */
export function CampoPeriodo({ per, dias, agora, total, onMudar }: { per: Per; dias: [string, number][]; agora: number; total: number; onMudar: (p: Per) => void }) {
  const [aberto, setAberto] = useState(false);
  const hoje = diaDe(agora);
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [inicio, setInicio] = useState("");
  const caixa = useRef<HTMLDivElement>(null), painel = useRef<HTMLDivElement>(null);
  const qtd = useMemo(() => new Map(dias), [dias]);
  useEffect(() => {
    if (!aberto) return;
    painel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const fora = (e: Event) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("pointerdown", fora); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);
  const proprio = per.periodo === "Personalizado";
  const nome = nomeDoPeriodo(per);
  const [a, m] = mes.split("-").map(Number);
  const vazios = new Date(Date.UTC(a, m - 1, 1)).getUTCDay(), ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const andar = (n: number) => setMes(new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7));
  const tocar = (x: string) => {
    if (inicio && inicio !== x) { const [de, ate] = [inicio, x].sort(); onMudar({ periodo: "Personalizado", de, ate }); setInicio(""); }
    else { onMudar({ periodo: "Personalizado", de: x, ate: x }); setInicio(x); }
  };
  return (
    // Sem "relative": o calendário se centraliza na linha inteira de
    // controles (que é relative), senão sai pela esquerda no celular.
    <div ref={caixa} className="min-w-0 flex-1 flex">
      <button type="button" aria-haspopup="dialog" aria-expanded={aberto} aria-label={`Período: ${nome}`} onClick={() => { setInicio(""); setMes((proprio ? per.ate : hoje).slice(0, 7)); setAberto((v) => !v); }} className="w-full min-h-[36px] h-full rounded-lg border border-slate-300 bg-white px-2 text-[13px] font-semibold text-slate-900 flex items-center gap-1">
        <Calendar size={16} aria-hidden="true" className="shrink-0 text-[#4d7c2a]" />
        <span className="truncate">{nome}{per.periodo !== "Tudo" && <span className="text-slate-500"> ({total})</span>}</span>
      </button>
      {aberto && (
        <div ref={painel} role="dialog" aria-label="Escolher período" className="mon-vj">
          <p className="text-[15px] font-extrabold text-slate-900">Período</p>
          <div className="flex items-center justify-between mt-1">
            <button type="button" aria-label="Mês anterior" onClick={() => andar(-1)} className="mon-vn">‹</button>
            <p className="text-sm font-bold text-slate-900">{MESES[m - 1]} {a}</p>
            <button type="button" aria-label="Próximo mês" disabled={mes >= hoje.slice(0, 7)} onClick={() => andar(1)} className="mon-vn">›</button>
          </div>
          <div className="mon-vk">
            {["D", "S", "T", "Q", "Q", "S", "S"].map((x, i) => <span key={i} className="mon-vs">{x}</span>)}
            {Array.from({ length: vazios }, (_, i) => <span key={`v${i}`} />)}
            {Array.from({ length: ultimo }, (_, i) => {
              const x = `${mes}-${String(i + 1).padStart(2, "0")}`, q = qtd.get(x) || 0;
              const ponta = proprio && (x === per.de || x === per.ate), meio = proprio && x > per.de && x < per.ate;
              return <button key={x} type="button" disabled={x > hoje} aria-pressed={ponta || meio} aria-label={`${dm(x)}, ${q} lotes`} onClick={() => tocar(x)} className={`mon-vd ${ponta ? "on" : meio ? "meio" : ""} ${x === hoje ? "hoje" : ""}`}><b>{i + 1}</b><small>{q || ""}</small></button>;
            })}
          </div>
          <div className="grid grid-cols-4 gap-1.5 mt-2">
            {["Tudo", "Hoje", "7 dias", "30 dias"].map((x) => <button key={x} type="button" aria-pressed={per.periodo === x} onClick={() => { onMudar({ periodo: x, de: "", ate: "" }); setAberto(false); }} className={`mon-va ${per.periodo === x ? "on" : ""}`}>{x}</button>)}
          </div>
          <div className="flex items-center justify-between gap-2 mt-2">
            <p className="text-xs text-slate-600">{inicio ? "Para um período, toque no outro dia." : "Número verde: lotes no dia."}</p>
            <button type="button" onClick={() => setAberto(false)} className="mon-va on shrink-0 px-[18px]">Pronto</button>
          </div>
        </div>
      )}
    </div>
  );
}
