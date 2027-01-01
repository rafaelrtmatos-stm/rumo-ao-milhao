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
//   EXCEÇÃO (regra do Rafael, 27/12/2026): marcação de VENDA de
//     outro corretor sobre lote cuja reserva ativa é do PRÓPRIO
//     Rafael (a mensagem que originou a reserva é dele — deMim)
//     → a reserva dele CAI e a bolinha vira VENDIDO na hora, com
//     o vendedor = quem marcou; a marcação dele é liberada com
//     encerradaPor "venda_no_grupo", a do vendedor é confirmada,
//     e o alerta de duplicidade é gravado explicando a queda.
//     Lote com venda/contrato amarrado (vendaId/contratoReservaId)
//     NÃO vira: segue o alerta de hoje. Os demais casos (reserva
//     de outro corretor, marcação sem a palavra venda, ele mesmo
//     marcando) seguem exatamente como estavam;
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

import { lerEmpreendimentosCopia } from "./copiaEmpreendimentos.js";
import { reservaVencidaDoPonto } from "./marcarLote.js";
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
  lotes?: string[];
  empreendimento?: string;
  origem?: string;
  deMim?: boolean;
  clienteNome?: string;
  etiqueta?: {
    empreendimento?: string;
    itens?: Array<{ quadra: unknown; lote: unknown }>;
  };
}
import {
  criarExecutorSupabase,
  gravarComTrava,
  versaoDoRegistro,
} from "./empreendimentoVersao.js";
import {
  acharPonto,
  encontrarEmpreendimento,
  statusNormalizado,
  type LinhaEmpreendimento,
} from "./cadastroMapaPontos.js";

export interface ResumoDescida {
  aplicadas: string[];
  mantidas: string[];
  duplicidades: string[];
  divergencias: string[];
  /** Reservas do Rafael derrubadas por venda no grupo (27/12/2026). */
  vendasNoGrupo: string[];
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
    vendasNoGrupo: [],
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
  const { data } = await lerEmpreendimentosCopia(supabase, true);
  return Array.isArray(data) ? data : [];
}

/**
 * Grava o cadastro-mãe com a trava de versão (Etapa 1): o UPDATE só
 * atinge a linha se o _versao ainda for o que foi lido. Quem chama
 * só mexe na marcação DEPOIS desta confirmação — cadastro recusado
 * (outra tela gravou antes) deixa a marcação intacta.
 */
