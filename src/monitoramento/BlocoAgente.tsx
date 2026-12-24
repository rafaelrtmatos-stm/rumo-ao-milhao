// ─────────────────────────────────────────────────────────────────────────────
// BLOCO DO AGENTE no Painel do Monitoramento (Fase 1, 23/12/2026).
//
// Desenho aprovado pelo Rafael: o Painel fica ENXUTO em 3 blocos —
//   1 · STATUS DO AGENTE (este arquivo): a janelinha do mini
//       navegador onde se vê a Muse conectada, os grupos que ela
//       monitora (SÓ os liberados na seleção) e a última atualização.
//   2 · ALERTAS PRA DECIDIR (este arquivo): só o que precisa do
//       Rafael — duplicidade, divergência com o mapa oficial,
//       reserva vencendo/vencida, PDF/mapa não entendido, conexão
//       caída. A decisão acontece nas seções que já existem
//       (Duplicidades, Reservas, carta de Conexão): o botão do
//       alerta só rola até lá.
//   3 · RESUMO + HISTÓRICO: os 4 cartões de sempre (no Painel) e o
//       HistoricoAtualizacoes abaixo — a fila de PDFs como REGISTRO
//       consultável, não mais como lista de trabalho.
//
// As regras do agente moram em agente.ts (REGRAS_AGENTE). Este
// bloco mostra o estado REAL das fontes de hoje (conexão Evolution,
// marcações gravadas, fila de PDFs) — nada é fingido: sem leitura,
// a tela diz que não leu.
//
// FASE 2 (23/12/2026): o bloco ganhou o PACOTE DE LIGAÇÃO (só
// admin, no fim do Status): gerar a chave de sessão do agente,
// baixar o arquivo de instruções e revogar a sessão. As rotas
// são as de server/agenteRouter.ts — a chave aparece UMA vez na
// tela (ao gerar) e nunca mais; o servidor guarda só o hash.
//
// RODADA DAS DUAS ABAS (23/12/2026): o Painel separou INFORMAÇÃO
// de CONFIGURAÇÃO. Na aba principal ficam só os ALERTAS PRA
// DECIDIR (BlocoAgente). O Status completo (mini navegador +
// grupos monitorados) e o Pacote de ligação viraram
// GERENCIAMENTO e moram na aba Configuração (AgenteConfiguracao,
// neste arquivo) — e a LINHA COMPACTA de status
// (LinhaStatusAgente) também foi pra lá, discreta num canto,
// na micro-correção do mesmo dia ("a situação do agente fica na
// configuração, num canto").
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileQuestion,
  FileWarning,
  History,
  KeyRound,
  ShieldOff,
  Wifi,
  WifiOff,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import {
  alertaDeConexao,
  alertasDePdfs,
  fmtDataHoraAgente,
  montarHistoricoAtualizacoes,
  ultimoMapaRecebido,
  type AlertaAgente,
  type ConexaoAgente,
  type GrupoMonitoradoAgente,
  type ItemPdfAgente,
} from "./agente";
import { FilaPdfs } from "./FilaPdfs";

// ── Leitura da fila de PDFs (registro) ───────────────────────────────────────

interface LeituraPdfs {
  estado: "carregando" | "ok" | "indisponivel";
  mensagem: string;
  itens: ItemPdfAgente[];
}

export function usePdfsDoMonitoramento(habilitado: boolean): LeituraPdfs {
  const [leitura, setLeitura] = useState<LeituraPdfs>({
    estado: "carregando",
    mensagem: "",
    itens: [],
  });
  const carregar = useCallback(async () => {
    if (!habilitado) {
      setLeitura({ estado: "indisponivel", mensagem: "", itens: [] });
      return;
    }
    try {
      const r = await authFetch("/api/monitoramento/pdfs");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (j?.configurada === false || j?.erro) {
        setLeitura({
          estado: "indisponivel",
          mensagem:
            j?.mensagem ||
            j?.erro ||
            "O registro de PDFs depende da persistência do Monitoramento, ainda não configurada neste servidor.",
          itens: [],
        });
        return;
      }
      setLeitura({
        estado: "ok",
        mensagem: "",
        itens: Array.isArray(j?.itens) ? j.itens : [],
      });
    } catch {
      setLeitura({
        estado: "indisponivel",
        mensagem: "Não consegui ler o registro de PDFs agora.",
        itens: [],
      });
    }
  }, [habilitado]);
  useEffect(() => {
    void carregar();
    const t = setInterval(() => void carregar(), 60000);
    return () => clearInterval(t);
  }, [carregar]);
  return leitura;
}

