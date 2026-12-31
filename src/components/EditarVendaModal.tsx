import React, { useState } from "react";
import { X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { chaveLote, semMapaDeLotes, situacaoDoLote } from "../../server/edicaoVenda";
import { diaDaVenda, erroDoDia, hojeDaVenda } from "../../server/dataDaVenda";
import type { Cliente, Empreendimento, Venda } from "../types";

// EDITAR VENDA pelo Histórico de Vendas (pedido do Rafael,
// 25/12/2026). A gravação e a troca dos lotes acontecem no servidor,
// sobre os dados do banco na hora (POST /api/vendas/:id/editar).

export interface RespostaEdicao {
  venda: Venda;
  cliente: Cliente | null;
  empreendimento: Empreendimento | null;
  /** Só quando a venda mudou de empreendimento. */
  empreendimentoNovo?: Empreendimento | null;
  trocou: boolean;
  liberou: boolean;
}

/** "30.500", "30.500,00" e "30500.5" viram número; vazio vira 0. */
export function lerValorBR(s: string): number {
  const t = String(s || "").replace(/[^\d.,]/g, "");
  if (!t) return 0;
  if (t.includes(",")) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ""));
  return Number(t);
}
const mostrar = (v: any) =>
  Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brl = (v: number) => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

type Form = Record<
  "empreendimentoId" | "clienteNome" | "quadra" | "numeroLote" | "valorLote" | "valorEntrada" | "quantidadeParcelas" | "valorParcela" | "dataVencimento" | "dataVenda",
  string
>;
const NUMEROS = ["valorLote", "valorEntrada", "quantidadeParcelas", "valorParcela"];

