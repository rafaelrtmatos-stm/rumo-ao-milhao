// ============================================================
// Fila de PDFs recebidos dos grupos (aba Monitor, SOMENTE
// admin) — acréscimo pedido pelo Rafael em 22/12/2026: as
// marcações também chegam como PDFs nos grupos, vários de uma
// vez. O sistema baixa e guarda cada PDF (servidor), e esta
// fila lista os recebidos — pendentes primeiro — pra ele abrir
// e marcar como processado DEPOIS de lançar as marcações à mão.
//
// A leitura do PDF e o lançamento das marcações são MANUAIS,
// fora do sistema: nada aqui interpreta o PDF nem cria marcação.
//
// Estados honestos: persistência não configurada, fila vazia
// (nenhum PDF chegou ainda — inclusive enquanto a conexão com
// os grupos não entra no ar) e arquivo que não pôde ser baixado
// (com o motivo registrado pelo servidor).
// ============================================================

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";

interface ItemFilaPdf {
  id: string;
  grupoJid: string;
  grupoNome?: string;
  empreendimento?: string;
  remetenteNome?: string;
  remetenteNumero?: string;
  nomeArquivo: string;
  recebidaEm: string;
  status: "pendente" | "processado";
  processadoEm?: string;
  arquivoSalvo: boolean;
  erroDownload?: string;
}

function fmtDataHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Santarem",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function FilaPdfs() {
  const [estado, setEstado] = useState<"carregando" | "ok" | "nao_configurada" | "erro">(
    "carregando"
  );
  const [mensagem, setMensagem] = useState("");
  const [itens, setItens] = useState<ItemFilaPdf[]>([]);
  const [abrindoId, setAbrindoId] = useState<string | null>(null);
  const [salvandoId, setSalvandoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");

  const carregar = useCallback(async () => {
    setEstado("carregando");
    try {
      const r = await authFetch("/api/monitoramento/pdfs");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (j?.configurada === false) {
        setMensagem(
          j?.mensagem ||
            "A fila de PDFs depende da persistência do Monitoramento, ainda não configurada neste servidor."
        );
        setEstado("nao_configurada");
        return;
      }
      if (j?.erro) {
        setMensagem(j.erro);
        setEstado("erro");
        return;
      }
      setItens(Array.isArray(j?.itens) ? j.itens : []);
      setEstado("ok");
    } catch {
      setMensagem("Não foi possível consultar a fila agora (sem conexão com o servidor do Rumo?).");
      setEstado("erro");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const abrirPdf = async (item: ItemFilaPdf) => {
    setAbrindoId(item.id);
    setAviso("");
    try {
      const r = await authFetch(
        `/api/monitoramento/pdfs/${encodeURIComponent(item.id)}/url`
      );
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.url) throw new Error(j?.error || `HTTP ${r.status}`);
      window.open(j.url, "_blank", "noopener");
    } catch (e: any) {
      setAviso(e?.message || "Não foi possível abrir o PDF agora.");
    }
    setAbrindoId(null);
  };

  const alternarProcessado = async (item: ItemFilaPdf) => {
    setSalvandoId(item.id);
    setAviso("");
    try {
      const r = await authFetch(
        `/api/monitoramento/pdfs/${encodeURIComponent(item.id)}/processado`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ processado: item.status !== "processado" }),
        }
      );
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      await carregar();
    } catch (e: any) {
      setAviso(e?.message || "Não foi possível atualizar a fila agora.");
    }
    setSalvandoId(null);
  };

  if (estado === "carregando") {
    return <p className="text-sm font-semibold text-slate-400">Carregando a fila de PDFs…</p>;
  }

  if (estado === "nao_configurada" || estado === "erro") {
    return (
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
        <p className="text-xs text-slate-600 font-bold leading-snug flex items-start gap-1.5">
          <AlertTriangle size={14} className="shrink-0 mt-px" />
          {estado === "nao_configurada" ? "Fila ainda não configurada." : "Não deu para ler a fila agora."}
        </p>
        <p className="text-xs text-slate-500 font-medium leading-snug">{mensagem}</p>
        {estado === "erro" && (
          <button
            type="button"
            onClick={carregar}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all"
          >
            <RefreshCw size={13} /> Tentar de novo
          </button>
        )}
      </div>
    );
  }

  const pendentes = itens.filter((i) => i.status === "pendente").length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold text-slate-500">
          {itens.length === 0
            ? "Nenhum PDF recebido ainda."
            : `${itens.length} PDF${itens.length === 1 ? "" : "s"} na fila · ${pendentes} pendente${pendentes === 1 ? "" : "s"}`}
        </p>
        <button
          type="button"
          onClick={carregar}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-300 text-slate-600 text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all shrink-0"
        >
          <RefreshCw size={13} /> Atualizar
        </button>
      </div>
      {itens.length === 0 && (
        <p className="text-xs text-slate-500 font-medium leading-snug">
          Quando um PDF chegar num grupo monitorado, ele é baixado e guardado automaticamente e
          aparece aqui. A leitura e o lançamento das marcações continuam manuais, fora do
          sistema — aqui é só a fila, com abrir/baixar e marcar como processado.
        </p>
      )}
      {aviso && (
        <p className="text-xs font-bold text-red-600 leading-snug">{aviso}</p>
      )}
      {itens.map((item) => (
        <div
          key={item.id}
          className={`rounded-xl border p-3 space-y-2 ${
            item.status === "pendente"
              ? "border-amber-200 bg-amber-50/40"
              : "border-slate-200 bg-slate-50/50"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-bold text-slate-800 break-words min-w-0 flex items-start gap-2">
              <FileText size={16} className="shrink-0 mt-0.5 text-slate-400" />
              <span className="min-w-0">{item.nomeArquivo}</span>
            </p>
            <span
              className={`text-[11px] font-black uppercase tracking-wide border rounded-full px-2 py-0.5 shrink-0 ${
                item.status === "pendente"
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}
            >
              {item.status === "pendente" ? "Pendente" : "Processado"}
            </span>
          </div>
          <div className="space-y-0.5 text-xs font-semibold text-slate-500">
            <p>
              Grupo:{" "}
              <span className="text-slate-700">
                {item.grupoNome || item.grupoJid}
                {item.empreendimento ? ` · ${item.empreendimento}` : ""}
              </span>
            </p>
            <p>
              Enviado por:{" "}
              <span className="text-slate-700">
                {item.remetenteNome || "—"}
                {item.remetenteNumero ? ` (${item.remetenteNumero})` : ""}
              </span>
            </p>
            <p>
              Recebido em: <span className="text-slate-700">{fmtDataHora(item.recebidaEm)}</span>
              {item.processadoEm
                ? ` · processado em ${fmtDataHora(item.processadoEm)}`
                : ""}
            </p>
          </div>
          {!item.arquivoSalvo && (
            <p className="text-[11px] text-red-600 font-bold leading-snug flex items-start gap-1.5">
              <AlertTriangle size={13} className="shrink-0 mt-px" />
              O arquivo não pôde ser baixado quando a mensagem chegou
              {item.erroDownload ? `: ${item.erroDownload}` : "."}
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => abrirPdf(item)}
              disabled={!item.arquivoSalvo || abrindoId === item.id}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary-main text-primary-contrast text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all disabled:bg-slate-100 disabled:text-slate-400 disabled:active:scale-100"
            >
              <Download size={13} />
              {abrindoId === item.id ? "Abrindo…" : "Abrir / baixar PDF"}
            </button>
            <button
              type="button"
              onClick={() => alternarProcessado(item)}
              disabled={salvandoId === item.id}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all disabled:opacity-60 ${
                item.status === "pendente"
                  ? "border-emerald-300 bg-white text-emerald-700"
                  : "border-slate-300 bg-white text-slate-600"
              }`}
            >
              {item.status === "pendente" ? (
                <>
                  <CheckCircle2 size={13} /> Marcar como processado
                </>
              ) : (
                <>
                  <RotateCcw size={13} /> Voltar para pendente
                </>
              )}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
