// ─────────────────────────────────────────────────────────────
// FOLHA DE IMPORTAR (conjunto de funções manuais do Rafael,
// 01/01/2027) — UMA folha, DUAS escolhas, aberta de dois lugares:
// o cartãozinho do canto do mapa ("Último PDF", na Central) e o
// cartão "Importar" das Configurações do Monitoramento.
//  · Importar MAPA: o PDF do mapa marcado, com o horário em que
//    foi salvo. O cartãozinho mostra a data da última importação
//    AUTOMÁTICA; importar na mão NÃO move esse relógio.
//  · Importar CONVERSA: o arquivo da conversa exportada do
//    WhatsApp (.zip com mídia ou .txt) de um grupo que ele
//    CONFIRMA — o sistema lê tudo, ignora o que já tem e
//    processa só o novo, com o horário original de cada
//    mensagem. Mensagem apagada no arquivo desfaz a marcação.
//
// SEGUNDO PLANO (01/01/2027, correção das falhas do uso real):
// as duas importações viraram JOB no servidor. Apertar o botão
// só ABRE o job e sobe o arquivo DIRETO pro Storage (URL
// assinada — o arquivo não passa mais pelo corpo da API, que
// recusava o PDF de mapa de ~5 MB, nem fica preso numa
// requisição longa, que morria no meio da conversa). A folha
// pode fechar: o andamento aparece na barrinha do sistema
// (IndicadorImportacao) e, ao reabrir a folha com um job
// rodando, ela mostra o andamento em vez do formulário.
// ─────────────────────────────────────────────────────────────
import React, { useEffect, useRef, useState } from "react";
import { FileText, MessageSquare, Upload, X } from "lucide-react";
import { agoraInputLocal, inputLocalParaISO } from "./PainelSelecaoLotes";
import { quandoCurto } from "./marcarTexto";
import {
  detectarGrupoPeloArquivo,
  dirigirImportacao,
  importacoesAtivas,
  iniciarImportacao,
  linhasResumoConversa,
  linhasResumoMapa,
  subirArquivoImportacao,
  type JobImportacaoCliente,
} from "./importacaoJobsCliente";

/** Lê um arquivo como base64 puro (sem o prefixo data:). */
export const arquivoParaBase64 = (f: File): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result || "").split(",")[1] || "");
  r.onerror = () => reject(new Error("Não consegui ler o arquivo."));
  r.readAsDataURL(f);
});

/** O arquivo da importação de mapa vira PDF ANTES de sair do
 *  aparelho: PDF vai como está; IMAGEM vira um PDF de uma página
 *  com a imagem inteira embutida sem perdas (PNG) — o servidor
 *  recebe sempre o mesmo formato dos mapas que chegam pelo
 *  grupo, e o leitor lê a imagem dentro do PDF como lê os de
 *  grupo. Devolve o Blob pronto pra subir direto pro Storage. */
export async function arquivoImportadoParaPdfBlob(f: File): Promise<{ blob: Blob; nome: string }> {
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
    return { blob: f, nome: f.name };
  }
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Não consegui abrir a imagem."));
      i.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error("A imagem veio sem tamanho.");
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não consegui converter a imagem.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0);
    const { default: JsPDF } = await import("jspdf");
    const pdf = new JsPDF({ orientation: w >= h ? "landscape" : "portrait", unit: "pt", format: [w, h] });
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, w, h);
    const blob = pdf.output("blob") as Blob;
    if (!blob || blob.size === 0) throw new Error("Não consegui converter a imagem.");
    return { blob, nome: f.name.replace(/\.(png|jpe?g|webp|heic)$/i, "") + ".pdf" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Compat: a versão em base64 (o job não a usa mais). */
export async function arquivoImportadoParaPdf(f: File): Promise<{ base64: string; nome: string }> {
  const { blob, nome } = await arquivoImportadoParaPdfBlob(f);
  const base64 = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || "").split(",")[1] || "");
    r.onerror = () => reject(new Error("Não consegui ler o arquivo."));
    r.readAsDataURL(blob);
  });
  return { base64, nome };
}

/** O ANDAMENTO de um job dentro da folha: barrinha + numerozinho
 *  enquanto roda; o resumo completo quando termina; o motivo em
 *  palavras simples quando falha. */
