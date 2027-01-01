// ============================================================
// MONITORAMENTO — PERSISTÊNCIA NAS TABELAS mon_* (rodada
// 23/12/2026, ordem do Rafael via mesa do Agente).
//
// DIAGNÓSTICO que motivou a rodada: a classificação das mensagens
// vivia SÓ no campo `resultado` de mon_mensagens. As tabelas
// mon_marcacoes, mon_alertas, mon_mapas_versoes e mon_historico
// (migration 002) estavam com ZERO linhas desde a instalação —
// por isso o Painel abria com um monte de seção vazia e nada era
// consultável fora do `resultado`.
//
// Este módulo é a ponte ÚNICA entre a classificação e as tabelas:
//
//   derivarRegistrosMonitoramento(linha, userId, opts)
//     Função PURA: dada uma linha de mon_mensagens (o `resultado`
//     que o pipeline já gravou), devolve as linhas derivadas:
//       · venda/reserva ..................... mon_marcacoes
//       · marcação desfeita (apagada) ....... mon_marcacoes (cancelada)
//       · revisão ........................... mon_alertas (tipo revisao)
//       · duplicidade/divergência ........... mon_alertas
//       · documento de mapa ................. mon_mapas_versoes
//       · um registro por linha derivada .... mon_historico
//     IDs DETERMINÍSTICOS (derivados do id da mensagem): rodar
//     duas vezes — replay do webhook, reprocessamento de edição,
//     backfill repetido — NÃO duplica nada.
//
//   gravarDerivacaoMonitoramento(supabase, derivacao)
//     Escreve com upsert idempotente. mon_marcacoes aceita
//     ATUALIZAÇÃO (a mesma marcação muda de estado: aguardando →
//     cancelada/corrigida); mon_alertas e mon_historico são
//     insert-only (o estado de um alerta é decisão do admin e
//     nunca é sobrescrito pela reclassificação); em
//     mon_mapas_versoes, linha já decidida pelo admin
//     (oficial/rejeitada) não é tocada.
//
//   sincronizarMensagemNasTabelas(supabase, userId, linhaId, opts)
//     Relê a linha gravada de mon_mensagens e sincroniza as
//     tabelas — é o caminho dos fluxos que REESCREVEM o resultado
//     depois da chegada (mensagem apagada, mensagem editada,
//     status do PDF). Sem derivação nova e com marcação antiga
//     aguardando, a antiga vira "corrigida" (não some).
//
// REGRAS que este módulo NÃO quebra (as de sempre do sistema):
//   · mapa oficial intocável — aqui só se escreve nas mon_*;
//   · marcação de hoje nasce "aguardando_confirmacao" (amarela):
//     quem confirma venda é o mapa de dia posterior, nunca esta
//     camada;
//   · mensagem IMPORTADA (resultado.origem = "importado") é
//     histórico de leitura: NÃO deriva marcação/alerta/mapa;
//   · duplicidade NUNCA carrega nome de cliente no resumo — é
//     corretor × corretor, como o Painel sempre mostrou.
// ============================================================

import {
  expandirItensDaMarcacao,
  normalizarTexto,
} from "../src/monitoramento/motor.js";

/** Linha de mon_mensagens (o subconjunto que a derivação lê). */
export interface LinhaMensagemMon {
  id: string;
  user_id?: string;
  grupo_jid: string;
  mensagem_id: string;
  remetente_jid?: string | null;
  remetente_nome?: string | null;
  texto_original?: string | null;
  tipo_midia?: string | null;
  recebida_em: string; // ISO
  resultado?: any;
  documento?: any;
}

export interface MarcacaoDoLoteMon {
  mensagemId: string;
  clienteNome?: string | null;
  corretorNome?: string | null;
  /** Linha de mon_marcacoes do detentor (regra da venda no grupo
   *  sobre a reserva do Rafael, 27/12/2026 — a descida usa pra
   *  encerrar a marcação dele quando a venda de outro confirma). */
  marcacaoId?: string;
  /** Linha de mon_mensagens que originou a marcação do detentor. */
  linhaId?: string;
  /** `data` atual da marcação do detentor (preservado ao encerrar). */
  data?: Record<string, any> | null;
}

