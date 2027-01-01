// Opções dos lotes selecionados no Mapa por corretor (prévias aprovadas
// pelo Rafael, 31/12/2026): nada abre por cima do mapa. Os lotes ficam em
// UMA linha (o resto vira "+6"), dá pra pegar a quadra inteira de uma vez
// e as três situações aparecem no lugar dos botões.
import React, { useState } from "react";
import { ArrowLeft, Grid3x3, History, X } from "lucide-react";
import type { StatusBarraSelecao } from "../components/BarraSelecaoLotes";
import { avisosDaMudanca, chipsDaLinha, NOME_TIPO, resumoDaSelecao, type ContaSelecao, type DadosDoLote } from "./painelSelecao";
import { formatarQuandoHistorico, type EntradaHistoricoLote } from "./historicoLote";
import type { TipoReserva } from "../../server/mapaReservas";

export interface EscolhaReserva {
  corretor: string; para: TipoReserva; grupo: boolean;
  /** Horário da reserva (ISO): o campo da folha, que nasce com o
   *  agora e ele troca pro horário em que o corretor reservou
   *  (01/01/2027). É dele que o relógio da reserva conta. */
  quando?: string;
}
export interface ReservarNoPainel {
  corretores: { id: string; nome: string; dono?: boolean }[];
  /** Quantos da seleção entram e o motivo dos que ficam de fora. */
  entram: number; fora: string[];
  /** A chave "Vender meus reservados" do mapa; null = mapa sem link. */
  vender: boolean | null;
  onConfirmar: (e: EscolhaReserva) => void | Promise<void>;
}
const CORES_LINK = { azul: ["bg-blue-50 text-blue-800", "#2563eb"], preto: ["bg-slate-100 text-slate-800", "#111827"], vermelho: ["bg-red-50 text-red-800", "#dc2626"] } as const;

export const HistoricoDoPainel = ({ entradas }: { entradas: EntradaHistoricoLote[] }) => (
  <div className="space-y-2">
    {entradas.map((e, i) => (
      <p key={i} className={`text-[15px] leading-snug ${e.destaque === "ambar" ? "rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900" : e.destaque === "vermelho" ? "rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-900" : e.riscado ? "text-slate-500 line-through" : "text-slate-700"}`}>
        {e.selo ? <span className={`mr-1.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold text-white ${e.destaque === "vermelho" ? "bg-red-600" : "bg-amber-600"}`}>{e.selo}</span> : null}
        <b>{e.titulo}</b>{e.detalhe ? ` — ${e.detalhe}` : ""}{e.quando ? ` · ${formatarQuandoHistorico(e.quando)}` : ""}
      </p>
    ))}
  </div>
);

/** Valor do campo de data/hora no fuso do aparelho ("AAAA-MM-DDTHH:mm"). */
export const agoraInputLocal = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
/** O campo vira ISO; vazio, inválido ou no futuro cai pro agora. */
export const inputLocalParaISO = (v: string): string => {
  const t = new Date(v).getTime(), agora = Date.now();
  return Number.isFinite(t) && t <= agora ? new Date(t).toISOString() : new Date(agora).toISOString();
};

/** "Quem reservou?", "Esta reserva é para quê?", o horário da
 *  reserva e a caixinha do grupo. */