async function gravarCadastroComTrava(
  supabase: Supa,
  cadastro: LinhaEmpreendimento
): Promise<boolean> {
  const r = await gravarComTrava(criarExecutorSupabase(supabase), {
    id: cadastro.id,
    userId: "shared",
    dados: cadastro.data,
    versaoEsperada: versaoDoRegistro(cadastro.data),
  });
  if (r.ok) cadastro.data = r.dados;
  return r.ok;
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
  linhaIdExcluida: string,
  /** Momento da mensagem nova: marcação 24h mais velha já venceu. */
  quandoMs = Date.now()
): Promise<MarcacaoDoLoteMon | null> {
  const { data } = await supabase
    .from("mon_marcacoes")
    .select("id, mensagem_id, cliente_nome, corretor_nome, ocorrida_em, data")
    .eq("user_id", userId)
    .eq("empreendimento_id", empreendimento)
    .eq("chave", chave)
    .in("estado", ["aguardando_confirmacao", "em_negociacao"])
    .neq("mensagem_id", linhaIdExcluida);
  // A primeira que marcou é a dona do lote.
  const linhas = (Array.isArray(data) ? [...data] : [])
    .filter(
      (m: any) =>
        !m.ocorrida_em ||
        quandoMs - new Date(m.ocorrida_em).getTime() < 24 * 3600_000
    )
    .sort((a: any, b: any) =>
    String(a.ocorrida_em || "").localeCompare(String(b.ocorrida_em || ""))
  );
  if (linhas.length === 0) return null;
  return {
    mensagemId:
      String(linhas[0].mensagem_id || "").split(":").pop() ||
      String(linhas[0].mensagem_id || ""),
    clienteNome: linhas[0].cliente_nome ?? null,
    corretorNome: linhas[0].corretor_nome ?? null,
    marcacaoId: linhas[0].id,
    linhaId: linhas[0].mensagem_id,
    data: linhas[0].data ?? null,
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

/** A bolinha foi reservada pelo botão Reservar do mapa do
 *  Monitoramento (28/12/2026)? Nesse fluxo o SISTEMA grava a
 *  reserva no cadastro primeiro (a entrada do histórico que virou
 *  a bolinha pra reservado leva o carimbo `aguardandoGrupo`) e o
 *  post no grupo vem logo em seguida — a mensagem que chega é a
 *  MESMA reserva, não uma segunda. Só vale se o carimbo for da
 *  ÚLTIMA mudança de status da bolinha e tiver acontecido perto
 *  da mensagem (nunca depois dela, além de 5 min de folga).
 *  A PERTO é medida do LANÇAMENTO no sistema (`registradoEm`,
 *  01/01/2027): com o horário informado da reserva, o `data` da
 *  entrada pode ser de horas (ou dias) antes — é o horário em que
 *  o corretor reservou, não o do lançamento — e a fusão é sobre o
 *  lançamento. Entrada antiga, sem `registradoEm`, usa o `data`
 *  como sempre. */
function reservaDoSistemaAguardandoGrupo(ponto: any, eventoISO: string): boolean {
  if (!Array.isArray(ponto?.historico)) return false;
  for (let i = ponto.historico.length - 1; i >= 0; i--) {
    const h = ponto.historico[i];
    if (!h || typeof h.para !== "string") continue;
    if (h.para !== "reservado" || h.aguardandoGrupo !== true) return false;
    const quando = new Date(h.registradoEm || h.data || "").getTime();
    const evento = new Date(eventoISO).getTime();
    return (
      Number.isFinite(quando) &&
      Number.isFinite(evento) &&
      quando <= evento + 5 * 60_000 &&
      evento - quando <= 24 * 3600_000
    );
  }
  return false;
}

/** A bolinha guarda a prova de que ESTA mensagem FUNDIU com uma
 *  reserva gravada pelo sistema (botão Reservar do Monitoramento,
 *  28/12/2026)? Nesse caso apagar a mensagem NÃO desfaz a reserva:
 *  o status anterior à mensagem já era "reservado". A prova mora
 *  no histórico da bolinha porque a sincronização da mensagem
 *  apagada reescreve o `data` da marcação e apaga o carimbo da
 *  descida — o histórico do ponto é o que sobra. */
function historicoProvaFusao(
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
      h.fundidaComCadastro === true
  );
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

/** A bolinha guarda a prova de que ESTA mensagem a vendeu pela
 *  regra da venda no grupo sobre a reserva dele? (replay da mesma
 *  mensagem não reaplica nem realerta) */
function historicoProvaVendaNoGrupo(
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
      h.para === "vendido" &&
      h.motivo === "venda_no_grupo"
  );
}

/** A mensagem que originou a marcação detentora é do PRÓPRIO
 *  Rafael? Critério: `resultado.deMim` da linha de origem — o
 *  mesmo usado em reservaDeOutro.ts (26/12/2026). */
async function mensagemEhDele(
  supabase: Supa,
  userId: string,
  linhaId: string
): Promise<boolean> {
  if (!linhaId) return false;
  const { data } = await supabase
    .from("mon_mensagens")
    .select("resultado")
    .eq("user_id", userId)
    .eq("id", linhaId)
    .maybeSingle();
  return (data as any)?.resultado?.deMim === true;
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

/**
 * Alerta da regra da venda no grupo (27/12/2026): mesmo id e tipo
 * do alerta de duplicidade (é assim que ele enxerga o caso), mas
 * o resumo conta o que aconteceu de verdade — a reserva dele
 * caiu e o lote ficou vendido, com o nome de quem vendeu.
 */
function alertaVendaNoGrupo(params: {
  userId: string;
  linha: LinhaMensagemMon;
  empreendimento: string;
  quadra: string;
  lote: string;
  chave: string;
  detentor: MarcacaoDoLoteMon;
  vendedor: string;
}): { alerta: Record<string, any>; historico: Record<string, any> } {
  const { userId, linha, empreendimento, quadra, lote, chave, detentor, vendedor } =
    params;
  const alertaId = `dup:${normalizarTexto(empreendimento)}:${chave}`;
  const quemReservou = detentor.corretorNome || "Rafael";
  return {
    alerta: {
      id: alertaId,
      user_id: userId,
      tipo: "duplicidade",
      empreendimento_id: empreendimento,
      quadra,
      lote,
      chave,
      resumo: `Venda no grupo sobre a reserva do Rafael: ${vendedor || "outro corretor"} marcou VENDIDO o lote (Quadra ${quadra}, Lote ${lote}) que estava reservado por ${quemReservou}. Pela regra dele (27/12/2026), a reserva caiu e o lote ficou vendido na hora, com o vendedor ${vendedor || "que marcou"}.`,
      evidencias: {
        mensagemIds: [detentor.mensagemId, linha.mensagem_id],
        grupoJid: linha.grupo_jid,
        corretores: [detentor.corretorNome || null, linha.remetente_nome || null],
        regra: "venda_no_grupo",
        reservaCaida: true,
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
        ? expandirItensDaMarcacao(linha.texto_original || "", r.chave, r.lotes)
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
      empreendimento,
      linha.texto_original || "",
      [...itensTexto, ...itensEtiqueta]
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
    // Marcações só são carimbadas DEPOIS do cadastro confirmado
    // (Etapa 1): se a trava recusar, a marcação fica intacta.
    const pendentesDescida: Array<{
      marcacaoId: string;
      chave: string;
      data: Record<string, any>;
    }> = [];
    // Regra da venda no grupo (27/12/2026): carimbos e o alerta só
    // rodam DEPOIS do cadastro gravado com a trava (Etapa 1).
    const pendentesPosGravacao: Array<() => Promise<void>> = [];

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

        // Já vendi ESTE lote por ESTA mensagem pela regra da
        // venda no grupo (prova no histórico da bolinha): replay
        // não reaplica nem realerta — só completa o carimbo de
        // confirmação da marcação, se ele ainda estiver aberto.
        if (historicoProvaVendaNoGrupo(ponto, linha.mensagem_id, item.chave)) {
          if (
            marcacao.estado === "aguardando_confirmacao" ||
            marcacao.estado === "em_negociacao"
          ) {
            await supabase
              .from("mon_marcacoes")
              .update({
                estado: "confirmada",
                confirmada_em: marcacao.confirmada_em || agoraISO,
                data: {
                  ...(marcacao.data || {}),
                  vendaNoGrupo:
                    (marcacao.data as any)?.vendaNoGrupo ?? { em: agoraISO },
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
        // Reserva vencida não segura o lote: quem marcar agora fica com ele.
        const vencida = reservaVencidaDoPonto(ponto);

        if (statusAtual === "disponivel" || vencida) {
          const venceuDe = vencida || ponto.reservaVencida || null;
          delete ponto.reservaVencida;
          delete ponto.reserva;
          ponto.status = "reservado";
          ponto.atualizadoEm = agoraISO;
          if (!Array.isArray(ponto.historico)) ponto.historico = [];
          ponto.historico.push({
            tipo: "alteracao_status",
            de: statusAtual,
            para: "reservado",
            usuario: corretor || "Monitoramento (grupo)",
            data: eventoISO,
            origem: "monitoramento",
            mensagemId: linha.mensagem_id,
            chave: item.chave,
            ...(venceuDe ? { eraReservaVencidaDe: venceuDe.corretor || null } : {}),
            ...(marcacao.cliente_nome
              ? { clienteNome: marcacao.cliente_nome }
              : {}),
          });
          cadastroMudou = true;
          pendentesDescida.push({
            marcacaoId: item.marcacaoId,
            chave: item.chave,
            data: {
              ...(marcacao.data || {}),
              descida: {
                aplicada: true,
                em: agoraISO,
                statusAnterior: statusAtual,
                ...(venceuDe ? { reservaVencidaAnterior: venceuDe } : {}),
                chave: item.chave,
              },
            },
          });
          continue;
        }

        if (statusAtual === "reservado") {
          const detentor = await outraMarcacaoAtiva(
            supabase,
            userId,
            empreendimento,
            item.chave,
            linha.id,
            new Date(eventoISO).getTime()
          );
          const meuCliente = nomeComparavel(marcacao.cliente_nome);
          const meuCorretor = nomeComparavel(corretor);
          if (
            detentor &&
            nomeComparavel(detentor.corretorNome) === meuCorretor &&
            meuCorretor !== ""
          ) {
            // O lote já está reservado por uma marcação DO MESMO
            // corretor: a reserva não muda, mas ESTA marcação
            // também conta como descida (correção 31/12/2026 —
            // caso Q44 do Paes: a mensagem nova dele chegava com a
            // bolinha já reservada pela marcação anterior, ficava
            // sem a prova de descida e a Central a chamava de
            // "vencida"). O statusAnterior "reservado" diz a
            // verdade pro desfazer: antes dela o lote já estava
            // reservado — igual ao carimbo da fusão com o cadastro.
            if (!marcacao.data?.descida?.aplicada) {
              await supabase
                .from("mon_marcacoes")
                .update({
                  data: {
                    ...(marcacao.data || {}),
                    descida: {
                      aplicada: true,
                      em: agoraISO,
                      statusAnterior: "reservado",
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
          // REGRA DO RAFAEL (27/12/2026): marcação de VENDA de
          // outro corretor sobre a reserva ativa DELE → a reserva
          // cai e o lote fica VENDIDO na hora. Só vale quando:
          // a marcação nova é de venda (a dele continua valendo
          // pra marcação comum — duplicidade de sempre); a
          // reserva detentora é dele (mensagem de origem deMim);
          // a mensagem nova NÃO é dele; e o lote não tem venda
          // nem contrato amarrado no cadastro.
          if (
            (marcacao as any).tipo === "venda" &&
            detentor &&
            detentor.marcacaoId &&
            detentor.linhaId &&
            r.deMim !== true &&
            !ponto.vendaId &&
            !ponto.contratoReservaId &&
            (await mensagemEhDele(supabase, userId, detentor.linhaId))
          ) {
            ponto.status = "vendido";
            ponto.atualizadoEm = agoraISO;
            if (!Array.isArray(ponto.historico)) ponto.historico = [];
            ponto.historico.push({
              tipo: "alteracao_status",
              de: "reservado",
              para: "vendido",
              usuario: corretor || "Monitoramento (grupo)",
              data: eventoISO,
              origem: "monitoramento",
              motivo: "venda_no_grupo",
              mensagemId: linha.mensagem_id,
              chave: item.chave,
              reservaCaidaDe: detentor.corretorNome || null,
              reservaMensagemId: detentor.mensagemId,
              ...(marcacao.cliente_nome
                ? { clienteNome: marcacao.cliente_nome }
                : {}),
            });
            cadastroMudou = true;
            const { alerta, historico } = alertaVendaNoGrupo({
              userId,
              linha,
              empreendimento,
              quadra: item.quadra,
              lote: item.lote,
              chave: item.chave,
              detentor,
              vendedor: corretor,
            });
            const marcacaoVendedor = marcacao;
            const marcacaoDele = detentor;
            pendentesPosGravacao.push(async () => {
              await gravarDerivacaoMonitoramento(supabase, {
                marcacoes: [],
                alertas: [alerta],
                mapas: [],
                historico: [historico],
              });
              await supabase
                .from("mon_marcacoes")
                .update({
                  estado: "confirmada",
                  confirmada_em: agoraISO,
                  data: {
                    ...(marcacaoVendedor.data || {}),
                    vendaNoGrupo: {
                      em: agoraISO,
                      sobreReservaDe: marcacaoDele.corretorNome || null,
                      reservaMensagemId: marcacaoDele.mensagemId,
                    },
                  },
                  updated_at: agoraISO,
                })
                .eq("user_id", userId)
                .eq("id", item.marcacaoId);
              await supabase
                .from("mon_marcacoes")
                .update({
                  estado: "liberada",
                  data: {
                    ...(marcacaoDele.data || {}),
                    encerradaEm: agoraISO,
                    encerradaPor: "venda_no_grupo",
                    vendaDoCorretor: corretor || null,
                    vendaMensagemId: linha.mensagem_id,
                  },
                  updated_at: agoraISO,
                })
                .eq("user_id", userId)
                .eq("id", marcacaoDele.marcacaoId);
            });
            resumo.vendasNoGrupo.push(item.chave);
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
          // RESERVA PELO MAPA DO MONITORAMENTO (28/12/2026): a
          // bolinha já está reservada porque o próprio sistema
          // gravou a reserva pelo botão Reservar (carimbo
          // aguardandoGrupo) e ESTA mensagem — enviada pelo mapa,
          // dele — é o post dessa mesma reserva no grupo. FUNDE:
          // é uma reserva só, sem duplicar e sem alerta de
          // duplicidade contra ele mesmo. A marcação ganha o
          // carimbo da descida com statusAnterior "reservado":
          // se a mensagem for apagada depois, o desfazer devolve
          // "reservado" — a reserva do sistema NÃO cai junto.
          if (
            !detentor &&
            r.deMim === true &&
            r.origem === "mapa" &&
            (marcacao as any).tipo === "marcacao" &&
            reservaDoSistemaAguardandoGrupo(ponto, eventoISO)
          ) {
            if (!Array.isArray(ponto.historico)) ponto.historico = [];
            ponto.historico.push({
              tipo: "alteracao_status",
              de: "reservado",
              para: "reservado",
              usuario: corretor || "Monitoramento (grupo)",
              data: eventoISO,
              origem: "monitoramento",
              mensagemId: linha.mensagem_id,
              chave: item.chave,
              fundidaComCadastro: true,
            });
            cadastroMudou = true;
            pendentesDescida.push({
              marcacaoId: item.marcacaoId,
              chave: item.chave,
              data: {
                ...(marcacao.data || {}),
                descida: {
                  aplicada: true,
                  em: agoraISO,
                  statusAnterior: "reservado",
                  fundidaComCadastro: true,
                  chave: item.chave,
                },
              },
            });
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
      const gravou = await gravarCadastroComTrava(supabase, cadastro);
      if (!gravou) {
        resumo.erros.push(
          "cadastro atualizado em outra tela: descida não aplicada e marcação intacta"
        );
      } else {
        for (const pendente of pendentesDescida) {
          await supabase
            .from("mon_marcacoes")
            .update({ data: pendente.data, updated_at: agoraISO })
            .eq("user_id", userId)
            .eq("id", pendente.marcacaoId);
          resumo.aplicadas.push(pendente.chave);
        }
        for (const pos of pendentesPosGravacao) {
          try {
            await pos();
          } catch (e) {
            resumo.erros.push(
              `venda no grupo: ${e instanceof Error ? e.message : String(e)}`
            );
          }
        }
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
    const agora = opcoes.agora ?? new Date();
    const agoraISO = agora.toISOString();
    const whatsId = linha?.mensagem_id || "";
    // Mensagem editada troca o lote da própria linha: o lote antigo some
    // das tabelas e só a bolinha lembra que foi esta mensagem.
    const podeTerSobra = !!linha && linhas.length > 0;
    if (orfas.length === 0 && !podeTerSobra) return resumo;
    const cadastros = await lerEmpreendimentos(supabase);
    for (const c of podeTerSobra ? cadastros : []) {
      for (const p of Array.isArray(c?.data?.mapaPontos) ? c.data.mapaPontos : []) {
        if (statusNormalizado(p?.status) !== "reservado") continue;
        const h = Array.isArray(p.historico) ? p.historico[p.historico.length - 1] : null;
        if (h?.origem !== "monitoramento" || h.mensagemId !== whatsId || h.para !== "reservado") continue;
        if (linhas.some((m: any) => m?.chave === h.chave)) continue;
        orfas.push({
          id: `${linhaId}:${h.chave}`,
          mensagem_id: linhaId,
          empreendimento_id: c.data.nome,
          chave: h.chave,
          corretor_nome: linha!.remetente_nome,
          estado: "corrigida",
          data: { descida: { aplicada: true, statusAnterior: "disponivel" } },
        });
      }
    }
    if (orfas.length === 0) return resumo;
    const mudados = new Map<string, LinhaEmpreendimento>();
    // Etapa 1: a marcação só é carimbada DEPOIS do cadastro
    // confirmado; cadastro recusado = marcação intacta.
    const pendentesDesfazer: Array<{
      cadastroId: string;
      marcacaoId: string;
      chave: string;
      empreendimentoId: string;
      /** Status que a bolinha assume com o desfazer desta marcação. */
      anterior: string;
      data: Record<string, any> | null;
    }> = [];

    for (const marcacao of orfas) {
      try {
        const cadastro = encontrarEmpreendimento(
          cadastros,
          marcacao.empreendimento_id || "",
          marcacao.texto_original || "",
          [marcacao]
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
          linhaId,
          agora.getTime()
        );
        if (detentor) {
          // Outra marcação ativa segura o lote: a reserva NÃO cai
          // — ela PASSA pra essa marcação (correção 31/12/2026,
          // caso Q44 do Paes: a mensagem dele foi apagada, a
          // seguinte já estava marcada e ficava órfã "sem descida"
          // pra sempre, e a Central a chamava de vencida). A
          // detentora ganha a prova de descida com statusAnterior
          // "reservado": antes dela o lote já estava reservado.
          if (
            detentor.marcacaoId &&
            !(detentor.data as any)?.descida?.aplicada
          ) {
            await supabase
              .from("mon_marcacoes")
              .update({
                data: {
                  ...(detentor.data || {}),
                  descida: {
                    aplicada: true,
                    em: agoraISO,
                    statusAnterior: "reservado",
                    chave: marcacao.chave,
                  },
                },
                updated_at: agoraISO,
              })
              .eq("user_id", userId)
              .eq("id", detentor.marcacaoId);
            resumo.mantidas.push(marcacao.chave);
          }
          continue;
        }
        let anterior =
          typeof marcacao.data?.descida?.statusAnterior === "string" &&
          marcacao.data.descida.statusAnterior
            ? marcacao.data.descida.statusAnterior
            : "disponivel";
        // Reserva do botão Reservar fundida com este post
        // (28/12/2026): antes da mensagem a bolinha JÁ estava
        // reservada pelo sistema — apagar o post devolve
        // "reservado", nunca "disponivel".
        if (
          anterior !== "reservado" &&
          historicoProvaFusao(ponto, whatsId, marcacao.chave)
        ) {
          anterior = "reservado";
        }
        ponto.status = anterior;
        if (["reservado", "disponivel"].includes(String(anterior)) && marcacao.data?.descida?.reservaVencidaAnterior) {
          ponto.reservaVencida = marcacao.data.descida.reservaVencidaAnterior;
        }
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
        mudados.set(cadastro.id, cadastro);
        pendentesDesfazer.push({
          cadastroId: cadastro.id,
          marcacaoId: marcacao.id,
          chave: marcacao.chave,
          empreendimentoId: marcacao.empreendimento_id || "",
          anterior,
          data: marcacao.data?.descida
            ? {
                ...marcacao.data,
                descida: {
                  ...marcacao.data.descida,
                  desfeitaEm: agoraISO,
                  motivo: "mensagem_apagada",
                },
              }
            : null,
        });
      } catch (e) {
        resumo.erros.push(
          `${marcacao?.chave}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    // Cadastro PRIMEIRO (com trava); marcação só depois da
    // confirmação. Recusado = marcação intacta, nada desfeito.
    const liberados: Array<{ empreendimentoId: string; chave: string }> = [];
    for (const cadastro of mudados.values()) {
      const gravou = await gravarCadastroComTrava(supabase, cadastro);
      const pendentes = pendentesDesfazer.filter(
        (p) => p.cadastroId === cadastro.id
      );
      if (!gravou) {
        resumo.erros.push(
          `cadastro ${cadastro.id} atualizado em outra tela: desfazer não aplicado e marcação intacta`
        );
        continue;
      }
      for (const pendente of pendentes) {
        if (pendente.data) {
          await supabase
            .from("mon_marcacoes")
            .update({ data: pendente.data, updated_at: agoraISO })
            .eq("user_id", userId)
            .eq("id", pendente.marcacaoId);
        }
        resumo.desfeitas.push(pendente.chave);
        if (pendente.anterior === "disponivel" && pendente.empreendimentoId) {
          liberados.push({
            empreendimentoId: pendente.empreendimentoId,
            chave: pendente.chave,
          });
        }
      }
    }

    // ── Reprocesso (correção 31/12/2026, caso Q44 do Paes) ────
    // Lote que o desfazer soltou de verdade (voltou a disponivel):
    // as marcações ABERTAS dele são reprocessadas, da mais antiga
    // pra mais nova — a seguinte assume a reserva descendo sobre o
    // lote livre, em vez de ficar órfã sem descida. (Quando outra
    // marcação ativa segurava o lote, o desfazer não soltou: a
    // descida dela foi carimbada no ramo do detentor, acima.)
    if (liberados.length) {
      try {
        const candidatos = new Map<string, number>();
        for (const { empreendimentoId, chave } of liberados) {
          const { data: abertas } = await supabase
            .from("mon_marcacoes")
            .select("mensagem_id, ocorrida_em")
            .eq("user_id", userId)
            .eq("empreendimento_id", empreendimentoId)
            .eq("chave", chave)
            .in("estado", ["aguardando_confirmacao", "em_negociacao"])
            .neq("mensagem_id", linhaId);
          for (const m of Array.isArray(abertas) ? abertas : []) {
            if (!m?.mensagem_id || m.mensagem_id === linhaId) continue;
            const t = new Date(m.ocorrida_em || "").getTime();
            if (!candidatos.has(m.mensagem_id) || t < candidatos.get(m.mensagem_id)!) {
              candidatos.set(m.mensagem_id, t);
            }
          }
        }
        for (const [origemId] of [...candidatos.entries()].sort(
          (a, b) => a[1] - b[1]
        )) {
          const r = await aplicarDescidaDaMensagem(supabase, userId, origemId, {
            agora,
          });
          resumo.aplicadas.push(...r.aplicadas);
          resumo.mantidas.push(...r.mantidas);
          resumo.duplicidades.push(...r.duplicidades);
          resumo.divergencias.push(...r.divergencias);
          resumo.vendasNoGrupo.push(...r.vendasNoGrupo);
          resumo.semBolinha.push(...r.semBolinha);
          resumo.semCadastro = resumo.semCadastro || r.semCadastro;
          resumo.erros.push(...r.erros);
        }
      } catch (e) {
        resumo.erros.push(
          `reprocesso pós-apagada: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }
  } catch (e) {
    resumo.erros.push(e instanceof Error ? e.message : String(e));
  }
  return resumo;
}

/**
 * "Livre para venda" / cancelamento (25/12/2026): quem marcou soltou o
 * lote. As marcações DELE naquele lote deixam de valer e a bolinha que
 * elas reservaram volta (o desfazer de sempre: só com prova, nunca lote
 * vendido, nunca se outro corretor também está segurando). Marcação de
 * outra pessoa não é tocada.
 */
export async function liberarMarcacoes(
  supabase: Supa,
  userId: string,
  pedidos: Array<{ origemLinhaId: string; chave: string; tipo: "liberada" | "cancelada" }>,
  mensagemQueLiberou: string
): Promise<ResumoDescida> {
  const total = resumoVazio();
  const agoraISO = new Date().toISOString();
  const origens = new Set<string>();
  for (const p of pedidos) {
    const { data } = await supabase
      .from("mon_marcacoes")
      .select("*")
      .eq("user_id", userId)
      .eq("mensagem_id", p.origemLinhaId)
      .eq("chave", p.chave)
      .in("estado", ["aguardando_confirmacao", "em_negociacao"]);
    for (const m of Array.isArray(data) ? data : []) {
      const { error } = await supabase
        .from("mon_marcacoes")
        .update({
          estado: p.tipo,
          data: { ...(m.data || {}), liberadaPor: mensagemQueLiberou },
          updated_at: agoraISO,
        })
        .eq("user_id", userId)
        .eq("id", m.id);
      if (error) total.erros.push(`liberar ${p.chave}: ${error.message || error}`);
      else origens.add(p.origemLinhaId);
    }
  }
  for (const id of origens) {
    const r = await comNovaTentativa(() =>
      desfazerDescidaDaMensagem(supabase, userId, id)
    );
    total.desfeitas.push(...r.desfeitas);
    total.erros.push(...r.erros);
  }
  return total;
}

/** Outra tela gravou o cadastro no mesmo instante: relê e tenta de novo,
 *  pra marcação nenhuma se perder em silêncio. */
export async function comNovaTentativa(
  fn: () => Promise<ResumoDescida>,
  tentativas = 5
): Promise<ResumoDescida> {
  let r = await fn();
  for (let i = 1; i < tentativas && r.erros.some((e) => e.includes("em outra tela")); i++) {
    await new Promise((ok) => setTimeout(ok, 60 * i));
    r = await fn();
  }
  return r;
}
