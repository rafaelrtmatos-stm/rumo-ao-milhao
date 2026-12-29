// ─────────────────────────────────────────────────────────────────────────────
// TELA DE WHATSAPP DO MONITORAMENTO (22/12/2026 — desenho fechado
// com o Rafael em 22/12/2026 07:53 + 16:55–16:57, prévia aprovada
// em monitoramento-conversa-previa/):
//
// Uma tela com a CARA do WhatsApp dentro da aba Monitor, na mesma
// linguagem visual do Cadastro por Conversa (cabeçalho #075e54,
// bolhas #d9fdd3/brancas, fundo #efeae2):
// - LISTA: só os grupos SELECIONADOS (cada um com seu
//   empreendimento) + as conversas de CLIENTES (1:1) — estas só
//   aparecem se o servidor liberar (a permissão é checada na API,
//   não aqui).
// - CONVERSA: mensagens reais gravadas pelo webhook
//   (mon_mensagens). Responder num grupo só com a permissão de
//   responder NAQUELE grupo; antes de enviar sobre um lote, se o
//   lote estiver VENDIDO no cadastro, a tela mostra o aviso (quem
//   comprou/quando) e pede confirmação — e o servidor confere de
//   novo (trava dupla).
// - MODO COLAR: cola a conversa copiada do WhatsApp, o sistema
//   interpreta na conversa (marcações, duplicidade conta-uma-vez,
//   linha não entendida avisada sem marcar) e só grava no botão
//   "Aplicar marcações". Funciona mesmo sem a conexão ao vivo.
// - PERMISSÕES (só admin, componente PermissoesWhatsappMonitor):
//   quem vê as conversas de clientes e quem responde em cada
//   grupo. Padrão: ninguém vê cliente, ninguém responde.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCheck,
  ClipboardPaste,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  RefreshCw,
  Send,
  ShieldCheck,
  Tag,
  User,
  Users,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import {
  analisarConversaColada,
  interpretarColagem,
  type InterpretacaoColagem,
} from "./colarConversa";
import {
  VINCULO_MULTI,
  extrairLotes,
  type ContextoGrupoMotor,
} from "./motor";
import {
  construirBolinhasDoCadastro,
  type EmpreendimentoAoVivoMon,
} from "./dados";

// ── Tipos da API ────────────────────────────────────────────────────────────

interface UltimaMensagem {
  texto: string;
  remetenteNome: string | null;
  em: string;
  tipoMidia: string;
  deMim: boolean;
}

interface ConversaResumo {
  jid: string;
  tipo: "grupo" | "cliente";
  nome: string;
  numero?: string;
  empreendimento?: string | null;
  multi?: boolean;
  totalMensagens: number;
  ultimaMensagem: UltimaMensagem | null;
  possoResponder: boolean;
  fotoUrl?: string;
}

interface MensagemChat {
  chave: string;
  jid: string;
  mensagemId: string;
  remetenteNome?: string;
  texto: string;
  tipoMidia: string;
  em: string;
  deMim: boolean;
  resultadoTipo?: string;
  /** Tipo que a mensagem tinha antes de ser apagada (a apagada
   *  continua se mostrando pelo que ela era — correção do Rafael,
   *  28/12/2026). */
  tipoAntes?: string;
}

interface DadosConversas {
  eu: { id: string; nome: string | null; isAdmin: boolean; podeVerClientes: boolean };
  conexao: {
    configurada: boolean;
    conectado: boolean;
    estado: string;
    numero: string | null;
    mensagem: string;
  } | null;
  selecaoConfigurada: boolean;
  persistenciaConfigurada: boolean;
  grupos: ConversaResumo[];
  clientes: ConversaResumo[];
}

// ── Utilidades ──────────────────────────────────────────────────────────────

const CORES_NOME = [
  "#e91e63", "#9c27b0", "#3f51b5", "#009688",
  "#ff7043", "#795548", "#607d8b", "#f44336", "#673ab7", "#00838f",
];
function corDoNome(nome: string): string {
  let h = 0;
  for (let i = 0; i < nome.length; i++) h = (h * 31 + nome.charCodeAt(i)) >>> 0;
  return CORES_NOME[h % CORES_NOME.length];
}

function fmtHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function fmtQuandoLista(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(ontem.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return fmtHora(iso);
  if (d.toDateString() === ontem.toDateString()) return "ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function iniciais(nome: string): string {
  const partes = (nome || "?").trim().split(/\s+/);
  return ((partes[0]?.[0] || "?") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

/** Parte de chave comparável ("06" = "6") — mesmo critério do dados.ts. */
function parteComparavel(v: unknown): string {
  const t = String(v ?? "").trim().toUpperCase();
  return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t;
}

export interface LoteVendidoInfo {
  empreendimento: string;
  quadra: string;
  lote: string;
  clienteNome?: string;
  dataVenda?: string;
}

/** Checagem LOCAL do lote vendido (cadastro vivo que a aba já tem):
 *  devolve a ficha quando o lote está vendido/indisponível. */
function checarLoteVendidoLocal(
  devs: EmpreendimentoAoVivoMon[] | undefined,
  empreendimento: string,
  quadra: string,
  lote: string
): LoteVendidoInfo | null {
  if (!devs?.length || !empreendimento) return null;
  const bolinhas = construirBolinhasDoCadastro(devs);
  const chaveMapa = Object.keys(bolinhas).find(
    (k) =>
      k.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase() ===
      empreendimento.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
  );
  const dev = devs.find(
    (d) =>
      (d.nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase() ===
      empreendimento.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
  );
  let status = "";
  if (chaveMapa) {
    const ponto = bolinhas[chaveMapa].find(
      (p) => parteComparavel(p[0]) === parteComparavel(quadra) && parteComparavel(p[1]) === parteComparavel(lote)
    );
    if (ponto) status = ponto[2];
  }
  let clienteNome: string | undefined;
  let dataVenda: string | undefined;
  for (const [chave, info] of Object.entries(dev?.lotesInfo || {})) {
    const corte = chave.indexOf("-");
    if (corte <= 0) continue;
    if (
      parteComparavel(chave.slice(0, corte)) === parteComparavel(quadra) &&
      parteComparavel(chave.slice(corte + 1)) === parteComparavel(lote)
    ) {
      if (!status && typeof info?.status === "string") status = info.status;
      if (typeof info?.clienteNome === "string") clienteNome = info.clienteNome;
      if (typeof info?.dataVenda === "string") dataVenda = info.dataVenda;
      break;
    }
  }
  if (status === "vendido" || status === "indisponivel" || status === "bloqueado") {
    return { empreendimento, quadra, lote, clienteNome, dataVenda };
  }
  return null;
}

// ── Avatar ──────────────────────────────────────────────────────────────────

function Avatar({ nome, fotoUrl, grupo }: { nome: string; fotoUrl?: string; grupo?: boolean }) {
  if (fotoUrl) {
    return <img src={fotoUrl} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />;
  }
  return (
    <div
      className="w-10 h-10 rounded-full shrink-0 flex items-center justify-center text-white text-[13px] font-bold"
      style={{ backgroundColor: grupo ? "#00a884" : "#607d8b" }}
    >
      {grupo ? <Users size={18} /> : iniciais(nome)}
    </div>
  );
}

// ── Bolha de mensagem ───────────────────────────────────────────────────────

function BolhaMensagem({ m, mostrarAutor }: { m: MensagemChat; mostrarAutor: boolean }) {
  const hora = (
    <span className="flex items-center gap-1 justify-end text-[11px] text-[#667781] mt-1 float-right ml-2">
      {fmtHora(m.em)}
      {m.deMim && <CheckCheck size={15} style={{ color: "#53bdeb" }} />}
    </span>
  );
  // Apagada no grupo (correção do Rafael, 28/12/2026 20:58): a
  // mensagem NÃO some daqui nem vira só um aviso — ela continua
  // sendo a mesma mensagem (pelo tipo que tinha antes de apagar),
  // só que OPACA, com a legendinha "mensagem apagada" dizendo o
  // porquê. O texto original fica guardado no banco (texto_original
  // não é tocado quando a mensagem é apagada).
  const apagada = m.tipoMidia === "apagada" || m.resultadoTipo === "apagada";
  const tipoEfetivo = apagada ? m.tipoAntes || "texto" : m.tipoMidia;
  let conteudo: React.ReactNode = m.texto;
  if (tipoEfetivo === "imagem") {
    conteudo = (
      <span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#54656f]">
          <ImageIcon size={15} /> imagem
        </span>
        {m.texto ? <span className="block mt-0.5">{m.texto}</span> : null}
      </span>
    );
  } else if (tipoEfetivo === "audio") {
    conteudo = (
      <span className="inline-flex items-center gap-1.5 font-semibold text-[#54656f]">
        <Mic size={15} /> áudio
      </span>
    );
  } else if (tipoEfetivo === "documento") {
    conteudo = (
      <span>
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#54656f]">
          <FileText size={15} /> documento
        </span>
        {m.texto ? <span className="block mt-0.5">{m.texto}</span> : null}
      </span>
    );
  }
  return (
    <div
      className={`max-w-[85%] px-2.5 py-1.5 shadow-sm text-[14px] leading-snug whitespace-pre-wrap break-words ${
        m.deMim
          ? "self-end rounded-lg rounded-tr-none"
          : "self-start bg-white rounded-lg rounded-tl-none"
      }`}
      style={{
        ...(m.deMim ? { backgroundColor: "#d9fdd3" } : {}),
        ...(apagada ? { opacity: 0.6 } : {}),
      }}
    >
      {mostrarAutor && !m.deMim && m.remetenteNome && (
        <div className="text-[12.5px] font-bold leading-tight" style={{ color: corDoNome(m.remetenteNome) }}>
          {m.remetenteNome}
        </div>
      )}
      {conteudo}
      {apagada && (
        <span className="block italic text-[11px] text-[#667781] mt-0.5">
          mensagem apagada
        </span>
      )}
      {hora}
    </div>
  );
}

// ── A tela ──────────────────────────────────────────────────────────────────

type Vista = "lista" | "conversa" | "colar";

export function WhatsappMonitor({
  empreendimentosAoVivo,
}: {
  empreendimentosAoVivo?: EmpreendimentoAoVivoMon[];
}) {
  const [dados, setDados] = useState<DadosConversas | null>(null);
  const [erroLista, setErroLista] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [vista, setVista] = useState<Vista>("lista");
  const [jidAberto, setJidAberto] = useState<string | null>(null);
  const [meta, setMeta] = useState<ConversaResumo | null>(null);
  const [mensagens, setMensagens] = useState<MensagemChat[]>([]);
  const [carregandoMsgs, setCarregandoMsgs] = useState(false);
  const fimChatRef = useRef<HTMLDivElement | null>(null);

  const carregarLista = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await authFetch("/api/monitoramento/whatsapp/conversas");
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setDados(j as DadosConversas);
      setErroLista("");
    } catch (e: any) {
      setErroLista(
        `Não foi possível carregar as conversas agora (${e?.message || "sem conexão com o servidor"}).`
      );
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregarLista();
  }, [carregarLista]);

  const abrirConversa = useCallback(async (c: ConversaResumo) => {
    setJidAberto(c.jid);
    setMeta(c);
    setVista("conversa");
    setCarregandoMsgs(true);
    setMensagens([]);
    try {
      const r = await authFetch(
        `/api/monitoramento/whatsapp/conversas/${encodeURIComponent(c.jid)}/mensagens`
      );
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setMensagens(j.mensagens as MensagemChat[]);
      if (j.conversa) {
        setMeta((m) => ({ ...(m as ConversaResumo), ...j.conversa }));
      }
    } catch (e: any) {
      setMensagens([]);
      setErroLista(e?.message || "Não foi possível abrir a conversa.");
    }
    setCarregandoMsgs(false);
  }, []);

  useEffect(() => {
    if (vista === "conversa") {
      fimChatRef.current?.scrollIntoView({ block: "end" });
    }
  }, [mensagens, vista]);

  const todas = useMemo(
    () => [...(dados?.grupos ?? []), ...(dados?.clientes ?? [])],
    [dados]
  );

  return (
    <div className="rounded-2xl overflow-hidden border border-slate-300 flex flex-col" style={{ backgroundColor: "#efeae2" }}>
      {/* Cabeçalho estilo WhatsApp */}
      <div
        className="text-white px-3 py-2.5 flex items-center gap-2.5 shrink-0"
        style={{ backgroundColor: "#075e54" }}
      >
        {vista !== "lista" ? (
          <button
            type="button"
            aria-label="Voltar para a lista"
            onClick={() => setVista("lista")}
            className="p-1 -ml-1 active:scale-95"
          >
            <ArrowLeft size={21} />
          </button>
        ) : null}
        {vista === "conversa" && meta ? (
          <>
            <Avatar nome={meta.nome} fotoUrl={meta.fotoUrl} grupo={meta.tipo === "grupo"} />
            <div className="min-w-0 flex-1">
              <div className="font-bold text-[15px] leading-tight truncate">{meta.nome}</div>
              <div className="text-[12px] text-[#cfe8e2] leading-tight truncate">
                {meta.tipo === "grupo"
                  ? meta.multi
                    ? "Grupo monitorado · vários empreendimentos"
                    : `Grupo monitorado · ${meta.empreendimento || "sem empreendimento vinculado"}`
                  : meta.numero || ""}
              </div>
            </div>
          </>
        ) : vista === "colar" ? (
          <div className="min-w-0 flex-1">
            <div className="font-bold text-[15px] leading-tight">Colar conversa do grupo</div>
            <div className="text-[12px] text-[#cfe8e2] leading-tight">
              O sistema lê as marcações — nada é gravado sem o seu OK
            </div>
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <div className="font-bold text-[15px] leading-tight">WhatsApp do Monitoramento</div>
            <div className="text-[12px] text-[#cfe8e2] leading-tight">
              {dados?.conexao?.conectado
                ? `Conectado${dados.conexao.numero ? ` · ${dados.conexao.numero}` : ""}`
                : "Não conectado — o modo Colar conversa funciona mesmo assim"}
            </div>
          </div>
        )}
        {vista === "lista" && (
          <>
            <button
              type="button"
              onClick={() => setVista("colar")}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-bold bg-white/15 hover:bg-white/25 rounded-full px-3 py-1.5 active:scale-95"
            >
              <ClipboardPaste size={15} /> Colar conversa
            </button>
            <button
              type="button"
              aria-label="Atualizar"
              onClick={carregarLista}
              className="p-1.5 active:scale-95"
            >
              <RefreshCw size={18} className={carregando ? "animate-spin" : ""} />
            </button>
          </>
        )}
      </div>

      {vista === "lista" && (
        <ListaConversas
          dados={dados}
          erro={erroLista}
          carregando={carregando}
          onAbrir={abrirConversa}
        />
      )}
      {vista === "conversa" && meta && (
        <ConversaAberta
          meta={meta}
          mensagens={mensagens}
          carregando={carregandoMsgs}
          empreendimentosAoVivo={empreendimentosAoVivo}
          onVoltar={() => setVista("lista")}
          onRecarregar={() => abrirConversa(meta)}
          fimRef={fimChatRef}
        />
      )}
      {vista === "colar" && (
        <ModoColar
          grupos={dados?.grupos ?? []}
          empreendimentosAoVivo={empreendimentosAoVivo}
          onAplicado={carregarLista}
        />
      )}
      {/* Mantém `todas` referenciado (uso futuro: busca na lista). */}
      <span className="hidden">{todas.length}</span>
    </div>
  );
}

// ── Lista de conversas ──────────────────────────────────────────────────────

function ListaConversas({
  dados,
  erro,
  carregando,
  onAbrir,
}: {
  dados: DadosConversas | null;
  erro: string;
  carregando: boolean;
  onAbrir: (c: ConversaResumo) => void;
}) {
  if (carregando && !dados) {
    return (
      <div className="p-6 text-center text-sm text-[#54656f] flex items-center justify-center gap-2">
        <Loader2 size={16} className="animate-spin" /> Carregando as conversas…
      </div>
    );
  }
  if (erro && !dados) {
    return <div className="p-4 text-sm font-semibold text-red-700 bg-red-50">{erro}</div>;
  }
  if (!dados) return null;
  const linha = (c: ConversaResumo) => (
    <button
      key={c.jid}
      type="button"
      onClick={() => onAbrir(c)}
      className="w-full flex items-center gap-3 px-3 py-2.5 bg-white hover:bg-[#f0f2f5] text-left border-b border-slate-100 active:bg-[#e7e7e7]"
    >
      <Avatar nome={c.nome} fotoUrl={c.fotoUrl} grupo={c.tipo === "grupo"} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-semibold text-[15px] text-[#111b21] truncate">{c.nome}</span>
          {c.ultimaMensagem && (
            <span className="text-[11.5px] text-[#667781] shrink-0">
              {fmtQuandoLista(c.ultimaMensagem.em)}
            </span>
          )}
        </div>
        <div className="text-[13px] text-[#667781] truncate flex items-center gap-1">
          {c.ultimaMensagem ? (
            <>
              {c.ultimaMensagem.deMim && (
                <CheckCheck size={15} className="shrink-0" style={{ color: "#53bdeb" }} />
              )}
              <span className="truncate">
                {c.ultimaMensagem.tipoMidia === "texto" || !c.ultimaMensagem.tipoMidia
                  ? c.ultimaMensagem.texto
                  : c.ultimaMensagem.tipoMidia === "documento"
                    ? "📄 documento"
                    : c.ultimaMensagem.tipoMidia === "imagem"
                      ? "📷 imagem"
                      : c.ultimaMensagem.tipoMidia === "audio"
                        ? "🎤 áudio"
                        : c.ultimaMensagem.texto}
              </span>
            </>
          ) : (
            <span className="italic">Sem mensagens registradas ainda</span>
          )}
        </div>
        {c.tipo === "grupo" && (
          <div className="text-[11.5px] font-semibold text-[#00a884]">
            {c.multi ? "Vários empreendimentos" : c.empreendimento || ""}
          </div>
        )}
      </div>
    </button>
  );
  return (
    <div className="overflow-y-auto" style={{ maxHeight: 560 }}>
      {dados.conexao && !dados.conexao.conectado && (
        <div className="px-3 py-2 text-[12.5px] font-semibold text-amber-900 bg-[#fdf3c6] border-b border-amber-200 flex gap-2">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          <span>
            O WhatsApp do Monitoramento não está conectado: as conversas ao vivo aparecem
            quando a conexão for feita na seção Conexão. O que já foi gravado continua
            visível, e o modo <strong>Colar conversa</strong> funciona agora.
          </span>
        </div>
      )}
      {!dados.selecaoConfigurada && dados.grupos.length === 0 && (
        <div className="p-4 text-sm text-[#54656f] bg-white">
          Nenhum grupo selecionado ainda. Selecione os grupos na seção{" "}
          <strong>Grupos monitorados</strong> — só eles aparecem aqui.
        </div>
      )}
      {dados.grupos.map(linha)}
      {dados.clientes.length > 0 && (
        <>
          <div className="px-3 py-1.5 text-[11.5px] font-black uppercase tracking-wide text-[#54656f] bg-[#f0f2f5] flex items-center gap-1.5">
            <User size={12} /> Conversas de clientes
          </div>
          {dados.clientes.map(linha)}
        </>
      )}
      {dados.grupos.length === 0 && dados.clientes.length === 0 && dados.selecaoConfigurada && (
        <div className="p-4 text-sm text-[#54656f] bg-white">
          Nenhuma conversa registrada ainda.
        </div>
      )}
    </div>
  );
}

// ── Conversa aberta (mensagens + responder) ─────────────────────────────────

function ConversaAberta({
  meta,
  mensagens,
  carregando,
  empreendimentosAoVivo,
  onVoltar,
  onRecarregar,
  fimRef,
}: {
  meta: ConversaResumo;
  mensagens: MensagemChat[];
  carregando: boolean;
  empreendimentosAoVivo?: EmpreendimentoAoVivoMon[];
  onVoltar: () => void;
  onRecarregar: () => void;
  fimRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [rascunho, setRascunho] = useState("");
  const [loteAnexo, setLoteAnexo] = useState<{ quadra: string; lote: string } | null>(null);
  const [mostrarAnexo, setMostrarAnexo] = useState(false);
  const [avisoVendido, setAvisoVendido] = useState<LoteVendidoInfo | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");
  const [okEnvio, setOkEnvio] = useState(false);

  const podeResponder = meta.tipo === "grupo" && meta.possoResponder;

  /** Lote em referência neste envio: o anexo manual ou o primeiro
   *  lote citado no próprio texto (quando o grupo tem empreendimento
   *  único, dá pra conferir). */
  const loteDaMensagem = useCallback((): { empreendimento: string; quadra: string; lote: string } | null => {
    if (loteAnexo && meta.empreendimento) {
      return { empreendimento: meta.empreendimento, ...loteAnexo };
    }
    if (meta.empreendimento) {
      const achados = extrairLotes(rascunho);
      if (achados.length > 0) {
        return { empreendimento: meta.empreendimento, ...achados[0] };
      }
    }
    return null;
  }, [loteAnexo, meta.empreendimento, rascunho]);

  const enviar = useCallback(
    async (confirmadoVendido: boolean) => {
      const texto = rascunho.trim();
      if (!texto || enviando) return;
      const lote = loteDaMensagem();
      if (!confirmadoVendido && lote) {
        const vendido = checarLoteVendidoLocal(
          empreendimentosAoVivo,
          lote.empreendimento,
          lote.quadra,
          lote.lote
        );
        if (vendido) {
          setAvisoVendido(vendido);
          return;
        }
      }
      setEnviando(true);
      setErroEnvio("");
      try {
        const r = await authFetch("/api/monitoramento/whatsapp/enviar", {
          method: "POST",
          body: JSON.stringify({
            jid: meta.jid,
            texto,
            ...(lote ? { lote } : {}),
            ...(confirmadoVendido ? { confirmadoVendido: true } : {}),
          }),
        });
        const j = await r.json().catch(() => null);
        if (r.status === 409 && j?.error === "lote_ja_vendido" && j?.lote) {
          // O servidor achou o lote vendido (o cadastro vivo daqui
          // não tinha): mostra o aviso com os dados do servidor.
          setAvisoVendido({
            empreendimento: j.lote.empreendimento,
            quadra: j.lote.quadra,
            lote: j.lote.lote,
            clienteNome: j.lote.clienteNome,
            dataVenda: j.lote.dataVenda,
          });
          setEnviando(false);
          return;
        }
        if (!r.ok) throw new Error(j?.mensagem || j?.error || `HTTP ${r.status}`);
        setRascunho("");
        setLoteAnexo(null);
        setAvisoVendido(null);
        setOkEnvio(true);
        setTimeout(() => setOkEnvio(false), 2500);
        onRecarregar();
      } catch (e: any) {
        setErroEnvio(e?.message || "Não foi possível enviar agora.");
      }
      setEnviando(false);
    },
    [rascunho, enviando, loteDaMensagem, empreendimentosAoVivo, meta.jid, onRecarregar]
  );

  return (
    <>
      <div
        className="flex flex-col gap-2 px-2.5 py-3 overflow-y-auto"
        style={{
          height: 470,
          backgroundImage: "radial-gradient(rgba(0,0,0,.05) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      >
        {carregando ? (
          <div className="text-center text-sm text-[#54656f] flex items-center justify-center gap-2 py-6">
            <Loader2 size={16} className="animate-spin" /> Carregando as mensagens…
          </div>
        ) : mensagens.length === 0 ? (
          <div className="self-center bg-white rounded-lg shadow-sm px-3 py-2 text-[13px] text-[#54656f]">
            Nenhuma mensagem registrada nesta conversa ainda.
          </div>
        ) : (
          mensagens.map((m) => (
            <BolhaMensagem key={m.chave} m={m} mostrarAutor={meta.tipo === "grupo"} />
          ))
        )}
        {avisoVendido && (
          <div className="self-stretch bg-[#fff8e1] border border-[#f2c94c] rounded-lg shadow-sm px-3 py-2.5 text-[13.5px] text-[#111b21]">
            <p className="font-bold text-[#b54708] flex items-center gap-1.5">
              <AlertTriangle size={15} /> Este lote já está vendido
            </p>
            <p className="mt-1">
              Quadra {avisoVendido.quadra}, Lote {avisoVendido.lote} —{" "}
              {avisoVendido.empreendimento}
              {avisoVendido.clienteNome ? (
                <>
                  {" "}— comprado por <strong>{avisoVendido.clienteNome}</strong>
                  {avisoVendido.dataVenda
                    ? ` em ${new Date(`${avisoVendido.dataVenda}T12:00:00`).toLocaleDateString("pt-BR")}`
                    : ""}
                </>
              ) : (
                " — vendido no cadastro"
              )}
              . Sua mensagem fala desse lote. Enviar mesmo assim?
            </p>
            <div className="flex gap-2 mt-2">
              <button
                type="button"
                disabled={enviando}
                onClick={() => enviar(true)}
                className="px-3 py-1.5 rounded-full text-white text-[13px] font-bold active:scale-95 disabled:opacity-50"
                style={{ backgroundColor: "#00a884" }}
              >
                Enviar mesmo assim
              </button>
              <button
                type="button"
                onClick={() => setAvisoVendido(null)}
                className="px-3 py-1.5 rounded-full bg-white border border-slate-300 text-[13px] font-bold active:scale-95"
              >
                Não enviar
              </button>
            </div>
          </div>
        )}
        {erroEnvio && (
          <div className="self-stretch bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-[13px] font-semibold text-red-700">
            {erroEnvio}
          </div>
        )}
        {okEnvio && (
          <div className="self-center bg-white rounded-full shadow-sm px-3 py-1 text-[12.5px] font-bold text-[#027a48]">
            Mensagem enviada ✔
          </div>
        )}
        <div ref={fimRef} />
      </div>

      {/* Rodapé: responder (grupo + permissão) ou aviso */}
      {podeResponder ? (
        <div className="shrink-0 px-2 py-2" style={{ backgroundColor: "#f0f2f5" }}>
          {mostrarAnexo && (
            <div className="flex items-center gap-2 mb-2 bg-white rounded-xl px-3 py-2">
              <Tag size={15} className="text-[#00a884] shrink-0" />
              <span className="text-[13px] font-semibold text-[#54656f]">Lote desta mensagem:</span>
              <input
                value={loteAnexo?.quadra ?? ""}
                onChange={(e) =>
                  setLoteAnexo((l) => ({ quadra: e.target.value, lote: l?.lote ?? "" }))
                }
                placeholder="Quadra"
                className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-[13px] font-bold"
              />
              <input
                value={loteAnexo?.lote ?? ""}
                onChange={(e) =>
                  setLoteAnexo((l) => ({ quadra: l?.quadra ?? "", lote: e.target.value }))
                }
                placeholder="Lote"
                className="w-20 px-2 py-1 rounded-lg border border-slate-300 text-[13px] font-bold"
              />
              <button
                type="button"
                aria-label="Remover lote"
                onClick={() => {
                  setLoteAnexo(null);
                  setMostrarAnexo(false);
                }}
                className="p-1 text-[#667781]"
              >
                <X size={16} />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <button
              type="button"
              aria-label="Referenciar um lote"
              title="Referenciar um lote (a tela confere se já está vendido)"
              onClick={() => setMostrarAnexo((v) => !v)}
              className="p-2.5 text-[#54656f] active:scale-95 shrink-0"
            >
              <Tag size={20} />
            </button>
            <textarea
              value={rascunho}
              onChange={(e) => setRascunho(e.target.value)}
              rows={1}
              placeholder="Mensagem"
              className="flex-1 bg-white rounded-3xl px-4 py-2.5 text-[14.5px] outline-none resize-none max-h-28"
            />
            <button
              type="button"
              aria-label="Enviar"
              disabled={!rascunho.trim() || enviando}
              onClick={() => enviar(false)}
              className="w-11 h-11 rounded-full text-white flex items-center justify-center active:scale-95 disabled:opacity-40 shrink-0"
              style={{ backgroundColor: "#00a884" }}
            >
              {enviando ? <Loader2 size={19} className="animate-spin" /> : <Send size={19} />}
            </button>
          </div>
        </div>
      ) : (
        <div className="shrink-0 px-3 py-2.5 text-[12.5px] font-semibold text-[#54656f] flex items-center gap-2" style={{ backgroundColor: "#f0f2f5" }}>
          <ShieldCheck size={15} className="shrink-0" />
          {meta.tipo === "cliente"
            ? "Conversa de cliente: somente leitura nesta tela."
            : "Você pode ver esta conversa, mas não tem permissão para responder neste grupo. Quem libera é o administrador, nas permissões do Monitor."}
        </div>
      )}
      <span className="hidden">
        <button type="button" onClick={onVoltar}>voltar</button>
      </span>
    </>
  );
}

// ── Modo colar ──────────────────────────────────────────────────────────────

function horaDe(d: Date | string): string {
  const dt = d instanceof Date ? d : new Date(d);
  return Number.isNaN(dt.getTime())
    ? ""
    : dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function ModoColar({
  grupos,
  empreendimentosAoVivo,
  onAplicado,
}: {
  grupos: ConversaResumo[];
  empreendimentosAoVivo?: EmpreendimentoAoVivoMon[];
  onAplicado: () => void;
}) {
  const [grupoJid, setGrupoJid] = useState<string>("");
  const [texto, setTexto] = useState("");
  const [interp, setInterp] = useState<InterpretacaoColagem | null>(null);
  const [aplicando, setAplicando] = useState(false);
  const [resultado, setResultado] = useState<{ novas: number; jaExistiam: number } | null>(null);
  const [erro, setErro] = useState("");

  const grupo = grupos.find((g) => g.jid === grupoJid) ?? grupos[0];

  const contexto = useMemo<ContextoGrupoMotor | undefined>(() => {
    if (!grupo) return undefined;
    if (grupo.multi) {
      return {
        modo: "multi",
        empreendimentosConhecidos: (empreendimentosAoVivo ?? []).map((d) => d.nome),
      };
    }
    return { modo: "unico", empreendimento: grupo.empreendimento || undefined };
  }, [grupo, empreendimentosAoVivo]);

  const interpretar = () => {
    setErro("");
    setResultado(null);
    if (!grupo) {
      setErro("Selecione um grupo monitorado primeiro (seção Grupos monitorados).");
      return;
    }
    const an = analisarConversaColada(texto, grupo.jid);
    if (an.mensagens.length === 0) {
      setInterp(null);
      setErro(
        "Não reconheci nenhuma mensagem nessa colagem. Copie a conversa do WhatsApp com o nome e o horário de cada mensagem."
      );
      return;
    }
    setInterp(interpretarColagem(an.mensagens, contexto));
  };

  const aplicar = async () => {
    if (!grupo || !interp) return;
    setAplicando(true);
    setErro("");
    try {
      const r = await authFetch("/api/monitoramento/whatsapp/aplicar-colagem", {
        method: "POST",
        body: JSON.stringify({ grupoJid: grupo.jid, texto }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setResultado({ novas: j.novas ?? 0, jaExistiam: j.jaExistiam ?? 0 });
      onAplicado();
    } catch (e: any) {
      setErro(e?.message || "Não foi possível aplicar agora.");
    }
    setAplicando(false);
  };

  return (
    <>
      {/* Chips dos grupos */}
      <div className="px-3 py-2 flex gap-1.5 flex-wrap shrink-0" style={{ backgroundColor: "#075e54" }}>
        {grupos.length === 0 && (
          <span className="text-[12.5px] text-white/85 font-semibold">
            Nenhum grupo selecionado ainda — selecione na seção Grupos monitorados.
          </span>
        )}
        {grupos.map((g) => (
          <button
            key={g.jid}
            type="button"
            onClick={() => {
              setGrupoJid(g.jid);
              setInterp(null);
              setResultado(null);
            }}
            className={`text-[12px] px-2.5 py-1 rounded-full font-semibold active:scale-95 ${
              grupo?.jid === g.jid ? "bg-white text-[#075e54] font-bold" : "bg-white/20 text-white"
            }`}
          >
            {g.nome}
          </button>
        ))}
      </div>
      {grupo && (
        <div className="px-3 py-1.5 text-[12px] font-semibold text-[#075e54] shrink-0" style={{ backgroundColor: "#dcf8c6" }}>
          {grupo.multi
            ? "Grupo de vários empreendimentos: mensagem sem o nome do empreendimento NÃO é marcada (vai pra Revisão)."
            : `Vinculado a ${grupo.empreendimento || "—"}`}
        </div>
      )}

      <div
        className="flex flex-col gap-2 px-2.5 py-3 overflow-y-auto"
        style={{
          height: 380,
          backgroundImage: "radial-gradient(rgba(0,0,0,.05) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      >
        <div className="self-start bg-white rounded-lg rounded-tl-none shadow-sm px-2.5 py-1.5 max-w-[85%] text-[14px] leading-snug">
          Cole a conversa do grupo aqui embaixo, do jeito que você copiou do WhatsApp.
          Eu leio as marcações e te mostro o que entendi —{" "}
          <strong>nada é gravado sem você mandar aplicar</strong>.
        </div>

        {interp && (
          <>
            <div
              className="self-end rounded-lg rounded-tr-none shadow-sm px-2.5 py-1.5 max-w-[85%] text-[13px] leading-snug whitespace-pre-wrap break-words"
              style={{ backgroundColor: "#d9fdd3" }}
            >
              {texto.length > 1200 ? `${texto.slice(0, 1200)}…` : texto}
            </div>

            <div className="self-start bg-white rounded-lg rounded-tl-none shadow-sm px-2.5 py-1.5 max-w-[88%] text-[14px] leading-snug">
              Li a conversa ✔<br />
              <strong>
                Entendi {interp.marcacoes.length}{" "}
                {interp.marcacoes.length === 1 ? "marcação" : "marcações"}
              </strong>
              {grupo?.empreendimento ? ` (${grupo.empreendimento})` : ""}:
              {interp.marcacoes.map((m) => (
                <span key={m.id} className="block">
                  <span className="text-[#027a48] font-bold">✓</span> Q{m.quadra} L{m.lote} —{" "}
                  {m.corretorNome}
                  {m.clienteNome ? ` · cliente ${m.clienteNome}` : ""}
                  {interp.idsDeIncompletas.includes(m.id) ? (
                    <span className="text-[#b54708] font-bold"> · sem verbo/cliente — confira</span>
                  ) : null}
                </span>
              ))}
              {interp.marcacoes.length === 0 && (
                <span className="block text-[#667781]">Nenhuma marcação reconhecida.</span>
              )}
            </div>

            {interp.duplicidades.map((d) => (
              <div
                key={d.chave}
                className="self-start bg-[#fff8e1] border border-[#f2c94c] rounded-lg shadow-sm px-2.5 py-1.5 max-w-[88%] text-[13.5px] leading-snug"
              >
                <span className="font-bold text-[#b54708]">⚠ Duplicidade:</span> Q{d.quadra}{" "}
                L{d.lote} aparece {1 + d.repetidas.length} vezes (
                {horaDe(d.primeira.dataHora)}
                {d.repetidas.map((r) => ` e ${horaDe(r.dataHora)}`).join("")},{" "}
                {d.primeira.corretorNome}). Conto <strong>uma vez só</strong>, pela primeira
                marcação.
              </div>
            ))}

            {interp.naoEntendidas.map((n) => (
              <div
                key={n.mensagemId}
                className="self-start bg-[#fff8e1] border border-[#f2c94c] rounded-lg shadow-sm px-2.5 py-1.5 max-w-[88%] text-[13.5px] leading-snug"
              >
                <span className="font-bold text-[#b54708]">⚠ Não entendi esta linha:</span>
                <span className="block">
                  “{n.remetenteNome}: {n.texto}”
                </span>
                Não dá pra saber quadra e lote — <strong>não marquei nada nela</strong>.
              </div>
            ))}

            {interp.revisao.map((r) => (
              <div
                key={r.mensagemId}
                className="self-start bg-[#fff8e1] border border-[#f2c94c] rounded-lg shadow-sm px-2.5 py-1.5 max-w-[88%] text-[13.5px] leading-snug"
              >
                <span className="font-bold text-[#b54708]">
                  {r.motivo === "quadra_ambigua"
                    ? "⚠ Quadra ambígua:"
                    : "⚠ Sem empreendimento:"}
                </span>
                <span className="block">
                  “{r.remetenteNome || "Participante"}: {r.textoOriginal}”
                </span>
                {r.motivo === "empreendimento_ambiguo"
                  ? "O nome combina com mais de um empreendimento"
                  : r.motivo === "quadra_ambigua"
                    ? "A mensagem não diz a quadra e os lotes existem em mais de uma quadra do empreendimento"
                    : "A mensagem tem lote, mas não diz o empreendimento"}{" "}
                — <strong>nada foi marcado</strong>; ela vai pra área de Revisão.
              </div>
            ))}

            <div className="self-start bg-white rounded-lg rounded-tl-none shadow-sm px-2.5 py-1.5 max-w-[88%] text-[14px] leading-snug">
              <strong>Resumo:</strong> {interp.marcacoes.length}{" "}
              {interp.marcacoes.length === 1 ? "marcação" : "marcações"} ·{" "}
              {interp.duplicidades.length}{" "}
              {interp.duplicidades.length === 1 ? "duplicidade" : "duplicidades"} ·{" "}
              {interp.naoEntendidas.length}{" "}
              {interp.naoEntendidas.length === 1 ? "linha não entendida" : "linhas não entendidas"}
              {interp.revisao.length > 0 ? ` · ${interp.revisao.length} pra Revisão` : ""}.
              {resultado ? (
                <span className="block mt-1.5 font-bold text-[#027a48]">
                  ✔ Aplicado: {resultado.novas}{" "}
                  {resultado.novas === 1 ? "mensagem gravada" : "mensagens gravadas"}
                  {resultado.jaExistiam > 0
                    ? ` (${resultado.jaExistiam} já estavam gravadas)`
                    : ""}
                  .
                </span>
              ) : (
                <button
                  type="button"
                  disabled={aplicando}
                  onClick={aplicar}
                  className="block w-full mt-2 text-white text-center font-bold py-2.5 rounded-lg text-[15px] active:scale-[0.99] disabled:opacity-50"
                  style={{ backgroundColor: "#00a884" }}
                >
                  {aplicando ? "Aplicando…" : "Aplicar marcações"}
                </button>
              )}
            </div>
          </>
        )}
        {erro && (
          <div className="self-stretch bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-[13px] font-semibold text-red-700">
            {erro}
          </div>
        )}
      </div>

      <div className="shrink-0 px-2 py-2 flex items-end gap-2" style={{ backgroundColor: "#f0f2f5" }}>
        <textarea
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setInterp(null);
            setResultado(null);
          }}
          rows={2}
          placeholder="Cole a conversa do grupo aqui…"
          className="flex-1 bg-white rounded-2xl px-4 py-2.5 text-[14px] outline-none resize-none max-h-32"
        />
        <button
          type="button"
          disabled={!texto.trim() || !grupo}
          onClick={interpretar}
          className="px-4 h-11 rounded-full text-white font-bold text-[14px] flex items-center gap-1.5 active:scale-95 disabled:opacity-40 shrink-0"
          style={{ backgroundColor: "#00a884" }}
        >
          <ClipboardPaste size={17} /> Interpretar
        </button>
      </div>
    </>
  );
}

// ── Permissões (só admin) ───────────────────────────────────────────────────

interface UsuarioPerm {
  id: string;
  nome: string;
  email: string;
  isAdmin: boolean;
  verClientes: boolean;
}
interface GrupoPerm {
  jid: string;
  nome: string;
  empreendimento: string | null;
  multi: boolean;
  responder: string[];
}

function InterruptorSimples({
  ligado,
  onChange,
  rotulo,
}: {
  ligado: boolean;
  onChange: (v: boolean) => void;
  rotulo: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      onClick={() => onChange(!ligado)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 active:scale-95 ${
        ligado ? "bg-[#00a884]" : "bg-slate-300"
      }`}
    >
      <span
        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
          ligado ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

export function PermissoesWhatsappMonitor() {
  const [usuarios, setUsuarios] = useState<UsuarioPerm[]>([]);
  const [grupos, setGrupos] = useState<GrupoPerm[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [retorno, setRetorno] = useState("");
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await authFetch("/api/monitoramento/whatsapp/permissoes");
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setUsuarios(j.usuarios as UsuarioPerm[]);
      setGrupos(j.grupos as GrupoPerm[]);
      setErro("");
    } catch (e: any) {
      setErro(e?.message || "Não foi possível carregar as permissões.");
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const salvar = async () => {
    setSalvando(true);
    setRetorno("");
    try {
      const verClientes: Record<string, boolean> = {};
      for (const u of usuarios) {
        if (!u.isAdmin) verClientes[u.id] = u.verClientes;
      }
      const responder: Record<string, string[]> = {};
      for (const g of grupos) responder[g.jid] = g.responder;
      const r = await authFetch("/api/monitoramento/whatsapp/permissoes", {
        method: "POST",
        body: JSON.stringify({ verClientes, responder }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setRetorno(j?.mensagem || "Permissões salvas.");
    } catch (e: any) {
      setRetorno(`Não foi possível salvar agora (${e?.message || "sem conexão"}). Tente de novo.`);
    }
    setSalvando(false);
  };

  if (carregando) {
    return (
      <p className="text-sm text-slate-500 flex items-center gap-2">
        <Loader2 size={15} className="animate-spin" /> Carregando as permissões…
      </p>
    );
  }
  if (erro) {
    return <p className="text-sm font-semibold text-red-600">{erro}</p>;
  }

  const alternarResponder = (jid: string, userId: string, valor: boolean) => {
    setGrupos((gs) =>
      gs.map((g) =>
        g.jid === jid
          ? {
              ...g,
              responder: valor
                ? [...new Set([...g.responder, userId])]
                : g.responder.filter((id) => id !== userId),
            }
          : g
      )
    );
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
          <User size={14} /> Quem pode VER as conversas de clientes (1:1)
        </p>
        <p className="text-xs text-slate-500 font-medium leading-snug">
          Padrão: só você (administrador). Quem não estiver liberado aqui não vê essas
          conversas nem na lista — a checagem é feita no servidor.
        </p>
        {usuarios.map((u) => (
          <div key={u.id} className="flex items-center justify-between gap-2 py-1">
            <span className="text-sm font-semibold text-slate-700 truncate">
              {u.nome}
              {u.isAdmin && (
                <span className="ml-1.5 text-[10px] font-black uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-1.5 py-0.5 align-middle">
                  Admin — sempre vê
                </span>
              )}
            </span>
            {!u.isAdmin && (
              <InterruptorSimples
                ligado={u.verClientes}
                onChange={(v) =>
                  setUsuarios((us) => us.map((x) => (x.id === u.id ? { ...x, verClientes: v } : x)))
                }
                rotulo={`${u.nome} pode ver conversas de clientes`}
              />
            )}
          </div>
        ))}
        {usuarios.length === 0 && (
          <p className="text-sm text-slate-500">Nenhum usuário cadastrado.</p>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3">
        <p className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
          <Users size={14} /> Quem pode RESPONDER em cada grupo
        </p>
        <p className="text-xs text-slate-500 font-medium leading-snug">
          Padrão: ninguém responde — só olha. Marque a pessoa no grupo pra liberar a
          resposta dela naquele grupo. Você (administrador) responde em todos.
        </p>
        {grupos.length === 0 && (
          <p className="text-sm text-slate-500">
            Nenhum grupo selecionado ainda — selecione na seção Grupos monitorados.
          </p>
        )}
        {grupos.map((g) => (
          <div key={g.jid} className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5">
            <p className="text-sm font-bold text-slate-800">
              {g.nome}{" "}
              <span className="text-[11px] font-bold text-slate-500">
                {g.multi ? "· vários empreendimentos" : g.empreendimento ? `· ${g.empreendimento}` : ""}
              </span>
            </p>
            {usuarios
              .filter((u) => !u.isAdmin)
              .map((u) => (
                <label key={u.id} className="flex items-center justify-between gap-2 py-0.5 cursor-pointer">
                  <span className="text-sm font-semibold text-slate-600 truncate">{u.nome}</span>
                  <input
                    type="checkbox"
                    checked={g.responder.includes(u.id)}
                    onChange={(e) => alternarResponder(g.jid, u.id, e.target.checked)}
                    className="w-5 h-5 accent-[#00a884]"
                  />
                </label>
              ))}
            {usuarios.filter((u) => !u.isAdmin).length === 0 && (
              <p className="text-xs text-slate-500">Sem outros usuários cadastrados.</p>
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        disabled={salvando}
        onClick={salvar}
        className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all disabled:opacity-50"
      >
        {salvando ? "Salvando…" : "Salvar permissões"}
      </button>
      {retorno && <p className="text-xs font-bold text-slate-600">{retorno}</p>}
    </div>
  );
}
