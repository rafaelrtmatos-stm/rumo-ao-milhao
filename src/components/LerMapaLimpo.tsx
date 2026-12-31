// Ler o mapa limpo (pedido do Rafael, 27/12/2026): escolhe a planta sem
// bolinhas, a IA acha os lotes, ele confere e só então salva.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { espacosLivres } from "../lib/espacoLivre";
import { chave, comEspacoLivre, cortar, emOrdem, faltando, juntar, marcarDuvidas, numeracaoTrocada, parte, pedacosParaReler, pontosNovos, porExtenso, sobraDoSistema, travado, type LoteMapa, type Pedaco } from "../lib/mapaLimpo";
import { MapaToque, type Bola, type MapaToqueRef, type PontoMapa } from "../monitoramento/MapaToque";

export interface MapaEscolhido { blob: Blob; arquivo: File | null; pagina: number }
const CORES = ["#1f5ee9", "#0f766e", "#7c3aed", "#b45309", "#be185d", "#15803d", "#0369a1", "#4338ca", "#a21caf", "#57534e"];

const abrirImagem = (url: string) => new Promise<HTMLImageElement>((certo, erro) => {
  const i = new Image();
  i.onload = () => certo(i);
  i.onerror = () => erro(new Error("Não consegui abrir a imagem do mapa."));
  i.src = url;
});
function desenhar(img: HTMLImageElement, c: Pedaco, maior: number, marca?: Pedaco): string {
  const W = img.naturalWidth, H = img.naturalHeight, w = c.w * W, h = c.h * H, k = Math.min(maior / Math.max(w, h), 2);
  const cv = document.createElement("canvas");
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const x = cv.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height);
  x.imageSmoothingQuality = "high";
  x.drawImage(img, c.x * W, c.y * H, w, h, 0, 0, cv.width, cv.height);
  if (marca) { x.strokeStyle = "#ff0000"; x.lineWidth = Math.max(6, cv.width / 170); x.strokeRect(marca.x * cv.width, marca.y * cv.height, marca.w * cv.width, marca.h * cv.height); }
  const s = cv.toDataURL("image/jpeg", 0.86);
  cv.width = cv.height = 0;
  return s;
}

