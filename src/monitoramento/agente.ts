// ─────────────────────────────────────────────────────────────────────────────
// AGENTE DOS MAPAS — regras e cérebro de apresentação (Fase 1, 23/12/2026).
//
// O Rafael desenhou o agente assim: uma presença da Muse DENTRO do
// Monitoramento (o bloco "Agente dos mapas" no topo do Painel), com
// UMA função só — vigiar os grupos e cuidar das bolinhas: lote
// duplicado, reservas e vendidos. Esta fase entrega a TELA enxuta e
// deixa as regras escritas aqui; o MOTOR que executa sozinho
// (Evolution lendo os grupos em tempo real e gravando no
// cadastro-mãe) é a Fase 2, e o teste ao vivo é a Fase 3.
//
// REGRAS DO AGENTE (ditadas pelo Rafael em 23/12/2026 — NÃO mudar
// sem ele mandar):
//
//  1. GRUPOS: o agente só monitora os grupos LIBERADOS pelo Rafael
//     na seleção de grupos do Monitoramento (a mesma que alimenta
//     "Grupos ligados ao robô dos mapas"). Grupo fora da lista ele
//     NÃO lê, nem por engano — ver gruposMonitoradosDoAgente().
//  2. EMPREENDIMENTO PELO PDF: o agente usa inteligência pra
//     identificar QUAL É o empreendimento a partir do PDF/mapa
//     recebido no grupo. Mapa que ele NÃO entender (desenhado à mão,
//     foto torta, legenda fora do padrão) NÃO é marcado: vira
//     ALERTA pra decisão do Rafael.
//  3. PELA CONVERSA, o agente entende e age:
//       - marcação de lote (vendido ou reserva) → atualiza a bolinha
//         (vermelho = vendido; amarelo = reserva com o prazo
//         configurado correndo);
//       - mensagem APAGADA → desfaz a marcação que ela tinha feito
//         e manda o caso pra Revisão (regra que o motor já segue:
//         tipo REVOKE em motor.ts / webhook);
//       - LIBERAÇÃO de lote na conversa → o lote volta a ficar
//         disponível e sai das reservas correndo.
//  4. GRUPO MULTI (vários empreendimentos): a marcação só conta se
//     a mensagem NOMEAR o empreendimento; sem nome (ou ambígua),
//     vai pra Revisão e o mapa fica INTOCADO.
//  5. SOZINHO × SÓ ALERTA: o automático (marcar vendido, criar
//     reserva, atualizar bolinha de PDF legível) o agente faz
//     sozinho. Duplicidade, divergência com o mapa oficial e
//     liberação de lote ele SÓ ALERTA — a decisão é do Rafael, nos
//     botões que já existem no Painel (seção Duplicidades etc.).
//     Alerta de duplicidade NUNCA mostra nome de cliente: é
//     corretor × corretor.
//  6. CONEXÃO CAÍDA = agente cego: se a Evolution cair, o agente
//     para de enxergar os grupos e AVISA na tela — nunca finge que
//     está lendo.
// ─────────────────────────────────────────────────────────────────────────────

import { VINCULO_MULTI } from "./motor";
import type { EstadoReservaCiclo } from "./reservas";

/** As regras acima, em forma de configuração legível pela tela. */
export const REGRAS_AGENTE = {
  /** Só os grupos da seleção liberada pelo Rafael (regra 1). */
  somenteGruposLiberados: true,
  /** PDF/mapa não entendido NÃO é marcado: vira alerta (regra 2). */
  mapaNaoEntendidoViraAlerta: true,
  /** Mensagem apagada desfaz a marcação e vai pra Revisão (regra 3). */
  mensagemApagadaDesfazMarcacao: true,
  /** MULTI sem nomear o empreendimento: Revisão, mapa intocado (regra 4). */
  multiSemNomeVaiParaRevisao: true,
  /** Duplicidade/divergência/liberação: só alerta, decisão do Rafael (regra 5). */
  decisoesSomenteDoRafael: ["duplicidade", "divergencia_mapa", "liberacao"] as const,
  /** Alerta de duplicidade nunca carrega nome de cliente (regra 5). */
  duplicidadeSemNomeDeCliente: true,
} as const;

// ── Tipos (espelham o que o Painel e o servidor já produzem) ────────────────

/** Subconjunto de GET /api/monitoramento/conexao que o bloco usa. */
export interface ConexaoAgente {
  configurada: boolean;
  acessivel: boolean;
  conectado: boolean;
  estado: string;
  numero?: string;
  numeroPareado?: string;
  ultimaConexaoEm?: string;
}

export interface GrupoMonitoradoAgente {
  jid: string;
  nome: string;
  /** Nome do empreendimento vinculado, ou VINCULO_MULTI. */
  vinculo: string;
  /** Rótulo pronto pra tela ("Vários empreendimentos…" no MULTI). */
  rotuloVinculo: string;
}

