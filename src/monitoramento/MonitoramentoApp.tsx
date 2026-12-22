import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  Map as MapIcon,
  Bell,
  BarChart3,
  Radar,
  Check,
  CheckCircle2,
  Eye,
  FileText,
  Layers,
  MessageSquare,
  MoreHorizontal,
  RotateCcw,
  Settings,
  X,
  Wifi,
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
  GRUPOS_DEMO_CONEXAO,
  MENSAGENS_GRUPO_DEMO,
  NOMES_COBERTOS_DEMO,
  configParaMotor,
  coresDoMapa,
  gerarRelatorioDemo,
  lerConfigLocal,
  lerDemoGruposMonitorar,
  lerGruposIntencao,
  lerModoDemoConexao,
  lerNumeroWhatsapp,
  lerStatusAlertas,
  rodarPipelineLocal,
  salvarConfigLocal,
  salvarDemoGruposMonitorar,
  salvarGruposIntencao,
  salvarModoDemoConexao,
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
import { chaveLote } from "./motor";
import { paesCadastroParaTilesX, paesCadastroParaTilesY, PAES_NOME_TILES } from "../lib/mapaPaesTiles";
import { formatarTamanhoLote } from "../lib/tamanhoLote";
import {
  ConexaoWhatsappLive,
  GruposWhatsappLive,
  type SeloStatusConexao,
} from "./ConexaoWhatsapp";
import { FilaPdfs } from "./FilaPdfs";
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
// MODO DEMONSTRAÇÃO DA CONEXÃO (pipelineLocal.ts) — pedido do Rafael em
// 19/12/2026: um interruptor no topo da aba Monitor mostra as duas seções
// "como se já tivesse conectado" (cartão Conectado, os grupos reais da
// imobiliária e o passo a passo de como a conexão acontece), sempre com
// o selo SIMULAÇÃO visível. É só visual: nada conecta de verdade, e com
// o interruptor desligado as seções voltam ao estado real.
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

/**
 * Selo permanente do modo demonstração da conexão: enquanto a simulação
 * estiver ligada, tudo que ela "finge" carrega este selo — nenhum outro
 * usuário confunde o visual com uma conexão real.
 */