function AndamentoImportacao({ job, onFechar, onTerminou }: {
  job: JobImportacaoCliente;
  onFechar: () => void;
  onTerminou: () => void;
}) {
  const p = job.progresso;
  const linhas = job.status === "concluida"
    ? (job.tipo === "mapa" ? linhasResumoMapa(job.resumo) : linhasResumoConversa(job.resumo))
    : [];
  const mapaSemEntrar = job.tipo === "mapa" && job.resumo?.motivo === "mapa_mais_novo";
  return (
    <div className="mt-3">
      {job.status === "processando" || job.status === "aguardando_upload" ? (
        <div className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-3">
          <p className="text-[13px] font-bold text-slate-800">Importando em segundo plano…</p>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-[#b45309] transition-all"
              style={{ width: p.pct != null ? `${p.pct}%` : "35%" }}
            />
          </div>
          <p className="mt-1.5 text-[13px] font-semibold text-slate-600">
            {p.rotulo}{p.total > 0 ? <> — {p.feitos} de {p.total}</> : null}
          </p>
          <p className="mt-1 text-xs text-slate-500">Pode fechar esta folha: a importação continua e o andamento aparece no sistema.</p>
        </div>
      ) : job.status === "falhou" ? (
        <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-900">
          <p className="font-bold">A importação falhou.</p>
          <p>{job.erro || "Algo deu errado no caminho."}</p>
        </div>
      ) : (
        <div className={`rounded-xl border px-3 py-2 text-[13px] space-y-0.5 ${mapaSemEntrar ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-300 bg-emerald-50 text-emerald-900"}`}>
          {linhas.map((l, i) => (
            <p key={i} className={i === 0 ? "font-bold" : undefined}>{l}</p>
          ))}
          {job.tipo === "mapa" && job.resumo?.aplicado && (
            <p>O estado anterior do cadastro ficou guardado no backup do mapa.</p>
          )}
        </div>
      )}
      <button type="button" onClick={() => { if (job.status === "concluida" || job.status === "falhou") onTerminou(); onFechar(); }} className="mt-4 w-full min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white">
        {job.status === "concluida" || job.status === "falhou" ? "Pronto" : "Fechar e continuar importando"}
      </button>
    </div>
  );
}

/** Dirige o job enquanto a folha está aberta (o servidor anda
 *  uma fatia por chamada; fechar a folha não perde o job). */
function useDirigirJob(job: JobImportacaoCliente | null, setJob: (j: JobImportacaoCliente) => void, onTerminou: () => void) {
  const vivoRef = useRef(true);
  useEffect(() => {
    vivoRef.current = true;
    return () => { vivoRef.current = false; };
  }, []);
  useEffect(() => {
    if (!job || job.status === "concluida" || job.status === "falhou") return;
    let cancelado = false;
    void dirigirImportacao(job.id, (j) => {
      if (!cancelado && vivoRef.current) {
        setJob(j);
        if (j.status === "concluida") onTerminou();
      }
    }, () => cancelado || !vivoRef.current);
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id]);
}

/** Importar mapa na mão: ele escolhe o arquivo do mapa marcado
 *  (o mesmo PDF que iria pro grupo; imagem é convertida em PDF
 *  no aparelho) e o horário em que o mapa foi salvo — nasce com
 *  o agora, editável. Apertar o botão abre o JOB: o arquivo sobe
 *  direto pro Storage e entra na MESMA fila dos mapas de grupo,
 *  com o horário informado ordenando as versões (mapa mais velho
 *  não passa por cima de um mais novo); a leitura roda em
 *  segundo plano pelo caminho de sempre. Importar na mão não
 *  move o horário do cartãozinho, que é só do automático. */
function FolhaImportarMapa({ nome, devId, pdfEm, seletorDev, onFechar, onImportado, onVoltar }: {
  nome: string; devId: string; pdfEm?: string | null;
  seletorDev?: { empreendimentos: { id: string; nome: string }[]; valor: string; onMudar: (id: string) => void };
  onFechar: () => void; onImportado: () => void; onVoltar?: () => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [horario, setHorario] = useState(agoraInputLocal);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [job, setJob] = useState<JobImportacaoCliente | null>(null);
  const [horarioAjustado, setHorarioAjustado] = useState(false);
  useDirigirJob(job, setJob, onImportado);

  // Ao abrir com um job de mapa rodando (ou recém-terminado),
  // mostra o andamento em vez do formulário.
  useEffect(() => {
    let cancelado = false;
    void importacoesAtivas().then((jobs) => {
      if (cancelado) return;
      const ativo = jobs.find((j) => j.tipo === "mapa" && j.empreendimentoId === devId)
        || jobs.find((j) => j.tipo === "mapa" && j.status !== "concluida" && j.status !== "falhou");
      if (ativo) setJob(ativo);
    });
    return () => { cancelado = true; };
  }, [devId]);

  const importar = async () => {
    if (!arquivo || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      const conv = await arquivoImportadoParaPdfBlob(arquivo);
      const ini = await iniciarImportacao({
        tipo: "mapa",
        nomeArquivo: conv.nome,
        empreendimentoId: devId,
        horario: inputLocalParaISO(horario),
      });
      setHorarioAjustado(!!ini.horarioAjustado);
      await subirArquivoImportacao(ini.upload, conv.blob);
      const { processarImportacao } = await import("./importacaoJobsCliente");
      const j = await processarImportacao(ini.jobId);
      setJob(j);
      if (j.status === "concluida") onImportado();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui começar a importação. Tenta de novo.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100000] flex items-end justify-center">
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-slate-950/50" />
      <div role="dialog" aria-label="Importar mapa" className="relative w-full max-w-lg rounded-t-3xl bg-white p-4 pb-6 shadow-2xl max-h-[88dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Importar mapa</h3>
            <p className="mt-0.5 text-[13px] text-slate-500">{nome}</p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="h-9 w-9 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-700"><X size={16} /></button>
        </div>
        {onVoltar && <button type="button" onClick={onVoltar} className="mt-1 text-[13px] font-bold text-[#b45309]">← Voltar</button>}
        {job ? (
          <>
            {horarioAjustado && (
              <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">O horário estava no futuro — valeu o horário de agora.</p>
            )}
            <AndamentoImportacao job={job} onFechar={onFechar} onTerminou={onImportado} />
          </>
        ) : (
          <>
            <p className="mt-2 text-[13px] text-slate-500">
              {pdfEm !== undefined && <>{pdfEm ? <>Última importação automática: <b className="text-slate-700">{quandoCurto(pdfEm)}</b>. </> : "Nenhuma importação automática nos últimos 45 dias. "}</>}
              O arquivo entra na mesma fila dos mapas de grupo e é lido em segundo plano — pode fechar a folha depois de importar.
            </p>
            {seletorDev && (
              <label className="mt-3 block">
                <span className="text-[13px] font-bold text-slate-700">Empreendimento</span>
                <select value={seletorDev.valor} disabled={enviando} onChange={(e) => { seletorDev.onMudar(e.target.value); setErro(""); }} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900">
                  {seletorDev.empreendimentos.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
              </label>
            )}
            <label className="mt-3 block">
              <span className="text-[13px] font-bold text-slate-700">Arquivo do mapa (PDF ou imagem)</span>
              <span className="mt-1.5 flex min-h-[48px] w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-900">
                <Upload size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
                <span className="truncate">{arquivo ? arquivo.name : "Escolher o arquivo…"}</span>
              </span>
              <input type="file" accept="application/pdf,image/*" className="sr-only" disabled={enviando}
                onChange={(e) => { setArquivo(e.target.files?.[0] || null); setErro(""); }} />
            </label>
            <label className="mt-3 block">
              <span className="text-[13px] font-bold text-slate-700">Horário em que o mapa foi salvo</span>
              <input type="datetime-local" value={horario} max={agoraInputLocal()} disabled={enviando} onChange={(e) => setHorario(e.target.value)} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900" />
              <span className="mt-1 block text-xs text-slate-500">É dele que as versões se ordenam: um mapa mais velho não passa por cima de um mais novo.</span>
            </label>
            {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{erro}</p>}
            <button type="button" disabled={!arquivo || enviando} onClick={() => void importar()} className="mt-4 w-full min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white disabled:opacity-60">
              {enviando ? "Enviando o arquivo…" : "Importar e aplicar"}
            </button>
            {enviando && <p className="mt-2 text-center text-xs text-slate-500">O arquivo sobe direto — a leitura roda em segundo plano.</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** Importar conversa na mão: ele CONFIRMA de qual grupo é o
 *  arquivo e escolhe a exportação do WhatsApp (.zip com mídia
 *  ou o .txt). Se o arquivo mantém o nome original da
 *  exportação, o grupo é DETECTADO do nome do arquivo e nasce
 *  pré-selecionado, em destaque, pra ele só confirmar; arquivo
 *  renomeado não declara grupo nenhum e o seletor nasce VAZIO
 *  — nunca no primeiro grupo da lista (o padrão antigo jogou
 *  138 linhas no grupo errado) — e o botão fica desabilitado
 *  até ele escolher conscientemente. Apertar o botão abre o
 *  JOB e o processamento roda em segundo plano, em lotes: o
 *  sistema lê a conversa inteira, ignora o que ele já tem e
 *  processa só o que é novo, com o horário original de cada
 *  mensagem. */
function FolhaImportarConversa({ grupos, onFechar, onImportado, onVoltar }: {
  grupos: { jid: string; nome: string }[];
  onFechar: () => void; onImportado: () => void; onVoltar?: () => void;
}) {
  const [grupoJid, setGrupoJid] = useState("");
  const [grupoDetectado, setGrupoDetectado] = useState<string | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [job, setJob] = useState<JobImportacaoCliente | null>(null);
  useDirigirJob(job, setJob, onImportado);

  useEffect(() => {
    let cancelado = false;
    void importacoesAtivas().then((jobs) => {
      if (cancelado) return;
      const ativo = jobs.find((j) => j.tipo === "conversa");
      if (ativo) setJob(ativo);
    });
    return () => { cancelado = true; };
  }, []);

  const importar = async () => {
    if (!arquivo || !grupoJid || enviando) return;
    setEnviando(true);
    setErro("");
    try {
      const ini = await iniciarImportacao({ tipo: "conversa", nomeArquivo: arquivo.name, grupoJid });
      await subirArquivoImportacao(ini.upload, arquivo);
      const { processarImportacao } = await import("./importacaoJobsCliente");
      const j = await processarImportacao(ini.jobId);
      setJob(j);
      if (j.status === "concluida") onImportado();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui começar a importação. Tenta de novo.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100000] flex items-end justify-center">
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-slate-950/50" />
      <div role="dialog" aria-label="Importar conversa" className="relative w-full max-w-lg rounded-t-3xl bg-white p-4 pb-6 shadow-2xl max-h-[88dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Importar conversa</h3>
            <p className="mt-0.5 text-[13px] text-slate-500">Exportação do WhatsApp (.zip ou .txt)</p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="h-9 w-9 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-700"><X size={16} /></button>
        </div>
        {onVoltar && <button type="button" onClick={onVoltar} className="mt-1 text-[13px] font-bold text-[#b45309]">← Voltar</button>}
        {job ? (
          <AndamentoImportacao job={job} onFechar={onFechar} onTerminou={onImportado} />
        ) : (
          <>
            <p className="mt-2 text-[13px] text-slate-500">
              O sistema lê a conversa inteira, <b className="text-slate-700">ignora o que ele já tem</b> e processa só o que é novo, com o horário original de cada mensagem. Mensagem apagada no arquivo desfaz a marcação que ela tinha criado. O processamento roda em segundo plano — pode fechar a folha.
            </p>
            <label className="mt-3 block">
              <span className="text-[13px] font-bold text-slate-700">De qual grupo é esta conversa?</span>
              <select value={grupoJid} disabled={enviando} onChange={(e) => { setGrupoJid(e.target.value); setGrupoDetectado(null); setErro(""); }} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900">
                <option value="">Escolha o grupo…</option>
                {grupos.map((g) => <option key={g.jid} value={g.jid}>{g.nome}</option>)}
              </select>
              {grupoDetectado && grupoJid === grupoDetectado ? (
                <span className="mt-1.5 block rounded-lg bg-amber-50 border border-amber-300 px-2.5 py-2 text-xs font-semibold text-amber-900">
                  Pelo nome do arquivo, esta conversa é do grupo <b>{grupos.find((g) => g.jid === grupoDetectado)?.nome}</b>. Confere se é esse mesmo — é nele que as mensagens vão entrar.
                </span>
              ) : (
                <span className="mt-1 block text-xs text-slate-500">Confere bem: é neste grupo que as mensagens vão entrar.</span>
              )}
            </label>
            <label className="mt-3 block">
              <span className="text-[13px] font-bold text-slate-700">Arquivo da conversa</span>
              <span className="mt-1.5 flex min-h-[48px] w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-900">
                <Upload size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
                <span className="truncate">{arquivo ? arquivo.name : "Escolher o arquivo…"}</span>
              </span>
              <input type="file" accept=".zip,.txt,application/zip,text/plain" className="sr-only" disabled={enviando}
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setArquivo(f);
                  setErro("");
                  // Detecção pelo nome do arquivo: casou com um
                  // grupo monitorado → pré-seleciona (ele só
                  // confirma); não casou → seletor VAZIO, sem
                  // grupo padrão nenhum.
                  const det = f ? detectarGrupoPeloArquivo(f.name, grupos) : null;
                  setGrupoDetectado(det);
                  setGrupoJid(det || "");
                }} />
              <span className="mt-1 block text-xs text-slate-500">Exporta com mídia pra os mapas em PDF entrarem junto, casados pelo nome do arquivo.</span>
            </label>
            {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{erro}</p>}
            <button type="button" disabled={!arquivo || !grupoJid || enviando} onClick={() => void importar()} className="mt-4 w-full min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white disabled:opacity-60">
              {enviando ? "Enviando o arquivo…" : "Importar conversa"}
            </button>
            {enviando && <p className="mt-2 text-center text-xs text-slate-500">O arquivo sobe direto — o processamento roda em segundo plano.</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** A FOLHA DE IMPORTAR: as duas escolhas. Do cartãozinho do mapa
 *  ela abre já com o empreendimento em vista (devFixo); das
 *  Configurações, o empreendimento do mapa é escolhido na hora.
 *  onImportado recarrega a Central (a importação mexe em mapa,
 *  horários e Revisão). */
export function FolhaImportar({ grupos, empreendimentos, devFixo, pdfEm, onFechar, onImportado }: {
  grupos: { jid: string; nome: string }[];
  empreendimentos: { id: string; nome: string }[];
  devFixo?: { id: string; nome: string } | null;
  pdfEm?: string | null;
  onFechar: () => void;
  onImportado: () => void;
}) {
  const [passo, setPasso] = useState<"escolha" | "mapa" | "conversa">("escolha");
  const [devId, setDevId] = useState(devFixo?.id || empreendimentos[0]?.id || "");
  const devMapa = devFixo || empreendimentos.find((e) => e.id === devId) || empreendimentos[0];

  if (passo === "mapa" && devMapa) {
    return (
      <FolhaImportarMapa
        nome={devMapa.nome}
        devId={devMapa.id}
        pdfEm={pdfEm}
        seletorDev={devFixo ? undefined : { empreendimentos, valor: devMapa.id, onMudar: setDevId }}
        onFechar={onFechar}
        onImportado={onImportado}
        onVoltar={() => setPasso("escolha")}
      />
    );
  }
  if (passo === "conversa") {
    return (
      <FolhaImportarConversa
        grupos={grupos}
        onFechar={onFechar}
        onImportado={onImportado}
        onVoltar={() => setPasso("escolha")}
      />
    );
  }
  return (
    <div className="fixed inset-0 z-[100000] flex items-end justify-center">
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 bg-slate-950/50" />
      <div role="dialog" aria-label="Importar" className="relative w-full max-w-lg rounded-t-3xl bg-white p-4 pb-6 shadow-2xl max-h-[88dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Importar</h3>
            <p className="mt-0.5 text-[13px] text-slate-500">A porta manual do que o automático não trouxe.</p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="h-9 w-9 shrink-0 rounded-full bg-slate-100 flex items-center justify-center text-slate-700"><X size={16} /></button>
        </div>
        <div className="mt-3 space-y-2">
          <button type="button" onClick={() => setPasso("mapa")} className="flex w-full min-h-[64px] items-center gap-3 rounded-2xl border border-slate-300 bg-white px-3 text-left active:bg-slate-50">
            <FileText size={22} aria-hidden="true" className="shrink-0 text-[#b45309]" />
            <span>
              <span className="block text-[15px] font-bold text-slate-900">Importar mapa</span>
              <span className="block text-[13px] text-slate-500">O PDF do mapa marcado{devMapa ? <> de {devMapa.nome}</> : ""}, com o horário em que foi salvo.</span>
            </span>
          </button>
          <button type="button" onClick={() => setPasso("conversa")} className="flex w-full min-h-[64px] items-center gap-3 rounded-2xl border border-slate-300 bg-white px-3 text-left active:bg-slate-50">
            <MessageSquare size={22} aria-hidden="true" className="shrink-0 text-[#b45309]" />
            <span>
              <span className="block text-[15px] font-bold text-slate-900">Importar conversa</span>
              <span className="block text-[13px] text-slate-500">A conversa exportada do WhatsApp (.zip ou .txt) — entra só o que o sistema ainda não tem.</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
