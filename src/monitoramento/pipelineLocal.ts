// ─────────────────────────────────────────────────────────────────────────────
// Monitoramento — FIAÇÃO LOCAL das telas com o motor (modo relatório, sem
// banco). Enquanto a migration 002 não é aplicada e a Evolution não é
// conectada, a aba roda o motor DE VERDADE (processarMensagens +
// cruzarComMapa + gerarRelatorioCruzamentoMapa) sobre:
//   • as mensagens de demonstração do grupo REALIZA ALENQUER (os dois casos
//     reais de duplicidade do Paes de Carvalho — Q16 L06 e Q33 L14 — com os
//     textos/horários do protótipo aprovado), e
//   • o retrato atual do cadastro (bolinhas.json, pontos oficiais reais).
// Nada aqui grava em banco: alertas e configurações vivem em estado local
// (localStorage), rotulados como locais até o banco existir.
// ─────────────────────────────────────────────────────────────────────────────

import {
  CONFIG_PADRAO,
  chaveLote,
  cruzarComMapa,
  processarMensagens,
  statusEhVermelho,
  type ConfigMonitoramento,
  type Marcacao,
  type MensagemEntrada,
  type PontoOficial,
} from "./motor";
import type { LeituraLote } from "./leitorMapa";
import {
  gerarRelatorioCruzamentoMapa,
  type RelatorioCruzamentoMapa,
} from "./relatorioMapa";
import { perfilLegendaPara } from "./calibracaoMapa";
import type {
  AlertaMon,
  BolinhasPorMapa,
  FichaLote,
  PontoBruto,
  StatusAlerta,
} from "./dados";
import { GRUPOS_MONITORADOS, lerAlertasSalvos } from "./dados";

// ── Mensagens de demonstração do grupo (casos reais do Paes) ────────────────

function hojeAs(hora: number, minuto: number): Date {
  const d = new Date();
  d.setHours(hora, minuto, 0, 0);
  return d;
}

