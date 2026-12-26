// ============================================================
// Conexão do WhatsApp do Monitoramento DENTRO do sistema
// (aba Monitor, SOMENTE admin) — pedido do Rafael em 21/12/2026:
// a conexão é feita no próprio Rumo, não por fora.
//
// ConexaoWhatsappLive: consulta o estado REAL da Evolution
// (GET /api/monitoramento/conexao) e, quando ela está acessível
// e desconectada, gera o QR Code (POST /api/monitoramento/conexao/qr)
// e mostra a imagem AQUI pra ele escanear com o celular — igual
// ao modal de conexão do CRM Rafa Arts. Depois de gerar o QR,
// confere o estado a cada poucos segundos até conectar.
//
// GruposWhatsappLive: lista os grupos REAIS da conta conectada
// (GET /api/monitoramento/grupos) com caixas de marcação; salvar
// (POST) grava a seleção no servidor e o webhook passa a ler
// SOMENTE os grupos marcados. Sem seleção salva, o servidor
// sugere pelo nome: REALIZA ALENQUER e Agenda & Cadastros já vêm
// marcados (Paes de Carvalho); os demais, desmarcados.
//
// HONESTIDADE: cada estado é mostrado como ele é — não
// configurado, servidor inacessível (com o motivo), desconectado
// ou conectado. Nenhum estado é fingido (o antigo Modo
// demonstração/SIMULAÇÃO foi removido em 22/12/2026).
// ============================================================

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Loader2,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Smartphone,
  Wifi,
  WifiOff,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import { VINCULO_MULTI } from "./motor";

export interface SeloStatusConexao {
  rotulo: string;
  classe: string;
  /** true somente quando a Evolution respondeu CONECTADO (22/12/2026:
   *  a aba Monitor usa isto pra saber quando a lista real de grupos
   *  está valendo e as intenções podem ser aplicadas). */
  conectado?: boolean;
}

interface ConexaoPayload {
  ok: boolean;
  /** Segundos que faltam para poder pedir o QR depois de desconectar. */
  aguarde?: number;
  configurada: boolean;
  acessivel: boolean;
  conectado: boolean;
  estado: string;
  mensagem: string;
  numero?: string;
  /** Indicador (23/12/2026): número pareado guardado no servidor
   *  e a última vez que a conexão foi vista aberta — é o que a
   *  carta mostra quando a conexão cai. */
  numeroPareado?: string;
  ultimaConexaoEm?: string;
  erro?: string;
}

/** "+55 93 99233-2012" a partir dos dígitos crus do ownerJid. */
function formatarNumeroWhatsapp(digitos?: string): string {
  const d = (digitos || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("55") && (d.length === 13 || d.length === 12)) {
    const ddd = d.slice(2, 4);
    const resto = d.slice(4);
    const corte = resto.length === 9 ? 5 : 4;
    return `+55 ${ddd} ${resto.slice(0, corte)}-${resto.slice(corte)}`;
  }
  return `+${d}`;
}

