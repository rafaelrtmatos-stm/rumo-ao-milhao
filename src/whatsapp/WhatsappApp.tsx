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
// /api/whatsapp/*) — esta tela só reflete. Painel em "Aceites".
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
  FileText,
  Image as ImageIcon,
  Lock,
  LogOut,
  Mic,
  Pencil,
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
import { ConexaoWhatsappLive } from "../monitoramento/ConexaoWhatsapp";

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
interface PermissoesResp {
  ok: boolean;
  usuarios: Array<{ id: string; nome: string; email: string; isAdmin: boolean }>;
  gruposInstancia: Array<{
    jid: string;
    nome: string;
    participantes?: number;
    aceito: boolean;
    monitorado: boolean;
  }>;
  gruposConhecidos: Array<{
    jid: string;
    nome: string;
    participantes?: number;
    aceito: boolean;
    monitorado: boolean;
  }>;
  clientesConhecidos: Array<{ jid: string; nome: string }>;
  gruposAceitos: string[];
  visibilidade: Record<string, string[]>;
  responder: Record<string, string[]>;
}

// ── Utilidades ─────────────────────────────────────────────────
function authHeaders(): Record<string, string> {
  try {
    const token = localStorage.getItem("localUsersAuthToken");
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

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

// ── Bolha de mensagem ──────────────────────────────────────────
function Bolha({
  msg,
  ehGrupo,
  citadaResolvida,
  primeiraDoBloco,
  onMenu,
  menuAberto,
  onAcao,
}: {
  msg: MensagemItem;
  ehGrupo: boolean;
  citadaResolvida?: { autor?: string; texto: string } | null;
  primeiraDoBloco: boolean;
  onMenu: (id: string | null) => void;
  menuAberto: boolean;
  onAcao: (acao: "responder" | "editar" | "apagar", msg: MensagemItem) => void;
}) {
  const minha = msg.deMim;
  const apagada = msg.tipoMidia === "apagada";
  const corNome = CORES_NOME[hashTexto(msg.autor || "?") % CORES_NOME.length];
  const citada = msg.citada
    ? { autor: msg.citada.autor, texto: msg.citada.texto }
    : citadaResolvida || null;
  return (
    <div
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
            boxShadow: "0 1px 1px rgba(11,20,26,0.13)",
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
              {msg.tipoMidia !== "texto" && ROTULO_MIDIA[msg.tipoMidia] && (
                <div
                  className="flex items-center gap-1.5 text-[13px] font-medium pb-0.5"
                  style={{ color: "#54656f", paddingRight: msg.texto ? 0 : 52 }}
                >
                  <IconeMidia tipo={msg.tipoMidia} />
                  {ROTULO_MIDIA[msg.tipoMidia]}
                </div>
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

// ── Painel de Aceites (só admin) ────────────────────────────────
// O mecanismo do CRM: grupo novo fica REPRESADO até o admin
// aceitar; depois, pessoa por pessoa, o admin marca o que cada
// um pode VER e em qual grupo cada um pode RESPONDER.
function PainelAceites() {
  const [dados, setDados] = useState<PermissoesResp | null>(null);
  const [erro, setErro] = useState("");
  const [aceitos, setAceitos] = useState<Set<string>>(new Set());
  const [vis, setVis] = useState<Record<string, Set<string>>>({});
  const [resp, setResp] = useState<Record<string, Set<string>>>({});
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState("");

  const carregar = useCallback(async () => {
    const r = await fetch("/api/whatsapp/permissoes", {
      headers: authHeaders(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
    const d = j as PermissoesResp;
    setDados(d);
    setAceitos(new Set(d.gruposAceitos || []));
    const v: Record<string, Set<string>> = {};
    for (const [uid, l] of Object.entries(d.visibilidade || {})) {
      v[uid] = new Set(l as string[]);
    }
    setVis(v);
    const rp: Record<string, Set<string>> = {};
    for (const [jid, l] of Object.entries(d.responder || {})) {
      rp[jid] = new Set(l as string[]);
    }
    setResp(rp);
  }, []);

  useEffect(() => {
    carregar().catch((e: any) => setErro(e?.message || "Falha ao carregar."));
  }, [carregar]);

  const alternar = (
    mapa: Record<string, Set<string>>,
    setMapa: React.Dispatch<React.SetStateAction<Record<string, Set<string>>>>,
    chave: string,
    valor: string
  ) => {
    setMapa((prev) => {
      const novo = { ...prev };
      const conj = new Set(novo[chave] || []);
      if (conj.has(valor)) conj.delete(valor);
      else conj.add(valor);
      novo[chave] = conj;
      return novo;
    });
  };

  const salvar = async () => {
    setSalvando(true);
    setMsg("");
    try {
      const visibilidade: Record<string, string[]> = {};
      for (const [uid, conj] of Object.entries(vis)) {
        visibilidade[uid] = [...conj].filter(
          (jid) => !jid.endsWith("@g.us") || aceitos.has(jid)
        );
      }
      const responder: Record<string, string[]> = {};
      for (const jid of aceitos) {
        if (resp[jid] && resp[jid].size > 0) responder[jid] = [...resp[jid]];
      }
      const r = await fetch("/api/whatsapp/permissoes", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          gruposAceitos: [...aceitos],
          visibilidade,
          responder,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setMsg(j?.mensagem || "Salvo.");
      await carregar();
    } catch (e: any) {
      setMsg(e?.message || "Falha ao salvar.");
    } finally {
      setSalvando(false);
    }
  };

  if (erro) {
    return (
      <div className="rounded-md bg-red-50 border border-red-200 text-red-800 text-sm px-4 py-3">
        {erro}
      </div>
    );
  }
  if (!dados) {
    return <div className="text-sm text-neutral-500 py-6">Carregando aceites…</div>;
  }

  const gruposTodos = [
    ...dados.gruposInstancia.map((g) => ({ ...g, origem: "Na instância agora" })),
    ...dados.gruposConhecidos.map((g) => ({ ...g, origem: "Com mensagens gravadas" })),
  ];
  const usuariosComuns = dados.usuarios.filter((u) => !u.isAdmin);
  const gruposAceitosLista = gruposTodos.filter((g) => aceitos.has(g.jid));

  const caixa = (marcado: boolean) => (
    <span
      className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-[4px] border shrink-0"
      style={{
        backgroundColor: marcado ? "#00a884" : "transparent",
        borderColor: marcado ? "#00a884" : "#8696a0",
        color: "#fff",
      }}
    >
      {marcado && <Check size={13} strokeWidth={3.2} />}
    </span>
  );

  return (
    <div className="max-w-3xl space-y-5">
      <div
        className="rounded-md px-4 py-3 text-[13.5px] leading-relaxed"
        style={{ backgroundColor: "#e7f6f0", color: "#075e54" }}
      >
        <strong>Como funciona:</strong> grupo novo <strong>não aparece pra
        ninguém</strong> até você aceitar aqui. Depois do aceite, ele aparece
        pra você — e, pras outras pessoas, <strong>só as conversas que você
        marcar</strong> pra cada uma. Responder é outra liberação, grupo por
        grupo. A trava é no servidor: quem não foi aceito nem recebe a
        conversa.
      </div>

      {/* 1) Aceite de grupos */}
      <section className="rounded-md border border-black/10 bg-white overflow-hidden">
        <header
          className="px-4 py-3 text-white font-semibold text-[15px] flex items-center gap-2"
          style={{ backgroundColor: "#075e54" }}
        >
          <ShieldCheck size={17} /> 1 · Grupos — aceite
        </header>
        {gruposTodos.length === 0 && (
          <p className="px-4 py-3 text-sm text-neutral-500">
            Nenhum grupo encontrado. Com o WhatsApp conectado, os grupos da
            instância aparecem aqui; grupos com mensagens gravadas também.
          </p>
        )}
        <ul className="divide-y divide-[#e9edef]">
          {gruposTodos.map((g) => {
            const aceito = aceitos.has(g.jid);
            return (
              <li key={g.jid} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar nome={g.nome} size={40} grupo />
                <div className="flex-1 min-w-0">
                  <div className="text-[14.5px] font-medium truncate">{g.nome}</div>
                  <div className="text-[12px] text-[#667781]">
                    {g.origem}
                    {g.participantes ? ` · ${g.participantes} participantes` : ""}
                    {g.monitorado ? " · também está no Monitor" : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAceitos((prev) => {
                      const novo = new Set(prev);
                      if (novo.has(g.jid)) novo.delete(g.jid);
                      else novo.add(g.jid);
                      return novo;
                    })
                  }
                  className="rounded-full px-3.5 py-1.5 text-[13px] font-semibold shrink-0"
                  style={
                    aceito
                      ? { backgroundColor: "#e9edef", color: "#3b4a54" }
                      : { backgroundColor: "#00a884", color: "#ffffff" }
                  }
                >
                  {aceito ? "Aceito ✓ · retirar" : "Aceitar"}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 2) Visibilidade por pessoa */}
      <section className="rounded-md border border-black/10 bg-white overflow-hidden">
        <header
          className="px-4 py-3 text-white font-semibold text-[15px] flex items-center gap-2"
          style={{ backgroundColor: "#075e54" }}
        >
          <Users size={17} /> 2 · Quem vê o quê
        </header>
        <p className="px-4 pt-3 text-[13px] text-[#54656f]">
          Você (administrador) vê tudo que está aceito. Pras outras pessoas,
          marque as conversas que cada uma pode abrir:
        </p>
        {usuariosComuns.length === 0 && (
          <p className="px-4 py-3 text-sm text-neutral-500">
            Nenhum outro usuário cadastrado.
          </p>
        )}
        <div className="p-4 space-y-4">
          {usuariosComuns.map((u) => (
            <div key={u.id} className="rounded-md border border-[#e9edef] p-3">
              <div className="font-semibold text-[14.5px] mb-2">
                {u.nome}{" "}
                <span className="font-normal text-[12px] text-[#667781]">
                  {u.email}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1.5">
                {gruposAceitosLista.map((g) => {
                  const marcado = vis[u.id]?.has(g.jid) === true;
                  return (
                    <button
                      key={g.jid}
                      type="button"
                      className="flex items-center gap-2 text-left text-[13.5px] py-0.5"
                      onClick={() => alternar(vis, setVis, u.id, g.jid)}
                    >
                      {caixa(marcado)}
                      <span className="truncate">{g.nome}</span>
                    </button>
                  );
                })}
                {dados.clientesConhecidos.map((c) => {
                  const marcado = vis[u.id]?.has(c.jid) === true;
                  return (
                    <button
                      key={c.jid}
                      type="button"
                      className="flex items-center gap-2 text-left text-[13.5px] py-0.5"
                      onClick={() => alternar(vis, setVis, u.id, c.jid)}
                    >
                      {caixa(marcado)}
                      <span className="truncate">{c.nome} (cliente)</span>
                    </button>
                  );
                })}
              </div>
              {gruposAceitosLista.length === 0 &&
                dados.clientesConhecidos.length === 0 && (
                  <p className="text-[12.5px] text-[#8696a0]">
                    Nada pra liberar ainda — aceite um grupo no passo 1.
                  </p>
                )}
            </div>
          ))}
        </div>
      </section>

      {/* 3) Responder por grupo */}
      <section className="rounded-md border border-black/10 bg-white overflow-hidden">
        <header
          className="px-4 py-3 text-white font-semibold text-[15px] flex items-center gap-2"
          style={{ backgroundColor: "#075e54" }}
        >
          <Send size={16} /> 3 · Quem pode responder
        </header>
        <div className="p-4 space-y-4">
          {gruposAceitosLista.length === 0 && (
            <p className="text-sm text-neutral-500">
              Aceite um grupo no passo 1 pra liberar respostas nele.
            </p>
          )}
          {gruposAceitosLista.map((g) => (
            <div key={g.jid} className="rounded-md border border-[#e9edef] p-3">
              <div className="font-semibold text-[14.5px] mb-2">{g.nome}</div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                {usuariosComuns.map((u) => {
                  const marcado = resp[g.jid]?.has(u.id) === true;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className="flex items-center gap-2 text-[13.5px] py-0.5"
                      onClick={() => alternar(resp, setResp, g.jid, u.id)}
                    >
                      {caixa(marcado)}
                      {u.nome}
                    </button>
                  );
                })}
                {usuariosComuns.length === 0 && (
                  <span className="text-[12.5px] text-[#8696a0]">
                    Só você responde (administrador).
                  </span>
                )}
              </div>
            </div>
          ))}
          <p className="text-[12.5px] text-[#8696a0]">
            Você (administrador) responde em qualquer grupo aceito. Editar e
            apagar mensagem seguem a mesma permissão de responder.
          </p>
        </div>
      </section>

      <div className="sticky bottom-3 flex items-center gap-3">
        <button
          type="button"
          disabled={salvando}
          onClick={salvar}
          className="rounded-full px-6 py-2.5 text-white font-semibold text-[14.5px] shadow-md disabled:opacity-60"
          style={{ backgroundColor: "#00a884" }}
        >
          {salvando ? "Salvando…" : "Salvar aceites e permissões"}
        </button>
        {msg && (
          <span className="text-[13px] bg-white rounded-md px-3 py-2 shadow border border-black/5">
            {msg}
          </span>
        )}
      </div>
    </div>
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
      const r = await fetch("/api/whatsapp/conexao/desconectar", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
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
  const [vista, setVista] = useState<"conversas" | "conexao" | "aceites">(
    "conversas"
  );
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
  const [loteQuadra, setLoteQuadra] = useState("");
  const [loteNumero, setLoteNumero] = useState("");
  const [loteSel, setLoteSel] = useState<{ quadra: string; lote: string } | null>(
    null
  );
  const [avisoLote, setAvisoLote] = useState<any | null>(null);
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
      const r = await fetch(`/api/whatsapp/conversas?${qs.toString()}`, {
        headers: authHeaders(),
      });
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
        const r = await fetch(
          `/api/whatsapp/conversas/${encodeURIComponent(jid)}/mensagens?limite=300`,
          { headers: authHeaders() }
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

  const abrirConversa = (jid: string) => {
    setSelJid(jid);
    setConversa(null);
    setTexto("");
    setCitando(null);
    setEditando(null);
    setLoteSel(null);
    setLoteAberto(false);
    setErroEnvio("");
    setMenuMsgId(null);
    void carregarConversa(jid);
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
      const r = await fetch("/api/whatsapp/enviar", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          jid: selJid,
          texto: txt,
          ...(citando ? { citadaId: citando.id } : {}),
          ...(loteSel ? { lote: loteSel } : {}),
          confirmadoVendido,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j?.error === "lote_ja_vendido") {
        setAvisoLote(j.lote || {});
        return;
      }
      if (!r.ok) {
        throw new Error(j?.mensagem || j?.error || `HTTP ${r.status}`);
      }
      setTexto("");
      setCitando(null);
      setLoteSel(null);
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
      const r = await fetch("/api/whatsapp/editar", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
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
      const r = await fetch("/api/whatsapp/apagar", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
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
        {eu?.isAdmin &&
          botaoVista(
            "aceites",
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} /> Aceites
              {totalPendentes > 0 && (
                <span
                  className="rounded-full px-1.5 text-[11px] font-bold"
                  style={{ backgroundColor: "#25d366", color: "#ffffff" }}
                >
                  {totalPendentes}
                </span>
              )}
            </span>
          )}
        <span
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium"
          style={{
            backgroundColor: conectado ? "#e7f6f0" : "#fef3c7",
            color: conectado ? "#075e54" : "#92400e",
          }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: conectado ? "#25d366" : "#f59e0b" }}
          />
          {lista
            ? conectado
              ? `Conectado${lista.conexao.numero ? ` · ${lista.conexao.numero}` : ""}`
              : "Não conectado"
            : "Verificando…"}
        </span>
      </div>

      {vista === "conexao" && <PainelConexao isAdmin={!!eu?.isAdmin} />}
      {vista === "aceites" && eu?.isAdmin && <PainelAceites />}

      {vista === "conversas" && (
        <div
          className="relative flex overflow-hidden rounded-md border border-black/10 bg-white shadow-sm"
          style={{ height: "calc(100dvh - 175px)", minHeight: 520 }}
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
                    ? "Administrador — aceita os grupos em Aceites"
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
              <button
                type="button"
                onClick={() => setVista("aceites")}
                className="text-left px-4 py-2.5 text-[12.8px] font-medium shrink-0"
                style={{ backgroundColor: "#e7f6f0", color: "#075e54" }}
              >
                {totalPendentes}{" "}
                {totalPendentes === 1 ? "grupo esperando" : "grupos esperando"}{" "}
                aceite — tocar pra liberar
              </button>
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
                      ? "Aceite os grupos na aba Aceites pra eles aparecerem nesta lista."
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
                  className="flex items-center gap-2.5 px-3 sm:px-4 py-2 shrink-0 z-10"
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
                  className="flex-1 overflow-y-auto px-3 sm:px-8 lg:px-14 py-2"
                  onClick={() => menuMsgId && setMenuMsgId(null)}
                >
                  {carregandoConversa && !conversa && (
                    <div className="text-center text-[13px] text-[#667781] py-6">
                      Carregando a conversa…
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
                      quem libera a resposta é o administrador, em Aceites.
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

                {/* linha do lote (trava do lote vendido) */}
                {loteAberto && podeEnviar && (
                  <div
                    className="mx-2 sm:mx-3 mt-1 rounded-t-lg px-3 py-2 flex items-center gap-2 flex-wrap shrink-0"
                    style={{ backgroundColor: "#f0f2f5" }}
                  >
                    <Tag size={15} style={{ color: "#075e54" }} />
                    <span className="text-[12.8px] text-[#3b4a54]">
                      Mensagem sobre o lote:
                    </span>
                    <input
                      value={loteQuadra}
                      onChange={(e) => setLoteQuadra(e.target.value)}
                      placeholder="Quadra"
                      className="w-20 rounded-md border border-[#d1d7db] px-2 py-1 text-[13px] outline-none bg-white"
                    />
                    <input
                      value={loteNumero}
                      onChange={(e) => setLoteNumero(e.target.value)}
                      placeholder="Lote"
                      className="w-20 rounded-md border border-[#d1d7db] px-2 py-1 text-[13px] outline-none bg-white"
                    />
                    <button
                      type="button"
                      className="rounded-full px-3 py-1 text-[12.5px] font-semibold text-white disabled:opacity-50"
                      style={{ backgroundColor: "#00a884" }}
                      disabled={!loteQuadra.trim() || !loteNumero.trim()}
                      onClick={() => {
                        setLoteSel({
                          quadra: loteQuadra.trim(),
                          lote: loteNumero.trim(),
                        });
                        setLoteAberto(false);
                      }}
                    >
                      Marcar lote
                    </button>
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
                )}
                {loteSel && podeEnviar && (
                  <div className="mx-2 sm:mx-3 mt-1 shrink-0">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full pl-2.5 pr-1.5 py-1 text-[12.5px] font-medium"
                      style={{ backgroundColor: "#d9fdd3", color: "#075e54" }}
                    >
                      <Tag size={13} /> Quadra {loteSel.quadra} · Lote{" "}
                      {loteSel.lote} — o sistema confere se já foi vendido
                      antes de enviar
                      <button
                        type="button"
                        aria-label="Remover lote"
                        onClick={() => setLoteSel(null)}
                        className="rounded-full hover:bg-black/10 p-0.5"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  </div>
                )}

                {/* barra de digitação */}
                <div
                  className="flex items-end gap-2 px-2 sm:px-3 py-2 shrink-0"
                  style={{ backgroundColor: "#f0f2f5" }}
                >
                  {podeEnviar && (
                    <button
                      type="button"
                      title="Mensagem sobre um lote (confere se já vendeu)"
                      onClick={() => setLoteAberto((v) => !v)}
                      className="rounded-full p-2.5 hover:bg-black/5 shrink-0"
                      style={{ color: loteSel ? "#00a884" : "#54656f" }}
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

            {/* aviso do lote já vendido */}
            {avisoLote && (
              <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
                <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-xl">
                  <div
                    className="text-[16px] font-semibold"
                    style={{ color: "#b3261e" }}
                  >
                    Este lote já está vendido
                  </div>
                  <p className="text-[13.8px] text-[#3b4a54] mt-2 leading-relaxed">
                    {avisoLote.empreendimento ? (
                      <>
                        {avisoLote.empreendimento} · Quadra {avisoLote.quadra} ·
                        Lote {avisoLote.lote}
                        <br />
                      </>
                    ) : null}
                    {avisoLote.clienteNome
                      ? `Comprado por ${avisoLote.clienteNome}`
                      : "Consta como vendido no cadastro"}
                    {avisoLote.dataVenda
                      ? ` em ${new Date(
                          avisoLote.dataVenda
                        ).toLocaleDateString("pt-BR")}`
                      : ""}
                    . Enviar a mensagem mesmo assim?
                  </p>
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
      )}
    </div>
  );
}
