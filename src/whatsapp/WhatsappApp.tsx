// ════════════════════════════════════════════════════════════════
// ABA WHATSAPP — seção dedicada do aplicativo (22/12/2026).
//
// Visual: o WhatsApp MESMO (Web/app) — lista de conversas com
// busca, foto/iniciais, última mensagem com ✓✓, horário e selo de
// não-lidas; conversa com o fundo clássico (#efeae2 + rabiscos),
// bolhas #d9fdd3 (minhas, com cauda) e brancas (deles), nome
// colorido do remetente no grupo, divisores de dia, cabeçalho com
// foto/nome/participantes e barra de digitação igual à do app.
//
// Mecanismos de GRUPO copiados do CRM Rafa Arts (só o mecanismo —
// o desenho é o do WhatsApp): grupos da instância com foto e nº de
// participantes, abrir e ler a conversa, responder, CITAR
// (responder), EDITAR mensagem minha, APAGAR PARA TODOS (a linha
// vira "mensagem apagada", nunca some), conexão com QR + status +
// desconectar.
//
// A diferença do Rafael (camada de aceite): grupo só aparece
// depois que o ADMIN aceita, e cada usuário só vê as conversas
// que o admin aceitou pra ele. A trava é do SERVIDOR (rotas
// /api/whatsapp/*) — esta tela só reflete. Aceites e liberações
// por usuário moram em Configurações → Usuários (decisão do
// Rafael em 22/12/2026 à noite — a aba NÃO tem painel próprio).
//
// A instância é a `monitoramento` da Evolution (8081) — a mesma
// que o Monitor usa; a seção Conexão do Monitor NÃO é tocada.
// ════════════════════════════════════════════════════════════════
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  ChevronDown,
  Download,
  Eye,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Mic,
  Pause,
  Pencil,
  Play,
  QrCode,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Tag,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { ConexaoWhatsappLive } from "../monitoramento/ConexaoWhatsapp";
import { authFetch } from "../lib/authFetch";
import {
  expandirLista,
  expandirSelecao,
  mesclarItens,
  rotuloPrevia,
  type ItemEtiqueta,
} from "./etiqueta";
import {
  carregarMapaLotes,
  carregarNomesEmpreendimentos,
  type MapaLotesEmpreendimento,
} from "./lotesCadastro";

// FRENTE 3 (rodada recibo 22/12/2026): "é celular" pela MESMA
// fronteira das classes max-md/md do Tailwind (768px) — o
// portal e a trava de rolagem só valem onde a conversa é tela
// cheia (abaixo de md).
function useEhMobile() {
  const [ehMobile, setEhMobile] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 767.98px)").matches
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function")
      return;
    const mq = window.matchMedia("(max-width: 767.98px)");
    const aoMudar = () => setEhMobile(mq.matches);
    aoMudar();
    if (typeof mq.addEventListener === "function")
      mq.addEventListener("change", aoMudar);
    else mq.addListener(aoMudar);
    return () => {
      if (typeof mq.removeEventListener === "function")
        mq.removeEventListener("change", aoMudar);
      else mq.removeListener(aoMudar);
    };
  }, []);
  return ehMobile;
}

// ── Tipos (espelho das rotas /api/whatsapp/*) ──────────────────
interface UltimaMsg {
  texto: string;
  tipoMidia: string;
  em: string;
  deMim: boolean;
}
interface ConversaItem {
  tipo: "grupo" | "cliente";
  jid: string;
  nome: string;
  fotoUrl?: string | null;
  participantes?: number;
  vinculo?: string;
  possoResponder: boolean;
  ultima?: UltimaMsg;
  em?: string;
  totalMensagens: number;
  naoLidas: number;
}
interface ConexaoInfo {
  configurada: boolean;
  conectado: boolean;
  estado: string;
  numero?: string | null;
}
interface ListaResp {
  ok: boolean;
  eu: { id: string; nome: string; isAdmin: boolean };
  conexao: ConexaoInfo;
  grupos: ConversaItem[];
  clientes: ConversaItem[];
  pendentesAceite: Array<{ jid: string; nome: string }>;
}
interface MensagemItem {
  id: string;
  autor?: string;
  texto: string;
  tipoMidia: string;
  em: string;
  deMim: boolean;
  citadaId?: string;
  citada?: { id: string; autor?: string; texto: string };
  editada?: boolean;
  /** Transcrição do áudio já gravada no servidor (Frente 4). */
  transcricao?: string;
  /** Nome do arquivo de um documento (Frente 4). */
  nomeArquivo?: string;
}
interface ConversaResp {
  ok: boolean;
  jid: string;
  tipo: "grupo" | "cliente";
  nome: string;
  fotoUrl?: string | null;
  participantes?: number;
  vinculo?: string;
  possoResponder: boolean;
  conectado: boolean;
  mensagens: MensagemItem[];
}


// ── Utilidades ─────────────────────────────────────────────────
// AUTENTICAÇÃO (correção de 22/12/2026 à noite): esta aba usava um
// authHeaders próprio que lia o token da chave "localUsersAuthToken"
// — chave que NENHUM código do app grava (o login grava em
// "rumo_auth_token"). Resultado: as chamadas /api/whatsapp/* saíam
// SEM o cabeçalho Authorization, o servidor respondia 401 "Não
// autenticado.", a lista nunca carregava e o selo ficava preso em
// "Verificando…". Agora TODAS as chamadas usam o authFetch do app
// (src/lib/authFetch), o mesmo do restante do sistema.

const CORES_AVATAR = [
  "#00a884",
  "#008069",
  "#25d366",
  "#128c7e",
  "#53bdeb",
  "#e91e63",
  "#9c27b0",
  "#ff9800",
  "#795548",
  "#607d8b",
];
const CORES_NOME = [
  "#e91e63",
  "#9c27b0",
  "#3f51b5",
  "#009688",
  "#ff5722",
  "#795548",
  "#607d8b",
  "#f44336",
  "#673ab7",
  "#2196f3",
  "#4caf50",
  "#ff9800",
  "#00acc1",
  "#7cb342",
];
function hashTexto(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}
function iniciais(nome: string): string {
  const partes = nome.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
  if (partes.length === 0 || !partes[0]) return "?";
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

function mesmoDia(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
function horaCurta(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
function rotuloLista(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const hoje = new Date();
  if (mesmoDia(d, hoje)) return horaCurta(iso);
  const ontem = new Date(hoje);
  ontem.setDate(hoje.getDate() - 1);
  if (mesmoDia(d, ontem)) return "Ontem";
  const diffDias = (hoje.getTime() - d.getTime()) / 86400000;
  if (diffDias < 7) {
    return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  }
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  });
}
function rotuloDia(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const hoje = new Date();
  if (mesmoDia(d, hoje)) return "HOJE";
  const ontem = new Date(hoje);
  ontem.setDate(hoje.getDate() - 1);
  if (mesmoDia(d, ontem)) return "ONTEM";
  return d
    .toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" })
    .toUpperCase();
}

const ROTULO_MIDIA: Record<string, string> = {
  imagem: "Foto",
  audio: "Áudio",
  documento: "Documento",
  apagada: "Mensagem apagada",
};
function previaTexto(u?: UltimaMsg): string {
  if (!u) return "Sem mensagens ainda";
  if (u.tipoMidia === "apagada") return "Mensagem apagada";
  if (u.tipoMidia && u.tipoMidia !== "texto" && ROTULO_MIDIA[u.tipoMidia]) {
    return u.texto
      ? `${ROTULO_MIDIA[u.tipoMidia]} · ${u.texto}`
      : ROTULO_MIDIA[u.tipoMidia];
  }
  return u.texto || "";
}
function IconeMidia({ tipo, size = 14 }: { tipo: string; size?: number }) {
  if (tipo === "imagem") return <ImageIcon size={size} />;
  if (tipo === "audio") return <Mic size={size} />;
  if (tipo === "documento") return <FileText size={size} />;
  if (tipo === "apagada") return <Ban size={size} />;
  return null;
}

// Fundo clássico da conversa: #efeae2 com os rabiscos do WhatsApp
// (desenho sutil em SVG, igual ao padrão do app).
const FUNDO_CONVERSA: React.CSSProperties = {
  backgroundColor: "#efeae2",
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cg fill='none' stroke='%23d5cec2' stroke-width='1.4' opacity='0.55'%3E%3Ccircle cx='18' cy='20' r='7'/%3E%3Cpath d='M52 12l4 8 8 1-6 6 2 9-8-5-8 5 2-9-6-6 8-1z'/%3E%3Cpath d='M92 34c5-4 12 1 9 7-2 4-9 8-9 8s-7-4-9-8c-3-6 4-11 9-7z'/%3E%3Crect x='14' y='58' width='14' height='10' rx='2'/%3E%3Cpath d='M62 62h22M62 70h16'/%3E%3Cpath d='M100 66l8 12H92z'/%3E%3Ccircle cx='30' cy='98' r='4'/%3E%3Cpath d='M70 96c6-6 14-6 20 0M74 104c4-4 8-4 12 0'/%3E%3C/g%3E%3C/svg%3E")`,
};

// ── Avatar (foto ou iniciais coloridas) ────────────────────────
function Avatar({
  nome,
  fotoUrl,
  size = 48,
  grupo = false,
}: {
  nome: string;
  fotoUrl?: string | null;
  size?: number;
  grupo?: boolean;
}) {
  const [erroFoto, setErroFoto] = useState(false);
  const cor = CORES_AVATAR[hashTexto(nome) % CORES_AVATAR.length];
  if (fotoUrl && !erroFoto) {
    return (
      <img
        src={fotoUrl}
        alt={nome}
        onError={() => setErroFoto(true)}
        className="rounded-full object-cover shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full shrink-0 flex items-center justify-center text-white font-semibold select-none"
      style={{
        width: size,
        height: size,
        backgroundColor: cor,
        fontSize: Math.max(12, size * 0.36),
      }}
      aria-label={nome}
    >
      {grupo ? <Users size={size * 0.5} /> : iniciais(nome)}
    </div>
  );
}

// ── MÍDIA DAS CONVERSAS (Frente 4, rodada Monitoramento completo
// 23/12/2026 — mecanismo copiado do CRM Rafa Arts, no desenho do
// WhatsApp): imagem APARECE na bolha, áudio TOCA no player e é
// TRANSCRITO (Groq, texto junto da bolha), documento ABRE DENTRO
// do sistema (PDF com prévia da 1ª página e visualizador embutido;
// baixar continua possível, mas não é obrigatório).
// Os bytes vêm da API do Rumo (/api/whatsapp/midia) com um token
// curto pedido por mensagem (POST /api/whatsapp/midia-token, com
// as travas da conversa no servidor) — as tags de mídia não
// mandam o login, por isso o token na URL.
export interface MidiaAberta {
  url: string;
  nome: string;
  tipo: "imagem" | "video" | "audio" | "documento" | "pdf";
}

const cacheUrlMidia = new Map<string, Promise<string>>();

function pedirUrlMidia(jid: string, mensagemId: string): Promise<string> {
  const chave = `${jid}:${mensagemId}`;
  if (!cacheUrlMidia.has(chave)) {
    cacheUrlMidia.set(
      chave,
      (async () => {
        const r = await authFetch("/api/whatsapp/midia-token", {
          method: "POST",
          body: JSON.stringify({ jid, mensagemId }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j?.url) {
          throw new Error(j?.error || `HTTP ${r.status}`);
        }
        return String(j.url);
      })().catch((e) => {
        cacheUrlMidia.delete(chave);
        throw e;
      })
    );
  }
  return cacheUrlMidia.get(chave)!;
}

function useMidiaUrl(jid: string | null, mensagemId: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    setUrl(null);
    setErro(false);
    if (!jid || !mensagemId) return;
    pedirUrlMidia(jid, mensagemId)
      .then((u) => {
        if (vivo) setUrl(u);
      })
      .catch(() => {
        if (vivo) setErro(true);
      });
    return () => {
      vivo = false;
    };
  }, [jid, mensagemId]);
  return { url, erro };
}

// Prévia da 1ª página do PDF dentro da bolha (receita do CRM:
// pdfjs sob demanda, só quando a bolha aparece na tela, com cache
// — não baixa o arquivo inteiro de novo a cada rolagem).
const cachePreviaPdf = new Map<string, string>();

function PreviaPdf({
  url,
  nome,
  onAbrir,
}: {
  url: string;
  nome: string;
  onAbrir: () => void;
}) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const [img, setImg] = useState<string | null>(
    () => cachePreviaPdf.get(url) || null
  );
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    if (img || falhou) return;
    const el = caixaRef.current;
    if (!el) return;
    let cancelado = false;
    const gerar = async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist");
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = (
            await import("pdfjs-dist/build/pdf.worker.min.js?url")
          ).default;
        }
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const dados = new Uint8Array(await resp.arrayBuffer());
        const doc = await pdfjs.getDocument({ data: dados }).promise;
        const pagina = await doc.getPage(1);
        const base = pagina.getViewport({ scale: 1 });
        const escala = (320 / base.width) * Math.min(window.devicePixelRatio || 1, 2);
        const vp = pagina.getViewport({ scale: escala });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        await pagina.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
        const imgGerada = canvas.toDataURL("image/jpeg", 0.82);
        try {
          doc.destroy();
        } catch {
          /* sem problema */
        }
        if (cachePreviaPdf.size > 40) {
          cachePreviaPdf.delete(cachePreviaPdf.keys().next().value as string);
        }
        cachePreviaPdf.set(url, imgGerada);
        if (!cancelado) setImg(imgGerada);
      } catch {
        if (!cancelado) setFalhou(true);
      }
    };
    if (typeof IntersectionObserver === "undefined") {
      void gerar();
      return () => {
        cancelado = true;
      };
    }
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          obs.disconnect();
          void gerar();
        }
      },
      { rootMargin: "200px" }
    );
    obs.observe(el);
    return () => {
      cancelado = true;
      obs.disconnect();
    };
  }, [url, img, falhou]);
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="block text-left w-[240px] max-w-full"
      title="Toque para ver o PDF"
    >
      <div
        ref={caixaRef}
        className="relative overflow-hidden rounded-lg bg-[#f0f2f5] border border-black/5 min-h-[110px] max-h-56 flex items-start justify-center"
      >
        {img ? (
          <img src={img} alt={nome} className="w-full h-auto" decoding="async" />
        ) : (
          <div className="h-[130px] w-full flex flex-col items-center justify-center gap-1.5 text-[#8696a0]">
            {falhou ? <FileText size={28} /> : <Loader2 size={20} className="animate-spin" />}
            <span className="text-[10.5px] font-medium">
              {falhou ? "Sem prévia" : "Carregando prévia…"}
            </span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5 pt-1 px-0.5">
        <FileText size={14} style={{ color: "#ea0038" }} className="shrink-0" />
        <span className="flex-1 min-w-0 text-[12.5px] font-medium truncate">
          {nome}
        </span>
        <span
          className="text-[10px] font-semibold uppercase shrink-0"
          style={{ color: "#00a884" }}
        >
          Ver PDF
        </span>
      </div>
    </button>
  );
}

