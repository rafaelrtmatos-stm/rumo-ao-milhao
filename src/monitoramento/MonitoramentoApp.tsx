import { useEffect, useMemo, useState } from "react";
import {
  LayoutDashboard,
  Map as MapIcon,
  Bell,
  BarChart3,
  Radar,
  Check,
  Eye,
  MessageSquare,
  MoreHorizontal,
  RotateCcw,
  X,
  WifiOff,
  Users,
  AlertTriangle,
  Trophy,
  Clock,
  MapPin,
} from "lucide-react";
import MapaLeafletViewer, { type PontoMapaLeaflet } from "../components/MapaLeafletViewer";
import {
  ALERTAS_INICIAIS,
  CORES_STATUS,
  FICHAS_LOTES,
  GRUPOS_MONITORADOS,
  MAPAS_MON,
  RANKING_BASE,
  ROTULOS_STATUS_ALERTA,
  aplicarRegraPrazo,
  lerAlertasSalvos,
  rotuloStatus,
  salvarAlertas,
  type AlertaMon,
  type BolinhasPorMapa,
  type StatusAlerta,
} from "./dados";

// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — aba dentro do Rumo ao Milhão (interface, sem backend).
// Painel · Mapa · Alertas · Relatórios · Monitor, conforme o protótipo
// aprovado pelo Rafael. Mapas e bolinhas reais (Supabase, 18/12/2026);
// alertas dos casos reais do Paes; ranking como estimativa de exemplo.
// A leitura dos grupos (Evolution API) entra na última etapa.
// ─────────────────────────────────────────────────────────────────────────────

type AbaMon = "painel" | "mapa" | "alertas" | "relatorios" | "monitor";

const ABAS: { id: AbaMon; label: string; icon: any }[] = [
  { id: "painel", label: "Painel", icon: LayoutDashboard },
  { id: "mapa", label: "Mapa", icon: MapIcon },
  { id: "alertas", label: "Alertas", icon: Bell },
  { id: "relatorios", label: "Relatórios", icon: BarChart3 },
  { id: "monitor", label: "Monitor", icon: Radar },
];

function mesmoLote(q1: string, l1: string, q2: string, l2: string) {
  return String(q1) === String(q2) && Number(l1) === Number(l2);
}

function fmt(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v % 1 === 0 ? 0 : 2 });
}

