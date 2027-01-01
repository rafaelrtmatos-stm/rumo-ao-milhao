// ─────────────────────────────────────────────────────────────
// FOLHA DE IMPORTAR (conjunto de funções manuais do Rafael,
// 01/01/2027) — UMA folha, DUAS escolhas, aberta de dois lugares:
// o cartãozinho do canto do mapa ("Último PDF", na Central) e o
// cartão "Importar" das Configurações do Monitoramento.
//  · Importar MAPA: o PDF do mapa marcado, com o horário em que
//    foi salvo (nasceu na Função B, 01/01/2027 — morava na
//    Central e veio pra cá quando a folha ganhou a segunda
//    escolha). O cartãozinho mostra a data da última importação
//    AUTOMÁTICA; importar na mão NÃO move esse relógio.
//  · Importar CONVERSA: o arquivo da conversa exportada do
//    WhatsApp (.zip com mídia ou .txt) de um grupo que ele
//    CONFIRMA — o sistema lê tudo, ignora o que já tem e
//    processa só o novo, com o horário original de cada
//    mensagem. É a reserva do automático (o caso típico é o
//    WhatsApp desconectado).
// ─────────────────────────────────────────────────────────────
import React, { useState } from "react";
import { FileText, MessageSquare, Upload, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { agoraInputLocal, inputLocalParaISO } from "./PainelSelecaoLotes";
import { quandoCurto } from "./marcarTexto";

/** Lê um arquivo como base64 puro (sem o prefixo data:). */
export const arquivoParaBase64 = (f: File): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result || "").split(",")[1] || "");
  r.onerror = () => reject(new Error("Não consegui ler o arquivo."));
  r.readAsDataURL(f);
});

/** O arquivo da importação vira PDF ANTES de sair do aparelho:
 *  PDF vai como está; IMAGEM vira um PDF de uma página com a
 *  imagem inteira embutida sem perdas (PNG) — o servidor recebe
 *  sempre o mesmo formato dos mapas que chegam pelo grupo, e o
 *  leitor lê a imagem dentro do PDF como lê os de grupo. */
