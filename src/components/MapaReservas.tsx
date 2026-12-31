import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Copy, Link2, Minus, Pencil, Plus, X } from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { GestosMapa, rolagemParaFracao, type AcaoGesto, type CtxGestos } from "../lib/pincaMapa";
import { RESPIRO_TOPO_IOS, ehAppInstaladoIos } from "../whatsapp/areaSegura";
import {
  CONFIG_MAPA_PADRAO,
  chaveReserva,
  classificarPontoCliente,
  normalizarConfigMapa,
  statusOficial,
  vendidoNoOficial,
  type ConfigMapaReservas,
  type MapaReservas,
  type MudancaMapaReservas,
  type SituacaoReserva,
} from "../../server/mapaReservas";
import type { Empreendimento } from "../types";

// MAPA DE RESERVAS (pedido do Rafael, 25/12/2026): segundo mapa, só para
// o site. O oficial não muda. Página do site de cada empreendimento que
// já sabe mostrar o mapa de reservas:
const SITE = "https://www.rafaeltavarescorretor.com.br";
export const PAGINA_DO_MAPA: Record<string, string> = {
  "1798049392345": "/mapa-paes-2-etapa/",
  "dev-1798582151105": "/paes-3-etapa/reserva/",
};
export const linkDoMapa = (devId: string): string | null =>
  PAGINA_DO_MAPA[devId] ? SITE + PAGINA_DO_MAPA[devId] : null;

// MAPA FINAL (29/12/2026): página enxuta do funil de reservas do site.
// Só os empreendimentos que têm essa página ganham a linha no cartão.
export const PAGINA_FINAL: Record<string, string> = {
  "1798049392345": "/paes-final/",
  "dev-1798582151105": "/paes-3-etapa/reserva/",
};
export const linkMapaFinal = (devId: string): string | null =>
  PAGINA_FINAL[devId] ? SITE + PAGINA_FINAL[devId] : null;

async function copiarTexto(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = texto;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}

const VAZIO = { ligado: false, lotes: {} as MapaReservas["lotes"], config: CONFIG_MAPA_PADRAO };

