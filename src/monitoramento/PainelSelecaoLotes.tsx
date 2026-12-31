// Opções dos lotes selecionados no Mapa por corretor (prévias aprovadas
// pelo Rafael, 31/12/2026): nada abre por cima do mapa. Os lotes ficam em
// UMA linha (o resto vira "+6"), dá pra pegar a quadra inteira de uma vez
// e as três situações aparecem no lugar dos botões.
import React, { useState } from "react";
import { ArrowLeft, Grid3x3, History, X } from "lucide-react";
import type { StatusBarraSelecao } from "../components/BarraSelecaoLotes";
import { avisosDaMudanca, chipsDaLinha, resumoDaSelecao, type ContaSelecao } from "./painelSelecao";

const OPCOES: { status: StatusBarraSelecao; rotulo: string; cor: string }[] = [
  { status: "disponivel", rotulo: "Disponível", cor: "#2563eb" },
  { status: "reservado", rotulo: "Reservado", cor: "#f59e0b" },
  { status: "indisponivel", rotulo: "Vendido", cor: "#dc2626" },
];

export function PainelSelecaoLotes({ itens: naOrdemDoToque, conta, info, quadra, onTirar, onFechar, onIniciarVenda, onMarcar, onReservar, onEditarQuemVendeu, historico, salvando, erro }: {
  itens: { k: string; quadra: string; lote: string }[];
  conta: ContaSelecao;
  /** Com um lote só: "reserva vencida de Daniel". */
  info: string;
  /** A quadra do último lote tocado e o que falta para ela inteira. */
  quadra: { nome: string; total: number; toda: boolean; filtrada: boolean; onVirar: () => void } | null;
  onTirar: (k: string) => void; onFechar: () => void; onIniciarVenda: () => void;
  onMarcar?: (s: StatusBarraSelecao) => void | Promise<void>; onReservar?: () => void; onEditarQuemVendeu?: () => void;
  /** Com um lote só: quem vendeu ou reservou, e quando. */
  historico?: React.ReactNode;
  salvando?: boolean; erro?: string;
}) {
  const [vista, setVista] = useState<"botoes" | "situacao" | "lotes" | "historico" | StatusBarraSelecao>("botoes");
  const itens = [...naOrdemDoToque].sort((a, b) => a.quadra.localeCompare(b.quadra, "pt", { numeric: true }) || a.lote.localeCompare(b.lote, "pt", { numeric: true }));
  const n = itens.length, quadras = [...new Set(itens.map((i) => i.quadra))];
  const inteira = quadras.length === 1 && !!quadra?.toda;
  const titulo = n === 1 ? `Q${itens[0].quadra}, LT${itens[0].lote}` : inteira ? `Quadra ${quadras[0]} inteira` : `${n} lotes`;
  const onde = quadras.length === 1 ? `Quadra ${quadras[0]}` : `Quadras ${quadras.slice(0, 4).join(", ")}${quadras.length > 4 ? "…" : ""}`;
  const sub = n === 1 ? info : inteira ? resumoDaSelecao(conta) : `${onde}: ${resumoDaSelecao(conta)}`;
  const { mostra, resto } = chipsDaLinha(itens, quadras.length === 1);
  const confirma = vista === "disponivel" || vista === "reservado" ? vista : null;
  const chip = (i: (typeof itens)[number]) => (
    <span key={i.k} className="inline-flex shrink-0 items-center rounded-full bg-slate-100 pl-2.5 text-sm font-bold text-slate-800">
      {quadras.length === 1 ? `L${i.lote}` : `Q${i.quadra} L${i.lote}`}
      <button type="button" disabled={salvando} onClick={() => onTirar(i.k)} aria-label={`Tirar Q${i.quadra} L${i.lote}`} className="flex h-9 w-7 items-center justify-center text-slate-500 disabled:opacity-50"><X size={14} /></button>
    </span>
  );
  const escolher = (s: StatusBarraSelecao) => {
    if (n > 1 && avisosDaMudanca(conta, s).length) { setVista(s); return; }
    setVista("botoes"); void onMarcar?.(s);
  };
  const sair = "shrink-0 min-h-[44px] rounded-full border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-700 flex items-center gap-1.5 disabled:opacity-50";
  const borda = "min-h-[52px] rounded-xl border-2 border-slate-800 bg-white px-1 text-[15px] font-bold leading-tight text-slate-900 active:bg-slate-50 disabled:opacity-50";
  return (
    <div data-painel-selecao="true" className="space-y-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-black leading-tight text-slate-900">{confirma ? `Marcar ${n} como ${confirma === "disponivel" ? "disponível" : "reservado"}?` : titulo}</p>
          <p className="truncate text-[13px] text-slate-600">{confirma ? titulo : sub}</p>
        </div>
        {vista === "botoes"
          ? <button type="button" disabled={salvando} onClick={onFechar} className={sair}><X size={16} />Fechar</button>
          : <button type="button" disabled={salvando} onClick={() => setVista(confirma ? "situacao" : "botoes")} className={sair}><ArrowLeft size={16} />Voltar</button>}
      </div>
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
      {vista === "historico" && historico ? (
        <div className="max-h-[42dvh] overflow-y-auto overscroll-contain">{historico}</div>
      ) : vista === "lotes" ? (
        <div className="flex max-h-[176px] flex-wrap content-start gap-1.5 overflow-y-auto overscroll-contain">{itens.map(chip)}</div>
      ) : vista === "situacao" ? (
        <div>
          <p className="text-[13px] font-semibold text-slate-500">{n === 1 ? "Marcar este lote como:" : `Marcar os ${n} lotes como:`}</p>
          {OPCOES.map((o) => (
            <button key={o.status} type="button" disabled={salvando} onClick={() => escolher(o.status)} className="flex w-full min-h-[50px] items-center gap-3 border-b border-slate-200 text-left text-base font-bold text-slate-900 last:border-0 active:bg-slate-50 disabled:opacity-50">
              <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: o.cor }} aria-hidden="true" />{o.rotulo}
            </button>
          ))}
        </div>
      ) : confirma ? (
        <>
          <div className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2.5 text-[15px] text-amber-900">{avisosDaMudanca(conta, confirma).map((a) => <p key={a}>{a}</p>)}</div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setVista("situacao")} className={borda}>Cancelar</button>
            <button type="button" disabled={salvando} onClick={() => { setVista("botoes"); void onMarcar?.(confirma); }} className="min-h-[52px] rounded-xl bg-[#4d7c2a] text-[15px] font-bold text-white disabled:opacity-50">Sim, marcar os {n}</button>
          </div>
        </>
      ) : (
        <>
          {n > 1 && (
            <div className="flex flex-nowrap items-center gap-1.5 overflow-hidden" data-linha-lotes="true">
              {mostra.map(chip)}
              {resto > 0 && <button type="button" onClick={() => setVista("lotes")} aria-label={`Ver mais ${resto} lotes`} className="ml-auto min-h-[36px] shrink-0 rounded-full bg-[#1f3010] px-3 text-sm font-bold text-white">+{resto} ▾</button>}
            </div>
          )}
          {quadra && quadra.total > 1 && (
            <button type="button" disabled={salvando} onClick={quadra.onVirar} className={`flex w-full min-h-[44px] items-center gap-2 rounded-xl border px-3 text-left text-sm font-bold disabled:opacity-50 ${quadra.toda ? "border-slate-300 bg-white text-slate-700" : "border-[#bcd9a8] bg-[#eef7e8] text-[#234d17]"}`}>
              <Grid3x3 size={16} aria-hidden="true" className="shrink-0" />
              <span className="flex-1">{quadra.toda ? `Tirar a seleção da quadra ${quadra.nome}` : `Selecionar a quadra ${quadra.nome} inteira`}</span>
              {!quadra.toda && <span className="font-semibold text-[#3f6b20]">{quadra.total} lotes{quadra.filtrada ? " do filtro" : ""}</span>}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {onReservar && <button type="button" disabled={salvando} onClick={onReservar} className="min-h-[52px] rounded-xl bg-[#f59e0b] text-[15px] font-bold text-white active:opacity-90 disabled:opacity-50">Reservar</button>}
            <button type="button" disabled={salvando} onClick={onIniciarVenda} className="min-h-[52px] rounded-xl bg-[#4d7c2a] text-[15px] font-bold text-white active:opacity-90 disabled:opacity-50">{salvando ? "Salvando…" : "Iniciar venda"}</button>
            {onEditarQuemVendeu && <button type="button" disabled={salvando} onClick={onEditarQuemVendeu} className={borda}>Editar quem vendeu</button>}
            {onMarcar && <button type="button" disabled={salvando} onClick={() => setVista("situacao")} className={borda}>Mudar situação</button>}
            {historico && <button type="button" disabled={salvando} onClick={() => setVista("historico")} className="col-span-2 flex min-h-[44px] items-center justify-center gap-2 text-sm font-bold text-slate-700"><History size={16} aria-hidden="true" />Ver histórico</button>}
          </div>
        </>
      )}
    </div>
  );
}