export const EditarVendaModal: React.FC<{
  venda: Venda;
  nomeCliente: string;
  dev?: Empreendimento;
  devs: Empreendimento[];
  vendas: Venda[];
  isOnline: boolean;
  onFechar: () => void;
  onSalva: (r: RespostaEdicao) => void;
  onNovoRecibo: (v: Venda) => void;
}> = ({ venda, nomeCliente, dev: devAtual, devs, vendas, isOnline, onFechar, onSalva, onNovoRecibo }) => {
  const [inicial] = useState<Form>(() => ({
    empreendimentoId: String(venda.empreendimentoId || ""),
    clienteNome: nomeCliente,
    quadra: String(venda.quadra || ""),
    numeroLote: String(venda.numeroLote || ""),
    valorLote: mostrar(venda.valorLote),
    valorEntrada: mostrar(venda.valorEntrada),
    quantidadeParcelas: String(venda.quantidadeParcelas ?? 0),
    valorParcela: mostrar(venda.valorParcela),
    dataVencimento: String(venda.dataVencimento || "").slice(0, 10),
    dataVenda: diaDaVenda(venda.dataVenda),
  }));
  const [f, setF] = useState<Form>(inicial);
  const [etapa, setEtapa] = useState<"editar" | "confirmar" | "pronto">("editar");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  // O servidor avisou que o lote não está livre e ele precisa confirmar.
  const [avisoServidor, setAvisoServidor] = useState("");
  const [resposta, setResposta] = useState<RespostaEdicao | null>(null);

  const mudouEmp = f.empreendimentoId !== inicial.empreendimentoId;
  const dev = mudouEmp ? devs.find((d) => d.id === f.empreendimentoId) : devAtual;
  const nomeAntigo = venda.empreendimentoNome || devAtual?.nome || "empreendimento anterior";
  const trocou = mudouEmp || chaveLote(f.quadra, f.numeroLote) !== chaveLote(venda.quadra, venda.numeroLote);
  const ativas = vendas.filter(
    (v) => v.id !== venda.id && v.status !== "cancelado" && v.status !== "rascunho",
  );
  const donaDe = (emp: string, q: string, l: string) => ativas.find((v) => v.empreendimentoId === emp && chaveLote(v.quadra, v.numeroLote) === chaveLote(q, l));
  const outra = trocou ? donaDe(f.empreendimentoId, f.quadra, f.numeroLote) : undefined;
  const sit = trocou && f.quadra.trim() && f.numeroLote.trim() ? situacaoDoLote(dev, f.quadra, f.numeroLote) : null;
  const antigoContinua = trocou && !!donaDe(venda.empreendimentoId, venda.quadra, venda.numeroLote);
  const nomeLote = (q: string, l: string) => `Quadra ${q} Lote ${l}`;

  const aviso: { cor: string; texto: string; trava?: boolean } | null = !trocou
    ? null
    : !f.quadra.trim() || !f.numeroLote.trim()
      ? { cor: "red", texto: "Informe a quadra e o lote.", trava: true }
      : outra
        ? { cor: "red", texto: `${nomeLote(f.quadra, f.numeroLote)} já está vendido para ${outra.clienteNome || "outro cliente"}.`, trava: true }
        : sit === "inexistente" && mudouEmp && dev && semMapaDeLotes(dev)
          ? { cor: "amber", texto: `${nomeLote(f.quadra, f.numeroLote)} ainda não está cadastrado em ${dev.nome}. Ao confirmar, ele é incluído.` }
        : sit === "inexistente"
          ? { cor: "red", texto: `${nomeLote(f.quadra, f.numeroLote)} não existe em ${dev?.nome || "outro empreendimento"}. Corrija a quadra e o lote.`, trava: true }
          : sit === "disponivel"
            ? { cor: "green", texto: `${nomeLote(f.quadra, f.numeroLote)} está livre.` }
            : sit === "reservado"
              ? { cor: "amber", texto: `${nomeLote(f.quadra, f.numeroLote)} está reservado. Confira antes de trocar.` }
              : { cor: "amber", texto: `${nomeLote(f.quadra, f.numeroLote)} está fora da oferta (vermelho no mapa). Confira antes de trocar.` };

  const entrada = lerValorBR(f.valorEntrada);
  const parcelas = Number(f.quantidadeParcelas || 0);
  const total = lerValorBR(f.valorLote);
  const soma = entrada + parcelas * lerValorBR(f.valorParcela);
  const mexeuValor = NUMEROS.some((k) => (f as any)[k] !== (inicial as any)[k]);
  const naoBate = mexeuValor && parcelas > 0 && total > 0 && Math.abs(soma - total) > 1;

  const mudancas = (): Record<string, any> => {
    const p: Record<string, any> = {};
    for (const k of Object.keys(f) as (keyof Form)[]) {
      if (f[k].trim() === inicial[k].trim()) continue;
      p[k] = k === "quantidadeParcelas" ? Number(f[k] || 0) : NUMEROS.includes(k) ? lerValorBR(f[k]) : f[k].trim();
    }
    return p;
  };

  const revisar = () => {
    setErro("");
    if (!isOnline) return setErro("Sem internet. Conecte para editar a venda.");
    if (!f.clienteNome.trim()) return setErro("Informe o nome do cliente.");
    if (Object.keys(mudancas()).length === 0) return setErro("Nada foi alterado.");
    if (f.dataVenda !== inicial.dataVenda && erroDoDia(f.dataVenda)) return setErro(erroDoDia(f.dataVenda));
    if (aviso?.trava) return;
    setAvisoServidor("");
    setEtapa("confirmar");
  };

  const salvar = async () => {
    if (salvando) return;
    setSalvando(true);
    setErro("");
    try {
      const r = await authFetch(`/api/vendas/${encodeURIComponent(venda.id)}/editar`, {
        method: "POST",
        body: JSON.stringify({
          patch: mudancas(),
          antes: { quadra: venda.quadra, numeroLote: venda.numeroLote, empreendimentoId: venda.empreendimentoId },
          confirmarOcupado: aviso?.cor === "amber" || !!avisoServidor,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setResposta(j);
        onSalva(j);
        setEtapa("pronto");
      } else if (j.codigo === "ocupado") {
        setAvisoServidor(j.error);
      } else {
        setErro(j.error || "Não consegui salvar. Nada foi alterado.");
      }
    } catch {
      setErro("A conexão caiu. Antes de tentar de novo, confira no Histórico se a venda já mudou.");
    } finally {
      setSalvando(false);
    }
  };

  const campo = (k: keyof Form, rotulo: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, largo = false) => (
    <label className={`block text-[13px] font-semibold text-slate-500 ${largo ? "col-span-2" : ""}`}>
      {rotulo}
      <input
        value={f[k]}
        onChange={(e) => setF({ ...f, [k]: e.target.value })}
        className="mt-1 w-full h-12 px-3 rounded-xl border border-slate-200 bg-white text-[16px] font-medium text-slate-800 outline-none focus:ring-2 focus:ring-primary-main/30"
        {...extra}
      />
    </label>
  );
  const CORES: Record<string, string> = {
    red: "bg-red-50 border-red-200 text-red-800",
    amber: "bg-amber-50 border-amber-200 text-amber-900",
    green: "bg-emerald-50 border-emerald-200 text-emerald-800",
  };
  const caixa = (cor: string, texto: React.ReactNode) => (
    <div role="status" className={`rounded-xl border px-3.5 py-3 text-sm ${CORES[cor]}`}>{texto}</div>
  );
  const btnP = "w-full py-3.5 rounded-2xl bg-primary-main text-white font-bold text-sm active:scale-[0.98] disabled:opacity-50";
  const btnS = "w-full py-3 rounded-2xl bg-slate-100 text-slate-600 font-bold text-sm active:scale-[0.98] disabled:opacity-50";

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 app-sheet-safe" role="dialog" aria-modal="true" aria-label="Editar venda">
      <div className="bg-white w-full max-w-lg max-h-[88vh] rounded-[24px] shadow-2xl flex flex-col overflow-hidden">
        <div className="bg-[#1a4a1a] px-5 py-4 flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <p className="text-white font-bold truncate">
              {etapa === "editar" ? "Editar venda" : etapa === "confirmar" ? "Confirmar alterações" : "Venda atualizada"}
            </p>
            <p className="text-white/80 text-xs truncate">{resposta?.venda.empreendimentoNome || nomeAntigo}</p>
          </div>
          <button onClick={onFechar} disabled={salvando} className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full bg-white/15 text-white" aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-5 space-y-3">
          {etapa === "editar" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {campo("clienteNome", "Cliente", {}, true)}
                {f.clienteNome.trim() !== inicial.clienteNome.trim() && (
                  <p className="col-span-2 -mt-1.5 text-[13px] text-slate-500">
                    Corrige o nome deste cliente. Se for outro comprador, exclua esta venda e lance uma nova.
                  </p>
                )}
                <label className="block text-[13px] font-semibold text-slate-500 col-span-2">
                  Empreendimento
                  <select
                    value={f.empreendimentoId}
                    onChange={(e) => setF({ ...f, empreendimentoId: e.target.value })}
                    className="mt-1 w-full h-12 px-3 rounded-xl border border-slate-200 bg-white text-[16px] font-medium text-slate-800 outline-none focus:ring-2 focus:ring-primary-main/30"
                  >
                    {!devs.some((d) => d.id === inicial.empreendimentoId) && <option value={inicial.empreendimentoId}>{nomeAntigo}</option>}
                    {[...devs].sort((a, b) => a.nome.localeCompare(b.nome, "pt", { numeric: true })).map((d) => <option key={d.id} value={d.id}>{d.nome}</option>)}
                  </select>
                </label>
                {mudouEmp && (
                  <p className="col-span-2 -mt-1.5 text-[13px] text-slate-500">
                    Confira a quadra, o lote e os valores: eles continuam os de antes.
                  </p>
                )}
                {campo("quadra", "Quadra")}
                {campo("numeroLote", "Lote")}
                {aviso && <div className="col-span-2">{caixa(aviso.cor, aviso.texto)}</div>}
                {campo("valorLote", "Valor total", { inputMode: "decimal" })}
                {campo("valorEntrada", "Entrada", { inputMode: "decimal" })}
                {campo("quantidadeParcelas", "Parcelas", { inputMode: "numeric", type: "number", min: 0 })}
                {campo("valorParcela", "Valor da parcela", { inputMode: "decimal" })}
                {campo("dataVenda", "Data da venda", { type: "date", max: hojeDaVenda() })}
                {campo("dataVencimento", "Vencimento", { type: "date" })}
              </div>
              {naoBate && caixa("amber", `Entrada + parcelas dá ${brl(soma)}, diferente do valor total (${brl(total)}).`)}
            </>
          )}
          {etapa === "confirmar" && (
            <>
              <p className="text-sm text-slate-700">
                <strong>{f.clienteNome}</strong>
                <br />
                {brl(total)} · entrada {brl(entrada)}
                {parcelas > 0 ? ` · ${parcelas}x de ${brl(lerValorBR(f.valorParcela))}` : ""}
                {f.dataVenda && (
                  <>
                    <br />
                    Data da venda: {f.dataVenda.split("-").reverse().join("/")}
                  </>
                )}
              </p>
              {trocou &&
                caixa(
                  "amber",
                  <>
                    <strong>{mudouEmp ? "Troca de empreendimento" : "Troca de lote"}</strong>
                    <br />
                    Sai: {mudouEmp ? `${nomeAntigo}, ` : ""}{nomeLote(venda.quadra, venda.numeroLote)},{" "}
                    {antigoContinua ? "que continua vendido por causa de outra venda" : "que volta a ficar livre"}
                    <br />
                    Entra: {mudouEmp ? `${dev?.nome}, ` : ""}{nomeLote(f.quadra, f.numeroLote)}, que fica vendido
                  </>,
                )}
              {aviso?.cor === "amber" && caixa("red", aviso.texto)}
              {avisoServidor && caixa("red", `${avisoServidor} Toque em Confirmar de novo só se for isso mesmo.`)}
              {naoBate && caixa("amber", `Entrada + parcelas dá ${brl(soma)}, diferente do valor total.`)}
              {venda.contratoGerado && caixa("red", "Esta venda já tem contrato. Ele fica com os dados antigos e precisa ser refeito.")}
            </>
          )}
          {etapa === "pronto" && resposta && (
            <>
              {caixa(
                "green",
                resposta.trocou
                  ? `Agora é ${mudouEmp ? `${resposta.venda.empreendimentoNome}, ` : ""}${nomeLote(resposta.venda.quadra, resposta.venda.numeroLote)}. ${nomeLote(venda.quadra, venda.numeroLote)} ${resposta.liberou ? "voltou a ficar livre." : "continua vendido por causa de outra venda."}`
                  : "Alterações salvas.",
              )}
              {venda.numeroRecibo && (
                <p className="text-sm text-slate-600">O recibo nº {venda.numeroRecibo} que você já enviou continua com os dados antigos.</p>
              )}
            </>
          )}
          {erro && caixa("red", erro)}
        </div>

        <div className="p-4 space-y-2 shrink-0 border-t border-slate-100">
          {etapa === "editar" && <button onClick={revisar} disabled={!!aviso?.trava} className={btnP}>Salvar alterações</button>}
          {etapa === "confirmar" && (
            <>
              <button onClick={salvar} disabled={salvando} className={btnP}>{salvando ? "Salvando…" : "Confirmar"}</button>
              <button onClick={() => { setErro(""); setAvisoServidor(""); setEtapa("editar"); }} disabled={salvando} className={btnS}>Voltar e corrigir</button>
            </>
          )}
          {etapa === "pronto" && resposta && (
            <>
              <button onClick={() => onNovoRecibo(resposta.venda)} className={btnP}>Gerar novo recibo</button>
              <button onClick={onFechar} className={btnS}>Fechar</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