export function MonitoramentoApp() {
  const [aba, setAba] = useState<AbaMon>("painel");
  const [dados, setDados] = useState<BolinhasPorMapa | null>(null);
  const [erroDados, setErroDados] = useState(false);
  const [mapaSel, setMapaSel] = useState("PAES DE CARVALHO");
  const [alertas, setAlertas] = useState<AlertaMon[]>(() => lerAlertasSalvos());
  const [periodo, setPeriodo] = useState<"hoje" | "7dias" | "30dias">("7dias");
  const [prazo, setPrazo] = useState(4);
  const [ficha, setFicha] = useState<{ mapa: string; quadra: string; lote: string; status: string } | null>(null);
  const [foco, setFoco] = useState<{ x: number; y: number; nonce: number } | null>(null);
  const [sheetDup, setSheetDup] = useState(false);
  const [msgAberta, setMsgAberta] = useState<string | null>(null);
  const [menuAberto, setMenuAberto] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    fetch("/monitoramento/bolinhas.json")
      .then((r) => {
        if (!r.ok) throw new Error("falha");
        return r.json();
      })
      .then((j) => {
        if (vivo) setDados(j as BolinhasPorMapa);
      })
      .catch(() => {
        if (vivo) setErroDados(true);
      });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    salvarAlertas(alertas);
  }, [alertas]);

  const pendentes = useMemo(
    () => alertas.filter((a) => a.status === "pendente" || a.status === "aguardando"),
    [alertas]
  );
  const historico = useMemo(
    () => alertas.filter((a) => a.status !== "pendente" && a.status !== "aguardando"),
    [alertas]
  );

  const mapasOrdenados = useMemo(() => {
    if (!dados) return [] as { nome: string; total: number }[];
    return Object.entries(dados)
      .map(([nome, pts]) => ({ nome, total: pts.length }))
      .sort((a, b) => {
        if (a.nome === "PAES DE CARVALHO") return -1;
        if (b.nome === "PAES DE CARVALHO") return 1;
        return b.total - a.total;
      });
  }, [dados]);

  const totais = useMemo(() => {
    const t = { lotes: 0, disponivel: 0, reservado: 0, vendido: 0 };
    if (!dados) return t;
    Object.values(dados).forEach((pts) =>
      pts.forEach((p) => {
        t.lotes++;
        if (p[2] === "disponivel") t.disponivel++;
        else if (p[2] === "reservado") t.reservado++;
        else t.vendido++;
      })
    );
    return t;
  }, [dados]);

  const pontosMapa = useMemo(() => (dados && dados[mapaSel]) || [], [dados, mapaSel]);
  const semPosicao = useMemo(
    () => pontosMapa.filter((p) => p[3] < 0 || p[3] > 100 || p[4] < 0 || p[4] > 100),
    [pontosMapa]
  );

  const viewerPontos: PontoMapaLeaflet[] = useMemo(
    () =>
      pontosMapa
        .filter((p) => p[3] >= 0 && p[3] <= 100 && p[4] >= 0 && p[4] <= 100)
        .map((p, i) => {
          const dup = pendentes.some(
            (a) => a.empreendimento === mapaSel && mesmoLote(a.quadra, a.lote, p[0], p[1])
          );
          return {
            id: `${mapaSel}-${p[0]}-${p[1]}-${i}`,
            x: p[3],
            y: p[4],
            fill: CORES_STATUS[p[2]] || "#64748b",
            stroke: "#ffffff",
            destaque: dup,
            raw: { quadra: p[0], lote: p[1], status: p[2] },
          };
        }),
    [pontosMapa, mapaSel, pendentes]
  );

  const infoMapa = MAPAS_MON[mapaSel];
  const ranking = useMemo(
    () => aplicarRegraPrazo(RANKING_BASE[periodo], prazo),
    [periodo, prazo]
  );

  const verNoMapa = (a: AlertaMon) => {
    setSheetDup(false);
    setMapaSel(a.empreendimento);
    setAba("mapa");
    const pts = (dados && dados[a.empreendimento]) || [];
    const alvo = pts.find((p) => mesmoLote(a.quadra, a.lote, p[0], p[1]));
    if (alvo) {
      setFoco({ x: alvo[3], y: alvo[4], nonce: Date.now() });
      setFicha({ mapa: a.empreendimento, quadra: alvo[0], lote: alvo[1], status: alvo[2] });
    }
  };

  const mudarStatus = (id: string, status: StatusAlerta) => {
    setMenuAberto(null);
    setAlertas((lista) =>
      lista.map((a) =>
        a.id === id
          ? {
              ...a,
              status,
              resolvidoPor: status === "pendente" ? undefined : "Rafael Tavares",
              resolvidoQuando: status === "pendente" ? undefined : "agora",
            }
          : a
      )
    );
  };

  // ── Cartão de alerta (Painel, Alertas e folha de duplicidades) ────────────
  const renderAlerta = (a: AlertaMon, completo: boolean) => (
    <div key={a.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-red-50 text-red-600 shrink-0">
          <AlertTriangle size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-900">
            Duplicidade · {a.empreendimento} · Quadra {a.quadra}, Lote {a.lote}
          </p>
          <p className="text-sm text-slate-600 leading-snug mt-0.5">{a.resumo}</p>
          {a.status !== "pendente" && (
            <p className="mt-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-2 py-0.5">
                <Check size={11} /> {ROTULOS_STATUS_ALERTA[a.status]}
                {a.resolvidoPor ? ` · ${a.resolvidoPor}` : ""}
                {a.resolvidoQuando ? ` · ${a.resolvidoQuando}` : ""}
              </span>
            </p>
          )}
        </div>
      </div>

      {completo && msgAberta === a.id && (
        <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2">
          <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">
            Mensagens originais do grupo (exemplo)
          </p>
          {a.mensagens.map((m, i) => (
            <div key={i} className="flex gap-2 items-start">
              <div className="w-7 h-7 rounded-full bg-primary-main/10 text-primary-main flex items-center justify-center text-[11px] font-black shrink-0">
                {m.autor.split(" ").map((s) => s[0]).slice(0, 2).join("")}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-700">
                  {m.autor} <span className="text-slate-400 font-semibold">· {m.hora}</span>
                </p>
                <p className="text-sm text-slate-600">{m.texto}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {completo && menuAberto === a.id && (
        <div className="flex flex-wrap gap-1.5">
          {(["aguardando", "remanejado", "cancelado", "nao-duplicidade"] as StatusAlerta[]).map((s) => (
            <button
              key={s}
              onClick={() => mudarStatus(a.id, s)}
              className="px-2.5 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold active:scale-95 transition-all"
            >
              {ROTULOS_STATUS_ALERTA[s]}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {a.status === "pendente" || a.status === "aguardando" ? (
          <button
            onClick={() => mudarStatus(a.id, "resolvido")}
            className="px-3 py-2 rounded-xl bg-primary-main text-primary-contrast text-xs font-black uppercase tracking-wide active:scale-95 transition-all flex items-center gap-1.5"
          >
            <Check size={13} /> Resolvido
          </button>
        ) : (
          <button
            onClick={() => mudarStatus(a.id, "pendente")}
            className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-black uppercase tracking-wide active:scale-95 transition-all flex items-center gap-1.5"
          >
            <RotateCcw size={13} /> Reabrir
          </button>
        )}
        <button
          onClick={() => verNoMapa(a)}
          className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-black uppercase tracking-wide active:scale-95 transition-all flex items-center gap-1.5"
        >
          <MapPin size={13} /> Ver no mapa
        </button>
        {completo && (
          <>
            <button
              onClick={() => setMsgAberta(msgAberta === a.id ? null : a.id)}
              className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-black uppercase tracking-wide active:scale-95 transition-all flex items-center gap-1.5"
            >
              <MessageSquare size={13} /> Ver mensagens
            </button>
            <button
              onClick={() => setMenuAberto(menuAberto === a.id ? null : a.id)}
              className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-black uppercase tracking-wide active:scale-95 transition-all flex items-center gap-1.5"
            >
              <MoreHorizontal size={13} /> Mais opções
            </button>
          </>
        )}
      </div>
    </div>
  );

  // ── Ficha do lote (dois níveis) ────────────────────────────────────────────
  const renderFicha = () => {
    if (!ficha) return null;
    const chave = `${Number(ficha.quadra)}-${Number(ficha.lote)}`;
    const f = (FICHAS_LOTES[ficha.mapa] || {})[chave];
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-black text-slate-900">
              Quadra {ficha.quadra} · Lote {ficha.lote}
            </p>
            <p className="text-xs text-slate-500 font-semibold">
              {ficha.mapa} · Situação no mapa: {rotuloStatus(ficha.status)}
            </p>
          </div>
          <button
            onClick={() => setFicha(null)}
            className="p-1.5 rounded-lg bg-slate-100 text-slate-500 active:scale-95"
            aria-label="Fechar ficha"
          >
            <X size={15} />
          </button>
        </div>

        {f ? (
          <>
            <span
              className={`inline-flex text-[11px] font-black uppercase tracking-wide rounded-full px-2 py-0.5 border ${
                f.nivel === "cadastro"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
              }`}
            >
              {f.nivel === "cadastro" ? "Cadastro completo" : "Só marcação do grupo — sem cadastro"}
            </span>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <div>
                <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">
                  {f.nivel === "cadastro" ? "Vendedor" : "Corretor que marcou"}
                </p>
                <p className="font-bold text-slate-800">{f.corretor}</p>
              </div>
              <div>
                <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Cliente</p>
                <p className="font-bold text-slate-800">{f.cliente}</p>
              </div>
              {f.nivel === "marcacao" && f.quando && (
                <div>
                  <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Marcado em</p>
                  <p className="font-bold text-slate-800">{f.quando}</p>
                </div>
              )}
              {f.nivel === "cadastro" && (
                <>
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Valor</p>
                    <p className="font-bold text-slate-800">{f.valor != null ? fmt(f.valor) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Forma</p>
                    <p className="font-bold text-slate-800">{f.forma || "—"}</p>
                  </div>
                  {f.entrada != null && (
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Entrada</p>
                      <p className="font-bold text-slate-800">{fmt(f.entrada)}</p>
                    </div>
                  )}
                  {f.parcelas && (
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Parcelas</p>
                      <p className="font-bold text-slate-800">{f.parcelas}</p>
                    </div>
                  )}
                  {f.vencimento && (
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">Vencimento</p>
                      <p className="font-bold text-slate-800">{f.vencimento}</p>
                    </div>
                  )}
                  {f.valoresExemplo && (
                    <p className="col-span-2 text-[11px] text-slate-400 font-semibold">
                      Valores financeiros de exemplo nesta prévia.
                    </p>
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500 font-semibold">
            Sem marcação de corretor registrada para este lote.
          </p>
        )}
      </div>
    );
  };

  // ── Ranking ────────────────────────────────────────────────────────────────
  const renderRanking = (linhas: typeof ranking, compacto: boolean) => (
    <div className="space-y-2">
      {(compacto ? linhas.slice(0, 3) : linhas).map((l, i) => (
        <div
          key={l.corretor}
          className={`flex items-center gap-3 rounded-2xl border p-3 ${
            l.voce ? "bg-primary-main/5 border-primary-main/30" : "bg-white border-slate-200"
          }`}
        >
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-black shrink-0 ${
              i === 0
                ? "bg-amber-400 text-white"
                : i === 1
                  ? "bg-slate-300 text-slate-700"
                  : i === 2
                    ? "bg-amber-700/80 text-white"
                    : "bg-slate-100 text-slate-500"
            }`}
          >
            {i + 1}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-black text-slate-900 truncate">
              {l.corretor}
              {l.voce && (
                <span className="ml-1.5 text-[10px] font-black uppercase bg-primary-main text-primary-contrast rounded-full px-1.5 py-0.5 align-middle">
                  Você
                </span>
              )}
            </p>
            <p className="text-xs text-slate-500 font-semibold">
              {l.confirmadas} confirmadas · {l.aguardando} aguardando mapa · {l.naoEntrou} não entrou
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-lg font-black text-slate-900 leading-none">{l.confirmadas}</p>
            <p className="text-[10px] font-bold text-slate-400 uppercase">vendas</p>
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
      {/* Cabeçalho */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 flex items-center gap-2">
            <Radar className="text-primary-main" size={24} /> Monitoramento
          </h2>
          <p className="text-sm text-slate-500 font-medium">
            Marcações dos grupos conferidas contra o mapa oficial.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-3 py-1.5">
          <WifiOff size={13} /> Aguardando conexão
        </span>
      </div>

      {/* Abas internas */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {ABAS.map((a) => {
          const Icon = a.icon;
          const ativa = aba === a.id;
          return (
            <button
              key={a.id}
              onClick={() => setAba(a.id)}
              className={`flex shrink-0 items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-bold whitespace-nowrap active:scale-95 transition-all ${
                ativa
                  ? "bg-primary-main text-primary-contrast shadow-md shadow-primary-main/20"
                  : "bg-white text-slate-600 border border-slate-200 hover:text-primary-main"
              }`}
            >
              <Icon size={15} />
              {a.label}
              {a.id === "alertas" && pendentes.length > 0 && (
                <span className="min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-black flex items-center justify-center">
                  {pendentes.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {erroDados && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-sm font-semibold">
          Não foi possível carregar os mapas desta prévia. Confira a conexão e recarregue a página.
        </div>
      )}

      {/* ── PAINEL ─────────────────────────────────────────────────────────── */}
      {aba === "painel" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { rotulo: "Lotes nos mapas", valor: totais.lotes, cor: "text-slate-900" },
              { rotulo: "Disponíveis", valor: totais.disponivel, cor: "text-blue-600" },
              { rotulo: "Vendidos no mapa", valor: totais.vendido, cor: "text-red-600" },
              { rotulo: "Alertas pendentes", valor: pendentes.length, cor: "text-amber-600" },
            ].map((c) => (
              <div key={c.rotulo} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
                <p className={`text-2xl font-black ${c.cor}`}>{dados ? c.valor : "…"}</p>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">{c.rotulo}</p>
              </div>
            ))}
          </div>

          <div>
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 mb-2">
              Alertas pendentes
            </h3>
            {pendentes.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 text-sm font-semibold text-slate-500 flex items-center gap-2">
                <Check className="text-emerald-600" size={18} /> Nenhum alerta pendente.
              </div>
            ) : (
              <div className="space-y-3">{pendentes.map((a) => renderAlerta(a, false))}</div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Users size={15} /> Grupos monitorados
            </h3>
            {GRUPOS_MONITORADOS.map((g) => (
              <div key={g.grupo} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 truncate">{g.grupo}</p>
                  <p className="text-xs text-slate-500 font-semibold">{g.empreendimento}</p>
                </div>
                <span className="text-[11px] font-black uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-2 py-0.5 shrink-0">
                  {g.estado}
                </span>
              </div>
            ))}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <Trophy size={15} /> Ranking de corretores · 7 dias
              </h3>
              <button
                onClick={() => setAba("relatorios")}
                className="text-xs font-black text-primary-main uppercase tracking-wide"
              >
                Ver relatórios
              </button>
            </div>
            {renderRanking(aplicarRegraPrazo(RANKING_BASE["7dias"], prazo), true)}
            <p className="text-[11px] text-slate-400 font-semibold mt-2">
              Estimativa — na prévia, os números do ranking são de exemplo.
            </p>
          </div>
        </div>
      )}

      {/* ── MAPA ───────────────────────────────────────────────────────────── */}
      {aba === "mapa" && (
        <div className="space-y-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
            {mapasOrdenados.map((m) => (
              <button
                key={m.nome}
                onClick={() => {
                  setMapaSel(m.nome);
                  setFicha(null);
                }}
                className={`shrink-0 px-3 py-2 rounded-full text-xs font-bold whitespace-nowrap active:scale-95 transition-all ${
                  mapaSel === m.nome
                    ? "bg-primary-main text-primary-contrast"
                    : "bg-white text-slate-600 border border-slate-200"
                }`}
              >
                {m.nome} · {m.total}
              </button>
            ))}
          </div>

          {mapaSel === "PAES DE CARVALHO" && pendentes.some((a) => a.empreendimento === mapaSel) && (
            <button
              onClick={() => setSheetDup(true)}
              className="w-full flex items-center justify-between gap-2 bg-red-600 text-white rounded-2xl px-4 py-3 font-black text-sm shadow-md active:scale-[0.99] transition-all"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle size={17} />
                {pendentes.filter((a) => a.empreendimento === mapaSel).length} duplicidades neste mapa
              </span>
              <span className="text-xs uppercase tracking-wide">Toque para ver ›</span>
            </button>
          )}

          {infoMapa ? (
            <div className="flex flex-col" style={{ height: "58vh", minHeight: 340 }}>
              <MapaLeafletViewer
                key={mapaSel}
                imageUrl={infoMapa.tilesUrl ? undefined : infoMapa.imagemUrl}
                tilesUrl={infoMapa.tilesUrl}
                tilesW={infoMapa.tilesW}
                tilesH={infoMapa.tilesH}
                tilesMaxNativeZoom={6}
                pontos={viewerPontos}
                raioFracaoLargura={infoMapa.bolinhaPct / 200}
                foco={foco}
                onSelect={(p) => {
                  if (p.raw) setFicha({ mapa: mapaSel, quadra: p.raw.quadra, lote: p.raw.lote, status: p.raw.status });
                }}
              />
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm font-semibold text-slate-500">
              Mapa sem imagem oficial cadastrada.
            </div>
          )}

          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-bold text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ background: CORES_STATUS.disponivel }} /> Disponível
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ background: CORES_STATUS.reservado }} /> Marcado no
              grupo, aguardando o mapa oficial
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full" style={{ background: CORES_STATUS.vendido }} /> Confirmado
              vendido no mapa oficial
            </span>
          </div>

          {semPosicao.length > 0 && (
            <p className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              Sem posição no mapa:{" "}
              {semPosicao.map((p) => `Q${p[0]} L${p[1]}`).join(", ")} — a coordenada guardada cai fora da
              imagem; nada foi inventado.
            </p>
          )}

          {renderFicha()}
        </div>
      )}

      {/* ── ALERTAS ────────────────────────────────────────────────────────── */}
      {aba === "alertas" && (
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 mb-2">Pendentes</h3>
            {pendentes.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 text-sm font-semibold text-slate-500 flex items-center gap-2">
                <Check className="text-emerald-600" size={18} /> Nenhum alerta pendente.
              </div>
            ) : (
              <div className="space-y-3">{pendentes.map((a) => renderAlerta(a, true))}</div>
            )}
          </div>
          <div>
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 mb-2">
              Histórico de resolvidos
            </h3>
            {historico.length === 0 ? (
              <p className="text-sm font-semibold text-slate-400">Nada resolvido ainda.</p>
            ) : (
              <div className="space-y-3">{historico.map((a) => renderAlerta(a, true))}</div>
            )}
          </div>
        </div>
      )}

      {/* ── RELATÓRIOS ─────────────────────────────────────────────────────── */}
      {aba === "relatorios" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Trophy size={15} /> Ranking de corretores
            </h3>
            <div className="flex gap-1.5">
              {(
                [
                  ["hoje", "Hoje"],
                  ["7dias", "7 dias"],
                  ["30dias", "30 dias"],
                ] as const
              ).map(([id, rotulo]) => (
                <button
                  key={id}
                  onClick={() => setPeriodo(id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-wide active:scale-95 transition-all ${
                    periodo === id
                      ? "bg-primary-main text-primary-contrast"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {rotulo}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Clock size={15} className="text-slate-400" />
              <label className="text-sm font-bold text-slate-600" htmlFor="prazo-ranking">
                Prazo de confirmação no mapa:
              </label>
              <input
                id="prazo-ranking"
                type="number"
                min={1}
                max={48}
                value={prazo}
                onChange={(e) => setPrazo(Math.max(1, Math.min(48, Number(e.target.value) || 4)))}
                className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-center"
              />
              <span className="text-sm font-bold text-slate-600">horas</span>
              {[2, 4, 8, 12].map((h) => (
                <button
                  key={h}
                  onClick={() => setPrazo(h)}
                  className={`px-2 py-1 rounded-full text-xs font-black ${
                    prazo === h ? "bg-primary-main text-primary-contrast" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {h}h
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 font-medium leading-snug">
              Só entra no ranking a venda confirmada no mapa oficial (bolinha vermelha). Marcação no grupo
              fica em "aguardando mapa"; se o prazo vence e o mapa novo volta sem atualizar o lote, a venda
              aparece como "não entrou". Se nenhum mapa novo chegar no prazo, ninguém é punido.
            </p>
          </div>

          {renderRanking(ranking, false)}
          <p className="text-[11px] text-slate-400 font-semibold">
            Estimativa — na prévia, os números do ranking são de exemplo. A contagem real começa quando os
            grupos forem conectados.
          </p>
        </div>
      )}

      {/* ── MONITOR ────────────────────────────────────────────────────────── */}
      {aba === "monitor" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
            <p className="text-sm font-black text-slate-900 flex items-center gap-2">
              <WifiOff size={17} className="text-amber-600" /> Aguardando conexão
            </p>
            <p className="text-sm text-slate-600 leading-snug">
              A leitura dos grupos entra na última etapa: instalar a Evolution API no servidor, conectar e
              escanear o QR Code do WhatsApp. Até lá, esta aba mostra os grupos escolhidos e o estado da
              conexão — nada é lido nem enviado.
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Users size={15} /> Grupos monitorados
            </h3>
            {GRUPOS_MONITORADOS.map((g) => (
              <div key={g.grupo} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 truncate">{g.grupo}</p>
                  <p className="text-xs text-slate-500 font-semibold">Empreendimento: {g.empreendimento}</p>
                </div>
                <span className="text-[11px] font-black uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-2 py-0.5 shrink-0">
                  {g.estado}
                </span>
              </div>
            ))}
            <button
              disabled
              className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-400 text-sm font-black uppercase tracking-wide cursor-not-allowed"
            >
              Adicionar grupo
            </button>
            <p className="text-xs text-slate-400 font-semibold">
              Liberado após a conexão. Só entram grupos dos quais a conta conectada participa, e dá para
              monitorar vários de uma vez.
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Eye size={15} /> Como vai funcionar
            </h3>
            <p className="text-sm text-slate-600 leading-snug">
              Somente leitura: o monitor lê as marcações, baixa os mapas novos dos grupos, confere a cor de
              cada lote no mapa oficial e levanta os alertas de duplicidade e divergência. Ele não envia,
              apaga nem altera mensagens, reservas ou vendas.
            </p>
          </div>
        </div>
      )}

      {/* Folha de duplicidades do mapa */}
      {sheetDup && (
        <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-6">
          <div className="bg-slate-50 w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">
                Duplicidades · Paes de Carvalho
              </h3>
              <button
                onClick={() => setSheetDup(false)}
                className="p-1.5 rounded-lg bg-slate-200 text-slate-600 active:scale-95"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>
            {alertas
              .filter((a) => a.empreendimento === "PAES DE CARVALHO")
              .map((a) => renderAlerta(a, true))}
          </div>
        </div>
      )}
    </div>
  );
}

export { ALERTAS_INICIAIS };
