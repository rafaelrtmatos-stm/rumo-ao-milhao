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
import { MarcarLote } from "../monitoramento/MarcarLote";
import {
  RESPIRO_TOPO_IOS,
  ehAppInstaladoIos,
  medidasDoQuadro,
} from "./areaSegura";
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
  Map as MapIcon,
  Clock,
  Download,
  Eye,
  FileText,
  Forward,
  History,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Mic,
  Minus,
  Paperclip,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  QrCode,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Sticker,
  Tag,
  Trash2,
  Users,
  Video,
  X,
  Star,
} from "lucide-react";
import { separarLinks } from "./links";
import { DadosMensagem, MenuMensagem, TelaGrupo, Tracinho, useSegurar, type AcaoMensagem } from "./pecasConversa";
import { BARRAS, desenharOnda, jaOuviu, marcarOuvido, ondaPronta } from "./onda";
import { avisosLigados, avisosPossiveis, desligarAvisos, ehIphone, ligarAvisos, naTelaDeInicio } from "./avisosLigacao";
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
import {
  PRELOAD_MAX_CONVERSAS,
  gravarConversaPreload,
  gravarListaPreload,
  gravarMidiaPreload,
  lerConversaPreload,
  lerListaPreload,
  lerMidiaPreload,
} from "./preloadStore";
import {
  PDF_ZOOM_MAX,
  PDF_ZOOM_MIN,
  distanciaEntrePontos,
  escalaAjuste,
  escalaDeRenderizacao,
  limitarZoom,
  rolagemAncora,
  zoomDaPinca,
  zoomDoBotao,
  zoomDoToqueDuplo,
} from "./pdfZoom";
import { rotuloListaWhatsapp } from "./rotuloLista";
import {
  alvoDaAbertura,
  contarAposPosicao,
} from "./posicaoLeitura";
// Só o administrador abre, e só então o navegador baixa.
const Transmissao = React.lazy(() => import("./Transmissao"));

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
  /** Quem mandou a última mensagem (grupo): a prévia mostra
   *  "Max: ..." igual ao WhatsApp (23/12/2026). */
  autor?: string;
  entrega?: "enviada" | "entregue" | "lida";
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
export interface MensagemItem {
  id: string;
  autor?: string;
  /** Quem escreveu no grupo: abre a conversa com a pessoa. */
  autorJid?: string;
  texto: string;
  tipoMidia: string;
  em: string;
  deMim: boolean;
  citadaId?: string;
  citada?: { id: string; autor?: string; texto: string };
  editada?: boolean;
  /** Tracinho das minhas: enviada, entregue ou lida. */
  entrega?: "enviada" | "entregue" | "lida";
  /** O que era antes de eu apagar para todos (só administrador). */
  tipoAntes?: string;
  /** Transcrição do áudio já gravada no servidor (Frente 4). */
  transcricao?: string;
  /** Nome do arquivo de um documento (Frente 4). */
  nomeArquivo?: string;
  /** Tipo (mimetype) do documento — é ele que diz se é PDF
   *  quando o arquivo chegou SEM nome (23/12/2026). */
  mimeArquivo?: string;
  /** Reações na mensagem (23/12/2026): deMim = a minha conta. */
  reacoes?: Array<{ emoji: string; nome?: string; deMim: boolean }>;
}
interface ConversaResp {
  ok: boolean;
  jid: string;
  tipo: "grupo" | "cliente";
  nome: string;
  fotoUrl?: string | null;
  participantes?: number;
  vinculo?: string;
  /** Grupo do Monitoramento: tem mapa para marcar lote. */
  monitorado?: boolean;
  /** Telefone da conversa individual. */
  numero?: string;
  possoResponder: boolean;
  conectado: boolean;
  mensagens: MensagemItem[];
}

// ── Cache local da aba (Frente 6, 23/12/2026) ────────────────
// Queixa dele: "o WhatsApp não fica carregado igual ao do CRM —
// eu abro e depois vem carregando". Igual ao CRM: a lista e as
// conversas abrem DO CACHE (localStorage) na hora, e a rede
// atualiza em segundo plano, sem tela de carregamento. O cache é
// POR USUÁRIO (a chave leva o id do token de login — só pra
// separar os caches no mesmo aparelho; quem manda no que pode
// ver continua sendo o servidor, a cada atualização).
// REFORÇO (23/12/2026, mesma data, queixa "não fica salvo"): o
// localStorage acima virou só a pintura imediata/fallback — a
// guarda FORTE é o preload em IndexedDB (preloadStore.ts): lista
// + 15 conversas + os BYTES das mídias (foto/PDF/áudio, teto de
// 40 MB com LRU), que o iOS não apaga junto do localStorage.
function usuarioIdDoToken(): string {
  try {
    const token =
      localStorage.getItem("rumo_auth_token") ||
      localStorage.getItem("token") ||
      "";
    const parte = token.split(".")[1];
    if (!parte) return "";
    const json = JSON.parse(
      atob(parte.replace(/-/g, "+").replace(/_/g, "/"))
    );
    return String(json?.id || json?.sub || json?.userId || json?.email || "");
  } catch {
    return "";
  }
}
function chaveCacheLista(): string {
  const uid = usuarioIdDoToken();
  return uid ? `rumo-wa-cache-lista-v1:${uid}` : "";
}
function chaveCacheConvs(): string {
  const uid = usuarioIdDoToken();
  return uid ? `rumo-wa-cache-conversas-v1:${uid}` : "";
}
function lerCacheLista(): ListaResp | null {
  try {
    const chave = chaveCacheLista();
    if (!chave) return null;
    const bruto = localStorage.getItem(chave);
    if (!bruto) return null;
    const j = JSON.parse(bruto);
    if (j && Array.isArray(j.grupos) && Array.isArray(j.clientes) && j.eu) {
      return j as ListaResp;
    }
  } catch {
    /* cache inválido: ignora */
  }
  return null;
}
function salvarCacheLista(lista: ListaResp) {
  try {
    const chave = chaveCacheLista();
    if (!chave) return;
    localStorage.setItem(chave, JSON.stringify(lista));
  } catch {
    /* armazenamento cheio/indisponível: a aba segue sem cache */
  }
}
type CacheConvsSalvas = Record<
  string,
  { salvaEm: string; conversa: ConversaResp }