export interface OpcoesDerivacaoMon {
  /** Prazo da reserva (relógio único: config.prazoReservaHoras
   *  do Painel). Só usado pra calcular expira_em da reserva. */
  prazoReservaHoras?: number;
  /** Outras marcações ATIVAS do mesmo lote (duplicidade). */
  marcacoesDoLote?: MarcacaoDoLoteMon[];
  /** Status atual do lote no cadastro-mãe (divergência). */
  statusLoteCadastro?: string | null;
  /** Quem está derivando: "motor" (ao vivo) ou "backfill". Vai
   *  pro ator/detalhe das linhas de mon_historico. */
  origemHistorico?: string;
}

export interface DerivacaoMonitoramento {
  marcacoes: Array<Record<string, any>>;
  alertas: Array<Record<string, any>>;
  mapas: Array<Record<string, any>>;
  historico: Array<Record<string, any>>;
}

const STATUS_VENDIDO_CADASTRO = new Set([
  "vendido",
  "indisponivel",
  "bloqueado",
]);

function derivacaoVazia(): DerivacaoMonitoramento {
  return { marcacoes: [], alertas: [], mapas: [], historico: [] };
}

/** "2-57" → { quadra: "2", lote: "57" }; sem traço válido → null. */
export function dividirChaveMon(
  chave: unknown
): { quadra: string; lote: string } | null {
  if (typeof chave !== "string") return null;
  const corte = chave.indexOf("-");
  if (corte <= 0 || corte === chave.length - 1) return null;
  const quadra = chave.slice(0, corte).trim();
  const lote = chave.slice(corte + 1).trim();
  if (!quadra || !lote) return null;
  return { quadra, lote };
}

function nomeComparavel(nome: string | null | undefined): string {
  return normalizarTexto(nome || "");
}

const RESUMOS_REVISAO: Record<string, string> = {
  sem_empreendimento_identificado:
    "Mensagem com lote em grupo de vários empreendimentos, mas o empreendimento não foi identificado no texto. Nada foi marcado — aguarda classificação manual.",
  empreendimento_ambiguo:
    "Mensagem com lote casando com mais de um empreendimento. Nada foi marcado — aguarda classificação manual.",
  quadra_ambigua:
    "Mensagem citou o lote sem a quadra e ele existe em mais de uma quadra do empreendimento. Nada foi marcado — aguarda classificação manual.",
  leitura_incerta:
    "Mensagem de venda com lote ou quadra que não deu pra ler com segurança. Nada foi marcado — aguarda conferência.",
  aviso_de_vendido:
    "Alguém avisou no grupo que o lote já está vendido. Não é marcação de corretor — aguarda conferência.",
  liberacao_sem_marcacao:
    "Pediram pra liberar um lote, mas quem pediu não tem marcação ativa nele. Nada mudou — aguarda conferência.",
  lote_inexistente:
    "O lote citado não existe no mapa do empreendimento. Nada foi marcado nele — aguarda conferência.",
  mensagem_apagada:
    "A mensagem que tinha gerado a marcação foi apagada no grupo. A marcação foi desfeita e o caso aguarda conferência.",
  apagada_ambigua:
    "Na conversa importada, uma mensagem apagada bate com mais de uma mensagem conhecida de quem apagou naquele horário. Nada foi desfeito — aguarda conferência.",
};

export function resumoRevisaoMon(motivo: unknown): string {
  const m = typeof motivo === "string" ? motivo : "";
  return (
    RESUMOS_REVISAO[m] ||
    "Mensagem separada pra Revisão pelo motor do Monitoramento. Nada foi marcado — aguarda classificação manual."
  );
}

