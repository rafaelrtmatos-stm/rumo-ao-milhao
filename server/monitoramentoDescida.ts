// ============================================================
// MONITORAMENTO — DESCIDA AUTOMÁTICA DAS MARCAÇÕES PRO MAPA.
//
// Rodada do mecanismo (23/12/2026): a classificação do webhook já
// gravava as marcações nas tabelas mon_* (monitoramentoPersistencia),
// mas a BOLINHA do cadastro-mãe só mudava quando alguém aplicava
// na mão. Este módulo fecha a lacuna:
//
//   mensagem de grupo liberado classificada venda/marcação
//     → bolinha disponivel vira RESERVADO (amarelo), com o
//       corretor e o horário no histórico da bolinha;
//     → a linha em mon_marcacoes ganha data.descida (registro da
//       aplicação);
//   bolinha já reservada/vendida por OUTRO → NÃO sobrescreve;
//     vira alerta de duplicidade/divergência em mon_alertas
//     (mesmos ids e textos da derivação — replay não duplica);
//   reservada pelo MESMO corretor → mantém, sem tocar em nada;
//   mensagem APAGADA (ou editada pra outra classificação) →
//     desfaz a aplicação dela: a bolinha volta a disponivel se
//     nenhuma outra marcação ativa segura o lote;
//   origem "importado" NÃO aplica nada.
//
// UMA LISTA SÓ manda na situação: mapaPontos (decisão do Rafael,
// 23/12/2026 22:58). Este módulo escreve SÓ nas bolinhas.
//
// PROVA DE APLICAÇÃO: a derivação pode regavar a linha de
// mon_marcacoes e apagar o data.descida — a prova que sobrevive
// é a entrada no histórico DA BOLINHA (origem "monitoramento" +
// mensagemId + chave). O data.descida é o caminho rápido; o
// histórico é a fonte da verdade pro desfazer.
//
// NUNCA lança: quem chama (webhook) pode ignorar o retorno; os
// erros voltam no resumo pra serem registrados no log do servidor.
// ============================================================

import {
  derivarRegistrosMonitoramento,
  gravarDerivacaoMonitoramento,
  type DerivacaoMonitoramento,
  type LinhaMensagemMon,
  type MarcacaoDoLoteMon,
} from "./monitoramentoPersistencia.js";
import {
  expandirItensDaMarcacao,
  normalizarTexto,
} from "../src/monitoramento/motor.js";

/** O `resultado` plano gravado em mon_mensagens pelo pipeline. */
interface ResultadoGravado {
  tipo?: string;
  chave?: string;
  empreendimento?: string;
  origem?: string;
  clienteNome?: string;
  etiqueta?: {
    empreendimento?: string;
    itens?: Array<{ quadra: unknown; lote: unknown }>;
  };
}
import {
  acharPonto,
  encontrarEmpreendimento,
  statusNormalizado,
  type LinhaEmpreendimento,
} from "./cadastroMapaPontos.js";
import {
  gravarCadastroComVersao,
  type PontoAlterado,
} from "./empreendimentoVersao.js";

export interface ResumoDescida {
  aplicadas: string[];
  mantidas: string[];
  duplicidades: string[];
  divergencias: string[];
  semBolinha: string[];
  semCadastro: boolean;
  desfeitas: string[];
  erros: string[];
}

function resumoVazio(): ResumoDescida {
  return {
    aplicadas: [],
    mantidas: [],
    duplicidades: [],
    divergencias: [],
    semBolinha: [],
    semCadastro: false,
    desfeitas: [],
    erros: [],
  };
}

type Supa = any;

async function lerLinhaMensagem(
  supabase: Supa,
  userId: string,
  linhaId: string
): Promise<LinhaMensagemMon | null> {
  const { data } = await supabase
    .from("mon_mensagens")
    .select(
      "id, grupo_jid, grupo_id, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, documento, recebida_em, resultado"
    )
    .eq("user_id", userId)
    .eq("id", linhaId)
    .maybeSingle();
  if (!data) return null;
  // O resultado gravado é PLANO ({ tipo, chave, empreendimento,
  // origem }) — o mesmo formato que a derivação consome.
  return data as LinhaMensagemMon;
}