function horaCurta(d: Date): string {
  return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export const GRUPO_DEMO_ID = "realiza-alenquer";
export const EMPREENDIMENTO_DEMO = "PAES DE CARVALHO";

export const MENSAGENS_GRUPO_DEMO: MensagemEntrada[] = [
  { id: "demo-1", grupoId: GRUPO_DEMO_ID, remetenteNome: "Rafael Tavares", texto: "Q16 L06 reservado para Cristiane", dataHora: hojeAs(10, 0) },
  { id: "demo-2", grupoId: GRUPO_DEMO_ID, remetenteNome: "Daniel Andrade", texto: "Q16 L06 vendido para Ruthe", dataHora: hojeAs(10, 38) },
  { id: "demo-3", grupoId: GRUPO_DEMO_ID, remetenteNome: "Daniel Andrade", texto: "Q33 L14 reservado para Gildo", dataHora: hojeAs(11, 5) },
  { id: "demo-4", grupoId: GRUPO_DEMO_ID, remetenteNome: "Rafael Tavares", texto: "Q33 L14 vendido para Marcos", dataHora: hojeAs(11, 57) },
  { id: "demo-5", grupoId: GRUPO_DEMO_ID, remetenteNome: "Rafael Tavares", texto: "Q16 L03 vendido para Dozineide", dataHora: hojeAs(9, 12) },
  { id: "demo-6", grupoId: GRUPO_DEMO_ID, remetenteNome: "Rafael Tavares", texto: "Q17 L11 vendido para Gildo", dataHora: hojeAs(9, 40) },
];

// ── Marcações aguardando confirmação (demonstração do cronômetro) ───────────
// Marcações de demonstração AINDA dentro do prazo de confirmação, com
// horários relativos ao momento em que a tela abre — é o que alimenta o
// cronômetro de contagem regressiva (Alertas, Painel e ficha do lote).
// São os mesmos casos reais do Paes (Gildo Q33 L14, Cristiane Q16 L06).
// Quando a conexão viva existir, esta lista vem das marcações reais do
// banco (mon_marcacoes em "aguardando_confirmacao").

export interface MarcacaoAguardando {
  id: string;
  empreendimento: string;
  quadra: string;
  lote: string;
  corretorNome: string;
  clienteNome: string | null;
  /** Quando a marcação foi feita (o prazo corre a partir daqui). */
  marcadaEmISO: string;
  textoOriginal: string;
}

const agoraDemoMs = Date.now();

export const AGUARDANDO_DEMO: MarcacaoAguardando[] = [
  {
    id: "aguardando-paes-33-14",
    empreendimento: "PAES DE CARVALHO",
    quadra: "33",
    lote: "14",
    corretorNome: "Daniel Andrade",
    clienteNome: "Gildo",
    // 1h25 atrás → no prazo padrão de 4h, faltam 2h35.
    marcadaEmISO: new Date(agoraDemoMs - 85 * 60_000).toISOString(),
    textoOriginal: "Q33 L14 reservado para Gildo",
  },
  {
    id: "aguardando-paes-16-06",
    empreendimento: "PAES DE CARVALHO",
    quadra: "16",
    lote: "06",
    corretorNome: "Rafael Tavares",
    clienteNome: "Cristiane",
    // 3h50 atrás → no prazo padrão de 4h, faltam 10 minutos (urgente).
    marcadaEmISO: new Date(agoraDemoMs - 230 * 60_000).toISOString(),
    textoOriginal: "Q16 L06 reservado para Cristiane",
  },
];

// ── Configuração local do monitoramento ─────────────────────────────────────

export interface ConfigLocalMon {
  reservaModo: "horas" | "dias" | "fim_do_dia";
  reservaValor: number;
  prazoConfirmacaoHoras: number;
  /** Cor de "disponível" por mapa ("verde" | "azul"); sem registro, vale o perfil do empreendimento. */
  disponivelPorMapa: Record<string, "verde" | "azul">;
}

export const CONFIG_LOCAL_PADRAO: ConfigLocalMon = {
  reservaModo: CONFIG_PADRAO.reservaValidade.modo,
  reservaValor: CONFIG_PADRAO.reservaValidade.valor,
  prazoConfirmacaoHoras: CONFIG_PADRAO.prazoConfirmacaoHoras,
  disponivelPorMapa: {},
};

const CHAVE_CONFIG = "monitoramento_config_v1";

export function lerConfigLocal(): ConfigLocalMon {
  try {
    const bruto = localStorage.getItem(CHAVE_CONFIG);
    if (bruto) {
      const c = JSON.parse(bruto) as Partial<ConfigLocalMon>;
      return {
        reservaModo: c.reservaModo ?? CONFIG_LOCAL_PADRAO.reservaModo,
        reservaValor: typeof c.reservaValor === "number" ? c.reservaValor : CONFIG_LOCAL_PADRAO.reservaValor,
        prazoConfirmacaoHoras:
          typeof c.prazoConfirmacaoHoras === "number" ? c.prazoConfirmacaoHoras : CONFIG_LOCAL_PADRAO.prazoConfirmacaoHoras,
        disponivelPorMapa: c.disponivelPorMapa ?? {},
      };
    }
  } catch {
    /* ignora */
  }
  return CONFIG_LOCAL_PADRAO;
}

export function salvarConfigLocal(config: ConfigLocalMon) {
  try {
    localStorage.setItem(CHAVE_CONFIG, JSON.stringify(config));
  } catch {
    /* ignora */
  }
}

// ── Conexão do WhatsApp + grupos pretendidos (estado local) ─────────────────
// A conexão viva (Evolution API) ainda não existe. O que mora aqui é o
// NÚMERO que será conectado e as INTENÇÕES de grupo cadastradas na aba
// Monitor (seção "Grupos monitorados"). Quando a Evolution conectar, a
// lista real de grupos vem da conta e estas intenções são casadas pelo
// nome do grupo — nada aqui finge uma conexão que não aconteceu.

export const NUMERO_WHATSAPP_PADRAO = "+55 93 99233-2012";

const CHAVE_NUMERO_WHATSAPP = "monitoramento_numero_whatsapp_v1";

export function lerNumeroWhatsapp(): string {
  try {
    const bruto = localStorage.getItem(CHAVE_NUMERO_WHATSAPP);
    if (bruto && bruto.trim()) return bruto;
  } catch {
    /* ignora */
  }
  return NUMERO_WHATSAPP_PADRAO;
}

export function salvarNumeroWhatsapp(numero: string) {
  try {
    localStorage.setItem(CHAVE_NUMERO_WHATSAPP, numero);
  } catch {
    /* ignora */
  }
}

export interface GrupoIntencao {
  id: string;
  nome: string;
  empreendimento: string;
  monitorar: boolean;
}

export const GRUPOS_INTENCAO_PADRAO: GrupoIntencao[] = GRUPOS_MONITORADOS.map((g, i) => ({
  id: `grupo-intencao-${i + 1}`,
  nome: g.grupo,
  empreendimento: g.empreendimento,
  monitorar: true,
}));

const CHAVE_GRUPOS_INTENCAO = "monitoramento_grupos_intencao_v1";

export function lerGruposIntencao(): GrupoIntencao[] {
  try {
    const bruto = localStorage.getItem(CHAVE_GRUPOS_INTENCAO);
    if (bruto) {
      const lista = JSON.parse(bruto) as GrupoIntencao[];
      if (Array.isArray(lista)) {
        return lista
          .filter(
            (g) => g && typeof g.nome === "string" && typeof g.empreendimento === "string"
          )
          .map((g, i) => ({
            id: typeof g.id === "string" && g.id ? g.id : `grupo-intencao-${i + 1}`,
            nome: g.nome,
            empreendimento: g.empreendimento,
            monitorar: g.monitorar !== false,
          }));
      }
    }
  } catch {
    /* ignora */
  }
  return GRUPOS_INTENCAO_PADRAO;
}

export function salvarGruposIntencao(grupos: GrupoIntencao[]) {
  try {
    localStorage.setItem(CHAVE_GRUPOS_INTENCAO, JSON.stringify(grupos));
  } catch {
    /* ignora */
  }
}

// ── Modo demonstração da conexão (SIMULAÇÃO visual, pedido do Rafael) ──────
// Em 19/12/2026 o Rafael pediu para ver o sistema "como se já tivesse
// conectado" com a Evolution — com os grupos reais da imobiliária — "pelo
// menos para eu ver o visual: como é que funciona a conexão, como a gente
// conecta". É uma camada VISUAL sobre as seções Conexão/Grupos da aba
// Monitor, sempre com o selo SIMULAÇÃO bem visível: NADA aqui é conexão
// real, nenhum dado sai do aparelho e a regra de somente leitura segue
// intacta. Desligando o interruptor, a aba volta ao estado real ("Não
// conectado — aguardando o servidor"). Ligado por padrão nesta entrega,
// para ele abrir o app e ver o visual direto.

const CHAVE_MODO_DEMO_CONEXAO = "monitoramento_demo_conexao_v1";

export function lerModoDemoConexao(): boolean {
  try {
    const bruto = localStorage.getItem(CHAVE_MODO_DEMO_CONEXAO);
    if (bruto !== null) return bruto === "1";
  } catch {
    /* ignora */
  }
  return true; // ligado por padrão nesta entrega
}

export function salvarModoDemoConexao(ligado: boolean) {
  try {
    localStorage.setItem(CHAVE_MODO_DEMO_CONEXAO, ligado ? "1" : "0");
  } catch {
    /* ignora */
  }
}

export interface GrupoDemoConexao {
  id: string;
  /** Nome do grupo como o Rafael ditou (nomes reais da imobiliária). */
  nome: string;
  /** Empreendimento vinculado; null = "a definir". */
  empreendimento: string | null;
  /** Nota curta exibida sob o nome (ex.: é o grupo Agenda & Cadastros). */
  nota?: string;
  /** Rótulo do contador principal ("marcações hoje", "cadastros hoje"). */
  rotuloContador: string;
  /**
   * Marcações/cadastros de hoje na simulação; null = derivar do pipeline
   * demo na tela (grupo REALIZA: mensagens demo de hoje).
   */
  marcacoesHoje: number | null;
  /** Alertas pendentes na simulação; null = derivar dos alertas do Paes. */
  alertasPendentes: number | null;
}

export const GRUPOS_DEMO_CONEXAO: GrupoDemoConexao[] = [
  {
    id: "demo-realiza-alenquer",
    nome: "REALIZA ALENQUER",
    empreendimento: "PAES DE CARVALHO",
    rotuloContador: "marcações hoje",
    marcacoesHoje: null,
    alertasPendentes: null,
  },
  {
    id: "demo-geoflorestal-cadastro",
    nome: "GRUPO GEOFLORESTAL CADASTRO",
    empreendimento: "PAES DE CARVALHO",
    nota: "É o grupo Agenda & Cadastros",
    rotuloContador: "cadastros hoje",
    marcacoesHoje: 3,
    alertasPendentes: 0,
  },
  {
    id: "demo-base-geo-florestal",
    nome: "BASE GEO FLORESTAL",
    empreendimento: null,
    rotuloContador: "marcações hoje",
    marcacoesHoje: 0,
    alertasPendentes: 0,
  },
  {
    id: "demo-exclusivo-geo-florestal",
    nome: "GRUPO EXCLUSIVO GEO FLORESTAL",
    empreendimento: null,
    rotuloContador: "marcações hoje",
    marcacoesHoje: 0,
    alertasPendentes: 0,
  },
];

/** Nomes (normalizados) que a demonstração já cobre — as intenções com
 *  estes nomes não se repetem na lista de intenções com a demo ligada. */
export const NOMES_COBERTOS_DEMO = new Set([
  "REALIZA ALENQUER",
  "AGENDA & CADASTROS",
  "GRUPO GEOFLORESTAL CADASTRO",
]);

const CHAVE_DEMO_GRUPOS_MONITORAR = "monitoramento_demo_grupos_monitorar_v1";

export function lerDemoGruposMonitorar(): Record<string, boolean> {
  const padrao: Record<string, boolean> = {};
  for (const g of GRUPOS_DEMO_CONEXAO) padrao[g.id] = true;
  try {
    const bruto = localStorage.getItem(CHAVE_DEMO_GRUPOS_MONITORAR);
    if (bruto) {
      const salvo = JSON.parse(bruto) as Record<string, boolean>;
      if (salvo && typeof salvo === "object") {
        for (const g of GRUPOS_DEMO_CONEXAO) {
          if (typeof salvo[g.id] === "boolean") padrao[g.id] = salvo[g.id];
        }
      }
    }
  } catch {
    /* ignora */
  }
  return padrao;
}

export function salvarDemoGruposMonitorar(mapa: Record<string, boolean>) {
  try {
    localStorage.setItem(CHAVE_DEMO_GRUPOS_MONITORAR, JSON.stringify(mapa));
  } catch {
    /* ignora */
  }
}

export function configParaMotor(config: ConfigLocalMon): ConfigMonitoramento {
  return {
    reservaValidade: { modo: config.reservaModo, valor: config.reservaValor },
    prazoConfirmacaoHoras: config.prazoConfirmacaoHoras,
  };
}

// ── Cores do mapa pelo perfil de legenda do empreendimento ──────────────────

export interface CoresMapa {
  disponivel: string;
  reservado: string;
  vendido: string;
  /** "azul" | "verde" — a cor de disponível que vale para este mapa. */
  corDisponivelNome: "verde" | "azul";
  /** Frase curta da legenda (ex.: "disponível é AZUL neste mapa"). */
  legendaTexto: string;
}

const HEX_DISPONIVEL: Record<"verde" | "azul", string> = {
  verde: "#22c55e",
  azul: "#2563eb",
};

export function coresDoMapa(nomeMapa: string, config: ConfigLocalMon): CoresMapa {
  const perfil = perfilLegendaPara(nomeMapa);
  const nome = config.disponivelPorMapa[nomeMapa] ?? perfil.corDisponivel;
  return {
    disponivel: HEX_DISPONIVEL[nome],
    reservado: perfil.hexReservado ?? "#f59e0b",
    vendido: perfil.hexVendido,
    corDisponivelNome: nome,
    legendaTexto:
      nome === "azul"
        ? "neste mapa, disponível é AZUL (perfil do empreendimento)"
        : "neste mapa, disponível é VERDE (perfil do empreendimento)",
  };
}

// ── Pipeline local: mensagens → motor → alertas/fichas ──────────────────────

export function converterPontos(pontos: PontoBruto[]): PontoOficial[] {
  return pontos.map((p) => ({
    quadra: p[0],
    lote: p[1],
    status: p[2],
    xPercent: p[3],
    yPercent: p[4],
  }));
}

export interface PipelineLocal {
  marcacoes: Marcacao[];
  /** Alertas gerados pelo motor (duplicidades reais do Paes), já no formato da tela. */
  alertas: AlertaMon[];
  /** Fichas "só marcação" derivadas das marcações do motor, por mapa → chave. */
  fichasMarcacao: Record<string, Record<string, FichaLote>>;
}

export function rodarPipelineLocal(
  dados: BolinhasPorMapa | null,
  configMotor: ConfigMonitoramento
): PipelineLocal {
  const proc = processarMensagens(MENSAGENS_GRUPO_DEMO, configMotor);
  const pontosPaes = dados ? converterPontos(dados[EMPREENDIMENTO_DEMO] ?? []) : [];
  // Cruzamento com os pontos oficiais do Paes (quando já carregados).
  const cruz = cruzarComMapa(proc.marcacoes, pontosPaes, configMotor, {});
  const marcacaoPorId = new Map(cruz.marcacoes.map((m) => [m.id, m]));

  const alertasDup: AlertaMon[] = cruz.alertas
    .filter((a) => a.tipo === "duplicidade")
    .map((a) => ({
      id: `motor-duplicidade-${a.chave}`,
      tipo: "duplicidade" as const,
      empreendimento: EMPREENDIMENTO_DEMO,
      quadra: a.quadra,
      lote: a.lote,
      resumo: a.resumo,
      mensagens: a.marcacaoIds
        .map((id) => marcacaoPorId.get(id))
        .filter((m): m is Marcacao => !!m)
        .map((m) => ({
          autor: m.corretorNome,
          texto: m.textoOriginal,
          hora: horaCurta(m.dataHora),
        })),
      status: "pendente" as StatusAlerta,
    }));

  // ── Demonstração do LOTE LIVRE (Mararu Ville 2) ──────────────────────────
  // Uma marcação de demonstração num lote hoje disponível do Mararu 2,
  // feita 6h atrás, cruzada com um "mapa novo" de 1h atrás: com o prazo
  // padrão de 4h, o motor gera o alerta LOTE LIVRE de verdade (a marcação
  // não se confirmou e o lote voltou a ficar livre). Se o Rafael aumentar
  // o prazo nas Configurações para mais de 6h, o alerta some — é a regra
  // funcionando sobre a configuração dele.
  const alertasLivre: AlertaMon[] = [];
  const pontosMararu2 = dados?.["MARARU VILLE 2"];
  if (pontosMararu2) {
    const pontoLivre = pontosMararu2.find((p) => p[2] === "disponivel");
    if (pontoLivre) {
      const agora = new Date();
      const msgLivre: MensagemEntrada = {
        id: "demo-livre-1",
        grupoId: "grupo-mararu-ville-2",
        remetenteNome: "Rafael Sousa",
        texto: `Q${pontoLivre[0]} L${pontoLivre[1]} reservado para Marta`,
        dataHora: new Date(agora.getTime() - 6 * 3600_000),
      };
      const procLivre = processarMensagens([msgLivre], configMotor);
      const cruzLivre = cruzarComMapa(
        procLivre.marcacoes,
        converterPontos(pontosMararu2),
        configMotor,
        { ultimaVersaoMapaEm: new Date(agora.getTime() - 1 * 3600_000), agora }
      );
      const marcLivrePorId = new Map(cruzLivre.marcacoes.map((m) => [m.id, m]));
      for (const a of cruzLivre.alertas) {
        if (a.tipo !== "lote_livre") continue;
        alertasLivre.push({
          id: `motor-lote-livre-${a.chave}`,
          tipo: "lote_livre",
          empreendimento: "MARARU VILLE 2",
          quadra: a.quadra,
          lote: a.lote,
          resumo: a.resumo,
          mensagens: a.marcacaoIds
            .map((id) => marcLivrePorId.get(id))
            .filter((m): m is Marcacao => !!m)
            .map((m) => ({
              autor: m.corretorNome,
              texto: m.textoOriginal,
              hora: horaCurta(m.dataHora),
            })),
          status: "pendente" as StatusAlerta,
        });
      }
    }
  }

  const alertas: AlertaMon[] = [...alertasDup, ...alertasLivre];

  // Fichas de nível "só marcação" a partir das marcações vigentes do motor.
  const fichas: Record<string, FichaLote> = {};
  for (const m of cruz.marcacoes) {
    if (m.estado !== "aguardando_confirmacao" && m.estado !== "confirmada" && m.estado !== "vencida_a_confirmar") {
      continue;
    }
    const chave = chaveLote(m.quadra, m.lote);
    if (!fichas[chave]) {
      fichas[chave] = {
        nivel: "marcacao",
        corretor: m.corretorNome,
        cliente: m.clienteNome || "—",
        quando: `Hoje, às ${horaCurta(m.dataHora)}`,
      };
    }
  }

  return {
    marcacoes: cruz.marcacoes,
    alertas,
    fichasMarcacao: { [EMPREENDIMENTO_DEMO]: fichas },
  };
}

// ── Estado local dos alertas (resolvido/reaberto etc.) ──────────────────────

export interface StatusSalvoAlerta {
  status: StatusAlerta;
  resolvidoPor?: string;
  resolvidoQuando?: string;
}

const CHAVE_STATUS_ALERTAS = "monitoramento_alertas_status_v2";

/**
 * Status que o Rafael já deu aos alertas nesta prévia. Na primeira leitura,
 * migra o que estava salvo no formato antigo (lista completa de alertas),
 * casando por quadra/lote, para não perder resoluções já feitas.
 */
export function lerStatusAlertas(): Record<string, StatusSalvoAlerta> {
  try {
    const bruto = localStorage.getItem(CHAVE_STATUS_ALERTAS);
    if (bruto) {
      const mapa = JSON.parse(bruto);
      if (mapa && typeof mapa === "object") return mapa as Record<string, StatusSalvoAlerta>;
    }
  } catch {
    /* ignora */
  }
  const migrado: Record<string, StatusSalvoAlerta> = {};
  for (const a of lerAlertasSalvos()) {
    if (a.status !== "pendente") {
      migrado[`motor-duplicidade-${Number(a.quadra)}-${Number(a.lote)}`] = {
        status: a.status,
        resolvidoPor: a.resolvidoPor,
        resolvidoQuando: a.resolvidoQuando,
      };
    }
  }
  return migrado;
}

export function salvarStatusAlertas(mapa: Record<string, StatusSalvoAlerta>) {
  try {
    localStorage.setItem(CHAVE_STATUS_ALERTAS, JSON.stringify(mapa));
  } catch {
    /* ignora */
  }
}

// ── Relatório de cruzamento em modo demonstração ────────────────────────────

/**
 * Monta uma "leitura" a partir do retrato ATUAL do cadastro (cada lote lido
 * com a cor que o próprio cadastro mostra) e roda o relatório de cruzamento
 * de verdade. Serve para a tela de Relatórios demonstrar o formato e as três
 * listas sem nenhum mapa novo — rotulado como demonstração na tela.
 */
export function gerarRelatorioDemo(
  pontosBrutos: PontoBruto[],
  marcacoes: Marcacao[]
): RelatorioCruzamentoMapa {
  const pontos = converterPontos(pontosBrutos);
  const leitura: LeituraLote[] = pontos.map((p) => {
    const vermelho = statusEhVermelho(p.status);
    return {
      chave: chaveLote(p.quadra, p.lote),
      quadra: p.quadra,
      lote: p.lote,
      statusDetectado: p.status,
      statusFinal: p.status,
      simbolo: vermelho ? "V" : "D",
      contagem: { vermelho: 0, verdeAzul: 0, amarelo: 0, indefinidos: 0, total: 0 },
      confianca: "alta",
      precisaConferencia: false,
      corMedia: { r: 0, g: 0, b: 0 },
      distanciaMedia: 0,
    };
  });
  return gerarRelatorioCruzamentoMapa({
    leitura,
    cadastro: pontos,
    marcacoes,
    mapaMaisRecenteEm: null,
    totalEsperadoMapa: pontos.length,
  });
}

// ── Checklist honesto da conexão ────────────────────────────────────────────

export interface ItemChecklist {
  rotulo: string;
  estado: "pronto" | "pendente";
  detalhe: string;
}

export const CHECKLIST_CONEXAO: ItemChecklist[] = [
  {
    rotulo: "Motor de regras das marcações",
    estado: "pronto",
    detalhe: "Interpreta as mensagens, detecta duplicidade, vencimento de reserva e monta o ranking — testado.",
  },
  {
    rotulo: "Leitor de mapa calibrado",
    estado: "pronto",
    detalhe: "Prova de calibração: Mararu Ville 2 com 421/421 e Paes com 208/208 lotes lidos sem erro (mapa sintético).",
  },
  {
    rotulo: "Relatório de cruzamento (modo aprovação)",
    estado: "pronto",
    detalhe: "Três listas prontas na aba Relatórios; nada é gravado sem o seu ok.",
  },
  {
    rotulo: "Entrada de mensagens (webhook)",
    estado: "pronto",
    detalhe: "Montada no servidor e inerte: responde “aguardando conexão” até a Evolution existir.",
  },
  {
    rotulo: "Verificação Segura (MFA) da Oracle",
    estado: "pendente",
    detalhe: "Conta criada; falta concluir a ativação — a Oracle bloqueou tentativas em sequência em 19/12/2026.",
  },
  {
    rotulo: "Servidor Always Free na Oracle (São Paulo)",
    estado: "pendente",
    detalhe: "Criar depois do MFA, no plano gratuito.",
  },
  {
    rotulo: "Evolution API instalada no servidor",
    estado: "pendente",
    detalhe: "É quem lê os grupos como aparelho conectado, sem tela e sem enviar nada.",
  },
  {
    rotulo: "WhatsApp conectado (QR ou código pelo número)",
    estado: "pendente",
    detalhe: "Só o Rafael confirma no celular dele.",
  },
  {
    rotulo: "Migration 002 aplicada no Supabase",
    estado: "pendente",
    detalhe: "Arquivo pronto e revisado — aplicar só com o seu ok.",
  },
  {
    rotulo: "Grupos cadastrados (grupo → empreendimento)",
    estado: "pendente",
    detalhe: "REALIZA ALENQUER e Agenda & Cadastros → Paes de Carvalho, para começar.",
  },
  {
    rotulo: "Webhook da Evolution apontado + segredo",
    estado: "pendente",
    detalhe: "Último passo da ligação, depois que o servidor estiver no ar.",
  },
];
