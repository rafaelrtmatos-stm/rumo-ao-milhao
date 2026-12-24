// Painel COMPLETO do Monitoramento (rodada de 23/12/2026,
// substituindo a tela enxuta). Desenho aprovado pelo Rafael na
// prévia "index-completo-v3" (22/12): números clicáveis no topo,
// hierarquia empreendimentos → grupos → mini-resumo só com
// marcações, classificação por empreendimento + Geral,
// duplicidades corretor × corretor (NUNCA nome de cliente),
// reservas com contagem regressiva, vendidos e lotes liberados,
// alerta do corretor, filtro de período em tudo e a vista de
// Revisão dos grupos MULTI.
//
// Fontes de dados:
//   - GET /api/monitoramento/painel → marcações reais de
//     mon_mensagens (o que o webhook e a etiqueta gravaram) +
//     estado persistido (duplicidades, reservas manuais,
//     liberados, alertas, config) + seleção de grupos.
//   - empreendimentosAoVivo (props) → mapa oficial do cadastro
//     (mapaPontos/lotesInfo) pra confirmar venda (lote vermelho)
//     e contar o estoque.
// Regra dele: marcação só conta como VENDA CONFIRMADA quando o
// mapa oficial mostrar o lote vermelho em até 4h; sem mapa novo
// no prazo, a marcação NÃO penaliza (fica "aguardando mapa").
//
// ── FASE 1 DO AGENTE (23/12/2026) ──
// O Painel ganha o desenho ENXUTO em 3 blocos no topo: Status do
// Agente + Alertas pra decidir (BlocoAgente.tsx), Resumo (os 4
// cartões de sempre) + Histórico de atualizações dos mapas
// (HistoricoAtualizacoes, no lugar da Fila de PDFs como seção —
// a fila completa segue viva, recolhida dentro do histórico, até
// a Fase 2 assumir o processamento automático). As seções de
// detalhe (Empreendimentos, Classificação, Duplicidades, Reservas,
// Vendidos, Alerta do corretor) NÃO saíram: são as superfícies
// onde as decisões dos alertas acontecem. As regras do agente
// moram em agente.ts (REGRAS_AGENTE).
//
// ── DUAS ABAS (23/12/2026, pedido dele: "não estou entendendo
// o painel") ──
// A tela do ADMIN separa INFORMAÇÃO de CONFIGURAÇÃO:
//   · Aba "Painel": Alertas pra decidir, Resumo, Ranking
//     (Classificação), Marcações (Empreendimentos e grupos),
//     Reservas, Duplicidades, Vendidos/liberados e Histórico de
//     atualizações — nenhum controle de configuração aqui.
//   · Aba "Configuração": Conexão do WhatsApp, Grupos ligados
//     ao robô, Status completo + Pacote de ligação do Agente e
//     Alerta do corretor e prazos (incl. o prazo da reserva — o
//     relógio único que motor e Agente leem do estado daqui).
// O usuário comum não vê a barra de abas nem a Configuração:
// pra ele é sempre a aba Painel, como já era.
//
// ── MICRO-CORREÇÃO (23/12/2026, ele ao ver as duas abas no ar:
// "a situação do agente fica na configuração, num canto — é uma
// informação que eu nunca vou usar") ──
// A LINHA COMPACTA de status do Agente SAIU da aba Painel e foi
// pra aba Configuração, discreta, logo abaixo do gerenciamento
// do Agente (AgenteConfiguracao). Na Painel, do Agente ficam só
// os Alertas pra decidir.
//
// ── RODADA VISUAL DAS RESERVAS (24/12/2026, desenho dele: "esse
// monte de texto explicando só deve aparecer se a gente apertar
// no íconezinho de interrogação pra ensinar; e esse contador
// seja um relógio, melhor, menos espaço") ──
// Na seção Reservas: (1) o parágrafo explicativo das regras do
// relógio SAIU da vista — virou ajuda sob o ícone "?" ao lado
// do título, aberta só no toque (texto idêntico, sem reescrever
// regra nenhuma); (2) o tempo de cada reserva virou um CHIP DE
// RELÓGIO compacto (ícone + contagem regressiva curta do
// fmtDuracao, ex.: "23h12", "2d 4h", "vencida há 3h"), que se
// atualiza com o tique de 30s do `agora` — a linha principal do
// item ficou só com quadra/lote; marcado/vence seguem no title
// do chip (detalhe no passar o dedo/mouse).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock,
  ExternalLink,
  Flag,
  HelpCircle,
  MapPin,
  MessageCircle,
  Settings2,
  Trophy,
  Users,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import type { EmpreendimentoAoVivoMon } from "./dados";
import {
  ConexaoWhatsappLive,
  GruposWhatsappLive,
  RevisaoLive,
} from "./ConexaoWhatsapp";
import { montarListasPorEmpreendimento } from "./listasPorEmpreendimento";
import {
  AgenteConfiguracao,
  BlocoAgente,
  HistoricoAtualizacoes,
  LinhaStatusAgente,
} from "./BlocoAgente";
import {
  gruposMonitoradosDoAgente,
  montarAlertasAgente,
} from "./agente";
import {
  classificarReservaCiclo,
  contarReservasPorCorretor,
  estadoCicloTerminal,
  mapaDeDiaPosteriorMs,
  ordenarPorColocacao,
  reservaCorrendo,
  ROTULO_EM_NEGOCIACAO_RESERVA,
  type EstadoReservaCiclo,
} from "./reservas";
import { limitesPeriodo, type Periodo } from "./periodo";

/** Alerta GRAVADO em mon_alertas, devolvido por GET
 *  /monitoramento/painel (rodada 23/12/2026: a classificação
 *  escreve nas tabelas — a Revisão do Painel lê daqui). */
export interface AlertaBancoPainel {
  id: string;
  tipo: string;
  empreendimento: string;
  quadra: string;
  lote: string;
  chave: string;
  resumo: string;
  evidencias: Record<string, any>;
  criadoEm: string;
}

export interface MarcacaoPainel {
  id: string;
  grupoJid: string;
  grupoNome: string;
  mensagemId: string;
  corretorNome: string;
  corretorJid?: string;
  texto: string;
  dataHora: string;
  tipo: "venda" | "marcacao";
  chave: string;
  quadra: string;
  lote: string;
  empreendimento: string;
  confianca: string;
  origem: string;
  /** Estado do ciclo gravado em mon_marcacoes (aguardando_
   *  confirmacao · em_negociacao · confirmada · liberada ·
   *  cancelada · corrigida), devolvido pelo GET /painel quando
   *  existe a linha da marcação. É dele que a Classificação
   *  conta o "aguardando mapa" (auditoria 24/12/2026). */
  estadoCiclo?: string;
}

interface EstadoPainel {
  duplicidades: Record<
    string,
    { status: string; por?: string; quando?: string }
  >;
  reservas: Array<{
    id: string;
    empreendimento: string;
    quadra: string;
    lote: string;
    corretorNome: string;
    criadaEm: string;
    prazoHoras: number;
  }>;
  liberados: Array<{
    id?: string;
    empreendimento: string;
    quadra: string;
    lote: string;
    motivo: string;
    quando: string;
    por?: string;
  }>;
  alertaCorretor: Record<string, boolean>;
  alertados: string[];
  config: { prazoReservaHoras: number; avisoReservaMin: number };
}

const ESTADO_VAZIO: EstadoPainel = {
  duplicidades: {},
  reservas: [],
  liberados: [],
  alertaCorretor: {},
  alertados: [],
  config: { prazoReservaHoras: 24, avisoReservaMin: 60 },
};

