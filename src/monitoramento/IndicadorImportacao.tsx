// ─────────────────────────────────────────────────────────────
// INDICADOR DAS IMPORTAÇÕES EM SEGUNDO PLANO (01/01/2027,
// pedido dele: "aparecendo lá no mapa ou no sistema que está
// importando, alguma barrinha de carregamento, um numerozinho").
// Mora no topo da Central (Mapa por corretor), só pro admin:
// enquanto houver importação rodando, mostra a barrinha com o
// percentual/processadas; ao terminar, o resumo fica aqui até
// ele tocar em OK; se falhar, mostra o motivo em palavras
// simples. O indicador também DIRIGE as fatias do job enquanto
// o sistema está aberto — fechar o sistema não perde o job,
// que retoma na próxima abertura.
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileText, Loader2, MessageSquare } from "lucide-react";
import {
  EVENTO_IMPORTACAO,
  dirigirImportacao,
  importacoesAtivas,
  linhasResumoConversa,
  linhasResumoMapa,
  marcarImportacaoVista,
  type JobImportacaoCliente,
} from "./importacaoJobsCliente";

export function IndicadorImportacao({ onTerminou, nomeGrupo }: {
  onTerminou?: () => void;
  /** De qual grupo é a importação de conversa (o job grava o
   *  grupo escolhido no início; a barrinha mostra o nome). */
  nomeGrupo?: (jid: string) => string | undefined;
}) {
  const [jobs, setJobs] = useState<JobImportacaoCliente[]>([]);
  const [expandido, setExpandido] = useState<string | null>(null);
  const dirigindoRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelado = false;
    const puxar = async () => {
      const lista = await importacoesAtivas();
      if (!cancelado) setJobs(lista);
    };
    // Uma pergunta ao abrir e outra quando começa uma importação
    // (01/01/2027); daí em diante quem conta o andamento é a própria
    // importação. Antes perguntava a cada 4 segundos, sem parar.
    void puxar();
    const comecou = () => void puxar();
    window.addEventListener(EVENTO_IMPORTACAO, comecou);
    return () => { cancelado = true; window.removeEventListener(EVENTO_IMPORTACAO, comecou); };
  }, []);

  // Dirige cada job rodando (uma direção por job; o servidor
  // tem a trava que impede duas fatias ao mesmo tempo).
  useEffect(() => {
    for (const job of jobs) {
      if (job.status !== "processando" && job.status !== "aguardando_upload") continue;
      if (dirigindoRef.current.has(job.id)) continue;
      dirigindoRef.current.add(job.id);
      void dirigirImportacao(job.id, (j) => {
        setJobs((atual) => atual.map((x) => (x.id === j.id ? j : x)));
        if (j.status === "concluida") onTerminou?.();
      }).finally(() => {
        dirigindoRef.current.delete(job.id);
        void importacoesAtivas().then(setJobs).catch(() => {});
      });
    }
  }, [jobs, onTerminou]);

  if (jobs.length === 0) return null;

  const dispensar = async (job: JobImportacaoCliente) => {
    await marcarImportacaoVista(job.id);
    setJobs((atual) => atual.filter((x) => x.id !== job.id));
    if (job.status === "concluida") onTerminou?.();
  };

  return (
    <div className="space-y-2">
      {jobs.map((job) => {
        const p = job.progresso;
        const rodando = job.status === "processando" || job.status === "aguardando_upload";
        const grupoNome = job.tipo === "conversa" && job.grupoJid ? nomeGrupo?.(job.grupoJid) : undefined;
        const linhas = job.status === "concluida"
          ? (job.tipo === "mapa" ? linhasResumoMapa(job.resumo) : linhasResumoConversa(job.resumo))
          : [];
        return (
          <div
            key={job.id}
            className={`rounded-2xl border px-3 py-2.5 shadow-sm ${
              job.status === "falhou"
                ? "border-red-300 bg-red-50"
                : job.status === "concluida"
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-slate-300 bg-white"
            }`}
          >
            <div className="flex items-center gap-2">
              {rodando ? (
                <Loader2 size={16} aria-hidden="true" className="shrink-0 animate-spin text-[#b45309]" />
              ) : job.status === "falhou" ? (
                <AlertTriangle size={16} aria-hidden="true" className="shrink-0 text-red-700" />
              ) : (
                <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 text-emerald-700" />
              )}
              {job.tipo === "mapa"
                ? <FileText size={15} aria-hidden="true" className="shrink-0 text-slate-400" />
                : <MessageSquare size={15} aria-hidden="true" className="shrink-0 text-slate-400" />}
              <p className="min-w-0 flex-1 truncate text-[13px] font-bold text-slate-800">
                {rodando
                  ? <>Importando {job.tipo === "mapa" ? "mapa" : "conversa"} — {job.nomeArquivo}</>
                  : job.status === "falhou"
                    ? <>A importação falhou — {job.nomeArquivo}</>
                    : <>Importação pronta — {job.nomeArquivo}</>}
                {grupoNome ? <span className="font-semibold text-slate-500"> · {grupoNome}</span> : null}
              </p>
              {!rodando && (
                <button type="button" onClick={() => void dispensar(job)} className="shrink-0 min-h-[36px] rounded-full bg-white px-3 text-[13px] font-bold text-slate-700 border border-slate-300">
                  OK
                </button>
              )}
            </div>
            {rodando && (
              <>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-[#b45309] transition-all" style={{ width: p.pct != null ? `${p.pct}%` : "35%" }} />
                </div>
                <p className="mt-1 text-xs font-semibold text-slate-500">
                  {p.rotulo}{p.total > 0 ? <> — {p.feitos} de {p.total}{p.pct != null ? <> · {p.pct}%</> : null}</> : null}
                </p>
              </>
            )}
            {job.status === "falhou" && (
              <p className="mt-1 text-[13px] text-red-900">{job.erro || "Algo deu errado no caminho."}</p>
            )}
            {job.status === "concluida" && linhas.length > 0 && (
              <>
                <p className="mt-1 text-[13px] text-emerald-900">{linhas[0]}</p>
                {expandido === job.id ? (
                  <div className="mt-0.5 space-y-0.5 text-[13px] text-emerald-900">
                    {linhas.slice(1).map((l, i) => <p key={i}>{l}</p>)}
                  </div>
                ) : linhas.length > 1 ? (
                  <button type="button" onClick={() => setExpandido(job.id)} className="mt-0.5 text-[13px] font-bold text-emerald-900 underline underline-offset-2">
                    Ver o resumo completo
                  </button>
                ) : null}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
