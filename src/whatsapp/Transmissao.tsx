// Aba Transmissão (26/12/2026, pedido do Rafael): escolher quem recebe,
// escrever e ver o horário de cada envio. O disparo fica desligado até o
// número oficial do WhatsApp ser ligado: esta tela não envia nada.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Loader2, Paperclip, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { emMB, prepararAnexo, type Anexo } from "./anexoTransmissao";
import {
  dataLocal, duracao, INTERVALOS, janelaValida, montarAgenda, montarMensagem, noPeriodo, rotuloIntervalo,
  type Periodo, type Pessoa, type Situacao,
} from "./transmissaoRegras";

const ROTULO: Record<Situacao, string> = {
  interesse: "Tem interesse", parou: "Parou de responder", espera: "Esperando sua resposta", conferir: "Conferir",
  comprou: "Já comprou", fora: "Não é cliente", nao_quer: "Não quer receber", lendo: "Ainda não lida",
};
const GRUPOS: Situacao[] = ["interesse", "parou", "espera"];
const PASSOS = ["Quem", "Pessoas", "Mensagem", "Envio"];
const VERDE = "#00805f", ESCURO = "#075e54";
const CHAVE_RECADO = "wa-transmissao-recado";

async function api(caminho: string, corpo?: unknown) {
  const r = await authFetch(`/api/whatsapp/transmissao${caminho}`, corpo ? { method: "POST", body: JSON.stringify(corpo) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || "Não consegui agora. Tente de novo.");
  return j;
}
const plural = (n: number, s = "pessoa", p = "pessoas") => `${n} ${n === 1 ? s : p}`;
const quando = (em: string) => {
  const dias = Math.round((new Date(dataLocal(new Date())).getTime() - new Date(dataLocal(new Date(em))).getTime()) / 86_400_000);
  return dias <= 0 ? "hoje" : dias === 1 ? "ontem" : `há ${dias} dias`;
};

const Caixa = ({ marcada }: { marcada: boolean }) => (
  <span className="w-[26px] h-[26px] rounded-lg border-2 grid place-items-center shrink-0" style={marcada ? { background: "#00a884", borderColor: "#00a884", color: "#fff" } : { borderColor: "#9aa6ac" }}>
    {marcada && <Check size={16} strokeWidth={3} />}
  </span>
);
const Escolha = ({ ativa, onClick, children }: { ativa: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button type="button" aria-pressed={ativa} onClick={onClick} className="min-h-[50px] px-2 rounded-2xl border text-[16px] font-semibold text-center" style={ativa ? { background: ESCURO, borderColor: ESCURO, color: "#fff" } : { background: "#fff", borderColor: "#cfd7da", color: "#111b21" }}>{children}</button>
);
const Titulo = ({ children }: { children: React.ReactNode }) => <h3 className="text-[16px] font-semibold mt-6 mb-2.5">{children}</h3>;
const Quadro = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <div className={`bg-white rounded-2xl border border-[#e6eaec] ${className}`}>{children}</div>;
const campo = "w-full min-w-0 min-h-[48px] mt-1 px-3 rounded-xl border border-[#cfd7da] bg-white text-[16px] text-[#111b21] appearance-none";
const link = "min-h-[46px] text-[16px] font-semibold text-[#06785b]";

export default function Transmissao({ onAbrirConversa }: { onAbrirConversa: (jid: string) => void }) {
  const [pessoas, setPessoas] = useState<Pessoa[] | null>(null);
  const [faltam, setFaltam] = useState(0);
  const [audiosFaltando, setAudiosFaltando] = useState(0);
  const [erro, setErro] = useState("");
  const [leitura, setLeitura] = useState<"" | "lendo" | "pausa" | "parou">("");
  const [tentativa, setTentativa] = useState(0);
  const [passo, setPasso] = useState(1);
  const [vendoFora, setVendoFora] = useState(false);
  const [periodo, setPeriodo] = useState<Periodo>("7");
  const [de, setDe] = useState(() => dataLocal(new Date(Date.now() - 30 * 86_400_000)));
  const [ate, setAte] = useState(() => dataLocal(new Date()));
  const [sits, setSits] = useState<Set<Situacao>>(() => new Set(GRUPOS));
  const [tiradas, setTiradas] = useState<Set<string>>(() => new Set());
  const [quantas, setQuantas] = useState(20);
  const [vendo, setVendo] = useState<Pessoa | null>(null);
  const [porPessoa, setPorPessoa] = useState(true);
  const [recado, setRecado] = useState(() => { try { return localStorage.getItem(CHAVE_RECADO) || ""; } catch { return ""; } });
  const [sugerindo, setSugerindo] = useState(false);
  const [erroMsg, setErroMsg] = useState("");
  const [anexo, setAnexo] = useState<Anexo | null>(null);
  const [preparo, setPreparo] = useState<number | null>(null);
  const [erroAnexo, setErroAnexo] = useState("");
  const [intervalo, setIntervalo] = useState(60);
  const [das, setDas] = useState("08:00");
  const [asFim, setAsFim] = useState("18:00");
  const [desde, setDesde] = useState(0);
  const topo = useRef<HTMLDivElement>(null);
  const cancela = useRef<AbortController | null>(null);

  const carregar = useCallback(async () => {
    const j = await api("");
    setPessoas(j.pessoas || []); setFaltam(j.faltam || 0); setAudiosFaltando(j.audiosFaltando || 0); setErro("");
    return j.faltam as number;
  }, []);

  // Lê aos poucos enquanto a aba está aberta; o que já foi lido fica.
  useEffect(() => {
    let vivo = true, relogio: any;
    const dormir = (ms: number) => new Promise<void>((ok) => { relogio = setTimeout(ok, ms); });
    (async () => {
      try {
        let resta = await carregar(), falhas = 0, n = 0;
        while (vivo && resta > 0) {
          setLeitura("lendo");
          let j: any = null;
          try { j = await api("/ler", {}); } catch (e: any) { if (++falhas >= 3) { if (vivo) { setErro(e.message); setLeitura("parou"); } return; } await dormir(4000); continue; }
          if (!vivo) return;
          resta = j.faltam; setFaltam(resta);
          if (j.pausa) {
            if (++falhas >= 5) { setLeitura("parou"); return; }
            setLeitura("pausa"); await dormir(j.pausa === "limite" ? 60_000 : 8000);
          } else if (j.feitas || j.audios) falhas = 0;
          else if (++falhas >= 5) { setLeitura("parou"); return; }
          if (++n % 4 === 0 && vivo) await carregar().catch(() => 0);
        }
        if (vivo) { if (n) await carregar().catch(() => 0); setLeitura(""); }
      } catch (e: any) { if (vivo) setErro(e.message); }
    })();
    return () => { vivo = false; clearTimeout(relogio); };
  }, [carregar, tentativa]);

  useEffect(() => () => cancela.current?.abort(), []);
  useEffect(() => () => { if (anexo) URL.revokeObjectURL(anexo.url); }, [anexo]);
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(CHAVE_RECADO, recado); } catch { /* sem espaço */ } }, 400); return () => clearTimeout(t); }, [recado]);
  // Esconde o "+" de nova venda, que ficaria por cima do botão.
  useEffect(() => { document.body.classList.add("wa-transmissao"); return () => document.body.classList.remove("wa-transmissao"); }, []);

  const noTempo = useMemo(() => (pessoas || []).filter((p) => noPeriodo(p.em, periodo, de, ate)), [pessoas, periodo, de, ate]);
  const conta = (s: Situacao) => noTempo.filter((p) => p.situacao === s).length;
  const escolhidas = useMemo(() => noTempo.filter((p) => sits.has(p.situacao)), [noTempo, sits]);
  const vao = useMemo(() => escolhidas.filter((p) => !tiradas.has(p.jid)), [escolhidas, tiradas]);
  const deFora = useMemo(() => (pessoas || []).filter((p) => ["comprou", "fora", "nao_quer"].includes(p.situacao)), [pessoas]);
  const agenda = useMemo(() => montarAgenda(vao.length, intervalo, das, asFim, desde || Date.now() + 60_000), [vao.length, intervalo, das, asFim, desde]);
  const janelaOk = janelaValida(das, asFim), todos = GRUPOS.every((s) => sits.has(s));

  const ir = (n: number) => { setPasso(n); setVendoFora(false); setQuantas(20); setErroMsg(""); if (n >= 3) setDesde(Date.now() + 60_000); requestAnimationFrame(() => { const y = (topo.current?.getBoundingClientRect().top || 0) + window.scrollY - 120; if (window.scrollY > y) window.scrollTo({ top: Math.max(0, y) }); }); };
  const trocar = (s: Situacao) => setSits((a) => { const b = new Set(a); b.has(s) ? b.delete(s) : b.add(s); return b; });

  async function escolherArquivo(f?: File) {
    if (!f) return;
    cancela.current?.abort();
    const c = new AbortController();
    cancela.current = c;
    setErroAnexo(""); setPreparo(0);
    try {
      const a = await prepararAnexo(f, (n) => { if (!c.signal.aborted) setPreparo(n); }, c.signal);
      if (c.signal.aborted) URL.revokeObjectURL(a.url); else setAnexo(a);
    } catch (e: any) { if (!c.signal.aborted) setErroAnexo(e.message); }
    if (!c.signal.aborted) setPreparo(null);
  }
  async function sugerir() {
    setSugerindo(true); setErroMsg("");
    try { setRecado((await api("/sugestao", { recado })).recado); } catch (e: any) { setErroMsg(e.message); }
    setSugerindo(false);
  }
  async function corrigir(situacao: string | null) {
    if (!vendo) return;
    try { await api("/corrigir", { jid: vendo.jid, situacao }); await carregar(); setVendo(null); } catch (e: any) { setErroMsg(e.message); }
  }

  const horaDe = (i: number) => {
    const d = new Date(agenda[i]), hoje = dataLocal(d) === dataLocal(new Date());
    return `${hoje ? "" : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} `}${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", ...(intervalo % 60 ? { second: "2-digit" as const } : {}) })}`;
  };
  const linhaPessoa = (p: Pessoa, marcavel: boolean) => {
    const on = !tiradas.has(p.jid);
    return (
      <div key={p.jid} className="flex items-center border-b border-[#e6eaec] md:rounded-xl md:border md:bg-white min-w-0">
        <button type="button" aria-pressed={marcavel ? on : undefined} onClick={() => (marcavel ? setTiradas((a) => { const b = new Set(a); b.has(p.jid) ? b.delete(p.jid) : b.add(p.jid); return b; }) : (setErroMsg(""), setVendo(p)))} className="flex items-center gap-3.5 flex-1 min-w-0 min-h-[66px] py-2.5 pl-4 text-left">
          {marcavel && <Caixa marcada={on} />}
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] truncate">{p.nome || p.fone}</span>
            <span className="block text-[14px] text-[#5b6b74] line-clamp-2">{marcavel ? "" : `${ROTULO[p.situacao]}. `}{p.resumo ? `${p.resumo.replace(/\.$/, "")}, ` : ""}{quando(p.em)}</span>
          </span>
        </button>
        <button type="button" onClick={() => { setErroMsg(""); setVendo(p); }} aria-label={`Ver ${p.nome || p.fone}`} className="w-12 min-h-[66px] grid place-items-center text-[#667781] shrink-0"><ChevronRight size={20} /></button>
      </div>
    );
  };

  if (!pessoas) {
    return (
      <Quadro className="p-6 text-center text-[16px]">
        {erro ? <><p role="alert">{erro}</p><button type="button" className={link} onClick={() => { setErro(""); setTentativa((t) => t + 1); }}>Tentar de novo</button></> : <span className="inline-flex items-center gap-2 text-[#54656f]"><Loader2 size={18} className="animate-spin" /> Carregando as pessoas…</span>}
      </Quadro>
    );
  }
  const lidas = pessoas.length - faltam;
  const mostrar = vendoFora ? deFora : escolhidas;

  return (
    <div ref={topo} className="text-[#111b21] max-w-5xl pb-28">
      <div className="grid grid-cols-4 gap-1.5">
        {PASSOS.map((t, i) => <span key={t} aria-current={i + 1 === passo ? "step" : undefined} className="border-t-4 pt-1.5 text-[12px] min-[360px]:text-[13.5px] truncate" style={i < passo ? { borderColor: "#00a884", color: ESCURO, fontWeight: 650 } : { borderColor: "#d0d8db", color: "#5b6b74" }}>{t}</span>)}
      </div>
      {(passo > 1 || vendoFora) && <button type="button" onClick={() => (vendoFora ? setVendoFora(false) : ir(passo - 1))} className={`${link} flex items-center gap-1 mt-2 -ml-1`}><ChevronLeft size={20} /> Voltar</button>}

      {passo === 1 && !vendoFora && (
        <>
          <h2 className="text-[23px] leading-tight font-bold mt-5">Para quem você quer enviar?</h2>
          {(faltam > 0 || erro) && (
            <Quadro className="p-4 mt-4">
              <div className="flex justify-between gap-3 text-[15px]"><span>{leitura === "parou" ? "A leitura parou" : leitura === "pausa" ? "A IA pediu uma pausa. Já continuo." : "Lendo as conversas"}</span><b className="tabular-nums shrink-0">{lidas} de {pessoas.length}</b></div>
              <div className="h-2.5 rounded-full bg-[#d5dcdf] overflow-hidden mt-2.5" role="progressbar" aria-valuenow={lidas} aria-valuemax={pessoas.length}><div className="h-full bg-[#00a884]" style={{ width: `${(lidas / Math.max(1, pessoas.length)) * 100}%` }} /></div>
              {leitura === "parou" ? <button type="button" className={link} onClick={() => { setErro(""); setLeitura(""); setTentativa((t) => t + 1); }}>Continuar a leitura</button> : <p className="text-[14px] text-[#54656f] mt-2">Deixe esta tela aberta. O que já foi lido fica guardado.</p>}
            </Quadro>
          )}
          <div className="md:grid md:grid-cols-2 md:gap-8">
            <div>
              <Titulo>Período da conversa</Titulo>
              <div className="grid grid-cols-2 gap-2">
                {([["7", "7 dias"], ["30", "30 dias"], ["tudo", "Qualquer data"], ["datas", "Personalizado"]] as Array<[Periodo, string]>).map(([v, t]) => <Escolha key={v} ativa={periodo === v} onClick={() => setPeriodo(v)}>{t}</Escolha>)}
              </div>
              {periodo === "datas" && <div className="grid grid-cols-2 gap-2.5 mt-3 text-[14px] text-[#54656f]"><label className="min-w-0">De<input type="date" className={campo} value={de} onChange={(e) => setDe(e.target.value)} /></label><label className="min-w-0">Até<input type="date" className={campo} value={ate} onChange={(e) => setAte(e.target.value)} /></label></div>}
            </div>
            <div>
              <Titulo>Classificação</Titulo>
              <Quadro className="px-4 divide-y divide-[#e6eaec]">
                <button type="button" aria-pressed={todos} onClick={() => setSits((a) => { const b = new Set(a); GRUPOS.forEach((s) => (todos ? b.delete(s) : b.add(s))); return b; })} className="flex items-center gap-3.5 w-full min-h-[60px] text-left text-[17px] font-semibold"><Caixa marcada={todos} /><span className="flex-1">Todos</span><b className="tabular-nums">{GRUPOS.reduce((n, s) => n + conta(s), 0)}</b></button>
                {([...GRUPOS, "conferir"] as Situacao[]).map((s) => (
                  <button key={s} type="button" aria-pressed={sits.has(s)} onClick={() => trocar(s)} className="flex items-center gap-3.5 w-full min-h-[60px] py-2 text-left text-[17px]"><Caixa marcada={sits.has(s)} /><span className="flex-1">{ROTULO[s]}{s === "conferir" && <span className="block text-[14px] text-[#5b6b74]">A IA não teve certeza. Veja antes.</span>}</span><b className="tabular-nums">{conta(s)}</b></button>
                ))}
              </Quadro>
              {deFora.length > 0 && <button type="button" className={link} onClick={() => { setQuantas(20); setVendoFora(true); }}>Ver quem ficou de fora ({deFora.length})</button>}
              {audiosFaltando > 0 && !faltam && <p className="text-[14px] text-[#54656f]">{plural(audiosFaltando, "áudio ainda não virou", "áudios ainda não viraram")} texto. O sistema tenta de novo mais tarde.</p>}
            </div>
          </div>
        </>
      )}

      {(passo === 2 || vendoFora) && (
        <>
          <h2 className="text-[23px] leading-tight font-bold mt-3">{vendoFora ? `${plural(deFora.length)} de fora` : `${plural(vao.length)} ${vao.length === 1 ? "escolhida" : "escolhidas"}`}</h2>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[15px] text-[#54656f] my-2">{vendoFora ? "Toque na pessoa para corrigir." : "Deixe só quem aceitou receber."}</p>
            {!vendoFora && <button type="button" className={link} onClick={() => setTiradas((a) => { const b = new Set(a); escolhidas.forEach((p) => (vao.length === escolhidas.length ? b.add(p.jid) : b.delete(p.jid))); return b; })}>{vao.length === escolhidas.length ? "Desmarcar todas" : "Marcar todas"}</button>}
          </div>
          <div className="bg-white rounded-2xl border border-[#e6eaec] overflow-hidden md:bg-transparent md:border-0 md:rounded-none md:grid md:grid-cols-2 md:gap-2.5">{mostrar.slice(0, quantas).map((p) => linhaPessoa(p, !vendoFora))}</div>
          {mostrar.length > quantas && <button type="button" className={link} onClick={() => setQuantas((q) => q + 40)}>Mostrar mais</button>}
        </>
      )}

      {passo === 3 && (
        <>
          <h2 className="text-[23px] leading-tight font-bold mt-3">O que você quer dizer?</h2>
          <div className="md:grid md:grid-cols-2 md:gap-8">
            <div className="min-w-0">
              <div className="grid grid-cols-2 gap-2 mt-4"><Escolha ativa={porPessoa} onClick={() => setPorPessoa(true)}>Uma para cada</Escolha><Escolha ativa={!porPessoa} onClick={() => setPorPessoa(false)}>Igual para todos</Escolha></div>
              <p className="text-[14.5px] text-[#54656f] mt-2.5">{porPessoa ? "Junta o seu recado com o assunto da conversa de cada pessoa." : "Só muda o nome da pessoa."}</p>
              <Titulo>Seu recado</Titulo>
              <textarea aria-label="Seu recado" value={recado} maxLength={600} onChange={(e) => setRecado(e.target.value)} placeholder="Ex.: Neste sábado tem visita aos terrenos. Quer ir com a gente?" className="w-full min-h-[120px] p-3.5 rounded-2xl border border-[#cfd7da] bg-white text-[17px] leading-snug" />
              <button type="button" className={`${link} disabled:opacity-60`} disabled={sugerindo || recado.trim().length < 5} onClick={sugerir}>{sugerindo ? "Escrevendo…" : "Outra sugestão da IA"}</button>
              {erroMsg && <p role="alert" className="text-[15px] text-[#b42318]">{erroMsg}</p>}
              <Titulo>Foto ou vídeo</Titulo>
              {anexo && preparo === null && (
                <Quadro className="flex items-center gap-3.5 p-2.5 mb-2.5">
                  {anexo.video ? <video src={`${anexo.url}#t=0.1`} muted playsInline preload="metadata" className="w-14 h-14 rounded-lg object-cover bg-[#26332e]" /> : <img src={anexo.url} alt="" className="w-14 h-14 rounded-lg object-cover" />}
                  <span className="flex-1 min-w-0 text-[16px]">{anexo.video ? "Vídeo" : "Foto"} de {emMB(anexo.arquivo.size)}<span className="block text-[14px] text-[#06785b]">{anexo.antes > anexo.arquivo.size * 1.05 ? `Era ${emMB(anexo.antes)}. Já cabe.` : "Cabe no WhatsApp"}</span></span>
                  <button type="button" className="min-h-[46px] px-2 text-[16px] font-semibold text-[#b42318]" onClick={() => setAnexo(null)}>Tirar</button>
                </Quadro>
              )}
              {anexo?.semSom && preparo === null && <p role="alert" className="text-[15px] text-[#b42318] mb-2">Este aparelho tirou o som do vídeo. Assista antes de usar.</p>}
              {preparo !== null ? (
                <Quadro className="p-4">
                  <div className="flex justify-between text-[16px]"><span>Preparando o arquivo…</span><b className="tabular-nums">{Math.round(preparo * 100)}%</b></div>
                  <div className="h-2.5 rounded-full bg-[#d5dcdf] overflow-hidden mt-2.5"><div className="h-full bg-[#00a884]" style={{ width: `${preparo * 100}%` }} /></div>
                  <p className="text-[14px] text-[#54656f] mt-2">Deixe esta tela aberta até terminar.</p>
                  <button type="button" className="min-h-[44px] text-[16px] font-semibold text-[#b42318]" onClick={() => { cancela.current?.abort(); setPreparo(null); }}>Cancelar</button>
                </Quadro>
              ) : (
                <label className="relative flex items-center justify-center gap-2 min-h-[54px] rounded-2xl border-2 border-dashed bg-white text-[16px] font-semibold text-[#06785b] cursor-pointer focus-within:ring-2 focus-within:ring-[#00a884]" style={{ borderColor: erroAnexo ? "#b42318" : "#9aa6ac" }}>
                  <Paperclip size={18} /> {anexo ? "Trocar arquivo" : erroAnexo ? "Escolher outro arquivo" : "Anexar foto ou vídeo"}
                  <input type="file" accept="image/*,video/*" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void escolherArquivo(f); }} />
                </label>
              )}
              {erroAnexo && <p role="alert" className="text-[15px] font-semibold text-[#b42318] mt-2">{erroAnexo}</p>}
              <p className="text-[14.5px] text-[#54656f] mt-2">Foto até 5 MB. Vídeo até 1 minuto e 16 MB. Se passar do tamanho, o sistema diminui sozinho.</p>
            </div>
            <div className="min-w-0">
              <Titulo>{plural(vao.length, "mensagem pronta", "mensagens prontas")}</Titulo>
              <div className="rounded-2xl p-3.5" style={{ background: "#e9e2d8" }}>
                {recado.trim() ? vao.slice(0, Math.max(3, quantas - 17)).map((p, i) => (
                  <div key={p.jid} className={i ? "mt-3.5" : ""}>
                    <div className="text-[14px] font-semibold text-[#54656f] mb-1.5 truncate">{p.nome || p.fone}</div>
                    <div className="ml-7 rounded-xl rounded-tr-sm p-1.5 text-[16.5px] leading-snug break-words" style={{ background: "#d9fdd3" }}>
                      {anexo && (anexo.video ? <video src={`${anexo.url}#t=0.1`} controls muted playsInline preload="metadata" className="w-full max-h-64 rounded-lg object-cover bg-[#26332e]" /> : <img src={anexo.url} alt="Foto anexada" className="w-full max-h-64 rounded-lg object-cover" />)}
                      <span className="block px-1.5 py-1">{montarMensagem(p, recado, porPessoa, agenda[i] || Date.now())}</span>
                    </div>
                  </div>
                )) : <p className="text-[15.5px] text-[#54656f] text-center py-4">Escreva o recado para ver como chega.</p>}
              </div>
              {!!recado.trim() && vao.length > Math.max(3, quantas - 17) && <button type="button" className={link} onClick={() => setQuantas((q) => q + 10)}>Ver mais mensagens</button>}
            </div>
          </div>
        </>
      )}

      {passo === 4 && (
        <>
          <h2 className="text-[23px] leading-tight font-bold mt-3">Horário de cada envio</h2>
          <div className="md:grid md:grid-cols-2 md:gap-8">
            <div className="min-w-0">
              <Quadro className="grid grid-cols-3 text-center py-4 px-1 mt-4">
                {janelaOk && agenda.length ? [[String(vao.length), vao.length === 1 ? "pessoa" : "pessoas"], [duracao(agenda[agenda.length - 1] - agenda[0]), "de envio"], [new Date(agenda[agenda.length - 1]).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), `termina ${dataLocal(new Date(agenda[agenda.length - 1])) === dataLocal(new Date()) ? "hoje" : new Date(agenda[agenda.length - 1]).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`]].map(([a, b]) => <div key={b} className="min-w-0"><b className="block text-[22px] tabular-nums">{a}</b><span className="text-[14px] text-[#5b6b74]">{b}</span></div>) : <p role="alert" className="col-span-3 px-3 text-[15.5px]">O horário de início precisa vir antes do fim.</p>}
              </Quadro>
              <Titulo>Um envio a cada <span className="text-[#06785b]">{rotuloIntervalo(intervalo)}</span></Titulo>
              <input type="range" aria-label="Tempo entre os envios" aria-valuetext={rotuloIntervalo(intervalo)} min={0} max={INTERVALOS.length - 1} step={1} value={INTERVALOS.indexOf(intervalo)} onChange={(e) => setIntervalo(INTERVALOS[Number(e.target.value)])} className="w-full h-11" style={{ accentColor: VERDE }} />
              <div className="flex justify-between text-[14px] text-[#54656f]"><span>30 seg</span><span>15 min</span></div>
              <Titulo>Só enviar entre</Titulo>
              <div className="grid grid-cols-2 gap-2.5 text-[14px] text-[#54656f]"><label className="min-w-0">Início<input type="time" className={campo} value={das} onChange={(e) => setDas(e.target.value)} /></label><label className="min-w-0">Fim<input type="time" className={campo} value={asFim} onChange={(e) => setAsFim(e.target.value)} /></label></div>
            </div>
            <div className="min-w-0">
              <Titulo>Horários</Titulo>
              {janelaOk && <Quadro className="px-4 divide-y divide-[#e6eaec]">{vao.slice(0, quantas).map((p, i) => <div key={p.jid} className="flex items-center gap-3 min-h-[60px] py-2"><span className="flex-1 min-w-0"><span className="block text-[17px] truncate">{p.nome || p.fone}</span><span className="block text-[14px] text-[#5b6b74]">{ROTULO[p.situacao]}</span></span><b className="tabular-nums shrink-0">{horaDe(i)}</b></div>)}</Quadro>}
              {vao.length > quantas && <button type="button" className={link} onClick={() => setQuantas((q) => q + 40)}>Mostrar mais</button>}
            </div>
          </div>
        </>
      )}

      {!vendoFora && <Rodape>
        {passo === 4 && <p className="text-center text-[14.5px] text-[#6b4800] mb-2">Falta ligar o número oficial do WhatsApp.</p>}
        {passo === 1 && <Principal disabled={!escolhidas.length} onClick={() => ir(2)}>{escolhidas.length ? `Ver ${plural(escolhidas.length)}` : "Ninguém nesse filtro"}</Principal>}
        {passo === 2 && <Principal disabled={!vao.length} onClick={() => ir(3)}>Escrever a mensagem</Principal>}
        {passo === 3 && <Principal disabled={!recado.trim() || preparo !== null} onClick={() => ir(4)}>Ver os horários</Principal>}
        {passo === 4 && <Principal disabled>Disparar para {plural(vao.length)}</Principal>}
      </Rodape>}

      {vendo && createPortal(
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setVendo(null)}>
          <div role="dialog" aria-modal="true" aria-label={vendo.nome || vendo.fone} onClick={(e) => e.stopPropagation()} className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 max-h-[88dvh] overflow-y-auto text-[#111b21]" style={{ paddingBottom: "calc(20px + env(safe-area-inset-bottom))" }}>
            <div className="flex items-start gap-3"><div className="flex-1 min-w-0"><b className="block text-[20px] break-words">{vendo.nome || vendo.fone}</b><span className="text-[15px] text-[#54656f]">{ROTULO[vendo.situacao]}{vendo.corrigido ? " (você corrigiu)" : ""}</span></div><button type="button" aria-label="Fechar" onClick={() => setVendo(null)} className="w-11 h-11 grid place-items-center rounded-full bg-[#f0f2f5] shrink-0"><X size={20} /></button></div>
            {vendo.resumo && <p className="text-[16.5px] leading-snug mt-4">{vendo.resumo}</p>}
            <Titulo>Corrigir para</Titulo>
            <div className="grid grid-cols-2 gap-2">{([["interesse", "Tem interesse"], ["comprou", "Já comprou"], ["nao_quer", "Não quer receber"], ["fora", "Não é cliente"]] as const).map(([v, t]) => <Escolha key={v} ativa={vendo.corrigido && (v === "interesse" ? ["interesse", "parou", "espera"].includes(vendo.situacao) : vendo.situacao === v)} onClick={() => void corrigir(v)}>{t}</Escolha>)}</div>
            {vendo.corrigido && <button type="button" className={link} onClick={() => void corrigir(null)}>Voltar para a classificação da IA</button>}
            {erroMsg && <p role="alert" className="text-[15px] text-[#b42318] mt-2">{erroMsg}</p>}
            <button type="button" onClick={() => onAbrirConversa(vendo.jid)} className="w-full min-h-[52px] rounded-full mt-5 border border-[#bcc7cb] text-[17px] font-semibold">Abrir conversa</button>
          </div>
        </div>, document.body)}
    </div>
  );
}