// ── Normalização (mesma regra do motor) ───────────────────────
function normTexto(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
// A MESMA normalização do servidor (motor.normalizarTexto):
// sem acento, MAIÚSCULAS, espaços colapsados. As chaves de
// alertaCorretor no estado são conferidas pelo servidor com
// esta regra — divergir aqui desligaria o alerta em silêncio.
function normNomeServidor(s: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}
function parteChave(v: string): string {
  const t = String(v ?? "").trim();
  if (/^\d+$/.test(t)) return String(parseInt(t, 10));
  return t.toUpperCase();
}
function chaveLote(quadra: string, lote: string): string {
  return `${parteChave(quadra)}|${parteChave(lote)}`;
}

type StatusLote = "vendido" | "reservado" | "disponivel" | "sem-mapa";

// Mapa de status do cadastro oficial por empreendimento
// normalizado → chave do lote → status (+ data da venda).
function montarMapaStatus(
  aoVivo: EmpreendimentoAoVivoMon[]
): Map<string, Map<string, { status: StatusLote; dataVenda?: string }>> {
  const saida = new Map<
    string,
    Map<string, { status: StatusLote; dataVenda?: string }>
  >();
  for (const emp of aoVivo) {
    const porChave = new Map<
      string,
      { status: StatusLote; dataVenda?: string }
    >();
    // mapaPontos (bolinhas) é a única autoridade de situação do lote
    // (decisão do Rafael, 23/12/2026): os pontos entram primeiro, com
    // status e dataVenda do próprio ponto quando houver. O lotesInfo
    // guarda só campos extras: preenche chaves sem ponto e pode
    // completar a dataVenda que o ponto não tiver — nunca sobrescreve
    // o status do ponto.
    const pontos = Array.isArray(emp.mapaPontos)
      ? emp.mapaPontos
      : [];
    for (const p of pontos as any[]) {
      const chave = chaveLote(String(p?.quadra ?? ""), String(p?.lote ?? ""));
      const status = String(p?.status || "").toLowerCase();
      porChave.set(chave, {
        status:
          status === "vendido"
            ? "vendido"
            : status === "reservado"
              ? "reservado"
              : "disponivel",
        ...(p?.dataVenda ? { dataVenda: String(p.dataVenda) } : {}),
      });
    }
    const info = (emp.lotesInfo || {}) as Record<string, any>;
    for (const [chave, v] of Object.entries(info)) {
      // A chave crua do cadastro é "QUADRA-LOTE" (tracinho) —
      // mesmo formato que dados.ts e o servidor usam.
      const corte = String(chave).indexOf("-");
      if (corte <= 0) continue;
      const chaveNorm = chaveLote(
        String(chave).slice(0, corte),
        String(chave).slice(corte + 1)
      );
      const existente = porChave.get(chaveNorm);
      if (existente) {
        // Só completa a dataVenda (campo extra) se o ponto não tiver.
        if (!existente.dataVenda && v?.dataVenda) {
          existente.dataVenda = String(v.dataVenda);
        }
        continue;
      }
      const status = String(v?.status || "").toLowerCase();
      porChave.set(chaveNorm, {
        status:
          status === "vendido"
            ? "vendido"
            : status === "reservado"
              ? "reservado"
              : "disponivel",
        ...(v?.dataVenda ? { dataVenda: String(v.dataVenda) } : {}),
      });
    }
    saida.set(normTexto(emp.nome), porChave);
  }
  return saida;
}

// ── Período ───────────────────────────────────────────────────
// Tipo e limites moram em ./periodo (puros e testáveis) — a
// janela recebe o tick `agora` do componente pra andar com o
// relógio (auditoria 24/12/2026: o fim ficava congelado na
// montagem e a tela virava um retrato velho sem avisar).
const ROTULOS_PERIODO: Array<{ id: Periodo; rotulo: string }> = [
  { id: "hoje", rotulo: "Hoje" },
  { id: "ontem", rotulo: "Ontem" },
  { id: "semana", rotulo: "Semana" },
  { id: "mes", rotulo: "Mês" },
  { id: "personalizado", rotulo: "Personalizado" },
];

function fmtHora(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hoje = new Date();
  const mesmoDia =
    d.getFullYear() === hoje.getFullYear() &&
    d.getMonth() === hoje.getMonth() &&
    d.getDate() === hoje.getDate();
  const hora = d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return mesmoDia
    ? hora
    : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${hora}`;
}

function fmtDuracao(ms: number): string {
  const abs = Math.abs(ms);
  const min = Math.floor(abs / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h${String(min % 60).padStart(2, "0")}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// ── Duplicidades ──────────────────────────────────────────────
interface LadoDup {
  corretorNome: string;
  dataHora: string;
  grupoNome: string;
  grupoJid: string;
  mensagemId: string;
  texto: string;
}
interface Duplicidade {
  id: string;
  tipo: "dois_corretores" | "ja_vendido_no_mapa";
  empreendimento: string;
  quadra: string;
  lote: string;
  lados: LadoDup[];
  diferencaMin?: number;
}

const ESTADOS_DUP: Array<{ id: string; rotulo: string }> = [
  { id: "resolvido", rotulo: "Resolvido" },
  { id: "aguardando", rotulo: "Aguardando confirmação" },
  { id: "remanejado", rotulo: "Remanejado" },
  { id: "cancelado", rotulo: "Cancelado — lote liberado" },
  { id: "nao_duplicidade", rotulo: "Não é duplicidade" },
];

// ── Componente principal ──────────────────────────────────────
export function PainelMonitoramento({
  empreendimentosAoVivo,
  isAdmin,
  onAbrirWhatsapp,
}: {
  empreendimentosAoVivo: EmpreendimentoAoVivoMon[];
  isAdmin: boolean;
  onAbrirWhatsapp?: () => void;
}) {
  const [marcacoes, setMarcacoes] = useState<MarcacaoPainel[]>([]);
  // Alertas gravados em mon_alertas (GET /painel → alertas):
  // hoje o Painel consome os de REVISÃO — duplicidade e
  // divergência seguem computadas no cliente, onde mora o
  // estado de decisão delas (estado.duplicidades).
  const [alertasBanco, setAlertasBanco] = useState<AlertaBancoPainel[]>([]);
  const [estado, setEstado] = useState<EstadoPainel>(ESTADO_VAZIO);
  const [selecao, setSelecao] = useState<{
    configurada: boolean;
    vinculos: Record<string, string>;
  }>({ configurada: false, vinculos: {} });
  // Grupos SELECIONADOS com nome/foto resolvidos no servidor
  // (cache → mon_grupos → Evolution). Correção 23/12/2026: a
  // seção "Empreendimentos e grupos" mostrava "Grupo" seco pra
  // todo mundo porque o nome só vinha das marcações.
  const [gruposSel, setGruposSel] = useState<
    Array<{ jid: string; nome: string; fotoUrl?: string; vinculo: string }>
  >([]);
  // Ciclo da reserva (23/12/2026): quando chegou a versão de mapa
  // vigente de cada empreendimento (nome normalizado → ISO), vindo
  // do GET /monitoramento/painel. Sem mapa posterior à marcação, a
  // reserva nunca entra em negociação/liberada pelo mapa.
  const [mapasVigentes, setMapasVigentes] = useState<Record<string, string>>({});
  const [eu, setEu] = useState<{ nome: string; isAdmin: boolean }>({
    nome: "",
    isAdmin: false,
  });
  const [carregando, setCarregando] = useState(true);
  // Carimbo do último carregamento BEM-SUCEDIDO (auditoria
  // 24/12/2026): a tela mostra "atualizado às HH:MM" pra um
  // retrato velho nunca mais passar por atual.
  const [ultimaAtualizacao, setUltimaAtualizacao] = useState<number | null>(
    null
  );
  const [erro, setErro] = useState("");
  // DUAS ABAS (23/12/2026): "painel" = só informação (ranking,
  // marcações, reservas, histórico, alertas); "configuracao" =
  // só ajustes (grupos, conexão, agente, prazos) — SÓ ADMIN. O
  // usuário comum nem vê a barra de abas: pra ele é sempre o
  // painel de informação, como já era.
  const [abaPainel, setAbaPainel] = useState<"painel" | "configuracao">(
    "painel"
  );
  const [periodo, setPeriodo] = useState<Periodo>("hoje");
  const [periodoDe, setPeriodoDe] = useState("");
  const [periodoAte, setPeriodoAte] = useState("");
  const [agora, setAgora] = useState(Date.now());
  const [grupoAberto, setGrupoAberto] = useState<string | null>(null);
  const [corretorAberto, setCorretorAberto] = useState<string | null>(null);
  // Ajuda da seção Reservas (24/12/2026): a explicação das
  // regras do relógio fica FECHADA e só abre no toque do "?".
  const [ajudaReservas, setAjudaReservas] = useState(false);
  const [abaClassif, setAbaClassif] = useState("GERAL");
  const [novaReserva, setNovaReserva] = useState({
    empreendimento: "",
    quadra: "",
    lote: "",
    corretorNome: "",
  });
  const [aviso, setAviso] = useState("");
  const estadoRef = useRef(estado);
  estadoRef.current = estado;
  const secoesRef = useRef<Record<string, HTMLElement | null>>({});

  const carregar = useCallback(async () => {
    try {
      const de = new Date(Date.now() - 400 * 86400000).toISOString();
      const r = await authFetch(
        `/api/monitoramento/painel?de=${encodeURIComponent(de)}`
      );
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
      setMarcacoes(Array.isArray(j.marcacoes) ? j.marcacoes : []);
      setAlertasBanco(Array.isArray(j.alertas) ? j.alertas : []);
      setEstado({ ...ESTADO_VAZIO, ...(j.estado || {}) });
      setSelecao(
        j.selecao || { configurada: false, vinculos: {} }
      );
      setGruposSel(Array.isArray(j.gruposSelecionados) ? j.gruposSelecionados : []);
      setMapasVigentes(
        j.ultimoMapaPorEmpreendimento &&
          typeof j.ultimoMapaPorEmpreendimento === "object"
          ? j.ultimoMapaPorEmpreendimento
          : {}
      );
      setEu(j.eu || { nome: "", isAdmin: false });
      setErro("");
      setUltimaAtualizacao(Date.now());
    } catch (e: any) {
      setErro(e?.message || "Falha ao carregar o painel.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
    const t = setInterval(() => void carregar(), 60000);
    // Recarga AO VOLTAR (auditoria 24/12/2026): no iOS o
    // intervalo é suspenso com o app em segundo plano e a tela
    // voltava com o retrato da abertura por horas. Voltou pra
    // tela (aba visível ou janela em foco) → relógio e dados
    // atualizam na hora.
    const aoVoltarVisivel = () => {
      if (document.visibilityState !== "visible") return;
      setAgora(Date.now());
      void carregar();
    };
    const aoFocar = () => {
      setAgora(Date.now());
      void carregar();
    };
    document.addEventListener("visibilitychange", aoVoltarVisivel);
    window.addEventListener("focus", aoFocar);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", aoVoltarVisivel);
      window.removeEventListener("focus", aoFocar);
    };
  }, [carregar]);

  // Relógio das contagens regressivas.
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const salvarEstado = useCallback(
    async (patch: Partial<EstadoPainel>) => {
      const proximo = { ...estadoRef.current, ...patch };
      setEstado(proximo);
      estadoRef.current = proximo;
      try {
        const r = await authFetch("/api/monitoramento/painel/estado", {
          method: "POST",
          body: JSON.stringify(patch),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
        return true;
      } catch (e: any) {
        setAviso(`Não consegui salvar: ${e?.message || "erro"}`);
        return false;
      }
    },
    []
  );

  const mapaStatus = useMemo(
    () => montarMapaStatus(empreendimentosAoVivo),
    [empreendimentosAoVivo]
  );

  // Resolução do mapa de UM lote (reconciliação 23/12/2026): a
  // marcação nomeia o empreendimento pela fala do grupo ("PAES
  // DE CARVALHO"), mas o recorte atual do cadastro pode ter o
  // nome estendido ("PAES DE CARVALHO 2ª ETAPA") — e os lotes de
  // hoje só existem NELE (na 1ª etapa, encerrada, eles nem
  // constam). Se a chave não está no mapa do nome exato, procura
  // num mapa "filho" (o nome dele começa com o nome da marcação)
  // que contenha a chave. Sem isso, TODO cruzamento com o
  // cadastro (confirmação, aguardando, ciclo da reserva,
  // divergência) lia o mapa errado e devolvia "sem-mapa" pra
  // lote que tem status de verdade.
  const infoDoLote = useCallback(
    (emp: string, quadra: string, lote: string) => {
      const chave = chaveLote(quadra, lote);
      const base = normTexto(emp);
      const direto = mapaStatus.get(base)?.get(chave);
      if (direto) return direto;
      for (const [nome, mapa] of mapaStatus) {
        if (nome !== base && nome.startsWith(`${base} `)) {
          const info = mapa.get(chave);
          if (info) return info;
        }
      }
      return undefined;
    },
    [mapaStatus]
  );

  const statusDe = useCallback(
    (m: { empreendimento: string; quadra: string; lote }): StatusLote => {
      return (
        infoDoLote(m.empreendimento, m.quadra, m.lote)?.status || "sem-mapa"
      );
    },
    [infoDoLote]
  );

  // JANELA VIVA (auditoria 24/12/2026): o tick `agora` (30s)
  // entra nas dependências e é injetado nos limites — o fim do
  // período "hoje" é sempre AGORA, nunca a hora da abertura.
  const limites = useMemo(
    () => limitesPeriodo(periodo, periodoDe, periodoAte, agora),
    [periodo, periodoDe, periodoAte, agora]
  );
  const noPeriodo = useCallback(
    (iso: string) => {
      const t = new Date(iso).getTime();
      return t >= limites.inicio && t <= limites.fim;
    },
    [limites]
  );

  const marcacoesPeriodo = useMemo(
    () => marcacoes.filter((m) => noPeriodo(m.dataHora)),
    [marcacoes, noPeriodo]
  );

  // ── Totais do topo (cadastro oficial) ──────────────────────
  const totais = useMemo(() => {
    let lotes = 0,
      vendidos = 0,
      reservados = 0,
      disponiveis = 0;
    for (const porChave of mapaStatus.values()) {
      for (const v of porChave.values()) {
        lotes++;
        if (v.status === "vendido") vendidos++;
        else if (v.status === "reservado") reservados++;
        else disponiveis++;
      }
    }
    return { lotes, vendidos, reservados, disponiveis };
  }, [mapaStatus]);

  // ── Duplicidades computadas ────────────────────────────────
  const duplicidades = useMemo<Duplicidade[]>(() => {
    const vendas = marcacoes.filter((m) => m.tipo === "venda");
    const porLote = new Map<string, MarcacaoPainel[]>();
    for (const m of vendas) {
      const k = `${normTexto(m.empreendimento)}|${chaveLote(m.quadra, m.lote)}`;
      const arr = porLote.get(k) || [];
      arr.push(m);
      porLote.set(k, arr);
    }
    const saida: Duplicidade[] = [];
    for (const lista of porLote.values()) {
      const ordenadas = [...lista].sort(
        (a, b) =>
          new Date(a.dataHora).getTime() - new Date(b.dataHora).getTime()
      );
      const primeira = ordenadas[0];
      // Mesmo corretor repetindo (mesmo em 2 grupos) = UMA
      // marcação: fica a primeira, anota os grupos.
      const porCorretor = new Map<string, MarcacaoPainel[]>();
      for (const m of ordenadas) {
        const c = normTexto(m.corretorNome);
        const arr = porCorretor.get(c) || [];
        arr.push(m);
        porCorretor.set(c, arr);
      }
      const lados: LadoDup[] = [...porCorretor.values()].map((arr) => {
        const p = arr[0];
        const grupos = [...new Set(arr.map((x) => x.grupoNome))];
        return {
          corretorNome: p.corretorNome,
          dataHora: p.dataHora,
          grupoNome:
            grupos.length > 1 ? grupos.join(" + ") : p.grupoNome,
          grupoJid: p.grupoJid,
          mensagemId: p.mensagemId,
          texto: p.texto,
        };
      });
      if (lados.length >= 2) {
        const dif =
          (new Date(lados[1].dataHora).getTime() -
            new Date(lados[0].dataHora).getTime()) /
          60000;
        saida.push({
          id: `dup|${normTexto(primeira.empreendimento)}|${chaveLote(primeira.quadra, primeira.lote)}|${lados.map((l) => normTexto(l.corretorNome)).sort().join("+")}`,
          tipo: "dois_corretores",
          empreendimento: primeira.empreendimento,
          quadra: primeira.quadra,
          lote: primeira.lote,
          lados,
          diferencaMin: Math.max(0, Math.round(dif)),
        });
        continue;
      }
      // Segundo tipo: o lote JÁ estava vendido no mapa oficial
      // (data da venda no cadastro anterior à marcação).
      const info = infoDoLote(
        primeira.empreendimento,
        primeira.quadra,
        primeira.lote
      );
      if (
        info?.status === "vendido" &&
        info.dataVenda &&
        new Date(info.dataVenda).getTime() <
          new Date(primeira.dataHora).getTime()
      ) {
        saida.push({
          id: `mapa|${normTexto(primeira.empreendimento)}|${chaveLote(primeira.quadra, primeira.lote)}|${normTexto(primeira.corretorNome)}`,
          tipo: "ja_vendido_no_mapa",
          empreendimento: primeira.empreendimento,
          quadra: primeira.quadra,
          lote: primeira.lote,
          lados,
        });
      }
    }
    return saida.sort((a, b) =>
      (b.lados[0]?.dataHora || "").localeCompare(a.lados[0]?.dataHora || "")
    );
  }, [marcacoes, infoDoLote]);

  const dupEstado = (d: Duplicidade) =>
    estado.duplicidades[d.id]?.status || "pendente";
  const dupsPendentes = duplicidades.filter(
    (d) => dupEstado(d) === "pendente" || dupEstado(d) === "aguardando"
  );

  // ── Reservas ───────────────────────────────────────────────
  interface ReservaAtiva {
    chave: string;
    empreendimento: string;
    quadra: string;
    lote: string;
    corretorNome: string;
    criadaEm: string;
    expiraEm: number;
    origem: "grupo" | "manual";
    manualId?: string;
    /** Tipo da marcação de origem (grupo): "venda" ou "marcacao".
     *  As duas entram AMARELAS e correm no mesmo relógio — é o
     *  estado "aguardando_confirmacao" de mon_marcacoes. */
    tipoOrigem?: "venda" | "marcacao";
  }
  /** ReservaAtiva + o estado do ciclo de vida (regra 23/12/2026). */
  interface ReservaCiclo extends ReservaAtiva {
    estadoCiclo: EstadoReservaCiclo;
  }
  const reservasCiclo = useMemo<ReservaCiclo[]>(() => {
    const liberadosSet = new Set(
      estado.liberados.map(
        (l) =>
          `${normTexto(l.empreendimento)}|${chaveLote(l.quadra, l.lote)}|${new Date(l.quando).getTime()}`
      )
    );
    const liberadoDepois = (emp: string, q: string, l: string, desde: number) =>
      estado.liberados.some(
        (x) =>
          normTexto(x.empreendimento) === normTexto(emp) &&
          chaveLote(x.quadra, x.lote) === chaveLote(q, l) &&
          new Date(x.quando).getTime() >= desde
      );
    void liberadosSet;
    const porChave = new Map<string, ReservaAtiva>();
    const empurrar = (r: ReservaAtiva) => {
      const k = `${normTexto(r.empreendimento)}|${chaveLote(r.quadra, r.lote)}`;
      const atual = porChave.get(k);
      if (!atual || new Date(r.criadaEm) < new Date(atual.criadaEm)) {
        porChave.set(k, r);
      }
    };
    // TODA marcação do grupo entra no ciclo (reconciliação
    // 23/12/2026): a de VENDA também nasce amarela e fica
    // "aguardando confirmação" até o mapa de dia posterior
    // confirmar — é o estado aguardando_confirmacao de
    // mon_marcacoes. Antes só o tipo "marcacao" entrava e a
    // seção mostrava UMA reserva, escondendo as vendas de hoje
    // que estão correndo no relógio.
    for (const m of marcacoes) {
      const criada = new Date(m.dataHora).getTime();
      empurrar({
        chave: `${normTexto(m.empreendimento)}|${chaveLote(m.quadra, m.lote)}`,
        empreendimento: m.empreendimento,
        quadra: m.quadra,
        lote: m.lote,
        corretorNome: m.corretorNome,
        criadaEm: m.dataHora,
        expiraEm: criada + estado.config.prazoReservaHoras * 3600000,
        origem: "grupo",
        tipoOrigem: m.tipo,
      });
    }
    for (const r of estado.reservas) {
      const criada = new Date(r.criadaEm).getTime();
      empurrar({
        chave: `${normTexto(r.empreendimento)}|${chaveLote(r.quadra, r.lote)}`,
        empreendimento: r.empreendimento,
        quadra: r.quadra,
        lote: r.lote,
        corretorNome: r.corretorNome,
        criadaEm: r.criadaEm,
        expiraEm: criada + r.prazoHoras * 3600000,
        origem: "manual",
        manualId: r.id,
      });
    }
    // Ciclo de vida da reserva (regra do Rafael, 23/12/2026 16:20):
    // cada reserva é classificada cruzando o mapa oficial atual, a
    // chegada do mapa vigente do empreendimento e o relógio dela
    // (criadaEm → expiraEm pela duração configurada). Confirmada e
    // liberada saem das "correndo"; em negociação e vencida (sem
    // mapa novo) continuam segurando o lote.
    return [...porChave.values()].map((r) => {
      const criadaMs = new Date(r.criadaEm).getTime();
      const status = infoDoLote(r.empreendimento, r.quadra, r.lote)?.status;
      // "Venda depois" só confirma quem era RESERVA (tipo
      // marcacao): a marcação de venda não se autoconfirma — ela
      // confirma pelo mapa, no caminho de cima.
      const vendaDepois =
        r.tipoOrigem === "venda"
          ? false
          : marcacoes.some(
              (m) =>
                m.tipo === "venda" &&
                normTexto(m.empreendimento) === normTexto(r.empreendimento) &&
                chaveLote(m.quadra, m.lote) === chaveLote(r.quadra, r.lote) &&
                new Date(m.dataHora).getTime() >= criadaMs
            );
      const mapaIso = mapasVigentes[normTexto(r.empreendimento)];
      const mapaMs = mapaIso ? new Date(mapaIso).getTime() : NaN;
      const estadoCiclo = classificarReservaCiclo({
        criadaEmMs: criadaMs,
        expiraEmMs: r.expiraEm,
        agoraMs: agora,
        statusMapa: status ?? null,
        ultimoMapaEmMs: Number.isNaN(mapaMs) ? null : mapaMs,
        liberadaManualmente: liberadoDepois(
          r.empreendimento,
          r.quadra,
          r.lote,
          criadaMs
        ),
        vendaDepois,
      });
      return { ...r, estadoCiclo };
    });
  }, [marcacoes, estado.reservas, estado.liberados, estado.config.prazoReservaHoras, infoDoLote, mapasVigentes, agora]);

  // Só as correndo (ativa · em negociação · vencida a confirmar),
  // na ordem de vencimento — é a lista que os alertas, a checagem
  // de duplicada da reserva manual e o Agente consomem.
  const reservas = useMemo<ReservaCiclo[]>(
    () =>
      reservasCiclo
        .filter((r) => reservaCorrendo(r.estadoCiclo))
        .sort((a, b) => a.expiraEm - b.expiraEm),
    [reservasCiclo]
  );

  // Chaves (empreendimento|quadra|lote) com reserva EM NEGOCIAÇÃO —
  // a lista de marcações usa pra trocar o chip "reserva" pelo "?".
  const chavesEmNegociacao = useMemo(
    () =>
      new Set(
        reservasCiclo
          .filter((r) => r.estadoCiclo === "em_negociacao")
          .map((r) => r.chave)
      ),
    [reservasCiclo]
  );

  // ── Seção Reservas: "quantas reservas cada pessoa tem" + a lista
  // em ORDEM DE COLOCAÇÃO (cronológica pela marcação), com as
  // encerradas recentes (liberada/confirmada, até 20) no mesmo
  // fluxo cronológico.
  const contagemReservas = useMemo(
    () =>
      contarReservasPorCorretor(
        reservasCiclo.map((r) => ({
          corretorNome: r.corretorNome,
          estado: r.estadoCiclo,
        }))
      ).filter((c) => c.correndo > 0),
    [reservasCiclo]
  );
  const listaReservas = useMemo<ReservaCiclo[]>(() => {
    const correndo = reservasCiclo.filter((r) =>
      reservaCorrendo(r.estadoCiclo)
    );
    const encerradas = reservasCiclo
      .filter((r) => !reservaCorrendo(r.estadoCiclo))
      .sort(
        (a, b) =>
          new Date(b.criadaEm).getTime() - new Date(a.criadaEm).getTime()
      )
      .slice(0, 20);
    return ordenarPorColocacao([...correndo, ...encerradas]);
  }, [reservasCiclo]);

  // ── Listas por empreendimento (rodada 23/12/2026): vendidos
  // e reservados LOTE A LOTE (quadra/lote, corretor, hora), pra
  // seção Empreendimentos — não é total por grupo.
  const listasPorEmp = useMemo(() => {
    const mapa = new Map<
      string,
      ReturnType<typeof montarListasPorEmpreendimento>[number]
    >();
    for (const l of montarListasPorEmpreendimento(
      marcacoesPeriodo,
      reservasCiclo
    )) {
      mapa.set(l.empreendimento, l);
    }
    return mapa;
  }, [marcacoesPeriodo, reservasCiclo]);

  // Revisão gravada (mon_alertas): as mensagens que o motor
  // separou e que aguardam a classificação do Rafael.
  const revisaoBanco = useMemo(
    () => alertasBanco.filter((a) => a.tipo === "revisao"),
    [alertasBanco]
  );

  // ── AGENTE (Fase 1, 23/12/2026): dados dos 3 blocos enxutos ──
  // Grupos monitorados = SÓ a seleção liberada (regra 1 do
  // agente.ts). Última atualização e "lendo agora" saem da
  // marcação mais recente gravada — sem marcação, a tela diz que
  // não há, sem inventar.
  const gruposAgente = useMemo(
    () => gruposMonitoradosDoAgente(selecao, gruposSel, marcacoes),
    [selecao, gruposSel, marcacoes]
  );
  const marcacaoMaisRecente = useMemo(() => {
    let melhor: MarcacaoPainel | null = null;
    for (const m of marcacoes) {
      if (!melhor || (m.dataHora || "") > (melhor.dataHora || "")) melhor = m;
    }
    return melhor;
  }, [marcacoes]);
  const alertasAgente = useMemo(
    () =>
      montarAlertasAgente({
        duplicidades,
        statusDup: dupEstado,
        // O Agente recebe o estado do ciclo junto: liberada e
        // confirmada não alertam; em negociação só alerta na
        // janela de aviso; vencida (sem mapa novo) mantém o alerta.
        reservas: reservas.map((r) => ({ ...r, estado: r.estadoCiclo })),
        agoraMs: agora,
        avisoReservaMin: estado.config.avisoReservaMin,
      }),
    // dupEstado lê estado.duplicidades — entra nas dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [duplicidades, estado.duplicidades, reservas, agora, estado.config.avisoReservaMin]
  );

  // ── Classificação ──────────────────────────────────────────
  // EXCEÇÃO do Rafael (23/12/2026, ~16:39): a confirmação pelo mapa
  // só vale a partir da atualização do dia SEGUINTE ao da marcação.
  // Venda marcada hoje com o lote vermelho no mapa de hoje ainda
  // NÃO conta como confirmada — só quando a versão vigente do mapa
  // for de dia posterior ao da marcação (sem versão datada, vale o
  // retrato como sempre).
  const confirmada = useCallback(
    (m: MarcacaoPainel) => {
      if (m.tipo !== "venda" || statusDe(m) !== "vendido") return false;
      const mapaIso = mapasVigentes[normTexto(m.empreendimento)];
      if (!mapaIso) return true;
      const mapaMs = new Date(mapaIso).getTime();
      if (Number.isNaN(mapaMs)) return true;
      return mapaDeDiaPosteriorMs(new Date(m.dataHora).getTime(), mapaMs);
    },
    [statusDe, mapasVigentes]
  );
  const corretores = useMemo(() => {
    const nomes = new Set<string>();
    for (const m of marcacoes) if (m.corretorNome) nomes.add(m.corretorNome);
    for (const r of estado.reservas) if (r.corretorNome) nomes.add(r.corretorNome);
    return [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [marcacoes, estado.reservas]);
  const empreendimentosPainel = useMemo(() => {
    const nomes = new Set<string>();
    for (const m of marcacoes) if (m.empreendimento) nomes.add(m.empreendimento);
    for (const v of Object.values(selecao.vinculos))
      if (v && v !== "__MULTI__") nomes.add(v);
    return [...nomes].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [marcacoes, selecao.vinculos]);

  const linhasClassificacao = useMemo(() => {
    const base =
      abaClassif === "GERAL"
        ? marcacoes
        : marcacoes.filter((m) => m.empreendimento === abaClassif);
    const porCorretor = new Map<string, MarcacaoPainel[]>();
    for (const m of base) {
      const arr = porCorretor.get(m.corretorNome) || [];
      arr.push(m);
      porCorretor.set(m.corretorNome, arr);
    }
    // Janelas móveis pelo tick `agora` (auditoria 24/12/2026):
    // Date.now() solto aqui dentro congelava os cortes na
    // montagem, igual ao fim do período.
    const corte = (dias: number) => agora - dias * 86400000;
    return [...porCorretor.entries()]
      .map(([nome, lista]) => {
        const conf = lista.filter(confirmada);
        return {
          nome,
          hoje: conf.filter(
            (m) => new Date(m.dataHora).getTime() >= corte(1)
          ).length,
          sete: conf.filter(
            (m) => new Date(m.dataHora).getTime() >= corte(7)
          ).length,
          trinta: conf.filter(
            (m) => new Date(m.dataHora).getTime() >= corte(30)
          ).length,
          // AGUARDANDO PELO CICLO (auditoria 24/12/2026): conta
          // quem segue no ciclo da reserva — estado gravado não
          // encerrado (mon_marcacoes) — e cujo lote o mapa atual
          // ainda não mostra vendido. A chave da marcação já vem
          // traduzida do servidor pra numeração impressa, então
          // o statusDe lê o lote CERTO (antes, pras quadras
          // renumeradas do Paes, ele lia o status de OUTRO lote
          // e o ranking divergia da reconciliação das mon_*).
          aguardando: lista.filter(
            (m) =>
              m.tipo === "venda" &&
              !estadoCicloTerminal(m.estadoCiclo) &&
              statusDe(m) !== "vendido"
          ).length,
          lista,
        };
      })
      .sort((a, b) => b.hoje - a.hoje || b.sete - a.sete);
  }, [marcacoes, abaClassif, confirmada, statusDe, agora]);

  // ── Ações ──────────────────────────────────────────────────
  const abrirNoGrupo = (jid: string, mensagemId?: string) => {
    try {
      sessionStorage.setItem(
        "rumo_wa_abrir",
        JSON.stringify({ jid, ...(mensagemId ? { mensagemId } : {}) })
      );
    } catch {
      /* sem storage */
    }
    onAbrirWhatsapp?.();
  };

  const alertarCorretor = useCallback(
    async (corretorNome: string, texto: string): Promise<boolean> => {
      try {
        const r = await authFetch("/api/monitoramento/alertar-corretor", {
          method: "POST",
          body: JSON.stringify({ corretorNome, texto }),
        });
        const j = await r.json().catch(() => ({}));
        return !!(r.ok && j?.ok && j?.enviado);
      } catch {
        return false;
      }
    },
    []
  );

  // Alerta do corretor — duplicidade com o nome dele e reserva
  // dele vencendo. Roda no carregamento e a cada ciclo; cada
  // evento alerta UMA vez (estado.alertados).
  useEffect(() => {
    if (!isAdmin || carregando) return;
    const pendentes: Array<{ chave: string; corretor: string; texto: string }> =
      [];
    for (const d of duplicidades) {
      const st = estado.duplicidades[d.id]?.status || "pendente";
      if (st !== "pendente") continue;
      if (estado.alertados.includes(d.id)) continue;
      for (const lado of d.lados) {
        if (!estado.alertaCorretor[normNomeServidor(lado.corretorNome)]) continue;
        pendentes.push({
          chave: d.id,
          corretor: lado.corretorNome,
          texto:
            `⚠️ Duplicidade no Monitoramento: o lote Q${d.quadra} L${d.lote} ` +
            `(${d.empreendimento}) foi marcado por você e por outro corretor. ` +
            `Confira com o Rafael pra resolver.`,
        });
      }
    }
    for (const r of reservas) {
      const chave = `reserva:${r.chave}:${r.criadaEm}`;
      if (estado.alertados.includes(chave)) continue;
      const falta = r.expiraEm - Date.now();
      if (falta <= 0 || falta > estado.config.avisoReservaMin * 60000)
        continue;
      if (!estado.alertaCorretor[normNomeServidor(r.corretorNome)]) continue;
      pendentes.push({
        chave,
        corretor: r.corretorNome,
        texto:
          `⏰ Sua reserva do lote Q${r.quadra} L${r.lote} (${r.empreendimento}) ` +
          `vence em ${fmtDuracao(falta)}. Confirme a venda ou a reserva cai pra confirmação.`,
      });
    }
    if (pendentes.length === 0) return;
    void (async () => {
      const novos = [...estadoRef.current.alertados];
      for (const p of pendentes) {
        await alertarCorretor(p.corretor, p.texto);
        if (!novos.includes(p.chave)) novos.push(p.chave);
      }
      void salvarEstado({ alertados: novos });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duplicidades, reservas, carregando, isAdmin]);

  const mudarEstadoDup = async (d: Duplicidade, novo: string) => {
    const duplicidadesNovo = {
      ...estadoRef.current.duplicidades,
      [d.id]: {
        status: novo,
        por: eu.nome || "admin",
        quando: new Date().toISOString(),
      },
    };
    const patch: Partial<EstadoPainel> = { duplicidades: duplicidadesNovo };
    if (novo === "cancelado") {
      patch.liberados = [
        ...estadoRef.current.liberados,
        {
          id: `lib-${Date.now()}`,
          empreendimento: d.empreendimento,
          quadra: d.quadra,
          lote: d.lote,
          motivo: "Duplicidade cancelada — lote liberado",
          quando: new Date().toISOString(),
          por: eu.nome || "admin",
        },
      ];
    }
    await salvarEstado(patch);
  };

  const liberarReserva = async (r: ReservaAtiva, motivo: string) => {
    const patch: Partial<EstadoPainel> = {
      liberados: [
        ...estadoRef.current.liberados,
        {
          id: `lib-${Date.now()}`,
          empreendimento: r.empreendimento,
          quadra: r.quadra,
          lote: r.lote,
          motivo,
          quando: new Date().toISOString(),
          por: eu.nome || "admin",
        },
      ],
    };
    if (r.origem === "manual" && r.manualId) {
      patch.reservas = estadoRef.current.reservas.filter(
        (x) => x.id !== r.manualId
      );
    }
    const ok = await salvarEstado(patch);
    if (ok) {
      // Alerta "lote liberou" pros corretores do empreendimento
      // com o alerta ligado.
      const interessados = new Set<string>();
      for (const m of marcacoes)
        if (m.empreendimento === r.empreendimento && m.corretorNome)
          interessados.add(m.corretorNome);
      for (const nome of interessados) {
        if (!estadoRef.current.alertaCorretor[normNomeServidor(nome)]) continue;
        void alertarCorretor(
          nome,
          `🟢 Lote livre no ${r.empreendimento}: Q${r.quadra} L${r.lote} liberou (${motivo}).`
        );
      }
    }
  };

  const criarReservaManual = async () => {
    const { empreendimento, quadra, lote, corretorNome } = novaReserva;
    if (!empreendimento || !quadra.trim() || !lote.trim() || !corretorNome)
      return;
    const status = mapaStatus
      .get(normTexto(empreendimento))
      ?.get(chaveLote(quadra, lote))?.status;
    if (status === "vendido" || status === "reservado") {
      setAviso(
        `Esse lote já está ${status === "vendido" ? "vendido" : "reservado"} no cadastro — não dá pra reservar.`
      );
      return;
    }
    if (
      reservas.some(
        (r) =>
          normTexto(r.empreendimento) === normTexto(empreendimento) &&
          chaveLote(r.quadra, r.lote) === chaveLote(quadra, lote)
      )
    ) {
      setAviso("Esse lote já tem uma reserva correndo.");
      return;
    }
    await salvarEstado({
      reservas: [
        ...estadoRef.current.reservas,
        {
          id: `res-${Date.now()}`,
          empreendimento,
          quadra: quadra.trim(),
          lote: lote.trim(),
          corretorNome,
          criadaEm: new Date().toISOString(),
          prazoHoras: estadoRef.current.config.prazoReservaHoras,
        },
      ],
    });
    setNovaReserva({ empreendimento: "", quadra: "", lote: "", corretorNome: "" });
  };

  // ── Render helpers ─────────────────────────────────────────
  const irPara = (chave: string) =>
    secoesRef.current[chave]?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });

  // Alerta de conexão caída (e qualquer atalho pra ajuste): leva
  // o admin pra aba Configuração e rola até a carta de Conexão.
  const abrirConfiguracao = useCallback(() => {
    setAbaPainel("configuracao");
    setTimeout(() => {
      document
        .getElementById("mon-conexao")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }, []);

  const chipStatusMarcacao = (m: MarcacaoPainel) => {
    if (
      m.tipo === "marcacao" &&
      chavesEmNegociacao.has(
        `${normTexto(m.empreendimento)}|${chaveLote(m.quadra, m.lote)}`
      )
    )
      return (
        <span
          className="rounded-full bg-amber-200 text-amber-900 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap"
          title={ROTULO_EM_NEGOCIACAO_RESERVA}
        >
          ? em negociação
        </span>
      );
    if (m.tipo === "marcacao")
      return (
        <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap">
          reserva
        </span>
      );
    if (confirmada(m))
      return (
        <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap">
          confirmado no mapa
        </span>
      );
    return (
      <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap">
        aguardando mapa
      </span>
    );
  };

  const linhaMarcacao = (m: MarcacaoPainel) => (
    <button
      key={m.id}
      type="button"
      onClick={() => abrirNoGrupo(m.grupoJid, m.mensagemId)}
      className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-slate-50 border-t border-slate-100 first:border-t-0"
    >
      <span className="text-[11px] font-semibold text-slate-400 w-14 shrink-0">
        {fmtHora(m.dataHora)}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[12.5px] font-semibold text-slate-800 truncate">
          {m.corretorNome}
          <span className="font-normal text-slate-500">
            {" "}
            · Q{m.quadra} L{m.lote}
          </span>
        </span>
        <span className="block text-[12px] text-slate-500 italic truncate">
          “{m.texto}”
        </span>
      </span>
      {chipStatusMarcacao(m)}
      <ChevronRight size={15} className="text-slate-300 shrink-0" />
    </button>
  );

  const rotuloSemNome = (jid: string) =>
    `Grupo sem nome · final ${jid.replace(/\D/g, "").slice(-4)}`;
  const infoGrupoPorJid = useMemo(() => {
    const m = new Map<string, { nome: string; fotoUrl?: string }>();
    for (const g of gruposSel)
      m.set(g.jid, { nome: g.nome, fotoUrl: g.fotoUrl });
    return m;
  }, [gruposSel]);
  const nomeDoGrupo = (jid: string) =>
    infoGrupoPorJid.get(jid)?.nome ||
    marcacoes.find((m) => m.grupoJid === jid)?.grupoNome ||
    rotuloSemNome(jid);
  const gruposDoEmpreendimento = (emp: string) =>
    gruposSel.length > 0
      ? gruposSel
          .filter((g) => g.vinculo === emp)
          .map((g): [string, string] => [g.jid, g.vinculo])
      : Object.entries(selecao.vinculos).filter(([, v]) => v === emp);
  const gruposMulti =
    gruposSel.length > 0
      ? gruposSel
          .filter((g) => g.vinculo === "__MULTI__" || !g.vinculo)
          .map((g): [string, string] => [g.jid, g.vinculo])
      : Object.entries(selecao.vinculos).filter(
          ([, v]) => v === "__MULTI__"
        );
  const jidsVinculados = new Set(Object.keys(selecao.vinculos));
  const gruposOrfaos = useMemo(() => {
    const vistos = new Map<string, string>();
    for (const m of marcacoes)
      if (!jidsVinculados.has(m.grupoJid) && m.grupoJid)
        vistos.set(m.grupoJid, m.grupoNome);
    return [...vistos.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marcacoes, selecao.vinculos]);

  const blocoGrupo = (
    chaveBloco: string,
    jid: string,
    nomeGrupo: string,
    filtro: (m: MarcacaoPainel) => boolean,
    fotoUrl?: string
  ) => {
    const lista = marcacoesPeriodo
      .filter((m) => m.grupoJid === jid && filtro(m))
      .sort((a, b) => b.dataHora.localeCompare(a.dataHora));
    const chave = `${chaveBloco}|${jid}`;
    const aberto = grupoAberto === chave;
    const confirmados = lista.filter(confirmada).length;
    return (
      <div key={chave} className="border-t border-slate-100 first:border-t-0">
        <button
          type="button"
          onClick={() => setGrupoAberto(aberto ? null : chave)}
          className="w-full flex items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50"
        >
          {fotoUrl ? (
            <img
              src={fotoUrl}
              alt=""
              className="w-7 h-7 rounded-full object-cover shrink-0"
            />
          ) : (
            <Users size={15} className="text-emerald-700 shrink-0" />
          )}
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] font-semibold text-slate-800 truncate">
              {nomeGrupo || rotuloSemNome(jid)}
            </span>
            <span className="block text-[11.5px] text-slate-500">
              {lista.length} marcaç{lista.length === 1 ? "ão" : "ões"} no
              período
              {confirmados > 0 ? ` · ${confirmados} confirmada(s)` : ""}
              {lista[0]
                ? ` · última ${fmtHora(lista[0].dataHora)}`
                : ""}
            </span>
          </span>
          <ChevronRight
            size={16}
            className={`text-slate-300 shrink-0 transition-transform ${aberto ? "rotate-90" : ""}`}
          />
        </button>
        {aberto &&
          (lista.length === 0 ? (
            <p className="px-3 pb-3 text-[12px] text-slate-400">
              Nenhuma marcação deste grupo no período.
            </p>
          ) : (
            <div>{lista.map(linhaMarcacao)}</div>
          ))}
      </div>
    );
  };

  const nomesAoVivo = empreendimentosAoVivo.map((e) => e.nome);
  const opcoesEmpreendimento = [
    ...new Set([...empreendimentosPainel, ...nomesAoVivo]),
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const vendidosPeriodo = marcacoesPeriodo
    .filter(confirmada)
    .sort((a, b) => b.dataHora.localeCompare(a.dataHora));
  const liberadosPeriodo = estado.liberados
    .filter((l) => noPeriodo(l.quando))
    .sort((a, b) => b.quando.localeCompare(a.quando));
  // Marcações de venda do período AINDA aguardando o mapa: é o
  // que explica um "nada confirmado" verdadeiro pela regra (o
  // mapa do mesmo dia não confirma) — a seção diz isso em vez de
  // um zero seco (reconciliação 23/12/2026).
  const aguardandoPeriodo = marcacoesPeriodo.filter(
    (m) => m.tipo === "venda" && !confirmada(m)
  ).length;

  // DUAS ABAS: a principal mostra INFORMAÇÃO; a Configuração
  // (só admin) mostra AJUSTES. Usuário comum: sempre a principal.
  const naPrincipal = !isAdmin || abaPainel === "painel";
  const naConfig = isAdmin && abaPainel === "configuracao";

  return (
    <div className="space-y-4">
      {/* ── Cabeçalho + período ─────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[180px]">
          <h2 className="text-[17px] font-bold text-slate-900">
            Monitoramento
          </h2>
          <p className="text-[12px] text-slate-500">
            {selecao.configurada
              ? `${Object.keys(selecao.vinculos).length} grupo(s) ligado(s) ao robô dos mapas`
              : "Nenhum grupo ligado ao robô ainda — ative na aba Configuração."}
          </p>
          {ultimaAtualizacao !== null && (
            <p className="text-[11px] text-slate-400">
              Atualizado às{" "}
              {new Date(ultimaAtualizacao).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
        </div>
        {onAbrirWhatsapp && (
          <button
            type="button"
            onClick={onAbrirWhatsapp}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1a3009] text-white px-3.5 py-2 text-[12.5px] font-semibold"
          >
            <MessageCircle size={14} /> Abrir WhatsApp
          </button>
        )}
      </div>
      {/* ── DUAS ABAS (só admin): Painel × Configuração ──── */}
      {isAdmin && (
        <div
          className="flex gap-1.5"
          role="tablist"
          aria-label="Seções do Monitoramento"
        >
          {(
            [
              { id: "painel", rotulo: "Painel" },
              { id: "configuracao", rotulo: "Configuração" },
            ] as const
          ).map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={abaPainel === a.id}
              onClick={() => setAbaPainel(a.id)}
              className={`rounded-full px-4 py-2 text-[13px] font-bold border ${
                abaPainel === a.id
                  ? "bg-[#1a3009] text-white border-[#1a3009]"
                  : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      )}
      {naPrincipal && (
      <div className="flex flex-wrap items-center gap-1.5">
        {ROTULOS_PERIODO.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPeriodo(p.id)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold border ${
              periodo === p.id
                ? "bg-[#1a3009] text-white border-[#1a3009]"
                : "bg-white text-slate-600 border-slate-200"
            }`}
          >
            {p.rotulo}
          </button>
        ))}
        {periodo === "personalizado" && (
          <span className="inline-flex items-center gap-1.5 ml-1">
            <input
              type="date"
              value={periodoDe}
              onChange={(e) => setPeriodoDe(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-1 text-[12px]"
            />
            <span className="text-slate-400 text-[12px]">até</span>
            <input
              type="date"
              value={periodoAte}
              onChange={(e) => setPeriodoAte(e.target.value)}
              className="rounded-md border border-slate-200 px-2 py-1 text-[12px]"
            />
          </span>
        )}
      </div>
      )}
      {erro && (
        <p className="rounded-lg bg-red-50 border border-red-200 text-red-700 text-[12.5px] px-3 py-2">
          {erro}
        </p>
      )}
      {aviso && (
        <p className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[12.5px] px-3 py-2 flex items-center justify-between gap-2">
          <span>{aviso}</span>
          <button
            type="button"
            onClick={() => setAviso("")}
            className="font-bold"
          >
            ×
          </button>
        </p>
      )}

{naPrincipal && (
        <>
      {/* ── Agente: Alertas pra decidir (a linha de status do
          agente saiu daqui pra Configuração — micro-correção
          23/12/2026) ── */}
      <BlocoAgente
        isAdmin={isAdmin}
        alertasBase={alertasAgente}
        onIrPara={irPara}
        onAbrirConfiguracao={abrirConfiguracao}
      />

      {/* ── Números do topo (clicáveis) — o RESUMO do bloco 3 ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          {
            rotulo: "Marcações no período",
            valor: marcacoesPeriodo.length,
            ir: "empreendimentos",
            icone: <Flag size={15} />,
          },
          {
            rotulo: "Vendidos confirmados",
            valor: totais.vendidos,
            ir: "vendidos",
            icone: <CheckCircle2 size={15} />,
          },
          {
            rotulo: "Reservados no mapa",
            valor: totais.reservados,
            ir: "reservas",
            icone: <Clock size={15} />,
          },
          {
            rotulo: "Alertas abertos",
            valor: dupsPendentes.length + revisaoBanco.length,
            ir: "duplicidades",
            icone: <AlertTriangle size={15} />,
            alerta: dupsPendentes.length + revisaoBanco.length > 0,
          },
        ].map((c) => (
          <button
            key={c.rotulo}
            type="button"
            onClick={() => irPara(c.ir)}
            className="bg-white rounded-xl border border-slate-200 p-3 text-left shadow-sm hover:border-emerald-300"
          >
            <span
              className={`flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide ${c.alerta ? "text-red-600" : "text-slate-400"}`}
            >
              {c.icone} {c.rotulo}
            </span>
            <span className="block text-[24px] font-extrabold text-slate-900 leading-tight">
              {carregando ? "…" : c.valor}
            </span>
          </button>
        ))}
      </div>

      {/* ── 3 · Classificação ───────────────────────────── */}
      <section
        ref={(el) => {
          secoesRef.current.classificacao = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <Trophy size={14} /> Classificação — vendas confirmadas no
          mapa
        </h3>
        <div className="flex gap-1.5 px-3.5 pb-2 overflow-x-auto">
          {["GERAL", ...empreendimentosPainel].map((aba) => (
            <button
              key={aba}
              type="button"
              onClick={() => setAbaClassif(aba)}
              className={`rounded-full px-3 py-1 text-[12px] font-semibold whitespace-nowrap border ${
                abaClassif === aba
                  ? "bg-[#1a3009] text-white border-[#1a3009]"
                  : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              {aba === "GERAL" ? "Geral" : aba}
            </button>
          ))}
        </div>
        <p className="px-3.5 pb-2 text-[11.5px] text-slate-400">
          Só conta quando o mapa oficial mostra o lote em vermelho.
          Marcação sem mapa novo em até 4h não penaliza — fica em
          “aguardando mapa”.
        </p>
        {linhasClassificacao.length === 0 ? (
          <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
            Nenhuma marcação registrada ainda.
          </p>
        ) : (
          linhasClassificacao.map((l, idx) => (
            <div
              key={l.nome}
              className="border-t border-slate-100 first:border-t-0"
            >
              <button
                type="button"
                onClick={() =>
                  setCorretorAberto(
                    corretorAberto === `${abaClassif}|${l.nome}`
                      ? null
                      : `${abaClassif}|${l.nome}`
                  )
                }
                className="w-full flex items-center gap-2 px-3.5 py-2.5 text-left hover:bg-slate-50"
              >
                <span className="text-[13px] font-extrabold text-slate-400 w-6">
                  {idx + 1}º
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13.5px] font-semibold text-slate-800 truncate">
                    {l.nome}
                  </span>
                  {l.aguardando > 0 && (
                    <span className="block text-[11px] text-amber-600">
                      {l.aguardando} aguardando mapa
                    </span>
                  )}
                </span>
                <span className="text-center w-12">
                  <span className="block text-[15px] font-extrabold text-slate-900">
                    {l.hoje}
                  </span>
                  <span className="block text-[9.5px] uppercase text-slate-400">
                    hoje
                  </span>
                </span>
                <span className="text-center w-12">
                  <span className="block text-[15px] font-bold text-slate-600">
                    {l.sete}
                  </span>
                  <span className="block text-[9.5px] uppercase text-slate-400">
                    7 dias
                  </span>
                </span>
                <span className="text-center w-12">
                  <span className="block text-[15px] font-bold text-slate-600">
                    {l.trinta}
                  </span>
                  <span className="block text-[9.5px] uppercase text-slate-400">
                    30 dias
                  </span>
                </span>
                <ChevronRight size={15} className="text-slate-300" />
              </button>
              {corretorAberto === `${abaClassif}|${l.nome}` && (
                <div>
                  {[...l.lista]
                    .sort((a, b) => b.dataHora.localeCompare(a.dataHora))
                    .map(linhaMarcacao)}
                </div>
              )}
            </div>
          ))
        )}
      </section>

      {/* ── 1 · Empreendimentos → grupos → mini-resumo ──── */}
      <section
        ref={(el) => {
          secoesRef.current.empreendimentos = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <MapPin size={14} /> Empreendimentos e grupos
        </h3>
        {empreendimentosPainel.length === 0 &&
          gruposMulti.length === 0 &&
          gruposOrfaos.length === 0 && (
            <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
              Nenhum grupo vinculado ainda. Ative os grupos na aba
              Configuração — as marcações deles aparecem aqui.
            </p>
          )}
        {empreendimentosPainel.map((emp) => {
          const porChave = mapaStatus.get(normTexto(emp));
          let v = 0,
            r = 0,
            d = 0;
          if (porChave)
            for (const x of porChave.values()) {
              if (x.status === "vendido") v++;
              else if (x.status === "reservado") r++;
              else d++;
            }
          return (
            <div key={emp} className="border-t border-slate-100">
              <div className="px-3.5 pt-2.5 pb-1 flex flex-wrap items-baseline gap-x-2">
                <span className="text-[14.5px] font-bold text-slate-900">
                  {emp}
                </span>
                {porChave && (
                  <span className="text-[11.5px] text-slate-500">
                    {v} vendidos · {r} reservados · {d} disponíveis (mapa
                    oficial)
                  </span>
                )}
              </div>
              {(() => {
                const listas = listasPorEmp.get(emp);
                if (
                  !listas ||
                  (listas.vendidos.length === 0 &&
                    listas.reservados.length === 0)
                ) {
                  return null;
                }
                const coluna = (
                  titulo: string,
                  linhas: typeof listas.vendidos,
                  vazio: string
                ) => (
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      {titulo} ({linhas.length})
                    </p>
                    {linhas.length === 0 ? (
                      <p className="text-[12px] text-slate-400">{vazio}</p>
                    ) : (
                      linhas.map((l) => (
                        <p
                          key={l.id}
                          className="text-[12.5px] text-slate-600 truncate"
                          title={`Quadra ${l.quadra} · Lote ${l.lote} · ${l.corretorNome} · ${fmtHora(l.dataHora)}`}
                        >
                          <strong className="text-slate-800">
                            Q{l.quadra} · L{l.lote}
                          </strong>{" "}
                          · {l.corretorNome} · {fmtHora(l.dataHora)}
                        </p>
                      ))
                    )}
                  </div>
                );
                return (
                  <div className="px-3.5 pb-2 grid gap-2 sm:grid-cols-2">
                    {coluna(
                      "Vendidos marcados no grupo",
                      listas.vendidos,
                      "Nenhuma venda marcada no período."
                    )}
                    {coluna(
                      "Reservados correndo",
                      listas.reservados,
                      "Nenhuma reserva correndo."
                    )}
                  </div>
                );
              })()}
              {gruposDoEmpreendimento(emp).map(([jid]) =>
                blocoGrupo(
                  emp,
                  jid,
                  nomeDoGrupo(jid),
                  (m) => m.empreendimento === emp,
                  infoGrupoPorJid.get(jid)?.fotoUrl
                )
              )}
              {gruposDoEmpreendimento(emp).length === 0 && (
                <p className="px-3.5 pb-2.5 text-[12px] text-slate-400">
                  Sem grupo vinculado — as marcações nomeando este
                  empreendimento aparecem nos grupos MULTI.
                </p>
              )}
            </div>
          );
        })}
        {gruposMulti.length > 0 && (
          <div className="border-t border-slate-100">
            <div className="px-3.5 pt-2.5 pb-1">
              <span className="text-[14.5px] font-bold text-slate-900">
                Grupos de vários empreendimentos (MULTI)
              </span>
              <span className="block text-[11.5px] text-slate-500">
                A marcação entra no empreendimento que a mensagem
                nomear; sem nome ou ambígua, vai pra Revisão.
              </span>
            </div>
            {gruposMulti.map(([jid]) =>
              blocoGrupo(
                "MULTI",
                jid,
                nomeDoGrupo(jid),
                () => true,
                infoGrupoPorJid.get(jid)?.fotoUrl
              )
            )}
            {isAdmin && (
              <div className="px-3.5 pb-3">
                <RevisaoLive />
              </div>
            )}
          </div>
        )}
        {gruposOrfaos.length > 0 && (
          <div className="border-t border-slate-100">
            <div className="px-3.5 pt-2.5 pb-1">
              <span className="text-[14.5px] font-bold text-slate-900">
                Outros grupos com marcações
              </span>
            </div>
            {gruposOrfaos.map(([jid, nome]) =>
              blocoGrupo(
                "ORFAO",
                jid,
                nomeDoGrupo(jid) || nome,
                () => true,
                infoGrupoPorJid.get(jid)?.fotoUrl
              )
            )}
          </div>
        )}
      </section>

      {/* ── 5 · Reservas ────────────────────────────────── */}
      <section
        ref={(el) => {
          secoesRef.current.reservas = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <Clock size={14} /> Reservas
          <button
            type="button"
            onClick={() => setAjudaReservas((v) => !v)}
            aria-expanded={ajudaReservas}
            aria-label="Como funcionam as reservas"
            title="Como funcionam as reservas"
            className="ml-0.5 inline-flex items-center justify-center rounded-full p-0.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          >
            <HelpCircle size={14} />
          </button>
        </h3>
        {ajudaReservas && (
          <p className="px-3.5 pb-2 text-[11.5px] text-slate-400">
            O relógio corre da marcação no grupo; o prazo é a duração
            configurada ({estado.config.prazoReservaHoras}h — o admin ajusta
            na aba Configuração). Chegando um mapa atualizado: lote
            vendido num mapa de dia posterior confirma; sem o lote e com o
            prazo vencido, a reserva é liberada; sem o lote e dentro do
            prazo, fica “? em negociação”. Sem mapa novo, a vencida fica a
            confirmar — não libera sozinha.
          </p>
        )}
        {contagemReservas.length > 0 && (
          <div className="px-3.5 pb-2 flex flex-wrap gap-1.5">
            {contagemReservas.map((c) => (
              <span
                key={c.corretor}
                className="rounded-full bg-slate-100 text-slate-600 px-2 py-0.5 text-[11px] font-bold"
              >
                {c.corretor} · {c.correndo} correndo
                {c.emNegociacao > 0 ? ` (${c.emNegociacao} em negociação)` : ""}
              </span>
            ))}
          </div>
        )}
        {listaReservas.length === 0 ? (
          <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
            Nenhuma reserva no período.
          </p>
        ) : (
          listaReservas.map((r) => {
            const falta = r.expiraEm - agora;
            const correndo = reservaCorrendo(r.estadoCiclo);
            const marcacaoOrigem = marcacoes.find(
              (m) =>
                normTexto(m.empreendimento) === normTexto(r.empreendimento) &&
                chaveLote(m.quadra, m.lote) === chaveLote(r.quadra, r.lote)
            );
            const chip =
              r.estadoCiclo === "em_negociacao"
                ? {
                    texto: `? ${ROTULO_EM_NEGOCIACAO_RESERVA}`,
                    classe: "bg-amber-200 text-amber-900",
                  }
                : r.estadoCiclo === "ativa"
                  ? {
                      texto: "ativa",
                      classe: "bg-emerald-100 text-emerald-800",
                    }
                  : r.estadoCiclo === "vencida"
                    ? {
                        texto: "vencida — a confirmar",
                        classe: "bg-red-100 text-red-700",
                      }
                    : r.estadoCiclo === "liberada"
                      ? { texto: "liberada", classe: "bg-slate-200 text-slate-600" }
                      : {
                          texto: "confirmada no mapa",
                          classe: "bg-emerald-100 text-emerald-800",
                        };
            // Reloginho compacto (24/12/2026): contagem regressiva
            // curta no lugar das linhas "marcado … · vence …". Só
            // pra reserva CORRENDO (ativa/em negociação/vencida);
            // o `agora` tica a cada 30s, então a contagem se
            // atualiza sozinha sem recarregar. Marcado/vence
            // completos ficam no title do chip (detalhe).
            const relogio = correndo
              ? falta > 0
                ? {
                    texto: fmtDuracao(falta),
                    classe: "bg-slate-100 text-slate-600",
                  }
                : {
                    texto: `vencida há ${fmtDuracao(-falta)}`,
                    classe: "bg-red-50 text-red-600",
                  }
              : null;
            return (
              <div
                key={`${r.chave}|${r.criadaEm}`}
                className="border-t border-slate-100 first:border-t-0"
              >
                <button
                  type="button"
                  onClick={() =>
                    marcacaoOrigem &&
                    abrirNoGrupo(
                      marcacaoOrigem.grupoJid,
                      marcacaoOrigem.mensagemId
                    )
                  }
                  className="w-full flex flex-col items-stretch gap-1.5 px-3.5 py-2.5 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:gap-2"
                >
                  {/* Celular: texto em largura cheia e o chip
                      embaixo (correção 23/12/2026 — o chip longo
                      "em negociação" espremia o texto numa coluna
                      estreita e quebrava a linha no meio). */}
                  <span className="min-w-0 sm:flex-1">
                    <span className="block text-[13px] font-semibold text-slate-800 sm:truncate">
                      {r.corretorNome} · {r.empreendimento}
                    </span>
                    <span className="block text-[12px] text-slate-500">
                      Quadra {r.quadra} · Lote {r.lote}
                      {r.origem === "manual" ? " · pelo painel" : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    {relogio && (
                      <span
                        title={`Marcado ${fmtHora(r.criadaEm)} · vence ${fmtHora(new Date(r.expiraEm).toISOString())}`}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap tabular-nums ${relogio.classe}`}
                      >
                        <Clock size={11} className="shrink-0" />
                        {relogio.texto}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${chip.classe}`}
                    >
                      {chip.texto}
                    </span>
                    <ChevronRight size={15} className="text-slate-300 shrink-0" />
                  </span>
                </button>
                {isAdmin && correndo && (
                  <div className="flex flex-wrap gap-1.5 px-3.5 pb-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        void liberarReserva(
                          r,
                          r.estadoCiclo === "vencida"
                            ? "Reserva vencida — lote liberado pelo admin"
                            : "Reserva liberada pelo admin"
                        )
                      }
                      className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-white border border-slate-300 text-slate-600"
                    >
                      Liberar lote
                    </button>
                    {r.origem === "manual" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void salvarEstado({
                              reservas: estadoRef.current.reservas.filter(
                                (x) => x.id !== r.manualId
                              ),
                            })
                          }
                          className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-white border border-slate-300 text-slate-600"
                        >
                          Confirmar venda
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void salvarEstado({
                              reservas: estadoRef.current.reservas.filter(
                                (x) => x.id !== r.manualId
                              ),
                            })
                          }
                          className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-white border border-slate-300 text-slate-600"
                        >
                          Desfazer reserva
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        {isAdmin && (
          <div className="border-t border-slate-100 px-3.5 py-3">
            <p className="text-[12px] font-bold text-slate-600 mb-2">
              Marcar reserva de um lote (entra amarelo na contagem)
            </p>
            <div className="flex flex-wrap gap-1.5">
              <select
                value={novaReserva.empreendimento}
                onChange={(e) =>
                  setNovaReserva((s) => ({
                    ...s,
                    empreendimento: e.target.value,
                  }))
                }
                className="rounded-md border border-slate-300 px-2 py-1.5 text-[12.5px] bg-white"
              >
                <option value="">Empreendimento…</option>
                {opcoesEmpreendimento.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <input
                value={novaReserva.quadra}
                onChange={(e) =>
                  setNovaReserva((s) => ({ ...s, quadra: e.target.value }))
                }
                placeholder="Quadra"
                className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-[12.5px]"
              />
              <input
                value={novaReserva.lote}
                onChange={(e) =>
                  setNovaReserva((s) => ({ ...s, lote: e.target.value }))
                }
                placeholder="Lote"
                className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-[12.5px]"
              />
              <select
                value={novaReserva.corretorNome}
                onChange={(e) =>
                  setNovaReserva((s) => ({
                    ...s,
                    corretorNome: e.target.value,
                  }))
                }
                className="rounded-md border border-slate-300 px-2 py-1.5 text-[12.5px] bg-white"
              >
                <option value="">Corretor…</option>
                {corretores.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={
                  !novaReserva.empreendimento ||
                  !novaReserva.quadra.trim() ||
                  !novaReserva.lote.trim() ||
                  !novaReserva.corretorNome
                }
                onClick={() => void criarReservaManual()}
                className="rounded-full bg-[#1a3009] text-white px-3.5 py-1.5 text-[12px] font-semibold disabled:opacity-40"
              >
                Reservar lote
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ── 4 · Duplicidades ────────────────────────────── */}
      <section
        ref={(el) => {
          secoesRef.current.duplicidades = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        <h3 className="px-3.5 pt-3 pb-2 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <AlertTriangle size={14} /> Duplicidades entre corretores
        </h3>
        {duplicidades.length === 0 && revisaoBanco.length === 0 ? (
          <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
            Nenhuma duplicidade encontrada nas marcações e nada
            aguardando revisão.
          </p>
        ) : duplicidades.length === 0 ? null : (
          <>
            {duplicidades
              .filter((d) => dupEstado(d) === "pendente" || dupEstado(d) === "aguardando")
              .map((d) => (
                <div
                  key={d.id}
                  className="border-t border-red-100 bg-red-50/50 px-3.5 py-3"
                >
                  <p className="text-[13.5px] font-bold text-slate-900">
                    {d.empreendimento} · Quadra {d.quadra} · Lote {d.lote}
                  </p>
                  <p className="text-[12px] text-red-700 font-medium">
                    {d.tipo === "dois_corretores"
                      ? `Dois corretores marcaram o mesmo lote${d.diferencaMin !== undefined ? ` — diferença de ${fmtDuracao(d.diferencaMin * 60000)}` : ""}.`
                      : "O lote já estava vendido no mapa oficial quando foi marcado."}
                  </p>
                  <div className="mt-2 space-y-1">
                    {d.lados.map((lado, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() =>
                          abrirNoGrupo(lado.grupoJid, lado.mensagemId)
                        }
                        className="w-full flex items-center gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-left"
                      >
                        <span className="flex-1 min-w-0 text-[12.5px]">
                          <strong className="text-slate-800">
                            {lado.corretorNome}
                          </strong>{" "}
                          <span className="text-slate-500">
                            · {fmtHora(lado.dataHora)} · {lado.grupoNome}
                          </span>
                          <span className="block text-slate-500 italic truncate">
                            “{lado.texto}”
                          </span>
                        </span>
                        <ExternalLink size={13} className="text-slate-300 shrink-0" />
                      </button>
                    ))}
                  </div>
                  {isAdmin && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {ESTADOS_DUP.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => void mudarEstadoDup(d, e.id)}
                          className={`rounded-full px-2.5 py-1 text-[11.5px] font-semibold border ${
                            dupEstado(d) === e.id
                              ? "bg-[#1a3009] text-white border-[#1a3009]"
                              : "bg-white text-slate-600 border-slate-300"
                          }`}
                        >
                          {e.rotulo}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            {duplicidades.some(
              (d) => dupEstado(d) !== "pendente" && dupEstado(d) !== "aguardando"
            ) && (
              <div className="border-t border-slate-100">
                <p className="px-3.5 pt-2.5 pb-1 text-[11.5px] font-bold uppercase tracking-wide text-slate-400">
                  Histórico (resolvidas)
                </p>
                {duplicidades
                  .filter(
                    (d) => dupEstado(d) !== "pendente" && dupEstado(d) !== "aguardando"
                  )
                  .map((d) => {
                    const reg = estado.duplicidades[d.id];
                    return (
                      <div
                        key={d.id}
                        className="flex items-center gap-2 px-3.5 py-2 border-t border-slate-100 first:border-t-0"
                      >
                        <span className="flex-1 min-w-0 text-[12.5px] text-slate-600">
                          <strong className="text-slate-800">
                            {d.empreendimento} · Q{d.quadra} L{d.lote}
                          </strong>{" "}
                          —{" "}
                          {ESTADOS_DUP.find((e) => e.id === reg?.status)
                            ?.rotulo || reg?.status}
                          {reg?.por ? ` por ${reg.por}` : ""}
                          {reg?.quando ? ` em ${fmtHora(reg.quando)}` : ""}
                        </span>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void mudarEstadoDup(d, "pendente")}
                            className="text-[11.5px] font-semibold text-emerald-700 shrink-0"
                          >
                            Reabrir
                          </button>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </>
        )}
        {/* ── Revisão gravada (mon_alertas, rodada 23/12/2026):
            as mensagens que o motor separou e ficaram gravadas
            aguardando a classificação do Rafael — a lista vem do
            banco (GET /painel → alertas), não só da memória da
            sessão. A classificação em si segue na área de
            Revisão dos grupos MULTI. ── */}
        {revisaoBanco.length > 0 && (
          <div className="border-t border-slate-100">
            <p className="px-3.5 pt-2.5 pb-1 text-[11.5px] font-bold uppercase tracking-wide text-slate-400">
              Revisão — aguardando classificação ({revisaoBanco.length})
            </p>
            {revisaoBanco.map((a) => (
              <div
                key={a.id}
                className="flex items-start gap-2 px-3.5 py-2 border-t border-slate-100 first:border-t-0"
              >
                <span className="text-[11px] font-semibold text-slate-400 w-14 shrink-0 pt-0.5">
                  {fmtHora(a.criadoEm)}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[12.5px] font-semibold text-slate-800">
                    {a.empreendimento
                      ? `${a.empreendimento}${a.quadra ? ` · Q${a.quadra} L${a.lote}` : ""}`
                      : "Empreendimento não identificado"}
                  </span>
                  <span className="block text-[12px] text-slate-500">
                    {a.resumo}
                  </span>
                  {typeof a.evidencias?.texto === "string" &&
                    a.evidencias.texto && (
                      <span className="block text-[12px] text-slate-400 italic truncate">
                        “{a.evidencias.texto}”
                      </span>
                    )}
                </span>
                <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap">
                  revisão
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── 6 · Vendidos e lotes que liberaram ──────────── */}
      <section
        ref={(el) => {
          secoesRef.current.vendidos = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        <h3 className="px-3.5 pt-3 pb-2 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <CheckCircle2 size={14} /> Vendidos confirmados e lotes
          liberados no período
        </h3>
        {vendidosPeriodo.length === 0 && liberadosPeriodo.length === 0 ? (
          <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
            {aguardandoPeriodo > 0
              ? `Nada confirmado nem liberado neste período — e está certo: ${aguardandoPeriodo} venda(s) marcada(s) seguem aguardando o mapa de amanhã. Pela regra, o mapa do mesmo dia não confirma venda; a confirmação entra quando chegar o mapa atualizado de um dia posterior.`
              : "Nada confirmado nem liberado neste período."}
          </p>
        ) : (
          <>
            {vendidosPeriodo.map(linhaMarcacao)}
            {liberadosPeriodo.map((l, i) => (
              <div
                key={`lib-${i}`}
                className="flex items-center gap-2 px-3 py-2 border-t border-slate-100"
              >
                <span className="text-[11px] font-semibold text-slate-400 w-14 shrink-0">
                  {fmtHora(l.quando)}
                </span>
                <span className="flex-1 min-w-0 text-[12.5px]">
                  <strong className="text-slate-800">
                    {l.empreendimento} · Q{l.quadra} L{l.lote} liberou
                  </strong>
                  <span className="block text-slate-500 truncate">
                    {l.motivo}
                    {l.por ? ` · por ${l.por}` : ""}
                  </span>
                </span>
                <span className="rounded-full bg-sky-100 text-sky-800 px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap">
                  lote livre
                </span>
              </div>
            ))}
          </>
        )}
      </section>

      {/* ── Bloco 3 (histórico): atualizações dos mapas ──── */}
      {isAdmin && <HistoricoAtualizacoes />}

        </>
      )}

{naConfig && (
        <>
      {/* ── 2 · Ativação dos grupos + fila de PDF ───────── */}
      {isAdmin && (
        <section className="space-y-3">
          {/* Carta de conexão NESTA tela (correção 23/12/2026): o
              botão CONECTAR da carta de grupos rola até o id
              "mon-conexao" — antes esse id não existia em tela
              nenhuma do Monitoramento e o botão era morto. Aqui a
              carta gera o QR sem sair da aba Configuração. */}
          <div id="mon-conexao" className="scroll-mt-4">
            <h3 className="text-[13px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">
              Conexão do WhatsApp
            </h3>
            <ConexaoWhatsappLive />
          </div>
          <div>
            <h3 className="text-[13px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">
              Grupos ligados ao robô dos mapas
            </h3>
            {/* CONFIGURAÇÃO DE GRUPOS EM UM LUGAR SÓ (rodada
                23/12/2026): este é o ÚNICO editor de grupos da
                página — a seleção salva aqui (config
                compartilhada, chave monitoramentoGruposSelecionados)
                é a mesma que o webhook lê, que o bloco do Agente
                lista (somente leitura) e que a seção
                Empreendimentos reflete. As antigas "intenções"
                locais (localStorage) saíram daqui: não editavam
                mais nada. As PERMISSÕES da aba WhatsApp (quais
                conversas cada usuário vê) são OUTRA tela e OUTRA
                chave — não se misturam com esta seleção. */}
            <GruposWhatsappLive
              opcoesEmpreendimento={opcoesEmpreendimento}
            />
          </div>
          {/* A Fila de PDFs SAIU daqui como seção (Fase 1 do
              Agente, 23/12/2026): o registro dela virou o
              "Histórico de atualizações dos mapas" no bloco 3, e
              a fila completa segue recolhida dentro dele até a
              Fase 2 assumir o processamento automático. */}
        </section>
      )}

      {/* ── Agente: status completo + pacote de ligação ── */}
      <AgenteConfiguracao
        gruposMonitorados={gruposAgente}
        grupoLeituraAtual={marcacaoMaisRecente?.grupoNome}
        ultimaAtualizacao={marcacaoMaisRecente?.dataHora}
      />

      {/* ── Situação do agente, discreta num canto desta aba
          (micro-correção 23/12/2026: saiu da aba Painel — "é uma
          informação que eu nunca vou usar"). A mesma linha
          compacta de sempre, sem destaque, abaixo do
          gerenciamento do Agente. ── */}
      <div className="opacity-80">
        <LinhaStatusAgente
          isAdmin={isAdmin}
          grupoLeituraAtual={marcacaoMaisRecente?.grupoNome}
          ultimaAtualizacao={marcacaoMaisRecente?.dataHora}
        />
      </div>

      {/* ── 7 · Alerta do corretor + prazos (admin) ─────── */}
      {isAdmin && (
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <h3 className="px-3.5 pt-3 pb-1 text-[13px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
            <Bell size={14} /> Alerta do corretor e prazos
          </h3>
          <p className="px-3.5 pb-2 text-[11.5px] text-slate-400">
            Com o alerta ligado, o corretor recebe no WhatsApp dele:
            duplicidade com o nome dele, a reserva dele vencendo e
            lote que liberou no empreendimento dele. Padrão:
            desligado. O número sai do cadastro de corretores (ou do
            grupo, se ele já marcou por lá).
          </p>
          {corretores.length === 0 ? (
            <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
              Nenhum corretor apareceu nas marcações ainda.
            </p>
          ) : (
            corretores.map((nome) => (
              <div
                key={nome}
                className="flex items-center gap-2 px-3.5 py-2 border-t border-slate-100 first:border-t-0"
              >
                <span className="flex-1 text-[13px] font-medium text-slate-700">
                  {nome}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void salvarEstado({
                      alertaCorretor: {
                        ...estadoRef.current.alertaCorretor,
                        [normNomeServidor(nome)]:
                          !estadoRef.current.alertaCorretor[normNomeServidor(nome)],
                      },
                    })
                  }
                  className={`rounded-full px-3 py-1 text-[11.5px] font-bold ${
                    estado.alertaCorretor[normNomeServidor(nome)]
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {estado.alertaCorretor[normNomeServidor(nome)] ? "Ligado" : "Desligado"}
                </button>
              </div>
            ))
          )}
          <div className="border-t border-slate-100 px-3.5 py-3 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-600">
              <Settings2 size={14} /> Prazo da reserva:
              <input
                type="number"
                min={1}
                max={168}
                defaultValue={estado.config.prazoReservaHoras}
                key={`prazo-${estado.config.prazoReservaHoras}`}
                onBlur={(e) => {
                  const v = Math.max(
                    1,
                    Math.min(168, Number(e.target.value) || 24)
                  );
                  if (v !== estadoRef.current.config.prazoReservaHoras)
                    void salvarEstado({
                      config: { ...estadoRef.current.config, prazoReservaHoras: v },
                    });
                }}
                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-[12.5px]"
              />
              horas
            </span>
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-600">
              Avisar quando faltar:
              <input
                type="number"
                min={5}
                max={1440}
                defaultValue={estado.config.avisoReservaMin}
                key={`aviso-${estado.config.avisoReservaMin}`}
                onBlur={(e) => {
                  const v = Math.max(
                    5,
                    Math.min(1440, Number(e.target.value) || 60)
                  );
                  if (v !== estadoRef.current.config.avisoReservaMin)
                    void salvarEstado({
                      config: { ...estadoRef.current.config, avisoReservaMin: v },
                    });
                }}
                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-[12.5px]"
              />
              min
            </span>
          </div>
        </section>
      )}
        </>
      )}
    </div>
  );
}
