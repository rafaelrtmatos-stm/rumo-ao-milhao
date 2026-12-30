// ============================================================
// Fila de PDFs recebidos dos grupos (aba Monitor, SOMENTE
// admin) — as marcações também chegam como PDFs de mapa nos
// grupos. O sistema baixa e guarda cada PDF (servidor) e esta
// fila lista os recebidos — pendentes primeiro.
//
// MAPAS AUTOMÁTICOS (23/12/2026, desenho do Rafael): cada mapa
// é IDENTIFICADO sozinho (nome do arquivo, conteúdo, padrão
// aprendido ou vínculo do grupo) e, por empreendimento, vale
// SÓ O MAPA MAIS NOVO — os anteriores viram "substituído" e
// saem dos pendentes (arquivo e registro ficam guardados).
// Mapa que o sistema não reconheceu mostra a pergunta "de qual
// empreendimento é este mapa?" UMA vez: a resposta ensina o
// sistema (padrão do nome + vínculo do grupo).
//
// PRÉVIA (23/12/2026): tocar no PDF abre a PRÉVIA dentro do
// sistema; baixar é um botão dentro da prévia, e o Fechar volta
// pra fila. Nada de baixar primeiro pra ver.
// LEITOR DO SISTEMA (28/12/2026, relato do Rafael 21:20 — "abro
// um PDF no grupo e não consigo fechar, não tem barrinha de
// fechar nem de baixar"): a prévia NÃO usa mais iframe. A URL
// daqui é assinada do Supabase (outra origem): no iPhone o
// iframe virava a tela nativa do PDF (só a 1ª página, sem
// controles) e o link de baixar navegava pra essa mesma tela,
// sem volta. Agora a prévia é o LeitorPdf do sistema (pdfjs,
// pinça e +/−), sob a barrinha fixa com Fechar e Baixar — o
// Baixar busca os bytes e salva o arquivo (lib/baixarArquivo),
// sem sair da tela. A camada abre por portal no <body>, então
// nenhum contêiner pai recorta a barrinha.
//
// A leitura do conteúdo do mapa e o lançamento das marcações
// continuam MANUAIS, fora do sistema: nada aqui interpreta as
// bolinhas do PDF nem cria marcação.
// ============================================================

import { emOrdem } from "../lib/mapaLimpo";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { baixarArquivo } from "../lib/baixarArquivo";
import { LeitorPdf } from "../whatsapp/LeitorPdf";

interface ItemFilaPdf {
  id: string;
  grupoJid: string;
  grupoNome?: string;
  empreendimento?: string;
  identificadoPor?: string;
  remetenteNome?: string;
  remetenteNumero?: string;
  nomeArquivo: string;
  recebidaEm: string;
  status: "pendente" | "processado" | "substituido";
  atual?: boolean;
  substituidoPor?: string;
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

// Corpo da prévia: confere se os bytes EXISTEM (pedido de 1 byte
// por Range, o mesmo padrão do visualizador da aba WhatsApp) e
// abre o LeitorPdf do sistema. Sem bytes, mostra a mensagem
// honesta — nada de tela em branco nem de iframe nativo.
function CorpoPreviaPdf({ url }: { url: string }) {
  const [estado, setEstado] = useState<"verificando" | "ok" | "erro">(
    "verificando"
  );
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    setEstado("verificando");
    setErro("");
    fetch(url, { headers: { Range: "bytes=0-0" } })
      .then(async (r) => {
        if (!vivo) return;
        if (r.ok) {
          setEstado("ok");
          return;
        }
        const j = await r.json().catch(() => null);
        setErro(j?.error || `O servidor respondeu HTTP ${r.status}.`);
        setEstado("erro");
      })
      .catch(() => {
        if (vivo) {
          setErro("Não foi possível falar com o servidor agora.");
          setEstado("erro");
        }
      });
    return () => {
      vivo = false;
    };
  }, [url]);
  if (estado === "ok") return <LeitorPdf url={url} />;
  return (
    <div
      className="flex-1 min-h-0 flex items-center justify-center p-4"
      style={{ backgroundColor: "#525659" }}
    >
      {estado === "verificando" ? (
        <div className="text-center" style={{ color: "#e9edef" }}>
          <Loader2 size={30} className="mx-auto mb-3 animate-spin" />
          <p className="text-[14px]">Abrindo o PDF…</p>
        </div>
      ) : (
        <div
          className="text-center max-w-sm px-4"
          style={{ color: "#e9edef" }}
        >
          <Clock size={40} className="mx-auto mb-3 opacity-80" />
          <p className="text-[14.5px] font-medium leading-snug">{erro}</p>
        </div>
      )}
    </div>
  );
}