/** "22/12 às 22:12" (America/Santarem) — ou "sem registro". */
function formatarUltimaConexao(iso?: string): string {
  if (!iso) return "sem registro";
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "sem registro";
  const dia = data.toLocaleDateString("pt-BR", {
    timeZone: "America/Santarem",
    day: "2-digit",
    month: "2-digit",
  });
  const hora = data.toLocaleTimeString("pt-BR", {
    timeZone: "America/Santarem",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dia} às ${hora}`;
}

/**
 * Linha do indicador: "Desconectado · +55 93 99233-2012 · última
 * conexão: 22/12 às 22:12". Sem carimbo guardado, diz "sem
 * registro" — data nenhuma é inventada.
 */
function textoIndicadorConexao(d: ConexaoPayload): string {
  const numero = formatarNumeroWhatsapp(d.numero || d.numeroPareado);
  const rotulo = d.conectado
    ? "Conectado"
    : d.estado === "conectando"
      ? "Conectando…"
      : "Desconectado";
  const partes = [rotulo];
  if (numero) partes.push(numero);
  if (!d.conectado) {
    partes.push(`última conexão: ${formatarUltimaConexao(d.ultimaConexaoEm)}`);
  }
  return partes.join(" · ");
}

function seloDoEstado(d: ConexaoPayload | null): SeloStatusConexao | null {
  if (!d) return null;
  if (!d.configurada)
    return { rotulo: "Não configurado", classe: "bg-slate-50 text-slate-500 border-slate-200", conectado: false };
  if (!d.acessivel)
    return { rotulo: "Servidor inacessível", classe: "bg-red-50 text-red-600 border-red-200", conectado: false };
  if (d.conectado)
    return { rotulo: "Conectado", classe: "bg-emerald-50 text-emerald-700 border-emerald-200", conectado: true };
  if (d.estado === "conectando")
    return { rotulo: "Conectando…", classe: "bg-amber-50 text-amber-700 border-amber-200", conectado: false };
  return { rotulo: "Não conectado", classe: "bg-amber-50 text-amber-700 border-amber-200", conectado: false };
}

export function ConexaoWhatsappLive({
  onStatus,
}: {
  onStatus?: (s: SeloStatusConexao | null) => void;
}) {
  const [dados, setDados] = useState<ConexaoPayload | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [qr, setQr] = useState<{ base64?: string; pairingCode?: string } | null>(null);
  const [gerandoQr, setGerandoQr] = useState(false);
  const [erroQr, setErroQr] = useState("");
  const pollingRef = useRef<number | null>(null);
  // Contador depois de desconectar (26/12/2026): 1 minuto até o próximo QR.
  const [liberaEm, setLiberaEm] = useState(0);
  const [, bater] = useState(0);
  const falta = Math.max(0, Math.ceil((liberaEm - Date.now()) / 1000));
  useEffect(() => {
    if (!liberaEm) return;
    const t = window.setInterval(() => {
      bater((n) => n + 1);
      if (Date.now() >= liberaEm) setLiberaEm(0);
    }, 500);
    return () => window.clearInterval(t);
  }, [liberaEm]);

  const carregar = useCallback(async (): Promise<ConexaoPayload | null> => {
    try {
      const r = await authFetch("/api/monitoramento/conexao");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as ConexaoPayload;
      setDados(j);
      setLiberaEm(j.aguarde ? Date.now() + j.aguarde * 1000 : 0);
      onStatus?.(seloDoEstado(j));
      return j;
    } catch {
      const falho: ConexaoPayload = {
        ok: false,
        configurada: false,
        acessivel: false,
        conectado: false,
        estado: "erro_rede",
        mensagem:
          "Não foi possível consultar o servidor do Rumo agora (sem conexão?). Toque em verificar de novo.",
      };
      setDados(falho);
      onStatus?.(null);
      return null;
    } finally {
      setCarregando(false);
    }
  }, [onStatus]);

  useEffect(() => {
    carregar();
    const caiu = () => { setQr(null); carregar(); };
    window.addEventListener("whatsapp-desconectou", caiu);
    return () => {
      window.removeEventListener("whatsapp-desconectou", caiu);
      if (pollingRef.current) window.clearInterval(pollingRef.current);
    };
  }, [carregar]);

  const pararPolling = () => {
    if (pollingRef.current) {
      window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  };

  const gerarQr = async () => {
    setGerandoQr(true);
    setErroQr("");
    try {
      const r = await authFetch("/api/monitoramento/conexao/qr", { method: "POST" });
      const j = await r.json().catch(() => null);
      if (r.status === 429 && j?.aguarde) {
        setLiberaEm(Date.now() + j.aguarde * 1000);
        setGerandoQr(false);
        return;
      }
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      if (j?.conectado) {
        setQr(null);
        await carregar();
        return;
      }
      setQr({ base64: j?.base64, pairingCode: j?.pairingCode });
      // Confere o estado até conectar (o QR vale por pouco tempo;
      // ~2 min de tentativas). Conectou → limpa o QR e mostra o verde.
      pararPolling();
      let tentativas = 0;
      pollingRef.current = window.setInterval(async () => {
        tentativas++;
        const atual = await carregar();
        if (atual?.conectado || tentativas >= 20) {
          pararPolling();
          if (atual?.conectado) setQr(null);
        }
      }, 6000);
    } catch (e: any) {
      setErroQr(e?.message || "Não foi possível gerar o QR Code agora.");
    }
    setGerandoQr(false);
  };

  if (carregando && !dados) {
    return (
      <p className="text-sm font-semibold text-slate-400">
        Verificando a conexão com o servidor do Monitoramento…
      </p>
    );
  }
  if (!dados) return null;

  if (!dados.configurada) {
    return (
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
        <p className="text-xs text-amber-800 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={14} className="shrink-0 mt-px" />
          O servidor do Monitoramento ainda não foi ligado a este sistema.
        </p>
        <p className="text-xs text-amber-700 font-medium leading-snug">{dados.mensagem}</p>
        <p className="text-xs text-amber-700 font-medium leading-snug">
          Nada está conectado por enquanto — quando as variáveis forem salvas no servidor, o
          botão de conectar com o QR Code aparece aqui mesmo.
        </p>
      </div>
    );
  }

  if (!dados.acessivel) {
    return (
      <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-2">
        <p className="text-xs text-red-700 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={14} className="shrink-0 mt-px" />
          O servidor do Monitoramento não está respondendo.
        </p>
        <p className="text-xs text-red-600 font-medium leading-snug">{dados.mensagem}</p>
        {(dados.numeroPareado || dados.ultimaConexaoEm) && (
          <p className="text-xs text-red-700 font-bold leading-snug">
            {textoIndicadorConexao(dados)}
          </p>
        )}
        {dados.erro && (
          <p className="text-[11px] text-red-500 font-semibold">Detalhe: {dados.erro}</p>
        )}
        <button
          type="button"
          onClick={() => carregar()}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-red-200 text-red-600 text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all"
        >
          <RefreshCw size={13} /> Verificar de novo
        </button>
      </div>
    );
  }

  if (dados.conectado) {
    return (
      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2">
        <p className="flex items-center gap-2 text-emerald-800 font-black text-base">
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
          </span>
          <Wifi size={18} /> Conectado
        </p>
        {(dados.numero || dados.numeroPareado) && (
          <p className="text-sm text-slate-700">
            <span className="font-bold text-slate-500">Conectado ·</span>{" "}
            <span className="font-black text-slate-800">
              {formatarNumeroWhatsapp(dados.numero || dados.numeroPareado)}
            </span>
          </p>
        )}
        <p className="text-xs text-emerald-800/80 font-semibold leading-snug">
          Os grupos marcados na seção abaixo estão sendo lidos em modo somente leitura: o
          monitor não envia, não responde e não apaga nada.
        </p>
        <button
          type="button"
          onClick={() => carregar()}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-emerald-200 text-emerald-700 text-[11px] font-black uppercase tracking-wide active:scale-[0.98] transition-all"
        >
          <RefreshCw size={13} /> Verificar de novo
        </button>
      </div>
    );
  }

  // Acessível, mas desconectado: conectar por aqui.
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
        <p className="text-xs text-amber-800 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={14} className="shrink-0 mt-px" />
          {textoIndicadorConexao(dados)}
        </p>
      </div>
      <p className="text-sm text-slate-600 leading-snug">
        O servidor do Monitoramento está no ar. Conecte o WhatsApp como{" "}
        <strong>aparelho conectado</strong> (igual ao WhatsApp Web), escaneando o QR Code com o
        seu celular — em modo <strong>somente leitura</strong>: o monitor não envia, não
        responde e não apaga nada.
      </p>
      {!qr && falta > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-center" role="timer" aria-label="Tempo para reconectar">
          <p className="text-[40px] leading-none font-bold text-slate-900 tabular-nums">{falta}</p>
          <p className="text-[15px] text-slate-700 mt-2">Aguarde para conectar de novo. O WhatsApp precisa desse tempo para soltar o número.</p>
        </div>
      )}
      {!qr && (
        <button
          type="button"
          onClick={gerarQr}
          disabled={gerandoQr || falta > 0}
          className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          <QrCode size={16} /> {gerandoQr ? "Gerando o QR Code…" : "Conectar WhatsApp — mostrar QR Code"}
        </button>
      )}
      {erroQr && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3">
          <p className="text-xs text-red-700 font-bold leading-snug">{erroQr}</p>
        </div>
      )}
      {qr && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-center">
          {qr.base64 ? (
            <img
              src={qr.base64}
              alt="QR Code para conectar o WhatsApp do Monitoramento"
              className="mx-auto w-56 h-56 max-w-full rounded-xl border border-slate-100"
            />
          ) : (
            <p className="text-sm font-bold text-slate-600">
              A Evolution não devolveu a imagem do QR — use o código de pareamento abaixo.
            </p>
          )}
          {qr.pairingCode && (
            <p className="text-sm text-slate-600">
              Código de pareamento:{" "}
              <span className="font-black text-slate-900 tracking-widest">{qr.pairingCode}</span>
            </p>
          )}
          <div className="text-left space-y-1.5">
            {[
              "No seu WhatsApp: Aparelhos conectados → Conectar um aparelho.",
              "Escaneie o QR Code acima (ou digite o código de pareamento). Só você confirma — ninguém conecta por você.",
              "Conectou, esta tela vira “Conectado” sozinha e os grupos aparecem na seção abaixo.",
            ].map((texto, i) => (
              <p key={texto} className="text-xs text-slate-500 font-medium leading-snug flex gap-2">
                <span className="w-5 h-5 rounded-full bg-primary-main text-primary-contrast text-[11px] font-black flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                {texto}
              </p>
            ))}
          </div>
          <p className="text-[11px] text-amber-600 font-bold">
            O QR Code vale por pouco tempo — se vencer, gere outro.
          </p>
          <button
            type="button"
            onClick={gerarQr}
            disabled={gerandoQr}
            className="w-full py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all disabled:opacity-60"
          >
            {gerandoQr ? "Gerando…" : "Gerar outro QR Code"}
          </button>
        </div>
      )}
      <p className="text-[11px] text-slate-400 font-semibold flex items-center gap-1.5">
        <Smartphone size={12} /> Estado conferido no servidor agora há pouco — nada aqui é
        simulação.
      </p>
    </div>
  );
}

// ── Grupos reais + seleção ──────────────────────────────────

interface GrupoReal {
  jid: string;
  nome: string;
  participantes?: number;
  selecionado: boolean;
  empreendimento: string;
}

// AJUSTE 22/12/2026 (pedido do Rafael): grupo que a Evolution devolve
// sem nome aparece como "Grupo sem nome" + os dígitos finais do JID,
// pra ele conseguir identificar no WhatsApp dele — nunca a etiqueta
// crua "(grupo sem nome)" sozinha. Esses grupos vão pro fim da lista.
function grupoSemNome(g: GrupoReal): boolean {
  const n = (g.nome || "").trim();
  return n === "" || n.toLowerCase() === "(grupo sem nome)";
}

function finaisDoJid(jid: string): string {
  const digitos = (jid || "").split("@")[0].replace(/\D/g, "");
  return digitos.slice(-4) || "????";
}

function nomeExibicaoGrupo(g: GrupoReal): string {
  return grupoSemNome(g) ? `Grupo sem nome · final ${finaisDoJid(g.jid)}` : g.nome;
}

// Barra de seção recolhível da lista de grupos (rodada
// 24/12/2026): cabeçalho com nome + contagem e chevron; tocar no
// cabeçalho expande/recolhe o corpo. A dos Selecionados vem em
// verde (destaque), a dos Não selecionados em cinza.
function BarraSecaoGrupos({
  titulo,
  total,
  aberta,
  aoAlternar,
  destaque = false,
  children,
}: {
  titulo: string;
  total: number;
  aberta: boolean;
  aoAlternar: () => void;
  destaque?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={aoAlternar}
        aria-expanded={aberta}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all ${
          destaque
            ? "bg-emerald-100/70 border-emerald-200 text-emerald-900"
            : "bg-slate-100 border-slate-200 text-slate-600"
        }`}
      >
        <span>
          {titulo} ({total})
        </span>
        <ChevronDown
          size={18}
          className={`shrink-0 transition-transform ${aberta ? "" : "-rotate-90"}`}
        />
      </button>
      {aberta && <div className="space-y-3 pt-3">{children}</div>}
    </div>
  );
}