export function useMapasReserva(ativo: boolean) {
  const [mapas, setMapas] = useState<Record<string, MapaReservas>>({});
  const [estado, setEstado] = useState<"carregando" | "ok" | "erro">("carregando");
  const carregar = useCallback(async () => {
    try {
      const r = await authFetch("/api/mapas-reserva");
      if (!r.ok) throw new Error();
      const lista: MapaReservas[] = await r.json();
      setMapas(Object.fromEntries(lista.map((m) => [m.empreendimentoId, m])));
      setEstado("ok");
    } catch {
      setEstado("erro");
    }
  }, []);
  useEffect(() => {
    if (!ativo) return;
    carregar();
    window.addEventListener("focus", carregar);
    return () => window.removeEventListener("focus", carregar);
  }, [carregar, ativo]);
  const mudar = useCallback(async (devId: string, m: MudancaMapaReservas): Promise<string[]> => {
    const r = await authFetch(`/api/mapas-reserva/${encodeURIComponent(devId)}`, {
      method: "PATCH",
      body: JSON.stringify(m),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) throw new Error(j.error || "Sem conexão. Confira a internet e tente de novo.");
    setMapas((a) => ({ ...a, [devId]: j.mapa }));
    return j.recusados || [];
  }, []);
  return { mapas, estado, mudar };
}
/** As chaves do link deste mapa, ou null quando o link não segue as bolinhas
 *  (sem página, desligado, ou com a lista escolhida à mão). */
export const configDoLink = (devId: string, mapas: Record<string, MapaReservas>): ConfigMapaReservas | null => {
  const m = mapas[devId], c = normalizarConfigMapa(m?.config);
  return linkDoMapa(devId) && m?.ligado && c.automatico ? c : null;
};
export type ControleMapas = ReturnType<typeof useMapasReserva>;

/** Azuis que o cliente vê: escolhidos e não vendidos no oficial. */
export function contarMapa(dev: Empreendimento, lotes: MapaReservas["lotes"]) {
  const oficial = statusOficial(dev);
  let livres = 0, reservados = 0, vendidos = 0;
  for (const [k, s] of Object.entries(lotes)) {
    if (vendidoNoOficial(oficial.get(k))) vendidos++;
    else if (s === "reservado") reservados++;
    else livres++;
  }
  return { livres, reservados, vendidos };
}

export type SituacaoMapaReservas = "vendido" | "meu" | "cliente" | "livre" | "ocupado";

/** Situação da bolinha NA TELA do Mapa de Reservas (o editor). Além da
 *  lista manual (mapas_reserva.lotes), lê a bolinha OFICIAL pelo autor
 *  — a mesma regra do site (classificarPontoCliente): reserva ATIVA
 *  do Rafael no oficial aparece "meu" (preta) esteja ou não na lista
 *  (correção 29/12/2026: reserva feita pelo Empreendimentos ou pelo
 *  Monitoramento não entra na lista, mas é dele — aparecia vermelha).
 *  Reserva ativa de OUTRO corretor é vermelha mesmo se o lote estiver
 *  na lista (o fluxo do grupo já tira a chave da lista; aqui fica a
 *  garantia na pintura). `mudanca` é a escolha pendente dele na tela:
 *  true = pôr na lista, false = tirar, undefined = sem toque. */
export function situacaoMapaReservas(
  ponto: any,
  naLista: SituacaoReserva | undefined,
  mudanca: boolean | undefined,
  agoraMs: number = Date.now(),
): SituacaoMapaReservas {
  const of = ponto?.status || "disponivel";
  if (vendidoNoOficial(of)) return "vendido";
  if (mudanca !== undefined) return mudanca ? "meu" : of === "reservado" ? "ocupado" : "livre";
  if (naLista === "reservado") return "cliente";
  const classe = classificarPontoCliente(ponto, agoraMs);
  if (classe === "dele" || classe === "cliente") return "meu";
  if (classe === "outro") return "ocupado";
  if (naLista === "livre") return "meu";
  return of === "reservado" ? "ocupado" : "livre";
}

// Os lotes da 1ª etapa do Paes estão todos também na 2ª, e é nela que ele
// reserva e que o link do site aponta. Abrir a 1ª por engano parecia defeito ("não grava",
// 26/12/2026). Aqui o cartão e a tela levam para a etapa certa.
const VAI_PARA: Record<string, string> = { "1797304168748": "1798049392345" };
export const etapaCerta = (dev: Empreendimento, devs: Empreendimento[]): Empreendimento | null => {
  return devs.find((d) => d.id === VAI_PARA[dev.id]) || null;
};

const lotesTxt = (n: number) => `${n} lote${n === 1 ? "" : "s"}`;

function BotaoLink({ devId }: { devId: string }) {
  const [copiado, setCopiado] = useState(false);
  const link = linkDoMapa(devId);
  if (!link) return null;
  const copiar = async () => {
    await copiarTexto(link);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2200);
  };
  return (
    <button onClick={copiar} className="h-11 px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95 whitespace-nowrap">
      {copiado ? <Check size={16} className="text-emerald-600" /> : <Link2 size={16} />}
      {copiado ? "Copiado" : "Copiar link"}
    </button>
  );
}

/** Linha compacta do Mapa Final, irmã da linha do Mapa de reservas no
 *  cartão do empreendimento (29/12/2026): nome à esquerda e o Copiar
 *  link discreto à direita. Só aparece onde há página Final. */
function LinhaMapaFinal({ devId }: { devId: string }) {
  const [copiado, setCopiado] = useState(false);
  const link = linkMapaFinal(devId);
  if (!link) return null;
  const copiar = async () => {
    await copiarTexto(link);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2200);
  };
  return (
    <div className="rounded-2xl border bg-blue-50 border-blue-200 flex items-center gap-2 pl-3 pr-3">
      <p className="flex-1 min-w-0 text-[15px] font-bold text-slate-800 py-3">Mapa Final</p>
      <button onClick={copiar} aria-label="Copiar link do Mapa Final" className="flex items-center gap-1.5 text-slate-500 text-[13px] font-bold active:scale-95 shrink-0 py-3">
        {copiado ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
        {copiado ? "Copiado" : "Copiar link"}
      </button>
    </div>
  );
}