// Visualizador de arquivo DENTRO do sistema (o PDF abre aqui, sem
// precisar baixar — o botão de baixar fica no cabeçalho dele).
function VisualizadorMidia({
  dados,
  onFechar,
}: {
  dados: MidiaAberta;
  onFechar: () => void;
}) {
  const baixarUrl = `${dados.url}${dados.url.includes("?") ? "&" : "?"}baixar=1`;
  return (
    <div className="fixed inset-0 z-[90] flex flex-col" style={{ backgroundColor: "rgba(11,20,26,0.94)" }}>
      <div
        className="flex items-center gap-2 px-3 py-2.5 shrink-0"
        style={{ backgroundColor: "#1f2c34", color: "#e9edef" }}
      >
        <FileText size={18} className="shrink-0" />
        <span className="flex-1 min-w-0 text-[14px] font-medium truncate">
          {dados.nome}
        </span>
        <a
          href={baixarUrl}
          download={dados.nome}
          className="rounded-full p-2 hover:bg-white/10 shrink-0"
          title="Baixar o arquivo"
          aria-label="Baixar o arquivo"
        >
          <Download size={19} />
        </a>
        <button
          type="button"
          onClick={onFechar}
          className="rounded-full p-2 hover:bg-white/10 shrink-0"
          aria-label="Fechar"
        >
          <X size={20} />
        </button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4">
        {dados.tipo === "pdf" ? (
          <iframe
            src={dados.url}
            title={dados.nome}
            className="w-full h-full rounded bg-white"
          />
        ) : dados.tipo === "imagem" ? (
          <img
            src={dados.url}
            alt={dados.nome}
            className="max-w-full max-h-full object-contain rounded"
          />
        ) : dados.tipo === "video" ? (
          <video src={dados.url} controls autoPlay className="max-w-full max-h-full rounded bg-black" />
        ) : dados.tipo === "audio" ? (
          <audio src={dados.url} controls autoPlay className="w-full max-w-md" />
        ) : (
          <div className="text-center" style={{ color: "#e9edef" }}>
            <FileText size={44} className="mx-auto mb-3 opacity-70" />
            <p className="text-[14px] mb-4">
              Este arquivo não tem visualização dentro do sistema.
            </p>
            <a
              href={baixarUrl}
              download={dados.nome}
              className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-white text-[14px] font-semibold"
              style={{ backgroundColor: "#00a884" }}
            >
              <Download size={17} /> Baixar o arquivo
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function fmtTempoAudio(seg: number): string {
  if (!Number.isFinite(seg) || seg < 0) return "0:00";
  const m = Math.floor(seg / 60);
  const s = Math.floor(seg % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

// Player de áudio da bolha + transcrição junto (igual ao CRM: o
// texto aparece embaixo do player; sem transcrição, o botão pede
// pro servidor transcrever e gravar junto da mensagem).
function BolhaAudio({
  jid,
  msg,
  minha,
  onPedirTranscricao,
}: {
  jid: string;
  msg: MensagemItem;
  minha: boolean;
  onPedirTranscricao?: (msg: MensagemItem) => Promise<string>;
}) {
  const { url, erro } = useMidiaUrl(jid, msg.id);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tocando, setTocando] = useState(false);
  const [atual, setAtual] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [transcricaoLocal, setTranscricaoLocal] = useState<string | null>(null);
  const [transcrevendo, setTranscrevendo] = useState(false);
  const [erroTranscricao, setErroTranscricao] = useState("");
  const transcricao = transcricaoLocal ?? msg.transcricao ?? "";
  const progresso = duracao > 0 ? Math.min(100, (atual / duracao) * 100) : 0;

  const alternar = () => {
    const el = audioRef.current;
    if (!el) return;
    if (tocando) el.pause();
    else void el.play().catch(() => {});
  };

  const pedirTranscricao = async () => {
    if (!onPedirTranscricao || transcrevendo) return;
    setTranscrevendo(true);
    setErroTranscricao("");
    try {
      const texto = await onPedirTranscricao(msg);
      setTranscricaoLocal(texto);
    } catch (e: any) {
      setErroTranscricao(e?.message || "Não consegui transcrever agora.");
    } finally {
      setTranscrevendo(false);
    }
  };

  return (
    <div className="min-w-[210px] max-w-[280px] pb-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={alternar}
          disabled={!url}
          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 text-white disabled:opacity-50"
          style={{ backgroundColor: minha ? "#00a884" : "#8696a0" }}
          aria-label={tocando ? "Pausar áudio" : "Ouvir áudio"}
        >
          {!url && !erro ? (
            <Loader2 size={18} className="animate-spin" />
          ) : tocando ? (
            <Pause size={18} />
          ) : (
            <Play size={18} className="ml-0.5" />
          )}
        </button>
        <div className="flex-1 min-w-0">
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: "rgba(0,0,0,0.14)" }}
            onClick={(e) => {
              const el = audioRef.current;
              if (!el || !duracao) return;
              const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              const fracao = (e.clientX - rect.left) / rect.width;
              el.currentTime = Math.max(0, Math.min(duracao, fracao * duracao));
            }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${progresso}%`,
                backgroundColor: minha ? "#00a884" : "#53bdeb",
              }}
            />
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: "#667781" }}>
            {erro
              ? "Áudio indisponível"
              : `${fmtTempoAudio(atual)} / ${fmtTempoAudio(duracao)}`}
          </div>
        </div>
        <Mic size={17} style={{ color: "#8696a0" }} className="shrink-0" />
      </div>
      {url && (
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onPlay={() => setTocando(true)}
          onPause={() => setTocando(false)}
          onEnded={() => {
            setTocando(false);
            setAtual(0);
          }}
          onTimeUpdate={(e) => setAtual(e.currentTarget.currentTime || 0)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d)) setDuracao(d);
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d)) setDuracao(d);
          }}
        />
      )}
      {/* transcrição junto da bolha */}
      {transcricao ? (
        <div
          className="mt-1.5 rounded-md px-2 py-1.5 text-[12.8px] leading-snug"
          style={{ backgroundColor: "rgba(0,0,0,0.05)", color: "#3b4a54" }}
        >
          <span
            className="block text-[10px] font-bold uppercase tracking-wide mb-0.5"
            style={{ color: "#00a884" }}
          >
            Transcrição
          </span>
          {transcricao}
        </div>
      ) : erro ? null : (
        <div className="mt-1">
          {transcrevendo ? (
            <span className="inline-flex items-center gap-1.5 text-[12px]" style={{ color: "#667781" }}>
              <Loader2 size={12} className="animate-spin" /> Transcrevendo…
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void pedirTranscricao()}
              className="text-[12px] font-semibold"
              style={{ color: "#00a884" }}
            >
              Transcrever áudio
            </button>
          )}
          {erroTranscricao && (
            <span className="block text-[11.5px] mt-0.5" style={{ color: "#b3261e" }}>
              {erroTranscricao}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// O miolo de mídia da bolha: imagem/vídeo/documento/áudio de
// verdade (antes era só o selo com o nome do tipo).
function ConteudoMidia({
  jid,
  msg,
  minha,
  onAbrirMidia,
  onPedirTranscricao,
}: {
  jid: string | null;
  msg: MensagemItem;
  minha: boolean;
  onAbrirMidia?: (dados: MidiaAberta) => void;
  onPedirTranscricao?: (msg: MensagemItem) => Promise<string>;
}) {
  const ehPdf =
    msg.tipoMidia === "documento" && /\.pdf$/i.test(msg.nomeArquivo || "");
  const precisaUrl =
    msg.tipoMidia === "imagem" ||
    msg.tipoMidia === "video" ||
    msg.tipoMidia === "documento";
  const { url, erro } = useMidiaUrl(
    precisaUrl ? jid : null,
    precisaUrl ? msg.id : null
  );

  if (msg.tipoMidia === "audio") {
    return jid ? (
      <BolhaAudio jid={jid} msg={msg} minha={minha} onPedirTranscricao={onPedirTranscricao} />
    ) : null;
  }
  if (erro) {
    return (
      <div className="flex items-center gap-1.5 text-[13px] font-medium pb-0.5" style={{ color: "#8696a0" }}>
        <IconeMidia tipo={msg.tipoMidia} />
        {ROTULO_MIDIA[msg.tipoMidia] || "Mídia"} indisponível
      </div>
    );
  }
  if (msg.tipoMidia === "imagem") {
    return (
      <div className="pb-1">
        {url ? (
          <img
            src={url}
            alt={msg.texto || "Foto"}
            className="rounded-lg max-w-full w-[260px] max-h-64 object-cover cursor-pointer"
            loading="lazy"
            onClick={() =>
              onAbrirMidia?.({ url, nome: msg.nomeArquivo || "Foto", tipo: "imagem" })
            }
          />
        ) : (
          <div className="w-[240px] h-[150px] rounded-lg bg-[#f0f2f5] flex items-center justify-center text-[#8696a0]">
            <Loader2 size={20} className="animate-spin" />
          </div>
        )}
      </div>
    );
  }
  if (msg.tipoMidia === "video") {
    return (
      <div className="pb-1">
        {url ? (
          <video
            src={url}
            controls
            preload="metadata"
            className="rounded-lg max-w-full w-[260px] max-h-64 bg-black"
          />
        ) : (
          <div className="w-[240px] h-[150px] rounded-lg bg-[#f0f2f5] flex items-center justify-center text-[#8696a0]">
            <Loader2 size={20} className="animate-spin" />
          </div>
        )}
      </div>
    );
  }
  if (msg.tipoMidia === "documento") {
    const nome = msg.nomeArquivo || "Documento";
    if (ehPdf && url) {
      return (
        <PreviaPdf
          url={url}
          nome={nome}
          onAbrir={() => onAbrirMidia?.({ url, nome, tipo: "pdf" })}
        />
      );
    }
    return (
      <button
        type="button"
        disabled={!url}
        onClick={() =>
          url &&
          onAbrirMidia?.({
            url,
            nome,
            tipo: ehPdf ? "pdf" : "documento",
          })
        }
        className="flex items-center gap-2.5 min-w-[200px] max-w-[260px] text-left pb-0.5 disabled:opacity-60"
      >
        <span
          className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
          style={{ backgroundColor: "rgba(0,0,0,0.06)", color: "#ea0038" }}
        >
          <FileText size={17} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[13.5px] font-medium truncate">{nome}</span>
          <span
            className="flex items-center gap-1 text-[10.5px] font-semibold uppercase"
            style={{ color: "#00a884" }}
          >
            <Eye size={11} /> {url ? "Ver arquivo" : "Carregando…"}
          </span>
        </span>
      </button>
    );
  }
  return null;
}

// ── Bolha de mensagem ──────────────────────────────────────────
function Bolha({
  msg,
  ehGrupo,
  jid,
  citadaResolvida,
  primeiraDoBloco,
  destaque,
  onMenu,
  menuAberto,
  onAcao,
  onAbrirMidia,
  onPedirTranscricao,
}: {
  msg: MensagemItem;
  ehGrupo: boolean;
  /** JID da conversa aberta (pra mídia buscar os bytes pela API). */
  jid?: string | null;
  citadaResolvida?: { autor?: string; texto: string } | null;
  primeiraDoBloco: boolean;
  /** Deep link do painel do Monitoramento: a mensagem alvo pisca. */
  destaque?: boolean;
  onMenu: (id: string | null) => void;
  menuAberto: boolean;
  onAcao: (acao: "responder" | "editar" | "apagar", msg: MensagemItem) => void;
  onAbrirMidia?: (dados: MidiaAberta) => void;
  onPedirTranscricao?: (msg: MensagemItem) => Promise<string>;
}) {
  const minha = msg.deMim;
  const apagada = msg.tipoMidia === "apagada";
  const corNome = CORES_NOME[hashTexto(msg.autor || "?") % CORES_NOME.length];
  const citada = msg.citada
    ? { autor: msg.citada.autor, texto: msg.citada.texto }
    : citadaResolvida || null;
  const ehMidiaVisivel =
    !apagada &&
    (msg.tipoMidia === "imagem" ||
      msg.tipoMidia === "video" ||
      msg.tipoMidia === "audio" ||
      msg.tipoMidia === "documento");
  return (
    <div
      data-mid={msg.id}
      className={`flex w-full ${minha ? "justify-end" : "justify-start"} ${
        primeiraDoBloco ? "mt-3" : "mt-0.5"
      }`}
    >
      <div className="relative max-w-[85%] sm:max-w-[65%]">
        {/* cauda da bolha (só na primeira do bloco) */}
        {primeiraDoBloco && (
          <span
            aria-hidden
            className="absolute top-0 w-2.5 h-3"
            style={{
              [minha ? "right" : "left"]: -7,
              backgroundColor: minha ? "#d9fdd3" : "#ffffff",
              clipPath: minha
                ? "polygon(0 0, 100% 0, 0 100%)"
                : "polygon(0 0, 100% 0, 100% 100%)",
            } as React.CSSProperties}
          />
        )}
        <div
          className="relative rounded-lg px-2 pt-1.5 pb-1 shadow-sm"
          style={{
            backgroundColor: minha ? "#d9fdd3" : "#ffffff",
            color: "#111b21",
            boxShadow: destaque
              ? "0 0 0 3px #00a884, 0 1px 1px rgba(11,20,26,0.13)"
              : "0 1px 1px rgba(11,20,26,0.13)",
            transition: "box-shadow 0.3s",
          }}
        >
          {ehGrupo && !minha && msg.autor && (
            <div
              className="text-[13px] font-semibold leading-tight pr-6"
              style={{ color: corNome }}
            >
              {msg.autor}
            </div>
          )}
          {citada && !apagada && (
            <div
              className="rounded-md px-2 py-1 mb-1 overflow-hidden"
              style={{
                backgroundColor: minha
                  ? "rgba(0,0,0,0.06)"
                  : "rgba(0,0,0,0.05)",
                borderLeft: `3px solid ${minha ? "#00a884" : "#53bdeb"}`,
              }}
            >
              <div
                className="text-[12px] font-semibold leading-tight"
                style={{ color: minha ? "#00a884" : "#53bdeb" }}
              >
                {citada.autor || (minha ? "Você" : "Mensagem")}
              </div>
              <div
                className="text-[12.5px] leading-snug"
                style={{
                  color: "#54656f",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical",
                  overflow: "hidden",
                }}
              >
                {citada.texto || "Mensagem"}
              </div>
            </div>
          )}
          {apagada ? (
            <div
              className="flex items-center gap-1.5 italic text-[14px] pr-8 pb-1"
              style={{ color: "#8696a0" }}
            >
              <Ban size={15} />
              <span>Mensagem apagada</span>
            </div>
          ) : (
            <>
              {ehMidiaVisivel ? (
                <ConteudoMidia
                  jid={jid ?? null}
                  msg={msg}
                  minha={minha}
                  onAbrirMidia={onAbrirMidia}
                  onPedirTranscricao={onPedirTranscricao}
                />
              ) : (
                msg.tipoMidia !== "texto" &&
                ROTULO_MIDIA[msg.tipoMidia] && (
                  <div
                    className="flex items-center gap-1.5 text-[13px] font-medium pb-0.5"
                    style={{ color: "#54656f", paddingRight: msg.texto ? 0 : 52 }}
                  >
                    <IconeMidia tipo={msg.tipoMidia} />
                    {ROTULO_MIDIA[msg.tipoMidia]}
                  </div>
                )
              )}
              {msg.texto && (
                <div className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words pr-1">
                  {msg.texto}
                  {/* espaço pro relógio dentro da bolha */}
                  <span className="inline-block w-16" />
                </div>
              )}
            </>
          )}
          <div
            className="absolute bottom-1 right-2 flex items-center gap-1"
            style={{ color: "#667781" }}
          >
            {msg.editada && !apagada && (
              <span className="text-[11px]">editada</span>
            )}
            <span className="text-[11px] leading-none">{horaCurta(msg.em)}</span>
            {minha && !apagada && (
              <CheckCheck size={16} style={{ color: "#53bdeb" }} />
            )}
          </div>
          {/* botão do menu da mensagem */}
          {!apagada && (
            <button
              type="button"
              aria-label="Opções da mensagem"
              onClick={() => onMenu(menuAberto ? null : msg.id)}
              className="absolute top-0.5 right-0.5 rounded-full p-0.5 opacity-70 hover:opacity-100"
              style={{
                color: "#54656f",
                backgroundColor: minha ? "#d9fdd3" : "#ffffff",
              }}
            >
              <ChevronDown size={16} />
            </button>
          )}
          {menuAberto && (
            <div
              className="absolute top-6 right-1 z-30 w-44 rounded-md py-1.5 shadow-lg"
              style={{ backgroundColor: "#ffffff", color: "#111b21" }}
            >
              <button
                type="button"
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] hover:bg-[#f0f2f5]"
                onClick={() => onAcao("responder", msg)}
              >
                <Reply size={15} /> Responder
              </button>
              {minha && (
                <>
                  <button
                    type="button"
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] hover:bg-[#f0f2f5]"
                    onClick={() => onAcao("editar", msg)}
                  >
                    <Pencil size={15} /> Editar
                  </button>
                  <button
                    type="button"
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] hover:bg-[#f0f2f5]"
                    style={{ color: "#ea0038" }}
                    onClick={() => onAcao("apagar", msg)}
                  >
                    <Trash2 size={15} /> Apagar para todos
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Importar histórico da Evolution (só admin) ────────────────
// A Evolution guarda as mensagens antigas no banco dela; o
// webhook só vê o que chega depois do pareamento. Este botão
// copia o histórico pros grupos aceitos/selecionados e pras
// conversas de clientes — um chat por chamada (a função do
// servidor tem limite de tempo), em laço até concluir, com o
// resumo por conversa no fim. Rodar de novo não duplica nada.
interface ResumoImportacao {
  nome: string;
  importadas: number;
  jaExistiam: number;
  vazioNaEvolution: boolean;
  erro?: string;
}
function SecaoImportarHistorico() {
  const [rodando, setRodando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [resumo, setResumo] = useState<ResumoImportacao[] | null>(null);
  const importar = async () => {
    setRodando(true);
    setResumo(null);
    setProgresso("Buscando as conversas na Evolution…");
    const resultados: ResumoImportacao[] = [];
    try {
      const r0 = await authFetch("/api/whatsapp/importar-historico", {
        method: "POST",
        body: JSON.stringify({ listar: true }),
      });
      const j0 = await r0.json().catch(() => ({}));
      if (!r0.ok) throw new Error(j0?.error || `HTTP ${r0.status}`);
      const alvos: { jid: string; nome: string; tipo: string }[] =
        j0?.alvos || [];
      if (!alvos.length) {
        setProgresso(
          "Nenhuma conversa pra importar: nenhum grupo aceito/selecionado e nenhum chat de cliente na Evolution."
        );
        setResumo([]);
        return;
      }
      for (let i = 0; i < alvos.length; i++) {
        const alvo = alvos[i];
        setProgresso(
          `Importando ${i + 1} de ${alvos.length}: ${alvo.nome}…`
        );
        let importadas = 0;
        let jaExistiam = 0;
        let vazio = false;
        try {
          // Um chat pode ter mais mensagens que o limite de uma
          // chamada: continua chamando enquanto o servidor disser
          // que restaram (no máximo 6 voltas por chat).
          for (let volta = 0; volta < 6; volta++) {
            const r = await authFetch("/api/whatsapp/importar-historico", {
              method: "POST",
              body: JSON.stringify({ jid: alvo.jid }),
            });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
            importadas += Number(j?.importadas) || 0;
            jaExistiam += Number(j?.jaExistiam) || 0;
            vazio = j?.vazioNaEvolution === true;
            if (!j?.restaram) break;
          }
          resultados.push({
            nome: alvo.nome,
            importadas,
            jaExistiam,
            vazioNaEvolution: vazio,
          });
        } catch (e: any) {
          resultados.push({
            nome: alvo.nome,
            importadas,
            jaExistiam,
            vazioNaEvolution: false,
            erro: e?.message || "falha",
          });
        }
        setResumo([...resultados]);
      }
      const total = resultados.reduce((s, x) => s + x.importadas, 0);
      setProgresso(
        `Importação concluída: ${total} mensagens antigas trazidas. Elas já aparecem nas conversas da aba.`
      );
    } catch (e: any) {
      setProgresso(e?.message || "Falha ao importar o histórico.");
    } finally {
      setRodando(false);
    }
  };
  return (
    <section className="rounded-md border border-black/10 bg-white p-4">
      <div className="font-semibold text-[15px] flex items-center gap-2">
        <History size={16} /> Importar histórico dos grupos
      </div>
      <p className="text-[13.5px] text-[#54656f] mt-1 leading-relaxed">
        Traz as conversas antigas que a Evolution guardou (de antes
        da conexão e do que o sistema não gravou) pros grupos
        aceitos e pras conversas de clientes. É só leitura: nada
        vira marcação nem ranking. Pode rodar de novo quando
        quiser — o que já está aqui não duplica. E nem precisa
        deste botão no dia a dia: abrindo uma conversa na aba, o
        sistema puxa o passado dela sozinho, um pedaço por vez.
        Este botão é o "trazer tudo agora".
      </p>
      <button
        type="button"
        disabled={rodando}
        onClick={importar}
        className="mt-3 rounded-full px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-60"
        style={{ backgroundColor: "#00a884" }}
      >
        {rodando ? "Importando…" : "Importar histórico"}
      </button>
      {progresso && (
        <p className="text-[13px] mt-2 text-[#3b4a54]">{progresso}</p>
      )}
      {resumo && resumo.length > 0 && (
        <ul className="mt-2 space-y-1">
          {resumo.map((x, i) => (
            <li key={i} className="text-[13px] text-[#3b4a54]">
              <strong>{x.nome}:</strong>{" "}
              {x.erro
                ? `falhou (${x.erro})`
                : x.vazioNaEvolution
                  ? "a Evolution não tem mensagens guardadas deste chat"
                  : `${x.importadas} importadas${x.jaExistiam ? `, ${x.jaExistiam} já estavam aqui` : ""}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Painel de Conexão da aba ───────────────────────────────────
function PainelConexao({ isAdmin }: { isAdmin: boolean }) {
  const [confirmando, setConfirmando] = useState(false);
  const [desconectando, setDesconectando] = useState(false);
  const [msg, setMsg] = useState("");
  const desconectar = async () => {
    setDesconectando(true);
    setMsg("");
    try {
      const r = await authFetch("/api/whatsapp/conexao/desconectar", {
        method: "POST",
        body: JSON.stringify({}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setMsg(j?.mensagem || "Desconectado.");
      setConfirmando(false);
    } catch (e: any) {
      setMsg(e?.message || "Falha ao desconectar.");
    } finally {
      setDesconectando(false);
    }
  };
  return (
    <div className="max-w-2xl space-y-4">
      <ConexaoWhatsappLive />
      {isAdmin && <SecaoImportarHistorico />}
      {isAdmin && (
        <section className="rounded-md border border-black/10 bg-white p-4">
          <div className="font-semibold text-[15px] flex items-center gap-2">
            <LogOut size={16} /> Desconectar o número
          </div>
          <p className="text-[13.5px] text-[#54656f] mt-1 leading-relaxed">
            Tira o número da instância (logout). As conversas gravadas
            continuam visíveis; pra voltar, é só escanear o QR de novo. A
            instância continua existindo.
          </p>
          {!confirmando ? (
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              className="mt-3 rounded-full px-4 py-2 text-[13.5px] font-semibold border"
              style={{ borderColor: "#ea0038", color: "#ea0038" }}
            >
              Desconectar
            </button>
          ) : (
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <span className="text-[13.5px]">Desconectar mesmo?</span>
              <button
                type="button"
                disabled={desconectando}
                onClick={desconectar}
                className="rounded-full px-4 py-2 text-[13.5px] font-semibold text-white disabled:opacity-60"
                style={{ backgroundColor: "#ea0038" }}
              >
                {desconectando ? "Desconectando…" : "Sim, desconectar"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmando(false)}
                className="rounded-full px-4 py-2 text-[13.5px] font-semibold"
                style={{ backgroundColor: "#e9edef", color: "#3b4a54" }}
              >
                Cancelar
              </button>
            </div>
          )}
          {msg && <p className="text-[13px] mt-2">{msg}</p>}
        </section>
      )}
    </div>
  );
}

// ── Componente principal da aba ────────────────────────────────
export default function WhatsappApp() {
  const [vista, setVista] = useState<"conversas" | "conexao">("conversas");
  const [lista, setLista] = useState<ListaResp | null>(null);
  const [erroLista, setErroLista] = useState("");
  const [busca, setBusca] = useState("");
  const [selJid, setSelJid] = useState<string | null>(null);
  const [conversa, setConversa] = useState<ConversaResp | null>(null);
  const [carregandoConversa, setCarregandoConversa] = useState(false);
  const [texto, setTexto] = useState("");
  const [citando, setCitando] = useState<MensagemItem | null>(null);
  const [editando, setEditando] = useState<MensagemItem | null>(null);
  const [loteAberto, setLoteAberto] = useState(false);
  // ETIQUETA NOVA (rodada Monitoramento completo, 23/12/2026):
  // seleção de VÁRIOS lotes — seletor visual por quadra (vendido
  // aparece vendido e não seleciona) + digitação com gramática
  // (vírgula = lista, tracinho = sequência), produto cruzado
  // quadras × lotes e PRÉVIA obrigatória antes de enviar.
  const [etqItens, setEtqItens] = useState<ItemEtiqueta[]>([]);
  const [etqEmpreendimento, setEtqEmpreendimento] = useState("");
  const [etqNomes, setEtqNomes] = useState<string[]>([]);
  const [etqMapa, setEtqMapa] = useState<MapaLotesEmpreendimento | null>(null);
  const [etqCarregandoMapa, setEtqCarregandoMapa] = useState(false);
  const [etqQuadraSel, setEtqQuadraSel] = useState("");
  const [etqQuadraTxt, setEtqQuadraTxt] = useState("");
  const [etqLoteTxt, setEtqLoteTxt] = useState("");
  const [avisoLote, setAvisoLote] = useState<any | null>(null);
  // Mídia aberta no visualizador embutido (Frente 4).
  const [midiaAberta, setMidiaAberta] = useState<MidiaAberta | null>(null);
  // Deep link do painel do Monitoramento ("Abrir no grupo").
  const [destaqueMsgId, setDestaqueMsgId] = useState<string | null>(null);
  const abrirPendenteRef = useRef<{ jid: string; mensagemId?: string } | null>(
    null
  );
  const [confirmarApagar, setConfirmarApagar] = useState<MensagemItem | null>(
    null
  );
  const [menuMsgId, setMenuMsgId] = useState<string | null>(null);
  const [erroEnvio, setErroEnvio] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [vistos, setVistos] = useState<Record<string, string>>({});
  const vistosRef = useRef<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const selJidRef = useRef<string | null>(null);
  const areaTextoRef = useRef<HTMLTextAreaElement | null>(null);
  // FRENTE 3 (rodada recibo 22/12/2026): no celular, com uma
  // conversa aberta, o quadro vai pro <body> (createPortal) e a
  // página de trás fica TRAVADA — sem isso, no iPhone a rolagem
  // da página (rubber-band) arrasta o overlay por baixo da
  // barra de status e o cabeçalho some ("a caixa do WhatsApp
  // está passando por cima", relato do Rafael 22/12 23:24).
  const ehMobile = useEhMobile();
  const quadroRef = useRef<HTMLDivElement | null>(null);
  const conversaAbertaMobile = ehMobile && !!selJid;

  useEffect(() => {
    if (!conversaAbertaMobile) return;
    const body = document.body;
    const scrollY = window.scrollY || 0;
    const anterior = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    return () => {
      body.style.position = anterior.position;
      body.style.top = anterior.top;
      body.style.left = anterior.left;
      body.style.right = anterior.right;
      body.style.width = anterior.width;
      body.style.overflow = anterior.overflow;
      window.scrollTo(0, scrollY);
    };
  }, [conversaAbertaMobile]);

  // Altura da tela cheia com FALLBACK: onde 100dvh não existe
  // (Safari antigo), a classe max-md:h-[100dvh] é ignorada e o
  // quadro encolheria — com a conversa aberta no celular, a
  // altura é posta inline (100dvh onde há suporte; 100vh onde
  // não há). Fora desse estado o efeito NÃO toca na altura: o
  // style do React (calc no desktop/lista) manda.
  useEffect(() => {
    if (!conversaAbertaMobile) return;
    const el = quadroRef.current;
    if (!el) return;
    const suportaDvh =
      typeof window !== "undefined" &&
      typeof window.CSS !== "undefined" &&
      typeof window.CSS.supports === "function" &&
      window.CSS.supports("height: 100dvh");
    el.style.height = suportaDvh ? "100dvh" : "100vh";
  }, [conversaAbertaMobile, selJid]);

  const eu = lista?.eu || null;

  useEffect(() => {
    vistosRef.current = vistos;
  }, [vistos]);
  useEffect(() => {
    selJidRef.current = selJid;
  }, [selJid]);
  useEffect(() => {
    if (!eu?.id) return;
    try {
      const bruto = localStorage.getItem(`wa-vistos:${eu.id}`);
      if (bruto) {
        const parsed = JSON.parse(bruto);
        if (parsed && typeof parsed === "object") setVistos(parsed);
      }
    } catch {
      /* sem vistos salvos */
    }
  }, [eu?.id]);

  const marcarVisto = useCallback(
    (jid: string, em: string) => {
      setVistos((prev) => {
        if (prev[jid] && prev[jid] >= em) return prev;
        const novo = { ...prev, [jid]: em };
        if (eu?.id) {
          try {
            localStorage.setItem(`wa-vistos:${eu.id}`, JSON.stringify(novo));
          } catch {
            /* armazenamento cheio/indisponível */
          }
        }
        return novo;
      });
    },
    [eu?.id]
  );

  const carregarLista = useCallback(async (silencioso = false) => {
    try {
      const qs = new URLSearchParams({
        vistos: JSON.stringify(vistosRef.current),
      });
      const r = await authFetch(`/api/whatsapp/conversas?${qs.toString()}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setLista(j as ListaResp);
      setErroLista("");
    } catch (e: any) {
      if (!silencioso) setErroLista(e?.message || "Falha ao carregar as conversas.");
    }
  }, []);

  useEffect(() => {
    void carregarLista();
  }, [carregarLista]);

  const rolarProFim = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  const carregarConversa = useCallback(
    async (jid: string, opts?: { silencioso?: boolean }) => {
      if (!opts?.silencioso) setCarregandoConversa(true);
      const el = scrollRef.current;
      const distFim = el ? el.scrollHeight - el.scrollTop - el.clientHeight : 0;
      try {
        const r = await authFetch(
          `/api/whatsapp/conversas/${encodeURIComponent(jid)}/mensagens?limite=300`
        );
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
        if (selJidRef.current !== jid) return;
        setConversa(j as ConversaResp);
        const msgs = (j as ConversaResp).mensagens || [];
        if (msgs.length > 0) marcarVisto(jid, msgs[msgs.length - 1].em);
        if (!opts?.silencioso) {
          rolarProFim();
        } else if (distFim < 140) {
          rolarProFim();
        }
      } catch (e: any) {
        if (!opts?.silencioso) {
          setErroEnvio(e?.message || "Falha ao carregar a conversa.");
        }
      } finally {
        if (!opts?.silencioso) setCarregandoConversa(false);
      }
    },
    [marcarVisto, rolarProFim]
  );

  // Atualização silenciosa a cada 30s (lista + conversa aberta).
  useEffect(() => {
    const t = setInterval(() => {
      void carregarLista(true);
      const jid = selJidRef.current;
      if (jid) void carregarConversa(jid, { silencioso: true });
    }, 30000);
    return () => clearInterval(t);
  }, [carregarLista, carregarConversa]);

  // ── Histórico automático progressivo (22/12/2026) ──────────
  // Ao abrir uma conversa, pede ao servidor — em segundo plano,
  // sem travar a tela — o próximo pedaço das conversas antigas
  // (primeiro os últimos 7 dias, depois blocos de 30 dias pra
  // trás). O servidor guarda até onde cada conversa já foi
  // (cursor por conversa), então CADA abertura traz o pedaço
  // seguinte, sem repetir nem pular — e quando o passado acaba,
  // o servidor responde na hora, sem chamar a Evolution.
  const [histAutoAviso, setHistAutoAviso] = useState("");
  const puxarHistoricoAuto = useCallback(
    async (jid: string) => {
      try {
        const r = await authFetch("/api/whatsapp/importar-historico-auto", {
          method: "POST",
          body: JSON.stringify({ jid }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.ok && Number(j?.importadas) > 0 && selJidRef.current === jid) {
          setHistAutoAviso(
            `Trouxe ${Number(j.importadas)} mensagens antigas desta conversa. Abra de novo depois pra continuar puxando o passado.`
          );
          void carregarConversa(jid, { silencioso: true });
          void carregarLista(true);
        }
      } catch {
        /* automático é complementar: falhou, segue a conversa */
      }
    },
    [carregarConversa, carregarLista]
  );

  const limparEtiqueta = useCallback(() => {
    setEtqItens([]);
    setEtqEmpreendimento("");
    setEtqMapa(null);
    setEtqQuadraSel("");
    setEtqQuadraTxt("");
    setEtqLoteTxt("");
  }, []);

  const abrirConversa = (jid: string) => {
    setSelJid(jid);
    setConversa(null);
    setTexto("");
    setCitando(null);
    setEditando(null);
    limparEtiqueta();
    setLoteAberto(false);
    setErroEnvio("");
    setMenuMsgId(null);
    setHistAutoAviso("");
    setDestaqueMsgId(null);
    void carregarConversa(jid);
    void puxarHistoricoAuto(jid);
  };

  // ── Transcrição de áudio (Frente 4) ─────────────────────────
  // Pede pro servidor transcrever (Groq) e gravar junto da
  // mensagem; a bolha atualiza na hora e a próxima abertura já
  // recebe o texto pronto na lista de mensagens.
  const pedirTranscricao = useCallback(
    async (msg: MensagemItem): Promise<string> => {
      const jid = selJidRef.current;
      if (!jid) throw new Error("Conversa fechada.");
      const r = await authFetch("/api/whatsapp/transcrever", {
        method: "POST",
        body: JSON.stringify({ jid, mensagemId: msg.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.texto) {
        throw new Error(j?.error || `HTTP ${r.status}`);
      }
      const textoTr = String(j.texto);
      setConversa((atual) =>
        atual && atual.jid === jid
          ? {
              ...atual,
              mensagens: (atual.mensagens || []).map((m) =>
                m.id === msg.id ? { ...m, transcricao: textoTr } : m
              ),
            }
          : atual
      );
      return textoTr;
    },
    []
  );

  // Varredura silenciosa (igual ao CRM): ao abrir a conversa, os
  // últimos áudios RECEBIDOS sem transcrição são transcritos em
  // segundo plano — no máximo 3 por abertura, sem travar a tela.
  const transcricoesTentadasRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!conversa || conversa.jid !== selJid) return;
    const pendentes = (conversa.mensagens || [])
      .filter(
        (m) =>
          m.tipoMidia === "audio" &&
          !m.deMim &&
          !m.transcricao &&
          !transcricoesTentadasRef.current.has(`${conversa.jid}:${m.id}`)
      )
      .slice(-3);
    if (pendentes.length === 0) return;
    let cancelado = false;
    void (async () => {
      for (const m of pendentes) {
        if (cancelado) return;
        transcricoesTentadasRef.current.add(`${conversa.jid}:${m.id}`);
        try {
          await pedirTranscricao(m);
        } catch {
          /* silencioso: o botão "Transcrever áudio" continua lá */
        }
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [conversa, selJid, pedirTranscricao]);

  // ── Deep link do painel do Monitoramento ────────────────────
  // O painel grava { jid, mensagemId } em sessionStorage
  // ("rumo_wa_abrir") e troca pra esta aba; aqui a conversa abre
  // sozinha e a mensagem alvo fica destacada.
  useEffect(() => {
    try {
      const bruto = sessionStorage.getItem("rumo_wa_abrir");
      if (bruto) {
        sessionStorage.removeItem("rumo_wa_abrir");
        const dados = JSON.parse(bruto);
        if (dados?.jid) {
          abrirPendenteRef.current = {
            jid: String(dados.jid),
            ...(dados.mensagemId
              ? { mensagemId: String(dados.mensagemId) }
              : {}),
          };
        }
      }
    } catch {
      /* sem deep link */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const pendente = abrirPendenteRef.current;
    if (!pendente || !lista) return;
    const existe = lista.grupos.some((g) => g.jid === pendente.jid);
    if (!existe) return;
    abrirPendenteRef.current = null;
    abrirConversa(pendente.jid);
    if (pendente.mensagemId) {
      // abrirConversa limpa o destaque; o alvo entra logo depois.
      setTimeout(() => setDestaqueMsgId(pendente.mensagemId!), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista]);

  useEffect(() => {
    if (!destaqueMsgId || !conversa) return;
    const t = setTimeout(() => {
      const el = document.querySelector(
        `[data-mid="${CSS.escape(destaqueMsgId)}"]`
      );
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 350);
    const limpa = setTimeout(() => setDestaqueMsgId(null), 6000);
    return () => {
      clearTimeout(t);
      clearTimeout(limpa);
    };
  }, [destaqueMsgId, conversa]);

  // ── Etiqueta nova: empreendimento padrão + mapa de lotes ────
  useEffect(() => {
    if (!loteAberto) return;
    const vinculo = conversa?.vinculo || "";
    if (vinculo && vinculo !== "__MULTI__") {
      setEtqEmpreendimento((atual) => atual || vinculo);
    }
    if (etqNomes.length === 0) {
      carregarNomesEmpreendimentos()
        .then((nomes) => setEtqNomes(nomes))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loteAberto]);

  useEffect(() => {
    if (!loteAberto || !etqEmpreendimento) {
      setEtqMapa(null);
      return;
    }
    let vivo = true;
    setEtqCarregandoMapa(true);
    carregarMapaLotes(etqEmpreendimento)
      .then((mapa) => {
        if (!vivo) return;
        setEtqMapa(mapa);
        setEtqQuadraSel((atual) =>
          atual && mapa?.porQuadra[atual] ? atual : mapa?.quadras[0] || ""
        );
      })
      .finally(() => {
        if (vivo) setEtqCarregandoMapa(false);
      });
    return () => {
      vivo = false;
    };
  }, [loteAberto, etqEmpreendimento]);

  const alternarLoteEtiqueta = (quadra: string, lote: string) => {
    setEtqItens((atual) => {
      const existe = atual.some((i) => i.quadra === quadra && i.lote === lote);
      return existe
        ? atual.filter((i) => !(i.quadra === quadra && i.lote === lote))
        : [...atual, { quadra, lote }];
    });
  };

  const adicionarEtiquetaDigitada = () => {
    const quadras = expandirLista(etqQuadraTxt);
    const lotes = expandirLista(etqLoteTxt);
    if (quadras.length === 0 || lotes.length === 0) return;
    setEtqItens((atual) => mesclarItens(atual, expandirSelecao(quadras, lotes)));
    setEtqLoteTxt("");
  };

  const conversasOrdenadas = useMemo(() => {
    if (!lista) return [] as ConversaItem[];
    const todas = [...lista.grupos, ...lista.clientes];
    todas.sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
    const termo = busca.trim().toLowerCase();
    if (!termo) return todas;
    return todas.filter((c) => c.nome.toLowerCase().includes(termo));
  }, [lista, busca]);

  const porId = useMemo(() => {
    const mapa = new Map<string, MensagemItem>();
    for (const m of conversa?.mensagens || []) mapa.set(m.id, m);
    return mapa;
  }, [conversa]);

  const selItem = useMemo(
    () => conversasOrdenadas.find((c) => c.jid === selJid) || null,
    [conversasOrdenadas, selJid]
  );

  const podeEnviar =
    conversa?.tipo === "grupo" && conversa.possoResponder && !editando;

  const enviar = async (confirmadoVendido = false) => {
    const txt = texto.trim();
    if (!txt || !selJid || enviando) return;
    setEnviando(true);
    setErroEnvio("");
    try {
      const r = await authFetch("/api/whatsapp/enviar", {
        method: "POST",
        body: JSON.stringify({
          jid: selJid,
          texto: txt,
          ...(citando ? { citadaId: citando.id } : {}),
          ...(etqItens.length
            ? { lotes: etqItens, empreendimento: etqEmpreendimento }
            : {}),
          confirmadoVendido,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j?.error === "lote_ja_vendido") {
        setAvisoLote({
          empreendimento: etqEmpreendimento,
          lotesVendidos:
            Array.isArray(j.lotesVendidos) && j.lotesVendidos.length
              ? j.lotesVendidos
              : j.lote
                ? [j.lote]
                : [],
        });
        return;
      }
      if (!r.ok) {
        throw new Error(j?.mensagem || j?.error || `HTTP ${r.status}`);
      }
      setTexto("");
      setCitando(null);
      limparEtiqueta();
      setLoteAberto(false);
      setAvisoLote(null);
      await carregarConversa(selJid);
      rolarProFim();
      void carregarLista(true);
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao enviar.");
    } finally {
      setEnviando(false);
    }
  };

  const confirmarEdicao = async () => {
    const txt = texto.trim();
    if (!txt || !selJid || !editando || enviando) return;
    setEnviando(true);
    setErroEnvio("");
    try {
      const r = await authFetch("/api/whatsapp/editar", {
        method: "POST",
        body: JSON.stringify({ jid: selJid, mensagemId: editando.id, texto: txt }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.mensagem || j?.error || `HTTP ${r.status}`);
      setEditando(null);
      setTexto("");
      await carregarConversa(selJid, { silencioso: true });
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao editar.");
    } finally {
      setEnviando(false);
    }
  };

  const apagarMensagem = async (msg: MensagemItem) => {
    if (!selJid) return;
    setEnviando(true);
    setErroEnvio("");
    try {
      const r = await authFetch("/api/whatsapp/apagar", {
        method: "POST",
        body: JSON.stringify({ jid: selJid, mensagemId: msg.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.mensagem || j?.error || `HTTP ${r.status}`);
      setConfirmarApagar(null);
      await carregarConversa(selJid, { silencioso: true });
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao apagar.");
      setConfirmarApagar(null);
    } finally {
      setEnviando(false);
    }
  };

  const acaoMensagem = (
    acao: "responder" | "editar" | "apagar",
    msg: MensagemItem
  ) => {
    setMenuMsgId(null);
    if (acao === "responder") {
      setEditando(null);
      setCitando(msg);
      areaTextoRef.current?.focus();
    } else if (acao === "editar") {
      setCitando(null);
      setEditando(msg);
      setTexto(msg.texto);
      areaTextoRef.current?.focus();
    } else {
      setConfirmarApagar(msg);
    }
  };

  const conectado = lista?.conexao.conectado === true;
  const totalPendentes = lista?.pendentesAceite.length || 0;

  const botaoVista = (v: typeof vista, rotulo: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setVista(v)}
      className="rounded-full px-4 py-1.5 text-[13.5px] font-semibold"
      style={
        vista === v
          ? { backgroundColor: "#075e54", color: "#ffffff" }
          : { backgroundColor: "#e9edef", color: "#3b4a54" }
      }
    >
      {rotulo}
    </button>
  );

  // FRENTE 3 (rodada recibo 22/12/2026): o quadro lista+conversa
  // vira uma constante pra poder SAIR da árvore do app no
  // celular — com uma conversa aberta, ele é renderizado por
  // createPortal direto no <body> (ver o retorno, abaixo).
  const quadroConversas = (
        <div
          ref={quadroRef}
          className={`relative flex overflow-hidden rounded-md border border-black/10 bg-white shadow-sm ${
            selJid
              ? "max-md:fixed max-md:inset-0 max-md:z-[200] max-md:h-[100dvh] max-md:rounded-none max-md:border-0 md:h-[calc(100dvh-175px)] md:min-h-[520px]"
              : ""
          }`}
          style={selJid ? { overscrollBehavior: "none" } : { height: "calc(100dvh - 175px)", minHeight: 520, overscrollBehavior: "none" }}
        >
          {/* ── LISTA ─────────────────────────────────────────── */}
          <div
            className={`${
              selJid ? "hidden md:flex" : "flex"
            } w-full md:w-[380px] md:min-w-[310px] flex-col bg-white md:border-r border-[#e9edef]`}
          >
            <div
              className="flex items-center gap-3 px-4 py-2.5 shrink-0"
              style={{ backgroundColor: "#f0f2f5" }}
            >
              <Avatar nome={eu?.nome || "Você"} size={40} />
              <div className="flex-1 min-w-0">
                <div className="text-[14.5px] font-medium truncate">
                  {eu?.nome || "WhatsApp"}
                </div>
                <div className="text-[12px] text-[#667781]">
                  {eu?.isAdmin
                    ? "Administrador — grupos e liberações em Configurações → Usuários"
                    : "Só aparece o que o administrador liberou pra você"}
                </div>
              </div>
              <button
                type="button"
                title="Atualizar"
                onClick={() => void carregarLista()}
                className="rounded-full p-2 hover:bg-black/5"
                style={{ color: "#54656f" }}
              >
                <RefreshCw size={19} />
              </button>
            </div>

            {lista && !conectado && (
              <button
                type="button"
                onClick={() => eu?.isAdmin && setVista("conexao")}
                className="text-left px-4 py-2.5 text-[12.8px] leading-snug shrink-0"
                style={{ backgroundColor: "#fef3c7", color: "#92400e" }}
              >
                WhatsApp não conectado — as conversas gravadas continuam
                visíveis, mas nada novo chega e não dá pra responder.
                {eu?.isAdmin ? " Toque pra conectar." : ""}
              </button>
            )}
            {eu?.isAdmin && totalPendentes > 0 && (
              <div
                className="text-left px-4 py-2.5 text-[12.8px] font-medium shrink-0"
                style={{ backgroundColor: "#e7f6f0", color: "#075e54" }}
              >
                {totalPendentes}{" "}
                {totalPendentes === 1 ? "grupo esperando" : "grupos esperando"}{" "}
                aceite — libere em Configurações → Usuários
              </div>
            )}

            <div className="px-3 py-2 shrink-0 bg-white">
              <div
                className="flex items-center gap-3 rounded-lg px-3 py-1.5"
                style={{ backgroundColor: "#f0f2f5" }}
              >
                <Search size={17} style={{ color: "#54656f" }} />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Pesquisar ou começar uma nova conversa"
                  className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-[#667781]"
                />
                {busca && (
                  <button type="button" onClick={() => setBusca("")}>
                    <X size={16} style={{ color: "#54656f" }} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {erroLista && (
                <div className="mx-3 my-2 rounded-md bg-red-50 border border-red-200 text-red-800 text-[13px] px-3 py-2">
                  {erroLista}
                </div>
              )}
              {!lista && !erroLista && (
                <div className="px-4 py-6 text-[13.5px] text-[#667781]">
                  Carregando conversas…
                </div>
              )}
              {lista && conversasOrdenadas.length === 0 && (
                <div className="px-5 py-8 text-center">
                  <Users size={34} className="mx-auto mb-2" color="#8696a0" />
                  <p className="text-[14px] text-[#3b4a54] font-medium">
                    Nenhuma conversa por aqui
                  </p>
                  <p className="text-[12.8px] text-[#667781] mt-1 leading-relaxed">
                    {eu?.isAdmin
                      ? "Os grupos são aceitos em Configurações → Usuários pra aparecerem nesta lista."
                      : "O administrador ainda não liberou nenhuma conversa pra você."}
                  </p>
                </div>
              )}
              {conversasOrdenadas.map((c) => {
                const ativa = c.jid === selJid;
                return (
                  <button
                    key={c.jid}
                    type="button"
                    onClick={() => abrirConversa(c.jid)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-left"
                    style={{ backgroundColor: ativa ? "#f0f2f5" : "transparent" }}
                  >
                    <Avatar
                      nome={c.nome}
                      fotoUrl={c.fotoUrl}
                      size={48}
                      grupo={c.tipo === "grupo"}
                    />
                    <div className="flex-1 min-w-0 border-b border-[#e9edef] pb-2.5">
                      <div className="flex items-baseline gap-2">
                        <span className="flex-1 truncate text-[16px] text-[#111b21]">
                          {c.nome}
                        </span>
                        {c.em && (
                          <span
                            className="text-[12px] shrink-0"
                            style={{
                              color: c.naoLidas > 0 ? "#25d366" : "#667781",
                              fontWeight: c.naoLidas > 0 ? 600 : 400,
                            }}
                          >
                            {rotuloLista(c.em)}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {c.ultima?.deMim && (
                          <CheckCheck
                            size={17}
                            className="shrink-0"
                            style={{ color: "#53bdeb" }}
                          />
                        )}
                        {c.ultima &&
                          c.ultima.tipoMidia !== "texto" &&
                          ROTULO_MIDIA[c.ultima.tipoMidia] && (
                            <span style={{ color: "#667781" }} className="shrink-0">
                              <IconeMidia tipo={c.ultima.tipoMidia} size={15} />
                            </span>
                          )}
                        <span className="flex-1 truncate text-[13.5px] text-[#667781]">
                          {previaTexto(c.ultima)}
                        </span>
                        {c.naoLidas > 0 && (
                          <span
                            className="shrink-0 rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center text-[12px] font-semibold text-white"
                            style={{ backgroundColor: "#25d366" }}
                          >
                            {c.naoLidas}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── CONVERSA ──────────────────────────────────────── */}
          <div
            className={`${
              selJid ? "flex" : "hidden md:flex"
            } flex-1 flex-col min-w-0 relative`}
            style={FUNDO_CONVERSA}
          >
            {!selJid ? (
              <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
                <div
                  className="w-24 h-24 rounded-full flex items-center justify-center mb-4"
                  style={{ backgroundColor: "#d9fdd3" }}
                >
                  <Users size={44} color="#075e54" />
                </div>
                <h2 className="text-[26px] font-light text-[#41525d]">
                  WhatsApp do Rumo
                </h2>
                <p className="text-[13.5px] text-[#667781] mt-2 max-w-sm leading-relaxed">
                  Selecione uma conversa pra ler e responder. Só aparecem os
                  grupos aceitos pelo administrador — e, pra cada pessoa, só o
                  que foi liberado pra ela.
                </p>
                <p className="flex items-center gap-1.5 text-[12.5px] text-[#8696a0] mt-6">
                  <Lock size={13} /> A trava de aceite vale no servidor, não só
                  nesta tela.
                </p>
              </div>
            ) : (
              <>
                <div
                  className="flex items-center gap-2.5 px-3 sm:px-4 py-2 shrink-0 z-10 max-md:pt-[max(0.5rem,env(safe-area-inset-top))]"
                  style={{ backgroundColor: "#f0f2f5" }}
                >
                  <button
                    type="button"
                    className="md:hidden rounded-full p-1.5 -ml-1"
                    style={{ color: "#54656f" }}
                    onClick={() => {
                      setSelJid(null);
                      setConversa(null);
                    }}
                    aria-label="Voltar"
                  >
                    <ArrowLeft size={21} />
                  </button>
                  <Avatar
                    nome={conversa?.nome || selItem?.nome || "Conversa"}
                    fotoUrl={conversa?.fotoUrl || selItem?.fotoUrl}
                    size={40}
                    grupo={conversa?.tipo === "grupo"}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-[15.5px] font-medium truncate leading-tight">
                      {conversa?.nome || selItem?.nome || "Conversa"}
                    </div>
                    <div className="text-[12.5px] text-[#667781] truncate">
                      {conversa?.tipo === "grupo"
                        ? conversa.participantes
                          ? `${conversa.participantes} participantes`
                          : "grupo"
                        : conversa?.tipo === "cliente"
                          ? "conversa com cliente · somente leitura"
                          : "carregando…"}
                    </div>
                  </div>
                  {conversa?.vinculo && conversa.vinculo !== "__MULTI__" && (
                    <span
                      className="hidden sm:inline-flex rounded-full px-2.5 py-1 text-[11.5px] font-semibold shrink-0"
                      style={{ backgroundColor: "#d9fdd3", color: "#075e54" }}
                    >
                      {conversa.vinculo}
                    </span>
                  )}
                </div>

                <div
                  ref={scrollRef}
                  className="flex-1 overflow-y-auto px-3 sm:px-8 lg:px-14 py-2 [overscroll-behavior:contain]"
                  onClick={() => menuMsgId && setMenuMsgId(null)}
                >
                  {carregandoConversa && !conversa && (
                    <div className="text-center text-[13px] text-[#667781] py-6">
                      Carregando a conversa…
                    </div>
                  )}
                  {histAutoAviso && (
                    <div className="flex justify-center mt-2">
                      <span
                        className="rounded-lg px-3 py-1.5 text-[12.5px] shadow-sm"
                        style={{ backgroundColor: "#d9fdd3", color: "#075e54" }}
                      >
                        {histAutoAviso}
                      </span>
                    </div>
                  )}
                  {conversa && conversa.mensagens.length === 0 && (
                    <div className="flex justify-center mt-4">
                      <span
                        className="rounded-lg px-3 py-1.5 text-[12.5px] shadow-sm"
                        style={{ backgroundColor: "#fdf3c6", color: "#54656f" }}
                      >
                        Nenhuma mensagem gravada nesta conversa ainda. As
                        mensagens novas chegam aqui sozinhas.
                      </span>
                    </div>
                  )}
                  {conversa?.mensagens.map((m, i, arr) => {
                    const diaAnterior =
                      i > 0 ? rotuloDia(arr[i - 1].em) : null;
                    const mostraDia = i === 0 || diaAnterior !== rotuloDia(m.em);
                    const anterior = i > 0 ? arr[i - 1] : null;
                    const primeiraDoBloco =
                      !anterior ||
                      anterior.deMim !== m.deMim ||
                      mostraDia;
                    const citadaRes = m.citadaId
                      ? porId.get(m.citadaId)
                      : undefined;
                    return (
                      <React.Fragment key={m.id}>
                        {mostraDia && (
                          <div className="flex justify-center my-3">
                            <span
                              className="rounded-lg px-3 py-1 text-[12px] font-medium shadow-sm"
                              style={{
                                backgroundColor: "#ffffff",
                                color: "#54656f",
                              }}
                            >
                              {rotuloDia(m.em)}
                            </span>
                          </div>
                        )}
                        <Bolha
                          msg={m}
                          ehGrupo={conversa.tipo === "grupo"}
                          jid={selJid}
                          destaque={m.id === destaqueMsgId}
                          onAbrirMidia={setMidiaAberta}
                          onPedirTranscricao={pedirTranscricao}
                          primeiraDoBloco={primeiraDoBloco}
                          citadaResolvida={
                            citadaRes
                              ? {
                                  autor: citadaRes.autor,
                                  texto:
                                    citadaRes.tipoMidia === "apagada"
                                      ? "Mensagem apagada"
                                      : citadaRes.texto ||
                                        ROTULO_MIDIA[citadaRes.tipoMidia] ||
                                        "Mensagem",
                                }
                              : null
                          }
                          menuAberto={menuMsgId === m.id}
                          onMenu={setMenuMsgId}
                          onAcao={acaoMensagem}
                        />
                      </React.Fragment>
                    );
                  })}
                  <div className="h-2" />
                </div>

                {conversa && conversa.tipo === "cliente" && (
                  <div
                    className="mx-3 sm:mx-8 mb-1 rounded-md px-3 py-1.5 text-[12.5px] text-center shrink-0"
                    style={{ backgroundColor: "#fef3c7", color: "#92400e" }}
                  >
                    Conversa com cliente é somente leitura nesta aba — a
                    resposta continua no atendimento normal.
                  </div>
                )}
                {conversa &&
                  conversa.tipo === "grupo" &&
                  !conversa.possoResponder && (
                    <div
                      className="mx-3 sm:mx-8 mb-1 rounded-md px-3 py-1.5 text-[12.5px] text-center shrink-0"
                      style={{ backgroundColor: "#fef3c7", color: "#92400e" }}
                    >
                      Você pode ver esta conversa, mas não responder nela —
                      quem libera a resposta é o administrador, em
                      Configurações → Usuários.
                    </div>
                  )}
                {erroEnvio && (
                  <div className="mx-3 sm:mx-8 mb-1 rounded-md bg-red-50 border border-red-200 text-red-800 text-[12.8px] px-3 py-1.5 shrink-0">
                    {erroEnvio}
                  </div>
                )}

                {/* barra de citação / edição */}
                {(citando || editando) && (
                  <div
                    className="mx-2 sm:mx-3 mt-1 rounded-t-lg px-3 py-2 flex items-start gap-2 shrink-0"
                    style={{ backgroundColor: "#f0f2f5" }}
                  >
                    <div
                      className="flex-1 rounded-md px-2.5 py-1.5 overflow-hidden"
                      style={{
                        backgroundColor: "rgba(0,0,0,0.05)",
                        borderLeft: `3px solid ${editando ? "#ff9800" : "#00a884"}`,
                      }}
                    >
                      <div
                        className="text-[12.5px] font-semibold"
                        style={{ color: editando ? "#e65100" : "#00a884" }}
                      >
                        {editando
                          ? "Editar mensagem"
                          : citando?.deMim
                            ? "Você"
                            : citando?.autor || "Mensagem"}
                      </div>
                      <div className="text-[13px] text-[#54656f] truncate">
                        {(editando || citando)?.texto || ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Cancelar"
                      onClick={() => {
                        setCitando(null);
                        if (editando) {
                          setEditando(null);
                          setTexto("");
                        }
                      }}
                      className="rounded-full p-1 hover:bg-black/5"
                      style={{ color: "#54656f" }}
                    >
                      <X size={18} />
                    </button>
                  </div>
                )}

                {/* ETIQUETA NOVA (rodada Monitoramento completo):
                    seletor visual de lotes + digitação com
                    gramática + prévia obrigatória */}
                {loteAberto && podeEnviar && (
                  <div
                    className="mx-2 sm:mx-3 mt-1 rounded-t-lg px-3 py-2.5 shrink-0 max-h-[46vh] overflow-y-auto"
                    style={{ backgroundColor: "#f0f2f5" }}
                  >
                    <div className="flex items-center gap-2">
                      <Tag size={15} style={{ color: "#075e54" }} />
                      <span className="text-[12.8px] font-semibold text-[#3b4a54] flex-1">
                        Mensagem sobre os lotes:
                      </span>
                      <button
                        type="button"
                        className="rounded-full p-1 hover:bg-black/5"
                        style={{ color: "#54656f" }}
                        onClick={() => setLoteAberto(false)}
                        aria-label="Fechar"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    {/* empreendimento: fixo no vínculo do grupo;
                        grupo multi (ou sem vínculo) escolhe */}
                    {conversa?.vinculo && conversa.vinculo !== "__MULTI__" ? (
                      <p className="text-[12.5px] text-[#54656f] mt-1.5">
                        Empreendimento:{" "}
                        <strong className="text-[#111b21]">
                          {conversa.vinculo}
                        </strong>
                      </p>
                    ) : (
                      <select
                        value={etqEmpreendimento}
                        onChange={(e) => setEtqEmpreendimento(e.target.value)}
                        className="mt-1.5 w-full rounded-md border border-[#d1d7db] px-2 py-1.5 text-[13px] outline-none bg-white"
                      >
                        <option value="">Escolha o empreendimento…</option>
                        {etqNomes.map((n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    )}

                    {/* seletor visual: quadra → lotes em botões */}
                    {etqEmpreendimento &&
                      (etqCarregandoMapa ? (
                        <p className="flex items-center gap-1.5 text-[12.5px] text-[#54656f] mt-2">
                          <Loader2 size={13} className="animate-spin" />{" "}
                          Carregando os lotes do cadastro…
                        </p>
                      ) : etqMapa ? (
                        <div className="mt-2">
                          <div className="flex gap-1.5 overflow-x-auto pb-1">
                            {etqMapa.quadras.map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => setEtqQuadraSel(q)}
                                className="rounded-full px-3 py-1 text-[12.5px] font-semibold whitespace-nowrap shrink-0"
                                style={{
                                  backgroundColor:
                                    etqQuadraSel === q ? "#075e54" : "#ffffff",
                                  color:
                                    etqQuadraSel === q ? "#ffffff" : "#3b4a54",
                                  border: "1px solid #d1d7db",
                                }}
                              >
                                Quadra {q}
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {(etqMapa.porQuadra[etqQuadraSel] || []).map(
                              (l) => {
                                const marcado = etqItens.some(
                                  (i) =>
                                    i.quadra === etqQuadraSel &&
                                    i.lote === l.lote
                                );
                                const vendido = l.status === "vendido";
                                return (
                                  <button
                                    key={l.lote}
                                    type="button"
                                    disabled={vendido}
                                    onClick={() =>
                                      alternarLoteEtiqueta(etqQuadraSel, l.lote)
                                    }
                                    className="rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold min-w-[44px]"
                                    style={{
                                      backgroundColor: vendido
                                        ? "#fee2e2"
                                        : marcado
                                          ? "#00a884"
                                          : l.status === "reservado"
                                            ? "#fef3c7"
                                            : "#ffffff",
                                      color: vendido
                                        ? "#b3261e"
                                        : marcado
                                          ? "#ffffff"
                                          : "#3b4a54",
                                      border: `1px solid ${vendido ? "#fecaca" : "#d1d7db"}`,
                                      textDecoration: vendido
                                        ? "line-through"
                                        : "none",
                                      opacity: vendido ? 0.85 : 1,
                                    }}
                                    title={
                                      vendido
                                        ? "Lote já vendido — não dá pra marcar"
                                        : l.status === "reservado"
                                          ? "Lote reservado no cadastro"
                                          : "Toque para marcar/desmarcar"
                                    }
                                  >
                                    {l.lote}
                                    {vendido && (
                                      <span className="block text-[9px] font-bold uppercase no-underline">
                                        vendido
                                      </span>
                                    )}
                                  </button>
                                );
                              }
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-[12.5px] text-[#54656f] mt-2">
                          Este empreendimento não tem mapa de lotes no
                          cadastro — use a digitação abaixo.
                        </p>
                      ))}

                    {/* digitação com gramática */}
                    <div className="flex items-center gap-2 flex-wrap mt-2.5">
                      <input
                        value={etqQuadraTxt}
                        onChange={(e) => setEtqQuadraTxt(e.target.value)}
                        placeholder="Quadra: 2, 3"
                        className="w-28 rounded-md border border-[#d1d7db] px-2 py-1.5 text-[13px] outline-none bg-white"
                      />
                      <input
                        value={etqLoteTxt}
                        onChange={(e) => setEtqLoteTxt(e.target.value)}
                        placeholder="Lotes: 1-5, 8, 12"
                        className="w-36 rounded-md border border-[#d1d7db] px-2 py-1.5 text-[13px] outline-none bg-white"
                      />
                      <button
                        type="button"
                        className="rounded-full px-3 py-1.5 text-[12.5px] font-semibold text-white disabled:opacity-50"
                        style={{ backgroundColor: "#00a884" }}
                        disabled={
                          expandirLista(etqQuadraTxt).length === 0 ||
                          expandirLista(etqLoteTxt).length === 0
                        }
                        onClick={adicionarEtiquetaDigitada}
                      >
                        Adicionar
                      </button>
                      <span className="text-[11.5px] text-[#8696a0]">
                        vírgula = lista · tracinho = sequência (vale
                        misturar)
                      </span>
                    </div>
                  </div>
                )}
                {/* PRÉVIA obrigatória da etiqueta */}
                {etqItens.length > 0 && podeEnviar && (
                  <div
                    className="mx-2 sm:mx-3 mt-1 rounded-lg px-3 py-2 shrink-0"
                    style={{ backgroundColor: "#d9fdd3" }}
                  >
                    <div className="flex items-start gap-2">
                      <Tag
                        size={15}
                        style={{ color: "#075e54" }}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-semibold text-[#075e54]">
                          🏷️ {rotuloPrevia(etqItens)}
                          {etqEmpreendimento
                            ? ` · ${etqEmpreendimento}`
                            : ""}
                        </p>
                        <p className="text-[11.5px] text-[#3b4a54]">
                          O sistema confere TODOS no cadastro antes de
                          enviar — se algum já estiver vendido, ele avisa
                          quais são.
                        </p>
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {etqItens.map((i) => (
                            <span
                              key={`${i.quadra}-${i.lote}`}
                              className="inline-flex items-center gap-1 rounded-full bg-white/80 pl-2 pr-1 py-0.5 text-[11.5px] font-medium text-[#075e54]"
                            >
                              Q{i.quadra} · L{i.lote}
                              <button
                                type="button"
                                aria-label={`Remover Q${i.quadra} L${i.lote}`}
                                onClick={() =>
                                  alternarLoteEtiqueta(i.quadra, i.lote)
                                }
                                className="rounded-full hover:bg-black/10 p-0.5"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                          <button
                            type="button"
                            onClick={() => setEtqItens([])}
                            className="text-[11.5px] font-semibold text-[#b3261e] px-1.5 py-0.5"
                          >
                            Limpar tudo
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* barra de digitação */}
                <div
                  className="flex items-end gap-2 px-2 sm:px-3 py-2 shrink-0 max-md:pb-[max(0.5rem,env(safe-area-inset-bottom))]"
                  style={{ backgroundColor: "#f0f2f5" }}
                >
                  {podeEnviar && (
                    <button
                      type="button"
                      title="Mensagem sobre lotes (confere se já vendeu)"
                      onClick={() => setLoteAberto((v) => !v)}
                      className="rounded-full p-2.5 hover:bg-black/5 shrink-0"
                      style={{ color: etqItens.length ? "#00a884" : "#54656f" }}
                    >
                      <Tag size={22} />
                    </button>
                  )}
                  <div className="flex-1 bg-white rounded-3xl px-4 py-2 flex items-center">
                    <textarea
                      ref={areaTextoRef}
                      value={texto}
                      onChange={(e) => setTexto(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          if (editando) void confirmarEdicao();
                          else if (podeEnviar) void enviar();
                        }
                      }}
                      rows={1}
                      disabled={!podeEnviar && !editando}
                      placeholder={
                        editando
                          ? "Editar mensagem"
                          : podeEnviar
                            ? "Mensagem"
                            : "Somente leitura"
                      }
                      className="w-full resize-none outline-none text-[15px] max-h-28 bg-transparent placeholder:text-[#8696a0] disabled:opacity-60"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!texto.trim() || enviando || (!podeEnviar && !editando)}
                    onClick={() => (editando ? void confirmarEdicao() : void enviar())}
                    className="rounded-full p-3 text-white shrink-0 disabled:opacity-40 shadow"
                    style={{ backgroundColor: "#00a884" }}
                    aria-label={editando ? "Salvar edição" : "Enviar"}
                  >
                    {editando ? <Check size={20} /> : <Send size={20} />}
                  </button>
                </div>
              </>
            )}

            {/* aviso de lote(s) já vendido(s) — a conferência roda
                em TODOS os lotes da etiqueta e o aviso nomeia cada
                um (rodada Monitoramento completo) */}
            {avisoLote && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
                <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl">
                  <div
                    className="text-[16px] font-semibold"
                    style={{ color: "#b3261e" }}
                  >
                    {(avisoLote.lotesVendidos || []).length > 1
                      ? `${(avisoLote.lotesVendidos || []).length} lotes já estão vendidos`
                      : "Este lote já está vendido"}
                  </div>
                  <div className="text-[13.8px] text-[#3b4a54] mt-2 leading-relaxed space-y-1.5">
                    {(avisoLote.lotesVendidos || []).map(
                      (l: any, idx: number) => (
                        <p key={idx}>
                          <strong>
                            {l.empreendimento || avisoLote.empreendimento} ·
                            Quadra {l.quadra} · Lote {l.lote}
                          </strong>
                          <br />
                          {l.clienteNome
                            ? `Comprado por ${l.clienteNome}`
                            : "Consta como vendido no cadastro"}
                          {l.dataVenda
                            ? ` em ${new Date(l.dataVenda).toLocaleDateString("pt-BR")}`
                            : ""}
                        </p>
                      )
                    )}
                    <p>Enviar a mensagem mesmo assim?</p>
                  </div>
                  <div className="flex gap-2 mt-4">
                    <button
                      type="button"
                      className="flex-1 rounded-full py-2.5 text-[13.5px] font-semibold"
                      style={{ backgroundColor: "#e9edef", color: "#3b4a54" }}
                      onClick={() => setAvisoLote(null)}
                    >
                      Não enviar
                    </button>
                    <button
                      type="button"
                      disabled={enviando}
                      className="flex-1 rounded-full py-2.5 text-[13.5px] font-semibold text-white disabled:opacity-60"
                      style={{ backgroundColor: "#ea0038" }}
                      onClick={() => void enviar(true)}
                    >
                      Enviar mesmo assim
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* visualizador de mídia embutido (Frente 4) */}
            {midiaAberta && (
              <VisualizadorMidia
                dados={midiaAberta}
                onFechar={() => setMidiaAberta(null)}
              />
            )}

            {/* confirmar apagar */}
            {confirmarApagar && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
                <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl">
                  <div className="text-[16px] font-semibold">
                    Apagar mensagem para todos?
                  </div>
                  <p className="text-[13.8px] text-[#3b4a54] mt-2 leading-relaxed">
                    A mensagem some do WhatsApp do grupo e aqui vira
                    “mensagem apagada” — igual ao WhatsApp.
                  </p>
                  <div className="flex gap-2 mt-4">
                    <button
                      type="button"
                      className="flex-1 rounded-full py-2.5 text-[13.5px] font-semibold"
                      style={{ backgroundColor: "#e9edef", color: "#3b4a54" }}
                      onClick={() => setConfirmarApagar(null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={enviando}
                      className="flex-1 rounded-full py-2.5 text-[13.5px] font-semibold text-white disabled:opacity-60"
                      style={{ backgroundColor: "#ea0038" }}
                      onClick={() => void apagarMensagem(confirmarApagar)}
                    >
                      Apagar para todos
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
  );

  return (
    <div
      style={{ fontFamily: "'Segoe UI','Helvetica Neue',Arial,sans-serif" }}
      className="text-[#111b21]"
    >
      {/* barra da aba */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        {botaoVista("conversas", "Conversas")}
        {botaoVista(
          "conexao",
          <span className="inline-flex items-center gap-1.5">
            <QrCode size={14} /> Conexão
          </span>
        )}
        <span
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium"
          style={{
            backgroundColor: lista
              ? conectado
                ? "#e7f6f0"
                : "#fef3c7"
              : erroLista
                ? "#fdecec"
                : "#fef3c7",
            color: lista
              ? conectado
                ? "#075e54"
                : "#92400e"
              : erroLista
                ? "#b42318"
                : "#92400e",
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{
              backgroundColor: lista
                ? conectado
                  ? "#25d366"
                  : "#f59e0b"
                : erroLista
                  ? "#ea0038"
                  : "#f59e0b",
            }}
          />
          {lista
            ? conectado
              ? `Conectado${lista.conexao.numero ? ` · ${lista.conexao.numero}` : ""}`
              : "Não conectado"
            : erroLista
              ? "Erro ao verificar"
              : "Verificando…"}
        </span>
      </div>

      {vista === "conexao" && <PainelConexao isAdmin={!!eu?.isAdmin} />}

      {vista === "conversas" &&
        (ehMobile && selJid
          ? createPortal(quadroConversas, document.body)
          : quadroConversas)}
    </div>
  );
}