export function GruposWhatsappLive({
  opcoesEmpreendimento,
}: {
  opcoesEmpreendimento: string[];
  // As antigas "intenções" locais NÃO pré-marcam mais nada
  // (23/12/2026) e a prop saiu na rodada de consolidação: este
  // componente é o ÚNICO editor da seleção de grupos — a lista
  // abre com a seleção que ELE salvou, e só.
}) {
  const [estado, setEstado] = useState<"carregando" | "ok" | "indisponivel">("carregando");
  const [mensagem, setMensagem] = useState("");
  const [grupos, setGrupos] = useState<GrupoReal[]>([]);
  // Lista vinda do CACHE do servidor (WhatsApp desconectado): a
  // tela mostra as caixinhas e o Salvar do mesmo jeito, com o
  // aviso discreto da última sincronização.
  const [fonteCache, setFonteCache] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [retornoSalvar, setRetornoSalvar] = useState("");
  // Busca por nome no topo da lista (ele participa de muitos grupos).
  const [busca, setBusca] = useState("");
  // Barrinhas das duas seções (rodada 24/12/2026): as duas abrem
  // abertas; ele fecha a dos Selecionados quando termina de escolher.
  const [selAberto, setSelAberto] = useState(true);
  const [naoSelAberto, setNaoSelAberto] = useState(true);

  const carregar = useCallback(async () => {
    setEstado("carregando");
    try {
      const r = await authFetch("/api/monitoramento/grupos");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!j?.configurada || !j?.acessivel) {
        setMensagem(
          j?.mensagem ||
            "A lista real de grupos aparece quando o servidor do Monitoramento estiver ligado e acessível."
        );
        setEstado("indisponivel");
        return;
      }
      setGrupos(Array.isArray(j.grupos) ? j.grupos : []);
      setFonteCache(
        j?.fonte === "cache"
          ? typeof j?.sincronizadoEm === "string" && j.sincronizadoEm
            ? j.sincronizadoEm
            : ""
          : null
      );
      setEstado("ok");
    } catch {
      setMensagem(
        "Não foi possível consultar os grupos agora (sem conexão com o servidor do Rumo?)."
      );
      setEstado("indisponivel");
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const salvar = async () => {
    setSalvando(true);
    setRetornoSalvar("");
    try {
      const selecionados = grupos.filter((g) => g.selecionado);
      const nomes: Record<string, string> = {};
      grupos.forEach((g) => {
        nomes[g.jid] = g.nome;
      });
      const r = await authFetch("/api/monitoramento/grupos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          grupos: selecionados.map((g) => ({
            jid: g.jid,
            empreendimento: g.empreendimento || undefined,
          })),
          todos: grupos.map((g) => g.jid),
          nomes,
          // Lista de nomes que o motor usa pra identificar o
          // empreendimento NA MENSAGEM dos grupos "vários
          // empreendimentos" (grupo multi, 22/12/2026).
          empreendimentosConhecidos: opcoesEmpreendimento,
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setRetornoSalvar(j?.mensagem || "Seleção salva.");
    } catch (e: any) {
      setRetornoSalvar(`Não foi possível salvar agora (${e?.message || "sem conexão"}). Tente de novo.`);
    }
    setSalvando(false);
  };

  if (estado === "carregando") {
    return (
      <p className="text-sm font-semibold text-slate-400">Carregando os grupos da conta…</p>
    );
  }

  if (estado === "indisponivel") {
    // ACRÉSCIMO 3 (22/12/2026): antes de conectar, a seção mostra UMA
    // carta simples — nada de cartas de intenção, toggles ou salvar.
    return (
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
        <p className="text-sm text-slate-700 font-bold leading-snug flex items-start gap-1.5">
          <WifiOff size={15} className="shrink-0 mt-0.5" />
          Conecte o WhatsApp para ver os grupos da conta
        </p>
        {mensagem && (
          <p className="text-xs text-slate-500 font-medium leading-snug">{mensagem}</p>
        )}
        <button
          type="button"
          onClick={() =>
            document
              .getElementById("mon-conexao")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
          className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2"
        >
          <QrCode size={16} /> Conectar o WhatsApp
        </button>
      </div>
    );
  }

  const totalSel = grupos.filter((g) => g.selecionado).length;

  // Ordem de exibição: com nome (A–Z) primeiro; sem nome, no fim.
  const gruposOrdenados = [...grupos].sort((a, b) => {
    const sa = grupoSemNome(a) ? 1 : 0;
    const sb = grupoSemNome(b) ? 1 : 0;
    if (sa !== sb) return sa - sb;
    return nomeExibicaoGrupo(a).localeCompare(nomeExibicaoGrupo(b), "pt-BR");
  });
  const termoBusca = busca.trim().toLowerCase();
  const gruposVisiveis = termoBusca
    ? gruposOrdenados.filter(
        (g) =>
          nomeExibicaoGrupo(g).toLowerCase().includes(termoBusca) ||
          (g.nome || "").toLowerCase().includes(termoBusca)
      )
    : gruposOrdenados;

  // RODADA 24/12/2026 (desenho do Rafael): a lista se organiza em
  // DUAS seções recolhíveis — Selecionados no topo, Não selecionados
  // embaixo. Marcar o checkbox move o grupo de seção NA HORA (é só
  // o filtro abaixo sobre o mesmo estado `grupos`); desmarcar, ele
  // desce de volta. A busca filtra os itens visíveis das DUAS
  // seções. Nada muda no salvamento: é a mesma seleção de sempre.
  const visiveisSel = gruposVisiveis.filter((g) => g.selecionado);
  const visiveisNaoSel = gruposVisiveis.filter((g) => !g.selecionado);
  const totalNaoSel = grupos.length - totalSel;

  // Cartão de UM grupo (nome, selo, checkbox e vínculo com o
  // empreendimento) — o MESMO cartão serve às duas seções da
  // rodada 24/12/2026; quem muda é a lista que o chama.
  const cartaoGrupo = (g: GrupoReal) => (
    <div
      key={g.jid}
      className={`rounded-xl border p-3 space-y-2.5 ${
        g.selecionado ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-800 break-words">
            {nomeExibicaoGrupo(g)}
          </p>
          {typeof g.participantes === "number" && (
            <p className="text-[11px] text-slate-500 font-semibold">
              {g.participantes} participantes
            </p>
          )}
          {grupoSemNome(g) && (
            <p className="text-[11px] text-slate-500 font-semibold">
              A Evolution não devolveu o nome deste grupo — o ID dele termina em{" "}
              {finaisDoJid(g.jid)}; confira no seu WhatsApp.
            </p>
          )}
        </div>
        <span
          className={`text-[11px] font-black uppercase tracking-wide border rounded-full px-2 py-0.5 shrink-0 ${
            g.selecionado
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-slate-50 text-slate-500 border-slate-200"
          }`}
        >
          {g.selecionado ? "Monitorando" : "Não monitorado"}
        </span>
      </div>
      <label className="flex items-center gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={g.selecionado}
          onChange={(e) =>
            setGrupos((lista) =>
              lista.map((x) =>
                x.jid === g.jid ? { ...x, selecionado: e.target.checked } : x
              )
            )
          }
          className="w-5 h-5 accent-emerald-600 shrink-0"
        />
        <span className="text-xs font-bold text-slate-600">
          Monitorar este grupo (somente leitura)
        </span>
      </label>
      {g.selecionado && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-500 shrink-0">Empreendimento:</span>
          <select
            value={g.empreendimento}
            onChange={(e) =>
              setGrupos((lista) =>
                lista.map((x) =>
                  x.jid === g.jid ? { ...x, empreendimento: e.target.value } : x
                )
              )
            }
            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold bg-white"
          >
            <option value="">A definir</option>
            <option value={VINCULO_MULTI}>
              Vários empreendimentos (identificar na mensagem)
            </option>
            {opcoesEmpreendimento.map((nome) => (
              <option key={nome} value={nome}>
                {nome}
              </option>
            ))}
            {g.empreendimento &&
              g.empreendimento !== VINCULO_MULTI &&
              !opcoesEmpreendimento.includes(g.empreendimento) && (
                <option value={g.empreendimento}>{g.empreendimento}</option>
              )}
          </select>
        </div>
      )}
      {g.selecionado && g.empreendimento === VINCULO_MULTI && (
        <p className="text-[11px] text-slate-500 font-medium leading-snug">
          Grupo geral: a marcação só entra se a mensagem disser o
          empreendimento (nome ou abreviação). Sem o nome, ela cai
          na área de revisão — nada é marcado.
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 p-3 space-y-1">
        <p className="text-xs text-emerald-800 font-bold leading-snug flex items-start gap-1.5">
          <CheckCircle2 size={14} className="shrink-0 mt-px" />
          Marque os grupos que o Monitoramento deve acompanhar e vincule
          cada um ao empreendimento. Nada vem marcado sozinho: a lista abre
          com a seleção que você salvou.
        </p>
        {fonteCache !== null && (
          <p className="text-xs text-emerald-700 font-medium leading-snug">
            WhatsApp desconectado agora — esta é a lista da última sincronização
            {fonteCache
              ? ` (${new Date(fonteCache).toLocaleString("pt-BR", {
                  timeZone: "America/Santarem",
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                  minute: "2-digit",
                })})`
              : ""}
            . Pode marcar e salvar normalmente: a seleção vale do mesmo jeito.
          </p>
        )}
      </div>
      {grupos.length > 0 && (
        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar grupo pelo nome"
            aria-label="Buscar grupo pelo nome"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold bg-white"
          />
        </div>
      )}
      {grupos.length === 0 && (
        <p className="text-sm text-slate-400 font-semibold">
          Nenhum grupo encontrado — a conta conectada não participa de nenhum grupo.
        </p>
      )}
      {grupos.length > 0 && gruposVisiveis.length === 0 && (
        <p className="text-sm text-slate-400 font-semibold">
          Nenhum grupo encontrado para essa busca.
        </p>
      )}
      {gruposVisiveis.length > 0 && (
        <>
          <BarraSecaoGrupos
            titulo="Selecionados"
            total={totalSel}
            aberta={selAberto}
            aoAlternar={() => setSelAberto((v) => !v)}
            destaque
          >
            {visiveisSel.length > 0 ? (
              visiveisSel.map(cartaoGrupo)
            ) : (
              <p className="text-sm text-slate-400 font-semibold">
                {termoBusca
                  ? "Nenhum grupo selecionado aparece nesta busca."
                  : "Nenhum grupo selecionado ainda — marque um grupo abaixo e ele sobe pra cá."}
              </p>
            )}
          </BarraSecaoGrupos>
          <BarraSecaoGrupos
            titulo="Não selecionados"
            total={totalNaoSel}
            aberta={naoSelAberto}
            aoAlternar={() => setNaoSelAberto((v) => !v)}
          >
            {visiveisNaoSel.length > 0 ? (
              visiveisNaoSel.map(cartaoGrupo)
            ) : (
              <p className="text-sm text-slate-400 font-semibold">
                {termoBusca
                  ? "Nenhum grupo não selecionado aparece nesta busca."
                  : "Todos os grupos estão selecionados."}
              </p>
            )}
          </BarraSecaoGrupos>
        </>
      )}
      {grupos.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={salvar}
            disabled={salvando}
            className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Save size={16} />{" "}
            {salvando ? "Salvando…" : `Salvar seleção (${totalSel} grupo${totalSel === 1 ? "" : "s"})`}
          </button>
          {retornoSalvar && (
            <p className="text-xs font-bold text-slate-600 leading-snug">{retornoSalvar}</p>
          )}
          <p className="text-[11px] text-slate-400 font-semibold leading-snug">
            Depois de salvar, o Monitoramento lê SOMENTE os grupos marcados — mensagem de grupo
            fora da seleção é ignorada.
          </p>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// REVISÃO AO VIVO (22/12/2026) — mensagens de grupos MULTI com lote e
// SEM empreendimento identificado (ou nome ambíguo). Nada foi marcado
// por elas: a lista é a área de revisão pra classificação manual.
// ─────────────────────────────────────────────────────────────────────────────

interface ItemRevisaoLive {
  id: string;
  grupoJid: string;
  remetenteNome?: string | null;
  texto: string;
  dataHora: string;
  motivo:
    | "sem_empreendimento_identificado"
    | "empreendimento_ambiguo"
    | "quadra_ambigua"
    | "mensagem_apagada";
  candidatos?: string[];
}

export function RevisaoLive() {
  const [itens, setItens] = useState<ItemRevisaoLive[] | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      const r = await authFetch("/api/monitoramento/revisao");
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setItens(Array.isArray(j?.itens) ? j.itens : []);
      setErro("");
    } catch (e: any) {
      setErro(e?.message || "sem conexão");
      setItens(null);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) {
    return (
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
        <p className="text-xs text-slate-500 font-medium leading-snug">
          Não foi possível carregar a revisão agora ({erro}).
        </p>
        <button
          type="button"
          onClick={carregar}
          className="text-xs font-black uppercase tracking-wide text-emerald-700 flex items-center gap-1.5"
        >
          <RefreshCw size={13} /> Tentar de novo
        </button>
      </div>
    );
  }
  if (itens === null) {
    return (
      <p className="text-sm font-semibold text-slate-400 flex items-center gap-2">
        <Loader2 size={15} className="animate-spin" /> Carregando a revisão…
      </p>
    );
  }
  if (itens.length === 0) {
    return (
      <p className="text-sm text-slate-400 font-semibold leading-snug">
        Nenhuma mensagem aguardando classificação. Quando uma marcação de
        grupo de vários empreendimentos chegar sem o nome do
        empreendimento, ela aparece aqui — sem marcar nada.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {itens.map((item) => (
        <div key={item.id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-black uppercase tracking-wide text-amber-700 flex items-center gap-1.5">
              <ClipboardList size={13} />
              {item.motivo === "empreendimento_ambiguo"
                ? "Empreendimento ambíguo"
                : item.motivo === "quadra_ambigua"
                  ? "Quadra ambígua — lote em mais de uma quadra"
                  : item.motivo === "mensagem_apagada"
                    ? "Marcação desfeita — mensagem apagada"
                    : "Sem empreendimento identificado"}
            </p>
            <span className="text-[11px] font-bold text-slate-400 shrink-0">
              {new Date(item.dataHora).toLocaleString("pt-BR", {
                day: "2-digit",
                month: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>
          <p className="text-sm text-slate-700 font-medium leading-snug break-words">
            “{item.texto}”
          </p>
          <p className="text-[11px] text-slate-500 font-semibold leading-snug">
            {item.remetenteNome || "Remetente não identificado"} · grupo final{" "}
            {item.grupoJid.replace("@g.us", "").slice(-4)}
            {item.candidatos && item.candidatos.length > 0
              ? ` · pode ser: ${item.candidatos.join(" ou ")}`
              : ""}
          </p>
        </div>
      ))}
      <button
        type="button"
        onClick={carregar}
        className="text-xs font-black uppercase tracking-wide text-emerald-700 flex items-center gap-1.5"
      >
        <RefreshCw size={13} /> Atualizar
      </button>
    </div>
  );
}