export function FilaPdfs() {
  const [estado, setEstado] = useState<"carregando" | "ok" | "nao_configurada" | "erro">(
    "carregando"
  );
  const [mensagem, setMensagem] = useState("");
  const [itens, setItens] = useState<ItemFilaPdf[]>([]);
  const [nomesEmpreendimentos, setNomesEmpreendimentos] = useState<string[]>([]);
  const [abrindoId, setAbrindoId] = useState<string | null>(null);
  const [salvandoId, setSalvandoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");
  // Prévia dentro do sistema: { item, url assinada }.
  const [previa, setPrevia] = useState<{ item: ItemFilaPdf; url: string } | null>(null);
  // Identificação manual: itemId → empreendimento escolhido.
  const [escolhaIdent, setEscolhaIdent] = useState<Record<string, string>>({});
  const [identificandoId, setIdentificandoId] = useState<string | null>(null);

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
      setNomesEmpreendimentos(
        Array.isArray(j?.empreendimentosConhecidos)
          ? j.empreendimentosConhecidos
          : []
      );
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
      // PRÉVIA dentro do sistema (não abre aba nova nem baixa).
      setPrevia({ item, url: j.url });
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

  const identificar = async (item: ItemFilaPdf) => {
    const empreendimento = (escolhaIdent[item.id] || "").trim();
    if (!empreendimento) {
      setAviso("Escolha o empreendimento deste mapa primeiro.");
      return;
    }
    setIdentificandoId(item.id);
    setAviso("");
    try {
      const r = await authFetch(
        `/api/monitoramento/pdfs/${encodeURIComponent(item.id)}/identificar`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ empreendimento }),
        }
      );
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      await carregar();
    } catch (e: any) {
      setAviso(e?.message || "Não foi possível identificar o mapa agora.");
    }
    setIdentificandoId(null);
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
          Quando um PDF de mapa chegar num grupo monitorado, ele é baixado, guardado e
          identificado automaticamente pelo nome do arquivo — e por empreendimento vale
          sempre só o mapa mais novo. A leitura das bolinhas e o lançamento das marcações
          continuam manuais, fora do sistema.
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
              : item.status === "substituido"
                ? "border-slate-200 bg-slate-50/60 opacity-75"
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
                  : item.status === "substituido"
                    ? "bg-slate-100 text-slate-500 border-slate-300"
                    : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}
            >
              {item.status === "pendente"
                ? "Pendente"
                : item.status === "substituido"
                  ? "Substituído"
                  : "Processado"}
            </span>
          </div>
          <div className="space-y-0.5 text-xs font-semibold text-slate-500">
            <p>
              Grupo:{" "}
              <span className="text-slate-700">
                {item.grupoNome || item.grupoJid}
                {item.empreendimento ? ` · ${item.empreendimento}` : ""}
              </span>
              {item.atual && (
                <span className="ml-1.5 text-[10px] font-black uppercase tracking-wide bg-emerald-600 text-white rounded-full px-1.5 py-0.5 align-middle">
                  Mapa atual
                </span>
              )}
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
            {item.status === "substituido" && (
              <p>
                Saiu da fila: chegou um mapa mais novo deste empreendimento
                {item.substituidoPor ? (
                  <>
                    {" "}
                    (<span className="text-slate-700">{item.substituidoPor}</span>)
                  </>
                ) : (
                  ""
                )}
                . O arquivo continua guardado.
              </p>
            )}
          </div>
          {!item.arquivoSalvo && (
            <p className="text-[11px] text-amber-700 font-bold leading-snug flex items-start gap-1.5">
              <AlertTriangle size={13} className="shrink-0 mt-px" />
              O conteúdo deste arquivo ainda não foi guardado no sistema — ele
              chega quando o WhatsApp reconectar. Tocar em Ver PDF tenta buscar
              de novo agora.
              {item.erroDownload ? ` (na chegada: ${item.erroDownload})` : ""}
            </p>
          )}
          {/* Pergunta ÚNICA pros mapas não identificados: a resposta
              ensina o sistema (padrão do nome + vínculo do grupo). */}
          {!item.empreendimento && (
            <div className="rounded-lg bg-white border border-sky-200 p-2.5 space-y-2">
              <p className="text-[11.5px] font-bold text-sky-800 leading-snug flex items-start gap-1.5">
                <HelpCircle size={13} className="shrink-0 mt-px" />
                Não reconheci este mapa. De qual empreendimento ele é? (você
                responde uma vez — os próximos com o mesmo nome são
                reconhecidos sozinhos)
              </p>
              <div className="flex gap-2 flex-wrap">
                <select
                  value={escolhaIdent[item.id] || ""}
                  onChange={(e) =>
                    setEscolhaIdent((atual) => ({
                      ...atual,
                      [item.id]: e.target.value,
                    }))
                  }
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-2 py-2 text-xs font-semibold text-slate-700 bg-white outline-none"
                >
                  <option value="">Escolha o empreendimento…</option>
                  {[...nomesEmpreendimentos].sort(emOrdem).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => identificar(item)}
                  disabled={identificandoId === item.id || !escolhaIdent[item.id]}
                  className="px-3 py-2 rounded-xl bg-sky-700 text-white text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  {identificandoId === item.id ? "Salvando…" : "Salvar"}
                </button>
              </div>
            </div>
          )}
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => abrirPdf(item)}
              disabled={abrindoId === item.id}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-primary-main text-primary-contrast text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all disabled:bg-slate-100 disabled:text-slate-400 disabled:active:scale-100"
            >
              <FileText size={13} />
              {abrindoId === item.id ? "Abrindo…" : "Ver PDF"}
            </button>
            {item.status !== "substituido" && (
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
            )}
          </div>
        </div>
      ))}

      {/* PRÉVIA do PDF dentro do sistema: vê primeiro; baixar é o
          botão aqui dentro; Fechar volta pra fila. Por portal no
          <body> (28/12/2026): a barrinha de fechar/baixar nunca
          fica recortada por contêiner pai, e o corpo é o
          LeitorPdf do sistema — nada de iframe. */}
      {previa &&
        createPortal(
          <div
            className="fixed inset-0 z-[270] flex flex-col"
            style={{ backgroundColor: "rgba(11,20,26,0.94)" }}
          >
            <div
              className="flex items-center gap-2 px-3 shrink-0"
              style={{
                backgroundColor: "#1f2c34",
                color: "#e9edef",
                paddingTop: "max(0.625rem, env(safe-area-inset-top))",
                paddingBottom: "0.625rem",
              }}
            >
              <FileText size={18} className="shrink-0" />
              <span className="flex-1 min-w-0 text-[14px] font-medium truncate">
                {previa.item.nomeArquivo}
              </span>
              <button
                type="button"
                onClick={() =>
                  void baixarArquivo(previa.url, previa.item.nomeArquivo)
                }
                className="rounded-full p-2 hover:bg-white/10 shrink-0"
                title="Baixar o arquivo"
                aria-label="Baixar o arquivo"
              >
                <Download size={19} />
              </button>
              <button
                type="button"
                onClick={() => setPrevia(null)}
                className="rounded-full p-2 hover:bg-white/10 shrink-0"
                aria-label="Fechar e voltar pra fila"
              >
                <X size={20} />
              </button>
            </div>
            <CorpoPreviaPdf url={previa.url} />
          </div>,
          document.body
        )}
    </div>
  );
}