const Principal = ({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" {...p} className="block w-full min-h-[52px] rounded-full text-[17px] font-semibold disabled:bg-[#c4ccd0]! disabled:text-[#46535a]!" style={p.disabled ? undefined : { background: VERDE, color: "#fff" }}>{children}</button>
);

/** Botão fixo embaixo, encostado no menu do sistema em qualquer tela. */
function Rodape({ children }: { children: React.ReactNode }) {
  const [lugar, setLugar] = useState<{ bottom: number; left: number; right: number } | null>(null);
  const marca = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const medir = () => {
      const area = marca.current?.parentElement?.getBoundingClientRect(), menu = document.querySelector(".app-bottom-nav")?.getBoundingClientRect();
      if (area) setLugar({ bottom: menu ? menu.height : 0, left: Math.max(0, area.left - 16), right: Math.max(0, document.documentElement.clientWidth - area.right - 16) });
    };
    medir();
    const o = new ResizeObserver(medir);
    if (marca.current?.parentElement) o.observe(marca.current.parentElement);
    window.addEventListener("resize", medir);
    return () => { o.disconnect(); window.removeEventListener("resize", medir); };
  }, []);
  return (
    <>
      <span ref={marca} hidden />
      {lugar && createPortal(
        <div className="fixed z-40 bg-white border-t border-[#e1e6e8] px-4 py-2.5 no-print" style={{ ...lugar, paddingBottom: lugar.bottom ? 10 : "calc(10px + env(safe-area-inset-bottom))" }}><div className="max-w-xl mx-auto">{children}</div></div>, document.body)}
    </>
  );
}
