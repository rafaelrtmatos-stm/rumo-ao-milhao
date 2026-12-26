// Peças da conversa (26/12/2026): tracinhos, menu ao segurar, dados da
// mensagem e tela do grupo.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft, Camera, Check, CheckCheck, ChevronLeft, ChevronRight, Copy, FileText, Forward, Info, Loader2, MoreHorizontal,
  Pencil, Pin, Play, Plus, Reply, Search, Share, Star, Sticker, Trash2, X,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { Avatar, useMidiaUrl, TextoComLinks, ROTULO_MIDIA, type MensagemItem, type MidiaAberta } from "./WhatsappApp";
import { RESPIRO_TOPO_IOS, ehAppInstaladoIos } from "./areaSegura";

const AZUL = "#1296d4", CINZA = "#667781";
const topoSeguro = () => `calc(max(0.5rem, env(safe-area-inset-top, 0px)) + ${ehAppInstaladoIos() ? RESPIRO_TOPO_IOS : 0}px)`;
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dia = (iso: string) => {
  const d = new Date(iso), h = new Date(), o = new Date(h.getTime() - 86_400_000);
  return d.toDateString() === h.toDateString() ? "hoje" : d.toDateString() === o.toDateString() ? "ontem" : d.toLocaleDateString("pt-BR");
};
async function pedir(rota: string, corpo?: unknown) {
  const r = await authFetch(`/api/whatsapp/${rota}`, corpo ? { method: "POST", body: JSON.stringify(corpo) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || "Não consegui agora. Tente de novo.");
  return j;
}

export function Tracinho({ entrega, size = 16 }: { entrega?: string; size?: number }) {
  if (!entrega) return null;
  const T = entrega === "enviada" ? Check : CheckCheck;
  const nome = entrega === "lida" ? "Lida" : entrega === "entregue" ? "Entregue" : "Enviada";
  return <T size={size} className="shrink-0" style={{ color: entrega === "lida" ? AZUL : CINZA }} aria-label={nome} />;
}

/** Segurar o dedo na mensagem abre o menu; arrastar cancela. */
export function useSegurar(abrir: () => void) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null), ini = useRef({ x: 0, y: 0 }), abriu = useRef(false);
  const parar = () => { if (t.current) clearTimeout(t.current); t.current = null; };
  useEffect(() => parar, []);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      parar(); abriu.current = false;
      if (e.touches.length !== 1) return;
      ini.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      t.current = setTimeout(() => { abriu.current = true; navigator.vibrate?.(12); abrir(); }, 430);
    },
    onTouchMove: (e: React.TouchEvent) => { if (Math.hypot(e.touches[0].clientX - ini.current.x, e.touches[0].clientY - ini.current.y) > 9) parar(); },
    onTouchEnd: (e: React.TouchEvent) => { parar(); if (abriu.current && e.cancelable) e.preventDefault(); },
    onTouchCancel: parar,
  };
}

const EMOJIS = "👍 ❤️ 😂 😮 😢 🙏".split(" ");
const MAIS_EMOJIS = "🎉 👏 🔥 😍 🥰 😊 😁 😅 😉 😎 🤔 🤝 💪 🙌 👌 ✌️ 👀 💯 ✅ ❌ ⭐ 🏡 🏠 📍 💰 📞 ☀️ 🌙 🚀 🎯 💚 💙 😡 😭 😱 🤣 😴 🤗 🥳 👎".split(" ");
export type AcaoMensagem = "responder" | "editar" | "apagar" | "encaminhar" | "fixar" | "salvar-figurinha" | "copiar" | "dados" | "favoritar";