export default function LerMapaLimpo({ dev, inicial, abrirPdf, onSalvar, onFechar }: {
  dev: any;
  /** Mapa já escolhido na janela "Carregar mapa". */
  inicial: { arquivo: File; pagina: number } | null;
  abrirPdf: (f: File, pagina: number) => Promise<Blob>;
  onSalvar: (pontos: any[], saem: string[], novo: MapaEscolhido | null, tamanho?: { pct: number; ref: number }) => Promise<void>;
  onFechar: () => void;
}) {
  const [passo, setPasso] = useState<"escolher" | "lendo" | "conferir">("escolher");
  const [erro, setErro] = useState("");
  const [feitas, setFeitas] = useState<[number, number]>([0, 0]);
  const [foto, setFoto] = useState<{ url: string; w: number; h: number } | null>(null);
  const [lotes, setLotes] = useState<LoteMapa[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [por, setPor] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [semLer, setSemLer] = useState(0);
  // Bolinha no espaço livre: onde cabe em cada lote (de 0 a 1) e o tamanho.
  const [livre, setLivre] = useState<{ lugares: Map<number, { x: number; y: number }>; pct: number; ref: number } | null>(null);
  const [usarLivre, setUsarLivre] = useState(true), [fase, setFase] = useState(""), [soArrumar, setSoArrumar] = useState(false);
  const mapa = useRef<MapaToqueRef>(null), novo = useRef<MapaEscolhido | null>(null), vivo = useRef(true), url = useRef("");
  const img = useRef<HTMLImageElement | null>(null), lidas = useRef<{ corte: Pedaco; lotes: any[] | null }[]>([]);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; if (url.current) URL.revokeObjectURL(url.current); }; }, []);

  /** Mede o desenho e acha onde a bolinha não cobre nenhum número. */
  const arrumar = async (ls: LoteMapa[]) => {
    const i = img.current!, W = i.naturalWidth, H = i.naturalHeight, k = Math.min(1, Math.sqrt(24e6 / (W * H)));
    setFase("Procurando o espaço livre"); setFeitas([0, 100]);
    try {
      const cv = document.createElement("canvas");
      cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      const c = cv.getContext("2d", { willReadFrequently: true })!;
      c.drawImage(i, 0, 0, cv.width, cv.height);
      const d = c.getImageData(0, 0, cv.width, cv.height), larg = cv.width, alt = cv.height;
      cv.width = cv.height = 0;
      const temRef = !novo.current && Number(dev?.mapaMarkerReferenceWidth) > 0;
      const ref = temRef ? Number(dev.mapaMarkerReferenceWidth) : W > H ? 1123 : 794, pct = Number(dev?.mapaMarkerSizePercent) || 51;
      const r = await espacosLivres({ largura: larg, altura: alt, rgba: d.data }, ls.map((l) => ({ x: l.x * larg, y: l.y * alt, q: l.q })), ((5 * pct) / 100 / ref) * larg, (p) => vivo.current && setFeitas([p * 100, 100]));
      if (!vivo.current) return;
      const lugares = new Map<number, { x: number; y: number }>();
      r.lugares.forEach((l, n) => { if (l) lugares.set(ls[n].id, { x: l.x / larg, y: l.y / alt }); });
      setLivre(lugares.size ? { lugares, ref, pct: Math.max(40, Math.round((r.raio * ref * 20) / larg)) } : null);
    } catch { setLivre(null); /* sem medir, a bolinha fica no número */ }
    finally { if (vivo.current) setFase(""); }
  };
  const rodada = async () => {
    const i = img.current!, faltam = lidas.current.filter((p) => !p.lotes);
    setPasso("lendo"); setErro(""); setFeitas([lidas.current.length - faltam.length, lidas.current.length]);
    let motivo = "", seguidas = 0, tentadas = lidas.current.length - faltam.length;
    setLivre(null); setFase("");
    const umaParte = async (p: (typeof faltam)[number]) => {
      const corpo = JSON.stringify({ geral: desenhar(i, { x: 0, y: 0, w: 1, h: 1 }, 1500, p.corte), pedaco: desenhar(i, p.corte, 1400) });
      for (let vez = 0; vez < 2 && vivo.current; vez++) {
        try {
          const r = await authFetch("/api/mapa-limpo/ler", { method: "POST", body: corpo, signal: AbortSignal.timeout(45_000) });
          const j = await r.json().catch(() => ({}));
          if (r.ok && Array.isArray(j.lotes)) { p.lotes = j.lotes; seguidas = 0; return; }
          motivo = j.error || "A leitura não respondeu.";
          if (r.status === 401 || r.status === 429) break;
        } catch (e: any) { motivo = /Timeout|Abort/.test(e?.name || "") ? "A internet demorou demais para enviar o mapa." : "Sem internet para ler o mapa."; }
      }
      seguidas++;
    };
    const lerTodas = async (lista: typeof faltam) => {
      const fila = [...lista];
      await Promise.all(Array.from({ length: 3 }, async () => {
        // Três partes seguidas sem resposta: para e diz o motivo, em vez de insistir.
        for (let p = seguidas < 3 ? fila.shift() : undefined; p && vivo.current; p = seguidas < 3 ? fila.shift() : undefined) {
          await umaParte(p);
          if (vivo.current) setFeitas([++tentadas, lidas.current.length]);
        }
      }));
    };
    await lerTodas(faltam);
    if (!vivo.current) return;
    const boas = lidas.current.filter((p) => p.lotes) as { corte: Pedaco; lotes: any[] }[];
    let achou = juntar(boas, i.naturalHeight / i.naturalWidth);
    // SEGUNDA LEITURA: só o que ficou em dúvida ou faltou na sequência, com
    // mais zoom. Se não ajudar, vale a primeira.
    const reler = achou.length ? pedacosParaReler(achou, i.naturalHeight / i.naturalWidth).map((corte) => ({ corte, lotes: null as any[] | null })) : [];
    if (reler.length) {
      seguidas = 0; setFase("Conferindo as dúvidas"); setFeitas([0, reler.length]);
      let n = 0;
      await Promise.all(reler.map(async (p) => { await umaParte(p); if (vivo.current) setFeitas([++n, reler.length]); }));
      if (!vivo.current) return;
      const denovo = juntar([...boas, ...(reler.filter((p) => p.lotes) as typeof boas)], i.naturalHeight / i.naturalWidth);
      const pendente = (l: LoteMapa[]) => l.filter((o) => o.duvida).length + faltando(l).length;
      if (pendente(denovo) <= pendente(achou)) achou = denovo;
      motivo = "";
    }
    setSemLer(lidas.current.length - boas.length);
    if (!achou.length) { setErro(motivo || "Não achei número de lote neste mapa. Tente uma imagem maior e mais nítida."); setPasso("escolher"); return; }
    setErro(boas.length < lidas.current.length ? motivo : "");
    await arrumar(achou);
    if (!vivo.current) return;
    setLotes(achou); setSel(null); setPasso("conferir");
  };
  const comecar = async (arquivo: File | null, pagina = 1, arrumarSo = false) => {
    setErro(""); setSoArrumar(arrumarSo); setUsarLivre(true); setLivre(null); setPasso("lendo"); setFeitas([0, 0]);
    try {
      let blob: Blob;
      if (arquivo) blob = arquivo.type === "application/pdf" ? await abrirPdf(arquivo, pagina) : arquivo;
      else {
        const r = await fetch(String(dev?.mapaImagemUrl || dev?.mapaImagemBase64 || ""));
        if (!r.ok) throw new Error("Não consegui abrir o mapa que está no sistema.");
        blob = await r.blob();
      }
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      const i = await abrirImagem(url.current);
      if (!vivo.current) return;
      img.current = i; novo.current = arquivo ? { blob, arquivo, pagina } : null;
      setFoto({ url: url.current, w: i.naturalWidth, h: i.naturalHeight });
      if (arrumarSo) {
        // Sem IA: os lotes são os do cadastro, só a bolinha muda de lugar.
        const ls = marcarDuvidas(((dev?.mapaPontos || []) as any[]).map((p, id) => ({ id, q: parte(p.quadra), l: parte(p.lote), x: Number(p.xPercent) / 100, y: Number(p.yPercent) / 100, duvida: "" })).filter((l) => Number.isFinite(l.x) && Number.isFinite(l.y)));
        lidas.current = []; setSemLer(0);
        await arrumar(ls);
        if (vivo.current) { setLotes(ls); setSel(null); setPasso("conferir"); }
        return;
      }
      lidas.current = cortar(i.naturalWidth, i.naturalHeight).map((corte) => ({ corte, lotes: null }));
      await rodada();
    } catch (e: any) { if (vivo.current) { setErro(e?.message || "Não consegui ler o mapa."); setPasso("escolher"); } }
  };
  const comecou = useRef(false);
  useEffect(() => { if (inicial && !comecou.current) { comecou.current = true; void comecar(inicial.arquivo, inicial.pagina); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const mudar = (f: (l: LoteMapa[]) => LoteMapa[]) => setLotes((l) => marcarDuvidas(f(l)));
  const atuais = (dev?.mapaPontos || []) as any[];
  const { presos, saem } = useMemo(() => sobraDoSistema(atuais, lotes), [atuais, lotes]);
  const conferir = lotes.filter((l) => l.duvida), travados = lotes.filter(travado), falta = useMemo(() => faltando(lotes).filter((k) => !presos.includes(k)), [lotes, presos]);
  const quadras = useMemo(() => [...new Set(lotes.map((l) => l.q).filter(Boolean))].sort(emOrdem), [lotes]);
  const k = (id: number) => `#${id}-X`;
  const devFoto = useMemo(() => ({ id: "leitura", mapaImagemUrl: foto?.url, mapaImagemNaturalWidth: foto?.w, mapaImagemNaturalHeight: foto?.h, mapaPontos: lotes.map((l) => { const p = (usarLivre && livre?.lugares.get(l.id)) || l; return { quadra: `#${l.id}`, lote: "X", xPercent: p.x * 100, yPercent: p.y * 100 }; }), mapaBolinhaLivre: usarLivre && !!livre, mapaMarkerSizePercent: livre?.pct, mapaMarkerReferenceWidth: livre?.ref }), [foto, lotes, livre, usarLivre]);
  const trocas = useMemo(() => (soArrumar || novo.current || !foto ? [] : numeracaoTrocada(atuais, lotes, foto.h / foto.w)), [atuais, lotes, foto, soArrumar]);
  const { bolas, rotulos } = useMemo(() => {
    const b: Record<string, Bola> = {}, r: Record<string, string> = {};
    for (const l of lotes) { b[k(l.id)] = l.duvida ? { cor: "#dc2626", marca: "contando" } : { cor: CORES[Math.max(0, quadras.indexOf(l.q)) % CORES.length] }; r[k(l.id)] = l.l; }
    return { bolas: b, rotulos: r };
  }, [lotes, quadras]);
  const escolhido = lotes.find((l) => l.id === sel);
  const editar = (m: Partial<LoteMapa>) => mudar((l) => l.map((x) => (x.id === sel ? { ...x, ...m, duvida: "" } : x)));
  const proximo = () => {
    const lista = travados.length ? travados : conferir, i = lista.findIndex((l) => l.id === sel), p = lista[(i + 1) % lista.length];
    if (p) { setPor(""); setSel(p.id); mapa.current?.focar(k(p.id)); }
  };
  const colocar = (x: number, y: number) => {
    if (!por) { setSel(null); return; }
    const i = por.indexOf("-"), id = Math.max(0, ...lotes.map((l) => l.id)) + 1;
    mudar((l) => [...l, { id, q: por.slice(0, i), l: por.slice(i + 1), x: x / 100, y: y / 100, duvida: "" }]);
    setPor(""); setSel(id);
  };
  const salvar = async () => {
    setSalvando(true); setErro("");
    try {
      const prontos = pontosNovos(atuais, lotes, String(dev?.id || "")), arruma = usarLivre && livre;
      // Numeração trocada: o lugar antigo do lote é o de quem estava em cima dele.
      const por = new Map(atuais.map((p) => [chave(p.quadra, p.lote), p])), donos = new Map(trocas.map((t) => [t.para, por.get(t.de)])), errados = new Set(trocas.map((t) => t.de));
      const antes = novo.current ? [] : lotes.flatMap((l) => { const k = chave(l.q, l.l), p = donos.get(k) || (errados.has(k) ? null : por.get(k)); return p ? [{ ...p, quadra: l.q, lote: l.l }] : []; });
      await onSalvar(arruma ? comEspacoLivre(prontos, (_p, n) => arruma.lugares.get(lotes[n].id) || null, antes) : prontos, saem, novo.current, arruma ? { pct: arruma.pct, ref: arruma.ref } : undefined);
      onFechar();
    }
    catch (e: any) { if (vivo.current) { setErro(e?.message || "Não consegui salvar."); setSalvando(false); } }
  };
  const mapaTem = !!(dev?.mapaImagemUrl || dev?.mapaImagemBase64);
  const campo = "block w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base font-semibold text-slate-900";
  const claro = "min-h-[44px] rounded-full border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 disabled:opacity-50";
  const forte = "min-h-[48px] rounded-full bg-[#1f3010] px-5 text-[15px] font-bold text-white disabled:opacity-40";
  const podeSalvar = !semLer && !travados.length && !presos.length && lotes.length > 0 && !salvando;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Ler mapa" className="fixed inset-0 z-[900] bg-white flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="flex items-center justify-between gap-3 px-4 h-14 border-b border-slate-200 shrink-0">
        <p className="min-w-0 truncate text-base font-bold text-slate-900">Ler mapa: {dev?.nome}</p>
        <button type="button" aria-label="Fechar" disabled={salvando} onClick={onFechar} className="w-11 h-11 shrink-0 rounded-xl flex items-center justify-center text-slate-700"><X size={22} /></button>
      </div>

      {passo === "escolher" && (
        <div className="flex-1 overflow-y-auto p-4"><div className="max-w-md mx-auto space-y-3">
          <p className="text-[15px] text-slate-700">Escolha a planta sem bolinhas. O sistema acha os lotes e você confere antes de salvar.</p>
          {erro && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
          <label className={`${forte} flex items-center justify-center cursor-pointer`}>Escolher mapa limpo
            <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void comecar(f); }} />
          </label>
          {mapaTem && <button type="button" onClick={() => void comecar(null)} className={`${claro} w-full min-h-[48px]`}>Ler o mapa que já está aqui</button>}
          {mapaTem && (dev?.mapaPontos || []).length > 1 && <button type="button" onClick={() => void comecar(null, 1, true)} className={`${claro} w-full min-h-[48px]`}>Tirar as bolinhas de cima dos números</button>}
          <p className="text-[13px] text-slate-500">Imagem ou PDF. Quanto maior e mais nítida, melhor a leitura.</p>
        </div></div>
      )}

      {passo === "lendo" && (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center">
          <Loader2 size={34} className="animate-spin text-[#4d7c2a]" />
          <p role="status" className="text-[17px] font-bold text-slate-900">{feitas[1] ? `${fase || "Lendo o mapa"}: ${Math.round((feitas[0] / feitas[1]) * 100)}%` : "Abrindo o mapa…"}</p>
          <div className="w-full max-w-xs h-2 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-[#4d7c2a]" style={{ width: `${feitas[1] ? (feitas[0] / feitas[1]) * 100 : 4}%` }} /></div>
          <p className="text-sm text-slate-600">Pode levar um ou dois minutos. Nada foi salvo ainda.</p>
        </div>
      )}

      {passo === "conferir" && foto && <>
        <MapaToque ref={mapa} dev={devFoto} bolas={bolas} rotulos={rotulos} escolhidos={sel === null ? [] : [k(sel)]}
          onTocar={(p: PontoMapa) => { setPor(""); setSel(Number(p.quadra.slice(1))); }} onVazio={colocar} className="relative flex-1 min-h-0" />
        <div className="shrink-0 max-h-[46%] overflow-y-auto border-t border-slate-200 px-4 py-3"><div className="max-w-2xl mx-auto space-y-2.5">
          {por ? (
            <div className="flex items-center justify-between gap-3"><p className="text-[15px] font-semibold text-slate-900">Toque no mapa onde fica {porExtenso([por])}.</p><button type="button" className={claro} onClick={() => setPor("")}>Cancelar</button></div>
          ) : escolhido ? (
            <div>
              {escolhido.duvida && <p className="mb-1.5 text-sm font-semibold text-red-700">{escolhido.duvida === "Repetido" ? `Já existe outro ${porExtenso([chave(escolhido.q, escolhido.l)])}.` : escolhido.duvida === "Sem quadra" ? "Diga a quadra e o lote." : `${escolhido.duvida}. Confira.`}</p>}
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-500">Quadra<input key={`q${sel}`} defaultValue={escolhido.q} autoCapitalize="characters" onBlur={(e) => { const v = parte(e.target.value); if (v !== escolhido.q) editar({ q: v }); }} className={campo} /></label>
                <label className="text-xs text-slate-500">Lote<input key={`l${sel}`} defaultValue={escolhido.l} inputMode="numeric" onBlur={(e) => { const v = parte(e.target.value); if (v !== escolhido.l) editar({ l: v }); }} className={campo} /></label>
              </div>
              <div className="flex gap-2 mt-2">
                <button type="button" className={`${claro} flex-1`} onClick={() => { mudar((l) => l.filter((x) => x.id !== sel)); setSel(null); }}>Tirar</button>
                <button type="button" className="min-h-[44px] flex-1 rounded-full bg-[#1f3010] px-4 text-sm font-bold text-white" onClick={() => { if (!travado(escolhido)) editar({}); setSel(null); }}>Está certo</button>
              </div>
            </div>
          ) : (
            <p role="status" className="text-[15px] text-slate-900"><b>{lotes.length} lotes</b> em {quadras.length} {quadras.length === 1 ? "quadra" : "quadras"} ({quadras.join(", ")}). {soArrumar ? "Só a posição e o tamanho das bolinhas mudam." : "Toque em uma bolinha para corrigir."}</p>
          )}
          {trocas.length > 0 && <p role="alert" className="text-sm text-red-800 bg-red-50 rounded-xl px-3 py-2"><b>Numeração trocada no cadastro: {porExtenso(trocas.map((t) => t.de))}.</b> Ao salvar, cada bolinha vai para o número certo. Confira a cor desses lotes: ela pode ter vindo do vizinho.</p>}
          {livre && <label className="flex items-center gap-3 min-h-[44px] text-[15px] text-slate-900"><input type="checkbox" checked={usarLivre} onChange={(e) => setUsarLivre(e.target.checked)} className="w-5 h-5 accent-[#1f3010]" />Bolinha fora dos números ({livre.lugares.size} de {lotes.length} lotes)</label>}
          {conferir.length > 0 && !por && <button type="button" onClick={proximo} className={`${claro} w-full border-red-300 text-red-700`}>{conferir.length} para conferir: ver {escolhido ? "o próximo" : "o primeiro"}</button>}
          {presos.length > 0 && <Falta titulo="Vendidos ou reservados que não achei. Toque para colocar no mapa:" itens={presos} forte por={por} onPor={(x) => { setSel(null); setPor(x); }} />}
          {falta.length > 0 && !soArrumar && <Falta titulo="Falta na sequência:" itens={falta} por={por} onPor={(x) => { setSel(null); setPor(x); }} />}
          {saem.length > 0 && <p className="text-sm text-amber-900 bg-amber-50 rounded-xl px-3 py-2">Livres que vão sair do sistema: <b>{porExtenso(saem)}</b></p>}
          {semLer > 0 && <div className="flex items-center justify-between gap-3 text-sm text-red-700"><span>{semLer} {semLer > 1 ? "partes" : "parte"} do mapa não foi lida. {erro}</span><button type="button" className={claro} onClick={() => void rodada()}>Ler de novo</button></div>}
          {erro && !semLer && <p role="alert" className="text-sm font-semibold text-red-700">{erro}</p>}
          <button type="button" disabled={!podeSalvar} onClick={() => void salvar()} className={`${forte} w-full`}>{salvando ? "Salvando…" : `Salvar ${lotes.length} lotes${saem.length ? ` e tirar ${saem.length}` : ""}`}</button>
        </div></div>
      </>}
    </div>,
    document.body
  );
}

function Falta({ titulo, itens, forte, por, onPor }: { titulo: string; itens: string[]; forte?: boolean; por: string; onPor: (k: string) => void }) {
  const [todos, setTodos] = useState(false);
  return (
    <div>
      <p className={`text-sm mb-1 ${forte ? "font-semibold text-red-700" : "text-slate-600"}`}>{titulo}</p>
      <div className="flex flex-wrap gap-1.5">
        {(todos ? itens : itens.slice(0, 6)).map((x) => <button key={x} type="button" aria-pressed={por === x} onClick={() => onPor(x)} className={`min-h-[40px] rounded-full border px-3 text-[13px] font-semibold ${por === x ? "bg-[#1f3010] text-white border-[#1f3010]" : "bg-white border-slate-300 text-slate-900"}`}>{porExtenso([x])}</button>)}
        {itens.length > 6 && <button type="button" onClick={() => setTodos((v) => !v)} className="min-h-[40px] px-2 text-[13px] font-bold underline text-slate-700">{todos ? "Mostrar menos" : `Mais ${itens.length - 6}`}</button>}
      </div>
    </div>
  );
}
