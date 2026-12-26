// MARCAR LOTE (pedido do Rafael, 25/12/2026): escolhe o mapa, toca no lote,
// confere e dá OK. A marcação sai no grupo respondendo em cima do último
// PDF. Lote reservado por ele não vai para o grupo: abre a Nova Venda.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { ehAppInstaladoIos, RESPIRO_TOPO_IOS } from "../whatsapp/areaSegura";
import { MapaToque, pontosDoMapa, type Bola, type MapaToqueRef } from "./MapaToque";
import {
  conferirLote, nomeCurto, nomeDoCorretor, quandoCurto, textosDaMarcacao, tituloMapa,
  type ContextoMarcar, type Conferencia, type GrupoMarcar,
} from "./marcarTexto";

export interface EnvioMarcar { jid: string; ids: string[] }
interface Props {
  /** Grupo da conversa aberta; sem ele, o mapa diz o grupo. */
  jid?: string;
  developments: any[];
  onFechar: () => void;
  onCadastrarVenda: (devId: string, quadra: string, lotes: string[]) => void;
  onEnviado?: (e: EnvioMarcar) => void;
}

export function MarcarLote({ jid, developments, onFechar, onCadastrarVenda, onEnviado }: Props) {
  const [ctx, setCtx] = useState<ContextoMarcar | null>(null);
  const [erro, setErro] = useState("");
  const [devId, setDevId] = useState("");
  const [grupoJid, setGrupoJid] = useState(jid || "");
  const [lista, setLista] = useState(true);
  const [sel, setSel] = useState<string[]>([]);
  const [forca, setForca] = useState<Record<string, boolean>>({});
  /** Vencida minha: vai de novo pro grupo ou direto pra venda? */
  const [vencida, setVencida] = useState<Record<string, "grupo" | "venda">>({});
  const [tipo, setTipo] = useState<"venda" | "marcacao">("venda");
  const [contagem, setContagem] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [agora, setAgora] = useState(Date.now());
  const mapa = useRef<MapaToqueRef>(null);
  const painel = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    const r = await authFetch("/api/whatsapp/marcar").catch(() => null);
    const j = await r?.json().catch(() => null);
    if (!j?.ok) return setErro(j?.error || "Não consegui carregar os mapas. Confira a internet.");
    setErro("");
    setCtx(j as ContextoMarcar);
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30000); return () => clearInterval(t); }, []);

  const devs = useMemo(() => new Map(developments.map((d) => [d.id, d])), [developments]);
  const grupos: GrupoMarcar[] = useMemo(() => (ctx?.grupos || []).filter((g) => !jid || g.jid === jid), [ctx, jid]);
  const mapas = useMemo(() => {
    const ids = new Set(grupos.flatMap((g) => g.mapas));
    return developments.filter((d) => ids.has(d.id) && (d.mapaPontos || []).length).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [grupos, developments]);
  const outros = useMemo(
    () => developments.filter((d) => (d.mapaPontos || []).length && d.mapaImagemUrl && !mapas.includes(d)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [developments, mapas],
  );
  const [verOutros, setVerOutros] = useState(false);

  const dev = devs.get(devId);
  const doMapa = useMemo(() => {
    const g = grupos.filter((x) => x.mapas.includes(devId));
    return (g.length ? g : grupos).slice().sort((a, b) => String(b.pdf[devId]?.em || "").localeCompare(String(a.pdf[devId]?.em || "")));
  }, [grupos, devId]);
  const grupo = doMapa.find((g) => g.jid === grupoJid) || doMapa[0];
  const pdf = grupo?.pdf[devId];

  const conf = useMemo(() => {
    const m: Record<string, Conferencia> = {};
    if (ctx && dev) for (const p of dev.mapaPontos || []) {
      const c = conferirLote(p, dev.id, ctx, agora);
      m[c.k] = c;
    }
    return m;
  }, [ctx, dev, agora]);
  const bolas = useMemo(() => {
    const b: Record<string, Bola> = {};
    for (const [k, c] of Object.entries(conf)) b[k] = c.bola;
    return b;
  }, [conf]);
  const pontoDe = useMemo(() => new Map(pontosDoMapa(dev).map((p) => [p.k, p])), [dev]);

  const destino = (k: string): "grupo" | "venda" | "fora" => {
    const c = conf[k];
    if (!c || c.tipo === "vendido") return "fora";
    if (c.tipo === "meu") return "venda";
    if (c.tipo === "vencidaMinha") return vencida[k] || "grupo";
    if (c.tipo === "outro") return forca[k] ? "grupo" : "fora";
    return "grupo";
  };
  const proGrupo = sel.filter((k) => destino(k) === "grupo");
  const praVenda = sel.filter((k) => destino(k) === "venda");
  const lotes = (ks: string[]) => ks.map((k) => pontoDe.get(k)!).filter(Boolean);

  const abrirMapa = (id: string) => { setDevId(id); setSel([]); setForca({}); setVencida({}); setTipo("venda"); setLista(false); setErro(""); if (!jid) setGrupoJid(""); };
  const tocar = (k: string) => {
    setErro("");
    const tem = sel.includes(k);
    setSel(tem ? sel.filter((x) => x !== k) : [k, ...sel]);
    if (!tem) setTimeout(() => mapa.current?.mostrar(k, painel.current?.offsetHeight || 0), 30);
  };
  const venda = (ks: string[]) => {
    const ps = lotes(ks), q = ps[0]?.quadra;
    if (q) onCadastrarVenda(devId, q, ps.filter((p) => p.quadra === q).map((p) => p.lote));
  };

  const enviar = async () => {
    if (!grupo || !dev) return;
    setEnviando(true);
    const itens = lotes(proGrupo);
    const ids: string[] = [];
    const feitos: string[] = [];
    try {
      for (const t of textosDaMarcacao(itens, tituloMapa(dev.nome, true), tipo, ctx!.eu.nome)) {
        const r = await authFetch("/api/whatsapp/enviar", {
          method: "POST",
          body: JSON.stringify({
            jid: grupo.jid, texto: t.texto, empreendimento: dev.nome,
            lotes: t.itens.map(({ quadra, lote }) => ({ quadra, lote })),
            ...(pdf ? { citadaId: pdf.mensagemId } : {}),
            marcar: { tipo, forcar: t.itens.some((i) => forca[i.k]) },
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.mensagem || j?.error || "Não consegui enviar.");
        ids.push(String(j.mensagemId || ""));
        feitos.push(...t.itens.map((i) => i.k));
      }
      onEnviado?.({ jid: grupo.jid, ids });
      if (praVenda.length) venda(praVenda);
      else onFechar();
    } catch (e: any) {
      // O que já saiu não pode sair de novo.
      setSel((s) => s.filter((k) => !feitos.includes(k)));
      await carregar();
      setErro(`${feitos.length ? `Saíram ${feitos.length} de ${itens.length}. ` : ""}${e?.message || "Não consegui enviar."}`);
    } finally {
      setEnviando(false);
    }
  };
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;
  useEffect(() => {
    if (!contagem) return;
    const t = setTimeout(() => { if (contagem === 1) { setContagem(0); void enviarRef.current(); } else setContagem(contagem - 1); }, 1000);
    return () => clearTimeout(t);
  }, [contagem]);

  const ok = () => (proGrupo.length ? setContagem(5) : venda(praVenda));
  const ocupado = !!contagem || enviando;
  const livres = (d: any) => (d.mapaPontos || []).filter((p: any) => !/vend|indisp|bloq|reserv/i.test(String(p?.status || ""))).length;
  const item = (d: any) => (
    <button key={d.id} type="button" onClick={() => abrirMapa(d.id)}
      className={`w-full min-h-[64px] flex items-center gap-3 p-2 rounded-2xl border text-left bg-white active:bg-slate-50 ${d.id === devId ? "border-2 border-[#4d7c2a]" : "border-slate-200"}`}>
      {d.mapaImagemUrl ? <img src={d.mapaImagemUrl} alt="" loading="lazy" className="w-16 h-12 rounded-lg object-cover bg-slate-100 shrink-0" /> : <span className="w-16 h-12 rounded-lg bg-slate-200 shrink-0" />}
      <span className="min-w-0"><span className="block text-[15px] font-bold text-slate-900">{tituloMapa(d.nome)}</span>
        <span className="block text-[13px] text-slate-500">{livres(d)} livres</span></span>
    </button>
  );

  return (
    <div className="fixed inset-0 z-[230] bg-white flex flex-col max-w-2xl mx-auto" role="dialog" aria-modal="true" aria-label="Marcar lote">
      <header className="shrink-0 flex items-center gap-1.5 px-2 pb-2 border-b border-slate-200" style={{ paddingTop: `calc(env(safe-area-inset-top) + ${ehAppInstaladoIos() ? RESPIRO_TOPO_IOS : 8}px)` }}>
        <button type="button" onClick={onFechar} disabled={ocupado} aria-label="Voltar" className="w-11 h-11 flex items-center justify-center text-slate-900 disabled:opacity-40"><ArrowLeft size={24} /></button>
        {dev ? (
          <button type="button" disabled={ocupado} onClick={() => setLista(true)} className="min-h-[42px] px-4 rounded-full bg-[#eef3e8] text-[#1f3010] text-[15px] font-bold flex items-center gap-1 min-w-0">
            <span className="truncate">{tituloMapa(dev.nome)}</span><ChevronDown size={18} className="shrink-0" />
          </button>
        ) : <strong className="text-lg text-slate-900">Marcar lote</strong>}
      </header>

      <div className="flex-1 min-h-0 relative">
        {dev && <MapaToque key={dev.id} ref={mapa} dev={dev} bolas={bolas} escolhidos={sel} onTocar={(p) => !ocupado && tocar(p.k)} className="absolute inset-0" />}
        {!ctx && !erro && <p className="p-6 text-center text-slate-500 font-semibold">Carregando…</p>}
        {erro && !dev && (
          <div className="p-6 text-center space-y-3"><p role="alert" className="text-red-700 font-semibold">{erro}</p>
            <button type="button" onClick={carregar} className="btn-primary min-h-[48px] px-6">Tentar de novo</button></div>
        )}

        {dev && ctx && !lista && (
          <div ref={painel} className={`absolute inset-x-0 bottom-0 ${sel.length || erro ? "bg-white rounded-t-2xl shadow-[0_-4px_18px_#0003] px-3.5 pt-2" : "px-3.5 pointer-events-none"}`}
            style={{ paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}>
            {erro && <p role="alert" className="text-sm font-semibold text-red-700 py-1.5">{erro}</p>}
            {!sel.length && !erro && <p className="w-fit mx-auto rounded-full bg-slate-900/80 text-white text-sm px-4 py-2">Aproxime com os dois dedos e toque no lote</p>}
            {sel.length > 0 && contagem === 0 && (
              <>
                <div className="max-h-[27dvh] overflow-y-auto divide-y divide-slate-100">
                  {sel.map((k) => {
                    const c = conf[k], p = pontoDe.get(k)!;
                    const escolha = c.tipo === "outro"
                      ? { a: "Não enviar", b: "Enviar mesmo assim", ligado: !!forca[k], mudar: (x: boolean) => setForca({ ...forca, [k]: x }) }
                      : c.tipo === "vencidaMinha"
                        ? { a: "Reservar de novo", b: "Cadastrar venda", ligado: vencida[k] === "venda", mudar: (x: boolean) => setVencida({ ...vencida, [k]: x ? "venda" : "grupo" }) }
                        : null;
                    return (
                      <div key={k} className="py-1.5">
                        <div className="flex items-center gap-2">
                          <p className="flex-1 text-[15px] leading-snug text-slate-900">
                            <b>Q{p.quadra}, LT{p.lote}</b> · <b style={{ color: c.corTexto }}>{c.titulo}</b>
                            {c.detalhe && <span className="block text-[13px] text-slate-600">{c.detalhe}</span>}
                          </p>
                          <button type="button" onClick={() => tocar(k)} disabled={enviando} aria-label={`Tirar Q${p.quadra} LT${p.lote}`} className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center shrink-0 text-slate-700"><X size={17} /></button>
                        </div>
                        {escolha && (
                          <div className="flex gap-2 pt-1">
                            {[false, true].map((x) => (
                              <button key={String(x)} type="button" aria-pressed={escolha.ligado === x} onClick={() => escolha.mudar(x)}
                                className={`flex-1 min-h-[42px] rounded-full border text-[13.5px] font-bold ${escolha.ligado === x ? "bg-[#1f3010] border-[#1f3010] text-white" : "bg-white border-slate-300 text-slate-700"}`}>
                                {x ? escolha.b : escolha.a}
                              </button>
                            ))}
                          </div>
                        )}
                        {c.tipo === "outro" && forca[k] && <p className="text-[13px] font-semibold text-orange-800 pt-1">Vai virar duplicidade: {nomeDoCorretor(c.corretor)} marcou primeiro.</p>}
                      </div>
                    );
                  })}
                </div>
                {proGrupo.length > 0 && doMapa.length > 1 && (
                  <label className="flex items-center gap-2 text-[13px] font-semibold text-slate-600 pt-1.5">Grupo
                    <select value={grupo?.jid} onChange={(e) => setGrupoJid(e.target.value)} className="flex-1 min-h-[42px] rounded-xl border border-slate-300 bg-white px-2 text-base text-slate-900">
                      {doMapa.map((g) => <option key={g.jid} value={g.jid}>{g.nome}</option>)}
                    </select>
                  </label>
                )}
                {proGrupo.length > 0 && !pdf && <p className="text-[13px] text-slate-600 pt-1.5">Este grupo não tem PDF deste mapa. Sai como mensagem normal.</p>}
                <div className="flex items-center gap-2 pt-2">
                  <div className="flex-1 flex gap-1.5">
                    {proGrupo.length > 0 && (["venda", "marcacao"] as const).map((t) => (
                      <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)}
                        className={`min-h-[42px] px-3 rounded-full border text-[13.5px] font-bold ${tipo === t ? "bg-[#1f3010] border-[#1f3010] text-white" : "bg-white border-slate-300 text-slate-600"}`}>{t === "venda" ? "Vendido" : "Reservado"}</button>
                    ))}
                  </div>
                  <button type="button" onClick={ok} disabled={enviando || (!praVenda.length && (!proGrupo.length || !grupo))}
                    className="min-h-[54px] min-w-[118px] px-5 rounded-full bg-[#4d7c2a] text-white text-lg font-bold shadow-lg disabled:bg-[#cbd5e1] disabled:text-[#475569] disabled:shadow-none">
                    {enviando ? "Enviando…" : !proGrupo.length && praVenda.length ? "Cadastrar venda" : `OK${proGrupo.length > 1 ? ` (${proGrupo.length})` : ""}`}
                  </button>
                </div>
              </>
            )}
            {contagem > 0 && (
              <div className="flex items-center gap-3 py-2" role="status">
                <span className="flex-1 text-[15px] font-semibold text-slate-900">Enviando no {nomeCurto(grupo?.nome || "grupo")} em {contagem}…</span>
                <button type="button" onClick={() => setContagem(0)} className="min-h-[46px] px-5 rounded-full bg-slate-900 text-white font-bold">Desfazer</button>
              </div>
            )}
          </div>
        )}

        {ctx && lista && (
          <div className="absolute inset-0 bg-slate-50 overflow-y-auto px-3.5 py-4 space-y-2" style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}>
            <h3 className="text-lg font-bold text-slate-900">Escolha o mapa</h3>
            {!grupos.length && <p className="text-[15px] text-slate-600">{jid ? "Este grupo não está no Monitoramento." : "Nenhum grupo liberado para enviar."}</p>}
            {mapas.map(item)}
            {grupos.length > 0 && outros.length > 0 && (
              <button type="button" onClick={() => setVerOutros(!verOutros)} aria-expanded={verOutros} className="w-full min-h-[46px] text-[15px] font-bold text-[#1f3010]">{verOutros ? "Esconder outros mapas" : "Outros mapas"}</button>
            )}
            {verOutros && outros.map(item)}
            {dev && <button type="button" onClick={() => setLista(false)} className="w-full min-h-[46px] text-[15px] font-semibold text-slate-600">Voltar para o mapa</button>}
          </div>
        )}
      </div>
    </div>
  );
}