async function lerEmpreendimentos(
  supabase: Supa
): Promise<LinhaEmpreendimento[]> {
  const { data } = await supabase.from("empreendimentos").select("id, data");
  return Array.isArray(data) ? data : [];
}

async function lerMarcacao(
  supabase: Supa,
  userId: string,
  marcacaoId: string
): Promise<any | null> {
  const { data } = await supabase
    .from("mon_marcacoes")
    .select("*")
    .eq("user_id", userId)
    .eq("id", marcacaoId)
    .maybeSingle();
  return data || null;
}

/**
 * Outra marcação ATIVA (aguardando confirmação / em negociação)
 * segurando o mesmo lote no mesmo empreendimento, de OUTRA
 * mensagem — é ela que diz quem reservou primeiro. O mensagemId
 * devolvido é o do WhatsApp (a derivação compara nesse espaço).
 */
async function outraMarcacaoAtiva(
  supabase: Supa,
  userId: string,
  empreendimento: string,
  chave: string,
  linhaIdExcluida: string
): Promise<MarcacaoDoLoteMon | null> {
  const { data } = await supabase
    .from("mon_marcacoes")
    .select("mensagem_id, cliente_nome, corretor_nome")
    .eq("user_id", userId)
    .eq("empreendimento_id", empreendimento)
    .eq("chave", chave)
    .in("estado", ["aguardando_confirmacao", "em_negociacao"])
    .neq("mensagem_id", linhaIdExcluida);
  const linhas = Array.isArray(data) ? data : [];
  if (linhas.length === 0) return null;
  return {
    mensagemId:
      String(linhas[0].mensagem_id || "").split(":").pop() ||
      String(linhas[0].mensagem_id || ""),
    clienteNome: linhas[0].cliente_nome ?? null,
    corretorNome: linhas[0].corretor_nome ?? null,
  };
}

function nomeComparavel(nome: unknown): string {
  return normalizarTexto(typeof nome === "string" ? nome : "");
}

/** Id da linha de mon_marcacoes de um item — MESMA regra da
 *  derivação: o primeiro lote usa o id da mensagem; os demais,
 *  `${id}:${chave}`; etiqueta usa `${id}:etq:${chave}`. */
function idDaMarcacaoDoItem(
  linhaId: string,
  chave: string,
  indice: number,
  deEtiqueta: boolean
): string {
  if (deEtiqueta) return `${linhaId}:etq:${chave}`;
  return indice === 0 ? linhaId : `${linhaId}:${chave}`;
}

/** A bolinha guarda a prova de que ESTA mensagem a reservou? */
function historicoProvaAplicacao(
  ponto: any,
  mensagemWhatsId: string,
  chave: string
): boolean {
  if (!Array.isArray(ponto?.historico)) return false;
  return ponto.historico.some(
    (h: any) =>
      h &&
      h.origem === "monitoramento" &&
      h.mensagemId === mensagemWhatsId &&
      h.chave === chave &&
      h.para === "reservado"
  );
}

function historicoDaBolinha(
  userId: string,
  alertaId: string,
  linha: LinhaMensagemMon,
  tipo: string
): Record<string, any> {
  // Mesmo formato do linhaHistorico da derivação.
  return {
    id: `hist:alerta:${alertaId}`,
    user_id: userId,
    entidade: "alerta",
    entidade_id: alertaId,
    acao: "aberto",
    detalhe: {
      mensagemId: linha.mensagem_id,
      grupoJid: linha.grupo_jid,
      origem: "motor",
      tipo,
    },
    ator: "motor",
    created_at: linha.recebida_em,
  };
}

/**
 * Alerta de duplicidade de UM item (lotes além do primeiro, que
 * a derivação não cobre — ela só alerta na chave principal).
 * Espelha id, campos e texto do alerta da derivação.
 */