function linhaHistorico(
  userId: string,
  entidade: "marcacao" | "alerta" | "mapa_versao",
  entidadeId: string,
  acao: string,
  linha: LinhaMensagemMon,
  origem: string,
  detalheExtra: Record<string, unknown> = {},
  idSufixo = ""
): Record<string, any> {
  return {
    id: `hist:${entidade}:${entidadeId}${idSufixo}`,
    user_id: userId,
    entidade,
    entidade_id: entidadeId,
    acao,
    detalhe: {
      mensagemId: linha.mensagem_id,
      grupoJid: linha.grupo_jid,
      origem,
      ...detalheExtra,
    },
    ator: origem,
    created_at: linha.recebida_em,
  };
}

/**
 * A derivação pura. NÃO lê banco nem rede: quem chama injeta o
 * contexto (marcações do lote, status do cadastro, prazo).
 */
export function derivarRegistrosMonitoramento(
  linha: LinhaMensagemMon,
  userId: string,
  opts: OpcoesDerivacaoMon = {}
): DerivacaoMonitoramento {
  const saida = derivacaoVazia();
  const resultado: any = linha.resultado || {};
  // Histórico importado é leitura, nunca marcação (regra da
  // importação de conversas, 23/12/2026).
  if (resultado.origem === "importado") return saida;

  const origemHist = opts.origemHistorico || "motor";
  const prazoHoras =
    typeof opts.prazoReservaHoras === "number" && opts.prazoReservaHoras > 0
      ? opts.prazoReservaHoras
      : 24;
  const ocorridaEm = linha.recebida_em;
  const empreendimento =
    typeof resultado.empreendimento === "string" && resultado.empreendimento
      ? resultado.empreendimento
      : null;

  const empurrarMarcacao = (m: Record<string, any>) => {
    saida.marcacoes.push(m);
    saida.historico.push(
      linhaHistorico(
        userId,
        "marcacao",
        m.id,
        m.estado === "cancelada" ? "cancelada" : "registrada",
        linha,
        origemHist,
        { tipo: m.tipo, chave: m.chave }
      )
    );
  };

  // ── venda / reserva (marcação) ──────────────────────────────
  if (resultado.tipo === "venda" || resultado.tipo === "marcacao") {
    const partes = dividirChaveMon(resultado.chave);
    if (partes) {
      const expira =
        resultado.tipo === "marcacao"
          ? new Date(
              new Date(ocorridaEm).getTime() + prazoHoras * 3600_000
            ).toISOString()
          : null;
      // EXPANSÃO POR LOTE (reconciliação 23/12/2026): a mensagem
      // pode marcar VÁRIOS lotes e o resultado só guarda o
      // primeiro — a tabela ganha UMA LINHA POR LOTE (a primeira
      // com o id da mensagem; as demais com "id:chave", a mesma
      // convenção do motor), pra contagem do Painel ser por lote,
      // não por mensagem.
      const itensExpansao = expandirItensDaMarcacao(
        linha.texto_original || "",
        resultado.chave,
        resultado.lotes
      );
      for (const [idxItem, item] of itensExpansao.entries()) {
        empurrarMarcacao({
          id: idxItem === 0 ? linha.id : `${linha.id}:${item.chave}`,
          user_id: userId,
          mensagem_id: linha.id,
          grupo_id: null, // o vínculo vivo mora na config; o jid vai no data
          empreendimento_id: empreendimento,
          corretor_nome: linha.remetente_nome || null,
          corretor_jid: linha.remetente_jid || null,
          cliente_nome:
            typeof resultado.clienteNome === "string"
              ? resultado.clienteNome
              : null,
          quadra: item.quadra,
          lote: item.lote,
          chave: item.chave,
          tipo: resultado.tipo,
          confianca:
            typeof resultado.confianca === "string"
              ? resultado.confianca
              : "media",
          estado: "aguardando_confirmacao",
          texto_original: linha.texto_original || null,
          ocorrida_em: ocorridaEm,
          expira_em: expira,
          confirmada_em: null,
          tem_cadastro: false,
          data: {
            grupoJid: linha.grupo_jid,
            origem: typeof resultado.origem === "string" ? resultado.origem : "grupo",
          },
        });
      }

      // Marcações estruturadas da etiqueta (vários lotes numa
      // mensagem): uma linha por lote, id derivado determinístico.
      const itens = resultado.etiqueta?.itens;
      if (Array.isArray(itens)) {
        for (const item of itens) {
          const q = String(item?.quadra ?? "").trim();
          const l = String(item?.lote ?? "").trim();
          if (!q || !l) continue;
          empurrarMarcacao({
            id: `${linha.id}:etq:${q}-${l}`,
            user_id: userId,
            mensagem_id: linha.id,
            grupo_id: null,
            empreendimento_id:
              typeof resultado.etiqueta?.empreendimento === "string"
                ? resultado.etiqueta.empreendimento
                : empreendimento,
            corretor_nome: linha.remetente_nome || null,
            corretor_jid: linha.remetente_jid || null,
            cliente_nome: null,
            quadra: q,
            lote: l,
            chave: `${q}-${l}`,
            tipo: "marcacao",
            confianca: "alta",
            estado: "aguardando_confirmacao",
            texto_original: linha.texto_original || null,
            ocorrida_em: ocorridaEm,
            expira_em: new Date(
              new Date(ocorridaEm).getTime() + prazoHoras * 3600_000
            ).toISOString(),
            confirmada_em: null,
            tem_cadastro: false,
            data: { grupoJid: linha.grupo_jid, origem: "etiqueta" },
          });
        }
      }

      // ── Divergência com o mapa oficial: lote já vendido no
      // cadastro e chegou marcação nova → SÓ ALERTA.
      if (
        opts.statusLoteCadastro &&
        STATUS_VENDIDO_CADASTRO.has(opts.statusLoteCadastro)
      ) {
        const alertaId = `div:${linha.id}`;
        saida.alertas.push({
          id: alertaId,
          user_id: userId,
          tipo: "lote_indisponivel_marcado",
          empreendimento_id: empreendimento,
          quadra: partes.quadra,
          lote: partes.lote,
          chave: resultado.chave,
          resumo: `Marcação nova chegou pra um lote que o mapa oficial já mostra como ${opts.statusLoteCadastro} (Quadra ${partes.quadra}, Lote ${partes.lote}). Nada foi alterado — decisão do Rafael.`,
          evidencias: {
            mensagemId: linha.mensagem_id,
            grupoJid: linha.grupo_jid,
            texto: linha.texto_original || "",
            statusCadastro: opts.statusLoteCadastro,
          },
          estado: "pendente",
          created_at: ocorridaEm,
        });
        saida.historico.push(
          linhaHistorico(userId, "alerta", alertaId, "aberto", linha, origemHist, {
            tipo: "lote_indisponivel_marcado",
          })
        );
      }

      // ── Duplicidade: outra marcação ATIVA do mesmo lote, de
      // outro cliente (quando os dois lados têm cliente) ou de
      // outro corretor (quando falta cliente) → SÓ ALERTA, e o
      // resumo é corretor × corretor, sem nome de cliente.
      const meuCliente = nomeComparavel(
        typeof resultado.clienteNome === "string" ? resultado.clienteNome : ""
      );
      const meuCorretor = nomeComparavel(linha.remetente_nome);
      const outra = (opts.marcacoesDoLote || []).find((o) => {
        if (!o || o.mensagemId === linha.mensagem_id) return false;
        const clienteDela = nomeComparavel(o.clienteNome);
        if (meuCliente && clienteDela) return clienteDela !== meuCliente;
        const corretorDela = nomeComparavel(o.corretorNome);
        return !!corretorDela && !!meuCorretor && corretorDela !== meuCorretor;
      });
      if (outra) {
        const alertaId = `dup:${normalizarTexto(empreendimento || "")}:${resultado.chave}`;
        saida.alertas.push({
          id: alertaId,
          user_id: userId,
          tipo: "duplicidade",
          empreendimento_id: empreendimento,
          quadra: partes.quadra,
          lote: partes.lote,
          chave: resultado.chave,
          resumo: `O mesmo lote (Quadra ${partes.quadra}, Lote ${partes.lote}) foi marcado por corretores diferentes. Só alerta — a bolinha não muda por causa da duplicidade e a decisão é do Rafael.`,
          evidencias: {
            mensagemIds: [outra.mensagemId, linha.mensagem_id],
            grupoJid: linha.grupo_jid,
            corretores: [outra.corretorNome || null, linha.remetente_nome || null],
          },
          estado: "pendente",
          created_at: ocorridaEm,
        });
        saida.historico.push(
          linhaHistorico(userId, "alerta", alertaId, "aberto", linha, origemHist, {
            tipo: "duplicidade",
          })
        );
      }
    }
  }

  // Parte dos lotes citados não existe no mapa: os que existem viram
  // marcação, os outros vão pra conferência.
  if (
    (resultado.tipo === "venda" || resultado.tipo === "marcacao") &&
    Array.isArray(resultado.lotesInexistentes) &&
    resultado.lotesInexistentes.length
  ) {
    const alertaId = `rev:${linha.id}`;
    saida.alertas.push({
      id: alertaId,
      user_id: userId,
      tipo: "revisao",
      empreendimento_id: empreendimento,
      quadra: null,
      lote: null,
      chave: null,
      resumo: `${resumoRevisaoMon("lote_inexistente")} (${resultado.lotesInexistentes.join("; ")})`,
      evidencias: {
        mensagemId: linha.mensagem_id,
        grupoJid: linha.grupo_jid,
        motivo: "lote_inexistente",
        texto: linha.texto_original || "",
        candidatos: resultado.lotesInexistentes,
      },
      estado: "pendente",
      created_at: ocorridaEm,
    });
  }

  // ── revisão ─────────────────────────────────────────────────
  if (resultado.tipo === "revisao") {
    const partes = dividirChaveMon(resultado.chave);
    const anterior = resultado.marcacaoAnterior;
    // Marcação DESFEITA por mensagem apagada: a linha da marcação
    // fica no histórico como CANCELADA (nunca some).
    if (anterior && typeof anterior === "object") {
      const partesAnt = dividirChaveMon(anterior.chave || resultado.chave);
      if (partesAnt) {
        empurrarMarcacao({
          id: linha.id,
          user_id: userId,
          mensagem_id: linha.id,
          grupo_id: null,
          empreendimento_id:
            typeof anterior.empreendimento === "string"
              ? anterior.empreendimento
              : empreendimento,
          corretor_nome: linha.remetente_nome || null,
          corretor_jid: linha.remetente_jid || null,
          cliente_nome: null,
          quadra: partesAnt.quadra,
          lote: partesAnt.lote,
          chave: anterior.chave || resultado.chave,
          tipo: anterior.tipo === "venda" ? "venda" : "marcacao",
          confianca:
            typeof anterior.confianca === "string"
              ? anterior.confianca
              : "media",
          estado: "cancelada",
          texto_original: linha.texto_original || null,
          ocorrida_em: ocorridaEm,
          expira_em: null,
          confirmada_em: null,
          tem_cadastro: false,
          data: {
            grupoJid: linha.grupo_jid,
            origem: "mensagem_apagada",
          },
        });
      }
    }
    const alertaId = `rev:${linha.id}`;
    saida.alertas.push({
      id: alertaId,
      user_id: userId,
      tipo: "revisao",
      empreendimento_id: empreendimento,
      quadra: partes?.quadra ?? null,
      lote: partes?.lote ?? null,
      chave: typeof resultado.chave === "string" ? resultado.chave : null,
      resumo: resumoRevisaoMon(resultado.motivo),
      evidencias: {
        mensagemId: linha.mensagem_id,
        grupoJid: linha.grupo_jid,
        motivo: typeof resultado.motivo === "string" ? resultado.motivo : null,
        texto: linha.texto_original || "",
        ...(Array.isArray(resultado.candidatos)
          ? { candidatos: resultado.candidatos }
          : {}),
        ...(anterior ? { marcacaoAnterior: anterior } : {}),
      },
      estado: "pendente",
      created_at: ocorridaEm,
    });
    saida.historico.push(
      linhaHistorico(userId, "alerta", alertaId, "aberto", linha, origemHist, {
        tipo: "revisao",
        motivo: typeof resultado.motivo === "string" ? resultado.motivo : null,
      })
    );
  }

  // ── documento de mapa ───────────────────────────────────────
  if (resultado.tipo === "documento_mapa") {
    const doc: any = linha.documento || {};
    const statusDoc = typeof doc.status === "string" ? doc.status : "";
    // Vocabulário da tabela: aguardando_aprovacao | oficial |
    // substituida | rejeitada. O "processado" da fila (admin já
    // leu) não é um status da versão — ele vai na leitura
    // (processadoEm); a versão segue aguardando_aprovacao.
    const status = statusDoc === "substituido" ? "substituida" : "aguardando_aprovacao";
    const leitura: Record<string, unknown> = {};
    for (const k of [
      "identificadoPor",
      "processadoEm",
      "substituidoEm",
      "substituidoPor",
      "mimeType",
      "arquivoSalvo",
      "erroDownload",
      // Leitura de mapas no servidor (rodada do mecanismo,
      // 23/12/2026): o resumo e o erro da leitura viajam no
      // documento pra sobreviverem à re-derivação.
      "leituraServidor",
      "erroLeitura",
    ]) {
      if (doc[k] !== undefined && doc[k] !== null) leitura[k] = doc[k];
    }
    saida.mapas.push({
      id: linha.id,
      user_id: userId,
      empreendimento_id:
        typeof doc.empreendimento === "string" && doc.empreendimento
          ? doc.empreendimento
          : empreendimento,
      arquivo_nome: typeof doc.nomeArquivo === "string" ? doc.nomeArquivo : null,
      arquivo_url:
        typeof doc.storagePath === "string" && doc.storagePath
          ? `${typeof doc.bucket === "string" && doc.bucket ? doc.bucket : "monitoramento-pdfs"}/${doc.storagePath}`
          : null,
      hash: null,
      // Importação manual pela folha do Mapa por corretor
      // (01/01/2027) grava origem "manual" no resultado; o resto
      // é mapa que chegou por um grupo, como sempre.
      origem: (resultado as any)?.origem === "manual" ? "manual" : "grupo",
      status,
      leitura: Object.keys(leitura).length ? leitura : null,
      created_at: ocorridaEm,
    });
    saida.historico.push(
      linhaHistorico(userId, "mapa_versao", linha.id, "recebida", linha, origemHist, {
        arquivo: typeof doc.nomeArquivo === "string" ? doc.nomeArquivo : null,
      })
    );
  }

  return saida;
}