export type TipoAlertaAgente =
  | "duplicidade"
  | "divergencia_mapa"
  | "reserva_vencendo"
  | "reserva_vencida"
  | "pdf_nao_identificado"
  | "pdf_falhou"
  | "pdf_aguardando_conexao"
  | "conexao_caida";

export interface AlertaAgente {
  id: string;
  tipo: TipoAlertaAgente;
  titulo: string;
  detalhe: string;
  /** Seção do Painel onde a decisão acontece ("" = sem destino). */
  secao: string;
  /** ISO do fato que gerou o alerta (pra ordenar/mostrar a hora). */
  quando?: string;
}

/** Item da fila de PDFs (mesmo formato de FilaPdfs/servidor). */
export interface ItemPdfAgente {
  id: string;
  grupoJid: string;
  grupoNome?: string;
  empreendimento?: string;
  identificadoPor?: string;
  nomeArquivo: string;
  recebidaEm: string;
  status: "pendente" | "processado" | "substituido";
  atual?: boolean;
  processadoEm?: string;
  arquivoSalvo: boolean;
  erroDownload?: string;
  /** Fase 2: quantas bolinhas o processamento deste PDF mudou. */
  bolinhasAtualizadas?: number;
}

export interface EntradaHistoricoPdf {
  id: string;
  quando: string;
  empreendimento: string;
  texto: string;
  /** true = é o mapa vigente daquele empreendimento. */
  atual: boolean;
}

// ── Formatação (America/Santarem, como o resto do Monitoramento) ────────────