function SeloSimulacao() {
  return (
    <span className="text-[10px] font-black uppercase tracking-widest bg-violet-600 text-white rounded-full px-2 py-0.5 shrink-0">
      Simulação
    </span>
  );
}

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
}: {
  /** Cadastro vivo (mapaPontos + lotesInfo) que o Rumo já carregou do
   *  Supabase — a MESMA lista que a aba Empreendimentos exibe. É a fonte
   *  da situação base dos lotes; o bolinhas.json estático é só reserva. */
  empreendimentosAoVivo?: EmpreendimentoAoVivoMon[];
  /** Admin (o Rafael): só ele vê a conexão REAL do WhatsApp dentro
   *  do sistema (QR Code + escolha de grupos, aba Monitor). Pros
   *  demais usuários, a aba Monitor segue com o visual de sempre. */
  isAdmin?: boolean;
} = {}) {
  const [aba, setAba] = useState<AbaMon>("painel");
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
  const [gruposInt, setGruposInt] = useState<GrupoIntencao[]>(() => lerGruposIntencao());
  const [avisoConexao, setAvisoConexao] = useState(false);
  const [novoGrupoNome, setNovoGrupoNome] = useState("");
  const [novoGrupoEmp, setNovoGrupoEmp] = useState("PAES DE CARVALHO");
  // Modo demonstração da conexão (SIMULAÇÃO visual pedida pelo Rafael):
  // camada sobre as seções Conexão/Grupos da aba Monitor. Ligado por
  // padrão nesta entrega; desligado, volta o estado real da conexão.
  const [demoConexao, setDemoConexao] = useState<boolean>(() => lerModoDemoConexao());
  const [demoMonitorar, setDemoMonitorar] = useState<Record<string, boolean>>(() =>
    lerDemoGruposMonitorar()
  );
  const [avisoDemoDesconectar, setAvisoDemoDesconectar] = useState(false);
  // Selo de status da conexão REAL (Evolution), alimentado pelo
  // ConexaoWhatsappLive quando o admin está na aba Monitor sem a
  // simulação: substitui o selo fixo "aguardando o servidor".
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
    salvarModoDemoConexao(demoConexao);
  }, [demoConexao]);

  useEffect(() => {
    salvarDemoGruposMonitorar(demoMonitorar);
  }, [demoMonitorar]);

  useEffect(() => {
    salvarMarcacoesMapa(marcacoesMapa);
  }, [marcacoesMapa]);

  const adicionarGrupoIntencao = () => {
    const nome = novoGrupoNome.trim();
    if (!nome) return;
    setGruposInt((lista) => [
      ...lista,
      {
        id: `grupo-intencao-${Date.now()}`,
        nome,
        empreendimento: novoGrupoEmp,
        monitorar: true,
      },
    ]);
    setNovoGrupoNome("");
  };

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
            destaque: dup,
            raw: { quadra: p[0], lote: p[1], status: p[2] },
          };
        }),
    [pontosMapa, mapaSel, pendentes, coresMapa, marcacoesMapa]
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
        {demoConexao ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-3 py-1.5">
              <Wifi size={13} /> Conectado
            </span>
            <SeloSimulacao />
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-3 py-1.5">
            <WifiOff size={13} /> Aguardando conexão
          </span>
        )}
      </div>

      {/* Abas internas */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {ABAS.map((a) => {
          const Icon = a.icon;
          const ativa = aba === a.id;
          return (
            <button
              key={a.id}
              onClick={() => {
                setCorretorSel(null);
                setAba(a.id);
              }}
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

      {erroDados && !dados && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-sm font-semibold">
          Não foi possível carregar os mapas desta prévia. Confira a conexão e recarregue a página.
        </div>
      )}

      {/* ── PAINEL ─────────────────────────────────────────────────────────── */}
      {/* ── FICHA DO CORRETOR (a partir do ranking) ─────────────────────── */}
      {corretorSel && renderFichaCorretor()}

      {aba === "painel" && !corretorSel && (
        <div className="space-y-4">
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
                <button
                  key={m.nome}
                  onClick={() => {
                    setMapaSel(m.nome);
                    setFicha(null);
                    setAba("mapa");
                  }}
                  className="w-full grid grid-cols-[1fr_auto_auto_auto] gap-x-3 items-center text-left py-1 rounded-lg hover:bg-slate-50 active:scale-[0.99] transition-all"
                >
                  <span className="text-sm font-bold text-slate-800 truncate">
                    {m.nome} <span className="text-slate-400 font-semibold">· {c.total}</span>
                  </span>
                  <span className="text-sm font-black text-blue-600 min-w-[2ch] text-right">{c.disponivel}</span>
                  <span className="text-sm font-black text-amber-600 min-w-[2ch] text-right">{c.reservado}</span>
                  <span className="text-sm font-black text-red-600 min-w-[2ch] text-right">{c.vendido}</span>
                </button>
              );
            })}
            <p className="text-[11px] text-slate-400 font-semibold">
              Contagem calculada das bolinhas oficiais de cada mapa. Toque num empreendimento para abrir o mapa.
            </p>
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
              <Clock size={15} /> Aguardando confirmação
            </h3>
            <div className="space-y-2">
              {aguardandoTodos.map((item) => (
                <div key={item.id} className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-bold text-slate-700 min-w-0 flex-1">
                    Q{item.quadra} L{item.lote} · {item.corretorNome}
                    {item.clienteNome ? ` → ${item.clienteNome}` : ""}
                  </p>
                  <ContagemRegressiva
                    marcadaEmISO={item.marcadaEmISO}
                    prazoHoras={config.prazoConfirmacaoHoras}
                  />
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-400 font-semibold">
              Demonstração — o cronômetro mostra quanto falta para o prazo de confirmação acabar.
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
                <Trophy size={15} /> Ranking de corretores · {rotuloPeriodo}
              </h3>
              <button
                onClick={() => setAba("relatorios")}
                className="text-xs font-black text-primary-main uppercase tracking-wide"
              >
                Ver relatórios
              </button>
            </div>
            {renderRanking(ranking, true)}
            <p className="text-[11px] text-slate-400 font-semibold mt-2">
              Estimativa — na prévia, os números do ranking são de exemplo. O período (inclusive um
              intervalo personalizado) se escolhe na aba Relatórios.
            </p>
          </div>
        </div>
      )}

      {/* ── MAPA ───────────────────────────────────────────────────────────── */}
      {aba === "mapa" && !corretorSel && (
        <div className="space-y-3">
          {/* Lista de empreendimentos em FILEIRA ÚNICA (pedido do
              Rafael em 22/12/2026): um empreendimento por linha,
              linha inteira clicável, no estilo da lista do GEO
              CORRETOR — nada de grade de cartões/chips em colunas.
              Nome + total + DISP./RES./VEND. legíveis na linha; a
              linha do mapa aberto fica destacada. */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500">
              Empreendimentos
            </h3>
            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 gap-y-1 text-xs font-bold text-slate-400 uppercase tracking-wide">
              <span>Mapa</span>
              <span className="text-blue-600">Disp.</span>
              <span className="text-amber-600">Res.</span>
              <span className="text-red-600">Vend.</span>
            </div>
            <div className="divide-y divide-slate-100">
              {mapasOrdenados.map((m) => {
                const c = contagemMapa(m.nome);
                const selecionado = mapaSel === m.nome;
                return (
                  <button
                    key={m.nome}
                    onClick={() => {
                      setMapaSel(m.nome);
                      setFicha(null);
                    }}
                    aria-current={selecionado ? "true" : undefined}
                    className={`w-full grid grid-cols-[1fr_auto_auto_auto] gap-x-3 items-center text-left py-2.5 px-2 -mx-2 rounded-xl active:scale-[0.99] transition-all ${
                      selecionado ? "bg-primary-main/10" : "hover:bg-slate-50"
                    }`}
                  >
                    <span className="text-sm font-bold text-slate-800 truncate flex items-center gap-1.5 min-w-0">
                      {selecionado && (
                        <span className="w-2 h-2 rounded-full bg-primary-main shrink-0" />
                      )}
                      <span className="truncate">
                        {m.nome}{" "}
                        <span className="text-slate-400 font-semibold">· {c.total}</span>
                      </span>
                    </span>
                    <span className="text-sm font-black text-blue-600 min-w-[2ch] text-right">{c.disponivel}</span>
                    <span className="text-sm font-black text-amber-600 min-w-[2ch] text-right">{c.reservado}</span>
                    <span className="text-sm font-black text-red-600 min-w-[2ch] text-right">{c.vendido}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400 font-semibold">
              Toque num empreendimento para abrir o mapa dele aqui embaixo.
            </p>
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

          <div className="flex items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-2.5">
            <span className="text-sm font-bold text-slate-700 flex items-center gap-2">
              <Layers size={15} className="text-slate-400" /> Camada de bolinhas
            </span>
            <button
              onClick={() => setMostrarBolinhas((v) => !v)}
              className={`px-3 py-1.5 rounded-full text-xs font-black uppercase tracking-wide active:scale-95 transition-all ${
                mostrarBolinhas
                  ? "bg-primary-main text-primary-contrast"
                  : "bg-slate-100 text-slate-500"
              }`}
            >
              {mostrarBolinhas ? "Ligada" : "Desligada"}
            </button>
          </div>

          {infoMapa ? (
            <div className="flex flex-col" style={{ height: "58vh", minHeight: 340 }}>
              <MapaLeafletViewer
                key={mapaSel}
                imageUrl={infoMapa.tilesUrl ? undefined : infoMapa.imagemUrl}
                tilesUrl={infoMapa.tilesUrl}
                tilesW={infoMapa.tilesW}
                tilesH={infoMapa.tilesH}
                tilesMaxNativeZoom={6}
                pontos={mostrarBolinhas ? viewerPontos : []}
                raioFracaoLargura={raioBolinhaMapa}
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

          <div className="space-y-1">
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full" style={{ background: coresMapa.disponivel }} /> Disponível
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full" style={{ background: coresMapa.reservado }} /> Marcado no
                grupo, aguardando o mapa oficial
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full" style={{ background: coresMapa.vendido }} /> Confirmado
                vendido no mapa oficial
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-semibold">
              Legenda pelo perfil do empreendimento: {coresMapa.legendaTexto}. Dá para trocar a cor de
              disponível deste mapa na aba Monitor, em Configurações.
            </p>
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
      {aba === "alertas" && !corretorSel && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Clock size={15} /> Aguardando confirmação no mapa
            </h3>
            <p className="text-xs font-semibold text-slate-500">
              Marcações ainda dentro do prazo de {config.prazoConfirmacaoHoras}h — as do grupo e as
              suas, feitas direto no mapa. Quando o cronômetro zera e o lote segue livre no mapa
              oficial mais recente, a marcação não se confirma e vira o alerta{" "}
              <strong>Lote livre</strong>.
            </p>
            <div className="space-y-2">
              {aguardandoTodos.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 flex-wrap rounded-xl bg-slate-50 border border-slate-100 px-3 py-2"
                >
                  <p className="text-sm font-bold text-slate-700 min-w-0 flex-1">
                    Quadra {item.quadra}, Lote {item.lote} · {item.corretorNome}
                    {item.clienteNome ? ` para ${item.clienteNome}` : ""}{" "}
                    <span className="text-slate-400 font-semibold">
                      · marcada às{" "}
                      {new Date(item.marcadaEmISO).toLocaleTimeString("pt-BR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </p>
                  <ContagemRegressiva
                    marcadaEmISO={item.marcadaEmISO}
                    prazoHoras={config.prazoConfirmacaoHoras}
                  />
                </div>
              ))}
            </div>
            <p className="text-[11px] text-slate-400 font-semibold">
              Demonstração local — com a conexão viva, esta lista vem das marcações reais aguardando
              confirmação.
            </p>
          </div>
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
      {aba === "relatorios" && !corretorSel && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Trophy size={15} /> Ranking de corretores
            </h3>
            <div className="flex gap-1.5 flex-wrap">
              {(
                [
                  ["hoje", "Hoje"],
                  ["7dias", "7 dias"],
                  ["30dias", "30 dias"],
                  ["personalizado", "Personalizado"],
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
            {periodo === "personalizado" && (
              <div className="flex items-end gap-2 flex-wrap">
                <label className="space-y-1">
                  <span className="block text-[11px] font-black uppercase tracking-wide text-slate-400">
                    Data inicial
                  </span>
                  <input
                    type="date"
                    value={dataInicio}
                    max={dataFim}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) return;
                      setDataInicio(v);
                      if (v > dataFim) setDataFim(v);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-black uppercase tracking-wide text-slate-400">
                    Data final
                  </span>
                  <input
                    type="date"
                    value={dataFim}
                    min={dataInicio}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) return;
                      setDataFim(v);
                      if (v < dataInicio) setDataInicio(v);
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold bg-white"
                  />
                </label>
                <p className="text-sm font-bold text-slate-600 pb-1.5">
                  {diasIntervalo} dia(s) — o ranking recalcula para esse intervalo, com a mesma regra
                  das {config.prazoConfirmacaoHoras}h.
                </p>
              </div>
            )}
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
                value={config.prazoConfirmacaoHoras}
                onChange={(e) => mudarPrazo(Number(e.target.value))}
                className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-center"
              />
              <span className="text-sm font-bold text-slate-600">horas</span>
              {[2, 4, 8, 12].map((h) => (
                <button
                  key={h}
                  onClick={() => mudarPrazo(h)}
                  className={`px-2 py-1 rounded-full text-xs font-black ${
                    config.prazoConfirmacaoHoras === h
                      ? "bg-primary-main text-primary-contrast"
                      : "bg-slate-100 text-slate-600"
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

          {/* ── Cruzamento mapa × cadastro (relatório, sem gravar) ─────────── */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <FileText size={15} /> Cruzamento mapa × cadastro
              </h3>
              <span className="text-[11px] font-black uppercase tracking-wide bg-sky-50 text-sky-700 border border-sky-200 rounded-full px-2 py-0.5">
                Relatório · demonstração local
              </span>
            </div>
            <p className="text-sm text-slate-600 leading-snug">
              O relatório compara a leitura do mapa com o cadastro e prepara as três listas para a sua
              aprovação — <strong>nada é gravado</strong>. Nesta demonstração, a "leitura" usa o retrato
              atual do cadastro como se fosse o mapa mais recente
              {relEmp === EMPREENDIMENTO_DEMO
                ? ", cruzado com as marcações de demonstração do grupo REALIZA ALENQUER"
                : ""}
              .
            </p>
            <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
              {mapasOrdenados.map((m) => (
                <button
                  key={m.nome}
                  onClick={() => setRelEmp(m.nome)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap active:scale-95 transition-all ${
                    relEmp === m.nome
                      ? "bg-primary-main text-primary-contrast"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {m.nome}
                </button>
              ))}
            </div>

            {relatorioDemo ? (
              relatorioDemo.mapaDivergente ? (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm font-semibold text-red-700">
                  Leitura parada: {relatorioDemo.motivoDivergencia} Nada foi proposto e nada foi gravado.
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm font-bold text-slate-800">
                    {relatorioDemo.totais.mudam} lote(s) mudam se você aprovar · Como fica: disponíveis{" "}
                    {relatorioDemo.totais.disponiveisAntes} → {relatorioDemo.totais.disponiveisDepois};
                    vendidos {relatorioDemo.totais.vendidosAntes} → {relatorioDemo.totais.vendidosDepois}.
                  </p>
                  {renderListaRelatorio(
                    "Marcar como vendido",
                    relatorioDemo.marcarComoVendido,
                    "bg-red-50 text-red-700 border-red-200"
                  )}
                  {renderListaRelatorio(
                    "Já estava vendido",
                    relatorioDemo.jaEstavaVendido,
                    "bg-slate-100 text-slate-600 border-slate-200"
                  )}
                  {renderListaRelatorio(
                    "Só avisar",
                    relatorioDemo.soAvisar,
                    "bg-amber-50 text-amber-700 border-amber-200"
                  )}
                  {relatorioDemo.incertos.length > 0 &&
                    renderListaRelatorio(
                      'Incertos "?" — conferir manualmente',
                      relatorioDemo.incertos,
                      "bg-violet-50 text-violet-700 border-violet-200"
                    )}
                  {relatorioDemo.naoExistemNoCadastro.length > 0 &&
                    renderListaRelatorio(
                      "Não existem no cadastro",
                      relatorioDemo.naoExistemNoCadastro,
                      "bg-violet-50 text-violet-700 border-violet-200"
                    )}
                  {relatorioDemo.marcacoesAntigasIgnoradas > 0 && (
                    <p className="text-xs font-semibold text-slate-500">
                      {relatorioDemo.marcacoesAntigasIgnoradas} marcação(ões) anterior(es) ao mapa mais
                      recente ficaram só no histórico — o mapa mais novo prevalece.
                    </p>
                  )}
                  <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed bg-slate-50 border border-slate-100 rounded-xl p-3 max-h-72 overflow-y-auto font-sans text-slate-700">
                    {relatorioDemo.texto}
                  </pre>
                  <button
                    disabled
                    className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-400 text-sm font-black uppercase tracking-wide cursor-not-allowed"
                  >
                    Gravar alterações
                  </button>
                  <p className="text-[11px] text-slate-400 font-semibold">
                    Gravar só acontece com o seu ok, um a um — nesta prévia o botão fica desligado e nada
                    é escrito no cadastro.
                  </p>
                </div>
              )
            ) : (
              <p className="text-sm font-semibold text-slate-400">Carregando os mapas…</p>
            )}
          </div>
        </div>
      )}

      {/* ── MONITOR ────────────────────────────────────────────────────────── */}
      {aba === "monitor" && !corretorSel && (
        <div className="space-y-4">
          {/* ── Modo demonstração da conexão (SIMULAÇÃO) ─────────────────── */}
          <div className="bg-violet-50 rounded-2xl border border-violet-200 shadow-sm p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black uppercase tracking-wide text-violet-800 flex items-center gap-2 min-w-0">
                <Eye size={15} className="shrink-0" /> Modo demonstração
                {demoConexao && <SeloSimulacao />}
              </h3>
              <Interruptor
                ligado={demoConexao}
                onChange={setDemoConexao}
                rotulo="Modo demonstração da conexão"
              />
            </div>
            <p className="text-sm text-violet-900/80 leading-snug">
              Ligado, as seções <strong>Conexão do WhatsApp</strong> e{" "}
              <strong>Grupos monitorados</strong> abaixo mostram{" "}
              <strong>como vai ficar depois de conectar</strong> — com os grupos reais da
              imobiliária — para você conhecer o visual e como a conexão funciona. É uma{" "}
              <strong>simulação</strong>: nada está conectado de verdade e nenhum dado sai do
              aparelho. Desligue para ver o estado real da conexão.
            </p>
          </div>

          {/* ── Seção 1: Conexão do WhatsApp ─────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <Smartphone size={15} /> Conexão do WhatsApp
              </h3>
              {demoConexao ? (
                <span className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-black uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full px-2 py-0.5">
                    Conectado
                  </span>
                  <SeloSimulacao />
                </span>
              ) : isAdmin && statusConexaoReal ? (
                <span
                  className={`text-[11px] font-black uppercase tracking-wide border rounded-full px-2 py-0.5 ${statusConexaoReal.classe}`}
                >
                  {statusConexaoReal.rotulo}
                </span>
              ) : (
                <span className="text-[11px] font-black uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-2 py-0.5">
                  Não conectado — aguardando o servidor
                </span>
              )}
            </div>
            {demoConexao ? (
              <>
                {/* Visual de conectado — SIMULAÇÃO (modo demonstração ligado) */}
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2">
                  <p className="flex items-center gap-2 text-emerald-800 font-black text-base">
                    <span className="relative flex h-3 w-3 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
                      <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
                    </span>
                    <Wifi size={18} /> Conectado
                    <SeloSimulacao />
                  </p>
                  <div className="space-y-1 text-sm">
                    <p className="text-slate-700">
                      <span className="font-bold text-slate-500">Número conectado:</span>{" "}
                      <span className="font-black text-slate-800">{numeroWhats}</span>
                    </p>
                    <p className="text-slate-700">
                      <span className="font-bold text-slate-500">Aparelho:</span>{" "}
                      <span className="font-bold text-slate-800">
                        aparelho conectado — sem nenhuma tela de WhatsApp aberta
                      </span>
                    </p>
                    <p className="text-slate-700">
                      <span className="font-bold text-slate-500">Última sincronização:</span>{" "}
                      <span className="font-bold text-slate-800">agora há pouco</span>
                    </p>
                  </div>
                  <p className="text-xs text-emerald-800/80 font-semibold leading-snug">
                    Neste visual, os grupos escolhidos na seção abaixo estão sendo lidos em modo
                    somente leitura: o monitor não envia, não responde e não apaga nada.
                  </p>
                </div>
                <div className="border-t border-slate-100 pt-3 space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-wide text-slate-400">
                    Como a conexão acontece
                  </h4>
                  {[
                    {
                      titulo: "O sistema gera o código",
                      texto:
                        "Quando o servidor estiver no ar, é aqui nesta tela que aparece o QR Code — ou o código de pareamento, se preferir conectar pelo número.",
                    },
                    {
                      titulo: "Você confirma no seu celular",
                      texto:
                        "No seu WhatsApp: Aparelhos conectados → Conectar um aparelho. Você escaneia o QR Code ou digita o código de pareamento. Só você confirma — ninguém conecta por você.",
                    },
                    {
                      titulo: "Pronto: a leitura começa",
                      texto:
                        "Os grupos que você escolheu passam a ser lidos na hora, sem tela de WhatsApp aberta e sem enviar nada. Marcações, mapas novos e duplicidades viram alertas aqui no Monitoramento.",
                    },
                  ].map((passo, i) => (
                    <div key={passo.titulo} className="flex gap-2.5 items-start">
                      <span className="w-6 h-6 rounded-full bg-primary-main text-primary-contrast text-xs font-black flex items-center justify-center shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-800">{passo.titulo}</p>
                        <p className="text-xs text-slate-500 font-medium leading-snug">
                          {passo.texto}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => setAvisoDemoDesconectar(true)}
                  className="w-full py-2.5 rounded-xl border border-red-200 bg-white text-red-600 text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all"
                >
                  Desconectar
                </button>
                {avisoDemoDesconectar && (
                  <div className="rounded-xl bg-violet-50 border border-violet-200 p-3 space-y-1">
                    <p className="text-xs text-violet-900 font-bold leading-snug">
                      Isto é uma demonstração — não há conexão real para desconectar.
                    </p>
                    <p className="text-xs text-violet-800/80 font-medium leading-snug">
                      O visual de "conectado" é a simulação que você pediu para conhecer a tela.
                      Para voltar ao estado real da conexão, desligue o{" "}
                      <strong>Modo demonstração</strong> no topo desta aba.
                    </p>
                  </div>
                )}
              </>
            ) : isAdmin ? (
              <ConexaoWhatsappLive onStatus={setStatusConexaoReal} />
            ) : (
              <>
            <p className="text-sm text-slate-600 leading-snug">
              É aqui que a conexão vai ser configurada. Quando o servidor estiver no ar, o WhatsApp
              entra como <strong>aparelho conectado</strong> (igual ao WhatsApp Web), por{" "}
              <strong>QR Code</strong> ou por <strong>código de pareamento com o número</strong> — sem
              nenhuma tela de WhatsApp aberta e em modo <strong>somente leitura</strong>: o monitor
              não envia, não responde e não apaga nada.
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="mon-numero-whats"
                className="text-sm font-bold text-slate-700 block"
              >
                Número que será conectado
              </label>
              <input
                id="mon-numero-whats"
                type="tel"
                inputMode="tel"
                value={numeroWhats}
                onChange={(e) => setNumeroWhats(e.target.value)}
                placeholder="+55 93 90000-0000"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold bg-white"
              />
              <p className="text-xs text-slate-500 font-medium leading-snug">
                É o número da conta que participa dos grupos monitorados. Quem confirma a conexão no
                celular é você — o número fica salvo neste aparelho até o servidor existir.
              </p>
            </div>
            <button
              onClick={() => setAvisoConexao(true)}
              className="w-full py-2.5 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.99] transition-all flex items-center justify-center gap-2"
            >
              <QrCode size={16} /> Conectar WhatsApp
            </button>
            {avisoConexao && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
                <p className="text-xs text-amber-800 font-bold leading-snug flex items-start gap-1.5">
                  <WifiOff size={14} className="shrink-0 mt-px" />
                  Ainda não dá para conectar: falta o servidor.
                </p>
                <p className="text-xs text-amber-700 font-medium leading-snug">
                  É preciso concluir a Verificação Segura (MFA) da Oracle, criar o servidor e instalar
                  a Evolution API. Assim que estiver no ar, este botão gera o QR Code — ou o código de
                  pareamento — aqui mesmo. Nada foi conectado por enquanto.
                </p>
              </div>
            )}
            <div className="border-t border-slate-100 pt-3 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wide text-slate-400">
                O que falta para conectar
              </h4>
              {CHECKLIST_CONEXAO.map((item) => (
                <div key={item.rotulo} className="flex gap-2.5 items-start">
                  {item.estado === "pronto" ? (
                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Clock size={18} className="text-amber-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800">
                      {item.rotulo}{" "}
                      <span
                        className={`ml-1 text-[10px] font-black uppercase tracking-wide rounded-full px-1.5 py-0.5 align-middle ${
                          item.estado === "pronto"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}
                      >
                        {item.estado === "pronto" ? "Pronto" : "Pendente"}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 font-medium leading-snug">{item.detalhe}</p>
                  </div>
                </div>
              ))}
            </div>
              </>
            )}
          </div>

          {/* ── Seção 2: Grupos monitorados ──────────────────────────────── */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
              <Users size={15} /> Grupos monitorados
              {demoConexao && <SeloSimulacao />}
            </h3>
            {demoConexao && (
              <p className="text-sm text-violet-800 leading-snug">
                <strong>Visual da demonstração:</strong> é assim que os grupos vão aparecer quando
                a conexão estiver no ar — os nomes reais da imobiliária, com os contadores da
                leitura de hoje. Os interruptores funcionam (neste aparelho) para você conhecer o
                comportamento.
              </p>
            )}
            <p className="text-sm text-slate-600 leading-snug">
              É aqui que os grupos aparecem. Depois de conectar, os grupos de que a conta participa
              são listados nesta seção: você liga ou desliga quais quer monitorar e vincula cada um
              ao empreendimento dele. Já dá para deixar as intenções cadastradas abaixo — quando a
              conexão for feita, a lista real vem da conta e as intenções são casadas pelo nome do
              grupo.
            </p>
            {isAdmin && !demoConexao && (
              <GruposWhatsappLive
                opcoesEmpreendimento={Object.keys(MAPAS_MON).sort((a, b) =>
                  a.localeCompare(b)
                )}
              />
            )}
            {demoConexao &&
              GRUPOS_DEMO_CONEXAO.map((g) => {
                const monitorando = demoMonitorar[g.id] !== false;
                const marcacoes =
                  g.marcacoesHoje ?? MENSAGENS_GRUPO_DEMO.length;
                const alertasG =
                  g.alertasPendentes ??
                  alertas.filter(
                    (a) =>
                      a.empreendimento === "PAES DE CARVALHO" &&
                      (a.status === "pendente" || a.status === "aguardando")
                  ).length;
                return (
                  <div
                    key={g.id}
                    className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-800 break-words">{g.nome}</p>
                        {g.nota && (
                          <p className="text-[11px] text-slate-500 font-semibold">{g.nota}</p>
                        )}
                      </div>
                      <span
                        className={`text-[11px] font-black uppercase tracking-wide border rounded-full px-2 py-0.5 shrink-0 ${
                          monitorando
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-50 text-slate-500 border-slate-200"
                        }`}
                      >
                        {monitorando ? "Conectado · Monitorando" : "Conectado · Pausado"}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-600">
                      Empreendimento:{" "}
                      {g.empreendimento ? (
                        <span className="text-slate-800">{g.empreendimento}</span>
                      ) : (
                        <span className="text-amber-600">a definir</span>
                      )}
                    </p>
                    <p className="text-xs font-semibold text-slate-500">
                      {marcacoes} {g.rotuloContador} · {alertasG} alerta(s) pendente(s)
                    </p>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-600 flex items-center gap-2">
                        Monitorar este grupo
                        <span
                          className={`text-[10px] font-black uppercase tracking-wide ${
                            monitorando ? "text-emerald-600" : "text-slate-400"
                          }`}
                        >
                          {monitorando ? "Sim" : "Não"}
                        </span>
                      </span>
                      <Interruptor
                        ligado={monitorando}
                        onChange={(v) =>
                          setDemoMonitorar((m) => ({ ...m, [g.id]: v }))
                        }
                        rotulo={`Monitorar o grupo ${g.nome} (demonstração)`}
                      />
                    </div>
                  </div>
                );
              })}
            {gruposInt.length === 0 && (
              <p className="text-sm text-slate-400 font-semibold">
                Nenhum grupo cadastrado ainda — adicione o primeiro abaixo.
              </p>
            )}
            {gruposInt
              .filter(
                (g) =>
                  !demoConexao ||
                  !NOMES_COBERTOS_DEMO.has(g.nome.trim().toUpperCase())
              )
              .map((g) => (
              <div key={g.id} className="rounded-xl border border-slate-200 p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-slate-800 min-w-0 break-words">{g.nome}</p>
                  <span className="text-[11px] font-black uppercase tracking-wide bg-amber-50 text-amber-700 border border-amber-200 rounded-full px-2 py-0.5 shrink-0">
                    Aguardando conexão
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-500 shrink-0">Empreendimento:</span>
                  <select
                    value={g.empreendimento}
                    onChange={(e) =>
                      setGruposInt((lista) =>
                        lista.map((x) =>
                          x.id === g.id ? { ...x, empreendimento: e.target.value } : x
                        )
                      )
                    }
                    aria-label={`Empreendimento do grupo ${g.nome}`}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold bg-white"
                  >
                    {Object.keys(MAPAS_MON)
                      .sort((a, b) => a.localeCompare(b))
                      .map((nome) => (
                        <option key={nome} value={nome}>
                          {nome}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-600 flex items-center gap-2">
                    Monitorar este grupo
                    <span
                      className={`text-[10px] font-black uppercase tracking-wide ${
                        g.monitorar ? "text-emerald-600" : "text-slate-400"
                      }`}
                    >
                      {g.monitorar ? "Sim" : "Não"}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <Interruptor
                      ligado={g.monitorar}
                      onChange={(v) =>
                        setGruposInt((lista) =>
                          lista.map((x) => (x.id === g.id ? { ...x, monitorar: v } : x))
                        )
                      }
                      rotulo={`Monitorar o grupo ${g.nome}`}
                    />
                    <button
                      onClick={() =>
                        setGruposInt((lista) => lista.filter((x) => x.id !== g.id))
                      }
                      aria-label={`Remover o grupo ${g.nome}`}
                      className="p-1.5 rounded-lg bg-slate-100 text-slate-500 active:scale-95"
                    >
                      <Trash2 size={15} />
                    </button>
                  </span>
                </div>
              </div>
            ))}
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <p className="text-sm font-bold text-slate-700">Adicionar grupo (intenção)</p>
              <input
                type="text"
                value={novoGrupoNome}
                onChange={(e) => setNovoGrupoNome(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") adicionarGrupoIntencao();
                }}
                placeholder="Nome do grupo no WhatsApp"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold bg-white"
              />
              <div className="flex gap-2">
                <select
                  value={novoGrupoEmp}
                  onChange={(e) => setNovoGrupoEmp(e.target.value)}
                  aria-label="Empreendimento do novo grupo"
                  className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-slate-300 text-sm font-bold bg-white"
                >
                  {Object.keys(MAPAS_MON)
                    .sort((a, b) => a.localeCompare(b))
                    .map((nome) => (
                      <option key={nome} value={nome}>
                        {nome}
                      </option>
                    ))}
                </select>
                <button
                  onClick={adicionarGrupoIntencao}
                  disabled={!novoGrupoNome.trim()}
                  className="px-3 py-2 rounded-xl bg-primary-main text-primary-contrast text-sm font-black uppercase tracking-wide active:scale-[0.98] transition-all flex items-center gap-1.5 disabled:bg-slate-100 disabled:text-slate-400 disabled:active:scale-100 shrink-0"
                >
                  <Plus size={15} /> Adicionar
                </button>
              </div>
              <p className="text-xs text-slate-400 font-semibold leading-snug">
                Só entram grupos dos quais a conta conectada participa, e dá para monitorar vários
                de uma vez. A intenção fica salva neste aparelho.
              </p>
            </div>
          </div>

          {/* ── Seção 3: Fila de PDFs dos grupos (só admin) ─────── */}
          {isAdmin && !demoConexao && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
              <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <FileText size={15} /> PDFs recebidos dos grupos
              </h3>
              <p className="text-sm text-slate-600 leading-snug">
                As marcações também chegam como <strong>PDFs nos grupos</strong>. Cada PDF de um
                grupo monitorado é <strong>baixado e guardado</strong> automaticamente e entra
                nesta fila como <strong>pendente</strong>. Você abre, lê e lança as marcações à
                mão — depois marca aqui como <strong>processado</strong>. O sistema{" "}
                <strong>não lê o PDF sozinho</strong> nem cria marcação a partir dele.
              </p>
              <FilaPdfs />
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
            <div>
              <h3 className="text-sm font-black uppercase tracking-wide text-slate-500 flex items-center gap-2">
                <Settings size={15} /> Configurações do monitoramento
              </h3>
              <p className="text-[11px] text-slate-400 font-semibold mt-1">
                Nesta prévia, as configurações ficam salvas só neste aparelho. Quando a migration 002 for
                aplicada, elas passam a morar no banco (mon_config) e valem para todos os aparelhos.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-700">Validade da reserva (marcação no grupo)</p>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={config.reservaModo}
                  onChange={(e) =>
                    setConfig((c) => ({
                      ...c,
                      reservaModo: e.target.value as ConfigLocalMon["reservaModo"],
                    }))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold bg-white"
                >
                  <option value="horas">Horas</option>
                  <option value="dias">Dias</option>
                  <option value="fim_do_dia">Até o fim do dia</option>
                </select>
                {config.reservaModo !== "fim_do_dia" && (
                  <>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={config.reservaValor}
                      onChange={(e) =>
                        setConfig((c) => ({
                          ...c,
                          reservaValor: Math.max(1, Math.min(720, Number(e.target.value) || 1)),
                        }))
                      }
                      className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-center"
                    />
                    <span className="text-sm font-bold text-slate-600">
                      {config.reservaModo === "horas" ? "hora(s)" : "dia(s)"}
                    </span>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium leading-snug">
                Vencida a validade sem cadastro confirmado, a reserva vira "vencida — a confirmar" e gera
                alerta. O sistema nunca libera o lote sozinho.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-700">Prazo de confirmação no mapa (ranking)</p>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  type="number"
                  min={1}
                  max={48}
                  value={config.prazoConfirmacaoHoras}
                  onChange={(e) => mudarPrazo(Number(e.target.value))}
                  className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-center"
                />
                <span className="text-sm font-bold text-slate-600">horas</span>
                {[2, 4, 8, 12].map((h) => (
                  <button
                    key={h}
                    onClick={() => mudarPrazo(h)}
                    className={`px-2 py-1 rounded-full text-xs font-black ${
                      config.prazoConfirmacaoHoras === h
                        ? "bg-primary-main text-primary-contrast"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {h}h
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 font-medium leading-snug">
                É o mesmo prazo usado na aba Relatórios: só conta no ranking a venda confirmada no mapa
                oficial dentro dele.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-bold text-slate-700">Legenda — cor de "disponível" por mapa</p>
              <div className="space-y-1.5">
                {Object.keys(MAPAS_MON)
                  .sort((a, b) => a.localeCompare(b))
                  .map((nome) => {
                    const atual =
                      config.disponivelPorMapa[nome] ?? perfilLegendaPara(nome).corDisponivel;
                    return (
                      <div key={nome} className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-700 truncate">{nome}</span>
                        <div className="flex gap-1 shrink-0">
                          {(["azul", "verde"] as const).map((cor) => (
                            <button
                              key={cor}
                              onClick={() =>
                                setConfig((c) => ({
                                  ...c,
                                  disponivelPorMapa: { ...c.disponivelPorMapa, [nome]: cor },
                                }))
                              }
                              className={`px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wide active:scale-95 transition-all ${
                                atual === cor
                                  ? cor === "azul"
                                    ? "bg-blue-600 text-white"
                                    : "bg-green-600 text-white"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {cor}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>
              <p className="text-xs text-slate-500 font-medium leading-snug">
                A legenda varia por mapa: Mararu e Vitória Régia usam AZUL para disponível; os demais,
                VERDE. Vermelho é vendido em todos. A troca vale na hora para as bolinhas da aba Mapa.
              </p>
            </div>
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