// ── Gravação (upsert idempotente) ─────────────────────────────

export interface ResultadoGravacaoMon {
  marcacoes: number;
  alertas: number;
  mapas: number;
  historico: number;
  erros: string[];
}

/**
 * Escreve a derivação nas 4 tabelas. Nunca lança: devolve as
 * contagens e os erros pra quem chama logar (o webhook é
 * fire-and-forget; o backfill reporta).
 */
export async function gravarDerivacaoMonitoramento(
  supabase: any,
  derivacao: DerivacaoMonitoramento
): Promise<ResultadoGravacaoMon> {
  const r: ResultadoGravacaoMon = {
    marcacoes: 0,
    alertas: 0,
    mapas: 0,
    historico: 0,
    erros: [],
  };
  const tentar = async (
    tabela: string,
    linhas: Array<Record<string, any>>,
    opcoes: Record<string, unknown>
  ): Promise<number> => {
    if (!linhas.length) return 0;
    try {
      const { error } = await supabase
        .from(tabela)
        .upsert(linhas, opcoes as any);
      if (error) {
        r.erros.push(`${tabela}: ${error.message || error}`);
        return 0;
      }
      return linhas.length;
    } catch (e: any) {
      r.erros.push(`${tabela}: ${e?.message || e}`);
      return 0;
    }
  };

  // Marcações: upsert COM atualização — a mesma linha muda de
  // estado ao longo da vida (aguardando → cancelada/corrigida).
  r.marcacoes = await tentar("mon_marcacoes", derivacao.marcacoes, {
    onConflict: "id",
  });
  // Alertas e histórico: insert-only — reclassificar nunca
  // sobrescreve o estado de uma decisão já registrada.
  r.alertas = await tentar("mon_alertas", derivacao.alertas, {
    onConflict: "id",
    ignoreDuplicates: true,
  });
  r.historico = await tentar("mon_historico", derivacao.historico, {
    onConflict: "id",
    ignoreDuplicates: true,
  });
  // Mapas: insert-only, MAS o status acompanha a regra do mapa
  // mais novo (pendente → substituída) — exceto linha já decidida
  // pelo admin (oficial/rejeitada), que não é tocada.
  if (derivacao.mapas.length) {
    try {
      const ids = derivacao.mapas.map((m) => m.id);
      const { data: existentes } = await supabase
        .from("mon_mapas_versoes")
        .select("id, status")
        .in("id", ids);
      const statusPorId = new Map<string, string>(
        (existentes || []).map((e: any) => [e.id, e.status])
      );
      const novos = derivacao.mapas.filter((m) => !statusPorId.has(m.id));
      r.mapas += await tentar("mon_mapas_versoes", novos, {
        onConflict: "id",
        ignoreDuplicates: true,
      });
      for (const m of derivacao.mapas) {
        const atual = statusPorId.get(m.id);
        if (
          atual &&
          atual !== "oficial" &&
          atual !== "rejeitada" &&
          atual !== m.status &&
          // Nunca anda pra trás: versão já substituída não volta
          // a aguardando (corrida entre a derivação da chegada e
          // a sincronização da regra do mapa mais novo).
          !(atual === "substituida" && m.status === "aguardando_aprovacao")
        ) {
          const { error } = await supabase
            .from("mon_mapas_versoes")
            .update({ status: m.status, leitura: m.leitura })
            .eq("id", m.id);
          if (error) r.erros.push(`mon_mapas_versoes.update: ${error.message}`);
          else r.mapas++;
        }
      }
    } catch (e: any) {
      r.erros.push(`mon_mapas_versoes: ${e?.message || e}`);
    }
  }
  return r;
}

