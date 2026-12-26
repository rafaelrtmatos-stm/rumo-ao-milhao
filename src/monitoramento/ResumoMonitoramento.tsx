// Tela simples do Monitoramento (etapa 8, 25/12/2026). Só o que o Rafael
// pediu: lote, quadra, quem marcou, quando acaba, repetidos, conferência,
// mapas, grupos e ranking.
import { useCallback, useEffect, useRef, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { relogioRegressivo, type RankingResumo, type ReservaResumo } from "./resumoSimples";

interface Resumo {
  reservas: ReservaResumo[];
  conferencia: { id: string; quem: string; texto: string; motivo: string; em: string }[];
  mapas: { id: string; empreendimento: string; em: string; lido: boolean; vermelhos: number; erro: string }[];
  grupos: { nome: string; empreendimentos: string[] }[];
  ranking: RankingResumo[];
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Santarem" });

function Bloco({ titulo, total, children }: { titulo: string; total?: number; children: any }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
      <h3 className="text-base font-bold text-slate-900 mb-2">
        {titulo}
        {total ? <span className="text-slate-500 font-semibold"> · {total}</span> : null}
      </h3>
      {children}
    </section>
  );
}

/** Conta de segundo em segundo; no zero, recarrega a lista uma vez. */
function Relogio({ acabaEm, aoZerar }: { acabaEm: string; aoZerar: () => void }) {
  const [agora, setAgora] = useState(Date.now());
  const zerou = useRef(false);
  useEffect(() => {
    zerou.current = false;
    const t = setInterval(() => {
      const n = Date.now();
      setAgora(n);
      if (n >= new Date(acabaEm).getTime() && !zerou.current) {
        zerou.current = true;
        aoZerar();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [acabaEm, aoZerar]);
  return (
    <p role="timer" aria-label={`Reserva vale até ${quando(acabaEm)}`} className="text-xl font-bold text-amber-700 tabular-nums">
      {relogioRegressivo(acabaEm, agora)}
    </p>
  );
}

export function ResumoMonitoramento({ isAdmin }: { isAdmin: boolean }) {
  const [r, setR] = useState<Resumo | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      const resp = await authFetch("/api/monitoramento/resumo");
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok || !j?.ok) throw new Error(j?.error || `HTTP ${resp.status}`);
      setR(j as Resumo);
      setErro("");
    } catch (e: any) {
      setErro(e?.message || "Não consegui carregar.");
    }
  }, []);

  useEffect(() => {
    void carregar();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void carregar();
    }, 60000);
    const voltar = () => document.visibilityState === "visible" && void carregar();
    document.addEventListener("visibilitychange", voltar);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", voltar);
    };
  }, [carregar]);

  const abrirPdf = async (id: string) => {
    const aba = window.open("", "_blank");
    const resp = await authFetch(`/api/monitoramento/pdfs/${encodeURIComponent(id)}/url`).catch(() => null);
    const j = await resp?.json().catch(() => null);
    if (j?.url && aba) aba.location.href = j.url;
    else {
      aba?.close();
      setErro(j?.error || "Não consegui abrir o PDF.");
    }
  };

  if (!r) {
    return <p className="text-sm font-semibold text-slate-500 py-6 text-center">{erro || "Carregando…"}</p>;
  }
  const repetidos = r.reservas.filter((x) => x.repetidos.length > 0);
  return (
    <div className="space-y-3 mb-4">
      {erro && <p className="text-sm font-semibold text-red-700">{erro}</p>}

      {repetidos.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <h3 className="text-base font-bold text-amber-900 mb-1">Lote marcado por mais de um corretor</h3>
          {repetidos.map((x) => (
            <p key={x.id} className="text-sm text-amber-900 py-1">
              <b>Quadra {x.quadra}, lote {x.lote}</b>: {x.corretor} marcou primeiro ({quando(x.marcadoEm)}). Depois:{" "}
              {x.repetidos.map((y) => `${y.corretor} (${quando(y.em)})`).join(", ")}.
            </p>
          ))}
        </section>
      )}

      <Bloco titulo="Reservados agora" total={r.reservas.length}>
        {r.reservas.length === 0 && <p className="text-sm text-slate-500">Nenhuma reserva valendo.</p>}
        <ul className="divide-y divide-slate-100">
          {r.reservas.map((x) => (
            <li key={x.id} className="py-2 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900">Quadra {x.quadra}, lote {x.lote}</p>
                <p className="text-sm font-semibold text-slate-700 break-words">{x.corretor}</p>
                <p className="text-sm text-slate-500 break-words">{x.empreendimento}</p>
              </div>
              <div className="text-right shrink-0">
                <Relogio acabaEm={x.acabaEm} aoZerar={carregar} />
              </div>
            </li>
          ))}
        </ul>
      </Bloco>

      {r.conferencia.length > 0 && (
        <Bloco titulo="Para conferir" total={r.conferencia.length}>
          <ul className="divide-y divide-slate-100">
            {r.conferencia.map((c) => (
              <li key={c.id} className="py-2">
                {c.texto && <p className="text-sm font-semibold text-slate-900 break-words">“{c.texto}”</p>}
                <p className="text-sm text-slate-600">{c.motivo}</p>
                <p className="text-xs text-slate-500">{[c.quem, quando(c.em)].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        </Bloco>
      )}

      <Bloco titulo="Corretores, últimos 30 dias">
        {r.ranking.length === 0 && <p className="text-sm text-slate-500">Nenhuma marcação ainda.</p>}
        <ol className="divide-y divide-slate-100">
          {r.ranking.map((x, i) => (
            <li key={x.corretor + i} className="py-2 flex items-center gap-3">
              <span className="w-6 text-sm font-bold text-slate-500">{i + 1}º</span>
              <span className="flex-1 min-w-0 truncate text-[15px] font-bold text-slate-900">{x.corretor}</span>
              <span className="text-sm text-slate-700 shrink-0">
                <b>{x.marcados}</b> {x.marcados === 1 ? "lote" : "lotes"}
                {x.vendidos > 0 && <span className="text-red-700"> · {x.vendidos} vend.</span>}
              </span>
            </li>
          ))}
        </ol>
      </Bloco>

      <Bloco titulo="Mapas recebidos">
        {r.mapas.length === 0 && <p className="text-sm text-slate-500">Nenhum PDF nos últimos dias.</p>}
        <ul className="divide-y divide-slate-100">
          {r.mapas.map((x) => (
            <li key={x.id} className="py-2 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900">{x.empreendimento}</p>
                <p className="text-sm text-slate-600">
                  {quando(x.em)} · {x.lido ? `lido, ${x.vermelhos} vendidos no PDF` : x.erro || "ainda não lido"}
                </p>
              </div>
              {isAdmin && (
                <button type="button" onClick={() => void abrirPdf(x.id)} className="shrink-0 rounded-full border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700">
                  Abrir PDF
                </button>
              )}
            </li>
          ))}
        </ul>
      </Bloco>

      <Bloco titulo="Grupos monitorados">
        <ul className="divide-y divide-slate-100">
          {r.grupos.map((g) => (
            <li key={g.nome} className="py-2">
              <p className="text-[15px] font-bold text-slate-900">{g.nome}</p>
              <p className="text-sm text-slate-600">{g.empreendimentos.join(", ") || "Nenhum mapa recebido ainda"}</p>
            </li>
          ))}
        </ul>
      </Bloco>
    </div>
  );
}
