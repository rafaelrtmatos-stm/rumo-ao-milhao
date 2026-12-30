// ─────────────────────────────────────────────────────────────────────────────
// Barra da seleção múltipla de bolinhas (pedido do Rafael, 27/12/2026,
// prévias aprovadas): a MESMA barra nos dois mapas internos —
// Monitoramento (Mapa por corretor) e Ver Mapa (Empreendimentos) —
// igual à barra do cliente no mapa de reservas: os lotes escolhidos
// em chips (tira um no ×), "Limpar" sai do modo, de um lado "Opções"
// (Marcar como disponível / reservado / vendido) e do outro o botão
// verde "Iniciar venda" com os lotes escolhidos.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState } from "react";
import { X } from "lucide-react";

export type StatusBarraSelecao = "disponivel" | "reservado" | "indisponivel";

export interface ItemBarraSelecao {
  chave: string;
  /** Rótulo do chip: "Q37 L11". */
  rotulo: string;
}

const OPCOES: { status: StatusBarraSelecao; rotulo: string; cor: string }[] = [
  { status: "disponivel", rotulo: "Marcar como disponível", cor: "#2563eb" },
  { status: "reservado", rotulo: "Marcar como reservado", cor: "#f59e0b" },
  { status: "indisponivel", rotulo: "Marcar como vendido", cor: "#dc2626" },
];

export function BarraSelecaoLotes({
  itens,
  resumo,
  onTirar,
  onLimpar,
  onIniciarVenda,
  onMarcar,
  onReservar,
  onEditarQuemVendeu,
  salvando,
  erro,
}: {
  itens: ItemBarraSelecao[];
  /** Ex.: "2 disponíveis + 1 reservado" (vem depois do título). */
  resumo?: string;
  onTirar: (chave: string) => void;
  onLimpar: () => void;
  onIniciarVenda: () => void;
  /** Sem onMarcar, o botão Opções não aparece (quem não pode marcar status). */
  onMarcar?: (status: StatusBarraSelecao) => void | Promise<void>;
  /** Sem onReservar, o botão Reservar não aparece: ele é do mapa do
   *  Monitoramento (reserva no nome dele + marcação no grupo). */
  onReservar?: () => void;
  /** Sem onEditarQuemVendeu, o botão "Editar quem vendeu" não
   *  aparece: ele é só do Mapa por corretor (atribuir o corretor
   *  das bolinhas selecionadas, em lote). */
  onEditarQuemVendeu?: () => void;
  salvando?: boolean;
  erro?: string;
}) {
  const [menu, setMenu] = useState(false);
  if (!itens.length) return null;
  const n = itens.length;
  const marcar = async (status: StatusBarraSelecao) => {
    setMenu(false);
    await onMarcar?.(status);
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-2.5 space-y-2" data-barra-selecao="true">
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 text-sm font-bold text-slate-700">
          {n} {n === 1 ? "lote selecionado" : "lotes selecionados"}
          {resumo && <span className="font-semibold text-slate-500"> — {resumo}</span>}
        </p>
        <button type="button" onClick={onLimpar} disabled={salvando} className="shrink-0 min-h-[36px] px-2 text-sm font-bold text-slate-500 active:text-slate-800 disabled:opacity-50">
          Limpar
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {itens.map((i) => (
          <span key={i.chave} className="inline-flex items-center gap-1 rounded-full bg-slate-100 pl-2.5 pr-0.5 py-0.5 text-sm font-bold text-slate-800">
            {i.rotulo}
            <button type="button" onClick={() => onTirar(i.chave)} disabled={salvando} aria-label={`Tirar ${i.rotulo}`} className="w-6 h-6 rounded-full flex items-center justify-center text-slate-500 active:bg-slate-200 disabled:opacity-50">
              <X size={14} />
            </button>
          </span>
        ))}
      </div>
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
      <div className={`flex items-stretch gap-2 ${onEditarQuemVendeu ? "flex-wrap" : ""}`}>
        {onMarcar && (
          <div className="relative flex-1">
            <button type="button" aria-expanded={menu} disabled={salvando} onClick={() => setMenu((v) => !v)}
              className="w-full min-h-[44px] rounded-xl border-2 border-slate-800 bg-white text-slate-900 text-[15px] font-bold active:bg-slate-50 disabled:opacity-50">
              Opções {menu ? "▴" : "▾"}
            </button>
            {menu && (
              <div className="absolute bottom-full left-0 mb-2 w-[min(78vw,300px)] rounded-2xl border border-slate-200 bg-white shadow-xl p-1.5 z-30">
                <p className="px-2.5 pt-1.5 pb-1 text-[13px] font-semibold text-slate-500">Marcar os {n} lotes como:</p>
                {OPCOES.map((o) => (
                  <button key={o.status} type="button" disabled={salvando} onClick={() => void marcar(o.status)}
                    className="w-full min-h-[48px] flex items-center gap-2.5 rounded-xl px-2.5 text-left text-[15px] font-bold text-slate-900 active:bg-slate-50 disabled:opacity-50">
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-white shadow shrink-0" style={{ background: o.cor }} />
                    {o.rotulo}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {onReservar && (
          <button type="button" onClick={onReservar} disabled={salvando}
            className="flex-1 min-h-[44px] rounded-xl bg-[#f59e0b] text-white text-[15px] font-bold shadow active:opacity-90 disabled:opacity-50">
            Reservar
          </button>
        )}
        {onEditarQuemVendeu && (
          <button type="button" onClick={onEditarQuemVendeu} disabled={salvando}
            className="flex-1 min-w-[140px] min-h-[44px] rounded-xl border-2 border-slate-800 bg-white text-slate-900 text-[15px] font-bold active:bg-slate-50 disabled:opacity-50">
            Editar quem vendeu
          </button>
        )}
        <button type="button" onClick={onIniciarVenda} disabled={salvando}
          className={`${onMarcar || onReservar ? "flex-1" : "w-full"} ${onEditarQuemVendeu ? "min-w-[140px]" : ""} min-h-[44px] rounded-xl bg-[#4d7c2a] text-white text-[15px] font-bold shadow active:opacity-90 disabled:opacity-50`}>
          {salvando ? "Salvando…" : "Iniciar venda"}
        </button>
      </div>
    </div>
  );
}
