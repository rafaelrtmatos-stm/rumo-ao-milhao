// ============================================================
// AGENTE DOS MAPAS — CAMADA DE DECISÃO DO MOTOR (Fase 2, 23/12/2026).
//
// O pipeline que LÊ os grupos já existe e não é duplicado aqui:
// o webhook (server/monitoramentoWebhook.ts) recebe da Evolution,
// filtra pela seleção de grupos, roda o motor de regras
// (src/monitoramento/motor.ts) e persiste. ESTA camada é o que a
// Fase 2 acrescenta por cima das SAÍDAS desse pipeline: dado o
// resultado de uma mensagem (marcação / revisão / apagada /
// liberação / PDF) e o estado atual do lote no cadastro-mãe, ela
// decide a AÇÃO do agente — aplicar sozinho, só alertar, mandar
// pra Revisão ou ignorar — seguindo as regras do Rafael
// (REGRAS_AGENTE, src/monitoramento/agente.ts):
//
// - Grupo FORA da seleção liberada → IGNORAR por completo.
// - Marcação → aplica: venda vira bolinha vermelha; reserva
//   vira amarela com o prazo configurado correndo.
// - Mensagem APAGADA que era marcação → desfaz a marcação dela
//   e manda pra Revisão (o desfazer em si é do pipeline atual —
//   processarMensagemApagada no webhook; aqui mora a decisão).
// - LIBERAÇÃO na conversa → o lote volta a ficar disponível
//   (regra 3 do agente.ts) e sai das reservas correndo.
// - Grupo MULTI sem nomear o empreendimento → o motor já manda
//   pra Revisão; aqui a decisão é "revisao", mapa INTOCADO.
// - DUPLICIDADE (mesmo lote, clientes diferentes) → SÓ ALERTA.
//   A bolinha NÃO muda por causa da duplicidade — quem decide é
//   o Rafael na seção Duplicidades.
// - DIVERGÊNCIA com o mapa oficial (lote já vendido no cadastro
//   e chega marcação nova) → SÓ ALERTA, sem aplicar nada.
// - PDF: empreendimento identificado → atualizar bolinhas;
//   NÃO identificado → SÓ ALERTA (mapa não entendido não marca).
//
// Funções puras (sem rede, sem banco): quem chama injeta o
// estado. É o que os testes da Fase 2 exercitam.
// ============================================================

/** Status do cadastro que significam "lote já vendido/indisponível"
 *  (espelha STATUS_LOTE_VENDIDO do webhook). */
export const STATUS_LOTE_VENDIDO_AGENTE = new Set([
  "vendido",
  "indisponivel",
  "bloqueado",
]);

export interface MarcacaoParaAgente {
  mensagemId: string;
  empreendimento?: string;
  quadra: string;
  lote: string;
  /** Chave normalizada "quadra-lote". */
  chave: string;
  tipo: "marcacao" | "venda";
  clienteNome: string | null;
  corretorNome: string;
}

export interface MarcacaoAtivaDoLote {
  mensagemId: string;
  clienteNome: string | null;
  tipo: "marcacao" | "venda";
}

export type AcaoAgente =
  | { tipo: "ignorar"; motivo: "grupo_nao_liberado" }
  | { tipo: "revisao"; motivo: string }
  | { tipo: "desfazer_marcacao"; irParaRevisao: true }
  | {
      tipo: "aplicar_vendido";
      chave: string;
      empreendimento?: string;
      mensagemId: string;
    }
  | {
      tipo: "aplicar_reserva";
      chave: string;
      empreendimento?: string;
      mensagemId: string;
      /** ISO em que a reserva vence (prazo configurado correndo). */
      expiraEm: string;
    }
  | {
      tipo: "aplicar_liberacao";
      chave: string;
      empreendimento?: string;
    }
  | {
      tipo: "alerta";
      alerta: "duplicidade" | "divergencia_mapa" | "pdf_nao_identificado";
      chave?: string;
      empreendimento?: string;
      /** Resumo neutro do alerta — NUNCA com nome de cliente. */
      resumo: string;
    }
  | { tipo: "atualizar_bolinhas"; empreendimento: string };

// ── Grupo liberado (regra 1) ──────────────────────────────────

/**
 * O agente só enxerga grupo da seleção LIBERADA pelo Rafael.
 * Sem seleção configurada, o agente não monitora NADA (diferente
 * do webhook cru, que sem seleção mantém o comportamento
 * original de registrar — o AGENTE é mais restrito, por desenho).
 */
export function grupoLiberadoParaAgente(
  selecao: {
    configurada: boolean;
    jids: ReadonlySet<string> | readonly string[];
  } | null,
  grupoJid: string
): boolean {
  if (!selecao?.configurada) return false;
  const jids: ReadonlySet<string> =
    selecao.jids instanceof Set ? selecao.jids : new Set(selecao.jids);
  return jids.has(grupoJid);
}

// ── Duração da reserva ────────────────────────────────────────

/**
 * Converte a configuração de validade da reserva do sistema
 * (ConfigMonitoramento.reservaValidade) pra horas. O Rafael
 * configura 4, 8 ou 24h no modo "horas"; "dias" multiplica por
 * 24; "fim_do_dia" usa o teto do período ((valor+1) dias).
 * RELÓGIO ÚNICO (23/12/2026): a fonte da verdade é a config
 * PERSISTIDA do Painel (`prazoReservaHoras`) — o webhook lê esse
 * valor e o passa pronto pra decisão (duracaoReservaHoras); esta
 * conversão sobre o CONFIG_PADRAO é só o fallback (24h) quando
 * nenhuma leitura foi passada.
 */