export function fmtDataHoraAgente(iso?: string): string {
  if (!iso) return "sem registro";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "sem registro";
  const dia = d.toLocaleDateString("pt-BR", {
    timeZone: "America/Santarem",
    day: "2-digit",
    month: "2-digit",
  });
  const hora = d.toLocaleTimeString("pt-BR", {
    timeZone: "America/Santarem",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dia} às ${hora}`;
}

// ── Regra 1: grupos monitorados = SÓ os liberados ───────────────────────────

interface SelecaoGrupos {
  configurada: boolean;
  vinculos: Record<string, string>;
}
interface GrupoSelecionado {
  jid: string;
  nome: string;
  vinculo: string;
}
interface MarcacaoGrupo {
  grupoJid: string;
  grupoNome: string;
}

/**
 * A lista que o agente enxerga. Sai EXATAMENTE da seleção salva
 * (selecao.vinculos): grupo que não está lá não entra, mesmo que
 * tenha marcação antiga ou apareça na lista real de grupos.
 * Nome: o resolvido pelo servidor (gruposSel) manda; depois o nome
 * visto nas marcações; por último "Grupo · final XXXX" (nunca o
 * seco "Grupo", correção de 23/12/2026).
 */
export function gruposMonitoradosDoAgente(
  selecao: SelecaoGrupos,
  gruposSel: GrupoSelecionado[],
  marcacoes: MarcacaoGrupo[]
): GrupoMonitoradoAgente[] {
  const nomePorJid = new Map<string, string>();
  for (const m of marcacoes) {
    if (m.grupoJid && m.grupoNome && !nomePorJid.has(m.grupoJid)) {
      nomePorJid.set(m.grupoJid, m.grupoNome);
    }
  }
  for (const g of gruposSel) {
    if (g.jid && g.nome) nomePorJid.set(g.jid, g.nome);
  }
  return Object.entries(selecao.vinculos || {}).map(([jid, vinculo]) => {
    const nome =
      nomePorJid.get(jid) ||
      `Grupo · final ${String(jid).replace(/\D/g, "").slice(-4) || "????"}`;
    return {
      jid,
      nome,
      vinculo,
      rotuloVinculo:
        vinculo === VINCULO_MULTI
          ? "Vários empreendimentos (identificar na mensagem)"
          : vinculo,
    };
  });
}

// ── Alertas pra decidir ──────────────────────────────────────────────────────

interface LadoDupAgente {
  corretorNome: string;
  dataHora: string;
  grupoNome: string;
}
interface DuplicidadeAgente {
  id: string;
  tipo: "dois_corretores" | "ja_vendido_no_mapa";
  empreendimento: string;
  quadra: string;
  lote: string;
  lados: LadoDupAgente[];
  diferencaMin?: number;
}
interface ReservaAgente {
  empreendimento: string;
  quadra: string;
  lote: string;
  corretorNome: string;
  criadaEm: string;
  expiraEm: number;
  /** Estado no ciclo de vida da reserva (regra 23/12/2026). Quando
   *  presente: "liberada"/"confirmada" não alertam nunca;
   *  "em_negociacao" só alerta na janela de aviso (vencendo);
   *  "vencida" (sem mapa novo) mantém o alerta de vencida. */
  estado?: EstadoReservaCiclo;
}

/**
 * Monta os alertas que precisam do Rafael a partir do que o Painel
 * já computou. Duplicidade e divergência reusam o estado/decisão da
 * seção Duplicidades (status "pendente"/"aguardando" = ainda
 * esperando ele). Reserva só alerta quando está VENCIDA ou dentro
 * da janela de aviso configurada (avisoReservaMin) — reserva longe
 * do prazo NÃO é alerta. Nenhum alerta carrega nome de cliente.
 */
export function montarAlertasAgente({
  duplicidades,
  statusDup,
  reservas,
  agoraMs,
  avisoReservaMin,
}: {
  duplicidades: DuplicidadeAgente[];
  statusDup: (d: DuplicidadeAgente) => string;
  reservas: ReservaAgente[];
  agoraMs: number;
  avisoReservaMin: number;
}): AlertaAgente[] {
  const saida: AlertaAgente[] = [];
  for (const d of duplicidades) {
    const st = statusDup(d);
    if (st !== "pendente" && st !== "aguardando") continue;
    if (d.tipo === "ja_vendido_no_mapa") {
      saida.push({
        id: `ag|${d.id}`,
        tipo: "divergencia_mapa",
        titulo: `Divergência com o mapa oficial · ${d.empreendimento} · Quadra ${d.quadra}, Lote ${d.lote}`,
        detalhe:
          "O lote já estava vendido no mapa oficial quando a marcação chegou. O agente não mexeu em nada — decide na seção Duplicidades.",
        secao: "duplicidades",
        quando: d.lados[0]?.dataHora,
      });
    } else {
      const nomes = d.lados.map((l) => l.corretorNome).join(" × ");
      saida.push({
        id: `ag|${d.id}`,
        tipo: "duplicidade",
        titulo: `Duplicidade · ${d.empreendimento} · Quadra ${d.quadra}, Lote ${d.lote}`,
        detalhe: `${nomes} marcaram o mesmo lote${
          d.diferencaMin != null ? `, com ${d.diferencaMin} min de diferença` : ""
        }. O agente só alerta — a decisão é sua, na seção Duplicidades.`,
        secao: "duplicidades",
        quando: d.lados[0]?.dataHora,
      });
    }
  }
  const janelaMs = Math.max(0, avisoReservaMin) * 60000;
  for (const r of reservas) {
    // Ciclo da reserva (23/12/2026): encerrada não alerta; em
    // negociação NÃO é "vencida" — se o prazo dela acabar, quem a
    // classifica é o ciclo (liberada), não este alerta.
    if (r.estado === "liberada" || r.estado === "confirmada") continue;
    const restante = r.expiraEm - agoraMs;
    if (restante <= 0) {
      if (r.estado === "em_negociacao") continue;
      saida.push({
        id: `ag|reserva-vencida|${r.empreendimento}|${r.quadra}|${r.lote}|${r.criadaEm}`,
        tipo: "reserva_vencida",
        titulo: `Reserva vencida sem confirmação · ${r.empreendimento} · Quadra ${r.quadra}, Lote ${r.lote}`,
        detalhe: `Reserva de ${r.corretorNome} passou do prazo e o mapa não confirmou. Reserva vencida NÃO libera o lote sozinha — decide na seção Reservas.`,
        secao: "reservas",
        quando: r.criadaEm,
      });
    } else if (restante <= janelaMs) {
      const min = Math.ceil(restante / 60000);
      saida.push({
        id: `ag|reserva-vencendo|${r.empreendimento}|${r.quadra}|${r.lote}|${r.criadaEm}`,
        tipo: "reserva_vencendo",
        titulo: `Reserva vencendo · ${r.empreendimento} · Quadra ${r.quadra}, Lote ${r.lote}`,
        detalhe: `Faltam ${min} min pro prazo da reserva de ${r.corretorNome} acabar, sem confirmação no mapa.`,
        secao: "reservas",
        quando: r.criadaEm,
      });
    }
  }
  return saida.sort((a, b) => (b.quando || "").localeCompare(a.quando || ""));
}

/** Alertas vindos da fila de PDFs: só o que TRAVOU (o resto é histórico). */
export function alertasDePdfs(itens: ItemPdfAgente[]): AlertaAgente[] {
  const saida: AlertaAgente[] = [];
  for (const it of itens) {
    if (it.status !== "pendente") continue;
    if (it.erroDownload) {
      saida.push({
        id: `ag|pdf-falhou|${it.id}`,
        tipo: "pdf_falhou",
        titulo: `PDF não baixou · ${it.nomeArquivo}`,
        detalhe: `Chegou no grupo ${it.grupoNome || ""} em ${fmtDataHoraAgente(it.recebidaEm)} e o arquivo não foi salvo: ${it.erroDownload}. O agente não leu este mapa.`,
        secao: "",
        quando: it.recebidaEm,
      });
    } else if (!it.arquivoSalvo) {
      saida.push({
        id: `ag|pdf-aguardando|${it.id}`,
        tipo: "pdf_aguardando_conexao",
        titulo: `PDF aguardando conexão · ${it.nomeArquivo}`,
        detalhe:
          "O PDF foi registrado antes da conexão guardar os bytes do arquivo. Ele entra na leitura quando a conexão estiver ativa e o arquivo chegar de novo.",
        secao: "",
        quando: it.recebidaEm,
      });
    } else if (!it.empreendimento) {
      saida.push({
        id: `ag|pdf-nao-identificado|${it.id}`,
        tipo: "pdf_nao_identificado",
        titulo: `Mapa não identificado · ${it.nomeArquivo}`,
        detalhe: `Recebido em ${fmtDataHoraAgente(it.recebidaEm)} no grupo ${it.grupoNome || ""}. O agente não conseguiu dizer de qual empreendimento é — mapa não identificado NÃO é marcado. Identifique no histórico de atualizações.`,
        secao: "",
        quando: it.recebidaEm,
      });
    }
  }
  return saida.sort((a, b) => (b.quando || "").localeCompare(a.quando || ""));
}

/** Alerta de conexão caída (regra 6): só quando LEU o estado e ele não é conectado. */
export function alertaDeConexao(c: ConexaoAgente | null): AlertaAgente | null {
  if (!c) return null;
  if (c.conectado) return null;
  const motivo = !c.configurada
    ? "A conexão do Monitoramento ainda não foi configurada neste servidor."
    : !c.acessivel
      ? "O servidor da conexão (Evolution) não respondeu."
      : `Desconectado · última conexão: ${fmtDataHoraAgente(c.ultimaConexaoEm)}.`;
  return {
    id: "ag|conexao-caida",
    tipo: "conexao_caida",
    titulo: "Conexão caída — o agente não está lendo os grupos",
    detalhe: `${motivo} Enquanto isso, nenhuma marcação nova entra sozinha. Reconecte na carta Conexão do WhatsApp, aqui no Painel.`,
    secao: "conexao",
    quando: c.ultimaConexaoEm,
  };
}

// ── Histórico de atualizações (a fila de PDFs como REGISTRO) ────────────────

/**
 * A fila de PDFs como histórico consultável: cada mapa recebido
 * vira uma linha ("último mapa recebido: data/hora, empreendimento,
 * N bolinhas atualizadas"). A contagem de bolinhas vem do
 * processamento (Fase 2); sem ela, a linha mostra o estado do
 * arquivo sem inventar número.
 */
export function montarHistoricoAtualizacoes(
  itens: ItemPdfAgente[]
): EntradaHistoricoPdf[] {
  const ordenados = [...itens].sort((a, b) =>
    (b.recebidaEm || "").localeCompare(a.recebidaEm || "")
  );
  return ordenados.map((it) => {
    const emp = it.empreendimento || "Empreendimento não identificado";
    const partes = [`recebido ${fmtDataHoraAgente(it.recebidaEm)}`];
    if (it.grupoNome) partes.push(`grupo ${it.grupoNome}`);
    if (it.status === "substituido") {
      partes.push("substituído por um mapa mais novo — só o último vale");
    } else if (it.status === "processado") {
      partes.push(
        it.bolinhasAtualizadas != null
          ? `${it.bolinhasAtualizadas} bolinha(s) atualizada(s)`
          : "processado"
      );
      if (it.atual) partes.push("é o mapa vigente");
    } else if (!it.arquivoSalvo) {
      partes.push("arquivo aguardando conexão");
    } else {
      // O sistema identifica o mapa e guarda os bytes, mas a
      // LEITURA das bolinhas é a etapa do agente — o rótulo diz
      // isso, em vez de um "aguardando" seco (reconciliação
      // 23/12/2026).
      partes.push("aguardando a leitura das bolinhas pelo agente");
    }
    return {
      id: it.id,
      quando: it.recebidaEm,
      empreendimento: emp,
      texto: `${emp} — ${partes.join(" · ")}`,
      atual: !!it.atual && it.status !== "substituido",
    };
  });
}

/** A linha-resumo do topo do histórico: o mapa vigente mais recente. */
export function ultimoMapaRecebido(
  itens: ItemPdfAgente[]
): EntradaHistoricoPdf | null {
  const historico = montarHistoricoAtualizacoes(itens);
  return (
    historico.find((h) => h.atual) ||
    historico.find((h) => h.empreendimento !== "Empreendimento não identificado") ||
    historico[0] ||
    null
  );
}
