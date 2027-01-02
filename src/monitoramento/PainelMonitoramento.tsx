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
//
// ── REORGANIZAÇÃO DO PAINEL (24/12/2026, desenho dele: "antes eu
// via um projeto bom de monitoramento, agora eu só vejo lista,
// lista, lista") ──
// A aba Painel virou UM painel de relance: barra de alertas
// (duplicidades e revisão) + TRÊS barrinhas recolhíveis —
// MARCAÇÕES DE LOTES (o histórico único: toda marcação com o
// estado dela; correndo = reserva com o reloginho), RANKING
// GERAL (tocar no corretor abre os lotes dele) e MAPAS (o mapa
// vigente de cada empreendimento, quando chegou, o estado da
// leitura e o que ele confirmou/liberou). Os cabeçalhos carregam
// os números-resumo; a lista de cada bloco só abre no toque (o
// mesmo padrão das barrinhas da seleção de grupos). SAÍRAM da
// aba: a seção de grupos MULTI e as pastas por grupo (grupo se
// escolhe na Configuração), a fila de PDFs como seção (vive
// recolhida dentro do bloco Mapas), as seções separadas de
// Reservas/Vendidos/Duplicidades (viraram estado na lista única
// e decisões na barra de alertas) e os textos explicativos
// abertos (só pelo "?", como nas Reservas).
//
// ── INTEGRAÇÃO COM A RODADA DA AUDITORIA (24/12/2026) ──
// A reorganização mudou o render; a camada de dados recebeu os
// três encaixes da auditoria no merge sobre a main publicada
// (cada um marcado no código com INTEGRAÇÃO-AUDITORIA APLICADA):
//   1. JANELA VIVA do período: o memo `limites` chama
//      limitesPeriodo de ./periodo com o tick `agora` injetado
//      e a recarga ao voltar (visibilitychange/focus) está no
//      efeito de carga — a tela nunca é um retrato velho.
//   2. CARIMBO "atualizado às": o sucesso do carregar() grava
//      `ultimaAtualizacao` e o cabeçalho mostra "Atualizado às
//      HH:MM" sob o subtítulo.
//   3. RANKING PELO CICLO: o "aguardando" de
//      linhasClassificacao (e do resumo do cabeçalho) conta do
//      estado do ciclo GRAVADO (MarcacaoPainel.estadoCiclo, de
//      mon_marcacoes, via estadoCicloTerminal de ./reservas);
//      e estadoDaMarcacao prefere o estadoCiclo gravado quando
//      ele existe.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  ChevronRight,
  Clock,
  ExternalLink,
  Flag,
  HelpCircle,
  MapPin,
  MessageCircle,
  Settings2,
  Trophy,
} from "lucide-react";
import { authFetch } from "../lib/authFetch";
import type { EmpreendimentoAoVivoMon } from "./dados";
import {
  ConexaoWhatsappLive,
  GruposWhatsappLive,
  RevisaoLive,
} from "./ConexaoWhatsapp";
import {
  AgenteConfiguracao,
  BlocoAgente,
  LinhaStatusAgente,
  usePdfsDoMonitoramento,
} from "./BlocoAgente";
import { FilaPdfs } from "./FilaPdfs";
import {
  gruposMonitoradosDoAgente,
  montarAlertasAgente,
  montarHistoricoAtualizacoes,
  type ItemPdfAgente,
} from "./agente";
import {
  classificarReservaCiclo,
  contarReservasPorCorretor,
  estadoCicloTerminal,
  mapaDeDiaPosteriorMs,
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
  const [corretorAberto, setCorretorAberto] = useState<string | null>(null);
  // REORGANIZAÇÃO (24/12/2026): as barrinhas da aba Painel —
  // alertas (duplicidades/revisão), marcações, ranking e mapas.
  // TODAS nascem FECHADAS: o cabeçalho carrega o resumo e a
  // lista só abre no toque (padrão das barrinhas dele).
  const [barraAberta, setBarraAberta] = useState({
    alertas: false,
    marcacoes: false,
    ranking: false,
    mapas: false,
  });
  const alternarBarra = (qual: keyof typeof barraAberta) =>
    setBarraAberta((s) => ({ ...s, [qual]: !s[qual] }));
  // Filtro por empreendimento do bloco Marcações (chips no
  // cabeçalho do bloco — filtro, não pasta).
  const [filtroEmpMarcacoes, setFiltroEmpMarcacoes] = useState("TODOS");
  // A fila completa de PDFs, recolhida dentro do bloco Mapas.
  const [filaMapasAberta, setFilaMapasAberta] = useState(false);
  // Ajudas sob o "?" (padrão das Reservas, 24/12/2026): a
  // explicação das regras do relógio (no bloco Marcações) e a
  // da confirmação (no Ranking) ficam FECHADAS e só abrem no
  // toque do "?".
  const [ajudaReservas, setAjudaReservas] = useState(false);
  const [ajudaClassif, setAjudaClassif] = useState(false);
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
      // INTEGRAÇÃO-AUDITORIA APLICADA (carimbo "atualizado às"):
      // o sucesso do carregar grava o instante da última
      // leitura; o carimbo aparece no cabeçalho do Painel.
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
    // Puxar a tela para baixo também recarrega o painel.
    const aoPuxar = (e: Event) => {
      setAgora(Date.now());
      (e as CustomEvent).detail?.esperar(carregar());
    };
    window.addEventListener("ra1m-atualizar", aoPuxar);
    return () => {
      clearInterval(t);
      window.removeEventListener("ra1m-atualizar", aoPuxar);
      document.removeEventListener("visibilitychange", aoVoltarVisivel);
      window.removeEventListener("focus", aoFocar);
    };
  }, [carregar]);

  // Relógio das contagens regressivas.
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Registro de PDFs/mapas (GET /monitoramento/pdfs, só admin):
  // é a fonte do bloco MAPAS (mapa vigente de cada
  // empreendimento e o estado da leitura). O hook é o mesmo do
  // BlocoAgente — usuário comum não lê (habilitado = isAdmin) e
  // o bloco cai pras datas de ultimoMapaPorEmpreendimento.
  const pdfsMapas = usePdfsDoMonitoramento(isAdmin);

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

  // JANELA VIVA (auditoria 24/12/2026, integração aplicada): o
  // tick `agora` (30s) entra nas dependências e é injetado nos
  // limites de ./periodo — o fim do período "hoje" é sempre
  // AGORA, nunca a hora da abertura. Os blocos novos consomem
  // só marcacoesPeriodo/noPeriodo, então a troca fica contida
  // aqui.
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

  // (Os totais do cadastro que alimentavam os 4 cartões do topo
  // saíram na REORGANIZAÇÃO de 24/12/2026: os números-resumo
  // moram agora nos cabeçalhos das barrinhas.)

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
        // Regra do Rafael (02/01/2027): duplicidade de verdade só
        // quando a segunda marcação veio DENTRO de 24h da primeira
        // E o lote está vendido (vermelho) no mapa oficial. Se
        // passaram 24h e o lote não ficou vermelho, a primeira
        // marcação não consolidou e a nova é a válida — sem cartão
        // de conflito. Antes de ficar vermelho também não é
        // duplicidade: o cartão só nasce quando o mapa confirma.
        const infoDup = infoDoLote(
          primeira.empreendimento,
          primeira.quadra,
          primeira.lote
        );
        if (dif <= 24 * 60 && infoDup?.status === "vendido") {
          saida.push({
            id: `dup|${normTexto(primeira.empreendimento)}|${chaveLote(primeira.quadra, primeira.lote)}|${lados.map((l) => normTexto(l.corretorNome)).sort().join("+")}`,
            tipo: "dois_corretores",
            empreendimento: primeira.empreendimento,
            quadra: primeira.quadra,
            lote: primeira.lote,
            lados,
            diferencaMin: Math.max(0, Math.round(dif)),
          });
        }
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

  // ── "Quantas reservas cada pessoa tem": os chips-resumo por
  // corretor do bloco Marcações (a antiga seção Reservas virou
  // estado + reloginho na lista única, na reorganização).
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
  // ── REORGANIZAÇÃO (24/12/2026): derivados dos três blocos ──
  // Ciclo por chave de lote: é dele que a lista ÚNICA de
  // marcações tira o estado de cada item (a reserva que a
  // marcação abriu, com o relógio dela). reservasCiclo já vem
  // desduplicado por chave (a mais antiga fica).
  const cicloPorChave = useMemo(() => {
    const mapa = new Map<string, ReservaCiclo>();
    for (const r of reservasCiclo) mapa.set(r.chave, r);
    return mapa;
  }, [reservasCiclo]);
  const cicloDaMarcacao = useCallback(
    (m: { empreendimento: string; quadra: string; lote: string }) =>
      cicloPorChave.get(
        `${normTexto(m.empreendimento)}|${chaveLote(m.quadra, m.lote)}`
      ),
    [cicloPorChave]
  );

  // Itens da lista ÚNICA do bloco Marcações: as marcações do
  // período (já filtradas pelo período) + as reservas MANUAIS do
  // período (que não nascem de mensagem), numa linha do tempo só,
  // mais novas primeiro. O filtro por empreendimento é dos chips
  // do bloco, aplicado na renderização.
  type ItemMarcacoes =
    | { tipo: "grupo"; ts: number; m: MarcacaoPainel }
    | { tipo: "manual"; ts: number; r: ReservaCiclo };
  const itensMarcacoes = useMemo<ItemMarcacoes[]>(() => {
    const itens: ItemMarcacoes[] = marcacoesPeriodo.map((m) => ({
      tipo: "grupo" as const,
      ts: new Date(m.dataHora).getTime(),
      m,
    }));
    for (const r of reservasCiclo) {
      if (r.origem !== "manual") continue;
      if (!noPeriodo(r.criadaEm)) continue;
      itens.push({
        tipo: "manual" as const,
        ts: new Date(r.criadaEm).getTime(),
        r,
      });
    }
    return itens.sort((a, b) => b.ts - a.ts);
  }, [marcacoesPeriodo, reservasCiclo, noPeriodo]);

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

  // RANKING PELO CICLO (auditoria 24/12/2026, integração
  // aplicada): o "aguardando" abaixo conta do estado do ciclo
  // GRAVADO em mon_marcacoes (m.estadoCiclo, com
  // estadoCicloTerminal de ./reservas) — não mais só de
  // (tipo venda && statusDe !== vendido). O bloco Ranking
  // consome estas linhas prontas; a troca é contida neste memo.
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
          // o statusDe lê o lote CERTO.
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

  // Resumo do cabeçalho do bloco Ranking (sempre o GERAL,
  // independente da aba interna selecionada).
  const resumoRanking = useMemo(() => {
    const porCorretor = new Map<string, MarcacaoPainel[]>();
    for (const m of marcacoes) {
      const arr = porCorretor.get(m.corretorNome) || [];
      arr.push(m);
      porCorretor.set(m.corretorNome, arr);
    }
    let confirmadasHoje = 0;
    let aguardando = 0;
    // Mesmo relógio e mesma fórmula do ranking (auditoria
    // 24/12/2026): corte pelo tick `agora` e "aguardando" pelo
    // estado do ciclo gravado — o resumo do cabeçalho nunca
    // diverge das linhas do bloco.
    const corteHoje = agora - 86400000;
    for (const lista of porCorretor.values()) {
      for (const m of lista) {
        if (
          confirmada(m) &&
          new Date(m.dataHora).getTime() >= corteHoje
        )
          confirmadasHoje++;
        if (
          m.tipo === "venda" &&
          !estadoCicloTerminal(m.estadoCiclo) &&
          statusDe(m) !== "vendido"
        )
          aguardando++;
      }
    }
    return {
      corretores: porCorretor.size,
      confirmadasHoje,
      aguardando,
    };
  }, [marcacoes, confirmada, statusDe, agora]);

  // ── Bloco MAPAS (reorganização 24/12/2026) ─────────────────
  // Uma linha por empreendimento COM mapa: o vigente (o mais
  // novo que vale), quando chegou, o estado da leitura e o
  // efeito dele no ciclo (confirmadas/liberadas). Fontes do
  // contrato atual: itens de GET /monitoramento/pdfs (só admin;
  // sem eles, cai pra data de ultimoMapaPorEmpreendimento do
  // GET /painel, sem detalhe de leitura) + reservasCiclo pra
  // contar o efeito. A contagem confirmadas/liberadas é a
  // derivação possível no cliente: reservas do empreendimento
  // criadas ANTES da chegada do mapa vigente e hoje encerradas
  // como confirmada/liberada — foi este mapa que as resolveu
  // (não há mapa mais novo). Contagem exata por versão pediria
  // o servidor carimbar a versão que resolveu cada reserva —
  // fica anotado como evolução do contrato.
  interface MapaVigenteBloco {
    empreendimento: string;
    nomeArquivo?: string;
    chegouEm?: string;
    estadoLeitura:
      | "lido"
      | "aguardando"
      | "aguardando_conexao"
      | "erro"
      | "sem_detalhe";
    confirmadas: number;
    liberadas: number;
    versoes: number;
  }
  const mapasBloco = useMemo<MapaVigenteBloco[]>(() => {
    const itensPdf: ItemPdfAgente[] =
      pdfsMapas.estado === "ok" ? pdfsMapas.itens : [];
    const nomes = new Set<string>();
    for (const n of empreendimentosPainel) nomes.add(n);
    for (const e of empreendimentosAoVivo)
      if (e.nome) nomes.add(e.nome);
    for (const it of itensPdf)
      if (it.empreendimento) nomes.add(it.empreendimento);
    const linhas: MapaVigenteBloco[] = [];
    for (const nome of nomes) {
      const chave = normTexto(nome);
      const doEmp = itensPdf.filter(
        (it) => it.empreendimento && normTexto(it.empreendimento) === chave
      );
      const vigente = doEmp.find(
        (it) => it.atual && it.status !== "substituido"
      );
      const chegouEm = vigente?.recebidaEm || mapasVigentes[chave];
      if (!chegouEm && !vigente) continue;
      const mapaMs = chegouEm ? new Date(chegouEm).getTime() : NaN;
      let confirmadas = 0;
      let liberadas = 0;
      if (!Number.isNaN(mapaMs)) {
        for (const r of reservasCiclo) {
          if (normTexto(r.empreendimento) !== chave) continue;
          if (new Date(r.criadaEm).getTime() >= mapaMs) continue;
          if (r.estadoCiclo === "confirmada") confirmadas++;
          else if (r.estadoCiclo === "liberada") liberadas++;
        }
      }
      const estadoLeitura: MapaVigenteBloco["estadoLeitura"] = !vigente
        ? "sem_detalhe"
        : vigente.status === "processado"
          ? "lido"
          : vigente.erroDownload
            ? "erro"
            : !vigente.arquivoSalvo
              ? "aguardando_conexao"
              : "aguardando";
      linhas.push({
        empreendimento: nome,
        nomeArquivo: vigente?.nomeArquivo,
        chegouEm,
        estadoLeitura,
        confirmadas,
        liberadas,
        versoes: doEmp.length,
      });
    }
    return linhas.sort((a, b) =>
      (b.chegouEm || "").localeCompare(a.chegouEm || "")
    );
  }, [
    pdfsMapas,
    mapasVigentes,
    reservasCiclo,
    empreendimentosPainel,
    empreendimentosAoVivo,
  ]);
  // O mapa mais recente de todos (pro resumo do cabeçalho).
  const ultimoMapaBloco = mapasBloco[0];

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
  // irPara (reorganização 24/12/2026): os destinos antigos
  // (seções) viraram barrinhas — rolar até uma barrinha ABRE a
  // barrinha. Os nomes que o BlocoAgente usa ("duplicidades",
  // "reservas") e os demais chamadores caem no mapa abaixo.
  const irPara = (chave: string) => {
    const destino: Record<string, keyof typeof barraAberta> = {
      alertas: "alertas",
      duplicidades: "alertas",
      marcacoes: "marcacoes",
      reservas: "marcacoes",
      empreendimentos: "marcacoes",
      vendidos: "marcacoes",
      classificacao: "ranking",
      ranking: "ranking",
      mapas: "mapas",
    };
    const barra = destino[chave];
    if (barra) setBarraAberta((s) => ({ ...s, [barra]: true }));
    const alvo = barra || chave;
    // Espera a barrinha montar o conteúdo antes de rolar.
    setTimeout(() => {
      secoesRef.current[alvo]?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 60);
  };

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

  // ── Reloginho da reserva (desenho da rodada das Reservas,
  // 24/12/2026, reaproveitado na lista única): chip compacto com
  // a contagem regressiva curta; só pra reserva CORRENDO. O
  // `agora` tica a cada 30s, então a contagem anda sozinha.
  const chipRelogioReserva = (r: ReservaCiclo) => {
    if (!reservaCorrendo(r.estadoCiclo)) return null;
    const falta = r.expiraEm - agora;
    const dados =
      falta > 0
        ? { texto: fmtDuracao(falta), classe: "bg-slate-100 text-slate-600" }
        : {
            texto: `vencida há ${fmtDuracao(-falta)}`,
            classe: "bg-red-50 text-red-600",
          };
    return (
      <span
        title={`Marcado ${fmtHora(r.criadaEm)} · vence ${fmtHora(new Date(r.expiraEm).toISOString())}`}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap tabular-nums ${dados.classe}`}
      >
        <Clock size={11} className="shrink-0" />
        {dados.texto}
      </span>
    );
  };

  // ── Estado de UMA marcação na lista única (reorganização
  // 24/12/2026): o estado é o do CICLO da reserva que a
  // marcação abriu (cicloDaMarcacao), no vocabulário dele:
  // aguardando mapa / reserva (correndo, com reloginho) ·
  // em negociação · vencida · confirmada · liberada. Sem
  // entrada no ciclo (toda marcação entra — é só a rede de
  // segurança), cai pra leitura direta do mapa.
  // INTEGRAÇÃO-AUDITORIA APLICADA: MarcacaoPainel.estadoCiclo
  // (o estado GRAVADO em mon_marcacoes) vem do GET /painel e é
  // PREFERIDO a esta derivação do cliente — o encaixe é aqui,
  // na primeira linha desta função. O ciclo do cliente segue
  // anexado quando existe (é dele o reloginho da linha). Sem
  // estado gravado, cai pra derivação do cliente, como antes.
  const estadoDaMarcacao = (
    m: MarcacaoPainel
  ): { texto: string; classe: string; ciclo?: ReservaCiclo } => {
    const ciclo = cicloDaMarcacao(m);
    switch (m.estadoCiclo) {
      case "aguardando_confirmacao":
        return {
          texto: m.tipo === "venda" ? "aguardando mapa" : "reserva",
          classe: "bg-amber-100 text-amber-800",
          ciclo,
        };
      case "em_negociacao":
        return {
          texto: "? em negociação",
          classe: "bg-amber-200 text-amber-900",
          ciclo,
        };
      case "confirmada":
        return {
          texto: "confirmada no mapa",
          classe: "bg-emerald-100 text-emerald-800",
          ciclo,
        };
      case "liberada":
        return {
          texto: "liberada",
          classe: "bg-slate-200 text-slate-600",
          ciclo,
        };
      case "cancelada":
        return {
          texto: "cancelada",
          classe: "bg-slate-100 text-slate-500",
          ciclo,
        };
      case "corrigida":
        return {
          texto: "corrigida",
          classe: "bg-slate-100 text-slate-500",
          ciclo,
        };
    }
    if (ciclo) {
      switch (ciclo.estadoCiclo) {
        case "em_negociacao":
          return {
            texto: "? em negociação",
            classe: "bg-amber-200 text-amber-900",
            ciclo,
          };
        case "ativa":
          return {
            texto: m.tipo === "venda" ? "aguardando mapa" : "reserva",
            classe: "bg-amber-100 text-amber-800",
            ciclo,
          };
        case "vencida":
          return {
            texto: "vencida — a confirmar",
            classe: "bg-red-100 text-red-700",
            ciclo,
          };
        case "confirmada":
          return {
            texto: "confirmada no mapa",
            classe: "bg-emerald-100 text-emerald-800",
            ciclo,
          };
        case "liberada":
          return {
            texto: "liberada",
            classe: "bg-slate-200 text-slate-600",
            ciclo,
          };
      }
    }
    if (confirmada(m))
      return {
        texto: "confirmado no mapa",
        classe: "bg-emerald-100 text-emerald-800",
      };
    return {
      texto: m.tipo === "venda" ? "aguardando mapa" : "reserva",
      classe: "bg-amber-100 text-amber-800",
    };
  };

  // Linha da lista ÚNICA de marcações (bloco 1) — e da expansão
  // de corretor no Ranking: hora · corretor · empreendimento ·
  // quadra/lote · texto · reloginho (se correndo) · estado.
  const linhaMarcacao = (m: MarcacaoPainel) => {
    const estado = estadoDaMarcacao(m);
    return (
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
              · {m.empreendimento} · Q{m.quadra} L{m.lote}
            </span>
          </span>
          <span className="block text-[12px] text-slate-500 italic truncate">
            “{m.texto}”
          </span>
        </span>
        {estado.ciclo && chipRelogioReserva(estado.ciclo)}
        <span
          className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${estado.classe}`}
          title={
            estado.ciclo?.estadoCiclo === "em_negociacao"
              ? ROTULO_EM_NEGOCIACAO_RESERVA
              : undefined
          }
        >
          {estado.texto}
        </span>
        <ChevronRight size={15} className="text-slate-300 shrink-0" />
      </button>
    );
  };

  // Linha de reserva MANUAL na lista única (não nasce de
  // mensagem — nasce do formulário do próprio bloco): mesmo
  // desenho da antiga seção Reservas, com estado + reloginho e
  // as ações do admin embaixo.
  const linhaReservaManual = (r: ReservaCiclo) => {
    const correndo = reservaCorrendo(r.estadoCiclo);
    const chip =
      r.estadoCiclo === "em_negociacao"
        ? {
            texto: `? ${ROTULO_EM_NEGOCIACAO_RESERVA}`,
            classe: "bg-amber-200 text-amber-900",
          }
        : r.estadoCiclo === "ativa"
          ? { texto: "ativa", classe: "bg-emerald-100 text-emerald-800" }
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
    return (
      <div
        key={`${r.chave}|${r.criadaEm}`}
        className="border-t border-slate-100"
      >
        <div className="w-full flex flex-col items-stretch gap-1.5 px-3 py-2 sm:flex-row sm:items-center sm:gap-2">
          <span className="min-w-0 sm:flex-1">
            <span className="block text-[12.5px] font-semibold text-slate-800 sm:truncate">
              {r.corretorNome} · {r.empreendimento}
            </span>
            <span className="block text-[12px] text-slate-500">
              Quadra {r.quadra} · Lote {r.lote} · pelo painel ·{" "}
              {fmtHora(r.criadaEm)}
            </span>
          </span>
          <span className="flex items-center gap-2">
            {chipRelogioReserva(r)}
            <span
              className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${chip.classe}`}
            >
              {chip.texto}
            </span>
          </span>
        </div>
        {isAdmin && correndo && (
          <div className="flex flex-wrap gap-1.5 px-3 pb-2.5">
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
          </div>
        )}
      </div>
    );
  };

  // (Os helpers das pastas por grupo — blocoGrupo, gruposMulti,
  // gruposOrfaos etc. — SAÍRAM na reorganização de 24/12/2026:
  // a aba Painel não organiza mais marcação por grupo; grupo se
  // escolhe na aba Configuração.)

  const nomesAoVivo = empreendimentosAoVivo.map((e) => e.nome);
  const opcoesEmpreendimento = [
    ...new Set([...empreendimentosPainel, ...nomesAoVivo]),
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
  // Marcações de venda do período AINDA aguardando o mapa: é o
  // que explica um "nada confirmado" verdadeiro pela regra (o
  // mapa do mesmo dia não confirma) — o bloco Marcações diz
  // isso em vez de um zero seco (reconciliação 23/12/2026).
  const aguardandoPeriodo = marcacoesPeriodo.filter(
    (m) => m.tipo === "venda" && !confirmada(m)
  ).length;

  // Cabeçalho de barrinha (reorganização 24/12/2026): título +
  // números-resumo + chevron; o conteúdo só existe com a barra
  // aberta. É o padrão que ele aprovou pras barrinhas. A ajuda
  // ("?") é um botão IRMÃO do botão principal (botão dentro de
  // botão não pode) — mora no canto do cabeçalho.
  const cabecalhoBarra = (props: {
    icone: React.ReactNode;
    titulo: string;
    resumo: React.ReactNode;
    aberto: boolean;
    onAlternar: () => void;
    badge?: number;
    badgeVermelho?: boolean;
    ajuda?: {
      aberto: boolean;
      onAlternar: () => void;
      rotulo: string;
    };
  }) => (
    <div className="flex items-stretch">
      <button
        type="button"
        onClick={props.onAlternar}
        aria-expanded={props.aberto}
        className="flex-1 min-w-0 flex items-center gap-2 px-3.5 py-3 text-left hover:bg-slate-50"
      >
        <span className="text-slate-500 shrink-0">{props.icone}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-wide text-slate-600">
            {props.titulo}
            {props.badge != null && props.badge > 0 && (
              <span
                className={`text-[10px] font-black text-white rounded-full px-2 py-0.5 ${props.badgeVermelho ? "bg-red-600" : "bg-slate-500"}`}
              >
                {props.badge}
              </span>
            )}
          </span>
          <span className="block text-[12px] text-slate-500 truncate">
            {props.resumo}
          </span>
        </span>
        <ChevronRight
          size={17}
          className={`text-slate-300 shrink-0 transition-transform ${props.aberto ? "rotate-90" : ""}`}
        />
      </button>
      {props.ajuda && (
        <button
          type="button"
          onClick={props.ajuda.onAlternar}
          aria-expanded={props.ajuda.aberto}
          aria-label={props.ajuda.rotulo}
          title={props.ajuda.rotulo}
          className="shrink-0 inline-flex items-start justify-center px-2.5 pt-3 text-slate-400 hover:text-slate-600"
        >
          <HelpCircle size={15} />
        </button>
      )}
    </div>
  );

  // Resumo do cabeçalho do bloco Marcações: total do período +
  // correndo + a próxima a vencer (o reloginho visível SEM abrir
  // a barrinha — ele cobrou "ver os lotes contando o tempo").
  const resumoMarcacoes = (() => {
    const partes = [
      `${marcacoesPeriodo.length} no período`,
      `${reservas.length} correndo`,
    ];
    const prox = reservas[0];
    if (prox) {
      const falta = prox.expiraEm - agora;
      partes.push(
        falta > 0
          ? `próxima vence em ${fmtDuracao(falta)}`
          : `vencida há ${fmtDuracao(-falta)}`
      );
    }
    return partes.join(" · ");
  })();

  // Lista única já com o filtro dos chips aplicado.
  const itensMarcacoesFiltrados =
    filtroEmpMarcacoes === "TODOS"
      ? itensMarcacoes
      : itensMarcacoes.filter((item) =>
          item.tipo === "grupo"
            ? item.m.empreendimento === filtroEmpMarcacoes
            : item.r.empreendimento === filtroEmpMarcacoes
        );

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
          {/* INTEGRAÇÃO-AUDITORIA APLICADA (carimbo "atualizado
              às"): a última leitura bem-sucedida, logo abaixo do
              subtítulo — retrato velho nunca mais passa por
              atual. */}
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
          23/12/2026). Na reorganização este bloco NÃO mudou:
          é o índice do agente; as decisões de duplicidade e
          revisão moram na barrinha logo abaixo. ── */}
      <BlocoAgente
        isAdmin={isAdmin}
        alertasBase={alertasAgente}
        onIrPara={irPara}
        onAbrirConfiguracao={abrirConfiguracao}
      />

      {/* ── BARRINHA DE ALERTAS: duplicidades e revisão ─────
          Fechada por padrão; o cabeçalho carrega a contagem de
          abertos. Aberta, é onde a decisão acontece: os botões
          de estado da duplicidade, o histórico das resolvidas,
          a lista da revisão gravada e a classificação das
          mensagens MULTI (RevisaoLive, só admin). */}
      <section
        ref={(el) => {
          secoesRef.current.alertas = el;
          secoesRef.current.duplicidades = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        {cabecalhoBarra({
          icone: <AlertTriangle size={15} />,
          titulo: "Duplicidades e revisão",
          resumo:
            dupsPendentes.length + revisaoBanco.length === 0
              ? "Nenhuma duplicidade nem revisão aberta"
              : `${dupsPendentes.length + revisaoBanco.length} aberto(s) pra decidir`,
          aberto: barraAberta.alertas,
          onAlternar: () => alternarBarra("alertas"),
          badge: dupsPendentes.length + revisaoBanco.length,
          badgeVermelho: true,
        })}
        {barraAberta.alertas && (
          <>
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
            {/* ── Revisão gravada (mon_alertas): as mensagens que
                o motor separou e ficaram gravadas aguardando a
                classificação do Rafael — a lista vem do banco
                (GET /painel → alertas), não só da memória da
                sessão. ── */}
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
            {/* Classificação das mensagens MULTI sem nome de
                empreendimento (a antiga área de Revisão dos
                grupos MULTI — saiu de lá na reorganização: a
                decisão de revisão mora nesta barrinha). */}
            {isAdmin && (
              <div className="px-3.5 py-3 border-t border-slate-100">
                <RevisaoLive />
              </div>
            )}
          </>
        )}
      </section>

      {/* ── BLOCO 1 · MARCAÇÕES DE LOTES ────────────────────
          O histórico ÚNICO: toda marcação do período (grupo e
          manual) numa lista só, com o estado de cada uma;
          correndo = reserva com o reloginho. Filtro por
          empreendimento em chips — filtro, não pasta. */}
      <section
        ref={(el) => {
          secoesRef.current.marcacoes = el;
          secoesRef.current.reservas = el;
          secoesRef.current.empreendimentos = el;
          secoesRef.current.vendidos = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        {cabecalhoBarra({
          icone: <Flag size={15} />,
          titulo: "Marcações de lotes",
          resumo: resumoMarcacoes,
          aberto: barraAberta.marcacoes,
          onAlternar: () => alternarBarra("marcacoes"),
          ajuda: {
            aberto: ajudaReservas,
            onAlternar: () => setAjudaReservas((v) => !v),
            rotulo: "Como funcionam as reservas",
          },
        })}
        {barraAberta.marcacoes && (
          <>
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
            <div className="flex gap-1.5 px-3.5 pb-2 overflow-x-auto">
              {["TODOS", ...empreendimentosPainel].map((emp) => (
                <button
                  key={emp}
                  type="button"
                  onClick={() => setFiltroEmpMarcacoes(emp)}
                  className={`rounded-full px-3 py-1 text-[12px] font-semibold whitespace-nowrap border ${
                    filtroEmpMarcacoes === emp
                      ? "bg-[#1a3009] text-white border-[#1a3009]"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  {emp === "TODOS" ? "Todos" : emp}
                </button>
              ))}
            </div>
            {aguardandoPeriodo > 0 && (
              <p className="px-3.5 pb-2 text-[11.5px] text-slate-400">
                {aguardandoPeriodo} venda(s) marcada(s) seguem aguardando o mapa de amanhã — pela regra, o mapa do mesmo dia não confirma venda; a confirmação entra quando chegar o mapa atualizado de um dia posterior.
              </p>
            )}
            {itensMarcacoesFiltrados.length === 0 ? (
              <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
                Nenhuma marcação neste período
                {filtroEmpMarcacoes !== "TODOS"
                  ? ` em ${filtroEmpMarcacoes}`
                  : ""}
                .
              </p>
            ) : (
              itensMarcacoesFiltrados.map((item) =>
                item.tipo === "manual" ? (
                  linhaReservaManual(item.r)
                ) : (
                  <div key={item.m.id}>
                    {linhaMarcacao(item.m)}
                    {isAdmin &&
                      (() => {
                        const ciclo = cicloDaMarcacao(item.m);
                        if (!ciclo || !reservaCorrendo(ciclo.estadoCiclo))
                          return null;
                        return (
                          <div className="flex flex-wrap gap-1.5 px-3 pb-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                void liberarReserva(
                                  ciclo,
                                  ciclo.estadoCiclo === "vencida"
                                    ? "Reserva vencida — lote liberado pelo admin"
                                    : "Reserva liberada pelo admin"
                                )
                              }
                              className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold bg-white border border-slate-300 text-slate-600"
                            >
                              Liberar lote
                            </button>
                          </div>
                        );
                      })()}
                  </div>
                )
              )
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
          </>
        )}
      </section>

      {/* ── BLOCO 2 · RANKING GERAL ─────────────────────────
          Todos os corretores do ranking (geral ou por
          empreendimento, nos chips); tocar num corretor abre a
          lista dos lotes que ele marcou. */}
      <section
        ref={(el) => {
          secoesRef.current.ranking = el;
          secoesRef.current.classificacao = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        {cabecalhoBarra({
          icone: <Trophy size={15} />,
          titulo: "Ranking geral",
          resumo:
            resumoRanking.corretores === 0
              ? "Nenhuma marcação registrada ainda"
              : `${resumoRanking.corretores} corretor(es) · ${resumoRanking.confirmadasHoje} confirmada(s) hoje · ${resumoRanking.aguardando} aguardando mapa`,
          aberto: barraAberta.ranking,
          onAlternar: () => alternarBarra("ranking"),
          ajuda: {
            aberto: ajudaClassif,
            onAlternar: () => setAjudaClassif((v) => !v),
            rotulo: "Como conta a classificação",
          },
        })}
        {barraAberta.ranking && (
          <>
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
            {ajudaClassif && (
              <p className="px-3.5 pb-2 text-[11.5px] text-slate-400">
                Só conta quando o mapa oficial mostra o lote em vermelho.
                Marcação sem mapa novo em até 4h não penaliza — fica em
                “aguardando mapa”.
              </p>
            )}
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
          </>
        )}
      </section>

      {/* ── BLOCO 3 · MAPAS ─────────────────────────────────
          Monitorar os mapas disponíveis: o vigente de cada
          empreendimento (qual é, quando chegou, o estado da
          leitura e o que ele confirmou/liberou). O histórico
          de atualizações vive aqui dentro — e a fila completa
          de PDFs segue a um toque, recolhida, só admin. O id
          "mon-historico-pdfs" continua aqui: é o destino dos
          alertas de PDF do BlocoAgente. */}
      <section
        id="mon-historico-pdfs"
        ref={(el) => {
          secoesRef.current.mapas = el;
        }}
        className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden scroll-mt-4"
      >
        {cabecalhoBarra({
          icone: <MapPin size={15} />,
          titulo: "Mapas",
          resumo:
            mapasBloco.length === 0
              ? "Nenhum mapa vigente ainda"
              : `${mapasBloco.length} empreendimento(s) com mapa vigente${ultimoMapaBloco?.chegouEm ? ` · último: ${ultimoMapaBloco.empreendimento} ${fmtHora(ultimoMapaBloco.chegouEm)}` : ""}`,
          aberto: barraAberta.mapas,
          onAlternar: () => alternarBarra("mapas"),
        })}
        {barraAberta.mapas && (
          <>
            {isAdmin && pdfsMapas.estado === "indisponivel" && pdfsMapas.mensagem && (
              <p className="px-3.5 pb-2 text-[12px] text-slate-400">
                {pdfsMapas.mensagem}
              </p>
            )}
            {mapasBloco.length === 0 ? (
              <p className="px-3.5 pb-3.5 text-[12.5px] text-slate-400">
                Nenhum mapa recebido pelos grupos ainda. Quando um PDF de
                mapa chegar num grupo monitorado, o vigente de cada
                empreendimento aparece aqui.
              </p>
            ) : (
              mapasBloco.map((linha) => {
                const chipLeitura =
                  linha.estadoLeitura === "lido"
                    ? {
                        texto: "lido pelo servidor",
                        classe: "bg-emerald-100 text-emerald-800",
                      }
                    : linha.estadoLeitura === "aguardando"
                      ? {
                          texto: "aguardando leitura",
                          classe: "bg-amber-100 text-amber-800",
                        }
                      : linha.estadoLeitura === "aguardando_conexao"
                        ? {
                            texto: "aguardando conexão",
                            classe: "bg-slate-200 text-slate-600",
                          }
                        : linha.estadoLeitura === "erro"
                          ? {
                              texto: "com erro na leitura",
                              classe: "bg-red-100 text-red-700",
                            }
                          : {
                              texto: "mapa vigente",
                              classe: "bg-slate-200 text-slate-600",
                            };
                return (
                  <div
                    key={linha.empreendimento}
                    className="border-t border-slate-100 px-3.5 py-2.5"
                  >
                    <p className="flex items-center gap-2">
                      <span className="flex-1 min-w-0 text-[13.5px] font-bold text-slate-900 truncate">
                        {linha.empreendimento}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold whitespace-nowrap ${chipLeitura.classe}`}
                      >
                        {chipLeitura.texto}
                      </span>
                    </p>
                    <p className="text-[12px] text-slate-500">
                      {linha.nomeArquivo
                        ? `${linha.nomeArquivo} · `
                        : ""}
                      {linha.chegouEm
                        ? `chegou ${fmtHora(linha.chegouEm)}`
                        : "chegada sem registro"}
                      {linha.versoes > 1
                        ? ` · ${linha.versoes} versões recebidas`
                        : ""}
                    </p>
                    <p className="text-[12px] text-slate-500">
                      {linha.confirmadas} confirmada(s) · {linha.liberadas}{" "}
                      liberada(s) por este mapa
                    </p>
                  </div>
                );
              })
            )}
            {pdfsMapas.estado === "ok" && pdfsMapas.itens.length > 0 && (
              <div className="border-t border-slate-100">
                <p className="px-3.5 pt-2.5 pb-1 text-[11.5px] font-bold uppercase tracking-wide text-slate-400">
                  Histórico de atualizações
                </p>
                <div className="divide-y divide-slate-100">
                  {montarHistoricoAtualizacoes(pdfsMapas.itens)
                    .slice(0, 8)
                    .map((h) => (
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
                {pdfsMapas.itens.length > 8 && (
                  <p className="px-3.5 py-2 text-[11.5px] text-slate-400">
                    E mais {pdfsMapas.itens.length - 8} registro(s) — a
                    lista completa fica na fila de PDFs, no botão abaixo.
                  </p>
                )}
              </div>
            )}
            {isAdmin && (
              <div className="px-3.5 pb-3.5 pt-1">
                <button
                  type="button"
                  onClick={() => setFilaMapasAberta((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 px-3.5 py-2 text-[12px] font-bold active:scale-95 transition-all"
                >
                  {filaMapasAberta
                    ? "Recolher a fila de PDFs"
                    : "Abrir a fila completa de PDFs"}
                  <ChevronRight
                    size={13}
                    className={
                      filaMapasAberta
                        ? "rotate-90 transition-transform"
                        : "transition-transform"
                    }
                  />
                </button>
                {filaMapasAberta && (
                  <div className="mt-3">
                    <FilaPdfs />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </section>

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