export function duracaoReservaHorasDaConfig(config: {
  reservaValidade: { modo: "horas" | "dias" | "fim_do_dia"; valor: number };
}): number {
  const { modo, valor } = config.reservaValidade;
  if (modo === "dias") return Math.max(1, valor) * 24;
  if (modo === "fim_do_dia") return (Math.max(0, valor) + 1) * 24;
  return Math.max(1, valor);
}

// ── Decisão por mensagem ──────────────────────────────────────

export interface EntradaDecisaoAgente {
  grupoLiberado: boolean;
  /** Marcação produzida pelo motor pra esta mensagem (se houve). */
  marcacao?: MarcacaoParaAgente | null;
  /** Item de revisão produzido pelo motor (se a mensagem caiu lá). */
  revisao?: { motivo: string } | null;
  /** A mensagem é um REVOKE de uma marcação anterior. */
  apagadaQueEraMarcacao?: boolean;
  /** A conversa liberou um lote (chave "quadra-lote"). */
  liberacao?: { chave: string; empreendimento?: string } | null;
  /** Marcações ATIVAS hoje pro mesmo lote (de outras mensagens). */
  marcacoesAtivasDoLote?: MarcacaoAtivaDoLote[];
  /** Status atual do lote no cadastro-mãe (null = sem registro). */
  statusLoteCadastro?: string | null;
  /** Prazo da reserva em horas (da configuração do sistema). */
  duracaoReservaHoras: number;
  agora: Date;
}

function normalizarNome(nome: string | null | undefined): string {
  return (nome || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function decidirAcoesDaMensagem(e: EntradaDecisaoAgente): AcaoAgente[] {
  // Regra 1: grupo fora da seleção — o agente nem lê.
  if (!e.grupoLiberado) {
    return [{ tipo: "ignorar", motivo: "grupo_nao_liberado" }];
  }
  // Mensagem apagada que era marcação: desfaz + Revisão.
  if (e.apagadaQueEraMarcacao) {
    return [{ tipo: "desfazer_marcacao", irParaRevisao: true }];
  }
  // Liberação na conversa: lote volta a ficar disponível.
  if (e.liberacao) {
    return [
      {
        tipo: "aplicar_liberacao",
        chave: e.liberacao.chave,
        ...(e.liberacao.empreendimento
          ? { empreendimento: e.liberacao.empreendimento }
          : {}),
      },
    ];
  }
  // Revisão do motor (ex.: MULTI sem nomear): mapa intocado.
  if (e.revisao) {
    return [{ tipo: "revisao", motivo: e.revisao.motivo }];
  }
  const m = e.marcacao;
  if (!m) return [];

  // Divergência com o mapa oficial: o lote JÁ está vendido no
  // cadastro e chegou marcação nova — só alerta, não aplica.
  if (
    e.statusLoteCadastro &&
    STATUS_LOTE_VENDIDO_AGENTE.has(e.statusLoteCadastro)
  ) {
    return [
      {
        tipo: "alerta",
        alerta: "divergencia_mapa",
        chave: m.chave,
        ...(m.empreendimento ? { empreendimento: m.empreendimento } : {}),
        resumo: `Marcação nova chegou pra um lote que o mapa oficial já mostra vendido (Quadra ${m.quadra}, Lote ${m.lote}). O agente não mexeu em nada — decisão do Rafael na seção Duplicidades.`,
      },
    ];
  }

  // Duplicidade: já existe marcação ATIVA do mesmo lote, de
  // OUTRA mensagem, pra um cliente DIFERENTE — só alerta e a
  // bolinha NÃO muda por causa disso.
  const clienteNovo = normalizarNome(m.clienteNome);
  const duplicada = (e.marcacoesAtivasDoLote || []).some((ativa) => {
    if (ativa.mensagemId === m.mensagemId) return false;
    const clienteAtivo = normalizarNome(ativa.clienteNome);
    return clienteNovo !== "" && clienteAtivo !== "" && clienteNovo !== clienteAtivo;
  });
  if (duplicada) {
    return [
      {
        tipo: "alerta",
        alerta: "duplicidade",
        chave: m.chave,
        ...(m.empreendimento ? { empreendimento: m.empreendimento } : {}),
        resumo: `O mesmo lote (Quadra ${m.quadra}, Lote ${m.lote}) foi marcado pra clientes diferentes. O agente só alerta — a bolinha não mudou e a decisão é do Rafael na seção Duplicidades.`,
      },
    ];
  }

  // Caminho normal: aplica sozinho.
  if (m.tipo === "venda") {
    return [
      {
        tipo: "aplicar_vendido",
        chave: m.chave,
        ...(m.empreendimento ? { empreendimento: m.empreendimento } : {}),
        mensagemId: m.mensagemId,
      },
    ];
  }
  return [
    {
      tipo: "aplicar_reserva",
      chave: m.chave,
      ...(m.empreendimento ? { empreendimento: m.empreendimento } : {}),
      mensagemId: m.mensagemId,
      expiraEm: new Date(
        e.agora.getTime() + e.duracaoReservaHoras * 3600_000
      ).toISOString(),
    },
  ];
}

// ── Decisão pra PDF/mapa recebido ─────────────────────────────

export function decidirAcaoPdf(p: {
  /** Empreendimento identificado pela inteligência (nome do
   *  arquivo + conteúdo); null = não identificado/não entendido. */
  empreendimentoIdentificado: string | null;
  nomeArquivo: string;
}): AcaoAgente[] {
  if (p.empreendimentoIdentificado) {
    return [
      { tipo: "atualizar_bolinhas", empreendimento: p.empreendimentoIdentificado },
    ];
  }
  return [
    {
      tipo: "alerta",
      alerta: "pdf_nao_identificado",
      resumo: `Mapa "${p.nomeArquivo}" recebido e NÃO identificado — o agente não marcou nada. Identificação é decisão do Rafael.`,
    },
  ];
}