export async function arquivoImportadoParaPdf(f: File): Promise<{ base64: string; nome: string }> {
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
    return { base64: await arquivoParaBase64(f), nome: f.name };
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
    const base64 = pdf.output("datauristring").split(",")[1] || "";
    if (!base64) throw new Error("Não consegui converter a imagem.");
    return { base64, nome: f.name.replace(/\.(png|jpe?g|webp|heic)$/i, "") + ".pdf" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Importar mapa na mão (01/01/2027, pedido dele): ele escolhe o
 *  arquivo do mapa marcado (o mesmo PDF que iria pro grupo;
 *  imagem é convertida em PDF no aparelho) e o horário em que o
 *  mapa foi salvo — nasce com o agora, editável. O servidor põe
 *  o arquivo na MESMA fila dos mapas de grupo, com o horário
 *  informado ordenando as versões (mapa mais velho não passa por
 *  cima de um mais novo), lê na hora e devolve o resumo, que
 *  aparece aqui. O fluxo automático dos grupos não muda — e
 *  importar na mão não move o horário do cartãozinho, que é só
 *  do automático. Aberta pela folha de importar: com dev fixo
 *  (vinda do mapa) ou com o seletor de empreendimento (vinda das
 *  Configurações). */
function FolhaImportarMapa({ nome, devId, pdfEm, seletorDev, onFechar, onImportado, onVoltar }: {
  nome: string; devId: string; pdfEm?: string | null;
  seletorDev?: { empreendimentos: { id: string; nome: string }[]; valor: string; onMudar: (id: string) => void };
  onFechar: () => void; onImportado: () => void; onVoltar?: () => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [horario, setHorario] = useState(agoraInputLocal);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState<any | null>(null);

  const importar = async () => {
    if (!arquivo || enviando) return;
    setEnviando(true);
    setErro("");
    setResultado(null);
    try {
      const conv = await arquivoImportadoParaPdf(arquivo);
      const r = await authFetch("/api/monitoramento/importar-mapa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          empreendimentoId: devId,
          nomeArquivo: conv.nome,
          conteudoBase64: conv.base64,
          horario: inputLocalParaISO(horario),
        }),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || "A importação falhou.");
      setResultado(j);
      onImportado();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "A importação falhou.");
    } finally {
      setEnviando(false);
    }
  };

  const res = resultado?.resumo;
  const mudouAlgo = !!res && ((res.novosVendidos || 0) > 0 || (res.confirmados || 0) > 0 || (res.liberados || 0) > 0 || (res.revertidos || 0) > 0 || (res.protegidos || 0) > 0 || (res.reservasCaidas?.length || 0) > 0 || (res.incertos || 0) > 0);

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
        <p className="mt-2 text-[13px] text-slate-500">
          {pdfEm !== undefined && <>{pdfEm ? <>Última importação automática: <b className="text-slate-700">{quandoCurto(pdfEm)}</b>. </> : "Nenhuma importação automática nos últimos 45 dias. "}</>}
          O arquivo entra na mesma fila dos mapas de grupo e é lido na hora.
        </p>
        {seletorDev && (
          <label className="mt-3 block">
            <span className="text-[13px] font-bold text-slate-700">Empreendimento</span>
            <select value={seletorDev.valor} disabled={enviando} onChange={(e) => { seletorDev.onMudar(e.target.value); setResultado(null); setErro(""); }} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900">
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
            onChange={(e) => { setArquivo(e.target.files?.[0] || null); setResultado(null); setErro(""); }} />
        </label>
        <label className="mt-3 block">
          <span className="text-[13px] font-bold text-slate-700">Horário em que o mapa foi salvo</span>
          <input type="datetime-local" value={horario} max={agoraInputLocal()} disabled={enviando} onChange={(e) => setHorario(e.target.value)} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900" />
          <span className="mt-1 block text-xs text-slate-500">É dele que as versões se ordenam: um mapa mais velho não passa por cima de um mais novo.</span>
        </label>
        {resultado?.horarioAjustado && (
          <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">O horário estava no futuro — valeu o horário de agora.</p>
        )}
        {resultado && resultado.aplicado && res && (
          <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900 space-y-0.5">
            <p className="font-bold">Mapa aplicado.</p>
            <p>{res.lidos} bolinhas lidas.</p>
            {(res.novosVendidos || 0) > 0 && <p>{res.novosVendidos} lotes viraram vendido.</p>}
            {(res.confirmados || 0) > 0 && <p>{res.confirmados} vendas confirmadas.</p>}
            {(res.reservasCaidas?.length || 0) > 0 && <p>{res.reservasCaidas.length} reservas caíram (o lote saiu vendido no mapa).</p>}
            {(res.liberados || 0) > 0 && <p>{res.liberados} reservas liberadas.</p>}
            {(res.revertidos || 0) > 0 && <p>{res.revertidos} vendidos voltaram a disponível.</p>}
            {(res.protegidos || 0) > 0 && <p>{res.protegidos} com selo de divergência.</p>}
            {(res.incertos || 0) > 0 && <p>{res.incertos} lotes ficaram pra Revisão.</p>}
            {mudouAlgo && <p>O estado anterior do cadastro ficou guardado no backup do mapa.</p>}
          </div>
        )}
        {resultado && resultado.motivo === "mapa_mais_novo" && (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900 space-y-0.5">
            <p className="font-bold">Este mapa NÃO entrou por cima.</p>
            <p>Já existe um mapa mais novo deste empreendimento{resultado.vigente ? <> ({quandoCurto(resultado.vigente.em)}{resultado.vigente.arquivo ? <> — {resultado.vigente.arquivo}</> : null})</> : null}. O arquivo ficou guardado na fila, marcado como substituído.</p>
          </div>
        )}
        {resultado && resultado.motivo === "leitura_falhou" && (
          <div className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-900 space-y-0.5">
            <p className="font-bold">A leitura falhou — nada foi aplicado.</p>
            <p>{resultado.erroLeitura || "Não consegui ler o mapa."} O arquivo ficou guardado na fila (Mapas recebidos).</p>
          </div>
        )}
        {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{erro}</p>}
        <button type="button" disabled={!arquivo || enviando} onClick={() => void importar()} className="mt-4 w-full min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white disabled:opacity-60">
          {enviando ? "Importando e lendo o mapa…" : "Importar e aplicar"}
        </button>
        {enviando && <p className="mt-2 text-center text-xs text-slate-500">A leitura pode demorar alguns segundos.</p>}
      </div>
    </div>
  );
}

/** Importar conversa na mão (01/01/2027, pedido dele): ele
 *  CONFIRMA de qual grupo é o arquivo (o zip não declara o
 *  grupo de forma confiável) e escolhe a exportação do WhatsApp
 *  (.zip com mídia ou o .txt). O servidor lê a conversa inteira,
 *  ignora o que o sistema já tem e processa só o que é novo, com
 *  o horário original de cada mensagem — o resumo volta aqui:
 *  lidas, já existiam, novas, marcações, mapas, apagadas
 *  revertidas e o que caiu pra Revisão. */
function FolhaImportarConversa({ grupos, onFechar, onImportado, onVoltar }: {
  grupos: { jid: string; nome: string }[];
  onFechar: () => void; onImportado: () => void; onVoltar?: () => void;
}) {
  const [grupoJid, setGrupoJid] = useState(grupos[0]?.jid || "");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [resultado, setResultado] = useState<any | null>(null);

  const importar = async () => {
    if (!arquivo || !grupoJid || enviando) return;
    setEnviando(true);
    setErro("");
    setResultado(null);
    try {
      const base64 = await arquivoParaBase64(arquivo);
      const r = await authFetch("/api/monitoramento/importar-conversa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grupoJid, nomeArquivo: arquivo.name, arquivoBase64: base64 }),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.mensagem || j?.error || "A importação falhou.");
      setResultado(j);
      onImportado();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "A importação falhou.");
    } finally {
      setEnviando(false);
    }
  };

  const res = resultado;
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
        <p className="mt-2 text-[13px] text-slate-500">
          O sistema lê a conversa inteira, <b className="text-slate-700">ignora o que ele já tem</b> e processa só o que é novo, com o horário original de cada mensagem. Mensagem apagada no arquivo desfaz a marcação que ela tinha criado.
        </p>
        <label className="mt-3 block">
          <span className="text-[13px] font-bold text-slate-700">De qual grupo é esta conversa?</span>
          <select value={grupoJid} disabled={enviando} onChange={(e) => { setGrupoJid(e.target.value); setResultado(null); setErro(""); }} className="mt-1.5 block w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900">
            {grupos.map((g) => <option key={g.jid} value={g.jid}>{g.nome}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500">Confere bem: é neste grupo que as mensagens vão entrar.</span>
        </label>
        <label className="mt-3 block">
          <span className="text-[13px] font-bold text-slate-700">Arquivo da conversa</span>
          <span className="mt-1.5 flex min-h-[48px] w-full items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-[15px] font-semibold text-slate-900">
            <Upload size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
            <span className="truncate">{arquivo ? arquivo.name : "Escolher o arquivo…"}</span>
          </span>
          <input type="file" accept=".zip,.txt,application/zip,text/plain" className="sr-only" disabled={enviando}
            onChange={(e) => { setArquivo(e.target.files?.[0] || null); setResultado(null); setErro(""); }} />
          <span className="mt-1 block text-xs text-slate-500">Exporta com mídia pra os mapas em PDF entrarem junto, casados pelo nome do arquivo.</span>
        </label>
        {res && (
          <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900 space-y-0.5">
            <p className="font-bold">Conversa importada.</p>
            <p>{res.lidas} mensagens lidas no arquivo.</p>
            {(res.jaExistiam || 0) > 0 && <p>{res.jaExistiam} já existiam e foram puladas.</p>}
            <p>{res.novas} novas entraram.</p>
            {(res.marcacoes || 0) > 0 && <p>{res.marcacoes} marcações criadas.</p>}
            {(res.mapasEnfileirados || 0) > 0 && <p>{res.mapasEnfileirados} mapas entraram na fila.</p>}
            {(res.apagadasRevertidas || 0) > 0 && <p>{res.apagadasRevertidas} marcações desfeitas (mensagem apagada).</p>}
            {(res.praRevisao || 0) > 0 && <p>{res.praRevisao} foram pra Revisão.</p>}
            {(res.falhas || 0) > 0 && <p>{res.falhas} falharam no caminho.</p>}
          </div>
        )}
        {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{erro}</p>}
        <button type="button" disabled={!arquivo || !grupoJid || enviando} onClick={() => void importar()} className="mt-4 w-full min-h-[52px] rounded-xl bg-[#b45309] text-[15px] font-bold text-white disabled:opacity-60">
          {enviando ? "Importando a conversa…" : "Importar conversa"}
        </button>
        {enviando && <p className="mt-2 text-center text-xs text-slate-500">Conversa grande pode demorar — não fecha a folha.</p>}
      </div>
    </div>
  );
}

/** A FOLHA DE IMPORTAR: as duas escolhas (quadro 02 da prévia
 *  aprovada). Do cartãozinho do mapa ela abre já com o
 *  empreendimento em vista (devFixo); das Configurações, o
 *  empreendimento do mapa é escolhido na hora. onImportado
 *  recarrega a Central (a importação mexe em mapa, horários e
 *  Revisão). */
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