export function MenuMensagem({ msg, fixada, favorita, podeAgir, onAcao, onReagir, onFechar }: {
  msg: MensagemItem; fixada: boolean; favorita: boolean; podeAgir: boolean;
  onAcao: (a: AcaoMensagem, m: MensagemItem) => void; onReagir: (m: MensagemItem, emoji: string) => void; onFechar: () => void;
}) {
  const [mais, setMais] = useState(false), [grade, setGrade] = useState(false);
  const aberto = useRef(Date.now());
  // Soltar o dedo logo depois de abrir não pode fechar nem escolher nada.
  const valendo = () => Date.now() - aberto.current > 350;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onFechar(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onFechar]);
  const minha = msg.deMim, minhaReacao = (msg.reacoes || []).find((r) => r.deMim)?.emoji;
  const item = (I: any, nome: string, a: AcaoMensagem | (() => void), cor?: string) => (
    <button key={nome} type="button" className="w-full flex items-center gap-4 px-5 min-h-[46px] text-[16px] text-left active:bg-[#f0f2f5] md:hover:bg-[#f0f2f5]" style={{ color: cor || "#111b21" }}
      onClick={() => { if (valendo()) typeof a === "function" ? a() : onAcao(a, msg); }}>
      <I size={21} className="shrink-0" style={{ color: cor || "#3b4a54" }} fill={nome === "Tirar dos favoritos" ? "currentColor" : "none"} /> {nome}
    </button>
  );
  const emoji = (e: string) => (
    <button key={e} type="button" aria-label={`Reagir com ${e}`} className="text-[27px] leading-none w-[40px] h-[42px] rounded-full" style={minhaReacao === e ? { backgroundColor: "#d9fdd3" } : undefined}
      onClick={() => { if (valendo()) onReagir(msg, minhaReacao === e ? "" : e); }}>{e}</button>
  );
  const linha = <div className="mx-5 my-1.5 border-t border-[#dfe4e6]" />;
  return createPortal(
    <div className="fixed inset-0 z-[265] overflow-y-auto overscroll-contain" style={{ backgroundColor: "rgba(120,116,108,.45)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)" }} onClick={() => { if (valendo()) onFechar(); }}>
      <div className={`min-h-full flex flex-col justify-center gap-2.5 px-3.5 md:max-w-[640px] md:mx-auto ${minha ? "items-end" : "items-start"}`} style={{ paddingTop: topoSeguro(), paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div role="menu" aria-label="Opções da mensagem" className="contents text-[#111b21]" onClick={(e) => e.stopPropagation()}>
          {podeAgir && !mais && (
            <div className={`bg-white shadow-lg max-w-full p-1.5 ${grade ? "rounded-3xl flex flex-wrap w-[340px]" : "rounded-full flex items-center"}`}>
              {EMOJIS.map(emoji)}
              {grade ? MAIS_EMOJIS.map(emoji) : (
                <button type="button" aria-label="Mais emojis" className="w-10 h-10 rounded-full flex items-center justify-center bg-[#e9edef] text-[#54656f]" onClick={() => { if (valendo()) setGrade(true); }}><Plus size={21} /></button>
              )}
            </div>
          )}
          <div className="rounded-xl px-3 py-2 max-w-[85%] text-[15px] leading-snug shadow" style={{ backgroundColor: minha ? "#d9fdd3" : "#fff" }}>
            <span className="whitespace-pre-wrap break-words" style={{ display: "-webkit-box", WebkitLineClamp: 5, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{msg.texto || msg.nomeArquivo || ROTULO_MIDIA[msg.tipoMidia] || "Mensagem"}</span>
            <span className="flex items-center justify-end gap-1 text-[11.5px]" style={{ color: CINZA }}>{hora(msg.em)} {minha && <Tracinho entrega={msg.entrega} />}</span>
          </div>
          <div className="bg-white rounded-[20px] shadow-xl py-2 w-[250px]">
            {mais ? (
              <>
                {item(ChevronLeft, "Voltar", () => setMais(false))}
                {linha}
                {item(Pin, fixada ? "Desafixar mensagem" : "Fixar mensagem", "fixar")}
                {podeAgir && msg.tipoMidia === "figurinha" && item(Sticker, "Salvar figurinha", "salvar-figurinha")}
                {podeAgir && minha && msg.tipoMidia === "texto" && item(Pencil, "Editar", "editar")}
              </>
            ) : (
              <>
                {podeAgir && item(Reply, "Responder", "responder")}
                {podeAgir && item(Forward, "Encaminhar", "encaminhar")}
                {msg.texto && item(Copy, "Copiar", "copiar")}
                {minha && item(Info, "Dados", "dados")}
                {item(Star, favorita ? "Tirar dos favoritos" : "Favoritar", "favoritar")}
                {podeAgir && minha && item(Trash2, "Apagar", "apagar", "#d3273e")}
                {linha}
                {item(MoreHorizontal, "Mais…", () => setMais(true))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Tela({ titulo, onVoltar, direita, children }: { titulo: string; onVoltar: () => void; direita?: React.ReactNode; children: React.ReactNode }) {
  return createPortal(
    <div role="dialog" aria-label={titulo} className="fixed inset-0 z-[262] md:bg-black/45 md:p-6 md:flex md:justify-center" style={{ fontFamily: "'Segoe UI','Helvetica Neue',Arial,sans-serif" }}>
      <div className="h-full w-full md:max-w-[460px] md:rounded-2xl overflow-y-auto overscroll-contain bg-[#f0f2f5] text-[#111b21]">
        <div className="sticky top-0 z-10 bg-white flex items-center gap-2 px-2 pb-2" style={{ paddingTop: topoSeguro() }}>
          <button type="button" aria-label="Voltar" onClick={onVoltar} className="w-11 h-11 rounded-full flex items-center justify-center text-[#3b4a54] active:bg-black/5"><ArrowLeft size={22} /></button>
          <div className="flex-1 text-center text-[17px] font-semibold truncate">{titulo}</div>
          <div className="w-11">{direita}</div>
        </div>
        <div style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}>{children}</div>
      </div>
    </div>,
    document.body
  );
}
const Erro = ({ t, repetir }: { t: string; repetir?: () => void }) => (
  <div className="px-5 py-6 text-[15px] text-[#b3261e]" role="alert">
    {t} {repetir && <button type="button" onClick={repetir} className="block mt-3 rounded-full px-5 min-h-[44px] font-semibold text-white" style={{ backgroundColor: "#00a884" }}>Tentar de novo</button>}
  </div>
);
const Carregando = () => <div className="flex justify-center py-10 text-[#54656f]" role="status" aria-label="Carregando"><Loader2 className="animate-spin" size={26} /></div>;

interface Pessoa { jid: string; nome: string; fotoUrl: string | null; entregue: string | null; lida: string | null }
export function DadosMensagem({ jid, msg, onVoltar }: { jid: string; msg: MensagemItem; onVoltar: () => void }) {
  const [d, setD] = useState<any>(null), [erro, setErro] = useState(""), [aberta, setAberta] = useState("");
  const carregar = () => { setErro(""); pedir(`conversas/${encodeURIComponent(jid)}/mensagens/${encodeURIComponent(msg.id)}/dados`).then(setD, (e) => setErro(e.message)); };
  useEffect(carregar, [jid, msg.id]);
  const quando = (iso: string | null) => (iso ? <span className="text-[14px]" style={{ color: CINZA }}>{dia(iso)} <b className="font-medium text-[#111b21]">{hora(iso)}</b></span> : <span className="text-[14px]" style={{ color: CINZA }}>ainda não</span>);
  const linha = (cor: string, nome: string, em: string | null) => (
    <div className="flex items-center gap-3.5 min-h-[54px] text-[16px]"><CheckCheck size={23} style={{ color: cor }} /><span className="flex-1">{nome}</span>{quando(em)}</div>
  );
  const secao = (cor: string, nome: string, ps: Pessoa[], vazio: string) => (
    <div className="mt-4 px-3">
      <div className="flex items-center gap-2.5 px-3.5 mb-2 text-[14.5px] font-semibold text-[#3b4a54]"><CheckCheck size={20} style={{ color: cor }} /><span className="flex-1">{nome}</span><span style={{ color: CINZA }}>{ps.length}</span></div>
      <div className="bg-white rounded-2xl px-4 divide-y divide-[#e6eaec]">
        {ps.length ? ps.map((p) => (
          <button key={p.jid} type="button" aria-expanded={aberta === p.jid} onClick={() => setAberta(aberta === p.jid ? "" : p.jid)} className="w-full text-left py-2">
            <span className="flex items-center gap-3.5 min-h-[40px] text-[16px]"><Avatar nome={p.nome} fotoUrl={p.fotoUrl} size={38} /><span className="flex-1 truncate">{p.nome}</span>{aberta !== p.jid && quando(p.lida || p.entregue)}</span>
            {aberta === p.jid && (
              <span className="block pl-[52px] text-[14.5px]">
                <span className="flex justify-between py-1">Lida {quando(p.lida)}</span>
                <span className="flex justify-between py-1">Entregue {quando(p.entregue)}</span>
              </span>
            )}
          </button>
        )) : <p className="py-3.5 text-[15px]" style={{ color: CINZA }}>{vazio}</p>}
      </div>
    </div>
  );
  const ordem = (c: "lida" | "entregue") => (a: Pessoa, b: Pessoa) => String(a[c]).localeCompare(String(b[c]));
  return (
    <Tela titulo="Dados da mensagem" onVoltar={onVoltar}>
      <div className="px-3.5 pt-3 pb-4 flex flex-col items-end gap-2.5" style={{ backgroundColor: "#efeae2" }}>
        <div className="self-center bg-white rounded-lg px-3 py-1 text-[12.5px] text-[#54656f] first-letter:uppercase">{dia(msg.em)}</div>
        <div className="rounded-xl px-3 py-2 max-w-[85%] text-[15.5px]" style={{ backgroundColor: "#d9fdd3" }}>
          <span className="whitespace-pre-wrap break-words">{msg.texto || msg.nomeArquivo || ROTULO_MIDIA[msg.tipoMidia] || "Mensagem"}</span>
          <span className="flex items-center justify-end gap-1 text-[11.5px]" style={{ color: CINZA }}>{hora(msg.em)} <Tracinho entrega={msg.entrega} /></span>
        </div>
      </div>
      {erro ? <Erro t={erro} repetir={carregar} /> : !d ? <Carregando /> : d.semDados ? (
        <p className="px-5 py-6 text-[15px] text-[#3b4a54]">O sistema não guardou esses horários desta mensagem. Eles aparecem nas mensagens enviadas a partir de agora.</p>
      ) : d.pessoas ? (
        <>
          {secao(AZUL, "Lida por", d.pessoas.filter((p: Pessoa) => p.lida).sort(ordem("lida")), "Ninguém leu ainda.")}
          {secao(CINZA, "Entregue para", d.pessoas.filter((p: Pessoa) => !p.lida).sort(ordem("entregue")), d.pessoas.length ? "Todos que receberam já leram." : "Ainda não foi entregue.")}
        </>
      ) : (
        <div className="bg-white rounded-2xl mx-3 mt-4 px-4 divide-y divide-[#e6eaec]">{linha(AZUL, "Lida", d.lida)}{linha(CINZA, "Entregue", d.entregue)}</div>
      )}
    </Tela>
  );
}

function CartaoMidia({ jid, m, onAbrir }: { jid: string; m: any; onAbrir: (d: MidiaAberta) => void }) {
  const caixa = useRef<HTMLButtonElement>(null), [vendo, setVendo] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver((e) => { if (e[0].isIntersecting) { setVendo(true); o.disconnect(); } }, { rootMargin: "200px" });
    if (caixa.current) o.observe(caixa.current);
    return () => o.disconnect();
  }, []);
  const doc = m.tipoMidia === "documento";
  const { url, erro } = useMidiaUrl(vendo ? jid : null, vendo ? m.id : null);
  const nome = m.nomeArquivo || ROTULO_MIDIA[m.tipoMidia] || "Arquivo";
  const pdf = doc && (/pdf/i.test(m.mimeArquivo || "") || /\.pdf$/i.test(m.nomeArquivo || ""));
  return (
    <button ref={caixa} type="button" disabled={!url} aria-label={`Abrir ${nome}`} onClick={() => url && onAbrir({ url, nome, tipo: pdf ? "pdf" : doc ? "documento" : m.tipoMidia } as MidiaAberta)} className="relative aspect-square rounded-lg overflow-hidden bg-white flex items-center justify-center text-[#54656f]">
      {erro ? <span className="text-[12px] px-1">Indisponível</span> : doc ? <span className="flex flex-col items-center gap-1.5 px-2 text-[12px] w-full"><FileText size={26} /><span className="w-full truncate text-center">{nome}</span></span>
        : !url ? <Loader2 size={18} className="animate-spin" /> : m.tipoMidia === "imagem" ? <img src={url} alt={nome} loading="lazy" className="w-full h-full object-cover" />
        : <><video src={`${url}#t=0.1`} preload="metadata" muted playsInline className="w-full h-full object-cover" /><Play size={26} className="absolute text-white drop-shadow" fill="currentColor" /></>}
    </button>
  );
}

/** Corta a foto no meio, 640×640, como o WhatsApp usa. */
async function fotoQuadrada(f: File): Promise<string> {
  const url = URL.createObjectURL(f);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    const l = Math.min(i.naturalWidth, i.naturalHeight), c = document.createElement("canvas");
    c.width = c.height = 640;
    c.getContext("2d")!.drawImage(i, (i.naturalWidth - l) / 2, (i.naturalHeight - l) / 2, l, l, 0, 0, 640, 640);
    return c.toDataURL("image/jpeg", 0.88);
  } finally { URL.revokeObjectURL(url); }
}

interface Membro { jid: string; numero: string; nome?: string; admin: boolean; fotoUrl: string | null }
export function TelaGrupo({ jid, nome, fotoUrl, participantes, souAdmin, onConversar, erroContato, onIr, onAbrirMidia, onMudou, onVoltar }: {
  jid: string; nome: string; fotoUrl?: string | null; participantes?: number; souAdmin: boolean;
  onConversar: (jid: string, nome: string) => void; erroContato: string; onIr: (id: string) => boolean;
  onAbrirMidia: (d: MidiaAberta) => void; onMudou: () => void; onVoltar: () => void;
}) {
  const base = `grupos/${encodeURIComponent(jid)}`;
  const [g, setG] = useState<any>(null), [erro, setErro] = useState("");
  const [membros, setMembros] = useState<Membro[] | null>(null), [erroM, setErroM] = useState("");
  const [aba, setAba] = useState<"membros" | "midia" | "config">("membros");
  const [midias, setMidias] = useState<any[] | null>(null), [erroMidia, setErroMidia] = useState("");
  const [filtro, setFiltro] = useState<string | null>(null), [desc, setDesc] = useState(false);
  const [q, setQ] = useState<string | null>(null), [achadas, setAchadas] = useState<any[] | null>(null);
  const [ed, setEd] = useState<{ acao: string; titulo: string; valor: string; pergunta: string } | null>(null);
  const [salvando, setSalvando] = useState(false), [erroEd, setErroEd] = useState(""), [aviso, setAviso] = useState("");
  const arquivo = useRef<HTMLInputElement>(null);

  const carregar = () => { setErro(""); pedir(`${base}/dados`).then(setG, (e) => setErro(e.message)); };
  const carregarMembros = () => { setErroM(""); pedir(`${base}/participantes`).then((j) => setMembros(j.participantes || []), (e) => setErroM(e.message)); };
  useEffect(() => { carregar(); carregarMembros(); }, [jid]);
  const carregarMidia = () => { setErroMidia(""); pedir(`conversas/${encodeURIComponent(jid)}/busca?midia=1`).then((j) => setMidias(j.itens), (e) => setErroMidia(e.message)); };
  useEffect(() => { if (aba === "midia" && !midias) carregarMidia(); }, [aba]);
  useEffect(() => {
    if (!q || q.trim().length < 2) { setAchadas(null); return; }
    let vivo = true;
    const t = setTimeout(() => pedir(`conversas/${encodeURIComponent(jid)}/busca?q=${encodeURIComponent(q.trim())}`).then((j) => vivo && setAchadas(j.itens), (e) => vivo && setAviso(e.message)), 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [q]);

  const abrirEd = (acao: string, titulo: string, valor: string, pergunta: string) => { setErroEd(""); setEd({ acao, titulo, valor, pergunta }); };
  const salvar = async () => {
    if (!ed || salvando) return;
    setSalvando(true); setErroEd("");
    try {
      await pedir(`${base}/editar`, { acao: ed.acao, valor: ed.valor });
      setEd(null); setAviso(ed.acao === "adicionar" ? "Pessoa adicionada ao grupo." : "Pronto, mudou no WhatsApp.");
      carregar(); onMudou();
      if (ed.acao === "adicionar") carregarMembros();
    } catch (e: any) { setErroEd(e.message); } finally { setSalvando(false); }
  };
  const compartilhar = async () => {
    setAviso("");
    try {
      const { link } = await pedir(`${base}/convite`);
      if (navigator.share) await navigator.share({ title: nomeG, url: link }).catch(() => {});
      else { await navigator.clipboard.writeText(link); setAviso("Link do convite copiado."); }
    } catch (e: any) { setAviso(e.message); }
  };
  const nomeG = g?.nome || nome, total = membros?.length || g?.membros || participantes || 0;
  const visiveis = (membros || []).filter((m) => !filtro || `${m.nome || ""} ${m.numero}`.toLowerCase().includes(filtro.toLowerCase()))
    .sort((a, b) => Number(b.admin) - Number(a.admin) || Number(!!b.nome) - Number(!!a.nome) || (a.nome || a.numero).localeCompare(b.nome || b.numero));
  const botao = (I: any, t: string, f: () => void) => <button type="button" onClick={f} className="flex-1 bg-white rounded-2xl py-3 flex flex-col items-center gap-1.5 text-[14px] active:bg-[#e9edef]"><I size={22} style={{ color: "#06785b" }} />{t}</button>;
  const chave = (t: string, ligado: boolean, sim: string, nao: string, pSim: string, pNao: string) => (
    <button type="button" role="switch" aria-checked={ligado} onClick={() => abrirEd("config", t, ligado ? nao : sim, ligado ? pNao : pSim)} className="w-full flex items-center gap-3 min-h-[60px] text-[16px] text-left">
      <span className="flex-1">{t}</span>
      <span className="w-[46px] h-[28px] rounded-full p-[3px] shrink-0" style={{ backgroundColor: ligado ? "#00a884" : "#b6c0c5" }}><span className="block w-[22px] h-[22px] rounded-full bg-white" style={{ marginLeft: ligado ? 18 : 0 }} /></span>
    </button>
  );
  const campo = "w-full rounded-lg border border-[#c5ccd1] px-3 text-[16px] outline-none focus:border-[#00a884]";

  if (q !== null) {
    return (
      <Tela titulo="Pesquisar no grupo" onVoltar={() => { setQ(null); setAchadas(null); }}>
        <div className="p-3"><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Digite uma palavra" aria-label="Pesquisar no grupo" className={`${campo} min-h-[48px] bg-white`} /></div>
        {q.trim().length < 2 ? null : !achadas ? <Carregando /> : !achadas.length ? <p className="px-5 text-[15px] text-[#54656f]">Nenhuma mensagem com essa palavra.</p> : (
          <div className="bg-white mx-3 rounded-2xl px-4 divide-y divide-[#e6eaec]">
            {achadas.map((m) => (
              <button key={m.id} type="button" className="w-full text-left py-3" onClick={() => { if (!onIr(m.id)) setAviso("Essa mensagem é antiga e não está aberta na conversa."); }}>
                <span className="flex justify-between text-[13px]" style={{ color: CINZA }}><span className="truncate">{m.deMim ? "Você" : m.autor || "Sem nome"}</span><span className="shrink-0 pl-2">{dia(m.em)} {hora(m.em)}</span></span>
                <span className="text-[15px] line-clamp-2 break-words">{m.texto}</span>
              </button>
            ))}
          </div>
        )}
        {aviso && <p className="px-5 py-3 text-[14.5px] text-[#3b4a54]" role="status">{aviso}</p>}
      </Tela>
    );
  }
  return (
    <Tela titulo="Dados do grupo" onVoltar={onVoltar} direita={g?.editar && <button type="button" aria-label="Mudar o nome do grupo" onClick={() => abrirEd("nome", "Nome do grupo", nomeG, "Muda para todos do grupo.")} className="w-11 h-11 rounded-full flex items-center justify-center text-[#3b4a54]"><Pencil size={20} /></button>}>
      <div className="px-3 pt-4">
        <div className="relative w-[96px] h-[96px] mx-auto">
          <Avatar nome={nomeG} fotoUrl={g?.fotoUrl || fotoUrl} size={96} grupo />
          {g?.editar && <button type="button" aria-label="Trocar a foto do grupo" onClick={() => arquivo.current?.click()} className="absolute -right-2 -bottom-1 w-11 h-11 rounded-full text-white flex items-center justify-center border-[3px] border-[#f0f2f5]" style={{ backgroundColor: "#00a884" }}><Camera size={19} /></button>}
          <input ref={arquivo} type="file" accept="image/*" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (f) try { abrirEd("foto", "Foto do grupo", await fotoQuadrada(f), "Muda para todos do grupo."); } catch { setAviso("Não consegui abrir essa foto. Escolha outra."); }
          }} />
        </div>
        <h2 className="text-center text-[22px] font-bold mt-3 break-words">{nomeG}</h2>
        <p className="text-center text-[14px] text-[#54656f]">Grupo{total ? ` · ${total} membros` : ""}</p>
        {g?.descricao ? (
          <button type="button" onClick={() => setDesc(true)} className="flex w-full justify-center gap-1.5 px-4 py-2 text-[14px] text-[#54656f]"><span className="truncate">{g.descricao.split("\n")[0]}</span><b className="shrink-0 font-semibold" style={{ color: "#06785b" }}>Ler mais</b></button>
        ) : g?.editar ? <button type="button" onClick={() => abrirEd("descricao", "Descrição do grupo", "", "Muda para todos do grupo.")} className="block mx-auto px-4 py-2 text-[14px] font-semibold" style={{ color: "#06785b" }}>Colocar descrição</button> : null}
        {erro && <Erro t={erro} repetir={carregar} />}
        <div className="flex gap-2.5 mt-3">{g?.gerir && botao(Share, "Compartilhar", () => void compartilhar())}{botao(Search, "Pesquisar", () => { setAviso(""); setQ(""); })}</div>
        {(aviso || erroContato) && <p className="text-center text-[14.5px] mt-3 text-[#3b4a54]" role="status">{erroContato || aviso}</p>}
        <div className="flex justify-center gap-1 mt-4" role="tablist">
          {([["membros", "Membros"], ["midia", "Mídia"], ...(g?.gerir ? [["config", "Configurações"]] : [])] as [typeof aba, string][]).map(([k, t]) => (
            <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)} className="rounded-full px-4 min-h-[42px] text-[14.5px] font-semibold" style={aba === k ? { backgroundColor: "#1f3010", color: "#fff" } : { color: "#54656f" }}>{t}</button>
          ))}
        </div>
        {aba === "membros" && (
          <>
            <div className="flex items-center justify-between px-3.5 mt-2 text-[14.5px] font-semibold text-[#54656f]"><span>{total ? `${total} membros` : "Membros"}</span><button type="button" aria-label="Procurar membro" onClick={() => setFiltro(filtro === null ? "" : null)} className="w-11 h-11 flex items-center justify-center"><Search size={19} /></button></div>
            {filtro !== null && <input autoFocus value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Nome ou número" aria-label="Procurar membro" className={`${campo} min-h-[46px] bg-white mb-2`} />}
            <div className="bg-white rounded-2xl px-3.5 divide-y divide-[#e6eaec]">
              {g?.gerir && <button type="button" onClick={() => abrirEd("adicionar", "Adicionar membro", "", "A pessoa entra no grupo na hora.")} className="w-full flex items-center gap-3.5 min-h-[60px] text-[16px]"><span className="w-[42px] h-[42px] rounded-full flex items-center justify-center" style={{ backgroundColor: "#e4eae7", color: "#1f3010" }}><Plus size={22} /></span>Adicionar membros</button>}
              {erroM ? <Erro t={erroM} repetir={carregarMembros} /> : !membros ? <Carregando /> : visiveis.map((m) => (
                <button key={m.jid} type="button" disabled={!souAdmin} onClick={() => onConversar(m.jid, m.nome || "")} className="w-full flex items-center gap-3.5 min-h-[60px] text-left">
                  <Avatar nome={m.nome || m.numero || "?"} fotoUrl={m.fotoUrl} size={42} />
                  <span className="flex-1 min-w-0"><span className="block truncate text-[16px]">{m.nome || m.numero || "Sem nome"}</span>{(m.nome || !m.numero) && <span className="block text-[13px]" style={{ color: CINZA }}>{m.numero || "número oculto"}</span>}</span>
                  {m.admin && <span className="text-[13.5px]" style={{ color: CINZA }}>Admin</span>}
                  {souAdmin && <ChevronRight size={18} style={{ color: CINZA }} />}
                </button>
              ))}
              {membros && !visiveis.length && <p className="py-4 text-[15px] text-[#54656f]">Ninguém com esse nome ou número.</p>}
            </div>
          </>
        )}
        {aba === "midia" && <div className="mt-3">{erroMidia ? <Erro t={erroMidia} repetir={carregarMidia} /> : !midias ? <Carregando /> : !midias.length ? <p className="text-center py-6 text-[15px] text-[#54656f]">Nenhuma foto, vídeo ou arquivo guardado.</p> : <div className="grid grid-cols-3 gap-1.5">{midias.map((m) => <CartaoMidia key={m.id} jid={jid} m={m} onAbrir={onAbrirMidia} />)}</div>}</div>}
        {aba === "config" && g && (
          <div className="bg-white rounded-2xl px-4 divide-y divide-[#e6eaec] mt-3">
            {chave("Só administradores mandam mensagem", g.soAdminEscreve, "announcement", "not_announcement", "Os outros membros vão só ler o grupo.", "Todos os membros vão poder mandar mensagem.")}
            {chave("Só administradores mudam nome, foto e descrição", g.soAdminEdita, "locked", "unlocked", "Os outros membros não vão mais mudar os dados do grupo.", "Todos os membros vão poder mudar os dados do grupo.")}
          </div>
        )}
      </div>
      {(desc || ed) && (
        <div className="fixed inset-0 z-20 flex items-end md:items-center justify-center bg-black/45" onClick={() => { if (!salvando) { setDesc(false); setEd(null); } }}>
          <div className="bg-white w-full md:max-w-[440px] rounded-t-2xl md:rounded-2xl p-4 max-h-[80dvh] overflow-y-auto" style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <button type="button" aria-label="Fechar" onClick={() => { setDesc(false); setEd(null); }} className="w-11 h-11 rounded-full bg-[#f0f2f5] flex items-center justify-center"><X size={20} /></button>
              <div className="flex-1 text-center text-[16.5px] font-semibold">{ed ? ed.titulo : "Descrição do grupo"}</div>
              <div className="w-11">{!ed && g?.editar && <button type="button" aria-label="Mudar a descrição" onClick={() => { setDesc(false); abrirEd("descricao", "Descrição do grupo", g.descricao, "Muda para todos do grupo."); }} className="w-11 h-11 rounded-full bg-[#f0f2f5] flex items-center justify-center"><Pencil size={19} /></button>}</div>
            </div>
            {!ed ? <div className="whitespace-pre-wrap break-words text-[15.5px] leading-relaxed"><TextoComLinks texto={g?.descricao || ""} /></div> : (
              <form onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
                {ed.acao === "foto" ? <img src={ed.valor} alt="Foto nova do grupo" className="w-40 h-40 rounded-full mx-auto" />
                  : ed.acao === "descricao" ? <textarea autoFocus rows={7} maxLength={2048} aria-label={ed.titulo} value={ed.valor} onChange={(e) => setEd({ ...ed, valor: e.target.value })} className={`${campo} py-2.5`} />
                  : ed.acao !== "config" && <input autoFocus type={ed.acao === "adicionar" ? "tel" : "text"} maxLength={100} aria-label={ed.titulo} placeholder={ed.acao === "adicionar" ? "Número com DDD" : ""} value={ed.valor} onChange={(e) => setEd({ ...ed, valor: e.target.value })} className={`${campo} min-h-[48px]`} />}
                <p className="text-[14.5px] text-[#3b4a54] mt-3">{ed.pergunta}</p>
                {erroEd && <p className="text-[14.5px] text-[#b3261e] mt-2" role="alert">{erroEd}</p>}
                <div className="flex gap-2 mt-4">
                  <button type="button" disabled={salvando} onClick={() => setEd(null)} className="flex-1 rounded-full min-h-[46px] text-[15px] font-semibold bg-[#e9edef] text-[#3b4a54]">Cancelar</button>
                  <button type="submit" disabled={salvando || (ed.acao !== "descricao" && !ed.valor.trim())} className="flex-1 rounded-full min-h-[46px] text-[15px] font-semibold text-white disabled:opacity-60" style={{ backgroundColor: "#00a884" }}>{salvando ? "Mudando…" : ed.acao === "adicionar" ? "Adicionar" : "Confirmar"}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </Tela>
  );
}