function alertaDuplicidadeDoItem(params: {
  userId: string;
  linha: LinhaMensagemMon;
  empreendimento: string;
  quadra: string;
  lote: string;
  chave: string;
  detentor: MarcacaoDoLoteMon;
}): { alerta: Record<string, any>; historico: Record<string, any> } {
  const { userId, linha, empreendimento, quadra, lote, chave, detentor } =
    params;
  const alertaId = `dup:${normalizarTexto(empreendimento)}:${chave}`;
  return {
    alerta: {
      id: alertaId,
      user_id: userId,
      tipo: "duplicidade",
      empreendimento_id: empreendimento,
      quadra,
      lote,
      chave,
      resumo: `O mesmo lote (Quadra ${quadra}, Lote ${lote}) foi marcado por corretores diferentes. Só alerta — a bolinha não muda por causa da duplicidade e a decisão é do Rafael.`,
      evidencias: {
        mensagemIds: [detentor.mensagemId, linha.mensagem_id],
        grupoJid: linha.grupo_jid,
        corretores: [detentor.corretorNome || null, linha.remetente_nome || null],
      },
      estado: "pendente",
      created_at: linha.recebida_em,
    },
    historico: historicoDaBolinha(userId, alertaId, linha, "duplicidade"),
  };
}

/** Regra da duplicidade, idêntica à da derivação: clientes dos
 *  dois lados → cliente diferente; senão, corretor diferente. */
function ehDuplicidade(
  meuCliente: string,
  meuCorretor: string,
  detentor: MarcacaoDoLoteMon
): boolean {
  const clienteDela = nomeComparavel(detentor.clienteNome);
  if (meuCliente && clienteDela) return clienteDela !== meuCliente;
  const corretorDela = nomeComparavel(detentor.corretorNome);
  return !!corretorDela && !!meuCorretor && corretorDela !== meuCorretor;
}

/**
 * Aplica a descida de UMA mensagem já persistida e derivada:
 * bolinha disponivel → reservado; conflitos viram alertas;
 * nada é sobrescrito.
 */
