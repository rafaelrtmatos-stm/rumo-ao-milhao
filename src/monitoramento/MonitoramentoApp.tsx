import { useEffect, useMemo, useRef, useState } from "react";
import { PainelMonitoramento } from "./PainelMonitoramento";
import { ResumoMonitoramento } from "./ResumoMonitoramento";
import {
  LayoutDashboard,
  Map as MapIcon,
  Bell,
  BarChart3,
  Radar,
  Check,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileText,
  Layers,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  ShieldCheck,
  RotateCcw,
  Settings,
  X,
  WifiOff,
  Users,
  AlertTriangle,
  Trophy,
  Clock,
  MapPin,
  Smartphone,
  QrCode,
  Trash2,
  Plus,
  ArrowLeft,
  ChevronRight,
} from "lucide-react";
import MapaLeafletViewer, { type PontoMapaLeaflet } from "../components/MapaLeafletViewer";
import {
  ALERTAS_INICIAIS,
  FICHAS_LOTES,
  GRUPOS_MONITORADOS,
  MAPAS_MON,
  RANKING_BASE,
  TAMANHOS_LOTES,
  ROTULOS_STATUS_ALERTA,
  aplicarPeriodoPersonalizado,
  aplicarRegraPrazo,
  construirBolinhasDoCadastro,
  raioFracaoBolinhaMapa,
  rotuloStatus,
  salvarAlertas,
  type AlertaMon,
  type BolinhasPorMapa,
  type EmpreendimentoAoVivoMon,
  type FichaLote,
  type StatusAlerta,
} from "./dados";
import {
  CHECKLIST_CONEXAO,
  EMPREENDIMENTO_DEMO,
  AGUARDANDO_DEMO,
  configParaMotor,
  coresDoMapa,
  gerarRelatorioDemo,
  lerConfigLocal,
  lerGruposIntencao,
  lerNumeroWhatsapp,
  lerStatusAlertas,
  rodarPipelineLocal,
  salvarConfigLocal,
  salvarGruposIntencao,
  salvarNumeroWhatsapp,
  salvarStatusAlertas,
  type ConfigLocalMon,
  type GrupoIntencao,
  type StatusSalvoAlerta,
} from "./pipelineLocal";
import { perfilLegendaPara } from "./calibracaoMapa";
import type { ItemRelatorioMapa } from "./relatorioMapa";
import {
  gerarFichaCorretor,
  type SituacaoHistorico,
} from "./fichaCorretor";
import { chaveLote, ROTULO_EM_NEGOCIACAO } from "./motor";
import { paesCadastroParaTilesX, paesCadastroParaTilesY, PAES_NOME_TILES } from "../lib/mapaPaesTiles";
import { formatarTamanhoLote } from "../lib/tamanhoLote";
import {
  ConexaoWhatsappLive,
  GruposWhatsappLive,
  RevisaoLive,
  type SeloStatusConexao,
} from "./ConexaoWhatsapp";
import { FilaPdfs } from "./FilaPdfs";
import { WhatsappMonitor, PermissoesWhatsappMonitor } from "./WhatsappMonitor";
import {
  avaliarMarcacaoMapa,
  criarMarcacaoMapa,
  desfazerMarcacaoMapa,
  lerMarcacoesMapa,
  marcacaoAtivaDoLote,
  marcacaoMapaParaAguardando,
  salvarMarcacoesMapa,
  type MarcacaoMapaLocal,
  type MarcacaoVigenteInfo,
} from "./marcarMapa";

// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — aba dentro do Rumo ao Milhão.
// Painel · Mapa · Alertas · Relatórios · Monitor, conforme o protótipo
// aprovado pelo Rafael. Mapas e bolinhas reais: a situação base vem do
// cadastro VIVO do Supabase (prop empreendimentosAoVivo, a mesma lista da
// aba Empreendimentos); o bolinhas.json de 18/12/2026 é só último recurso.
// As telas rodam o MOTOR de verdade em modo local (pipelineLocal.ts):
// as mensagens de demonstração do grupo (casos reais de duplicidade do
// Paes) passam por processarMensagens + cruzarComMapa, e a aba Relatórios
// roda o relatório de cruzamento sobre o retrato atual do cadastro.
// Alertas resolvidos e configurações ficam em estado local (localStorage)
// até a migration 002 ser aplicada. A leitura viva dos grupos (Evolution
// API) entra na última etapa — a aba Monitor tem as seções "Conexão do
// WhatsApp" (estado, número que será conectado e o checklist) e "Grupos
// monitorados" (intenções de grupo × empreendimento, casadas pelo nome
// quando a conexão existir).
// MODO DEMONSTRAÇÃO DA CONEXÃO — REMOVIDO em 22/12/2026 a pedido do
// Rafael: a SIMULAÇÃO que existia na aba Monitor (interruptor, cartão de
// "conectado" fingido e grupos de demonstração com o selo SIMULAÇÃO)
// saiu por completo. A aba Monitor mostra SOMENTE o estado real da
// conexão (Evolution) e os grupos reais, com os estados vazios honestos
// quando não há conexão/dado.
// MARCAR NO MAPA (marcarMapa.ts) — decisão final do Rafael em
// 19/12/2026: depois de descartar o envio ao grupo e a tela de digitar,
// ele simplificou para marcar DIRETO NO MAPA, na ficha do lote. Lote
// livre marca na hora e a bolinha fica amarela (aguardando confirmação,
// com cronômetro); lote amarelo/vermelho não marca por cima, com o
// motivo na ficha; desfazer a própria marcação fica na mesma ficha.
// No modo local a marcação vale neste aparelho — o tempo real
// compartilhado depende da migration 002 (ainda não aplicada).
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

function isoLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function fmtDataCurta(iso: string): string {
  const [ano, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${ano}`;
}

function formatarRestante(ms: number): string {
  const min = Math.ceil(ms / 60000);
  if (min < 60) return `faltam ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return `faltam ${h}h${String(m).padStart(2, "0")}`;
  return `faltam ${Math.floor(h / 24)}d ${h % 24}h`;
}

/**
 * Cronômetro de contagem regressiva do prazo de confirmação de uma
 * marcação: mostra quanto falta para o prazo acabar ("faltam 2h35"),
 * atualiza sozinho a cada 30s, fica âmbar na última hora e, ao zerar,
 * vira "prazo vencido" — é nesse momento que a regra do motor gera o
 * alerta LOTE LIVRE se o lote seguir livre no mapa oficial.
 */
function ContagemRegressiva({
  marcadaEmISO,
  prazoHoras,
}: {
  marcadaEmISO: string;
  prazoHoras: number;
}) {
  const [agoraMs, setAgoraMs] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgoraMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  const alvo = new Date(marcadaEmISO).getTime() + prazoHoras * 3600_000;
  const restante = alvo - agoraMs;
  const vencido = restante <= 0;
  const urgente = !vencido && restante <= 3600_000;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black whitespace-nowrap ${
        vencido
          ? "bg-red-50 text-red-600"
          : urgente
            ? "bg-amber-50 text-amber-600"
            : "bg-emerald-50 text-emerald-700"
      }`}
    >
      <Clock size={11} />
      {vencido ? "prazo vencido — aguardando o mapa" : formatarRestante(restante)}
    </span>
  );
}

/** Interruptor liga/desliga (monitorar este grupo sim/não). */
function Interruptor({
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
        ligado ? "bg-primary-main" : "bg-slate-300"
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

// (O selo "Simulação" saiu junto com o modo demonstração da conexão,
// removido em 22/12/2026 — a aba Monitor só mostra dados reais.)

// ── Ficha do corretor: rótulos e formatação ─────────────────────────────────

const SITUACAO_FICHA: Record<SituacaoHistorico, { rotulo: string; classe: string }> = {
  confirmada: { rotulo: "Confirmada no mapa", classe: "bg-emerald-50 text-emerald-700" },
  aguardando: { rotulo: "Aguardando confirmação", classe: "bg-amber-50 text-amber-700" },
  lote_livre: { rotulo: "Lote livre — não confirmou", classe: "bg-orange-50 text-orange-700" },
  duplicidade: { rotulo: "Duplicidade", classe: "bg-red-50 text-red-600" },
  cancelada: { rotulo: "Cancelada", classe: "bg-slate-100 text-slate-500" },
};

const TIPO_FICHA: Record<string, string> = {
  marcacao: "Marcação",
  venda: "Venda",
  cancelamento: "Cancelamento",
  liberacao: "Liberação",
  correcao: "Correção",
};

function fmtDataHora(iso: string): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const hoje = new Date();
  const ontem = new Date();
  ontem.setDate(ontem.getDate() - 1);
  if (d.toDateString() === hoje.toDateString()) return `Hoje, às ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `Ontem, às ${hora}`;
  return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}, às ${hora}`;
}

function fmt(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v % 1 === 0 ? 0 : 2 });
}

export function MonitoramentoApp({
  empreendimentosAoVivo,
  isAdmin,
  onAbrirWhatsapp,
  onCadastrarVenda,
}: {
  /** Cadastro vivo (mapaPontos + lotesInfo) que o Rumo já carregou do
   *  Supabase — a MESMA lista que a aba Empreendimentos exibe. É a fonte
   *  da situação base dos lotes; o bolinhas.json estático é só reserva. */
  empreendimentosAoVivo?: EmpreendimentoAoVivoMon[];
  /** Admin (o Rafael). Mantido por compatibilidade: desde o
   *  Monitoramento enxuto (22/12/2026 à noite) a tela é a mesma pra
   *  todos — só os números + o atalho pro WhatsApp. */
  isAdmin?: boolean;
  /** Atalho pra aba WhatsApp (decisão do Rafael, 22/12/2026 à
   *  noite): conversas e conexão moram lá, não mais aqui. */
  onAbrirWhatsapp?: () => void;
  /** Marcar lote: reservado por mim abre a Nova Venda já com o lote. */
  onCadastrarVenda?: (devId: string, quadra: string, lotes: string[]) => void;
} = {}) {
  const [aba, setAba] = useState<AbaMon>("painel");
  // Etapa 8: a tela simples abre primeiro; o painel completo, no toque.
  const [completo, setCompleto] = useState(false);
  const [dadosEstaticos, setDadosEstaticos] = useState<BolinhasPorMapa | null>(null);
  const [erroDados, setErroDados] = useState(false);
  const [mapaSel, setMapaSel] = useState("PAES DE CARVALHO");
  const [config, setConfig] = useState<ConfigLocalMon>(() => lerConfigLocal());
  const [statusPorId, setStatusPorId] = useState<Record<string, StatusSalvoAlerta>>(() =>
    lerStatusAlertas()
  );
  const [periodo, setPeriodo] = useState<"hoje" | "7dias" | "30dias" | "personalizado">("7dias");
  const [dataInicio, setDataInicio] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return isoLocal(d);
  });
  const [dataFim, setDataFim] = useState<string>(() => isoLocal(new Date()));
  const [mostrarBolinhas, setMostrarBolinhas] = useState(true);
  const [relEmp, setRelEmp] = useState("PAES DE CARVALHO");
  const [ficha, setFicha] = useState<{ mapa: string; quadra: string; lote: string; status: string } | null>(null);
  const fichaRef = useRef<HTMLDivElement | null>(null);
  // A ficha abre embaixo do mapa: rola até ela pra saída ficar visível
  // sem o usuário precisar caçar a ficha rolando a página.
  useEffect(() => {
    if (!ficha) return;
    const t = setTimeout(() => {
      fichaRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 350);
    return () => clearTimeout(t);
  }, [ficha]);
  const [foco, setFoco] = useState<{ x: number; y: number; nonce: number } | null>(null);
  const [sheetDup, setSheetDup] = useState(false);
  const [msgAberta, setMsgAberta] = useState<string | null>(null);
  const [menuAberto, setMenuAberto] = useState<string | null>(null);
  // Ficha do corretor aberta a partir do ranking (null = nenhuma).
  const [corretorSel, setCorretorSel] = useState<string | null>(null);
  // Conexão do WhatsApp + grupos pretendidos (aba Monitor, estado local).
  const [numeroWhats, setNumeroWhats] = useState<string>(() => lerNumeroWhatsapp());
  // Intenções salvas de grupos: desde o acréscimo 3 (22/12/2026) elas
  // NÃO aparecem mais como cartas na tela — ficam guardadas aqui e são
  // passadas ao GruposWhatsappLive, que as aplica pelo nome sobre a
  // lista real quando a conexão acontece. Sem setter: nada mais as
  // edita nesta tela, mas o que está salvo continua valendo.
  const [gruposInt] = useState<GrupoIntencao[]>(() => lerGruposIntencao());
  const [avisoConexao, setAvisoConexao] = useState(false);
  // (Os estados do modo demonstração da conexão saíram na remoção de
  // 22/12/2026 — sem simulação, a aba Monitor é só estado real.)
  // Selo de status da conexão REAL (Evolution), alimentado pelo
  // ConexaoWhatsappLive quando o admin está na aba Monitor: substitui
  // o selo fixo "aguardando o servidor".
  const [statusConexaoReal, setStatusConexaoReal] = useState<SeloStatusConexao | null>(null);
  // Marcações feitas direto no mapa (ficha do lote), em estado local.
  const [marcacoesMapa, setMarcacoesMapa] = useState<MarcacaoMapaLocal[]>(() =>
    lerMarcacoesMapa()
  );

  // Retrato estático (18/12/2026): só ÚLTIMO RECURSO, para mapas que o
  // cadastro vivo não trouxer. Ele não conhece o status "reservado" —
  // lote reservado depois de 18/12 aparecia como vendido (divergência
  // Empreendimentos × Monitoramento relatada pelo Rafael em 20/12).
  useEffect(() => {
    let vivo = true;
    fetch("/monitoramento/bolinhas.json")
      .then((r) => {
        if (!r.ok) throw new Error("falha");
        return r.json();
      })
      .then((j) => {
        if (vivo) setDadosEstaticos(j as BolinhasPorMapa);
      })
      .catch(() => {
        if (vivo) setErroDados(true);
      });
    return () => {
      vivo = false;
    };
  }, []);

  // Situação base = cadastro VIVO (a mesma fonte da aba Empreendimentos).
  // Por mapa, o cadastro vivo manda; o estático só preenche mapa que o
  // vivo não trouxe. As camadas próprias do Monitoramento (marcações do
  // grupo/demo, amarelo de aguardando etc.) seguem por cima, sem mudança.
  const bolinhasAoVivo = useMemo(
    () => construirBolinhasDoCadastro(empreendimentosAoVivo),
    [empreendimentosAoVivo]
  );
  const dados = useMemo<BolinhasPorMapa | null>(() => {
    if (!dadosEstaticos && Object.keys(bolinhasAoVivo).length === 0) return null;
    const merged: BolinhasPorMapa = { ...(dadosEstaticos ?? {}) };
    for (const [nome, pts] of Object.entries(bolinhasAoVivo)) {
      if (pts.length > 0) merged[nome] = pts;
    }
    return merged;
  }, [dadosEstaticos, bolinhasAoVivo]);

  useEffect(() => {
    salvarConfigLocal(config);
  }, [config]);

  useEffect(() => {
    salvarStatusAlertas(statusPorId);
  }, [statusPorId]);

  useEffect(() => {
    salvarNumeroWhatsapp(numeroWhats);
  }, [numeroWhats]);

  useEffect(() => {
    salvarGruposIntencao(gruposInt);
  }, [gruposInt]);

  useEffect(() => {
    salvarMarcacoesMapa(marcacoesMapa);
  }, [marcacoesMapa]);

  // ── Motor rodando em modo local ──────────────────────────────────────────
  const configMotor = useMemo(() => configParaMotor(config), [config]);
  const pipeline = useMemo(
    () => rodarPipelineLocal(dados, configMotor),
    [dados, configMotor]
  );

  // ── Marcar no mapa: fichas, cronômetros e ações ─────────────────────────
  /** Fichas "só marcação" das marcações que ele fez direto no mapa. */
  const fichasLocaisMapa = useMemo(() => {
    const porMapa: Record<string, Record<string, FichaLote>> = {};
    for (const m of marcacoesMapa) {
      if (!m.ativa) continue;
      const chave = chaveLote(m.quadra, m.lote);
      (porMapa[m.mapa] ??= {})[chave] = {
        nivel: "marcacao",
        corretor: m.corretorNome,
        cliente: m.clienteNome || "—",
        quando: `Hoje, às ${new Date(m.marcadaEmISO).toLocaleTimeString("pt-BR", {
          hour: "2-digit",
          minute: "2-digit",
        })}`,
      };
    }
    return porMapa;
  }, [marcacoesMapa]);

  /** Aguardando confirmação: as do grupo (demo) + as que ele marcou no mapa. */
  const aguardandoTodos = useMemo(
    () => [
      ...AGUARDANDO_DEMO,
      ...marcacoesMapa.filter((m) => m.ativa).map(marcacaoMapaParaAguardando),
    ],
    [marcacoesMapa]
  );

  const marcarLoteNoMapa = () => {
    if (!ficha) return;
    const nova = criarMarcacaoMapa({
      mapa: ficha.mapa,
      quadra: ficha.quadra,
      lote: ficha.lote,
      corretorNome: "Rafael Tavares",
      agora: new Date(),
    });
    setMarcacoesMapa((lista) => [...lista, nova]);
  };

  const desfazerLoteNoMapa = (id: string) => {
    setMarcacoesMapa((lista) => desfazerMarcacaoMapa(lista, id, new Date()));
  };

  /** Alertas gerados pelo motor + o status que o Rafael já deu a cada um. */
  const alertas = useMemo<AlertaMon[]>(
    () =>
      pipeline.alertas.map((a) => {
        const s = statusPorId[a.id];
        return s
          ? { ...a, status: s.status, resolvidoPor: s.resolvidoPor, resolvidoQuando: s.resolvidoQuando }
          : a;
      }),
    [pipeline, statusPorId]
  );

  // Mantém o selo do menu do Rumo em sincronia (ele lê a lista salva).
  useEffect(() => {
    salvarAlertas(alertas);
  }, [alertas]);

  const coresMapa = useMemo(() => coresDoMapa(mapaSel, config), [mapaSel, config]);

  const relatorioDemo = useMemo(() => {
    if (!dados || !dados[relEmp]) return null;
    return gerarRelatorioDemo(
      dados[relEmp],
      relEmp === EMPREENDIMENTO_DEMO ? pipeline.marcacoes : []
    );
  }, [dados, relEmp, pipeline]);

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
          // Em negociação (ciclo da reserva, 23/12/2026): a bolinha ganha
          // o mesmo destaque tracejado da duplicidade — o "?" e o rótulo
          // completo aparecem na ficha do lote.
          const fichaMotor = (pipeline.fichasMarcacao[mapaSel] || {})[
            `${Number(p[0])}-${Number(p[1])}`
          ];
          const emNeg = !!fichaMotor?.emNegociacao;
          // Marcação dele direto no mapa: a bolinha fica AMARELA na hora
          // (aguardando confirmação), igual às marcações do grupo.
          const marcadoPorEle = !!marcacaoAtivaDoLote(marcacoesMapa, mapaSel, p[0], p[1]);
          // Paes é exibido pela camada de TILES: as coordenadas do
          // cadastro (webp) precisam da conversão afim — senão a bolinha
          // fica deslocada pra borda do lote/rua, igual ao detalhe.
          const ehPaesTiles = mapaSel === PAES_NOME_TILES;
          return {
            id: `${mapaSel}-${p[0]}-${p[1]}-${i}`,
            x: ehPaesTiles ? paesCadastroParaTilesX(p[3]) : p[3],
            y: ehPaesTiles ? paesCadastroParaTilesY(p[4]) : p[4],
            fill:
              marcadoPorEle && p[2] === "disponivel"
                ? coresMapa.reservado
                : p[2] === "disponivel"
                  ? coresMapa.disponivel
                  : p[2] === "reservado"
                    ? coresMapa.reservado
                    : coresMapa.vendido,
            stroke: "#ffffff",
            destaque: dup || emNeg,
            raw: { quadra: p[0], lote: p[1], status: p[2] },
          };
        }),
    [pontosMapa, mapaSel, pendentes, coresMapa, marcacoesMapa, pipeline.fichasMarcacao]
  );

  const infoMapa = MAPAS_MON[mapaSel];

  // Tamanho da bolinha pelo padrão único do cadastro (calibração oficial
  // ou diâmetro derivado) — o mesmo da aba Empreendimentos. Antes era o
  // bolinhaPct manual da tabela, que divergia de lá.
  const raioBolinhaMapa = useMemo(
    () => raioFracaoBolinhaMapa(mapaSel, empreendimentosAoVivo, pontosMapa),
    [mapaSel, empreendimentosAoVivo, pontosMapa]
  );

  const diasIntervalo = useMemo(() => {
    const a = new Date(`${dataInicio}T12:00:00`).getTime();
    const b = new Date(`${dataFim}T12:00:00`).getTime();
    if (Number.isNaN(a) || Number.isNaN(b)) return 7;
    return Math.max(1, Math.round((b - a) / 86400000) + 1);
  }, [dataInicio, dataFim]);

  const ranking = useMemo(() => {
    const base =
      periodo === "personalizado"
        ? aplicarPeriodoPersonalizado(RANKING_BASE["30dias"], diasIntervalo)
        : RANKING_BASE[periodo];
    return aplicarRegraPrazo(base, config.prazoConfirmacaoHoras);
  }, [periodo, config, diasIntervalo]);

  const rotuloPeriodo =
    periodo === "hoje"
      ? "Hoje"
      : periodo === "7dias"
        ? "7 dias"
        : periodo === "30dias"
          ? "30 dias"
          : `${fmtDataCurta(dataInicio)} a ${fmtDataCurta(dataFim)}`;

  // ── Ficha do corretor (a partir do ranking) ──────────────────────────────
  // Os totais saem da MESMA linha do ranking em exibição (já com a regra
  // do prazo), então a ficha nunca diverge do ranking — invariante
  // conferida em fichaCorretor.test.ts.
  const fichaCorretor = useMemo(() => {
    if (!corretorSel) return null;
    const linha = ranking.find((l) => l.corretor === corretorSel) ?? {
      corretor: corretorSel,
      confirmadas: 0,
      aguardando: 0,
      naoEntrou: 0,
    };
    let inicio: Date;
    let fim: Date;
    if (periodo === "personalizado") {
      inicio = new Date(`${dataInicio}T00:00:00`);
      fim = new Date(`${dataFim}T23:59:59`);
    } else {
      inicio = new Date();
      inicio.setHours(0, 0, 0, 0);
      if (periodo === "7dias") inicio.setDate(inicio.getDate() - 6);
      if (periodo === "30dias") inicio.setDate(inicio.getDate() - 29);
      fim = new Date();
    }
    return gerarFichaCorretor({
      linha,
      periodo: { inicio, fim },
      dados,
      marcacoes: pipeline.marcacoes,
      alertas: pipeline.alertas,
      aguardandoDemo: AGUARDANDO_DEMO,
      agora: new Date(),
    });
  }, [corretorSel, ranking, periodo, dataInicio, dataFim, dados, pipeline]);

  const contagemMapa = (nome: string) => {
    const c = { total: 0, disponivel: 0, reservado: 0, vendido: 0 };
    for (const p of dados?.[nome] ?? []) {
      c.total++;
      if (p[2] === "disponivel") c.disponivel++;
      else if (p[2] === "reservado") c.reservado++;
      else c.vendido++;
    }
    return c;
  };

  const verNoMapa = (a: AlertaMon) => {
    setSheetDup(false);
    setMapaSel(a.empreendimento);
    setAba("mapa");
    const pts = (dados && dados[a.empreendimento]) || [];
    const alvo = pts.find((p) => mesmoLote(a.quadra, a.lote, p[0], p[1]));
    if (alvo) {
      const ehPaesTiles = a.empreendimento === PAES_NOME_TILES;
      setFoco({
        x: ehPaesTiles ? paesCadastroParaTilesX(alvo[3]) : alvo[3],
        y: ehPaesTiles ? paesCadastroParaTilesY(alvo[4]) : alvo[4],
        nonce: Date.now(),
      });
      setFicha({ mapa: a.empreendimento, quadra: alvo[0], lote: alvo[1], status: alvo[2] });
    }
  };

  const mudarStatus = (id: string, status: StatusAlerta) => {
    setMenuAberto(null);
    setStatusPorId((mapa) => ({
      ...mapa,
      [id]:
        status === "pendente"
          ? { status }
          : { status, resolvidoPor: "Rafael Tavares", resolvidoQuando: "agora" },
    }));
  };

  const mudarPrazo = (valor: number) => {
    const n = Math.max(1, Math.min(48, Math.round(valor) || 4));
    setConfig((c) => ({ ...c, prazoConfirmacaoHoras: n }));
  };

  // ── Cartão de alerta (Painel, Alertas e folha de duplicidades) ────────────
  const renderAlerta = (a: AlertaMon, completo: boolean) => (
    <div key={a.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div
          className={`p-2 rounded-xl shrink-0 ${
            a.tipo === "lote_livre" ? "bg-amber-50 text-amber-600" : "bg-red-50 text-red-600"
          }`}
        >
          <AlertTriangle size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-900">
            {a.tipo === "lote_livre" ? "Lote livre" : "Duplicidade"} · {a.empreendimento} · Quadra{" "}
            {a.quadra}, Lote {a.lote}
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
            Mensagens originais do grupo (demonstração — casos reais do Paes)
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
    // Dois níveis: a ficha "só marcação" vem das marcações do motor; a de
    // cadastro completo (quando existe) tem prioridade sobre ela.
    const f = {
      ...(pipeline.fichasMarcacao[ficha.mapa] || {}),
      ...(FICHAS_LOTES[ficha.mapa] || {}),
      ...(fichasLocaisMapa[ficha.mapa] || {}),
    }[chave];
    return (
      <div ref={fichaRef} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-black text-slate-900">
              Quadra {ficha.quadra} · Lote {ficha.lote}
            </p>
            <p className="text-xs text-slate-500 font-semibold">
              {ficha.mapa} · Situação no mapa: {rotuloStatus(ficha.status)}
            </p>
            {(() => {
              const tamanho = formatarTamanhoLote(TAMANHOS_LOTES[ficha.mapa]?.[chave]);
              return tamanho ? (
                <p className="text-xs text-slate-600 font-semibold mt-0.5">
                  Tamanho: <strong className="text-slate-800">{tamanho}</strong>
                </p>
              ) : null;
            })()}
          </div>
          <button
            onClick={() => setFicha(null)}
            className="p-2.5 rounded-lg bg-slate-100 text-slate-500 active:scale-95"
            aria-label="Fechar ficha"
          >
            <X size={18} />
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
            {f.emNegociacao && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide rounded-full px-2 py-0.5 border bg-amber-100 text-amber-800 border-amber-300 ml-1.5">
                ? {ROTULO_EM_NEGOCIACAO}
              </span>
            )}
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
              {f.nivel === "marcacao" &&
                (() => {
                  const aguardando = aguardandoTodos.find(
                    (x) =>
                      x.empreendimento === ficha.mapa &&
                      mesmoLote(x.quadra, x.lote, ficha.quadra, ficha.lote)
                  );
                  if (!aguardando) return null;
                  return (
                    <div className="col-span-2 flex items-center gap-2 flex-wrap">
                      <p className="text-[11px] font-black uppercase tracking-wide text-slate-400">
                        Prazo de confirmação
                      </p>
                      <ContagemRegressiva
                        marcadaEmISO={aguardando.marcadaEmISO}
                        prazoHoras={config.prazoConfirmacaoHoras}
                      />
                    </div>
                  );
                })()}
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

        {/* ── Marcar no mapa (decisão final do Rafael, 19/12/2026) ─────── */}
        {(() => {
          const minhaMapa = marcacaoAtivaDoLote(
            marcacoesMapa,
            ficha.mapa,
            ficha.quadra,
            ficha.lote
          );
          const aguardandoLote = aguardandoTodos.find(
            (x) =>
              x.empreendimento === ficha.mapa &&
              mesmoLote(x.quadra, x.lote, ficha.quadra, ficha.lote)
          );
          const vigente: MarcacaoVigenteInfo | null = minhaMapa
            ? null
            : aguardandoLote
              ? {
                  corretorNome: aguardandoLote.corretorNome,
                  clienteNome: aguardandoLote.clienteNome,
                  quandoTexto: `hoje, às ${new Date(aguardandoLote.marcadaEmISO).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
                  marcadaEmISO: aguardandoLote.marcadaEmISO,
                }
              : f && f.nivel === "marcacao"
                ? {
                    corretorNome: f.corretor,
                    clienteNome: f.cliente === "—" ? null : f.cliente,
                    quandoTexto: f.quando ?? "",
                    marcadaEmISO: null,
                  }
                : null;
          const av = avaliarMarcacaoMapa({
            statusMapa: ficha.status,
            minhaMarcacaoMapa: minhaMapa ?? null,
            marcacaoVigente: vigente,
            corretorNome: "Rafael Tavares",
            prazoConfirmacaoHoras: config.prazoConfirmacaoHoras,
            agora: new Date(),
          });
          return (
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <p className="text-[11px] font-black uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
                <MapPin size={12} /> Marcar no mapa
              </p>
              {av.podeMarcar ? (
                <>
                  <button
                    onClick={marcarLoteNoMapa}
                    className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                  >
                    <MapPin size={15} /> Marcar este lote
                  </button>
                  <p className="text-xs font-semibold text-slate-500 leading-snug">{av.motivo}</p>
                </>
              ) : av.podeDesfazer && minhaMapa ? (
                <>
                  <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2 leading-snug">
                    {av.motivo}
                  </p>
                  <button
                    onClick={() => desfazerLoteNoMapa(minhaMapa.id)}
                    className="w-full py-2.5 rounded-xl border-2 border-red-200 text-red-600 text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2"
                  >
                    <RotateCcw size={15} /> Desfazer minha marcação
                  </button>
                </>
              ) : (
                <>
                  <button
                    disabled
                    className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-400 text-sm font-black uppercase tracking-wide cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    <AlertTriangle size={15} /> Indisponível para marcar
                  </button>
                  <p className="text-xs font-semibold text-slate-600 leading-snug">{av.motivo}</p>
                </>
              )}
              <p className="text-[11px] text-slate-400 font-semibold leading-snug">
                Marcação local deste aparelho: o tempo real entre aparelhos depende da base do
                monitoramento (migration 002, ainda não aplicada).
              </p>
            </div>
          );
        })()}
      </div>
    );
  };

  // ── Ficha do corretor ────────────────────────────────────────────────────
  const renderFichaCorretor = () => {
    if (!fichaCorretor || !corretorSel) return null;
    const linhaSel = ranking.find((l) => l.corretor === corretorSel);
    const t = fichaCorretor.totais;
    const cartoes = [
      { rotulo: "Marcações no período", valor: t.marcacoes, cor: "text-slate-900" },
      { rotulo: "Confirmadas no mapa", valor: t.confirmadas, cor: "text-emerald-600" },
      { rotulo: "Aguardando confirmação", valor: t.aguardando, cor: "text-amber-600" },
      { rotulo: "Lote livre (não confirmou)", valor: t.loteLivre, cor: "text-orange-600" },
      { rotulo: "Duplicidades envolvidas", valor: t.duplicidades, cor: "text-red-600" },
      { rotulo: "Cancelamentos", valor: t.cancelamentos, cor: "text-slate-500" },
    ];
    return (
      <div className="space-y-4">
        <button
          onClick={() => setCorretorSel(null)}
          className="inline-flex items-center gap-1.5 text-sm font-bold text-primary-main bg-white border border-slate-200 rounded-full px-3.5 py-2 active:scale-95 transition-all"
        >
          <ArrowLeft size={15} /> Voltar ao ranking
        </button>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
          <h3 className="text-lg font-black text-slate-900 flex items-center gap-2 flex-wrap">
            <Users size={18} className="text-primary-main" />
            {corretorSel}
            {linhaSel?.voce && (
              <span className="text-[10px] font-black uppercase bg-primary-main text-primary-contrast rounded-full px-1.5 py-0.5">
                Você
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500 font-semibold mt-0.5">
            Período: {rotuloPeriodo} · prazo de confirmação no mapa: {config.prazoConfirmacaoHoras}h
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
            {cartoes.map((c) => (
              <div key={c.rotulo} className="bg-slate-50 rounded-2xl border border-slate-100 p-3">
                <p className={`text-2xl font-black ${c.cor}`}>{c.valor}</p>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{c.rotulo}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 font-semibold mt-3">
            Os totais são os mesmos do ranking. O histórico abaixo é montado das marcações locais
            desta prévia — os casos reais do Paes (duplicidades, vendas confirmadas e lote livre)
            entram com a mensagem original; a lista real, venda a venda, vem quando os grupos
            forem conectados.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-black uppercase tracking-wide text-slate-500">
            Histórico de terrenos ({fichaCorretor.historico.length})
          </p>
          {fichaCorretor.historico.length === 0 && (
            <p className="text-sm font-semibold text-slate-400">
              Nenhuma movimentação deste corretor no período.
            </p>
          )}
          {fichaCorretor.historico.map((item) => {
            const sit = SITUACAO_FICHA[item.situacao];
            const aberta = msgAberta === `ficha-${item.id}`;
            return (
              <div key={item.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2">
                <div className="flex items-start gap-2 flex-wrap">
                  <p className="text-sm font-black text-slate-900">
                    Quadra {item.quadra}, Lote {item.lote}
                  </p>
                  <span className="text-[10px] font-black uppercase bg-slate-100 text-slate-500 rounded-full px-1.5 py-0.5">
                    {TIPO_FICHA[item.tipo] ?? item.tipo}
                  </span>
                  {item.real && (
                    <span className="text-[10px] font-black uppercase bg-primary-main/10 text-primary-main rounded-full px-1.5 py-0.5">
                      Caso real
                    </span>
                  )}
                  <span className="ml-auto text-xs font-bold text-slate-400 whitespace-nowrap">
                    {fmtDataHora(item.dataHoraISO)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-semibold">
                  {item.empreendimento}
                  {item.cliente ? ` · para ${item.cliente}` : ""}
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-black ${sit.classe}`}>
                    {sit.rotulo}
                  </span>
                  {item.marcadaEmISO && item.situacao !== "cancelada" && (
                    <ContagemRegressiva marcadaEmISO={item.marcadaEmISO} prazoHoras={config.prazoConfirmacaoHoras} />
                  )}
                  <button
                    onClick={() => setMsgAberta(aberta ? null : `ficha-${item.id}`)}
                    className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-primary-main"
                  >
                    <MessageSquare size={13} /> {aberta ? "Fechar mensagem" : "Mensagem original"}
                  </button>
                </div>
                {aberta && (
                  <div className="bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
                    <p className="text-sm text-slate-700 font-medium">“{item.textoOriginal}”</p>
                    <p className="text-[11px] text-slate-400 font-semibold mt-0.5">
                      Mensagem de {item.corretor} no grupo — guardada como evidência do registro.
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // ── Ranking ────────────────────────────────────────────────────────────────
  const renderRanking = (linhas: typeof ranking, compacto: boolean) => (
    <div className="space-y-2">
      {(compacto ? linhas.slice(0, 3) : linhas).map((l, i) => (
        <button
          type="button"
          key={l.corretor}
          onClick={() => {
            setCorretorSel(l.corretor);
            setAba("relatorios");
          }}
          title={`Ver o histórico de ${l.corretor}`}
          className={`w-full text-left flex items-center gap-3 rounded-2xl border p-3 active:scale-[0.99] transition-all ${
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
          <ChevronRight size={16} className="text-slate-300 shrink-0" />
        </button>
      ))}
    </div>
  );

  // ── Lista do relatório de cruzamento (com teto de exibição) ──────────────
  const LIMITE_LISTA_REL = 25;
  const renderListaRelatorio = (titulo: string, itens: ItemRelatorioMapa[], chip: string) => (
    <div>
      <p className="text-xs font-black uppercase tracking-wide text-slate-500 mb-1.5">
        {titulo} ({itens.length})
      </p>
      {itens.length === 0 ? (
        <p className="text-sm font-semibold text-slate-400">Nenhum lote.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {itens.slice(0, LIMITE_LISTA_REL).map((i) => (
            <span
              key={i.chave}
              title={i.detalhe}
              className={`text-[11px] font-bold border rounded-full px-2 py-0.5 ${chip}`}
            >
              Q{i.quadra} L{i.lote}
            </span>
          ))}
          {itens.length > LIMITE_LISTA_REL && (
            <span className="text-[11px] font-bold text-slate-400 px-1 py-0.5">
              e mais {itens.length - LIMITE_LISTA_REL}…
            </span>
          )}
        </div>
      )}
    </div>
  );

  // ── MONITORAMENTO ENXUTO (decisão do Rafael, 22/12/2026 à noite) ──
  // Esta seção mostra SÓ OS NÚMEROS (o painel de contadores de
  // sempre) + um atalho pra aba WhatsApp. Conexão, Conversas,
  // Grupos, PDFs e Revisão SAÍRAM desta tela — a casa deles é a aba
  // WhatsApp. Os dados e as configs gravadas NÃO foram apagados;
  // a máquina (pipeline, alertas, mapa, relatórios) segue neste
  // arquivo, dormente, sem renderizar.
  //
  // ── RODADA COMPLETA (23/12/2026) ──
  // O Rafael aprovou o PAINEL COMPLETO (prévia v3 dele): quem
  // renderiza agora é o PainelMonitoramento (empreendimentos →
  // grupos → mini-resumo, classificação, duplicidades, reservas,
  // vendidos/liberados, alerta do corretor, ativação dos grupos e
  // fila de PDFs). A tela enxuta abaixo fica DORMENTE nesta
  // constante — nada foi apagado, como nas rodadas anteriores.
  const telaEnxutaDormente = (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4">
      {/* Cabeçalho + atalho pro WhatsApp */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 flex items-center gap-2">
            <Radar className="text-primary-main" size={24} /> Monitoramento
          </h2>
          <p className="text-sm text-slate-500 font-medium">
            Só os números dos mapas. As conversas e a conexão do WhatsApp
            ficam na aba WhatsApp.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onAbrirWhatsapp?.()}
          className="inline-flex items-center gap-2 rounded-full bg-[#075e54] text-white text-sm font-bold px-4 py-2.5 shadow-md shadow-emerald-900/20 active:scale-95 transition-all"
        >
          <MessageCircle size={16} /> Abrir WhatsApp
        </button>
      </div>

      {erroDados && !dados && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-sm font-semibold">
          Não foi possível carregar os mapas. Confira a conexão e recarregue a página.
        </div>
      )}

      {/* NÚMEROS — o painel de contadores */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { rotulo: "Lotes nos mapas", valor: totais.lotes, cor: "text-slate-900" },
          { rotulo: "Disponíveis", valor: totais.disponivel, cor: "text-blue-600" },
          { rotulo: "Reservados", valor: totais.reservado, cor: "text-amber-600" },
          { rotulo: "Vendidos no mapa", valor: totais.vendido, cor: "text-red-600" },
          { rotulo: "Alertas pendentes", valor: pendentes.length, cor: "text-amber-600" },
        ].map((c) => (
          <div key={c.rotulo} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
            <p className={`text-2xl font-black ${c.cor}`}>{dados ? c.valor : "…"}</p>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">{c.rotulo}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
        <h3 className="text-sm font-black uppercase tracking-wide text-slate-500">
          Por empreendimento
        </h3>
        <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 gap-y-1 text-xs font-bold text-slate-400 uppercase tracking-wide">
          <span>Mapa</span>
          <span className="text-blue-600">Disp.</span>
          <span className="text-amber-600">Res.</span>
          <span className="text-red-600">Vend.</span>
        </div>
        {mapasOrdenados.map((m) => {
          const c = contagemMapa(m.nome);
          return (
            <div
              key={m.nome}
              className="w-full grid grid-cols-[1fr_auto_auto_auto] gap-x-3 items-center py-1"
            >
              <span className="text-sm font-bold text-slate-800 truncate">
                {m.nome} <span className="text-slate-400 font-semibold">· {c.total}</span>
              </span>
              <span className="text-sm font-black text-blue-600 min-w-[2ch] text-right">{c.disponivel}</span>
              <span className="text-sm font-black text-amber-600 min-w-[2ch] text-right">{c.reservado}</span>
              <span className="text-sm font-black text-red-600 min-w-[2ch] text-right">{c.vendido}</span>
            </div>
          );
        })}
        <p className="text-[11px] text-slate-400 font-semibold">
          Contagem calculada das bolinhas oficiais de cada mapa.
        </p>
      </div>
    </div>
  );
  void telaEnxutaDormente;

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto">
      {!completo && (
        <>
          <h2 className="text-xl font-display font-bold text-slate-900 mb-3">Monitoramento</h2>
          <ResumoMonitoramento isAdmin={!!isAdmin} onAbrirWhatsapp={onAbrirWhatsapp} developments={empreendimentosAoVivo} onCadastrarVenda={onCadastrarVenda} />
        </>
      )}
      <button
        type="button"
        onClick={() => setCompleto((v) => !v)}
        className="w-full mb-4 rounded-full border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700"
      >
        {completo ? "Voltar para a tela simples" : "Ver painel completo e configuração"}
      </button>
      {completo && (
        <PainelMonitoramento
          empreendimentosAoVivo={empreendimentosAoVivo || []}
          isAdmin={!!isAdmin}
          onAbrirWhatsapp={onAbrirWhatsapp}
        />
      )}
    </div>
  );
}

export { ALERTAS_INICIAIS };
