// ============================================================
// Cartão "Consumo da Vercel" — Configurações → Integrações
// (SOMENTE admin; a aba nem aparece pra quem não é).
//
// Mostra a leitura REAL do uso da conta da Vercel (API oficial),
// obedecendo ao ciclo do Rafael (início dia 21, fechamento dia
// 20 — dia editável no próprio cartão). Barrinhas usado × limite
// do plano Free, carimbo da leitura e botão de atualizar.
//
// Honestidade (regra do Rafael): sem token configurado no
// servidor, o cartão diz "não configurado" e NÃO mostra número
// nenhum. Offline/erro: mostra a última leitura guardada neste
// aparelho, COM a data dela — nunca um número inventado.
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { Gauge, RefreshCw, Save } from "lucide-react";
import { authFetch } from "../lib/authFetch";

interface MetricaConsumo {
  chave: string;
  rotulo: string;
  valor: number | null;
  unidade: "bytes" | "numero" | "horas";
  limite: number | null;
  indisponivel?: boolean;
  nota?: string;
}

interface ConsumoPayload {
  ok: boolean;
  configurado: boolean;
  acessivel?: boolean;
  mensagem?: string;
  erro?: string;
  aviso?: string;
  ciclo: { diaInicio: number; inicioISO: string; fimISO: string; rotulo: string };
  fonte: "api_periodo" | "api_janela" | "snapshot" | null;
  parcial: boolean;
  metricas: MetricaConsumo[];
  extras: { rotulo: string; valor: number }[];
  lidoEm: string;
}

const CHAVE_CACHE = "rumo_vercel_consumo_v1";