function Chave({ ligado, disabled, onClick, rotulo }: { ligado: boolean; disabled: boolean; onClick: () => void; rotulo?: string }) {
  return (
    <button
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo || "Mapa de reservas no site"}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="h-11 w-16 shrink-0 flex items-center justify-center disabled:opacity-40"
    >
      <span className={`w-14 h-8 rounded-full p-1 transition-colors ${ligado ? "bg-blue-600" : "bg-slate-300"}`}>
        <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${ligado ? "translate-x-6" : ""}`} />
      </span>
    </button>
  );
}

const OPCOES: { chave: keyof ConfigMapaReservas; titulo: string; descricao: string }[] = [
  {
    chave: "automatico",
    titulo: "Automático",
    descricao: "O site se monta sozinho do mapa oficial: livre fica azul, vendido e reserva de outro corretor ficam vermelhos, a sua reserva para vender segue a chave abaixo e a que já tem cliente fica vermelha.",
  },
  {
    chave: "venderMeusReservados",
    titulo: "Vender meus reservados",
    descricao: "As suas reservas marcadas \"Para vender\" aparecem azuis no site e o cliente pode comprar. As que já têm cliente ficam sempre vermelhas. Essa venda nunca é anunciada no grupo.",
  },
  {
    chave: "reservarAutomatico",
    titulo: "Reservar automático",
    descricao: "Cliente reservou lote livre pelo site: o sistema marca, posta a marcação no grupo e manda o cartão Pix com o valor da entrada pro WhatsApp dele.",
  },
];

/** Faixa no cartão do empreendimento: desde 29/12/2026 é UMA LINHA só
 *  ("Mapa de reservas ativado/desativado" + setinha + chave), sem
 *  parágrafos. Tocar na linha abre as opções de sempre (Copiar link,
 *  Editar e as três opções do pacote automático, com os números de
 *  hoje e o grupo do mapa). Embaixo, a linha do Mapa Final, onde há. */
export const FaixaMapaReservas: React.FC<{
  dev: Empreendimento;
  ctl: ControleMapas;
  podeEditar: boolean;
  onEditar: () => void;
  outraEtapa?: Empreendimento | null;
  onOutraEtapa?: () => void;
}> = ({ dev, ctl, podeEditar, onEditar, outraEtapa, onOutraEtapa }) => {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [aberto, setAberto] = useState(false);
  const [grupos, setGrupos] = useState<string[] | null>(null);
  useEffect(() => {
    if (!aberto || grupos !== null) return;
    let vivo = true;
    authFetch(`/api/mapas-reserva/${encodeURIComponent(dev.id)}/grupos`)
      .then((r) => (r.ok ? r.json() : { grupos: [] }))
      .then((j) => { if (vivo) setGrupos((j.grupos || []).map((g: any) => g.nome || g.jid)); })
      .catch(() => { if (vivo) setGrupos([]); });
    return () => { vivo = false; };
  }, [aberto, grupos, dev.id]);
  if (!((dev as any).mapaPontos || []).length) return null;
  if (outraEtapa) {
    return (
      <div className="px-5 pb-3">
        <div className="rounded-2xl border p-3 bg-amber-50 border-amber-200">
          <p className="text-[15px] font-bold text-slate-800">Mapa de reservas</p>
          <p className="text-[13px] text-slate-700 leading-snug">Este é o cadastro da 1ª etapa. As suas reservas e o link do site ficam em <b>{outraEtapa.nome}</b>.</p>
          <button onClick={onOutraEtapa} disabled={ctl.estado !== "ok"} className="mt-2 w-full h-11 px-3 rounded-xl bg-primary-main text-white text-[14px] font-bold flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-40">
            <Pencil size={15} /> Abrir as reservas da 2ª Etapa
          </button>
        </div>
      </div>
    );
  }
  const m = ctl.mapas[dev.id] || VAZIO;
  const cfg = normalizarConfigMapa(m.config);
  const { livres, reservados } = contarMapa(dev, m.lotes);
  // Números de hoje no modo Automático: a mesma classificação do site.
  const auto = { livres: 0, meus: 0, comCliente: 0, outros: 0 };
  for (const p of ((dev as any).mapaPontos || []) as any[]) {
    const c = classificarPontoCliente(p);
    if (c === "livre") auto.livres++;
    else if (c === "dele") auto.meus++;
    else if (c === "cliente") auto.comCliente++;
    else if (c === "outro") auto.outros++;
  }
  const temPagina = !!linkDoMapa(dev.id);
  const alternar = async () => {
    setErro("");
    if (!m.ligado && !cfg.automatico && livres === 0) return setErro("Escolha os lotes antes de ligar: sem nenhum azul, o site mostraria tudo vermelho.");
    if (!m.ligado && cfg.automatico && auto.livres === 0 && auto.meus === 0) return setErro("Não há lote livre nem reserva sua no mapa oficial: o site mostraria tudo vermelho.");
    setOcupado(true);
    try {
      await ctl.mudar(dev.id, { ligado: !m.ligado });
    } catch (e: any) {
      setErro(e.message);
    }
    setOcupado(false);
  };
  const alternarOpcao = async (chave: keyof ConfigMapaReservas) => {
    setErro("");
    setOcupado(true);
    try {
      await ctl.mudar(dev.id, { config: { [chave]: !cfg[chave] } });
    } catch (e: any) {
      setErro(e.message);
    }
    setOcupado(false);
  };
  return (
    <div className="px-5 pb-3 space-y-2">
      <div className={`rounded-2xl border ${m.ligado ? "bg-blue-50 border-blue-200" : "bg-slate-50 border-slate-200"}`}>
        {/* Linha única (29/12/2026): "Mapa de reservas ativado/desativado"
            + setinha + a chave. Tocar na linha abre as opções de sempre
            (Copiar link, Editar e as três opções do pacote); a chave
            liga/desliga sem abrir (stopPropagation na Chave). Sem
            parágrafos de explicação na linha. */}
        <div
          className="flex items-center gap-1 pl-3 pr-1 cursor-pointer"
          onClick={() => setAberto(!aberto)}
          role="button"
          aria-expanded={aberto}
          aria-label="Mapa de reservas: abrir opções"
        >
          <p className="flex-1 min-w-0 text-[15px] font-bold text-slate-800 py-3">
            {m.ligado ? "Mapa de reservas ativado" : "Mapa de reservas desativado"}
          </p>
          <ChevronRight size={16} className={`text-slate-400 shrink-0 transition-transform ${aberto ? "rotate-90" : ""}`} />
          <Chave ligado={m.ligado} disabled={!podeEditar || !temPagina || ocupado || ctl.estado !== "ok"} onClick={alternar} />
        </div>
        {ctl.estado === "erro" && (
          <p className="px-3 pb-3 text-[13px] text-red-700">Não consegui carregar.</p>
        )}
        {aberto && (
          <div className="px-3 pb-3">
            <div className="flex gap-2 [&>*]:flex-1">
              <BotaoLink devId={dev.id} />
              {podeEditar && (
                <button onClick={onEditar} disabled={ctl.estado !== "ok"} className="h-11 px-3 rounded-xl bg-white border border-slate-200 text-slate-700 text-[13px] font-bold flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-40">
                  <Pencil size={15} /> Editar
                </button>
              )}
            </div>
            <div className="mt-3 pt-3 border-t border-blue-100 space-y-3">
              {!m.ligado && <p className="text-[12px] text-slate-500 leading-snug">As opções só valem com o Mapa de reservas ligado.</p>}
              {OPCOES.map((o) => (
                <div key={o.chave} className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-bold text-slate-800">{o.titulo}</p>
                    <p className="text-[12px] text-slate-500 leading-snug">{o.descricao}</p>
                  </div>
                  <Chave rotulo={o.titulo} ligado={cfg[o.chave]} disabled={!podeEditar || ocupado || ctl.estado !== "ok"} onClick={() => alternarOpcao(o.chave)} />
                </div>
              ))}
              <div className="rounded-xl bg-white/70 border border-blue-100 p-2.5 space-y-1">
                <p className="text-[12px] text-slate-600 leading-snug">
                  <b>Hoje:</b> {cfg.automatico
                    ? `${lotesTxt(auto.livres)} entram sozinhos · ${auto.meus} ${auto.meus === 1 ? "reservado seu" : "reservados seus"} para vender · ${auto.comCliente} já com cliente · ${auto.outros} de outros corretores.`
                    : `${lotesTxt(livres)} no mapa · ${reservados} reservado${reservados === 1 ? "" : "s"} por clientes.`}
                </p>
                <p className="text-[12px] text-slate-600 leading-snug">
                  <b>Grupo deste mapa:</b> {grupos === null ? "carregando…" : grupos.length ? grupos.join(", ") : "nenhum grupo liberado encontrado — a marcação automática não tem onde postar."}
                </p>
              </div>
            </div>
          </div>
        )}
        {erro && <p role="alert" className="px-3 pb-3 text-[13px] text-red-700">{erro}</p>}
      </div>
      <LinhaMapaFinal devId={dev.id} />
    </div>
  );
};

/** Tela cheia: toca na bolinha para pôr ou tirar do mapa de reservas. */
export const EditorMapaReservas: React.FC<{
  dev: Empreendimento;
  ctl: ControleMapas;
  onFechar: () => void;
}> = ({ dev, ctl, onFechar }) => {
  const salvo = ctl.mapas[dev.id] || VAZIO;
  const [mud, setMud] = useState<Record<string, boolean>>({}); // true = pôr, false = tirar
  const [aviso, setAviso] = useState("Toque nos lotes que você quer reservar. Pode escolher vários.");
  const [salvando, setSalvando] = useState(false);
  const [sair, setSair] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [alt, setAlt] = useState(0);
  const [larg, setLarg] = useState(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const caixaRef = useRef<HTMLDivElement>(null);
  const gestos = useRef(new GestosMapa());

  const d = dev as any;
  const pontos = useMemo(
    () =>
      ((d.mapaPontos || []) as any[])
        .map((p) => ({ k: chaveReserva(p.quadra, p.lote), q: p.quadra, l: p.lote, x: Number(p.xPercent), y: Number(p.yPercent), ponto: p }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)),
    [d.mapaPontos],
  );
  const W = Number(d.mapaImagemNaturalWidth) || 1600;
  const H = Number(d.mapaImagemNaturalHeight) || 1000;
  // Recorte = caixa das bolinhas, como no site.
  const cx = useMemo(() => {
    const xs = pontos.map((p) => p.x), ys = pontos.map((p) => p.y);
    const f = (a: number[]) => {
      const mn = Math.min(...a), mx = Math.max(...a), m = Math.max((mx - mn) * 0.03, 1);
      return [Math.max(0, mn - m), Math.min(100, mx + m)];
    };
    const [x0, x1] = f(xs), [y0, y1] = f(ys);
    return { x0, x1, y0, y1 };
  }, [pontos]);
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const medir = () => { setAlt(el.clientHeight); setLarg(el.clientWidth); };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Zoom 1 = a altura da tela cabe a faixa toda; ele arrasta para o lado.
  // Afastando até o fim, o mapa inteiro cabe na largura (26/12/2026).
  const largura1 = (Math.max(1, alt) * ((cx.x1 - cx.x0) * W)) / ((cx.y1 - cx.y0) * H);
  const zoomMin = larg && alt ? Math.min(1, larg / largura1) : 1;
  const boxH = Math.max(1, alt * zoom);
  const boxW = (boxH * ((cx.x1 - cx.x0) * W)) / ((cx.y1 - cx.y0) * H);
  const px = (p: { x: number; y: number }) => ({
    x: ((p.x - cx.x0) / (cx.x1 - cx.x0)) * boxW,
    y: ((p.y - cx.y0) / (cx.y1 - cx.y0)) * boxH,
  });
  const bola = Math.max(zoom < 0.5 ? 5 : 8, ((Number(d.mapaMarkerSizePercent) || 51) / 100) * 15 * (boxH / 600));

  // Âncora do zoom: a fração do mapa (fx, fy) que deve ficar sob o
  // deslocamento (ox, oy) dentro da área visível. ox/oy null = centro
  // da tela (botões +/− e abertura, como sempre foi). Na PINÇA, ox/oy
  // são o meio dos dedos — o zoom acontece exatamente onde ele mirou
  // (correção do Rafael, 28/12/2026).
  const ancora = useRef<{ fx: number; fy: number; ox: number | null; oy: number | null } | null>(null);
  useEffect(() => {
    const el = areaRef.current;
    if (!el || !alt || !pontos.length) return;
    if (!ancora.current) {
      // Abre com o primeiro lote escolhido à vista, no centro.
      const p = pontos.find((q) => salvo.lotes[q.k]) || pontos[0];
      const c = px(p);
      ancora.current = { fx: c.x / boxW, fy: c.y / boxH, ox: null, oy: null };
    }
    const a = ancora.current;
    const r = rolagemParaFracao(a.fx, a.fy, boxW, boxH, a.ox ?? el.clientWidth / 2, a.oy ?? el.clientHeight / 2);
    el.scrollTo(r.left, r.top);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, alt]);
  const mudarZoom = (n: number) => {
    const el = areaRef.current;
    if (el) ancora.current = { fx: (el.scrollLeft + el.clientWidth / 2) / boxW, fy: (el.scrollTop + el.clientHeight / 2) / boxH, ox: null, oy: null };
    // De 1 para cima soma; abaixo disso, multiplica, senão o passo é grande.
    const novo = n > 0 ? (zoom < 1 ? Math.min(1, zoom * 1.8) : zoom + n) : zoom <= 1 ? zoom / 1.8 : Math.max(1, zoom + n);
    setZoom(Math.min(4, Math.max(zoomMin, novo)));
  };

  // Cores DESTA tela: preto = meu (na lista OU reserva minha ativa no
  // oficial, pela regra do autor — situacaoMapaReservas); azul = livre
  // no oficial, dá para reservar; vermelho = vendido ou reservado por
  // outro no oficial; roxo = um cliente já reservou pelo link.
  type Situacao = SituacaoMapaReservas;
  const situacao = (p: (typeof pontos)[number]): Situacao =>
    situacaoMapaReservas(p.ponto, salvo.lotes[p.k], p.k in mud ? mud[p.k] : undefined);
  const COR: Record<Situacao, string> = { vendido: "#ef4444", ocupado: "#ef4444", livre: "#3b82f6", meu: "#111827", cliente: "#7c3aed" };

  // Toque de escolha (a máquina de gestos já separou toque de arrasto
  // e de pinça: aqui só chega toque curto e quase parado).
  const tocarEm = (clientX: number, clientY: number) => {
    const caixa = caixaRef.current;
    if (!caixa) return;
    const r = caixa.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    if (zoom < 0.6) {
      // De longe os lotes ficam menores que o dedo: aproxima ali em vez
      // de arriscar marcar o vizinho.
      ancora.current = { fx: x / boxW, fy: y / boxH, ox: null, oy: null };
      setZoom(1);
      return setAviso("Aproximei para você escolher o lote certo. Agora toque nele.");
    }
    let melhor: (typeof pontos)[number] | null = null, dist = 26;
    for (const p of pontos) {
      const c = px(p), dd = Math.hypot(c.x - x, c.y - y);
      if (dd < dist) { dist = dd; melhor = p; }
    }
    if (!melhor) return;
    const nome = `Quadra ${melhor.q} Lote ${melhor.l}`;
    const s = situacao(melhor);
    if (s === "vendido") return setAviso(`${nome} está vendido no mapa oficial.`);
    if (s === "cliente") {
      setMud({ ...mud, [melhor.k]: false });
      return setAviso(`${nome} foi reservado por um cliente no site. Ao salvar, ele sai do mapa de reservas.`);
    }
    if (s === "meu" && !(melhor.k in mud) && !salvo.lotes[melhor.k]) {
      // Preto pelo autor: a reserva é dele no mapa oficial e o lote nem
      // está na lista — tirar da lista não mudaria nada. Quem manda é
      // a reserva oficial.
      return setAviso(`${nome} está reservado por você no mapa oficial — por isso aparece preto aqui. Para tirar, cancele a reserva no mapa oficial.`);
    }
    const vaiPor = s !== "meu";
    const n = { ...mud };
    if (vaiPor === (salvo.lotes[melhor.k] === "livre")) delete n[melhor.k];
    else n[melhor.k] = vaiPor;
    setMud(n);
    setAviso(
      !vaiPor
        ? `${nome} tirado: aparece vendido no site.`
        : s === "ocupado"
          ? `${nome} escolhido. Atenção: ele está reservado no mapa oficial. Confira se é seu.`
          : `${nome} escolhido. Pode tocar em mais lotes.`,
    );
  };

  // ── Gestos: pinça ancorada no meio dos dedos, arrasto e toque ──
  // A área tem touch-action:none e TODOS os gestos passam pela
  // máquina GestosMapa (src/lib/pincaMapa.ts): sem isso, o navegador
  // assumia o gesto pra rolar a página e a pinça nunca chegava aqui.
  const ctxGestos = (): CtxGestos | null => {
    const el = areaRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { zoom, zoomMin, zoomMax: 4, boxW, boxH, scrollLeft: el.scrollLeft, scrollTop: el.scrollTop, areaLeft: r.left, areaTop: r.top };
  };
  const aplicarAcao = (a: AcaoGesto | null) => {
    if (!a) return;
    const el = areaRef.current;
    if (a.tipo === "zoom") {
      ancora.current = { fx: a.fx, fy: a.fy, ox: a.ox, oy: a.oy };
      setZoom(a.zoom);
    } else if (a.tipo === "rolar") {
      if (el) { el.scrollLeft = a.left; el.scrollTop = a.top; }
    } else if (a.tipo === "toque") {
      tocarEm(a.x, a.y);
    }
  };
  const aoDescer = (ev: React.PointerEvent) => {
    const ctx = ctxGestos();
    if (!ctx) return;
    try { (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId); } catch { /* sem captura, o gesto segue pelo alvo */ }
    gestos.current.descer(ev.pointerId, ev.clientX, ev.clientY, ctx);
  };
  const aoMover = (ev: React.PointerEvent) => {
    const ctx = ctxGestos();
    if (ctx) aplicarAcao(gestos.current.mover(ev.pointerId, ev.clientX, ev.clientY, ctx));
  };
  const aoSubir = (ev: React.PointerEvent) => {
    const ctx = ctxGestos();
    if (ctx) aplicarAcao(gestos.current.subir(ev.pointerId, ev.clientX, ev.clientY, ctx));
  };
  const aoCancelar = (ev: React.PointerEvent) => gestos.current.cancelar(ev.pointerId);

  const qtd = Object.keys(mud).length;
  const meus = pontos.filter((p) => situacao(p) === "meu").length;
  const temCliente = pontos.some((p) => situacao(p) === "cliente");
  const escolhidos = pontos.filter((p) => p.k in mud);
  const poe = escolhidos.filter((p) => mud[p.k]).length, tira = qtd - poe;
  const rotulo = !qtd
    ? "Toque nos lotes para reservar"
    : !tira
      ? `Reservar ${lotesTxt(poe)}`
      : !poe
        ? `Tirar ${lotesTxt(tira)}`
        : `Salvar: reservar ${poe}, tirar ${tira}`;
  const desfazer = (k: string) => setMud(({ [k]: _fora, ...resto }) => resto);
  const salvar = async () => {
    setSalvando(true);
    try {
      const recusados = await ctl.mudar(dev.id, {
        adicionar: Object.keys(mud).filter((k) => mud[k]),
        remover: Object.keys(mud).filter((k) => !mud[k]),
      });
      setMud({});
      if (recusados.length) setAviso(`Salvo. Ficaram de fora, já vendidos no oficial: ${recusados.map((k) => "Q" + k.replace("-", " L")).join(", ")}.`);
      else {
        setAviso(salvo.ligado ? "Salvo. O site já mostra assim." : "Salvo. Para aparecer no site, ligue o Mapa de reservas no cartão do empreendimento.");
        if (sair) onFechar();
      }
    } catch (e: any) {
      setAviso(e.message);
    }
    setSalvando(false);
    setSair(false);
  };

  return (
    <div className="fixed inset-0 z-[150] bg-white flex flex-col" style={{ height: "100dvh" }} role="dialog" aria-modal="true" aria-label="Editar mapa de reservas">
      <div className="bg-[#1a4a1a] text-white px-3 pb-3 flex items-center gap-2 shrink-0" style={{ paddingTop: `calc(env(safe-area-inset-top, 0px) + ${ehAppInstaladoIos() ? RESPIRO_TOPO_IOS + 6 : 12}px)` }}>
        <button onClick={() => (qtd ? setSair(true) : onFechar())} aria-label="Fechar" className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center shrink-0">
          <X size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-bold text-[16px] leading-tight">Mapa de reservas</p>
          <p className="text-[13px] text-white/85 truncate">{dev.nome}</p>
        </div>
        <span className="text-[14px] font-bold whitespace-nowrap">{meus} reservado{meus === 1 ? "" : "s"}</span>
      </div>
      <p role="status" className="px-4 py-2 text-[14px] text-blue-900 bg-blue-50 border-b border-blue-100 shrink-0 min-h-[44px] flex items-center">{aviso}</p>
      <div className="flex-1 min-h-0 relative">
        <div ref={areaRef} className="absolute inset-0 overflow-auto bg-slate-200 flex" style={{ touchAction: "none" }}
          onPointerDown={aoDescer} onPointerMove={aoMover} onPointerUp={aoSubir} onPointerCancel={aoCancelar}>
          <div
            ref={caixaRef}
            className="relative overflow-hidden cursor-pointer select-none shrink-0 m-auto"
            style={{ width: boxW, height: boxH }}
          >
            {d.mapaImagemUrl && (
              <img
                src={d.mapaImagemUrl}
                alt=""
                draggable={false}
                className="absolute max-w-none pointer-events-none"
                style={{
                  maxWidth: "none",
                  maxHeight: "none",
                  width: boxW / ((cx.x1 - cx.x0) / 100),
                  height: boxH / ((cx.y1 - cx.y0) / 100),
                  left: -(cx.x0 / (cx.x1 - cx.x0)) * boxW,
                  top: -(cx.y0 / (cx.y1 - cx.y0)) * boxH,
                }}
              />
            )}
            {pontos.map((p) => {
              const c = px(p), s = situacao(p), t = s === "meu" || s === "cliente" ? bola * 1.45 : bola;
              return (
                <span
                  key={p.k + p.x}
                  data-lote={p.k}
                  data-situacao={s}
                  className="absolute rounded-full border-white pointer-events-none"
                  style={{ left: c.x - t / 2, top: c.y - t / 2, width: t, height: t, background: COR[s], borderWidth: Math.max(1, t * 0.12), boxShadow: p.k in mud ? "0 0 0 3px #facc15" : undefined }}
                />
              );
            })}
          </div>
        </div>
        <div className="absolute right-3 bottom-3 flex flex-col gap-2 items-end">
          {zoomMin < 0.999 && (
            <button onClick={() => { const longe = zoom > zoomMin + 0.001; const el = areaRef.current; if (el && !longe) ancora.current = { fx: (el.scrollLeft + el.clientWidth / 2) / boxW, fy: 0.5, ox: null, oy: null }; setZoom(longe ? zoomMin : 1); }}
              className="h-12 px-4 rounded-full bg-white shadow-lg text-slate-800 text-[14px] font-bold">
              {zoom > zoomMin + 0.001 ? "Ver mapa inteiro" : "Aproximar"}
            </button>
          )}
          <button onClick={() => mudarZoom(0.5)} aria-label="Aproximar" className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center text-slate-800"><Plus size={22} /></button>
          <button onClick={() => mudarZoom(-0.5)} disabled={zoom <= zoomMin + 0.001} aria-label="Afastar" className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center text-slate-800 disabled:opacity-40"><Minus size={22} /></button>
        </div>
      </div>
      <div className="px-4 pt-3 border-t border-slate-200 shrink-0" style={{ paddingBottom: "max(0.9rem, env(safe-area-inset-bottom))" }}>
        <div className="flex gap-4 text-[13px] text-slate-600 mb-2.5 flex-wrap">
          {[["#111827", "Reservei (azul no site)"], ["#3b82f6", "Livre"], ["#ef4444", "Vendido ou reservado"], ...(temCliente ? [["#7c3aed", "Cliente reservou"]] : [])].map(([c, t]) => (
            <span key={t} className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-full" style={{ background: c }} />{t}</span>
          ))}
        </div>
        {qtd > 0 && !sair && (
          <div className="flex gap-2 overflow-x-auto pb-2.5 -mx-4 px-4">
            {escolhidos.map((p) => (
              <button key={p.k} onClick={() => desfazer(p.k)} aria-label={`Desfazer Quadra ${p.q} Lote ${p.l}`}
                className={`h-11 px-3 rounded-full border text-[14px] font-bold whitespace-nowrap flex items-center gap-1.5 shrink-0 ${mud[p.k] ? "bg-yellow-100 border-yellow-300 text-yellow-950" : "bg-slate-100 border-slate-300 text-slate-600 line-through"}`}>
                Q{p.q} L{p.l} <X size={15} />
              </button>
            ))}
          </div>
        )}
        {sair ? (
          <div>
            <p className="text-[14px] text-slate-700 mb-2">Você tem {qtd} mudança{qtd === 1 ? "" : "s"} sem salvar.</p>
            <div className="flex gap-2">
              <button onClick={onFechar} className="flex-1 h-12 rounded-2xl bg-slate-100 text-slate-700 font-bold text-sm">Sair sem salvar</button>
              <button onClick={salvar} disabled={salvando} className="flex-1 h-12 rounded-2xl bg-primary-main text-white font-bold text-sm">Salvar e sair</button>
            </div>
          </div>
        ) : (
          <button onClick={salvar} disabled={!qtd || salvando} className="w-full h-12 rounded-2xl bg-primary-main text-white font-bold text-sm disabled:opacity-40">
            {salvando ? "Salvando…" : rotulo}
          </button>
        )}
      </div>
    </div>
  );
};