// ── Estado REAL da conexão do agente ───────────────────────────────────────
// O endpoint é só-admin: usuário comum não lê (e ninguém finge
// estado pra ele). Compartilhado pela linha compacta, pelos
// alertas e pela tela de Configuração do agente.
function useConexaoAgente(isAdmin: boolean): ConexaoAgente | null {
  const [conexao, setConexao] = useState<ConexaoAgente | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let vivo = true;
    const carregar = async () => {
      try {
        const r = await authFetch("/api/monitoramento/conexao");
        const j = await r.json().catch(() => null);
        if (vivo && r.ok && j) setConexao(j as ConexaoAgente);
      } catch {
        /* sem leitura: quem mostra diz "sem leitura", nunca inventa */
      }
    };
    void carregar();
    const t = setInterval(() => void carregar(), 60000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [isAdmin]);
  return conexao;
}

// ── Linha COMPACTA de status do agente (canto da aba Configuração) ────────
// Uma linha só, visualmente quieta: ligado/desligado + último
// evento. Mora na aba Configuração, abaixo do gerenciamento do
// Agente (micro-correção 23/12/2026 — saiu da aba principal:
// "é uma informação que eu nunca vou usar"). O detalhamento
// (mini navegador, grupos, pacote) é o AgenteConfiguracao,
// nesta mesma aba.
export function LinhaStatusAgente({
  isAdmin,
  grupoLeituraAtual,
  ultimaAtualizacao,
}: {
  isAdmin: boolean;
  grupoLeituraAtual?: string;
  ultimaAtualizacao?: string;
}) {
  const conexao = useConexaoAgente(isAdmin);
  const conectado = conexao?.conectado === true;
  return (
    <section className="bg-slate-50 rounded-lg border border-slate-100 px-3 py-2 flex items-center gap-2">
      <span
        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
          isAdmin && conexao != null && !conectado
            ? "bg-amber-100 text-amber-700"
            : "bg-emerald-600/80 text-white"
        }`}
      >
        <Bot size={13} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-[12px] font-semibold text-slate-600 leading-tight truncate">
          Agente dos mapas
          <span className="font-semibold text-slate-500">
            {" · "}
            {!isAdmin
              ? "vigia duplicados, reservas e vendidos"
              : conexao == null
                ? "lendo o estado da conexão…"
                : conectado
                  ? "conectado · lendo os grupos"
                  : "desconectado"}
          </span>
        </p>
        <p className="text-[11.5px] text-slate-500 leading-tight truncate">
          {conectado && grupoLeituraAtual
            ? `Lendo agora: ${grupoLeituraAtual} · `
            : ""}
          Última atualização:{" "}
          {ultimaAtualizacao
            ? fmtDataHoraAgente(ultimaAtualizacao)
            : "nenhuma marcação gravada ainda"}
          {isAdmin && conexao != null && !conectado
            ? ` · última conexão: ${fmtDataHoraAgente(conexao.ultimaConexaoEm)}`
            : ""}
        </p>
      </div>
      {isAdmin &&
        conexao != null &&
        (conectado ? (
          <Wifi size={16} className="text-emerald-600 shrink-0" />
        ) : (
          <WifiOff size={16} className="text-amber-500 shrink-0" />
        ))}
    </section>
  );
}

// ── Ícone por tipo de alerta ─────────────────────────────────────────────────

function iconeAlerta(tipo: AlertaAgente["tipo"]) {
  switch (tipo) {
    case "conexao_caida":
      return (
        <span className="p-2 rounded-xl bg-red-50 text-red-600 shrink-0">
          <WifiOff size={17} />
        </span>
      );
    case "reserva_vencendo":
    case "reserva_vencida":
      return (
        <span className="p-2 rounded-xl bg-amber-50 text-amber-600 shrink-0">
          <Clock size={17} />
        </span>
      );
    case "pdf_nao_identificado":
      return (
        <span className="p-2 rounded-xl bg-amber-50 text-amber-600 shrink-0">
          <FileQuestion size={17} />
        </span>
      );
    case "pdf_falhou":
    case "pdf_aguardando_conexao":
      return (
        <span className="p-2 rounded-xl bg-red-50 text-red-600 shrink-0">
          <FileWarning size={17} />
        </span>
      );
    default:
      return (
        <span className="p-2 rounded-xl bg-red-50 text-red-600 shrink-0">
          <AlertTriangle size={17} />
        </span>
      );
  }
}

// ── Pacote de ligação (Fase 2, SÓ ADMIN) ────────────────────────────────────

interface StatusSessaoAgente {
  sessaoAtiva: { id: string; desde: string; expiraEm: string } | null;
  tentativasSessaoEncerrada: { em: string; acao: string }[];
  persistido: boolean;
}

function PacoteLigacaoAgente() {
  const [status, setStatus] = useState<StatusSessaoAgente | null>(null);
  const [chaveNova, setChaveNova] = useState<string | null>(null);
  const [instrucoes, setInstrucoes] = useState<string>("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [copiado, setCopiado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await authFetch("/api/monitoramento/agente/sessao");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      setStatus({
        sessaoAtiva: j?.sessaoAtiva ?? null,
        tentativasSessaoEncerrada: Array.isArray(j?.tentativasSessaoEncerrada)
          ? j.tentativasSessaoEncerrada
          : [],
        persistido: j?.persistido !== false,
      });
    } catch {
      setStatus(null);
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const gerar = async () => {
    setOcupado(true);
    setErro("");
    setCopiado(false);
    try {
      const r = await authFetch("/api/monitoramento/agente/pacote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.chave) throw new Error(j?.error || `HTTP ${r.status}`);
      setChaveNova(j.chave as string);
      setInstrucoes(typeof j.instrucoes === "string" ? j.instrucoes : "");
      await carregar();
    } catch (e: any) {
      setErro(`Não consegui gerar o pacote agora: ${e?.message || "erro"}.`);
    } finally {
      setOcupado(false);
    }
  };

  const revogar = async () => {
    setOcupado(true);
    setErro("");
    try {
      const r = await authFetch("/api/monitoramento/agente/revogar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setChaveNova(null);
      setInstrucoes("");
      await carregar();
    } catch (e: any) {
      setErro(`Não consegui encerrar a sessão agora: ${e?.message || "erro"}.`);
    } finally {
      setOcupado(false);
    }
  };

  const copiarChave = async () => {
    if (!chaveNova) return;
    try {
      await navigator.clipboard.writeText(chaveNova);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      setErro("Não consegui copiar automaticamente — selecione a chave e copie na mão.");
    }
  };

  const baixarInstrucoes = () => {
    if (!instrucoes) return;
    const blob = new Blob([instrucoes], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "instrucoes-agente-dos-mapas.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const ativa = status?.sessaoAtiva;

  return (
    <div className="mx-3.5 mb-3.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
        <KeyRound size={13} /> Pacote de ligação do agente
        <span className="normal-case font-semibold text-slate-400">· só você vê isto</span>
      </p>
      {status === null ? (
        <p className="text-[12.5px] text-slate-400 mt-1.5">
          Lendo o estado da sessão do agente…
        </p>
      ) : ativa ? (
        <p className="text-[12.5px] text-slate-600 mt-1.5 leading-snug">
          Sessão ativa desde{" "}
          <strong className="text-slate-900">{fmtDataHoraAgente(ativa.desde)}</strong>
          {" · "}vale até {fmtDataHoraAgente(ativa.expiraEm)}.
          {status.tentativasSessaoEncerrada.length > 0 && (
            <>
              {" "}
              {status.tentativasSessaoEncerrada.length} tentativa(s) de
              sessão já encerrada barrada(s) — a chave velha não entra mais.
            </>
          )}
          {!status.persistido && (
            <> A sessão está valendo neste servidor (persistência em banco indisponível agora).</>
          )}
        </p>
      ) : (
        <p className="text-[12.5px] text-slate-600 mt-1.5 leading-snug">
          Nenhuma sessão ativa. Gere o pacote e cole a chave na conta
          do agente: ele lê as instruções, recebe o relato de
          passagem e começa a trabalhar. Gerar um pacote novo
          encerra a sessão anterior na hora.
        </p>
      )}

      {chaveNova && (
        <div className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 p-2.5">
          <p className="text-[11.5px] font-bold text-amber-800">
            Chave nova — copie agora, ela NÃO aparece de novo:
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-amber-950 bg-white/70 rounded px-2 py-1.5 border border-amber-200">
            {chaveNova}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void copiarChave()}
              className="inline-flex items-center gap-1 rounded-full bg-[#1a3009] text-white px-3 py-1.5 text-[11.5px] font-bold active:scale-95 transition-all"
            >
              {copiado ? <Check size={13} /> : <Copy size={13} />}
              {copiado ? "Copiada!" : "Copiar a chave"}
            </button>
            {instrucoes && (
              <button
                type="button"
                onClick={baixarInstrucoes}
                className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-300 text-slate-700 px-3 py-1.5 text-[11.5px] font-bold active:scale-95 transition-all"
              >
                <Download size={13} /> Baixar as instruções
              </button>
            )}
          </div>
        </div>
      )}

      {erro && <p className="mt-2 text-[12px] text-red-600 leading-snug">{erro}</p>}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={ocupado}
          onClick={() => void gerar()}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#1a3009] text-white px-3.5 py-2 text-[12px] font-bold active:scale-95 transition-all disabled:opacity-50"
        >
          <KeyRound size={13} />
          {ocupado ? "Gerando…" : ativa ? "Gerar pacote novo (troca a sessão)" : "Gerar pacote de ligação"}
        </button>
        {ativa && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => void revogar()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white border border-red-200 text-red-700 px-3.5 py-2 text-[12px] font-bold active:scale-95 transition-all disabled:opacity-50"
          >
            <ShieldOff size={13} /> Encerrar a sessão
          </button>
        )}
      </div>
    </div>
  );
}

// ── ALERTAS PRA DECIDIR (aba principal do Painel) ───────────────────────────

export function BlocoAgente({
  isAdmin,
  alertasBase,
  onIrPara,
  onAbrirConfiguracao,
}: {
  isAdmin: boolean;
  /** Duplicidades, divergências e reservas (montarAlertasAgente). */
  alertasBase: AlertaAgente[];
  onIrPara: (secao: string) => void;
  /** Alerta de conexão caída: a carta de Conexão mora na aba
   *  Configuração — o botão leva o admin pra lá. */
  onAbrirConfiguracao?: () => void;
}) {
  const conexao = useConexaoAgente(isAdmin);
  const pdfs = usePdfsDoMonitoramento(isAdmin);

  const alertas = useMemo<AlertaAgente[]>(() => {
    const lista = [...alertasBase];
    const daConexao = alertaDeConexao(conexao);
    if (daConexao) lista.unshift(daConexao);
    if (pdfs.estado === "ok") lista.push(...alertasDePdfs(pdfs.itens));
    return lista;
  }, [alertasBase, conexao, pdfs]);

  const irDecidir = (a: AlertaAgente) => {
    if (a.tipo === "conexao_caida") {
      if (onAbrirConfiguracao) {
        onAbrirConfiguracao();
        return;
      }
      document
        .getElementById("mon-conexao")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (a.tipo.startsWith("pdf_")) {
      document
        .getElementById("mon-historico-pdfs")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (a.secao) onIrPara(a.secao);
  };

  return (
    <>
      {/* ── 2 · ALERTAS PRA DECIDIR ──────────────────────── */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <AlertTriangle size={14} /> Alertas pra decidir
          {alertas.length > 0 && (
            <span className="text-[10px] font-black bg-red-600 text-white rounded-full px-2 py-0.5">
              {alertas.length}
            </span>
          )}
        </h3>
        {alertas.length === 0 ? (
          <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
            Nada esperando sua decisão. Duplicidade, divergência com o
            mapa, reserva vencendo, mapa não entendido e conexão caída
            aparecem aqui — o resto o agente resolve sozinho.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {alertas.map((a) => (
              <div key={a.id} className="px-3.5 py-2.5 flex gap-2.5">
                {iconeAlerta(a.tipo)}
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-slate-900 leading-snug">
                    {a.titulo}
                  </p>
                  <p className="text-[12px] text-slate-500 leading-snug mt-0.5">
                    {a.detalhe}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => irDecidir(a)}
                  className="self-center shrink-0 inline-flex items-center gap-0.5 rounded-full bg-[#1a3009] text-white px-3 py-1.5 text-[11.5px] font-bold active:scale-95 transition-all"
                >
                  Decidir <ChevronRight size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

// ── CONFIGURAÇÃO DO AGENTE (aba Configuração, SÓ ADMIN) ────────────────────
// O Status COMPLETO do agente (mini navegador + grupos que ele
// monitora) e o PACOTE DE LIGAÇÃO: gerenciamento, fora da aba
// principal. Na principal, do Agente, ficam só os Alertas pra
// decidir — até a LinhaStatusAgente (compacta) mora aqui, num
// canto abaixo deste bloco (micro-correção 23/12/2026).

export function AgenteConfiguracao({
  gruposMonitorados,
  grupoLeituraAtual,
  ultimaAtualizacao,
}: {
  /** SÓ os grupos da seleção liberada (gruposMonitoradosDoAgente). */
  gruposMonitorados: GrupoMonitoradoAgente[];
  /** Grupo da marcação mais recente — o que o agente "está lendo". */
  grupoLeituraAtual?: string;
  /** ISO da marcação mais recente gravada. */
  ultimaAtualizacao?: string;
}) {
  const isAdmin = true; // esta tela só é montada pro admin
  const conexao = useConexaoAgente(true);
  const conectado = conexao?.conectado === true;

  return (
    <>
      {/* ── 1 · STATUS DO AGENTE ─────────────────────────── */}
      <section className="bg-white rounded-xl border-2 border-amber-400 shadow-sm overflow-hidden">
        <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-amber-700 flex items-center gap-1.5">
          <Bot size={15} /> Agente dos mapas
          <span className="text-[9.5px] font-black tracking-[0.08em] bg-amber-400 text-amber-950 rounded-full px-[7px] py-[2px]">
            NOVO
          </span>
        </h3>
        <p className="px-3.5 text-[12px] text-slate-500 leading-snug">
          A Muse trabalhando dentro do sistema: função só dela é
          vigiar <strong>duplicado, reservas e vendidos</strong> — lê os
          grupos, lê os PDFs e atualiza as bolinhas. O que precisa de
          decisão, ela só alerta (bloco aqui embaixo).
        </p>

        {/* Mini navegador: a janelinha do agente */}
        <div className="mx-3.5 my-3 rounded-xl overflow-hidden border border-slate-800 bg-[#0b141a]">
          <div className="flex items-center gap-2 bg-[#1f2c34] px-2.5 py-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f57]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#febc2e]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#28c840]" />
            <span className="flex-1 bg-[#0b141a] text-[#aebac1] text-[11px] rounded-full px-3 py-1 truncate">
              rumoaomilhao.imb.br · agente
            </span>
          </div>
          <div className="p-3 text-[#e9edef]">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full bg-emerald-600 flex items-center justify-center shrink-0">
                <Bot size={19} className="text-white" />
              </span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-bold leading-tight">
                  Máquina de vendas
                </p>
                <p
                  className={`text-[11.5px] leading-tight ${
                    !isAdmin
                      ? "text-[#aebac1]"
                      : conectado
                        ? "text-[#25d366]"
                        : "text-amber-400"
                  }`}
                >
                  {!isAdmin
                    ? "agente do Monitoramento"
                    : conexao == null
                      ? "lendo o estado da conexão…"
                      : conectado
                        ? "● conectada · lendo os grupos agora"
                        : `● desconectada · última conexão: ${fmtDataHoraAgente(conexao.ultimaConexaoEm)}`}
                </p>
              </div>
              {isAdmin && conexao != null &&
                (conectado ? (
                  <Wifi size={16} className="ml-auto text-[#25d366] shrink-0" />
                ) : (
                  <WifiOff size={16} className="ml-auto text-amber-400 shrink-0" />
                ))}
            </div>
            <div className="mt-2.5 bg-[#1f2c34] rounded-lg px-2.5 py-2 text-[12px] text-[#d1d7db] leading-snug">
              {conectado && grupoLeituraAtual ? (
                <>
                  Lendo agora: <strong className="text-white">{grupoLeituraAtual}</strong>
                  <br />
                </>
              ) : null}
              Última atualização:{" "}
              <strong className="text-white">
                {ultimaAtualizacao
                  ? fmtDataHoraAgente(ultimaAtualizacao)
                  : "nenhuma marcação gravada ainda"}
              </strong>
              {isAdmin && !conectado && conexao != null && (
                <>
                  <br />
                  Sem conexão, o agente não enxerga os grupos — reconecte
                  na carta Conexão do WhatsApp, aqui na Configuração.
                </>
              )}
            </div>
          </div>
        </div>

        {/* Grupos monitorados: SÓ os liberados */}
        <div className="px-3.5 pb-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">
            Grupos que o agente monitora ({gruposMonitorados.length})
          </p>
          {gruposMonitorados.length === 0 ? (
            <p className="text-[12.5px] text-slate-400">
              Nenhum grupo liberado ainda. O agente só lê os grupos
              ativados na seção “Grupos ligados ao robô dos mapas”,
              aqui na Configuração — fora dessa lista, ele não
              monitora nada.
            </p>
          ) : (
            <div className="space-y-1.5">
              {gruposMonitorados.map((g) => (
                <div
                  key={g.jid}
                  className="flex items-center gap-2 text-[12.5px]"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  <span className="font-semibold text-slate-800 truncate">
                    {g.nome}
                  </span>
                  <span className="text-slate-400 truncate">
                    · {g.rotuloVinculo}
                  </span>
                  <span className="ml-auto text-[10px] font-extrabold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-2 py-0.5 shrink-0">
                    Monitorando
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pacote de ligação (Fase 2): esta tela é SÓ ADMIN — o
            usuário comum nem recebe a aba Configuração (e a trava
            de verdade é no servidor). */}
        {isAdmin && <PacoteLigacaoAgente />}
      </section>
    </>
  );
}


// ── Bloco 3 (parte do histórico): atualizações dos mapas ────────────────────

/**
 * O registro consultável que substitui a Fila de PDFs como seção:
 * uma linha por mapa recebido, com o último mapa em destaque. A
 * fila completa (ver PDF, identificar, processar na mão) continua
 * existindo — recolhida atrás do botão no fim da seção — até a
 * Fase 2 assumir o processamento automático de vez.
 */
export function HistoricoAtualizacoes() {
  const pdfs = usePdfsDoMonitoramento(true);
  const [filaAberta, setFilaAberta] = useState(false);
  const historico = useMemo(
    () => (pdfs.estado === "ok" ? montarHistoricoAtualizacoes(pdfs.itens) : []),
    [pdfs]
  );
  const ultimo = useMemo(
    () => (pdfs.estado === "ok" ? ultimoMapaRecebido(pdfs.itens) : null),
    [pdfs]
  );

  return (
    <section
      id="mon-historico-pdfs"
      className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
    >
      <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
        <History size={14} /> Histórico de atualizações dos mapas
      </h3>
      {pdfs.estado === "carregando" ? (
        <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
          Lendo o registro de PDFs…
        </p>
      ) : pdfs.estado === "indisponivel" ? (
        <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
          {pdfs.mensagem}
        </p>
      ) : historico.length === 0 ? (
        <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
          Nenhum mapa recebido pelos grupos ainda. Quando um PDF de
          mapa chegar num grupo monitorado, ele entra aqui como
          registro da atualização.
        </p>
      ) : (
        <>
          {ultimo && (
            <p className="px-3.5 pb-1 text-[12.5px] text-slate-600">
              Último mapa recebido:{" "}
              <strong className="text-slate-900">{ultimo.texto}</strong>
            </p>
          )}
          <div className="divide-y divide-slate-100 mt-1">
            {historico.slice(0, 8).map((h) => (
              <p
                key={h.id}
                className="px-3.5 py-2 text-[12.5px] text-slate-600 flex items-baseline gap-2"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 translate-y-[1px] ${
                    h.atual ? "bg-emerald-500" : "bg-slate-300"
                  }`}
                />
                <span className="min-w-0">{h.texto}</span>
              </p>
            ))}
          </div>
          {historico.length > 8 && (
            <p className="px-3.5 py-2 text-[11.5px] text-slate-400">
              E mais {historico.length - 8} registro(s) — a lista
              completa fica na fila de PDFs, no botão abaixo.
            </p>
          )}
        </>
      )}
      <div className="px-3.5 pb-3.5 pt-1">
        <button
          type="button"
          onClick={() => setFilaAberta((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 text-[12px] font-bold active:scale-95 transition-all"
        >
          {filaAberta ? "Recolher a fila de PDFs" : "Abrir a fila completa de PDFs"}
          <ChevronRight
            size={13}
            className={filaAberta ? "rotate-90 transition-transform" : "transition-transform"}
          />
        </button>
        {filaAberta && (
          <div className="mt-3">
            <FilaPdfs />
          </div>
        )}
      </div>
    </section>
  );
}