function FormReservar({ r, salvando }: { r: ReservarNoPainel; salvando?: boolean }) {
  const eu = r.corretores.find((c) => c.dono);
  const [corretor, setCorretor] = useState(eu?.id ?? r.corretores[0]?.id ?? "");
  const [para, setPara] = useState<TipoReserva>("cliente");
  const [grupo, setGrupo] = useState(false);
  // Horário da reserva (01/01/2027): nasce com o agora; ele troca
  // pro horário em que o corretor reservou de verdade — e é dele
  // que o prazo conta (a conta mora em pontoReservado).
  const [quando, setQuando] = useState(agoraInputLocal);
  const minha = !!eu && corretor === eu.id;
  const texto: Record<TipoReserva, string> = {
    cliente: `Falta cadastrar a venda.${r.vender === null ? "" : " No link fica vermelho."}`,
    vender: r.vender === null ? "Você segurou para oferecer." : r.vender ? "No link fica azul, o cliente pode reservar." : "No link fica preto, porque \"Vender meus reservados\" está desligado.",
  };
  return (
    <div className="space-y-2.5">
      <label className="block text-[15px] font-bold text-slate-900">Quem reservou?
        <select value={corretor} disabled={salvando} onChange={(e) => setCorretor(e.target.value)} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900">
          {[...r.corretores].sort((a, b) => Number(!!b.dono) - Number(!!a.dono)).map((c) => <option key={c.id} value={c.id}>{c.dono ? `Você (${c.nome})` : c.nome}</option>)}
        </select>
      </label>
      {minha ? (
        <div role="radiogroup" aria-label="Esta reserva é para quê?" className="space-y-2">
          <p className="text-[15px] font-bold text-slate-900">Esta reserva é para quê?</p>
          {(["cliente", "vender"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={para === t} disabled={salvando} onClick={() => setPara(t)} className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left ${para === t ? "border-2 border-[#365314] bg-[#f4f9ee]" : "border border-slate-300 bg-white"}`}>
              <span aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 rounded-full ${para === t ? "border-[6px] border-[#365314]" : "border-2 border-slate-500"}`} />
              <span><b className="block text-[15px] text-slate-900">{NOME_TIPO[t]}</b><span className="text-[13px] leading-snug text-slate-600">{texto[t]}</span></span>
            </button>
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-slate-100 px-3 py-2.5 text-sm text-slate-700">Reserva de outro corretor vale 24 horas.{r.vender === null ? "" : " No link fica vermelho."}</p>
      )}
      <label className="block text-[15px] font-bold text-slate-900">Horário da reserva
        <input type="datetime-local" value={quando} max={agoraInputLocal()} disabled={salvando} onChange={(e) => setQuando(e.target.value)} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900" />
        <span className="mt-1 block text-[13px] font-normal text-slate-600">Nasce com o horário de agora — troque pelo horário em que o corretor reservou. É dele que a reserva conta.</span>
      </label>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[15px] font-semibold text-slate-900">
        <input type="checkbox" checked={grupo} disabled={salvando} onChange={(e) => { setGrupo(e.target.checked); if (e.target.checked) setPara("cliente"); }} className="h-[22px] w-[22px] shrink-0 accent-[#4d7c2a]" />
        <span>Enviar no grupo{grupo ? <span className="block text-[13px] font-normal text-slate-600">Sai como "Vendido" no grupo do empreendimento.</span> : null}</span>
      </label>
      {r.fora.length > 0 && <p className="text-[13px] font-semibold text-amber-800">Ficam de fora: {r.fora.slice(0, 6).join(" · ")}{r.fora.length > 6 ? ` e mais ${r.fora.length - 6}` : ""}</p>}
      <button type="button" disabled={salvando} onClick={() => void r.onConfirmar({ corretor, para: minha ? para : "cliente", grupo, quando: inputLocalParaISO(quando) })} className="w-full min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white disabled:opacity-60">{salvando ? "Reservando…" : r.entram > 1 ? `Confirmar ${r.entram} reservas` : "Confirmar reserva"}</button>
    </div>
  );
}

const OPCOES: { status: StatusBarraSelecao; rotulo: string; cor: string }[] = [
  { status: "disponivel", rotulo: "Disponível", cor: "#2563eb" },
  { status: "reservado", rotulo: "Reservado", cor: "#f59e0b" },
  { status: "indisponivel", rotulo: "Vendido", cor: "#dc2626" },
];

export function PainelSelecaoLotes({ itens: naOrdemDoToque, conta, quadra, onTirar, onFechar, onIniciarVenda, onMarcar, reservar, unico, onTrocarTipo, onCancelarReserva, onEditarQuemVendeu, historico, salvando, erro }: {
  itens: { k: string; quadra: string; lote: string }[];
  conta: ContaSelecao;
  /** Com um lote só: a situação dele, o que aparece no link e o que dá para fazer. */
  unico: DadosDoLote | null;
  /** A quadra do último lote tocado e o que falta para ela inteira. */
  quadra: { nome: string; total: number; toda: boolean; filtrada: boolean; onVirar: () => void } | null;
  onTirar: (k: string) => void; onFechar: () => void; onIniciarVenda: () => void;
  onMarcar?: (s: StatusBarraSelecao) => void | Promise<void>; reservar?: ReservarNoPainel; onTrocarTipo?: (t: TipoReserva) => void | Promise<void>; onCancelarReserva?: () => void | Promise<void>; onEditarQuemVendeu?: () => void;
  /** Com um lote só: quem vendeu ou reservou, e quando. */
  historico?: React.ReactNode;
  salvando?: boolean; erro?: string;
}) {
  const [vista, setVista] = useState<"botoes" | "situacao" | "lotes" | "historico" | "reservar" | "cancelar" | StatusBarraSelecao>("botoes");
  const itens = [...naOrdemDoToque].sort((a, b) => a.quadra.localeCompare(b.quadra, "pt", { numeric: true }) || a.lote.localeCompare(b.lote, "pt", { numeric: true }));
  const n = itens.length, quadras = [...new Set(itens.map((i) => i.quadra))];
  const inteira = quadras.length === 1 && !!quadra?.toda;
  const titulo = n === 1 ? `Q${itens[0].quadra}, LT${itens[0].lote}` : inteira ? `Quadra ${quadras[0]} inteira` : `${n} lotes`;
  const onde = quadras.length === 1 ? `Quadra ${quadras[0]}` : `Quadras ${quadras.slice(0, 4).join(", ")}${quadras.length > 4 ? "…" : ""}`;
  const sub = n === 1 ? unico?.info || "" : inteira ? resumoDaSelecao(conta) : `${onde}: ${resumoDaSelecao(conta)}`;
  const { mostra, resto } = chipsDaLinha(itens, quadras.length === 1);
  const minha = (n === 1 && unico?.minha) || null, deOutro = n === 1 && !!unico?.deOutro;
  const vendidoUnico = n === 1 && conta.vendidos === 1 && !unico?.alerta;
  const confirma = vista === "disponivel" || vista === "reservado" ? vista : null;
  const chip = (i: (typeof itens)[number]) => (
    <span key={i.k} className="inline-flex shrink-0 items-center rounded-full bg-slate-100 pl-2.5 text-sm font-bold text-slate-800">
      {quadras.length === 1 ? `L${i.lote}` : `Q${i.quadra} L${i.lote}`}
      <button type="button" disabled={salvando} onClick={() => onTirar(i.k)} aria-label={`Tirar Q${i.quadra} L${i.lote}`} className="flex h-9 w-7 items-center justify-center text-slate-500 disabled:opacity-50"><X size={14} /></button>
    </span>
  );
  const escolher = (s: StatusBarraSelecao) => {
    // "Reservado" pergunta quem e para quê, como o botão Reservar.
    if (s === "reservado" && reservar) { setVista(reservar.entram ? "reservar" : "botoes"); return; }
    if (n > 1 && avisosDaMudanca(conta, s).length) { setVista(s); return; }
    setVista("botoes"); void onMarcar?.(s);
  };
  const sair = "shrink-0 min-h-[44px] rounded-full border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-700 flex items-center gap-1.5 disabled:opacity-50";
  const borda = "min-h-[52px] rounded-xl border-2 border-slate-800 bg-white px-1 text-[15px] font-bold leading-tight text-slate-900 active:bg-slate-50 disabled:opacity-50";
  return (
    <div data-painel-selecao="true" className="space-y-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-lg font-black leading-tight text-slate-900">{vista === "reservar" ? `Reservar ${titulo}` : vista === "cancelar" ? "Cancelar esta reserva?" : confirma ? `Marcar ${n} como ${confirma === "disponivel" ? "disponível" : "reservado"}?` : titulo}</p>
          <p className={`text-[13px] leading-snug text-slate-600 ${n > 1 ? "truncate" : ""}`}>{vista === "reservar" ? "Nada foi gravado ainda" : vista === "cancelar" ? `${titulo} · ${sub}` : confirma ? titulo : sub}</p>
          {vista === "botoes" && n === 1 && unico?.aviso && <p className="text-[13px] font-bold leading-snug text-slate-800">{unico.aviso}</p>}
        </div>
        {vista === "botoes"
          ? <button type="button" disabled={salvando} onClick={onFechar} className={sair}><X size={16} />Fechar</button>
          : <button type="button" disabled={salvando} onClick={() => setVista(confirma ? "situacao" : "botoes")} className={sair}><ArrowLeft size={16} />Voltar</button>}
      </div>
      {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
      {vista === "historico" && historico ? (
        <div className="max-h-[42dvh] overflow-y-auto overscroll-contain">{historico}</div>
      ) : vista === "reservar" && reservar ? (
        <FormReservar r={reservar} salvando={salvando} />
      ) : vista === "cancelar" && onCancelarReserva ? (
        <>
          <p className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2.5 text-[15px] text-amber-900">O lote volta a ficar livre para todos. Fica anotado no histórico que foi você que cancelou.</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={salvando} onClick={() => setVista("botoes")} className={borda}>Deixar como está</button>
            <button type="button" disabled={salvando} onClick={() => { setVista("botoes"); void onCancelarReserva(); }} className="min-h-[52px] rounded-xl bg-red-600 text-[15px] font-bold text-white disabled:opacity-50">{salvando ? "Salvando…" : "Sim, cancelar"}</button>
          </div>
        </>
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
          {n === 1 && unico?.alerta && <p className="rounded-xl border border-amber-400 bg-amber-50 px-3 py-2 text-[13px] font-semibold leading-snug text-amber-900">{unico.alerta}</p>}
          {n === 1 && unico?.link && (
            <p className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold leading-snug ${CORES_LINK[unico.link.cor][0]}`}>
              <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: CORES_LINK[unico.link.cor][1] }} />{unico.link.texto}
            </p>
          )}
          {quadra && quadra.total > 1 && (
            <button type="button" disabled={salvando} onClick={quadra.onVirar} className={`flex w-full min-h-[44px] items-center gap-2 rounded-xl border px-3 text-left text-sm font-bold disabled:opacity-50 ${quadra.toda ? "border-slate-300 bg-white text-slate-700" : "border-[#bcd9a8] bg-[#eef7e8] text-[#234d17]"}`}>
              <Grid3x3 size={16} aria-hidden="true" className="shrink-0" />
              <span className="flex-1">{quadra.toda ? `Tirar a seleção da quadra ${quadra.nome}` : `Selecionar a quadra ${quadra.nome} inteira`}</span>
              {!quadra.toda && <span className="font-semibold text-[#3f6b20]">{quadra.total} lotes{quadra.filtrada ? " do filtro" : ""}</span>}
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            {reservar && !minha && <button type="button" disabled={salvando || !reservar.entram} onClick={() => setVista("reservar")} className="min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white active:opacity-90 disabled:bg-slate-200 disabled:text-slate-500">Reservar</button>}
            <button type="button" disabled={salvando || deOutro || vendidoUnico} onClick={onIniciarVenda} className={`min-h-[52px] rounded-xl bg-[#4d7c2a] text-[15px] font-bold text-white active:opacity-90 disabled:bg-slate-200 disabled:text-slate-500 ${reservar && !minha ? "" : "col-span-2"}`}>{salvando ? "Salvando…" : "Iniciar venda"}</button>
            {minha && onTrocarTipo && <button type="button" disabled={salvando} onClick={() => void onTrocarTipo(minha === "vender" ? "cliente" : "vender")} className={borda}>Trocar para "{NOME_TIPO[minha === "vender" ? "cliente" : "vender"]}"</button>}
            {onCancelarReserva && (minha || deOutro) && <button type="button" disabled={salvando} onClick={() => setVista("cancelar")} className={`min-h-[52px] rounded-xl border-2 border-red-600 bg-white px-1 text-[15px] font-bold leading-tight text-red-700 disabled:opacity-50 ${minha ? "" : "col-span-2"}`}>{minha || !unico?.deOutro?.nome ? "Cancelar reserva" : `Cancelar a reserva de ${unico.deOutro.nome}`}</button>}
            {onEditarQuemVendeu && <button type="button" disabled={salvando} onClick={onEditarQuemVendeu} className={`${borda} ${minha || deOutro ? "col-span-2" : ""}`}>{minha || deOutro ? "Editar quem reservou" : "Editar quem vendeu"}</button>}
            {onMarcar && !deOutro && !minha && <button type="button" disabled={salvando} onClick={() => setVista("situacao")} className={`${borda} ${onEditarQuemVendeu ? "" : "col-span-2"}`}>Mudar situação</button>}
            {historico && <button type="button" disabled={salvando} onClick={() => setVista("historico")} className="col-span-2 flex min-h-[44px] items-center justify-center gap-2 text-sm font-bold text-slate-700"><History size={16} aria-hidden="true" />Ver histórico</button>}
          </div>
        </>
      )}
    </div>
  );
}
