// Peças da tela do Monitoramento.
import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { DesenhoBola, type Bola } from "./MapaToque";

/** Quadro que encolhe para uma linha; `chave` lembra neste aparelho.
 *  Estado CONTROLADO opcional (29/12/2026, correção do mapa fora do
 *  cartão): quem precisa esconder/mostrar OUTRAS peças junto com o
 *  corpo do cartão (o Mapa por corretor: o mapa e a continuação
 *  vivem FORA do cartão) passa `fechado`/`onVirar` e guarda o estado
 *  — com a mesma chave de localStorage de sempre. Sem as props, o
 *  cartão cuida do próprio estado, como todos os outros. */
export function Cartao({ chave, titulo, tituloFechado, resumo, extra, children, fechado: fechadoFora, onVirar: onVirarFora }: { chave: string; titulo: React.ReactNode; tituloFechado?: React.ReactNode; resumo?: React.ReactNode; extra?: React.ReactNode; children: React.ReactNode; fechado?: boolean; onVirar?: () => void }) {
  const guarda = `monitoramento-${chave}-fechado`;
  const [fechadoInt, setFechadoInt] = useState(() => { try { return localStorage.getItem(guarda) === "1"; } catch { return false; } });
  const controlado = fechadoFora !== undefined;
  const fechado = controlado ? fechadoFora : fechadoInt;
  const virar = () => {
    if (controlado) { onVirarFora?.(); return; }
    const v = !fechadoInt; setFechadoInt(v); try { localStorage.setItem(guarda, v ? "1" : "0"); } catch { /* sem espaço */ }
  };
  // overflow visível: no celular o CSS global do App põe overflow-x
  // hidden em toda <section>, o que cortava o calendário do período.
  return (
    <section style={{ overflow: "visible" }} className="bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-2">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1">
          <button type="button" aria-expanded={!fechado} onClick={virar} className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left">
            <span className="min-w-0 text-base font-bold text-slate-900">{(fechado && tituloFechado) || titulo}{fechado && resumo && <span className="block text-[13px] font-normal text-slate-600 truncate">{resumo}</span>}</span>
            <ChevronDown size={22} aria-hidden="true" className={`shrink-0 text-slate-600 ${fechado ? "" : "rotate-180"}`} />
          </button>
        </h3>
        {!fechado && extra}
      </div>
      {!fechado && <div className="pt-1.5 pb-2">{children}</div>}
    </section>
  );
}
export function Chave({ on, nome, onMudar, disabled, pequena }: { on: boolean; nome: string; onMudar: (v: boolean) => void; disabled?: boolean; /** Versão menor (42×24), pra linha de controles enxuta do Mapa por corretor (01/01/2027). Sem a prop, o tamanho é o de sempre. */ pequena?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={nome} disabled={disabled} onClick={() => onMudar(!on)}
      className={`shrink-0 ${pequena ? "w-[42px] h-[24px]" : "w-[52px] h-8"} rounded-full p-[3px] transition-colors disabled:opacity-50 ${on ? "bg-[#4d7c2a]" : "bg-slate-300"}`}>
      <span className={`block ${pequena ? "w-[18px] h-[18px]" : "w-[26px] h-[26px]"} rounded-full bg-white shadow transition-transform ${on ? (pequena ? "translate-x-[18px]" : "translate-x-5") : ""}`} />
    </button>
  );
}
export const Opcao = ({ titulo, texto, children }: { titulo: string; texto?: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-3 py-2.5 border-t border-slate-100 first:border-t-0">
    <div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{titulo}</p>{texto && <p className="text-xs text-slate-500">{texto}</p>}</div>
    {children}
  </div>
);
export function Pilula({ on, onClick, children, vermelho, disabled }: { on?: boolean; onClick?: () => void; children: React.ReactNode; vermelho?: boolean; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      className={`min-h-[40px] rounded-full px-3.5 text-[13px] font-semibold border disabled:opacity-50 ${on ? "bg-[#1f3010] text-white border-[#1f3010]" : `bg-white border-slate-300 ${vermelho ? "text-red-700" : "text-slate-800"}`}`}>
      {children}
    </button>
  );
}
export function Abas({ itens, valor, onMudar }: { itens: { v: string; t: React.ReactNode }[]; valor: string; onMudar: (v: string) => void }) {
  return (
    <div role="tablist" className="grid grid-flow-col auto-cols-fr gap-1 bg-slate-200/80 rounded-2xl p-1">
      {itens.map((i) => (
        <button key={i.v} type="button" role="tab" aria-selected={valor === i.v} onClick={() => onMudar(i.v)}
          className={`min-h-[42px] rounded-xl text-sm font-bold ${valor === i.v ? "bg-[#1f3010] text-white" : "text-slate-600"}`}>{i.t}</button>
      ))}
    </div>
  );
}
export const MiniBola = ({ bola }: { bola: Bola }) => (
  <svg width={20} height={20} viewBox="-10 -10 20 20" className="shrink-0"><DesenhoBola bola={bola} r={bola.marca === "contando" ? 6.6 : 8.6} /></svg>
);

export interface OpcaoFiltro { v: string; t: string; n?: number; cor?: string }
/** Botão que abre a lista de escolhas embaixo; várias de uma vez. */
export function BotaoFiltro({ nome, valor, aberto, ativo, onClick }: { nome: string; valor: string; aberto: boolean; ativo: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-expanded={aberto} onClick={onClick}
      className={`relative w-full min-h-[50px] rounded-2xl border bg-white pl-3 pr-7 py-1.5 text-left ${aberto ? "border-[#1f3010] border-2" : ativo ? "border-[#4d7c2a]" : "border-slate-300"}`}>
      <span className="block text-[11px] text-slate-500">{nome}</span>
      <span className="block text-[13px] font-bold text-slate-900 truncate">{valor}</span>
      <ChevronDown size={16} className={`absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 ${aberto ? "rotate-180" : ""}`} />
    </button>
  );
}
export function ListaEscolhas({ opcoes, escolhidos, onMudar, onPronto }: { opcoes: OpcaoFiltro[]; escolhidos: string[]; onMudar: (v: string[]) => void; onPronto: () => void }) {
  const linha = (marcado: boolean, mudar: () => void, t: string, k: string, n?: number, cor?: string) => (
    <label key={k} className="flex items-center gap-2.5 min-h-[44px] border-b border-slate-200/70 cursor-pointer">
      <input type="checkbox" checked={marcado} onChange={mudar} className="w-5 h-5 accent-[#4d7c2a]" />
      {cor && <span className="w-3.5 h-3.5 rounded-full border border-slate-300" style={{ background: cor }} />}
      <span className="flex-1 text-sm font-semibold text-slate-900">{t}</span>
      {n !== undefined && <span className="text-xs text-slate-500">{n}</span>}
    </label>
  );
  return (
    <div className="rounded-2xl bg-slate-50 px-3 pb-3 mt-2">
      {linha(!escolhidos.length, () => onMudar([]), "Todos", "*")}
      {opcoes.map((o) => linha(escolhidos.includes(o.v), () => onMudar(escolhidos.includes(o.v) ? escolhidos.filter((x) => x !== o.v) : [...escolhidos, o.v]), o.t, o.v, o.n, o.cor))}
      <button type="button" onClick={onPronto} className="mt-3 w-full min-h-[44px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900">Pronto</button>
    </div>
  );
}
export function EscolhaPeriodo({ periodos, valor, de, ate, onMudar }: { periodos: readonly string[]; valor: string; de: string; ate: string; onMudar: (p: { periodo?: string; de?: string; ate?: string }) => void }) {
  return (
    <div className="rounded-2xl bg-slate-50 p-3 mt-2">
      <div className="flex flex-wrap gap-2">{periodos.map((p) => <Pilula key={p} on={valor === p} onClick={() => onMudar({ periodo: p })}>{p}</Pilula>)}</div>
      {valor === "Personalizado" && (
        <div className="grid grid-cols-2 gap-2 mt-3">
          {([["De", de, "de"], ["Até", ate, "ate"]] as const).map(([t, v, k]) => (
            <label key={k} className="text-xs text-slate-500">{t}
              <input type="date" value={v} onChange={(e) => onMudar({ [k]: e.target.value })} className="block w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-900" />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
export function Selecao({ nome, valor, opcoes, onMudar }: { nome: string; valor: string; opcoes: { v: string; t: string }[]; onMudar: (v: string) => void }) {
  return (
    <label className="block min-w-0 text-xs text-slate-500">{nome}
      <select value={valor} onChange={(e) => onMudar(e.target.value)} className="mt-0.5 block w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-900">
        {opcoes.map((o) => <option key={o.v} value={o.v}>{o.t}</option>)}
      </select>
    </label>
  );
}
/** Mostra os primeiros e um botão com o total. */
export function VerTodos<T>({ itens, primeiros, render }: { itens: T[]; primeiros: number; render: (i: T) => React.ReactNode }) {
  const [todos, setTodos] = useState(false);
  return (
    <>
      {(todos ? itens : itens.slice(0, primeiros)).map(render)}
      {itens.length > primeiros && (
        <button type="button" onClick={() => setTodos((v) => !v)} className="mt-3 w-full min-h-[44px] rounded-full border border-slate-300 bg-white text-sm font-bold text-slate-900">
          {todos ? "Mostrar menos" : `Ver todos (${itens.length})`}
        </button>
      )}
    </>
  );
}