export async function aplicarDescidaDaMensagem(
  supabase: Supa,
  userId: string,
  linhaId: string,
  opcoes: { agora?: Date } = {}
): Promise<ResumoDescida> {
  const resumo = resumoVazio();
  try {
    const linha = await lerLinhaMensagem(supabase, userId, linhaId);
    if (!linha) return resumo;
    const r = (linha.resultado || null) as ResultadoGravado | null;
    if (!r) return resumo;
    if (r.origem === "importado") return resumo;

    const itensTexto =
      (r.tipo === "venda" || r.tipo === "marcacao") && r.chave
        ? expandirItensDaMarcacao(linha.texto_original || "", r.chave)
        : [];
    const itensEtiqueta: Array<{ quadra: string; lote: string }> =
      Array.isArray((r as any).etiqueta?.itens) ? (r as any).etiqueta.itens : [];
    const empreendimento =
      r.empreendimento || (r as any).etiqueta?.empreendimento || "";
    if (
      !empreendimento ||
      (itensTexto.length === 0 && itensEtiqueta.length === 0)
    ) {
      return resumo;
    }

    const cadastro = encontrarEmpreendimento(
      await lerEmpreendimentos(supabase),
      empreendimento
    );
    if (!cadastro) {
      resumo.semCadastro = true;
      return resumo;
    }

    const agora = opcoes.agora ?? new Date();
    const agoraISO = agora.toISOString();
    const eventoISO = linha.recebida_em
      ? new Date(linha.recebida_em).toISOString()
      : agoraISO;
    const corretor = (linha.remetente_nome || "").trim();
    let cadastroMudou = false;
    // ETAPA 1 DA AUDITORIA (25/12/2026): pontos que esta descida
    // alterar, com o status em que foram encontrados — a
    // gravação final é com trava de versão (gravarCadastroCom
    // Versao): se outra gravação mexeu no cadastro no meio, só
    // estes pontos são aplicados sobre o estado fresco, e só
    // se ninguém tocou nos mesmos lotes.
    const alterados: PontoAlterado[] = [];

    const itens: Array<{
      quadra: string;
      lote: string;
      chave: string;
      marcacaoId: string;
      primario: boolean;
    }> = [
      ...itensTexto.map((it, i) => ({
        quadra: it.quadra,
        lote: it.lote,
        chave: it.chave,
        marcacaoId: idDaMarcacaoDoItem(linha.id, it.chave, i, false),
        primario: i === 0,
      })),
      ...itensEtiqueta.map((it) => {
        const chave = `${String(it.quadra).replace(/\s+/g, "")}-${String(it.lote).replace(/\s+/g, "")}`;
        return {
          quadra: String(it.quadra),
          lote: String(it.lote),
          chave,
          marcacaoId: idDaMarcacaoDoItem(linha.id, chave, 1, true),
          primario: false,
        };
      }),
    ];

    const gravarSoAlertas = async (d: DerivacaoMonitoramento) => {
      await gravarDerivacaoMonitoramento(supabase, {
        marcacoes: [],
        alertas: d.alertas,
        mapas: [],
        historico: d.historico,
      });
    };

    for (const item of itens) {
      try {
        const marcacao = await lerMarcacao(supabase, userId, item.marcacaoId);
        if (!marcacao) continue; // derivação ainda não gravou — a sincronização reaplica depois
        if (
          marcacao.estado === "cancelada" ||
          marcacao.estado === "corrigida"
        ) {
          continue;
        }

        const ponto = acharPonto(cadastro.data, item.quadra, item.lote);
        if (!ponto) {
          resumo.semBolinha.push(item.chave);
          continue;
        }

        // Já apliquei ESTA mensagem neste lote (prova no
        // histórico da bolinha): replay não reaplica nem alerta.
        if (historicoProvaAplicacao(ponto, linha.mensagem_id, item.chave)) {
          if (!marcacao.data?.descida?.aplicada) {
            await supabase
              .from("mon_marcacoes")
              .update({
                data: {
                  ...(marcacao.data || {}),
                  descida: {
                    aplicada: true,
                    em: marcacao.data?.descida?.em || agoraISO,
                    statusAnterior: "disponivel",
                    chave: item.chave,
                  },
                },
                updated_at: agoraISO,
              })
              .eq("user_id", userId)
              .eq("id", item.marcacaoId);
          }
          resumo.mantidas.push(item.chave);
          continue;
        }

        const statusAtual = statusNormalizado(ponto.status) || "disponivel";

        if (statusAtual === "disponivel") {
          alterados.push({
            quadra: item.quadra,
            lote: item.lote,
            statusBase: statusAtual,
            ponto,
          });
          ponto.status = "reservado";
          ponto.atualizadoEm = agoraISO;
          if (!Array.isArray(ponto.historico)) ponto.historico = [];
          ponto.historico.push({
            tipo: "alteracao_status",
            de: "disponivel",
            para: "reservado",
            usuario: corretor || "Monitoramento (grupo)",
            data: eventoISO,
            origem: "monitoramento",
            mensagemId: linha.mensagem_id,
            chave: item.chave,
            ...(marcacao.cliente_nome
              ? { clienteNome: marcacao.cliente_nome }
              : {}),
          });
          cadastroMudou = true;
          await supabase
            .from("mon_marcacoes")
            .update({
              data: {
                ...(marcacao.data || {}),
                descida: {
                  aplicada: true,
                  em: agoraISO,
                  statusAnterior: "disponivel",
                  chave: item.chave,
                },
              },
              updated_at: agoraISO,
            })
            .eq("user_id", userId)
            .eq("id", item.marcacaoId);
          resumo.aplicadas.push(item.chave);
          continue;
        }

        if (statusAtual === "reservado") {
          const detentor = await outraMarcacaoAtiva(
            supabase,
            userId,
            empreendimento,
            item.chave,
            linha.id
          );
          const meuCliente = nomeComparavel(marcacao.cliente_nome);
          const meuCorretor = nomeComparavel(corretor);
          if (
            detentor &&
            nomeComparavel(detentor.corretorNome) === meuCorretor &&
            meuCorretor !== ""
          ) {
            resumo.mantidas.push(item.chave);
            continue;
          }
          if (
            detentor &&
            ehDuplicidade(meuCliente, meuCorretor, detentor)
          ) {
            if (item.primario) {
              const derivacao = derivarRegistrosMonitoramento(linha, userId, {
                marcacoesDoLote: [detentor],
              });
              await gravarSoAlertas(derivacao);
              if (derivacao.alertas.some((a) => a.tipo === "duplicidade")) {
                resumo.duplicidades.push(item.chave);
              } else {
                resumo.mantidas.push(item.chave);
              }
            } else {
              const { alerta, historico } = alertaDuplicidadeDoItem({
                userId,
                linha,
                empreendimento,
                quadra: item.quadra,
                lote: item.lote,
                chave: item.chave,
                detentor,
              });
              await gravarDerivacaoMonitoramento(supabase, {
                marcacoes: [],
                alertas: [alerta],
                mapas: [],
                historico: [historico],
              });
              resumo.duplicidades.push(item.chave);
            }
            continue;
          }
          if (!detentor) {
            // Reservado por FORA do Monitoramento (cadastro
            // manual, contrato): não sobrescreve e alerta como
            // duplicidade com o detentor sendo o próprio cadastro.
            const detentorCadastro: MarcacaoDoLoteMon = {
              mensagemId: "cadastro",
              clienteNome: ponto.clienteNome ?? null,
              corretorNome: null,
            };
            const { alerta, historico } = alertaDuplicidadeDoItem({
              userId,
              linha,
              empreendimento,
              quadra: item.quadra,
              lote: item.lote,
              chave: item.chave,
              detentor: detentorCadastro,
            });
            await gravarDerivacaoMonitoramento(supabase, {
              marcacoes: [],
              alertas: [alerta],
              mapas: [],
              historico: [historico],
            });
            resumo.duplicidades.push(item.chave);
            continue;
          }
          // Detentor existe, mas a regra não classifica como
          // duplicidade (ex.: mesmo cliente): mantém.
          resumo.mantidas.push(item.chave);
          continue;
        }

        // vendido / indisponivel / bloqueado: divergência — a
        // derivação cobre a chave principal; os demais itens
        // ganham o alerta espelhado com id próprio.
        if (item.primario) {
          const derivacao = derivarRegistrosMonitoramento(linha, userId, {
            statusLoteCadastro: statusAtual,
          });
          await gravarSoAlertas(derivacao);
          if (derivacao.alertas.length > 0) {
            resumo.divergencias.push(item.chave);
          }
        } else {
          const alertaId = `div:${linha.id}:${item.chave}`;
          const alerta = {
            id: alertaId,
            user_id: userId,
            tipo: "lote_indisponivel_marcado",
            empreendimento_id: empreendimento,
            quadra: item.quadra,
            lote: item.lote,
            chave: item.chave,
            resumo: `Marcação nova chegou pra um lote que o mapa oficial já mostra como ${statusAtual} (Quadra ${item.quadra}, Lote ${item.lote}). Nada foi alterado — decisão do Rafael.`,
            evidencias: {
              mensagemId: linha.mensagem_id,
              grupoJid: linha.grupo_jid,
              texto: linha.texto_original || "",
              statusCadastro: statusAtual,
            },
            estado: "pendente",
            created_at: linha.recebida_em,
          };
          await gravarDerivacaoMonitoramento(supabase, {
            marcacoes: [],
            alertas: [alerta],
            mapas: [],
            historico: [
              historicoDaBolinha(userId, alertaId, linha, "lote_indisponivel_marcado"),
            ],
          });
          resumo.divergencias.push(item.chave);
        }
      } catch (e) {
        resumo.erros.push(
          `${item.chave}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    if (cadastroMudou) {
      // ETAPA 1 DA AUDITORIA (25/12/2026): gravação com trava
      // de versão — nunca o objeto lido no começo por cima de
      // um cadastro que mudou no meio. Conflito NÃO sobrescreve
      // nada: fica no resumo (a próxima sincronização reaplica
      // pela prova no histórico/marcação).
      const gravacao = await gravarCadastroComVersao(supabase, cadastro, alterados);
      if (!gravacao.gravou) {
        resumo.erros.push(
          `conflito de versão ao gravar o cadastro: ${gravacao.conflito || "versão divergente"} — nada foi sobrescrito`
        );
      }
    }
  } catch (e) {
    resumo.erros.push(e instanceof Error ? e.message : String(e));
  }
  return resumo;
}

/**
 * Desfaz a descida de uma mensagem cuja marcação NÃO vale mais
 * (apagada → cancelada; editada pra outra classificação →
 * corrigida): cada bolinha que ESTA mensagem reservou volta a
 * disponivel — só se continuar reservada, sem venda/contrato
 * amarrado e sem outra marcação ativa segurando o lote.
 *
 * Chamar DEPOIS da sincronização das tabelas (é o estado final
 * da marcação que diz se ela órfã). Idempotente.
 */
export async function desfazerDescidaDaMensagem(
  supabase: Supa,
  userId: string,
  linhaId: string,
  opcoes: { agora?: Date } = {}
): Promise<ResumoDescida> {
  const resumo = resumoVazio();
  try {
    const linha = await lerLinhaMensagem(supabase, userId, linhaId);
    const { data } = await supabase
      .from("mon_marcacoes")
      .select("*")
      .eq("user_id", userId)
      .eq("mensagem_id", linhaId);
    const linhas = Array.isArray(data) ? data : [];
    // Órfãs: a marcação não está mais ativa (cancelada/corrigida)
    // ou carrega o registro da descida sem estar ativa.
    const orfas = linhas.filter(
      (m: any) =>
        m &&
        (m.estado === "cancelada" ||
          m.estado === "corrigida" ||
          m.data?.descida?.aplicada) &&
        m.estado !== "aguardando_confirmacao" &&
        m.estado !== "em_negociacao" &&
        m.estado !== "confirmada"
    );
    if (orfas.length === 0) return resumo;

    const agora = opcoes.agora ?? new Date();
    const agoraISO = agora.toISOString();
    const cadastros = await lerEmpreendimentos(supabase);
    // ETAPA 1 DA AUDITORIA (25/12/2026): por cadastro, os pontos
    // desfeitos (com o status-base "reservado") — a gravação é
    // com trava de versão, igual à da descida.
    const mudados = new Map<
      string,
      { cadastro: LinhaEmpreendimento; alterados: PontoAlterado[] }
    >();
    // REVISÃO DA ETAPA 1 (25/12/2026): a atualização da
    // marcação (mon_marcacoes com descida.desfeitaEm) NÃO é
    // mais feita durante a coleta — ela fica pendente aqui e
    // só é aplicada DEPOIS que a gravação do cadastro daquele
    // empreendimento é confirmada. Antes, a marcação era
    // atualizada primeiro e, se a gravação do cadastro caísse
    // em conflito de versão, os dois ficavam diferentes (a
    // marcação dizia "desfeita" e a bolinha seguia reservada).
    const atualizacoesMarcacao: Array<{
      cadastroId: string;
      marcacaoId: string;
      chave: string;
      dataNova: any;
      agoraISO: string;
    }> = [];
    const whatsId = linha?.mensagem_id || "";

    for (const marcacao of orfas) {
      try {
        const cadastro = encontrarEmpreendimento(
          cadastros,
          marcacao.empreendimento_id || ""
        );
        if (!cadastro) continue;
        const [quadra, lote] = String(marcacao.chave || "").split("-");
        if (!quadra || !lote) continue;
        const ponto = acharPonto(cadastro.data, quadra, lote);
        if (!ponto) continue;
        if (statusNormalizado(ponto.status) !== "reservado") continue;
        if (ponto.vendaId || ponto.contratoReservaId) continue;
        // A prova: foi ESTA mensagem que reservou (histórico da
        // bolinha) ou a própria linha guarda o registro.
        const provada =
          marcacao.data?.descida?.aplicada ||
          (whatsId &&
            historicoProvaAplicacao(ponto, whatsId, marcacao.chave));
        if (!provada) continue;
        const detentor = await outraMarcacaoAtiva(
          supabase,
          userId,
          marcacao.empreendimento_id,
          marcacao.chave,
          linhaId
        );
        if (detentor) continue;
        const anterior =
          typeof marcacao.data?.descida?.statusAnterior === "string" &&
          marcacao.data.descida.statusAnterior
            ? marcacao.data.descida.statusAnterior
            : "disponivel";
        {
          const reg = mudados.get(cadastro.id) || { cadastro, alterados: [] };
          reg.alterados.push({
            quadra,
            lote,
            statusBase: "reservado",
            ponto,
          });
          mudados.set(cadastro.id, reg);
        }
        ponto.status = anterior;
        ponto.atualizadoEm = agoraISO;
        if (!Array.isArray(ponto.historico)) ponto.historico = [];
        ponto.historico.push({
          tipo: "alteracao_status",
          de: "reservado",
          para: anterior,
          usuario: marcacao.corretor_nome || "Monitoramento (grupo)",
          data: agoraISO,
          origem: "monitoramento",
          motivo: "mensagem_apagada",
          mensagemId: whatsId || marcacao.mensagem_id,
          chave: marcacao.chave,
        });
        if (marcacao.data?.descida) {
          // Só registra a intenção — a escrita na marcação
          // acontece depois da gravação do cadastro (abaixo).
          atualizacoesMarcacao.push({
            cadastroId: cadastro.id,
            marcacaoId: marcacao.id,
            chave: marcacao.chave,
            dataNova: {
              ...marcacao.data,
              descida: {
                ...marcacao.data.descida,
                desfeitaEm: agoraISO,
                motivo: "mensagem_apagada",
              },
            },
            agoraISO,
          });
        } else {
          // Sem registro de descida na marcação, não há o que
          // atualizar nela — a desfazida conta com a gravação
          // do cadastro (aplicada no laço final, abaixo).
          atualizacoesMarcacao.push({
            cadastroId: cadastro.id,
            marcacaoId: "",
            chave: marcacao.chave,
            dataNova: null,
            agoraISO,
          });
        }
      } catch (e) {
        resumo.erros.push(
          `${marcacao?.chave}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    for (const { cadastro, alterados } of mudados.values()) {
      // ORDEM (revisão da Etapa 1): PRIMEIRO o cadastro. A
      // marcação só é atualizada depois da gravação confirmada
      // — se o cadastro for recusado (conflito de versão), a
      // marcação NÃO muda e os dois nunca ficam diferentes.
      const gravacao = await gravarCadastroComVersao(supabase, cadastro, alterados);
      if (!gravacao.gravou) {
        resumo.erros.push(
          `conflito de versão ao desfazer no cadastro: ${gravacao.conflito || "versão divergente"} — nada foi sobrescrito`
        );
        continue;
      }
      for (const atu of atualizacoesMarcacao.filter((a) => a.cadastroId === cadastro.id)) {
        if (atu.marcacaoId && atu.dataNova) {
          await supabase
            .from("mon_marcacoes")
            .update({ data: atu.dataNova, updated_at: atu.agoraISO })
            .eq("user_id", userId)
            .eq("id", atu.marcacaoId);
        }
        resumo.desfeitas.push(atu.chave);
      }
    }
  } catch (e) {
    resumo.erros.push(e instanceof Error ? e.message : String(e));
  }
  return resumo;
}
