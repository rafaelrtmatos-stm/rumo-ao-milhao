// Venda em cima da reserva feita no site (26/12/2026, prévia aprovada
// pelo Rafael): faixa com quem reservou e as perguntas de quem fica.
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { authFetch } from "../lib/authFetch";
import type { Diferenca, ReservaSite } from "../lib/reservaCliente";

/** Nunca segura a venda: sem resposta em 5 s, segue sem reserva. */
async function chamar(caminho: string, corpo?: unknown): Promise<any> {
  const r = await authFetch(`/api/reservas-site${caminho}`, { ...(corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {}), signal: AbortSignal.timeout(5000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error || "Não consegui ler a reserva."), { status: r.status });
  return j;
}
export const buscarReservaDoLote = (emp: string, lotes: string[]): Promise<ReservaSite | null> =>
  chamar(`?emp=${encodeURIComponent(emp)}&lotes=${encodeURIComponent(lotes.join(","))}`).then((j) => j.reserva || null).catch(() => null);
export const buscarReserva = (codigo: string): Promise<ReservaSite> => chamar(`/${encodeURIComponent(codigo)}`).then((j) => j.reserva);
export const buscarTrocadas = (): Promise<Record<string, string>> =>
  chamar("?trocadas=1").then((j) => Object.fromEntries((j.trocadas || []).map((t: any) => [t.venda_id, t.nome]))).catch(() => ({}));
export const fecharReserva = (codigo: string, situacao: "vendida" | "trocada", vendaId: string, lotes: string[]) =>
  chamar(`/${codigo}`, { situacao, vendaId, lotes }).catch((e) => console.warn("[reserva] não fechou:", e?.message));

// O link da mensagem abre antes do login: o código espera aqui.
const CHAVE = "continuar-reserva";
export function guardarCodigoDoLink() {
  try {
    const u = new URL(window.location.href), c = u.searchParams.get("continuar");
    if (!c) return;
    if (/^[a-z0-9]{24}$/.test(c)) sessionStorage.setItem(CHAVE, c);
    u.searchParams.delete("continuar");
    window.history.replaceState({}, "", u.pathname + u.search + u.hash);
  } catch { /* sem armazenamento */ }
}
export function pegarCodigoDoLink(): string {
  try { const c = sessionStorage.getItem(CHAVE) || ""; sessionStorage.removeItem(CHAVE); return c; } catch { return ""; }
}
/** Só espia (NÃO consome): existe código de continuar guardado deste link?
 *  A tela pública do link usa isto pra saber que a visita veio da
 *  mensagem de reserva — quem consome o código é o App, depois do login. */
export function temCodigoDoLinkGuardado(): boolean {
  try { return /^[a-z0-9]{24}$/.test(sessionStorage.getItem(CHAVE) || ""); } catch { return false; }
}

export type PerguntaReserva =
  | { tipo: "lote"; quem: string; lote: string; quando: string; continuar: () => void; outro: () => void; fechar: () => void }
  | { tipo: "quem"; quem: string; novo: string; lote: string; quando: string; manter: () => void; trocar: () => void; fechar: () => void }
  | { tipo: "dados"; quem: string; difs: Diferenca[]; usar: (ficaDaReserva: string[]) => void; fechar: () => void };

const primeiro = (n: string) => { const p = n.trim().split(/\s+/)[0] || "cliente"; return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase(); };
const cheio = "w-full min-h-[54px] rounded-2xl bg-primary-main text-primary-contrast text-[17px] font-semibold px-4 mt-2.5";
const vazado = "w-full min-h-[54px] rounded-2xl bg-white border border-slate-300 text-slate-800 text-[17px] font-semibold px-4 mt-2.5";
const leve = "w-full min-h-[50px] text-slate-600 text-[17px] font-semibold px-4 mt-1";

export function PerguntaDaReserva({ p }: { p: PerguntaReserva }) {
  const [fica, setFica] = useState<string[]>([]);
  useEffect(() => { const t = (e: KeyboardEvent) => e.key === "Escape" && p.fechar(); window.addEventListener("keydown", t); return () => window.removeEventListener("keydown", t); }, [p]);
  return createPortal(
    <div className="fixed inset-0 z-[230] bg-slate-900/50 flex items-end sm:items-center justify-center">
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-reserva" className="bg-white w-full sm:max-w-lg rounded-t-[26px] sm:rounded-[26px] px-[18px] pt-[22px] max-h-[88dvh] overflow-y-auto text-slate-800" style={{ paddingBottom: "calc(16px + env(safe-area-inset-bottom))" }}>
        <h2 id="titulo-reserva" className="text-[21px] leading-tight font-bold break-words">
          {p.tipo === "lote" ? p.lote : p.tipo === "quem" ? `Este lote está reservado para ${p.quem}` : `É o mesmo cliente: ${p.quem}`}
        </h2>
        <p className="text-[16px] text-slate-600 mt-1.5">
          {p.tipo === "lote" ? <>Reservado por <b>{p.quem}</b> {p.quando}, pelo site.</> : p.tipo === "quem" ? `${p.lote}. Reservou ${p.quando}. Quem fica na venda?` : `${p.difs.length === 1 ? "Um dado está diferente" : "Alguns dados estão diferentes"}. Toque no que vale.`}
        </p>
        {p.tipo === "lote" && <>
          <button type="button" className={cheio} onClick={p.continuar}>Continuar a venda de {primeiro(p.quem)}</button>
          <button type="button" className={vazado} onClick={p.outro}>Vender para outro cliente</button>
          <button type="button" className={leve} onClick={p.fechar}>Fechar</button>
        </>}
        {p.tipo === "quem" && <>
          <button type="button" className={cheio} onClick={p.manter}>Manter {primeiro(p.quem)}</button>
          <button type="button" className={vazado} onClick={p.trocar}>Trocar por {primeiro(p.novo)}</button>
          <button type="button" className={leve} onClick={p.fechar}>Cancelar</button>
        </>}
        {p.tipo === "dados" && <>
          <div className="mt-3">{p.difs.map((d) => (
            <div key={d.campo} className="border-t border-slate-200 py-3">
              <span className="text-[14.5px] text-slate-600">{d.rotulo}</span>
              <div className="grid grid-cols-2 gap-2 mt-1.5">{([["Na reserva", d.reserva, true], ["Agora", d.novo, false]] as const).map(([r, v, daReserva]) => {
                const on = fica.includes(d.campo) === daReserva;
                return <button key={r} type="button" aria-pressed={on} onClick={() => setFica((a) => (daReserva ? [...new Set([...a, d.campo])] : a.filter((c) => c !== d.campo)))} className={`min-h-[58px] rounded-xl px-2.5 py-2 text-left text-[15.5px] break-words min-w-0 ${on ? "border-2 border-primary-main bg-primary-main/10" : "border border-slate-300"}`}><span className="block text-[13px] text-slate-600">{r}</span>{v}</button>;
              })}</div>
            </div>))}
          </div>
          <button type="button" className={cheio} onClick={() => p.usar(fica)}>Usar estes dados</button>
          <button type="button" className={leve} onClick={p.fechar}>Cancelar</button>
        </>}
      </div>
    </div>, document.body);
}

export function FaixaDaReserva({ quem, lote, quando, estado, continuar, outro }: { quem: string; lote: string; quando: string; estado: "" | "manter" | "trocar"; continuar: () => void; outro: () => void }) {
  return (
    <div className="rounded-[18px] border border-amber-300 bg-amber-50 px-4 py-3.5 mb-5">
      <b className="block text-[17px] font-semibold text-slate-800 break-words">{estado === "manter" ? `Venda da reserva de ${quem}` : estado === "trocar" ? "Venda para outro cliente" : `Reservado por ${quem}`}</b>
      <span className="block text-[14.5px] text-amber-900">{estado === "trocar" ? `${lote} estava reservado para ${quem}. Isso fica no Histórico de Vendas.` : `${lote}. Reservou ${quando}, pelo site.`}</span>
      <span className="flex flex-wrap gap-x-5">
        {estado !== "manter" && <button type="button" onClick={continuar} className="min-h-[44px] font-semibold text-primary-main underline text-left">{estado === "trocar" ? `Voltar para ${primeiro(quem)}` : `Continuar a venda de ${primeiro(quem)}`}</button>}
        {estado !== "trocar" && <button type="button" onClick={outro} className="min-h-[44px] font-semibold text-primary-main underline text-left">Vender para outro cliente</button>}
      </span>
    </div>
  );
}