function fmtValor(m: MetricaConsumo): string {
  if (m.valor === null || m.valor === undefined) return "—";
  if (m.unidade === "bytes") {
    const gb = m.valor / 1_000_000_000;
    return `${gb.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} GB`;
  }
  if (m.unidade === "horas") {
    return `${m.valor.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
  }
  return m.valor.toLocaleString("pt-BR");
}

function fmtLimite(m: MetricaConsumo): string {
  if (!m.limite) return "";
  if (m.unidade === "bytes") return `${(m.limite / 1_000_000_000).toLocaleString("pt-BR")} GB`;
  if (m.unidade === "horas") return `${m.limite.toLocaleString("pt-BR")} h`;
  return m.limite.toLocaleString("pt-BR");
}

function fmtDataHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Santarem",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function ConsumoVercelCard() {
  const [dados, setDados] = useState<ConsumoPayload | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [doCache, setDoCache] = useState(false);
  const [erroRede, setErroRede] = useState(false);
  const [diaEdit, setDiaEdit] = useState<string>("21");
  const [salvandoDia, setSalvandoDia] = useState(false);
  const [msgDia, setMsgDia] = useState("");

  const aplicar = useCallback((payload: ConsumoPayload, cache: boolean) => {
    setDados(payload);
    setDoCache(cache);
    setDiaEdit(String(payload.ciclo?.diaInicio ?? 21));
  }, []);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErroRede(false);
    try {
      const r = await authFetch("/api/vercel/consumo");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as ConsumoPayload;
      aplicar(j, false);
      try {
        localStorage.setItem(CHAVE_CACHE, JSON.stringify(j));
      } catch {
        /* cache é complementar */
      }
    } catch {
      // Offline ou servidor fora: última leitura guardada, com data.
      try {
        const bruto = localStorage.getItem(CHAVE_CACHE);
        if (bruto) {
          aplicar(JSON.parse(bruto) as ConsumoPayload, true);
          setCarregando(false);
          return;
        }
      } catch {
        /* sem cache */
      }
      setErroRede(true);
    }
    setCarregando(false);
  }, [aplicar]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const salvarDia = async () => {
    const dia = Number(diaEdit);
    if (!Number.isFinite(dia) || dia < 1 || dia > 28) {
      setMsgDia("O dia de início precisa ser de 1 a 28.");
      return;
    }
    setSalvandoDia(true);
    setMsgDia("");
    try {
      const r = await authFetch("/api/vercel/consumo/ciclo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diaInicio: dia }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setMsgDia(j?.mensagem || "Dia do ciclo salvo.");
      carregar();
    } catch (e: any) {
      setMsgDia(`Não foi possível salvar agora (${e?.message || "sem conexão"}). Tente de novo.`);
    }
    setSalvandoDia(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
        <div className="w-8 h-8 rounded-xl bg-slate-900 flex items-center justify-center">
          <Gauge size={16} className="text-white" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-black text-slate-800 text-sm">Consumo da Vercel</h4>
          <p className="text-[10px] text-slate-400">
            Uso da hospedagem do Rumo no seu ciclo — leitura da API oficial da Vercel
          </p>
        </div>
        <button
          type="button"
          onClick={carregar}
          disabled={carregando}
          className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all disabled:opacity-60"
        >
          <RefreshCw size={13} className={carregando ? "animate-spin" : ""} />
          {carregando ? "Lendo…" : "Atualizar"}
        </button>
      </div>

      {dados?.ciclo && (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl bg-slate-50 border border-slate-200/70 p-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Ciclo atual
            </p>
            <p className="text-sm font-black text-slate-800">
              Ciclo: {dados.ciclo.rotulo}
            </p>
            <p className="text-[11px] text-slate-500 font-semibold">
              Começa dia {dados.ciclo.diaInicio} e fecha na véspera do ciclo seguinte.
            </p>
          </div>
          <div className="flex items-end gap-2 ml-auto">
            <div>
              <label
                htmlFor="vercel-dia-ciclo"
                className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1"
              >
                Dia de início
              </label>
              <input
                id="vercel-dia-ciclo"
                type="number"
                min={1}
                max={28}
                value={diaEdit}
                onChange={(e) => setDiaEdit(e.target.value)}
                className="w-20 px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold bg-white"
              />
            </div>
            <button
              type="button"
              onClick={salvarDia}
              disabled={salvandoDia}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-[11px] font-black uppercase tracking-wide text-slate-700 active:scale-[0.98] transition-all disabled:opacity-60"
            >
              <Save size={13} /> {salvandoDia ? "Salvando…" : "Salvar"}
            </button>
          </div>
          {msgDia && (
            <p className="w-full text-[11px] font-bold text-slate-500">{msgDia}</p>
          )}
        </div>
      )}

      {!dados && carregando && (
        <p className="text-sm font-semibold text-slate-400">Lendo o consumo…</p>
      )}

      {!dados && !carregando && erroRede && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-bold text-amber-800">
            Não foi possível ler o consumo agora.
          </p>
          <p className="text-xs text-amber-700 font-medium leading-snug mt-1">
            Sem conexão com o servidor e nenhuma leitura anterior guardada neste aparelho.
            Toque em Atualizar quando a internet voltar.
          </p>
        </div>
      )}

      {dados && !dados.configurado && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-1">
          <p className="text-sm font-bold text-amber-800">Ainda não configurado</p>
          <p className="text-xs text-amber-700 font-medium leading-snug">
            {dados.mensagem ||
              "Falta o token da API da Vercel no servidor. Assim que ele for criado e salvo nas variáveis do projeto, este cartão passa a mostrar o consumo real do ciclo."}
          </p>
          <p className="text-[11px] text-amber-600 font-semibold">
            Nenhum número é exibido enquanto isso — nada de estimativa.
          </p>
        </div>
      )}

      {dados && dados.configurado && dados.erro && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-bold text-red-700">{dados.erro}</p>
        </div>
      )}

      {dados && dados.configurado && !dados.erro && (
        <div className="space-y-3">
          {(dados.parcial || dados.aviso) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-start gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest bg-amber-500 text-white rounded-full px-2 py-0.5 shrink-0 mt-0.5">
                Parcial
              </span>
              <p className="text-xs text-amber-800 font-semibold leading-snug">
                {dados.aviso ||
                  "Leitura parcial: os valores não cobrem o ciclo inteiro ainda."}
              </p>
            </div>
          )}
          {dados.metricas.map((m) => {
            const pct =
              m.valor !== null && m.limite
                ? Math.min(100, (m.valor / m.limite) * 100)
                : null;
            const cor =
              pct === null
                ? "bg-slate-300"
                : pct >= 90
                  ? "bg-red-500"
                  : pct >= 75
                    ? "bg-amber-500"
                    : "bg-emerald-500";
            return (
              <div key={m.chave} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs font-black uppercase tracking-wide text-slate-500">
                    {m.rotulo}
                  </p>
                  <p className="text-sm font-black text-slate-800 whitespace-nowrap">
                    {m.indisponivel ? (
                      <span className="text-slate-400">indisponível</span>
                    ) : (
                      <>
                        {fmtValor(m)}
                        {m.limite ? (
                          <span className="text-[11px] font-bold text-slate-400">
                            {" "}
                            de {fmtLimite(m)}
                          </span>
                        ) : null}
                      </>
                    )}
                  </p>
                </div>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${cor}`}
                    style={{ width: pct === null ? "0%" : `${pct}%` }}
                  />
                </div>
                {m.nota && (
                  <p className="text-[11px] text-slate-400 font-medium">{m.nota}</p>
                )}
              </div>
            );
          })}
          {dados.extras.length > 0 && (
            <div className="border-t border-slate-100 pt-3 space-y-1">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                Outros consumos da API
              </p>
              {dados.extras.map((x) => (
                <p key={x.rotulo} className="text-xs font-semibold text-slate-600 flex justify-between gap-2">
                  <span>{x.rotulo}</span>
                  <span className="font-black text-slate-800">{x.valor.toLocaleString("pt-BR")}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {dados && (
        <p className="text-[11px] font-semibold text-slate-400">
          {doCache ? "Última leitura guardada neste aparelho" : "Leitura"} de{" "}
          {fmtDataHora(dados.lidoEm)}
          {dados.fonte === "api_periodo"
            ? " · período do ciclo"
            : dados.fonte === "api_janela"
              ? " · janela da API"
              : dados.fonte === "snapshot"
                ? " · leitura gravada no servidor"
                : ""}
          {" "}· Limites do plano Free (Hobby) da Vercel.
        </p>
      )}
    </div>
  );
}