>;
function lerCacheConvs(): CacheConvsSalvas {
  try {
    const chave = chaveCacheConvs();
    if (!chave) return {};
    const bruto = localStorage.getItem(chave);
    if (!bruto) return {};
    const j = JSON.parse(bruto);
    if (j && typeof j === "object") return j as CacheConvsSalvas;
  } catch {
    /* cache inválido: ignora */
  }
  return {};
}
function salvarCacheConversa(conversa: ConversaResp) {
  try {
    const chave = chaveCacheConvs();
    if (!chave) return;
    const mapa = lerCacheConvs();
    mapa[conversa.jid] = {
      salvaEm: new Date().toISOString(),
      conversa,
    };
    // Guarda só as conversas mais recentes (localStorage é
    // pequeno; mídia não mora aqui — só os metadados das bolhas).
    // Os BYTES das mídias moram no preload de IndexedDB
    // (preloadStore.ts, 23/12/2026), que é a guarda forte.
    const ordenadas = Object.entries(mapa).sort((a, b) =>
      String(b[1].salvaEm).localeCompare(String(a[1].salvaEm))
    );
    const enxuto: CacheConvsSalvas = {};
    for (const [jid, item] of ordenadas.slice(0, PRELOAD_MAX_CONVERSAS))
      enxuto[jid] = item;
    localStorage.setItem(chave, JSON.stringify(enxuto));
  } catch {
    /* sem cache: a aba segue normal */
  }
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
// Rótulo do canto da conversa na lista (23/12/2026): a regra é a
// do WhatsApp — HOJE mostra a hora da última mensagem, ONTEM vira
// "Ontem" e passou disso é a DATA (DD/MM/AAAA), no fuso
// America/Santarem. A função pura mora em rotuloLista.ts (testada);
// antes esta versão local mostrava o dia da semana por até 7 dias
// e o ano com 2 dígitos, contra o pedido do Rafael.
function rotuloLista(iso?: string): string {
  return rotuloListaWhatsapp(iso);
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

export const ROTULO_MIDIA: Record<string, string> = {
  imagem: "Foto",
  video: "Vídeo",
  audio: "Áudio",
  documento: "Documento",
  figurinha: "Figurinha",
  apagada: "Mensagem apagada",
};
function previaTexto(u?: UltimaMsg, ehGrupo = false): string {
  if (!u) return "Sem mensagens ainda";
  // Grupo: prefixo com o PRIMEIRO NOME de quem mandou, igual ao
  // WhatsApp ("Max: Lote 60, 59, ...") — 23/12/2026.
  const prefixo =
    ehGrupo && u.autor && !u.deMim
      ? `${u.autor.trim().split(/\s+/)[0]}: `
      : "";
  if (u.tipoMidia === "apagada") return `${prefixo}Mensagem apagada`;
  if (u.tipoMidia && u.tipoMidia !== "texto" && ROTULO_MIDIA[u.tipoMidia]) {
    return u.texto
      ? `${prefixo}${ROTULO_MIDIA[u.tipoMidia]} · ${u.texto}`
      : `${prefixo}${ROTULO_MIDIA[u.tipoMidia]}`;
  }
  return `${prefixo}${u.texto || "Mensagem"}`;
}
function IconeMidia({ tipo, size = 14 }: { tipo: string; size?: number }) {
  if (tipo === "imagem") return <ImageIcon size={size} />;
  if (tipo === "video") return <Video size={size} />;
  if (tipo === "audio") return <Mic size={size} />;
  if (tipo === "documento") return <FileText size={size} />;
  if (tipo === "figurinha") return <Sticker size={size} />;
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
export function Avatar({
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

// ── Bytes da mídia no preload (IndexedDB, 23/12/2026) ──────
// A primeira exibição de uma mídia baixa da rede pela URL
// assinada (comportamento anterior) e guarda os BYTES no preload
// por trás; da segunda em diante, a bolha monta uma object URL do
// aparelho e abre NA HORA, sem rede — é isso que faz a conversa
// "ficar salva" de verdade, inclusive foto/PDF/áudio.
const urlsObjetoMidia = new Map<string, string>();
const guardandoMidia = new Set<string>();

function urlObjetoMidia(chave: string, blob: Blob): string {
  let u = urlsObjetoMidia.get(chave);
  if (!u) {
    u = URL.createObjectURL(blob);
    urlsObjetoMidia.set(chave, u);
  }
  return u;
}

function guardarBytesMidia(jid: string, mensagemId: string, url: string) {
  const uid = usuarioIdDoToken();
  if (!uid) return;
  const chave = `${jid}:${mensagemId}`;
  if (guardandoMidia.has(chave)) return;
  guardandoMidia.add(chave);
  fetch(url)
    .then((r) => (r.ok ? r.blob() : null))
    .then((blob) => {
      if (blob) void gravarMidiaPreload(uid, jid, mensagemId, blob);
    })
    .catch(() => {})
    .finally(() => guardandoMidia.delete(chave));
}

export function useMidiaUrl(jid: string | null, mensagemId: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    setUrl(null);
    setErro(false);
    if (!jid || !mensagemId) return;
    (async () => {
      // 1) Preload (IndexedDB): bytes guardados → object URL na
      // hora, sem rede.
      const uid = usuarioIdDoToken();
      if (uid) {
        const blob = await lerMidiaPreload(uid, jid, mensagemId).catch(
          () => null
        );
        if (!vivo) return;
        if (blob) {
          setUrl(urlObjetoMidia(`${jid}:${mensagemId}`, blob));
          return;
        }
      }
      // 2) Rede: URL assinada curta (como antes) + guarda os
      // bytes no preload por trás, pra próxima abertura.
      try {
        const u = await pedirUrlMidia(jid, mensagemId);
        if (!vivo) return;
        setUrl(u);
        guardarBytesMidia(jid, mensagemId, u);
      } catch {
        if (vivo) setErro(true);
      }
    })();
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
          <div className="h-[130px] w-full flex flex-col items-center justify-center gap-1.5 px-3 text-center text-[#8696a0]">
            {falhou ? <Clock size={26} /> : <Loader2 size={20} className="animate-spin" />}
            <span className="text-[10.5px] font-medium leading-snug">
              {falhou
                ? "Aguardando conexão — a prévia chega quando o WhatsApp reconectar"
                : "Carregando prévia…"}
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

// ── Leitor de PDF do visualizador (pdfjs, 23/12/2026) ────────
// Pedido do Rafael: ao abrir a prévia do PDF, o zoom é SÓ no PDF
// — "não na caixa, não no aplicativo". O iframe antigo não dava
// zoom útil no documento no iPhone (e a trava global de viewport
// do app continua intocada: sem zoom fora dos mapas). Aqui as
// páginas são canvas do pdfjs empilhados na vertical; PINÇA,
// botões +/− e TOQUE DUPLO mudam a escala e re-renderizam nítido;
// arrastar com um dedo desloca o documento (pan pela rolagem da
// caixa). Todo o gesto fica CONTIDO neste contêiner
// (touch-action: none + pointer events próprios): a página de
// trás e o app não se movem nem ganham zoom. A matemática pura
// (escala/âncora/limites) mora em pdfZoom.ts. Os bytes vêm da
// MESMA url que o visualizador recebe (endpoint de mídia ou
// object URL do preload) — fetch + pdfjs, como na miniatura.
interface PaginaPdfInfo {
  numero: number;
  largura: number; // pontos do PDF (escala 1)
  altura: number;
}

type GestoPdf =
  | {
      tipo: "pan";
      iniX: number;
      iniY: number;
      rolX: number;
      rolY: number;
      moveu: boolean;
    }
  | {
      tipo: "pinca";
      distIni: number;
      zoomIni: number;
      centroX: number;
      centroY: number;
    };

function LeitorPdf({ url }: { url: string }) {
  const caixaRef = useRef<HTMLDivElement | null>(null);
  const conteudoRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const docRef = useRef<any>(null);
  const tarefasRef = useRef<any[]>([]);
  const geracaoRef = useRef(0);
  const ponteirosRef = useRef(new Map<number, { x: number; y: number }>());
  const gestoRef = useRef<GestoPdf | null>(null);
  const alvoPincaRef = useRef(1);
  const ultimoToqueRef = useRef<{ t: number; x: number; y: number } | null>(
    null
  );
  const [estado, setEstado] = useState<"carregando" | "pronto" | "erro">(
    "carregando"
  );
  const [erro, setErro] = useState("");
  const [paginas, setPaginas] = useState<PaginaPdfInfo[]>([]);
  const [zoom, setZoom] = useState(1);
  const [larguraCaixa, setLarguraCaixa] = useState(0);

  // Largura da caixa (base da escala de encaixe), seguindo o
  // tamanho da tela.
  useEffect(() => {
    const el = caixaRef.current;
    if (!el) return;
    const medir = () => setLarguraCaixa(el.clientWidth);
    medir();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", medir);
      return () => window.removeEventListener("resize", medir);
    }
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Carrega os bytes e o documento (uma vez por url).
  useEffect(() => {
    let vivo = true;
    setEstado("carregando");
    setErro("");
    setPaginas([]);
    setZoom(1);
    (async () => {
      try {
        const pdfjs: any = await import("pdfjs-dist");
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = (
            await import("pdfjs-dist/build/pdf.worker.min.js?url")
          ).default;
        }
        const resp = await fetch(url);
        if (!resp.ok) {
          const j = await resp.json().catch(() => null);
          throw new Error(
            j?.error || `O servidor respondeu HTTP ${resp.status}.`
          );
        }
        const dados = new Uint8Array(await resp.arrayBuffer());
        const doc = await pdfjs.getDocument({ data: dados }).promise;
        if (!vivo) {
          try {
            doc.destroy();
          } catch {
            /* sem problema */
          }
          return;
        }
        docRef.current = doc;
        const lista: PaginaPdfInfo[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const pg = await doc.getPage(n);
          const vp = pg.getViewport({ scale: 1 });
          lista.push({ numero: n, largura: vp.width, altura: vp.height });
        }
        if (!vivo) return;
        setPaginas(lista);
        setEstado("pronto");
      } catch (e) {
        if (vivo) {
          setErro(
            e instanceof Error && e.message
              ? e.message
              : "Não foi possível abrir o PDF agora."
          );
          setEstado("erro");
        }
      }
    })();
    return () => {
      vivo = false;
      if (docRef.current) {
        try {
          docRef.current.destroy();
        } catch {
          /* sem problema */
        }
        docRef.current = null;
      }
    };
  }, [url]);

  // Renderiza as páginas no zoom atual (re-renderiza nítido a
  // cada zoom confirmado; durante a pinça vale o transform).
  useEffect(() => {
    if (estado !== "pronto" || larguraCaixa <= 0) return;
    const doc = docRef.current;
    if (!doc) return;
    const geracao = ++geracaoRef.current;
    for (const t of tarefasRef.current) {
      try {
        t.cancel();
      } catch {
        /* sem problema */
      }
    }
    tarefasRef.current = [];
    let cancelado = false;
    (async () => {
      for (const info of paginas) {
        if (cancelado || geracao !== geracaoRef.current) return;
        const canvas = canvasRefs.current[info.numero - 1];
        if (!canvas) continue;
        try {
          const pg = await doc.getPage(info.numero);
          if (cancelado || geracao !== geracaoRef.current) return;
          const escala = escalaDeRenderizacao(
            escalaAjuste(info.largura, larguraCaixa),
            zoom,
            window.devicePixelRatio || 1
          );
          const vp = pg.getViewport({ scale: escala });
          canvas.width = Math.floor(vp.width);
          canvas.height = Math.floor(vp.height);
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          const tarefa = pg.render({ canvasContext: ctx, viewport: vp });
          tarefasRef.current.push(tarefa);
          await tarefa.promise;
        } catch {
          /* página que falhou (ou render cancelado) não derruba
             o documento */
        }
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [estado, paginas, zoom, larguraCaixa]);

  // Aplica um zoom novo mantendo o ponto sob o centro do gesto
  // (ou do visor) parado.
  const aplicarZoom = useCallback(
    (novoZoom: number, centroX?: number, centroY?: number) => {
      const alvo = limitarZoom(novoZoom);
      const caixa = caixaRef.current;
      if (!caixa || alvo === zoom) {
        setZoom(alvo);
        return;
      }
      const cx = centroX ?? caixa.clientWidth / 2;
      const cy = centroY ?? caixa.clientHeight / 2;
      const rolX = rolagemAncora(caixa.scrollLeft, cx, zoom, alvo);
      const rolY = rolagemAncora(caixa.scrollTop, cy, zoom, alvo);
      setZoom(alvo);
      requestAnimationFrame(() => {
        caixa.scrollLeft = rolX;
        caixa.scrollTop = rolY;
      });
    },
    [zoom]
  );

  const aoApertar = (e: React.PointerEvent) => {
    const caixa = caixaRef.current;
    if (!caixa || estado !== "pronto") return;
    try {
      caixa.setPointerCapture(e.pointerId);
    } catch {
      /* captura é reforço, não requisito */
    }
    ponteirosRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ponteirosRef.current.size === 1) {
      gestoRef.current = {
        tipo: "pan",
        iniX: e.clientX,
        iniY: e.clientY,
        rolX: caixa.scrollLeft,
        rolY: caixa.scrollTop,
        moveu: false,
      };
    } else if (ponteirosRef.current.size === 2) {
      const [p1, p2] = [...ponteirosRef.current.values()];
      const rect = caixa.getBoundingClientRect();
      alvoPincaRef.current = zoom;
      gestoRef.current = {
        tipo: "pinca",
        distIni: distanciaEntrePontos(p1.x, p1.y, p2.x, p2.y),
        zoomIni: zoom,
        centroX: (p1.x + p2.x) / 2 - rect.left,
        centroY: (p1.y + p2.y) / 2 - rect.top,
      };
    }
  };

  const aoMover = (e: React.PointerEvent) => {
    const caixa = caixaRef.current;
    const gesto = gestoRef.current;
    if (!caixa || !gesto || estado !== "pronto") return;
    if (!ponteirosRef.current.has(e.pointerId)) return;
    ponteirosRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesto.tipo === "pan") {
      const dx = e.clientX - gesto.iniX;
      const dy = e.clientY - gesto.iniY;
      if (Math.abs(dx) + Math.abs(dy) > 6) gesto.moveu = true;
      if (gesto.moveu) {
        caixa.scrollLeft = gesto.rolX - dx;
        caixa.scrollTop = gesto.rolY - dy;
      }
      return;
    }
    const [p1, p2] = [...ponteirosRef.current.values()];
    if (!p1 || !p2) return;
    const dist = distanciaEntrePontos(p1.x, p1.y, p2.x, p2.y);
    const alvo = zoomDaPinca(gesto.zoomIni, gesto.distIni, dist);
    alvoPincaRef.current = alvo;
    const conteudo = conteudoRef.current;
    if (conteudo) {
      // Feedback ao vivo: escala visual sobre o zoom confirmado;
      // ao soltar, o zoom de verdade entra e re-renderiza nítido.
      conteudo.style.transformOrigin = `${caixa.scrollLeft + gesto.centroX}px ${caixa.scrollTop + gesto.centroY}px`;
      conteudo.style.transform = `scale(${alvo / zoom})`;
    }
  };

  const aoSoltar = (e: React.PointerEvent) => {
    const caixa = caixaRef.current;
    const gesto = gestoRef.current;
    ponteirosRef.current.delete(e.pointerId);
    if (!caixa || !gesto) return;
    if (gesto.tipo === "pinca") {
      if (ponteirosRef.current.size < 2) {
        const conteudo = conteudoRef.current;
        if (conteudo) conteudo.style.transform = "";
        gestoRef.current = null;
        aplicarZoom(alvoPincaRef.current, gesto.centroX, gesto.centroY);
      }
      return;
    }
    // Toque curto e sem arrastar: dois seguidos = toque duplo.
    if (!gesto.moveu) {
      const agora = Date.now();
      const ult = ultimoToqueRef.current;
      if (
        ult &&
        agora - ult.t < 300 &&
        distanciaEntrePontos(ult.x, ult.y, e.clientX, e.clientY) < 40
      ) {
        const rect = caixa.getBoundingClientRect();
        aplicarZoom(
          zoomDoToqueDuplo(zoom),
          e.clientX - rect.left,
          e.clientY - rect.top
        );
        ultimoToqueRef.current = null;
      } else {
        ultimoToqueRef.current = { t: agora, x: e.clientX, y: e.clientY };
      }
    }
    if (ponteirosRef.current.size === 0) gestoRef.current = null;
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col">
      <div
        ref={caixaRef}
        className="flex-1 min-h-0 overflow-auto"
        style={{ touchAction: "none", backgroundColor: "#525659" }}
        onPointerDown={aoApertar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
      >
        {estado === "pronto" && (
          <div
            ref={conteudoRef}
            className="flex flex-col items-center gap-3 py-3"
            style={{ minWidth: "100%", width: "max-content", margin: "0 auto" }}
          >
            {paginas.map((info) => {
              const ajuste = escalaAjuste(info.largura, larguraCaixa);
              const w = Math.max(
                1,
                Math.floor(info.largura * ajuste * zoom)
              );
              const h = Math.max(
                1,
                Math.floor(info.altura * ajuste * zoom)
              );
              return (
                <canvas
                  key={info.numero}
                  ref={(el) => {
                    canvasRefs.current[info.numero - 1] = el;
                  }}
                  style={{ width: w, height: h }}
                  className="bg-white shadow-lg block"
                />
              );
            })}
          </div>
        )}
      </div>
      {estado === "carregando" && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center text-center"
          style={{ color: "#e9edef", backgroundColor: "#525659" }}
        >
          <Loader2 size={30} className="mx-auto mb-3 animate-spin" />
          <p className="text-[14px]">Abrindo o PDF…</p>
        </div>
      )}
      {estado === "erro" && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center text-center px-4"
          style={{ color: "#e9edef", backgroundColor: "#525659" }}
        >
          <Clock size={40} className="mx-auto mb-3 opacity-80" />
          <p className="text-[14.5px] font-medium leading-snug max-w-sm">
            {erro}
          </p>
        </div>
      )}
      {estado === "pronto" && (
        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full px-1.5 py-1 shadow-lg"
          style={{ backgroundColor: "rgba(31,44,52,0.94)", color: "#e9edef" }}
        >
          <button
            type="button"
            onClick={() => aplicarZoom(zoomDoBotao(zoom, -1))}
            disabled={zoom <= PDF_ZOOM_MIN}
            className="rounded-full p-2 hover:bg-white/10 disabled:opacity-40"
            aria-label="Diminuir o zoom do PDF"
          >
            <Minus size={17} />
          </button>
          <button
            type="button"
            onClick={() => aplicarZoom(PDF_ZOOM_MIN)}
            className="min-w-[54px] rounded-full px-1 py-1.5 text-[12.5px] font-semibold hover:bg-white/10"
            title="Voltar o PDF ao tamanho da tela"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => aplicarZoom(zoomDoBotao(zoom, 1))}
            disabled={zoom >= PDF_ZOOM_MAX}
            className="rounded-full p-2 hover:bg-white/10 disabled:opacity-40"
            aria-label="Aumentar o zoom do PDF"
          >
            <Plus size={17} />
          </button>
        </div>
      )}
    </div>
  );
}

// Visualizador de arquivo DENTRO do sistema (o PDF abre aqui, sem
// precisar baixar — o botão de baixar fica no cabeçalho dele).
// PDF: antes de montar o leitor, confere se os bytes EXISTEM
// (pedido de 1 byte por Range). Sem essa conferência, arquivo sem
// cópia guardada e com o WhatsApp desconectado abria uma tela em
// branco (a resposta de erro em JSON não renderiza) — agora a
// tela mostra a mensagem honesta do servidor. Com os bytes
// confirmados, quem abre é o LeitorPdf (pdfjs, zoom só no PDF).
function VisualizadorMidia({
  dados,
  onFechar,
}: {
  dados: MidiaAberta;
  onFechar: () => void;
}) {
  // Mídia vinda do preload chega como object URL (blob:) — nela
  // não existe o parâmetro baixar=1 do servidor; o próprio href
  // com o atributo download já salva o arquivo com o nome certo.
  const baixarUrl = dados.url.startsWith("blob:")
    ? dados.url
    : `${dados.url}${dados.url.includes("?") ? "&" : "?"}baixar=1`;
  const [pdfEstado, setPdfEstado] = useState<"verificando" | "ok" | "erro">(
    "verificando"
  );
  const [pdfErro, setPdfErro] = useState("");
  useEffect(() => {
    if (dados.tipo !== "pdf") return;
    let vivo = true;
    setPdfEstado("verificando");
    setPdfErro("");
    fetch(dados.url, { headers: { Range: "bytes=0-0" } })
      .then(async (r) => {
        if (!vivo) return;
        if (r.ok) {
          setPdfEstado("ok");
          return;
        }
        const j = await r.json().catch(() => null);
        setPdfErro(j?.error || `O servidor respondeu HTTP ${r.status}.`);
        setPdfEstado("erro");
      })
      .catch(() => {
        if (vivo) {
          setPdfErro("Não foi possível falar com o servidor agora.");
          setPdfEstado("erro");
        }
      });
    return () => {
      vivo = false;
    };
  }, [dados.tipo, dados.url]);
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
      {dados.tipo === "pdf" && pdfEstado === "ok" ? (
        <LeitorPdf url={dados.url} />
      ) : (
      <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4">
        {dados.tipo === "pdf" ? (
          pdfEstado === "verificando" ? (
            <div className="text-center" style={{ color: "#e9edef" }}>
              <Loader2 size={30} className="mx-auto mb-3 animate-spin" />
              <p className="text-[14px]">Abrindo o PDF…</p>
            </div>
          ) : (
            <div className="text-center max-w-sm px-4" style={{ color: "#e9edef" }}>
              <Clock size={40} className="mx-auto mb-3 opacity-80" />
              <p className="text-[14.5px] font-medium leading-snug">{pdfErro}</p>
            </div>
          )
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
      )}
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
  fotoUrl,
  onPedirTranscricao,
}: {
  jid: string;
  msg: MensagemItem;
  minha: boolean;
  fotoUrl?: string | null;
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
  const progresso = duracao > 0 ? Math.min(1, atual / duracao) : 0;
  const [ouvido, setOuvido] = useState(() => minha || jaOuviu(msg.id, msg.em));
  const [onda, setOnda] = useState<number[] | undefined>(() => ondaPronta(msg.id));
  // O desenho do som sai dos bytes já guardados no aparelho: não baixa de novo.
  useEffect(() => {
    if (!url || onda) return;
    let vivo = true;
    let vezes = 0;
    let t: ReturnType<typeof setTimeout>;
    const tentar = async () => {
      const uid = usuarioIdDoToken();
      const bytes = uid ? await lerMidiaPreload(uid, jid, msg.id).catch(() => null) : null;
      if (!vivo) return;
      if (bytes) {
        const b = await desenharOnda(msg.id, bytes);
        if (vivo && b) setOnda(b);
      } else if (++vezes < 4) t = setTimeout(tentar, 2500);
    };
    void tentar();
    return () => { vivo = false; clearTimeout(t); };
  }, [url, jid, msg.id]);
  const cor = ouvido ? "#1296d4" : "#12b76a";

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
    <div className="w-[272px] max-w-full pb-3">
      <div className={`flex items-center gap-2 pt-1 ${minha ? "flex-row-reverse" : ""}`}>
        <div className={`flex-1 min-w-0 flex items-center gap-1.5`}>
          <button
            type="button"
            onClick={alternar}
            disabled={!url}
            className="w-10 h-11 flex items-center justify-center shrink-0 disabled:opacity-50"
            style={{ color: "#54656f" }}
            aria-label={tocando ? "Pausar áudio" : "Ouvir áudio"}
          >
            {!url && !erro ? (
              <Loader2 size={20} className="animate-spin" />
            ) : tocando ? (
              <Pause size={26} fill="currentColor" />
            ) : (
              <Play size={26} fill="currentColor" />
            )}
          </button>
          <div className="flex-1 min-w-0">
            <div
              className="relative h-8 flex items-center justify-between cursor-pointer"
              onClick={(e) => {
                const el = audioRef.current;
                if (!el || !duracao) return;
                const rect = e.currentTarget.getBoundingClientRect();
                el.currentTime = Math.max(0, Math.min(duracao, ((e.clientX - rect.left) / rect.width) * duracao));
              }}
            >
              {Array.from({ length: BARRAS }, (_, i) => (
                <span
                  key={i}
                  className="rounded-full"
                  style={{ width: 2.5, height: Math.round(4 + (onda?.[i] ?? 0) * 24), backgroundColor: i / BARRAS < progresso ? cor : "#aab4b9" }}
                />
              ))}
              <span className="absolute w-3 h-3 rounded-full -ml-1.5" style={{ left: `${progresso * 100}%`, backgroundColor: cor }} />
            </div>
            <div className="text-[11.5px] leading-none" style={{ color: "#667781" }}>
              {erro ? "Áudio indisponível" : fmtTempoAudio(tocando || atual > 0 ? atual : duracao)}
            </div>
          </div>
        </div>
        <div className="relative shrink-0">
          <Avatar nome={msg.autor || (minha ? "Você" : "?")} fotoUrl={fotoUrl} size={50} />
          <Mic
            size={21}
            fill="currentColor"
            className={`absolute -bottom-1 ${minha ? "-right-1.5" : "-left-1.5"}`}
            style={{ color: cor, filter: `drop-shadow(0 0 1.5px ${minha ? "#d9fdd3" : "#fff"}) drop-shadow(0 0 1.5px ${minha ? "#d9fdd3" : "#fff"})` }}
            aria-label={ouvido ? "Ouvido" : "Ainda não ouvido"}
          />
        </div>
      </div>
      {url && (
        <audio
          ref={audioRef}
          src={url}
          preload="metadata"
          onPlay={() => {
            setTocando(true);
            setOuvido(true);
            if (!minha) marcarOuvido(msg.id);
          }}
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
  fotoAudio,
  onAbrirMidia,
  onPedirTranscricao,
}: {
  jid: string | null;
  msg: MensagemItem;
  minha: boolean;
  fotoAudio?: string | null;
  onAbrirMidia?: (dados: MidiaAberta) => void;
  onPedirTranscricao?: (msg: MensagemItem) => Promise<string>;
}) {
  // PDF se reconhece pelo TIPO do arquivo (mimetype que o
  // servidor guarda), não só pelo nome: documento que chega sem
  // nome (caso real da Realiza, 23/12/2026) mostrava "Documento"
  // genérico e o visualizador negava a prévia, igual não sendo
  // PDF — o CRM Rafa reconhece pelo tipo, aqui passa a ser igual.
  const ehPdf =
    msg.tipoMidia === "documento" &&
    ((msg.mimeArquivo || "").toLowerCase().includes("pdf") ||
      /\.pdf$/i.test(msg.nomeArquivo || ""));
  const precisaUrl =
    msg.tipoMidia === "imagem" ||
    msg.tipoMidia === "video" ||
    msg.tipoMidia === "documento" ||
    msg.tipoMidia === "figurinha";
  const { url, erro } = useMidiaUrl(
    precisaUrl ? jid : null,
    precisaUrl ? msg.id : null
  );

  if (msg.tipoMidia === "audio") {
    return jid ? (
      <BolhaAudio jid={jid} msg={msg} minha={minha} fotoUrl={fotoAudio} onPedirTranscricao={onPedirTranscricao} />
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
  if (msg.tipoMidia === "figurinha") {
    return (
      <div className="pb-1">
        {url ? (
          <img
            src={url}
            alt="Figurinha"
            className="w-[140px] h-[140px] object-contain"
            loading="lazy"
          />
        ) : (
          <div className="w-[140px] h-[140px] rounded-lg bg-[#f0f2f5] flex items-center justify-center text-[#8696a0]">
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
  onAbrirMidia,
  onPedirTranscricao,
  onAutor,
  fixada,
  favorita,
  fotoAudio,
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
  onAbrirMidia?: (dados: MidiaAberta) => void;
  onPedirTranscricao?: (msg: MensagemItem) => Promise<string>;
  /** Toque no nome de quem escreveu (só administrador). */
  onAutor?: (msg: MensagemItem) => void;
  /** Esta mensagem é a fixada da conversa. */
  fixada?: boolean;
  favorita?: boolean;
  fotoAudio?: string | null;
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
      msg.tipoMidia === "documento" ||
      msg.tipoMidia === "figurinha");
  // Apagada por mim: só eu ainda vejo o que era.
  const vista: MensagemItem = apagada && msg.tipoAntes ? { ...msg, tipoMidia: msg.tipoAntes } : msg;
  const guardada = apagada && (!!msg.texto || (!!msg.tipoAntes && msg.tipoAntes !== "texto"));
  const segurar = useSegurar(() => { if (!apagada) onMenu(msg.id); });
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
          className="relative rounded-lg px-2 pt-1.5 pb-1 shadow-sm max-md:select-none"
          {...segurar}
          style={{
            WebkitTouchCallout: "none",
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
              {onAutor && msg.autorJid ? (
                <button type="button" className="py-1 -my-1 text-left active:underline" onClick={() => onAutor(msg)} aria-label={`Conversar com ${msg.autor}`}>
                  {msg.autor}
                </button>
              ) : (
                msg.autor
              )}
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
          {guardada && (
            <div className="pb-1 mb-1 border-b border-black/10">
              {vista.tipoMidia !== "texto" && vista.tipoMidia !== "apagada" && (
                <ConteudoMidia jid={jid ?? null} msg={vista} minha={minha} fotoAudio={fotoAudio} onAbrirMidia={onAbrirMidia} />
              )}
              {msg.texto && <div className="text-[14.2px] leading-[19px] whitespace-pre-wrap break-words"><TextoComLinks texto={msg.texto} /></div>}
            </div>
          )}
          {apagada ? (
            <div
              className="flex items-center gap-1.5 italic text-[14px] pr-12 pb-1"
              style={{ color: "#8696a0" }}
            >
              <Ban size={15} />
              <span>{minha ? "Você apagou para todos." : "Mensagem apagada"}{guardada ? " Só você vê." : ""}</span>
            </div>
          ) : (
            <>
              {ehMidiaVisivel ? (
                <ConteudoMidia
                  jid={jid ?? null}
                  msg={msg}
                  minha={minha}
                  fotoAudio={fotoAudio}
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
                  {apagada ? msg.texto : <TextoComLinks texto={msg.texto} />}
                  {/* espaço pro relógio dentro da bolha */}
                  <span className="inline-block w-16" />
                </div>
              )}
            </>
          )}
          {fixada && !apagada && (
            <div
              className="absolute top-1 right-6 flex items-center"
              style={{ color: "#8696a0" }}
              title="Mensagem fixada"
            >
              <Pin size={11} />
            </div>
          )}
          {msg.reacoes && msg.reacoes.length > 0 && !apagada && (
            <div className="flex flex-wrap gap-1 mt-0.5 mb-3.5">
              {Object.entries(
                msg.reacoes.reduce<Record<string, number>>((acc, r) => {
                  acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                  return acc;
                }, {})
              ).map(([emoji, n]) => (
                <span
                  key={emoji}
                  className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[12px] leading-none shadow-sm"
                  style={{ backgroundColor: "rgba(0,0,0,0.07)" }}
                  title={(msg.reacoes || [])
                    .filter((r) => r.emoji === emoji)
                    .map((r) => r.nome || (r.deMim ? "Você" : ""))
                    .filter(Boolean)
                    .join(", ")}
                >
                  {emoji}
                  {n > 1 && <span className="text-[11px] font-semibold">{n}</span>}
                </span>
              ))}
            </div>
          )}
          <div
            className="absolute bottom-1 right-2 flex items-center gap-1"
            style={{ color: "#667781" }}
          >
            {favorita && !apagada && <Star size={12} fill="currentColor" aria-label="Favorita" />}
            {msg.editada && !apagada && (
              <span className="text-[11px]">editada</span>
            )}
            <span className="text-[11px] leading-none">{horaCurta(msg.em)}</span>
            {minha && !apagada && <Tracinho entrega={msg.entrega} />}
          </div>
          {/* botão do menu da mensagem */}
          {!apagada && (
            <button
              type="button"
              aria-label="Opções da mensagem"
              onClick={() => onMenu(msg.id)}
              className="absolute top-0.5 right-0.5 rounded-full p-0.5 opacity-70 hover:opacity-100 max-md:hidden"
              style={{
                color: "#54656f",
                backgroundColor: minha ? "#d9fdd3" : "#ffffff",
              }}
            >
              <ChevronDown size={16} />
            </button>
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
interface AlvoImportacao { jid: string; codigo?: string }
function SecaoImportarHistorico() {
  const [rodando, setRodando] = useState(false);
  const [feito, setFeito] = useState<number | null>(null);
  const [ate, setAte] = useState("");
  const [falhas, setFalhas] = useState<AlvoImportacao[]>([]);
  const [erro, setErro] = useState("");
  const pedirImportacao = async (corpo: Record<string, unknown>) => {
    const r = await authFetch("/api/whatsapp/importar-historico", { method: "POST", body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || "Não consegui importar agora.");
    return j;
  };
  const importar = async (so?: AlvoImportacao[]) => {
    setRodando(true);
    setErro("");
    setFalhas([]);
    setFeito(0);
    if (!so) setAte("");
    try {
      const alvos: AlvoImportacao[] = so || (await pedirImportacao({ listar: true })).alvos || [];
      const ruins: AlvoImportacao[] = [];
      let proximo = 0;
      let prontos = 0;
      // Três conversas por vez: são centenas.
      const trabalhar = async () => {
        while (proximo < alvos.length) {
          const alvo = alvos[proximo++];
          try {
            // Conversa grande vem em pedaços (no máximo 6 por conversa).
            for (let volta = 0; volta < 6; volta++) {
              const j = await pedirImportacao({ jid: alvo.jid, codigo: alvo.codigo });
              if (j.maisAntiga) setAte((a) => (!a || j.maisAntiga < a ? j.maisAntiga : a));
              if (!j.restaram) break;
            }
          } catch {
            ruins.push(alvo);
          }
          setFeito(Math.floor((++prontos / alvos.length) * 100));
        }
      };
      await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
      setFeito(100);
      setFalhas(ruins);
    } catch (e: any) {
      setFeito(null);
      setErro(e?.message || "Não consegui importar agora.");
    } finally {
      setRodando(false);
    }
  };
  return (
    <section className="rounded-md border border-black/10 bg-white p-4">
      <div className="font-semibold text-[17px]">Importar histórico</div>
      <button
        type="button"
        disabled={rodando}
        onClick={() => void importar()}
        className="mt-3 w-full rounded-full min-h-[48px] text-[15px] font-semibold"
        style={rodando ? { backgroundColor: "#e9edef", color: "#54656f" } : { backgroundColor: "#00a884", color: "#fff" }}
      >
        {rodando ? "Importando…" : "Importar histórico"}
      </button>
      {feito !== null && (
        <>
          <div className="flex items-baseline justify-between mt-4 mb-2">
            <span className="text-[26px] font-bold leading-none">{feito}%</span>
            <span className="text-[14px] text-[#54656f]">{rodando ? "Deixe esta tela aberta" : "Concluído"}</span>
          </div>
          <div role="progressbar" aria-label="Importação" aria-valuenow={feito} aria-valuemin={0} aria-valuemax={100} className="h-3 rounded-full overflow-hidden" style={{ backgroundColor: "#e3e8e5" }}>
            <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${feito}%`, backgroundColor: "#00a884" }} />
          </div>
          {ate && (
            <div className="text-[15px] mt-3">
              Importado até <b>{new Date(ate).toLocaleDateString("pt-BR", { timeZone: "America/Santarem" })}</b>
            </div>
          )}
        </>
      )}
      {falhas.length > 0 && !rodando && (
        <button type="button" onClick={() => void importar(falhas)} className="mt-2 min-h-[44px] text-left text-[14.5px] font-semibold text-[#b3261e]">
          {falhas.length === 1 ? "1 conversa falhou." : `${falhas.length} conversas falharam.`} Toque para tentar de novo.
        </button>
      )}
      {erro && <p className="text-[14.5px] mt-3 text-[#b3261e]" role="alert">{erro}</p>}
    </section>
  );
}

// ── Aviso de ligação neste aparelho (26/12/2026) ───────────────
function SecaoAvisoLigacao() {
  const [ligado, setLigado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState("");
  const pode = avisosPossiveis();
  useEffect(() => { void avisosLigados().then(setLigado).catch(() => {}); }, []);
  const mudar = async () => {
    setOcupado(true);
    setMsg("");
    try {
      if (ligado) { await desligarAvisos(); setLigado(false); }
      else {
        const chegou = await ligarAvisos();
        setLigado(true);
        setMsg(chegou ? "Ligado. Mandei um aviso de teste para este aparelho." : "Ligado, mas o aviso de teste não saiu. Desligue e ligue de novo.");
      }
    } catch (e: any) { setMsg(e?.message || "Não consegui agora. Tente de novo."); }
    finally { setOcupado(false); }
  };
  return (
    <section className="rounded-md border border-black/10 bg-white p-4">
      <div className="font-semibold text-[17px]">Aviso de ligação</div>
      <p className="text-[14.5px] text-[#54656f] mt-1 leading-relaxed">
        {!pode && ehIphone() && !naTelaDeInicio()
          ? "No iPhone, abra o sistema pelo ícone da Tela de Início para ligar o aviso."
          : !pode ? "Este navegador não recebe avisos com o sistema fechado." : "Avisa neste aparelho quando alguém ligar no WhatsApp, mesmo com o sistema fechado."}
      </p>
      {pode && (
        <button type="button" disabled={ocupado} onClick={() => void mudar()} className="mt-3 w-full rounded-full min-h-[48px] text-[15px] font-semibold disabled:opacity-60" style={ligado ? { backgroundColor: "#e9edef", color: "#3b4a54" } : { backgroundColor: "#00a884", color: "#fff" }}>
          {ocupado ? "Um momento…" : ligado ? "Desligar neste aparelho" : "Ligar neste aparelho"}
        </button>
      )}
      {msg && <p className="text-[14px] mt-2 text-[#3b4a54]" role="status">{msg}</p>}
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
      window.dispatchEvent(new Event("whatsapp-desconectou"));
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
      {isAdmin && <SecaoAvisoLigacao />}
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
// ── Conversa completa (23/12/2026): tipos das rotas novas ────
interface FixadosResp {
  conversas: string[];
  favoritas?: Record<string, string[]>;
  mensagens: Record<
    string,
    { mensagemId: string; texto: string; autor?: string; em: string }
  >;
}
/** Texto da mensagem com os endereços clicáveis. */
export function TextoComLinks({ texto }: { texto: string }) {
  return (
    <>
      {separarLinks(texto).map((p, i) =>
        p.url ? (
          <a key={i} href={p.url} target="_blank" rel="noopener noreferrer" className="underline break-all" style={{ color: "#0b6bcb" }} onClick={(e) => e.stopPropagation()}>
            {p.t}
          </a>
        ) : (
          <React.Fragment key={i}>{p.t}</React.Fragment>
        )
      )}
    </>
  );
}
interface FigurinhaItem {
  id: string;
  nome: string;
  jid: string;
  mensagemId: string;
  salvaEm: string;
}

/** Converte o áudio gravado (webm/ogg do navegador) pra WAV
 *  16 kHz mono — o formato que a Evolution aceita como nota de
 *  voz (mecanismo do CRM). Se a conversão falhar, devolve o blob
 *  original (a Evolution tenta mesmo assim). */
async function converterAudioParaWav(blob: Blob): Promise<Blob> {
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const Ctx: typeof AudioContext =
      window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    void ctx.close().catch(() => {});
    const taxa = 16000;
    const offline = new OfflineAudioContext(
      1,
      Math.max(1, Math.ceil(audioBuffer.duration * taxa)),
      taxa
    );
    const fonte = offline.createBufferSource();
    fonte.buffer = audioBuffer;
    fonte.connect(offline.destination);
    fonte.start(0);
    const renderizado = await offline.startRendering();
    const canal = renderizado.getChannelData(0);
    const bufferWav = new ArrayBuffer(44 + canal.length * 2);
    const view = new DataView(bufferWav);
    const escreverTexto = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    escreverTexto(0, "RIFF");
    view.setUint32(4, 36 + canal.length * 2, true);
    escreverTexto(8, "WAVE");
    escreverTexto(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, taxa, true);
    view.setUint32(28, taxa * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    escreverTexto(36, "data");
    view.setUint32(40, canal.length * 2, true);
    let off = 44;
    for (let i = 0; i < canal.length; i++, off += 2) {
      const s = Math.max(-1, Math.min(1, canal[i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([bufferWav], { type: "audio/wav" });
  } catch {
    return blob;
  }
}

/** Miniatura de uma figurinha do acervo (busca os bytes pela API
 *  de mídia da conversa de origem, igual às bolhas). */
function FigurinhaThumb({
  item,
  onClick,
}: {
  item: FigurinhaItem;
  onClick: () => void;
}) {
  const { url } = useMidiaUrl(item.jid, item.mensagemId);
  return (
    <button
      type="button"
      onClick={onClick}
      title={item.nome}
      className="w-[72px] h-[72px] rounded-lg bg-[#f0f2f5] flex items-center justify-center overflow-hidden hover:ring-2 hover:ring-[#00a884]"
    >
      {url ? (
        <img src={url} alt={item.nome} className="w-full h-full object-contain" />
      ) : (
        <Sticker size={22} style={{ color: "#8696a0" }} />
      )}
    </button>
  );
}

export default function WhatsappApp({
  developments = [],
  onCadastrarVenda,
}: {
  developments?: any[];
  onCadastrarVenda?: (devId: string, quadra: string, lotes: string[]) => void;
} = {}) {
  const [marcando, setMarcando] = useState(false);
  // Vistas do topo (revisão 24/12/2026 — print riscado do Rafael):
  // as pílulas são "Conversas | Grupos"; "Grupos" é a vista
  // dedicada que mostra SÓ os grupos (a lista filtrada da rodada
  // anterior subiu pra cá — nada de seletor dentro da lista).
  // A Conexão SAIU da aba: a tela de pareamento (QR, status,
  // desconectar, importar histórico) mora nas Configurações
  // (Configurações → Integrações → "Conexão do WhatsApp"), que
  // grava a chave local "whatsappAbrirConexao" e navega pra cá;
  // ao montar com a chave presente, a aba abre direto na vista
  // "conexao" — ela segue existindo aqui dentro, só sem pílula.
  // Nenhum caminho de pareamento se perde: Configurações e a
  // faixa "WhatsApp não conectado" da lista levam pra ela.
  const [vista, setVista] = useState<"conversas" | "grupos" | "transmissao" | "conexao">(
    () => {
      try {
        if (localStorage.getItem("whatsappAbrirConexao") === "1") {
          localStorage.removeItem("whatsappAbrirConexao");
          return "conexao";
        }
      } catch {}
      return "conversas";
    }
  );
  // Frente 6: a lista JÁ NASCE do cache local (abertura
  // instantânea, igual ao CRM); a rede atualiza em segundo plano.
  const [lista, setLista] = useState<ListaResp | null>(() => lerCacheLista());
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
  // ── Conversa completa (23/12/2026) ──
  const [fixados, setFixados] = useState<FixadosResp>({
    conversas: [],
    mensagens: {},
  });
  const [encaminharMsg, setEncaminharMsg] = useState<MensagemItem | null>(null);
  const [encaminhando, setEncaminhando] = useState(false);
  const [grupoAberto, setGrupoAberto] = useState(false);
  const [dadosDe, setDadosDe] = useState<MensagemItem | null>(null);
  const [fotosAudio, setFotosAudio] = useState<{ jid: string; minha: string | null; fotos: Record<string, string> } | null>(null);
  const [anexoAberto, setAnexoAberto] = useState(false);
  const [figurinhasAberto, setFigurinhasAberto] = useState(false);
  const [figurinhas, setFigurinhas] = useState<FigurinhaItem[]>([]);
  const [enviandoMidia, setEnviandoMidia] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [segundosGrav, setSegundosGrav] = useState(0);
  const [gravacao, setGravacao] = useState<{ blob: Blob; url: string } | null>(
    null
  );
  const inputMidiaRef = useRef<HTMLInputElement | null>(null);
  const inputDocRef = useRef<HTMLInputElement | null>(null);
  const gravadorRef = useRef<MediaRecorder | null>(null);
  const pedacosGravRef = useRef<Blob[]>([]);
  const timerGravRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const vistosRef = useRef<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const selJidRef = useRef<string | null>(null);
  // ABRIR ONDE PAROU (23/12/2026): setinha pra baixo da conversa
  // (visível quando há mensagens abaixo da posição de leitura,
  // com o contador delas) + controle da abertura por conversa.
  const [setaAbaixo, setSetaAbaixo] = useState<{ visivel: boolean; count: number }>({
    visivel: false,
    count: 0,
  });
  const aberturaRef = useRef<{ jid: string; aplicada: boolean }>({
    jid: "",
    aplicada: true,
  });
  const posicaoAberturaRef = useRef<string | undefined>(undefined);
  const conversaRef = useRef<ConversaResp | null>(null);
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
  //
  // ÁREA VISÍVEL REAL (correção 23/12/2026 — mecanismo copiado
  // do CRM Rafa Arts, src/lib/telaVisivel.ts): no iPhone, o
  // quadro fixo em top:0/100dvh acompanha a JANELA DE LAYOUT,
  // mas a parte VISÍVEL da tela pode estar DESLOCADA pra baixo
  // (barra do Safari/teclado) — o cabeçalho da conversa ficava
  // colado no topo, embaixo do relógio, com o título cortado,
  // mesmo com o padding de safe-area no cabeçalho (o env()
  // mede a área segura da janela de layout, não o deslocamento
  // da visível). Com visualViewport, o quadro passa a ocupar
  // EXATAMENTE o que se vê: top = vv.offsetTop e height =
  // vv.height, reagindo a resize/scroll da viewport (teclado
  // abrindo inclui). Sem visualViewport, fica o comportamento
  // de antes (100dvh/100vh).
  useEffect(() => {
    if (!conversaAbertaMobile) return;
    const el = quadroRef.current;
    if (!el) return;
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (vv) {
      let quadro = 0;
      const aplicar = () => {
        quadro = 0;
        const { topo, altura, faixaEmbaixo } = medidasDoQuadro({
          offsetTop: vv.offsetTop,
          alturaVisivel: vv.height,
          larguraVisivel: vv.width,
          telaLargura: window.screen?.width || 0,
          telaAltura: window.screen?.height || 0,
          appInstaladoIos: ehAppInstaladoIos(),
        });
        el.style.top = `${topo}px`;
        el.style.height = `${altura}px`;
        // A faixa que o iPhone deixa embaixo já é a margem segura: a
        // barra não repete o respiro, e o fundo fica da cor dela.
        if (faixaEmbaixo) el.style.setProperty("--wa-pb", "0.5rem");
        else el.style.removeProperty("--wa-pb");
        const cor = faixaEmbaixo ? "#f0f2f5" : "";
        document.documentElement.style.background = cor;
        document.body.style.background = cor;
      };
      const agendar = () => {
        if (!quadro) quadro = requestAnimationFrame(aplicar);
      };
      aplicar();
      vv.addEventListener("resize", agendar);
      vv.addEventListener("scroll", agendar);
      return () => {
        vv.removeEventListener("resize", agendar);
        vv.removeEventListener("scroll", agendar);
        if (quadro) cancelAnimationFrame(quadro);
        el.style.top = "";
        el.style.height = "";
        el.style.removeProperty("--wa-pb");
        document.documentElement.style.background = "";
        document.body.style.background = "";
      };
    }
    const suportaDvh =
      typeof window !== "undefined" &&
      typeof window.CSS !== "undefined" &&
      typeof window.CSS.supports === "function" &&
      window.CSS.supports("height: 100dvh");
    el.style.height = suportaDvh ? "100dvh" : "100vh";
    return () => {
      el.style.height = "";
    };
  }, [conversaAbertaMobile, selJid]);

  const eu = lista?.eu || null;
  // Trava por papel da aba (23/12/2026): sem o `eu` carregado,
  // vale a vista do usuário comum (fechada) — nada de conexão,
  // status ou cartão piscando pra quem não é admin.
  const souAdmin = eu?.isAdmin === true;

  useEffect(() => {
    vistosRef.current = vistos;
  }, [vistos]);
  useEffect(() => {
    selJidRef.current = selJid;
  }, [selJid]);
  useEffect(() => {
    conversaRef.current = conversa;
  }, [conversa]);

  // USUÁRIO COMUM (23/12/2026): enquanto um NÃO-admin está nesta
  // aba, o botão flutuante "+" do aplicativo (o FAB de Nova Venda
  // do rodapé) some da tela dele — a vista dele é só Conversas e a
  // lista, igual ao WhatsApp. Mesmo mecanismo da tela de mapa em
  // tela cheia (body.app-mapa-fs-ativo): classe no <body> + CSS.
  // Admin não entra aqui: pra ele fica tudo como está.
  const euId = eu?.id;
  const euAdmin = eu?.isAdmin === true;
  useEffect(() => {
    if (!euId || euAdmin || typeof document === "undefined") return;
    document.body.classList.add("wa-usuario-comum");
    return () => {
      document.body.classList.remove("wa-usuario-comum");
    };
  }, [euId, euAdmin]);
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
      salvarCacheLista(j as ListaResp);
      // Preload forte (IndexedDB): a mesma lista é regravada na
      // guarda que o iOS não apaga junto do localStorage.
      void gravarListaPreload(usuarioIdDoToken(), j as ListaResp);
      setErroLista("");
    } catch (e: any) {
      if (!silencioso) setErroLista(e?.message || "Falha ao carregar as conversas.");
    }
  }, []);

  useEffect(() => {
    // Com cache na tela, a primeira carga é SILENCIOSA (nada de
    // "carregando" por cima do que já abriu pronto).
    void carregarLista(lerCacheLista() != null);
  }, [carregarLista]);

  // Preload forte (23/12/2026): se o localStorage abriu vazio (o
  // iOS apaga essa guarda com facilidade), a lista é hidratada do
  // IndexedDB assim que ele responde — bem antes da rede — e a
  // atualização segue silenciosa por trás.
  useEffect(() => {
    if (lerCacheLista() != null) return;
    const uid = usuarioIdDoToken();
    if (!uid) return;
    let vivo = true;
    lerListaPreload<ListaResp>(uid)
      .then((l) => {
        if (!vivo || !l) return;
        setLista((atual) => atual ?? l);
        void carregarLista(true);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [carregarLista]);

  const rolarProFim = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);

  // ── ABRIR ONDE PAROU + SETINHA (23/12/2026) ──────────────────
  // A posição de leitura é a marca de "vistos" (última mensagem
  // vista, por usuário+conversa, no localStorage). Quem mantém a
  // marca é a ROLAGEM: a última mensagem visível na tela vira a
  // posição salva — ao sair e voltar, a conversa abre nela.
  const aoRolarConversa = useCallback(() => {
    const cont = scrollRef.current;
    const conv = conversaRef.current;
    const jid = selJidRef.current;
    if (!cont || !conv || !jid || conv.jid !== jid) return;
    const msgs = conv.mensagens || [];
    if (msgs.length === 0) return;
    const bolhas = cont.querySelectorAll("[data-mid]");
    if (bolhas.length !== msgs.length) return;
    const base = cont.getBoundingClientRect().bottom;
    let idxVisivel = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      const topo = (bolhas[i] as HTMLElement).getBoundingClientRect().top;
      if (topo < base - 4) {
        idxVisivel = i;
        break;
      }
    }
    if (idxVisivel < 0) return;
    marcarVisto(jid, msgs[idxVisivel].em);
    const abaixo = msgs.length - 1 - idxVisivel;
    const distFim = cont.scrollHeight - cont.scrollTop - cont.clientHeight;
    setSetaAbaixo({ visivel: distFim > 120 && abaixo > 0, count: abaixo });
  }, [marcarVisto]);

  const irParaUltima = useCallback(() => {
    const conv = conversaRef.current;
    const jid = selJidRef.current;
    rolarProFim();
    if (conv && jid && conv.jid === jid && (conv.mensagens || []).length > 0) {
      marcarVisto(jid, conv.mensagens[conv.mensagens.length - 1].em);
    }
    setSetaAbaixo({ visivel: false, count: 0 });
  }, [marcarVisto, rolarProFim]);

  // Abertura na posição salva: roda UMA vez por abertura (cache ou
  // rede, quem pintar primeiro), depois que as bolhas existem.
  // Deep link com mensagem em destaque tem prioridade (o efeito do
  // destaque rola pro alvo em seguida).
  useEffect(() => {
    if (!conversa || !selJid || conversa.jid !== selJid) return;
    const ab = aberturaRef.current;
    if (ab.jid !== selJid) return;
    if (ab.aplicada) {
      // Atualização silenciosa com a conversa já aberta: só
      // refresca a setinha (mensagem nova abaixo da posição).
      const t = setTimeout(() => aoRolarConversa(), 80);
      return () => clearTimeout(t);
    }
    if (destaqueMsgId) {
      ab.aplicada = true;
      return;
    }
    ab.aplicada = true;
    const msgs = conversa.mensagens || [];
    if (msgs.length === 0) return;
    const posicao = posicaoAberturaRef.current;
    const alvo = alvoDaAbertura(msgs, posicao);
    const t = setTimeout(() => {
      if (selJidRef.current !== selJid) return;
      const cont = scrollRef.current;
      if (alvo < 0) {
        // Sem posição ou já viu tudo: abre no fim, como sempre.
        rolarProFim();
        marcarVisto(selJid, msgs[msgs.length - 1].em);
        setSetaAbaixo({ visivel: false, count: 0 });
        return;
      }
      const bolha = cont?.querySelector(
        `[data-mid="${CSS.escape(msgs[alvo].id)}"]`
      ) as HTMLElement | null;
      if (cont && bolha) {
        // A última vista encosta na base da área visível — o que
        // ele não leu fica logo abaixo, atrás da setinha.
        const delta =
          bolha.getBoundingClientRect().bottom -
          cont.getBoundingClientRect().bottom;
        cont.scrollTop = Math.max(0, cont.scrollTop + delta - 2);
      } else {
        rolarProFim();
      }
      setSetaAbaixo({
        visivel: true,
        count: contarAposPosicao(msgs, posicao),
      });
    }, 60);
    return () => clearTimeout(t);
  }, [conversa, selJid, destaqueMsgId, aoRolarConversa, marcarVisto, rolarProFim]);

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
        salvarCacheConversa(j as ConversaResp);
        // Preload forte (IndexedDB): regrava a conversa na guarda
        // persistente — metadados aqui, bytes das mídias pelo
        // useMidiaUrl quando cada bolha é exibida.
        void gravarConversaPreload(usuarioIdDoToken(), j as ConversaResp);
        // LIDA É PELA VISIBILIDADE (23/12/2026): carregar a conversa
        // NÃO marca mais tudo como visto — quem marca é a rolagem
        // (aoRolarConversa) e a abertura na posição salva. Sem
        // isso, o "abrir onde parou" era impossível: bastava a
        // atualização silenciosa de 30s pra posição de leitura
        // pular pra última mensagem sem o usuário ter lido.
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

  // ── Nova conversa e conversar com alguém do grupo (26/12/2026) ──
  const [novaAberta, setNovaAberta] = useState(false);
  const [novoNumero, setNovoNumero] = useState("");
  const [erroNova, setErroNova] = useState("");
  const [abrindoContato, setAbrindoContato] = useState(false);
  const abrirContato = async (corpo: Record<string, unknown>): Promise<string> => {
    if (abrindoContato) return "";
    setAbrindoContato(true);
    setErroNova("");
    try {
      const r = await authFetch("/api/whatsapp/contato", { method: "POST", body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.jid) throw new Error(j?.error || "Não consegui abrir a conversa. Tente de novo.");
      setNovaAberta(false);
      setGrupoAberto(false);
      abrirConversa(j.jid);
      return "";
    } catch (e: any) {
      const m = e?.message || "Não consegui abrir a conversa. Tente de novo.";
      setErroNova(m);
      return m;
    } finally {
      setAbrindoContato(false);
    }
  };
  // Aberta pelo aviso de ligação.
  useEffect(() => {
    const abrir = () => {
      let jid = "";
      try { jid = localStorage.getItem("whatsappAbrirJid") || ""; localStorage.removeItem("whatsappAbrirJid"); } catch {}
      if (jid) { setVista("conversas"); setGrupoAberto(false); setDadosDe(null); abrirConversa(jid); }
    };
    abrir();
    window.addEventListener("whatsapp-abrir", abrir);
    return () => window.removeEventListener("whatsapp-abrir", abrir);
  }, []);
  // Botão + do topo do sistema.
  useEffect(() => {
    const nova = () => { setNovoNumero(""); setErroNova(""); setNovaAberta(true); };
    window.addEventListener("whatsapp-nova", nova);
    return () => window.removeEventListener("whatsapp-nova", nova);
  }, []);
  const conversarCom = async (participante: string, nome: string) => {
    const erro = await abrirContato({ participante, nome, grupo: selJid });
    if (erro && !grupoAberto) setErroEnvio(erro);
  };

  const abrirConversa = (jid: string) => {
    selJidRef.current = jid; // a resposta pode chegar antes da tela redesenhar
    setSelJid(jid);
    setTexto("");
    setCitando(null);
    setEditando(null);
    limparEtiqueta();
    setLoteAberto(false);
    setErroEnvio("");
    setMenuMsgId(null);
    setHistAutoAviso("");
    setDestaqueMsgId(null);
    // ABRIR ONDE PAROU (23/12/2026): a posição salva é capturada
    // ANTES de qualquer marca nova — é nela que o efeito de
    // abertura para a rolagem (ou no fim, se não houver posição
    // ou estiver tudo lido). A rolagem em si é do efeito, que
    // roda quando a conversa pinta (cache, preload ou rede).
    aberturaRef.current = { jid, aplicada: false };
    posicaoAberturaRef.current = vistosRef.current[jid];
    setSetaAbaixo({ visivel: false, count: 0 });
    // Frente 6: conversa em cache abre NA HORA (sem spinner) e a
    // rede só atualiza por cima, em silêncio.
    const emCache = lerCacheConvs()[jid]?.conversa;
    if (emCache) {
      setConversa(emCache);
      setCarregandoConversa(false);
      void carregarConversa(jid, { silencioso: true });
    } else {
      setConversa(null);
      void carregarConversa(jid);
      // Preload forte (23/12/2026): fora do cache do localStorage,
      // tenta o IndexedDB — se a conversa estiver lá, pinta na
      // hora (a rede segue por trás e substitui quando chegar;
      // quem já pintou da rede não é sobrescrito).
      const uid = usuarioIdDoToken();
      if (uid) {
        void lerConversaPreload<ConversaResp>(uid, jid)
          .then((c) => {
            if (!c || selJidRef.current !== jid) return;
            setConversa((atual) =>
              atual && atual.jid === jid ? atual : c
            );
            setCarregandoConversa(false);
          })
          .catch(() => {});
      }
    }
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

  // TRANSCRIÇÃO SÓ SOB TOQUE (regra do Rafael, 23/12/2026):
  // NADA de transcrição automática — nem ao abrir a conversa,
  // nem varredura em segundo plano. Áudio só toca; transcrever
  // é só pelo botão "Transcrever áudio" da própria bolha
  // (BolhaAudio → pedirTranscricao). As transcrições já gravadas
  // no servidor continuam aparecendo normalmente.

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
    // Fixadas primeiro (na ordem em que foram fixadas), igual ao
    // WhatsApp/CRM; o resto segue por recência.
    const fix = fixados.conversas;
    if (fix.length) {
      todas.sort((a, b) => {
        const ia = fix.indexOf(a.jid);
        const ib = fix.indexOf(b.jid);
        if (ia === -1 && ib === -1) return 0;
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      });
    }
    const termo = busca.trim().toLowerCase();
    if (!termo) return todas;
    return todas.filter((c) => c.nome.toLowerCase().includes(termo));
  }, [lista, busca, fixados]);

  // Vista do topo Conversas × Grupos: filtra a lista JÁ ordenada
  // e buscada — "conversas" tem tudo junto, como no WhatsApp
  // (26/12/2026); "grupos" só os grupos.
  // O selItem continua saindo da lista completa — a conversa
  // aberta não some do cabeçalho ao trocar de vista.
  const conversasVisiveis = useMemo(
    () =>
      conversasOrdenadas.filter((c) =>
        vista === "grupos" ? c.tipo === "grupo" : true
      ),
    [conversasOrdenadas, vista]
  );

  const porId = useMemo(() => {
    const mapa = new Map<string, MensagemItem>();
    for (const m of conversa?.mensagens || []) mapa.set(m.id, m);
    return mapa;
  }, [conversa]);

  const selItem = useMemo(
    () => conversasOrdenadas.find((c) => c.jid === selJid) || null,
    [conversasOrdenadas, selJid]
  );

  const podeEnviar = !!conversa?.possoResponder && !editando;
  const podeEscrever = podeEnviar;
  // Lote só existe em grupo.
  const podeLote = podeEnviar && conversa?.tipo === "grupo";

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
    acao: AcaoMensagem,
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
    } else if (acao === "encaminhar") {
      setEncaminharMsg(msg);
    } else if (acao === "fixar") {
      void alternarFixarMensagem(msg);
    } else if (acao === "salvar-figurinha") {
      void salvarFigurinha(msg);
    } else if (acao === "copiar") {
      void navigator.clipboard.writeText(msg.texto).then(() => setHistAutoAviso("Mensagem copiada."), () => setErroEnvio("Não consegui copiar."));
    } else if (acao === "dados") {
      setDadosDe(msg);
    } else if (acao === "favoritar") {
      const ja = (fixados.favoritas?.[selJid!] || []).includes(msg.id);
      void postFixado({ tipo: "favorita", jid: selJid, mensagemId: msg.id, fixar: !ja }).catch((e: any) => setErroEnvio(e?.message || "Não consegui favoritar."));
    } else {
      setConfirmarApagar(msg);
    }
  };

  // ── Conversa completa (23/12/2026): fixados ──────────────────
  const carregarFixados = useCallback(async () => {
    try {
      const r = await authFetch("/api/whatsapp/fixados");
      const j = await r.json().catch(() => ({}));
      if (r.ok && j?.fixados) setFixados(j.fixados as FixadosResp);
    } catch {
      /* fixar é complementar */
    }
  }, []);

  useEffect(() => {
    void carregarFixados();
  }, [carregarFixados]);

  const postFixado = async (corpo: Record<string, unknown>) => {
    const r = await authFetch("/api/whatsapp/fixados", {
      method: "POST",
      body: JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    if (j?.fixados) setFixados(j.fixados as FixadosResp);
  };

  const alternarFixarConversa = async (jid: string) => {
    const fixada = fixados.conversas.includes(jid);
    try {
      await postFixado({ tipo: "conversa", jid, fixar: !fixada });
    } catch (e: any) {
      setErroEnvio(e?.message || "Não foi possível fixar a conversa.");
    }
  };

  const alternarFixarMensagem = async (msg: MensagemItem) => {
    if (!selJid) return;
    const atual = fixados.mensagens[selJid];
    const jaFixada = atual?.mensagemId === msg.id;
    try {
      await postFixado({
        tipo: "mensagem",
        jid: selJid,
        fixar: !jaFixada,
        mensagemId: msg.id,
        texto:
          msg.texto ||
          ROTULO_MIDIA[msg.tipoMidia] ||
          "Mensagem",
        autor: msg.autor,
        em: msg.em,
      });
    } catch (e: any) {
      setErroEnvio(e?.message || "Não foi possível fixar a mensagem.");
    }
  };

  // ── Reagir ───────────────────────────────────────────────────
  const reagir = async (msg: MensagemItem, emoji: string) => {
    if (!selJid) return;
    setMenuMsgId(null);
    // Otimista: a bolha mostra na hora; o servidor confirma.
    setConversa((atual) => {
      if (!atual || atual.jid !== selJid) return atual;
      return {
        ...atual,
        mensagens: atual.mensagens.map((m) => {
          if (m.id !== msg.id) return m;
          const outras = (m.reacoes || []).filter((r) => !r.deMim);
          return {
            ...m,
            reacoes: emoji
              ? [...outras, { emoji, deMim: true }]
              : outras,
          };
        }),
      };
    });
    try {
      const r = await authFetch("/api/whatsapp/reagir", {
        method: "POST",
        body: JSON.stringify({ jid: selJid, mensagemId: msg.id, emoji }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao reagir.");
      void carregarConversa(selJid, { silencioso: true });
    }
  };

  // ── Encaminhar ───────────────────────────────────────────────
  const encaminharPara = async (paraJid: string) => {
    if (!selJid || !encaminharMsg || encaminhando) return;
    setEncaminhando(true);
    setErroEnvio("");
    try {
      const r = await authFetch("/api/whatsapp/encaminhar", {
        method: "POST",
        body: JSON.stringify({
          deJid: selJid,
          mensagemId: encaminharMsg.id,
          paraJid,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setEncaminharMsg(null);
      abrirConversa(paraJid);
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao encaminhar.");
    } finally {
      setEncaminhando(false);
    }
  };

  // ── Figurinhas ───────────────────────────────────────────────
  const salvarFigurinha = async (msg: MensagemItem) => {
    if (!selJid) return;
    try {
      const r = await authFetch("/api/whatsapp/figurinhas/salvar", {
        method: "POST",
        body: JSON.stringify({ jid: selJid, mensagemId: msg.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      if (Array.isArray(j?.itens)) setFigurinhas(j.itens);
      setHistAutoAviso(j?.mensagem || "Figurinha salva no acervo.");
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao salvar a figurinha.");
    }
  };

  const abrirFigurinhas = async () => {
    setFigurinhasAberto((v) => !v);
    try {
      const r = await authFetch("/api/whatsapp/figurinhas");
      const j = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(j?.itens)) setFigurinhas(j.itens);
    } catch {
      /* acervo vazio */
    }
  };

  const enviarFigurinha = async (item: FigurinhaItem) => {
    if (!selJid || enviandoMidia) return;
    setEnviandoMidia(true);
    setErroEnvio("");
    try {
      const r = await authFetch("/api/whatsapp/enviar-figurinha", {
        method: "POST",
        body: JSON.stringify({ jid: selJid, figurinhaId: item.id }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setFigurinhasAberto(false);
      await carregarConversa(selJid, { silencioso: true });
      rolarProFim();
      void carregarLista(true);
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao enviar a figurinha.");
    } finally {
      setEnviandoMidia(false);
    }
  };

  // ── Enviar arquivo (foto/vídeo/documento/áudio) ─────────────
  // O arquivo NÃO passa pelo corpo da API: sobe direto pro
  // Storage com URL assinada e a Evolution baixa de lá.
  const enviarBlobMidia = async (args: {
    blob: Blob;
    nomeArquivo: string;
    tipo: "imagem" | "video" | "documento" | "audio";
    legenda?: string;
  }) => {
    if (!selJid) throw new Error("Conversa fechada.");
    const r1 = await authFetch("/api/whatsapp/midia-upload-url", {
      method: "POST",
      body: JSON.stringify({ jid: selJid, nomeArquivo: args.nomeArquivo }),
    });
    const j1 = await r1.json().catch(() => ({}));
    if (!r1.ok || !j1?.uploadUrl || !j1?.storagePath) {
      throw new Error(j1?.error || `HTTP ${r1.status}`);
    }
    const subida = await fetch(j1.uploadUrl as string, {
      method: "PUT",
      headers: { "Content-Type": args.blob.type || "application/octet-stream" },
      body: args.blob,
    });
    if (!subida.ok) {
      throw new Error(`Falha ao subir o arquivo (HTTP ${subida.status}).`);
    }
    const r2 = await authFetch("/api/whatsapp/enviar-midia", {
      method: "POST",
      body: JSON.stringify({
        jid: selJid,
        tipo: args.tipo,
        storagePath: j1.storagePath,
        mimeType: args.blob.type || "application/octet-stream",
        nomeArquivo: args.nomeArquivo,
        legenda: args.legenda || "",
        ...(citando ? { citadaId: citando.id } : {}),
      }),
    });
    const j2 = await r2.json().catch(() => ({}));
    if (!r2.ok) throw new Error(j2?.error || `HTTP ${r2.status}`);
  };

  const aoEscolherArquivo = async (
    file: File | null,
    forcarDocumento = false
  ) => {
    if (!file || !selJid) return;
    const ehImagem = file.type.startsWith("image/");
    const ehVideo = file.type.startsWith("video/");
    const ehAudio = file.type.startsWith("audio/");
    const tipo = forcarDocumento
      ? "documento"
      : ehImagem
        ? "imagem"
        : ehVideo
          ? "video"
          : ehAudio
            ? "audio"
            : "documento";
    const limiteMB = tipo === "video" ? 64 : tipo === "imagem" ? 16 : 100;
    if (file.size > limiteMB * 1024 * 1024) {
      setErroEnvio(
        `Arquivo grande demais — o limite pra ${tipo} é ${limiteMB} MB.`
      );
      return;
    }
    setEnviandoMidia(true);
    setErroEnvio("");
    try {
      await enviarBlobMidia({
        blob: file,
        nomeArquivo: file.name || "arquivo",
        tipo,
        legenda: tipo === "imagem" || tipo === "video" ? texto.trim() : "",
      });
      setTexto("");
      setCitando(null);
      await carregarConversa(selJid, { silencioso: true });
      rolarProFim();
      void carregarLista(true);
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao enviar o arquivo.");
    } finally {
      setEnviandoMidia(false);
    }
  };

  // ── Gravar áudio (ouvir antes de enviar, igual ao CRM) ──────
  const pararTimerGrav = () => {
    if (timerGravRef.current) {
      clearInterval(timerGravRef.current);
      timerGravRef.current = null;
    }
  };

  const iniciarGravacao = async () => {
    setErroEnvio("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      pedacosGravRef.current = [];
      const rec = new MediaRecorder(stream);
      gravadorRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) pedacosGravRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        pararTimerGrav();
        setGravando(false);
        const blob = new Blob(pedacosGravRef.current, {
          type: rec.mimeType || "audio/webm",
        });
        if (blob.size > 0) {
          setGravacao({ blob, url: URL.createObjectURL(blob) });
        }
      };
      rec.start(250);
      setGravando(true);
      setSegundosGrav(0);
      timerGravRef.current = setInterval(
        () => setSegundosGrav((s) => s + 1),
        1000
      );
    } catch {
      setErroEnvio(
        "Não consegui acessar o microfone — confira a permissão do navegador."
      );
    }
  };

  const pararGravacao = () => {
    gravadorRef.current?.stop();
  };

  const descartarGravacao = () => {
    if (gravacao) URL.revokeObjectURL(gravacao.url);
    setGravacao(null);
  };

  const enviarGravacao = async () => {
    if (!gravacao || !selJid || enviandoMidia) return;
    setEnviandoMidia(true);
    setErroEnvio("");
    try {
      const wav = await converterAudioParaWav(gravacao.blob);
      await enviarBlobMidia({
        blob: wav,
        nomeArquivo: "audio.wav",
        tipo: "audio",
      });
      descartarGravacao();
      setCitando(null);
      await carregarConversa(selJid, { silencioso: true });
      rolarProFim();
      void carregarLista(true);
    } catch (e: any) {
      setErroEnvio(e?.message || "Falha ao enviar o áudio.");
    } finally {
      setEnviandoMidia(false);
    }
  };

  const abrirGrupo = () => { setErroNova(""); setGrupoAberto(true); };

  // Foto de quem mandou áudio: busca uma vez por conversa e quando chega áudio novo.
  const audiosNaTela = conversa && conversa.jid === selJid ? conversa.mensagens.filter((m) => m.tipoMidia === "audio").length : 0;
  useEffect(() => {
    if (!selJid || !audiosNaTela) return;
    const jid = selJid;
    let vivo = true;
    void authFetch(`/api/whatsapp/conversas/${encodeURIComponent(jid)}/fotos-audio`)
      .then(async (r) => { const j = await r.json(); if (vivo && r.ok) setFotosAudio({ jid, minha: j.minha, fotos: j.fotos || {} }); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [selJid, audiosNaTela]);
  const fotoDoAudio = (m: MensagemItem) => {
    const f = fotosAudio?.jid === selJid ? fotosAudio : null;
    if (m.deMim) return f?.minha || null;
    return conversa?.tipo === "grupo" ? f?.fotos[m.id] || null : conversa?.fotoUrl || null;
  };

  // Acabei de enviar: olha logo se chegou e se leram.
  const ultimaMinha = conversa && conversa.jid === selJid ? conversa.mensagens[conversa.mensagens.length - 1] : undefined;
  const esperando = ultimaMinha?.deMim && ultimaMinha.entrega !== "lida" && Date.now() - new Date(ultimaMinha.em).getTime() < 60_000 ? ultimaMinha.id : "";
  useEffect(() => {
    if (!esperando || !selJid) return;
    const jid = selJid;
    const ts = [4000, 12000].map((ms) => setTimeout(() => { if (selJidRef.current === jid) void carregarConversa(jid, { silencioso: true }); }, ms));
    return () => ts.forEach(clearTimeout);
  }, [esperando, selJid, carregarConversa]);

  const menuMsg = menuMsgId && conversa ? conversa.mensagens.find((m) => m.id === menuMsgId) || null : null;
  const conectado = lista?.conexao.conectado === true;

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

  // Pílula de status da conexão (só admin): morava na barra do
  // topo da aba; na revisão de 24/12/2026 ela ACOMPANHA a tela de
  // Conexão (renderizada junto do PainelConexao, abaixo).
  const pilulaStatus = souAdmin && (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium"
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
  );

  // FRENTE 3 (rodada recibo 22/12/2026): o quadro lista+conversa
  // vira uma constante pra poder SAIR da árvore do app no
  // celular — com uma conversa aberta, ele é renderizado por
  // createPortal direto no <body> (ver o retorno, abaixo).
  // Voltar da conversa cai no mesmo ponto da lista (no celular ela some
  // enquanto a conversa está aberta e a rolagem se perdia).
  const listaRolagemRef = useRef<{ el: Element; topo: number } | null>(null);
  const guardarRolagemDaLista = () => {
    let el: Element | null = quadroRef.current;
    while (el && !(el.scrollTop > 0 && el.scrollHeight > el.clientHeight + 1)) el = el.parentElement;
    listaRolagemRef.current = el ? { el, topo: el.scrollTop } : null;
  };
  useEffect(() => {
    const r = listaRolagemRef.current;
    if (selJid || !r) return;
    listaRolagemRef.current = null;
    requestAnimationFrame(() => { r.el.scrollTop = r.topo; });
  }, [selJid]);

  const quadroConversas = (
        <div
          ref={quadroRef}
          className={`relative flex overflow-hidden rounded-md border border-black/10 bg-white shadow-sm ${
            selJid
              ? "max-md:fixed max-md:inset-0 max-md:z-[200] max-md:h-[100dvh] max-md:rounded-none max-md:border-0 md:h-[calc(100dvh-175px)] md:min-h-[520px]"
              : // No celular a lista rola com a página, até o fim (26/12/2026):
                // altura fixa deixava um vazio embaixo.
                "max-md:min-h-[calc(100dvh-260px)] max-md:overflow-visible md:h-[calc(100dvh-175px)] md:min-h-[520px]"
          }`}
          style={selJid ? { overscrollBehavior: "none" } : undefined}
        >
          {/* ── LISTA ─────────────────────────────────────────── */}
          <div
            className={`${
              selJid ? "hidden md:flex" : "flex"
            } w-full md:w-[380px] md:min-w-[310px] flex-col bg-white md:border-r border-[#e9edef]`}
          >
            {/* Revisão 24/12/2026 (print riscado do Rafael): o
                cartão do administrador SAIU da lista — a lista abre
                direto na busca + conversas, limpa. Grupos e
                liberações seguem em Configurações → Usuários. */}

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
            {/* A faixa "N grupos esperando aceite" também saiu
                (revisão 24/12/2026): aceitar/liberar grupo é ação
                de Configurações → Usuários, não da lista. */}

            <div className="px-3 py-2 shrink-0 bg-white">
              <div
                className="flex items-center gap-3 rounded-lg px-3 py-1.5"
                style={{ backgroundColor: "#f0f2f5" }}
              >
                <Search size={17} style={{ color: "#54656f" }} />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Pesquisar"
                  className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-[#667781]"
                />
                {busca && (
                  <button type="button" onClick={() => setBusca("")}>
                    <X size={16} style={{ color: "#54656f" }} />
                  </button>
                )}
              </div>
            </div>

            {/* Sem seletor dentro da lista: Conversas × Grupos
                agora são as pílulas do TOPO da aba (revisão
                24/12/2026). */}

            <div className="flex-1 md:overflow-y-auto">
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
              {lista &&
                conversasOrdenadas.length > 0 &&
                conversasVisiveis.length === 0 && (
                  <div className="px-5 py-8 text-center">
                    <Users size={34} className="mx-auto mb-2" color="#8696a0" />
                    <p className="text-[14px] text-[#3b4a54] font-medium">
                      {vista === "grupos"
                        ? "Nenhum grupo por aqui"
                        : "Nenhuma conversa por aqui"}
                    </p>
                    <p className="text-[12.8px] text-[#667781] mt-1 leading-relaxed">
                      {busca
                        ? "Nada nesta vista combina com a busca."
                        : vista === "grupos"
                          ? "Os grupos aceitos pelo administrador aparecem aqui."
                          : "As conversas com clientes aparecem aqui."}
                    </p>
                  </div>
                )}
              {conversasVisiveis.map((c) => {
                const ativa = c.jid === selJid;
                return (
                  <button
                    key={c.jid}
                    type="button"
                    onClick={() => { guardarRolagemDaLista(); abrirConversa(c.jid); }}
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
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label={
                            fixados.conversas.includes(c.jid)
                              ? "Desafixar conversa"
                              : "Fixar conversa no topo"
                          }
                          title={
                            fixados.conversas.includes(c.jid)
                              ? "Desafixar conversa"
                              : "Fixar conversa no topo (máx. 3)"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            void alternarFixarConversa(c.jid);
                          }}
                          className="shrink-0 rounded-full p-0.5 hover:bg-black/10 self-center"
                          style={{
                            color: fixados.conversas.includes(c.jid)
                              ? "#00a884"
                              : "#8696a0",
                            opacity: fixados.conversas.includes(c.jid)
                              ? 1
                              : 0.45,
                          }}
                        >
                          <Pin size={13} />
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
                        {c.ultima?.deMim && <Tracinho entrega={c.ultima.entrega} size={17} />}
                        {c.ultima &&
                          c.ultima.tipoMidia !== "texto" &&
                          ROTULO_MIDIA[c.ultima.tipoMidia] && (
                            <span style={{ color: "#667781" }} className="shrink-0">
                              <IconeMidia tipo={c.ultima.tipoMidia} size={15} />
                            </span>
                          )}
                        <span className="flex-1 truncate text-[13.5px] text-[#667781]">
                          {previaTexto(c.ultima, c.tipo === "grupo")}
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
                  className="flex items-center gap-2.5 px-3 sm:px-4 pb-2 shrink-0 z-10"
                  style={{
                    backgroundColor: "#f0f2f5",
                    // Safe-area do topo DIRETO no estilo (correção
                    // 23/12/2026): a classe max-md:pt-[max(...)]
                    // anterior dependia da ordem da cascata contra
                    // o py-2 e o título seguia invadindo a barra
                    // de status no iPhone; inline não tem disputa.
                    // No computador env() é 0 e vale o respiro de
                    // 0.5rem de sempre. Junto do ajuste da área
                    // visível (visualViewport) no quadro, o
                    // cabeçalho nunca fica sob o relógio/entalhe.
                    // No app instalado do iPhone, o sistema desfoca
                    // uma faixa ABAIXO do relógio: soma o respiro.
                    paddingTop: `calc(max(0.5rem, env(safe-area-inset-top, 0px)) + ${ehAppInstaladoIos() ? RESPIRO_TOPO_IOS : 0}px)`,
                  }}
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
                  <div className={`flex-1 min-w-0 ${conversa?.tipo === "grupo" ? "cursor-pointer" : ""}`} onClick={conversa?.tipo === "grupo" ? abrirGrupo : undefined}>
                    <div className="text-[15.5px] font-medium truncate leading-tight">
                      {conversa?.nome || selItem?.nome || "Conversa"}
                    </div>
                    <div className="text-[12.5px] text-[#667781] truncate">
                      {conversa?.tipo === "grupo"
                        ? conversa.participantes
                          ? `${conversa.participantes} participantes`
                          : "grupo"
                        : conversa?.tipo === "cliente"
                          ? conversa.numero || "conversa individual"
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
                  {conversa?.tipo === "grupo" && (
                    <button
                      type="button"
                      onClick={abrirGrupo}
                      className="rounded-full p-2 hover:bg-black/5 shrink-0"
                      style={{ color: "#54656f" }}
                      title="Dados do grupo"
                      aria-label="Dados do grupo"
                    >
                      <Users size={20} />
                    </button>
                  )}
                </div>

                {/* Marcar lote no mapa (25/12/2026) */}
                {selJid && conversa?.tipo === "grupo" && conversa.monitorado && podeEnviar && (
                  <button
                    type="button"
                    onClick={() => setMarcando(true)}
                    className="flex items-center gap-2 px-4 min-h-[48px] shrink-0 z-10 bg-white text-left text-[15px] font-bold text-[#1f3010]"
                    style={{ borderBottom: "1px solid #e9edef" }}
                  >
                    <MapIcon size={18} className="shrink-0" />
                    Marcar lote no mapa
                    <span className="ml-auto flex items-center gap-1 text-[13px] font-semibold text-[#54656f]">
                      Escolher mapa <ChevronDown size={16} />
                    </span>
                  </button>
                )}

                {/* mensagem fixada da conversa */}
                {selJid && fixados.mensagens[selJid] && (
                  <div
                    className="flex items-center gap-2 px-3 sm:px-4 py-1.5 shrink-0 z-10 cursor-pointer"
                    style={{ backgroundColor: "#ffffff", borderBottom: "1px solid #e9edef" }}
                    onClick={() => {
                      const alvo = fixados.mensagens[selJid!];
                      setDestaqueMsgId(alvo.mensagemId);
                      document
                        .querySelector(
                          `[data-mid="${CSS.escape(alvo.mensagemId)}"]`
                        )
                        ?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                    title="Ir pra mensagem fixada"
                  >
                    <Pin size={14} style={{ color: "#00a884" }} className="shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[11.5px] font-semibold" style={{ color: "#00a884" }}>
                        Mensagem fixada
                        {fixados.mensagens[selJid].autor
                          ? ` · ${fixados.mensagens[selJid].autor}`
                          : ""}
                      </div>
                      <div className="text-[12.5px] text-[#54656f] truncate">
                        {fixados.mensagens[selJid].texto}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Desafixar mensagem"
                      className="rounded-full p-1 hover:bg-black/5 shrink-0"
                      style={{ color: "#54656f" }}
                      onClick={(e) => {
                        e.stopPropagation();
                        void postFixado({
                          tipo: "mensagem",
                          jid: selJid,
                          fixar: false,
                        }).catch(() => {});
                      }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}

                <div className="relative flex-1 min-h-0 flex flex-col">
                <div
                  ref={scrollRef}
                  className="flex-1 overflow-y-auto px-3 sm:px-8 lg:px-14 py-2 [overscroll-behavior:contain]"
                  onClick={() => menuMsgId && setMenuMsgId(null)}
                  onScroll={aoRolarConversa}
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
                          onMenu={setMenuMsgId}
                          favorita={(fixados.favoritas?.[selJid!] || []).includes(m.id)}
                          fotoAudio={m.tipoMidia === "audio" || m.tipoAntes === "audio" ? fotoDoAudio(m) : null}
                          onAutor={souAdmin ? (mm) => void conversarCom(mm.autorJid || "", mm.autor || "") : undefined}
                          fixada={
                            fixados.mensagens[selJid!]?.mensagemId === m.id
                          }
                        />
                      </React.Fragment>
                    );
                  })}
                  <div className="h-2" />
                </div>

                {/* SETINHA PRA BAIXO (23/12/2026): aparece quando
                    há mensagens abaixo da posição de leitura, com
                    o contador — toque pula pra última, igual ao
                    WhatsApp. */}
                {setaAbaixo.visivel && (
                  <button
                    type="button"
                    onClick={irParaUltima}
                    aria-label="Ir para a última mensagem"
                    title="Ir para a última mensagem"
                    className="absolute bottom-4 right-4 sm:right-6 z-20 w-10 h-10 rounded-full bg-white shadow-lg border border-black/10 flex items-center justify-center active:scale-95 transition-transform"
                    style={{ color: "#54656f" }}
                  >
                    <ChevronDown size={22} />
                    {setaAbaixo.count > 0 && (
                      <span
                        className="absolute -top-1.5 -left-1.5 rounded-full min-w-[19px] h-[19px] px-1 flex items-center justify-center text-[11px] font-bold text-white"
                        style={{ backgroundColor: "#25d366" }}
                      >
                        {setaAbaixo.count > 99 ? "99+" : setaAbaixo.count}
                      </span>
                    )}
                  </button>
                )}
                </div>

                {conversa && conversa.tipo === "cliente" && !conversa.possoResponder && (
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
                {loteAberto && podeLote && (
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
                {etqItens.length > 0 && podeLote && (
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

                {/* painel de figurinhas do acervo */}
                {figurinhasAberto && podeEnviar && (
                  <div
                    className="mx-2 sm:mx-3 mt-1 rounded-t-lg px-3 py-2.5 shrink-0 max-h-[40vh] overflow-y-auto"
                    style={{ backgroundColor: "#f0f2f5" }}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <Sticker size={15} style={{ color: "#075e54" }} />
                      <span className="text-[12.8px] font-semibold text-[#3b4a54] flex-1">
                        Figurinhas salvas — toque pra enviar
                      </span>
                      <button
                        type="button"
                        className="rounded-full p-1 hover:bg-black/5"
                        style={{ color: "#54656f" }}
                        onClick={() => setFigurinhasAberto(false)}
                        aria-label="Fechar figurinhas"
                      >
                        <X size={16} />
                      </button>
                    </div>
                    {figurinhas.length === 0 ? (
                      <p className="text-[12.5px] text-[#54656f]">
                        Nenhuma figurinha salva ainda. Quando chegar uma
                        figurinha numa conversa, abra o menu dela (setinha) e
                        toque em “Salvar figurinha”.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {figurinhas.map((f) => (
                          <FigurinhaThumb
                            key={f.id}
                            item={f}
                            onClick={() => void enviarFigurinha(f)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* barra de digitação */}
                <div
                  className="flex items-end gap-2 px-2 sm:px-3 py-2 shrink-0 max-md:pb-[var(--wa-pb,max(0.5rem,env(safe-area-inset-bottom)))]"
                  style={{ backgroundColor: "#f0f2f5" }}
                >
                  <input
                    ref={inputMidiaRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      e.target.value = "";
                      void aoEscolherArquivo(f);
                    }}
                  />
                  <input
                    ref={inputDocRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      e.target.value = "";
                      void aoEscolherArquivo(f, true);
                    }}
                  />
                  {podeEnviar && !gravando && !gravacao && (
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        title="Anexar foto, vídeo ou documento"
                        onClick={() => setAnexoAberto((v) => !v)}
                        className="rounded-full p-2 hover:bg-black/5"
                        style={{ color: "#54656f" }}
                        aria-label="Anexar"
                      >
                        <Paperclip size={22} />
                      </button>
                      {anexoAberto && (
                        <div
                          className="absolute bottom-11 left-0 z-30 w-52 rounded-md py-1.5 shadow-lg"
                          style={{ backgroundColor: "#ffffff", color: "#111b21" }}
                        >
                          <button
                            type="button"
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] hover:bg-[#f0f2f5]"
                            onClick={() => {
                              setAnexoAberto(false);
                              inputMidiaRef.current?.click();
                            }}
                          >
                            <ImageIcon size={15} /> Foto ou vídeo
                          </button>
                          <button
                            type="button"
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] hover:bg-[#f0f2f5]"
                            onClick={() => {
                              setAnexoAberto(false);
                              inputDocRef.current?.click();
                            }}
                          >
                            <FileText size={15} /> Documento / PDF
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {podeEnviar && !gravando && !gravacao && (
                    <button
                      type="button"
                      title="Figurinhas salvas"
                      onClick={() => void abrirFigurinhas()}
                      className="rounded-full p-2 hover:bg-black/5 shrink-0"
                      style={{
                        color: figurinhasAberto ? "#00a884" : "#54656f",
                      }}
                      aria-label="Figurinhas"
                    >
                      <Sticker size={22} />
                    </button>
                  )}
                  {podeLote && (
                    <button
                      type="button"
                      title="Marcar lotes deste empreendimento (confere no cadastro se já vendeu)"
                      onClick={() => setLoteAberto((v) => !v)}
                      className="rounded-full pl-2.5 pr-3 py-2 hover:bg-black/5 shrink-0 flex items-center gap-1"
                      style={{
                        color: etqItens.length ? "#00a884" : "#54656f",
                        backgroundColor: loteAberto
                          ? "rgba(0,168,132,0.12)"
                          : undefined,
                      }}
                    >
                      <Tag size={20} />
                      <span className="text-[12px] font-semibold hidden sm:inline">
                        Marcar lotes
                      </span>
                    </button>
                  )}
                  {gravando ? (
                    <div className="flex-1 flex items-center gap-3 bg-white rounded-3xl px-4 py-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                      <span className="text-[14px] text-[#111b21] font-medium">
                        Gravando… {fmtTempoAudio(segundosGrav)}
                      </span>
                      <span className="flex-1" />
                      <button
                        type="button"
                        onClick={pararGravacao}
                        className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-white shrink-0"
                        style={{ backgroundColor: "#00a884" }}
                      >
                        Parar e ouvir
                      </button>
                    </div>
                  ) : gravacao ? (
                    <div className="flex-1 flex items-center gap-2 bg-white rounded-3xl px-3 py-1.5">
                      <button
                        type="button"
                        onClick={descartarGravacao}
                        className="rounded-full p-2 hover:bg-black/5 shrink-0"
                        style={{ color: "#ea0038" }}
                        aria-label="Descartar gravação"
                        title="Descartar e gravar de novo"
                      >
                        <Trash2 size={19} />
                      </button>
                      <audio
                        src={gravacao.url}
                        controls
                        className="flex-1 h-9 min-w-0"
                      />
                      <button
                        type="button"
                        disabled={enviandoMidia}
                        onClick={() => void enviarGravacao()}
                        className="rounded-full p-2.5 text-white shrink-0 disabled:opacity-40 shadow"
                        style={{ backgroundColor: "#00a884" }}
                        aria-label="Enviar áudio"
                      >
                        {enviandoMidia ? (
                          <Loader2 size={18} className="animate-spin" />
                        ) : (
                          <Send size={18} />
                        )}
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex-1 bg-white rounded-3xl px-4 py-2 flex items-center">
                        <textarea
                          ref={areaTextoRef}
                          value={texto}
                          onChange={(e) => setTexto(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              if (editando) void confirmarEdicao();
                              else if (podeEscrever) void enviar();
                            }
                          }}
                          rows={1}
                          disabled={!podeEscrever && !editando}
                          placeholder={
                            editando
                              ? "Editar mensagem"
                              : podeEscrever
                                ? "Mensagem"
                                : "Somente leitura"
                          }
                          className="w-full resize-none outline-none text-[15px] max-h-28 bg-transparent placeholder:text-[#8696a0] disabled:opacity-60"
                        />
                      </div>
                      {texto.trim() || editando ? (
                        <button
                          type="button"
                          disabled={!texto.trim() || enviando || enviandoMidia || (!podeEscrever && !editando)}
                          onClick={() => (editando ? void confirmarEdicao() : void enviar())}
                          className="rounded-full p-3 text-white shrink-0 disabled:opacity-40 shadow"
                          style={{ backgroundColor: "#00a884" }}
                          aria-label={editando ? "Salvar edição" : "Enviar"}
                        >
                          {editando ? <Check size={20} /> : <Send size={20} />}
                        </button>
                      ) : podeEnviar ? (
                        <button
                          type="button"
                          onClick={() => void iniciarGravacao()}
                          className="rounded-full p-3 text-white shrink-0 shadow"
                          style={{ backgroundColor: "#00a884" }}
                          aria-label="Gravar áudio"
                          title="Gravar áudio (dá pra ouvir antes de enviar)"
                        >
                          <Mic size={20} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="rounded-full p-3 text-white shrink-0 disabled:opacity-40 shadow"
                          style={{ backgroundColor: "#00a884" }}
                          aria-label="Enviar"
                        >
                          <Send size={20} />
                        </button>
                      )}
                    </>
                  )}
                </div>
                {enviandoMidia && !gravacao && (
                  <div className="px-3 pb-1.5 text-[12px] text-[#54656f] flex items-center gap-1.5 shrink-0" style={{ backgroundColor: "#f0f2f5" }}>
                    <Loader2 size={12} className="animate-spin" /> Enviando o arquivo…
                  </div>
                )}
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
            {midiaAberta && (() => {
              const v = <VisualizadorMidia dados={midiaAberta} onFechar={() => setMidiaAberta(null)} />;
              return grupoAberto ? createPortal(<div className="fixed inset-0 z-[270]">{v}</div>, document.body) : v;
            })()}

            {/* encaminhar pra outro grupo */}
            {encaminharMsg && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
                <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl max-h-[80vh] flex flex-col">
                  <div className="text-[16px] font-semibold">
                    Encaminhar mensagem
                  </div>
                  <p className="text-[13px] text-[#54656f] mt-1 truncate">
                    “{encaminharMsg.texto ||
                      ROTULO_MIDIA[encaminharMsg.tipoMidia] ||
                      "Mensagem"}”
                  </p>
                  <p className="text-[12.5px] text-[#8696a0] mt-1">
                    Escolha para quem mandar:
                  </p>
                  <div className="overflow-y-auto mt-2 -mx-1 px-1">
                    {[...(lista?.grupos || []), ...(souAdmin ? lista?.clientes || [] : [])]
                      .filter((g) => g.jid !== selJid)
                      .map((g) => (
                        <button
                          key={g.jid}
                          type="button"
                          disabled={encaminhando}
                          onClick={() => void encaminharPara(g.jid)}
                          className="w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left hover:bg-[#f0f2f5] disabled:opacity-50"
                        >
                          <Avatar nome={g.nome} fotoUrl={g.fotoUrl} size={38} grupo={g.tipo === "grupo"} />
                          <span className="flex-1 truncate text-[14px]">{g.nome}</span>
                        </button>
                      ))}
                    {!souAdmin && (lista?.grupos || []).filter((g) => g.jid !== selJid)
                      .length === 0 && (
                      <p className="text-[13px] text-[#8696a0] py-2">
                        Nenhum outro grupo aceito pra encaminhar.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="mt-3 rounded-full py-2.5 text-[13.5px] font-semibold shrink-0"
                    style={{ backgroundColor: "#e9edef", color: "#3b4a54" }}
                    onClick={() => setEncaminharMsg(null)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {/* confirmar apagar */}
            {confirmarApagar && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
                <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl">
                  <div className="text-[16px] font-semibold">
                    Apagar mensagem para todos?
                  </div>
                  <p className="text-[13.8px] text-[#3b4a54] mt-2 leading-relaxed">
                    Ela some para as outras pessoas. Aqui, só você continua
                    vendo o que era.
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
      {menuMsg && selJid && (
        <MenuMensagem
          msg={menuMsg}
          fixada={fixados.mensagens[selJid]?.mensagemId === menuMsg.id}
          favorita={(fixados.favoritas?.[selJid] || []).includes(menuMsg.id)}
          podeAgir={!!conversa?.possoResponder}
          onAcao={acaoMensagem}
          onReagir={(m, emoji) => void reagir(m, emoji)}
          onFechar={() => setMenuMsgId(null)}
        />
      )}
      {dadosDe && selJid && <DadosMensagem jid={selJid} msg={dadosDe} onVoltar={() => setDadosDe(null)} />}
      {grupoAberto && selJid && conversa?.tipo === "grupo" && (
        <TelaGrupo
          jid={selJid}
          nome={conversa.nome}
          fotoUrl={conversa.fotoUrl}
          participantes={conversa.participantes}
          souAdmin={souAdmin}
          erroContato={erroNova}
          onConversar={(jid, nome) => void conversarCom(jid, nome)}
          onIr={(id) => {
            if (!conversa.mensagens.some((m) => m.id === id)) return false;
            setGrupoAberto(false);
            setTimeout(() => setDestaqueMsgId(id), 60);
            return true;
          }}
          onAbrirMidia={setMidiaAberta}
          onMudou={() => { void carregarConversa(selJid, { silencioso: true }); void carregarLista(true); }}
          onVoltar={() => setGrupoAberto(false)}
        />
      )}
      {novaAberta && createPortal(
        <div className="fixed inset-0 z-[260] flex items-start sm:items-center justify-center bg-black/45 p-4 pt-[max(4rem,env(safe-area-inset-top))]" onClick={() => setNovaAberta(false)}>
          <form
            role="dialog"
            aria-label="Nova conversa"
            className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl text-[#111b21]"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); void abrirContato({ numero: novoNumero }); }}
          >
            <div className="text-[17px] font-semibold">Nova conversa</div>
            <label className="block text-[14px] text-[#3b4a54] mt-3">
              Número com DDD
              <input
                autoFocus
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={novoNumero}
                onChange={(e) => setNovoNumero(e.target.value)}
                placeholder="93 99999-9999"
                className="mt-1 w-full rounded-lg border border-[#c5ccd1] px-3 min-h-[48px] text-[17px] outline-none focus:border-[#00a884]"
              />
            </label>
            {erroNova && <p className="text-[13.5px] text-[#b3261e] mt-2" role="alert">{erroNova}</p>}
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setNovaAberta(false)} className="flex-1 rounded-full min-h-[46px] text-[14px] font-semibold" style={{ backgroundColor: "#e9edef", color: "#3b4a54" }}>
                Cancelar
              </button>
              <button type="submit" disabled={abrindoContato || !novoNumero.trim()} className="flex-1 rounded-full min-h-[46px] text-[14px] font-semibold text-white disabled:opacity-60" style={{ backgroundColor: "#00a884" }}>
                {abrindoContato ? "Conferindo…" : "Abrir conversa"}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}
      {/* barra da aba (revisão 24/12/2026 — print riscado do
          Rafael): SÓ as pílulas "Conversas | Grupos", pra todos.
          A pílula "Conexão" e a pílula de status SAÍRAM daqui: a
          tela de Conexão mora nas Configurações (Integrações) e a
          pílula de status acompanha aquela tela (abaixo). */}
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        {botaoVista("conversas", "Conversas")}
        {botaoVista("grupos", "Grupos")}
        {souAdmin && botaoVista("transmissao", "Transmissão")}
      </div>

      {vista === "conexao" && souAdmin && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold">
              <QrCode size={16} /> Conexão do WhatsApp
            </span>
            <span className="ml-auto">{pilulaStatus}</span>
          </div>
          <PainelConexao isAdmin />
        </div>
      )}

      {vista === "transmissao" && souAdmin && (
        <React.Suspense fallback={<div className="py-10 text-center text-[15px] text-[#54656f]">Abrindo…</div>}>
          <Transmissao
            onAbrirConversa={(jid) => {
              setVista("conversas");
              abrirConversa(jid);
            }}
          />
        </React.Suspense>
      )}

      {((vista !== "conexao" && vista !== "transmissao") || !souAdmin) &&
        (ehMobile && selJid
          ? createPortal(quadroConversas, document.body)
          : quadroConversas)}

      {marcando && selJid &&
        createPortal(
          <MarcarLote
            jid={selJid}
            developments={developments}
            onFechar={() => setMarcando(false)}
            onCadastrarVenda={(d, q, l) => {
              setMarcando(false);
              onCadastrarVenda?.(d, q, l);
            }}
            onEnviado={({ jid, ids }) => {
              void carregarConversa(jid, { silencioso: true }).then(() => {
                rolarProFim();
                setDestaqueMsgId(ids[ids.length - 1] || null);
              });
              void carregarLista(true);
            }}
          />,
          document.body
        )}
    </div>
  );
}
