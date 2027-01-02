// Gerenciador de arquivos do Supabase, igual ao do celular (01/01/2027).
// Abre por cima de Configurações → Integrações. Só administrador.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AudioLines, Check, ChevronLeft, Copy, File as Arquivo, FileText, Image, Loader2, Play } from "lucide-react";
import { authFetch } from "../lib/authFetch";

interface Item { chave: string; nome: string; detalhe: string; bytes: number; em: string; tipo: string; cat: string; emUso: boolean; repetido: boolean; mapaAntigo: boolean }
const MB = 1048576;
const tam = (b: number) => { const m = b / MB, n = (x: number, c: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: c, minimumFractionDigits: c }); return m >= 1000 ? `${n(m / 1024, 2)} GB` : m >= 10 ? `${n(m, 0)} MB` : m >= 0.1 ? `${n(m, 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`; };
const soma = (l: Item[]) => l.reduce((t, a) => t + a.bytes, 0);
const dia = (iso: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");
const ICONE: Record<string, [any, string]> = { pdf: [FileText, "#dc2626"], video: [Play, "#7c3aed"], imagem: [Image, "#0891b2"], audio: [AudioLines, "#c2410c"], outro: [Arquivo, "#64748b"] };
const CATS: [string, string, string, string][] = [["grupos", "PDFs dos grupos", "#dc2626", "pdf"], ["whatsapp", "Mídias do WhatsApp", "#16a34a", "video"], ["mapas", "Mapas", "#2563eb", "imagem"], ["site", "Site e outros", "#d97706", "outro"]];
const TELAS: Record<string, [string, (a: Item) => boolean, string?]> = {
  repetidos: ["Cópias repetidas", (a) => a.repetido, "O mesmo arquivo guardado mais de uma vez"],
  grandes: ["Maiores que 5 MB", (a) => a.bytes > 5 * MB, "Os que mais ocupam"],
  videos: ["Vídeos", (a) => a.tipo === "video", "Recebidos e enviados"],
  ...Object.fromEntries(CATS.map(([k, n]) => [k, [n, (a: Item) => a.cat === k]])),
};
const Quadro = ({ icone: I, cor }: { icone: any; cor: string }) => <span className="w-[42px] h-[42px] rounded-xl grid place-items-center text-white shrink-0" style={{ backgroundColor: cor }}><I size={21} /></span>;

export default function GerenciadorArquivos({ fechar }: { fechar: () => void }) {
  const [itens, setItens] = useState<Item[] | null>(null), [limite, setLimite] = useState(1024 * MB);
  const [erro, setErro] = useState(""), [aviso, setAviso] = useState("");
  const [tela, setTela] = useState<string | null>(null), [ordem, setOrdem] = useState("maior"), [mostra, setMostra] = useState(40);
  const [sel, setSel] = useState<Set<string>>(new Set()), [confirma, setConfirma] = useState(false), [feitos, setFeitos] = useState<number | null>(null);
  const apagando = feitos !== null;

  const ler = useCallback(async () => {
    setErro("");
    try {
      const r = await authFetch("/api/arquivos"), j = await r.json();
      if (!r.ok) throw new Error(j?.error);
      setItens(j.arquivos); setLimite(j.limite);
    } catch (e: any) { setErro(e?.message || "Não consegui ler os arquivos agora. Tente de novo."); }
  }, []);
  useEffect(() => { void ler(); const antes = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = antes; }; }, [ler]);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(""), 6000); return () => clearTimeout(t); }, [aviso]);

  const todos = itens || [], total = soma(todos), pct = Math.round((total / limite) * 100);
  const lista = useMemo(() => !tela ? [] : (itens || []).filter(TELAS[tela][1]).sort((a, b) => ordem === "maior" ? b.bytes - a.bytes : ordem === "antigo" ? a.em.localeCompare(b.em) : b.em.localeCompare(a.em)), [itens, tela, ordem]);
  const livres = lista.filter((a) => !a.emUso), marcados = todos.filter((a) => sel.has(a.chave)), tudo = livres.length > 0 && livres.every((a) => sel.has(a.chave));
  const abrir = (t: string) => { setTela(t); setSel(new Set()); setMostra(40); setOrdem("maior"); };
  const voltar = () => { if (apagando) return; if (tela) { setTela(null); setSel(new Set()); } else fechar(); };
  const tocar = (a: Item) => {
    if (apagando) return;
    if (a.emUso) return setAviso("Este arquivo está em uso no sistema ou no site. Por isso não dá para apagar aqui.");
    setSel((s) => { const n = new Set(s); n.has(a.chave) ? n.delete(a.chave) : n.add(a.chave); return n; });
  };
  const apagar = async () => {
    const chaves = marcados.map((a) => a.chave), saiu = new Set<string>();
    setConfirma(false); setFeitos(0);
    let falhou = "", presos = 0;
    for (let i = 0; i < chaves.length && !falhou; i += 50) {
      try {
        const r = await authFetch("/api/arquivos/apagar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chaves: chaves.slice(i, i + 50) }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error);
        j.apagados.forEach((c: string) => saiu.add(c)); presos += j.emUso;
        if (j.falhas) falhou = "Alguns arquivos não puderam ser apagados. Tente de novo.";
      } catch (e: any) { falhou = e?.message || "Não consegui apagar agora. Tente de novo."; }
      setFeitos(Math.min(i + 50, chaves.length));
    }
    const livrou = soma(marcados.filter((a) => saiu.has(a.chave)));
    setSel(new Set()); setFeitos(null);
    setAviso(`${saiu.size === 1 ? "1 arquivo apagado" : `${saiu.size} arquivos apagados`}. Liberou ${tam(livrou)}.${presos ? ` ${presos} em uso, mantido${presos > 1 ? "s" : ""}.` : ""}${falhou ? ` ${falhou}` : ""}`);
    await ler();
  };
  const linha = (t: string, Ic: any, cor: string, l: Item[]) => (
    <button key={t} type="button" onClick={() => abrir(t)} className="flex items-center gap-3 w-full min-h-[64px] px-4 py-2 text-left border-t border-slate-100">
      <Quadro icone={Ic} cor={cor} /><span className="flex-1 min-w-0"><b className="block text-[16px]">{TELAS[t][0]}</b>{TELAS[t][2] && <span className="text-[13px] text-slate-600">{TELAS[t][2]}</span>}</span><strong className="text-[15px] shrink-0">{tam(soma(l))}</strong>
    </button>
  );

  return createPortal(
    <div className="fixed inset-0 z-[9990] overflow-y-auto text-slate-900" style={{ backgroundColor: "#f8fafc" }} role="dialog" aria-modal="true" aria-label="Gerenciar arquivos">
      <div className="max-w-[560px] mx-auto min-h-full">
        <header className="sticky top-0 z-10 bg-white border-b border-slate-200 flex items-center gap-2 px-2 pb-2" style={{ paddingTop: "calc(8px + env(safe-area-inset-top))" }}>
          <button type="button" onClick={voltar} aria-label="Voltar" className="w-11 h-11 grid place-items-center" style={{ color: "#2d5016" }}><ChevronLeft size={26} /></button>
          <h2 className="flex-1 text-[20px] font-bold">{tela ? TELAS[tela][0] : "Gerenciar arquivos"}</h2>
          {tela && livres.length > 0 && <button type="button" disabled={apagando} onClick={() => setSel(tudo ? new Set() : new Set(livres.map((a) => a.chave)))} className="min-h-[44px] px-2 text-[15px] font-bold" style={{ color: "#2d5016" }}>{tudo ? "Desmarcar" : "Marcar tudo"}</button>}
        </header>
        <main className="p-3.5 pb-36">
          {erro && <div className="rounded-xl bg-red-50 text-red-800 p-3.5 text-[15px] mb-3" role="alert">{erro} <button type="button" className="font-bold underline min-h-[44px]" onClick={() => void ler()}>Tentar de novo</button></div>}
          {!itens && !erro && <div className="py-16 grid place-items-center"><Loader2 className="animate-spin" size={28} aria-label="Carregando" /></div>}
          {itens && !tela && <>
            <section className="bg-white border border-slate-200 rounded-2xl p-4 mb-3">
              <b className="text-[32px] leading-none">{tam(total)}</b> <span className="text-[14px] text-slate-600">de {tam(limite)}</span>
              <div className="flex h-3.5 rounded-full overflow-hidden bg-slate-200 my-3">{CATS.map(([k, , cor]) => <i key={k} style={{ backgroundColor: cor, width: `${(soma(todos.filter((a) => a.cat === k)) / Math.max(total, limite)) * 100}%` }} />)}</div>
              <p className="text-[14px] font-semibold" style={{ color: total > limite ? "#b91c1c" : "#2d5016" }}>{pct}% do plano grátis. {total > limite ? `Apague ${tam(total - limite)} para voltar ao limite.` : "Dentro do limite."}</p>
            </section>
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden mb-3"><h3 className="text-[14px] font-bold text-slate-600 px-4 pt-3.5 pb-1">Para liberar espaço</h3>
              {linha("repetidos", Copy, "#b45309", todos.filter(TELAS.repetidos[1]))}{linha("grandes", FileText, "#dc2626", todos.filter(TELAS.grandes[1]))}{linha("videos", Play, "#7c3aed", todos.filter(TELAS.videos[1]))}</section>
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden"><h3 className="text-[14px] font-bold text-slate-600 px-4 pt-3.5 pb-1">Por tipo</h3>{CATS.map(([k, , cor, ic]) => linha(k, ICONE[ic][0], cor, todos.filter((a) => a.cat === k)))}</section>
          </>}
          {itens && tela && <>
            <div className="flex gap-1.5 overflow-x-auto mb-2.5">{[["maior", "Maiores"], ["antigo", "Mais antigos"], ["novo", "Mais novos"]].map(([k, n]) => <button key={k} type="button" aria-pressed={ordem === k} onClick={() => setOrdem(k)} className="shrink-0 min-h-[44px] px-3.5 rounded-full border text-[14px] font-semibold" style={ordem === k ? { backgroundColor: "#2d5016", color: "#fff", borderColor: "#2d5016" } : { backgroundColor: "#fff", borderColor: "#cbd5e1" }}>{n}</button>)}</div>
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              {lista.slice(0, mostra).map((a) => { const on = sel.has(a.chave), [I, cor] = ICONE[a.tipo] || ICONE.outro; return (
                <button key={a.chave} type="button" role="checkbox" aria-checked={on} aria-disabled={a.emUso} onClick={() => tocar(a)} className="flex items-center gap-3 w-full min-h-[68px] px-3.5 py-2 text-left border-t border-slate-100 first:border-0" style={on ? { backgroundColor: "#eef7e8" } : undefined}>
                  <Quadro icone={I} cor={cor} />
                  <span className="flex-1 min-w-0"><b className="line-clamp-2 break-words text-[15px] font-semibold">{a.nome}</b><span className="block text-[13px] text-slate-600">{[tam(a.bytes), dia(a.em), a.detalhe].filter(Boolean).join(" · ")}</span>
                    {(a.emUso || a.repetido || a.mapaAntigo) && <span className="inline-block text-[12px] font-bold rounded-md px-1.5" style={a.emUso ? { backgroundColor: "#e2e8f0", color: "#334155" } : { backgroundColor: "#fef3c7", color: "#78350f" }}>{a.emUso ? "Em uso" : a.repetido ? "Repetido" : "Mapa antigo"}</span>}</span>
                  {!a.emUso && <i className="w-[26px] h-[26px] rounded-full border-2 grid place-items-center text-white shrink-0" style={on ? { backgroundColor: "#4d7c2a", borderColor: "#4d7c2a" } : { borderColor: "#94a3b8" }}>{on && <Check size={16} strokeWidth={3.4} />}</i>}
                </button>); })}
              {!lista.length && <p className="p-6 text-center text-[15px] text-slate-600">Nada aqui. Tudo limpo.</p>}
            </section>
            {lista.length > mostra && <button type="button" onClick={() => setMostra((m) => m + 60)} className="w-full min-h-[50px] mt-3 rounded-2xl border border-slate-200 bg-white font-bold text-[15px]">Mostrar mais ({lista.length - mostra})</button>}
          </>}
        </main>
      </div>
      {(marcados.length > 0 || apagando) && <div className="fixed inset-x-0 bottom-0 z-20 bg-white border-t border-slate-200 shadow-lg"><div className="max-w-[560px] mx-auto flex items-center gap-3 px-3.5 pt-3" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}>
        {apagando ? <div className="flex-1" role="status"><b className="text-[15px]">Apagando… {feitos} de {marcados.length}</b><div className="h-2 rounded-full bg-slate-200 overflow-hidden mt-1.5"><div className="h-full" style={{ width: `${Math.max(6, (feitos! / Math.max(1, marcados.length)) * 100)}%`, backgroundColor: "#4d7c2a" }} /></div></div>
          : <><span className="flex-1 font-bold text-[15px]" aria-live="polite">{marcados.length} {marcados.length > 1 ? "marcados" : "marcado"}, {tam(soma(marcados))}</span><button type="button" onClick={() => setConfirma(true)} className="min-h-[50px] px-6 rounded-2xl font-bold text-white" style={{ backgroundColor: "#dc2626" }}>Apagar</button></>}
      </div></div>}
      {aviso && <div role="status" className="fixed left-3.5 right-3.5 bottom-24 z-30 max-w-[530px] mx-auto rounded-xl p-3.5 text-[15px] font-semibold text-white" style={{ backgroundColor: "#0f172a" }}>{aviso}</div>}
      {confirma && <div className="fixed inset-0 z-40 flex items-end justify-center" style={{ backgroundColor: "#02061780" }} onClick={() => setConfirma(false)}><div className="bg-white w-full max-w-[560px] rounded-t-3xl px-4 pt-6" style={{ paddingBottom: "calc(20px + env(safe-area-inset-bottom))" }} onClick={(e) => e.stopPropagation()}>
        <h3 className="text-[20px] font-bold">Apagar {marcados.length} {marcados.length > 1 ? "arquivos" : "arquivo"}?</h3>
        <p className="text-[15px] text-slate-700 mt-1.5">Libera {tam(soma(marcados))}. Não dá para desfazer aqui no sistema. No WhatsApp do celular continua tudo igual.</p>
        <button type="button" onClick={() => void apagar()} className="w-full min-h-[52px] mt-4 rounded-2xl font-bold text-white" style={{ backgroundColor: "#dc2626" }}>Apagar de vez</button>
        <button type="button" onClick={() => setConfirma(false)} className="w-full min-h-[52px] mt-2 rounded-2xl font-bold bg-slate-100">Cancelar</button>
      </div></div>}
    </div>, document.body);
}