/**
 * Sincroniza as tabelas a partir da linha JÁ GRAVADA em
 * mon_mensagens (fluxos que reescrevem o resultado: apagada,
 * editada, status do PDF). Se a classificação nova não produz
 * marcação mas existia uma aguardando, ela vira "corrigida" —
 * a linha fica, o estado muda (o histórico nunca é apagado).
 */
export async function sincronizarMensagemNasTabelas(
  supabase: any,
  userId: string,
  linhaId: string,
  opts: OpcoesDerivacaoMon = {}
): Promise<ResultadoGravacaoMon | null> {
  if (!supabase || !userId || !linhaId) return null;
  const { data } = await supabase
    .from("mon_mensagens")
    .select(
      "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento"
    )
    .eq("user_id", userId)
    .eq("id", linhaId)
    .maybeSingle();
  if (!data) return null;
  const linha = data as LinhaMensagemMon;

  // O `resultado` gravado não carrega o nome do cliente (ele só
  // existe na derivação ao vivo): se a marcação já gravada tem o
  // cliente, ele é preservado na re-derivação — sincronizar
  // nunca apaga o que a chegada gravou.
  const resultadoLinha: any = linha.resultado || {};
  if (
    (resultadoLinha.tipo === "venda" || resultadoLinha.tipo === "marcacao") &&
    typeof resultadoLinha.clienteNome !== "string"
  ) {
    try {
      const { data: existente } = await supabase
        .from("mon_marcacoes")
        .select("cliente_nome")
        .eq("id", linha.id)
        .maybeSingle();
      if (existente?.cliente_nome) {
        linha.resultado = {
          ...resultadoLinha,
          clienteNome: existente.cliente_nome,
        };
      }
    } catch {
      /* sem preservação disponível: deriva como está */
    }
  }

  // Contexto de duplicidade: as OUTRAS marcações ativas do mesmo
  // lote já gravadas (a derivação compara cliente/corretor).
  let marcacoesDoLote = opts.marcacoesDoLote;
  const resultado: any = linha.resultado || {};
  if (!marcacoesDoLote && (resultado.tipo === "venda" || resultado.tipo === "marcacao")) {
    const partes = dividirChaveMon(resultado.chave);
    if (partes) {
      let q = supabase
        .from("mon_marcacoes")
        .select("mensagem_id, cliente_nome, corretor_nome")
        .eq("user_id", userId)
        .eq("chave", resultado.chave)
        .eq("estado", "aguardando_confirmacao")
        .neq("id", linha.id);
      if (typeof resultado.empreendimento === "string" && resultado.empreendimento) {
        q = q.eq("empreendimento_id", resultado.empreendimento);
      }
      const { data: outras } = await q;
      marcacoesDoLote = (outras || []).map((o: any) => ({
        mensagemId: String(o.mensagem_id || "").split(":").pop() || "",
        clienteNome: o.cliente_nome ?? null,
        corretorNome: o.corretor_nome ?? null,
      }));
    }
  }

  const derivacao = derivarRegistrosMonitoramento(linha, userId, {
    ...opts,
    marcacoesDoLote,
  });
  const gravacao = await gravarDerivacaoMonitoramento(supabase, derivacao);

  // Sem marcação na classificação nova + marcação antiga
  // aguardando = a mensagem foi editada/apagada e a marcação
  // antiga não vale mais: vira "corrigida" (a linha fica).
  // Lote que saiu da mensagem (editada, ou apagada com vários lotes)
  // também deixa de valer, mesmo que ela ainda marque outros.
  const idsVivos = new Set(derivacao.marcacoes.map((m) => m.id));
  if (idsVivos.size) {
    try {
      const { data: irmas } = await supabase
        .from("mon_marcacoes")
        .select("id")
        .eq("mensagem_id", linha.id)
        .eq("estado", "aguardando_confirmacao");
      for (const m of irmas || []) {
        if (idsVivos.has(m.id)) continue;
        await supabase
          .from("mon_marcacoes")
          .update({ estado: "corrigida", updated_at: new Date().toISOString() })
          .eq("id", m.id);
      }
    } catch {
      /* best-effort */
    }
  }
  const produzMarcacao = derivacao.marcacoes.some((m) => m.id === linha.id);
  if (!produzMarcacao) {
    try {
      // A linha principal E as irmãs da expansão por lote
      // ("id:chave") aguardando: nenhuma pode ficar aguardando
      // por uma mensagem que não marca mais.
      await supabase
        .from("mon_marcacoes")
        .update({ estado: "corrigida", updated_at: new Date().toISOString() })
        .eq("mensagem_id", linha.id)
        .eq("estado", "aguardando_confirmacao")
        .neq("id", linha.id);
      const { data: antiga } = await supabase
        .from("mon_marcacoes")
        .select("id, estado")
        .eq("id", linha.id)
        .maybeSingle();
      if (antiga && antiga.estado === "aguardando_confirmacao") {
        await supabase
          .from("mon_marcacoes")
          .update({ estado: "corrigida", updated_at: new Date().toISOString() })
          .eq("id", linha.id);
        await gravarDerivacaoMonitoramento(supabase, {
          marcacoes: [],
          alertas: [],
          mapas: [],
          historico: [
            linhaHistorico(
              userId,
              "marcacao",
              linha.id,
              "corrigida",
              linha,
              opts.origemHistorico || "motor",
              {},
              ":corrigida"
            ),
          ],
        });
      }
    } catch {
      /* best-effort: a sincronização principal já foi gravada */
    }
  }
  return gravacao;
}
