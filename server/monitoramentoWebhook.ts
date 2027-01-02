// ============================================================
// MONITORAMENTO — WEBHOOK DA EVOLUTION API (estrutura pronta,
// conexão viva por último).
//
// Rotas (montadas nos dois hosts, igual ao Contratos):
//   GET  /api/monitoramento/status   → estado da conexão
//   POST /api/monitoramento/webhook  → recebe events da Evolution
//   GET  /api/monitoramento/conexao  → (só admin) estado real da
//          conexão WhatsApp na Evolution (configurada? acessível?
//          conectada? número?)
//   POST /api/monitoramento/conexao/qr → (só admin) pede o QR Code
//          (e o código de pareamento) da instância pra tela mostrar
//   GET  /api/monitoramento/grupos   → (só admin) grupos reais da
//          conta conectada + seleção salva (ou sugestão pelo nome)
//   POST /api/monitoramento/grupos   → (só admin) salva a seleção;
//          o webhook passa a processar SÓ os grupos selecionados
//   GET  /api/monitoramento/pdfs     → (só admin) fila de PDFs
//          recebidos dos grupos selecionados (pendentes primeiro)
//   GET  /api/monitoramento/pdfs/:id/url → (só admin) link
//          assinado (1h) pra abrir/baixar o PDF guardado
//   POST /api/monitoramento/pdfs/:id/processado → (só admin)
//          marca/desmarca o PDF como processado (manual)
//   GET  /api/monitoramento/revisao  → (só admin) área de revisão:
//          mensagens de grupos MULTI com lote e sem empreendimento
//          identificado (ou ambíguo) — nada foi marcado por elas
//   GET  /api/monitoramento/whatsapp/conversas → (usuário logado)
//          lista da tela de WhatsApp: grupos selecionados + clientes
//          1:1 (estes só com a permissão de ver clientes)
//   GET  /api/monitoramento/whatsapp/conversas/:jid/mensagens →
//          (usuário logado) mensagens da conversa; cliente 1:1 sem
//          a permissão = 403 NO SERVIDOR
//   POST /api/monitoramento/whatsapp/enviar → (usuário logado)
//          responde num grupo: exige a permissão de responder
//          NAQUELE grupo e passa pela trava do lote já vendido
//   GET/POST /api/monitoramento/whatsapp/permissoes → (só admin)
//          quem vê clientes e quem responde em cada grupo
//   POST /api/monitoramento/whatsapp/aplicar-colagem → (usuário
//          logado) grava a conversa colada (modo colar) com a
//          interpretação do motor — nada grava sem este chamado
//
// Rotas da ABA WHATSAPP dedicada (22/12/2026, rodada própria — o
// Monitoramento NÃO muda; a aba é uma seção separada do app):
//   GET  /api/whatsapp/conversas → (usuário logado) lista da aba:
//          SÓ grupos ACEITOS pelo admin e, por usuário, só as
//          conversas que o admin aceitou pra ele (trava no
//          servidor); aceita ?vistos={jid:iso} e devolve naoLidas.
//          Nome/foto/participantes vêm do CACHE SALVO da lista
//          (chave monitoramentoWhatsappGruposCache na config
//          compartilhada, stale-while-revalidate de 5 min —
//          rodada cache-whatsapp 22/12/2026): a rota NÃO espera
//          fetchAllGroups nem foto por grupo quando há cache.
//   GET  /api/whatsapp/conversas/:jid/mensagens → mensagens da
//          conversa; grupo não aceito = 404, sem aceite de
//          visibilidade = 403 NO SERVIDOR
//   POST /api/whatsapp/enviar → responder num grupo aceito: exige
//          aceite + visibilidade + permissão de responder naquele
//          grupo, com a trava do lote já vendido e citação
//          (quoted) opcional — mesmo núcleo do enviar do Monitor
//   POST /api/whatsapp/editar → (mecanismo do CRM Rafa Arts)
//          edita mensagem MINHA via chat/updateMessage
//   POST /api/whatsapp/apagar → (mecanismo do CRM) apaga a minha
//          mensagem para todos via deleteMessageForEveryone; a
//          linha vira "mensagem apagada", nunca some do histórico
//   GET/POST /api/whatsapp/permissoes → (só admin) aceites de
//          grupos, visibilidade por usuário e responder por grupo
//   POST /api/whatsapp/conexao/desconectar → (só admin) logout do
//          número na Evolution (a instância continua existindo)
//
// O MECANISMO DE ACEITES é o do CRM Rafa Arts (WhatsAppGroups
// Module): lá o grupo novo chega REPRESADO (visivel=false) e só
// aparece depois que o admin libera, com visibilidade pessoa a
// pessoa por grupo. Aqui: config compartilhada
// "monitoramentoWhatsappAceites" = { grupos: [jids aceitos],
// visibilidade: { userId: [jids] } }. Padrão: nada aparece.
// E o webhook ganhou UM ramo: grupo aceito na aba mas FORA da
// seleção do Monitor tem a mensagem bruta REGISTRADA pra conversa
// da aba (resultado "conversa_grupo", sem motor/PDF/revisão) —
// igual ao tratamento das conversas de clientes.
//
// Enquanto a Evolution não existir (Oracle), o status responde
// "aguardando_conexao" e o webhook responde 503 "não
// configurado" — nada finge estar lendo grupo.
//
// SEGURANÇA:
// - O webhook NÃO usa o login do Rumo (quem chama é a Evolution,
//   de servidor para servidor). Ele valida um segredo próprio,
//   MONITORAMENTO_WEBHOOK_SECRET, comparado em tempo constante.
//   Sem a variável, o webhook não aceita nada.
// - NENHUM segredo no código (o repositório é público).
// - LEITURA + RESPOSTA PERMISSIONADA (decisão do Rafael em
//   22/12/2026, 16:55–16:57): o módulo nasceu somente-leitura, mas a
//   tela de WhatsApp do Monitoramento pode RESPONDER nos grupos —
//   só quem o admin liberar, grupo a grupo (rota
//   /monitoramento/whatsapp/enviar, com trava do lote já vendido).
//   Fora isso, nada mudou: ele guarda a mensagem bruta e roda o
//   motor de regras (src/monitoramento/motor.ts); não apaga nada e
//   não altera mapa oficial.
// - CONVERSAS DE CLIENTES (1:1): desde 22/12/2026 o webhook também
//   REGISTRA as conversas diretas recebidas na instância (antes eram
//   descartadas na extração). Elas NÃO passam pelo motor de
//   marcações — só ficam gravadas pra tela de WhatsApp, e a LEITURA
//   delas é gated por permissão (admin ou quem ele liberar), com a
//   checagem feita NO SERVIDOR nas rotas /whatsapp/*.
//
// DEDUPLICAÇÃO: o ID da mensagem (key.id do WhatsApp) é a chave —
// a mesma mensagem nunca é processada duas vezes, mesmo se a
// Evolution reenviar o evento. A guarda definitiva fica na
// tabela mon_mensagens (migration 002, UNIQUE grupo+mensagem);
// aqui há também um índice em memória para a sessão atual.
// Além do ID: resposta citando a mensagem de uma venda é a MESMA
// venda (o motor deduplica pelo contextInfo.stanzaId) e mensagem
// apagada (protocolMessage REVOKE) é marcada e ignorada.
//
// PERSISTÊNCIA: com a migration 002 aplicada, cada mensagem
// bruta é gravada em mon_mensagens via service role, com o
// user_id do DONO resolvido por resolverUsuarioDonoMonitoramento
// (o MONITORAMENTO_USER_ID da Vercel é o id LOCAL 'lu-admin-1',
// que não é o UUID que as tabelas mon_* exigem — foi a causa de
// a gravação nunca ter funcionado em produção; ver o bloco do
// resolvedor). Sem dono resolvido, o processamento acontece em
// memória (testes) e nada é inventado: o status mostra o que
// está configurado, com o diagnóstico da persistência.
// ============================================================

import { donoNaBolinha } from "./donoDaReserva.js";
import { lerEmpreendimentosCopia } from "./copiaEmpreendimentos.js";
import { depoisDaResposta } from "./depoisDaResposta.js";
import { avisarTelas, type AvisoTela } from "./avisosTela.js";
import { CHAVE_ATUALIZACAO_MAPAS, automaticaLigada, escolherPdfDoMapa, idDaEtapa, normalizarAtualizacao, normalizarAtualizacoes, pdfServeAoMapa, type DocMapa } from "./atualizacaoMapas.js";
import { tirarReservaDoOutro } from "./reservaDeOutro.js";
import { chaveDoLote, empreendimentoDoArquivo, nomeDaMarcacao, situacaoDosLotes, type MarcacaoBanco } from "./marcarLote.js";
import { numeroDoContato } from "./numeroContato.js";
import { criarTransmissao } from "./transmissao.js";
import { criarWhatsappExtras, extrairLigacoes, extrairRecibos, type Entrega } from "./whatsappExtras.js";
import { criarIndiceContatos, SUFIXO_CLIENTE } from "./indiceContatos.js";
import { emFila, fotoValida, fotosDasListas, fotosParaBuscar, jidDoParticipante, numeroParaWhatsapp } from "./whatsappContatos.js";
import { Router } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import {
  classificarMensagem,
  processarMensagens,
  soDizVendido,
  CONFIG_PADRAO,
  VINCULO_MULTI,
  expandirItensDaMarcacao,
  identificarEmpreendimentoNoNomeArquivo,
  identificarEmpreendimentoNoTexto,
  restringirAosDoGrupo,
  assinaturaNomeArquivoMapa,
  type ConfigMonitoramento,
  type ContextoGrupoMotor,
  type MensagemEntrada,
} from "../src/monitoramento/motor.js";
import { inflateSync } from "zlib";
import {
  clienteServicoSupabase,
  gravarChaveConfigCompartilhada,
  lerConfigCompartilhada,
} from "./configCompartilhada.js";
import { localUsersService } from "./localUsersService.js";
import {
  analisarConversaColada,
  interpretarColagem,
} from "../src/monitoramento/colarConversa.js";
import { normalizarTexto } from "../src/monitoramento/motor.js";
import {
  decidirAcoesDaMensagem,
  decidirAcaoPdf,
  grupoLiberadoParaAgente,
  duracaoReservaHorasDaConfig,
  type AcaoAgente,
} from "./agenteMotor.js";
import { ultimoMapaPorEmpreendimento } from "./mapasVigentes.js";
import {
  derivarRegistrosMonitoramento,
  gravarDerivacaoMonitoramento,
  sincronizarMensagemNasTabelas,
  type LinhaMensagemMon,
  type MarcacaoDoLoteMon,
} from "./monitoramentoPersistencia.js";
import {
  aplicarDescidaDaMensagem,
  desfazerDescidaDaMensagem,
  liberarMarcacoes,
  comNovaTentativa,
} from "./monitoramentoDescida.js";
import { encontrarEmpreendimento } from "./cadastroMapaPontos.js";
import { nomeDeArquivoNaoEMapa, nomeDescartadoComoMapa } from "./mapaBolinhas.js";
import { comODono, montarCentral, normalizarAjustes, normalizarCorretores, normalizarOrdemBlocos, partesDaMensagem, sugestoesDaMensagem, type AjustesMonitor, type Decisao, type PendenciaCentral } from "./monitoramentoCentral.js";
import { nomeDoCorretor, tituloMapa } from "../src/monitoramento/marcarTexto.js";
import { rankingDeCorretores, reservasDeAgora, type MarcacaoResumo } from "../src/monitoramento/resumoSimples.js";
import { vencerReservas } from "./monitoramentoVencimento.js";
import { lerMapaPendente } from "./monitoramentoMapasPendentes.js";
import { avisosDeMapa } from "./avisoMapa.js";
import { limparPdfsVelhos } from "./limpezaPdfs.js";
import { processarMapaVersaoServidor, VERSAO_LEITOR_MAPA } from "./mapaLeituraServidor.js";
import { validarBytesPdf } from "../src/monitoramento/renderizadorMapaPdf.js";
import {
  MAX_CLASSIFICACAO_FATIA,
  MAX_ITENS_FATIA,
  ORCAMENTO_FATIA_MS,
  contadoresZerados,
  erroDeLeituraEhFinal,
  mensagemSimplesDeErro,
  progressoDoJob,
  reviverMarcacao,
  serializarMarcacao,
  travaValida,
  type ContadoresImportacao,
  type ItemImportacaoConversa,
  type JobImportacao,
} from "./importacaoJobs.js";
import {
  GRUPO_IMPORTACAO_MANUAL,
  montarDocumentoImportacaoManual,
  montarIdImportacao,
  nomeLimpoDoArquivoImportado,
  validarHorarioImportacao,
} from "./importacaoMapa.js";
import {
  ORIGEM_IMPORTACAO_CONVERSA,
  analisarExportacaoWhatsApp,
  encontrarAlvosApagada,
  encontrarConhecida,
  lerArquivoExportacao,
  montarIdMensagemImportada,
  remetentesBatem,
  type LinhaConhecida,
  type MensagemExportada,
} from "./importacaoConversa.js";
import { traduzirChavePaes } from "./monitoramentoTraducaoPaes.js";
import { CHAVE_POSTAGENS_RESERVA_GRUPO, carimboDaEntradaReserva, chavePostagemReserva, decisaoPostagemReserva, decidirVerificacaoPostagem, gruposDoEmpreendimento, mensagemConferePostagem, planoPostagemReserva, podarPostagensReserva, type LoteQl, type RegistroPostagensReserva } from "./reservaAutomatica.js";

// ── Identidade resolvida pelo host (JWT do login único ou sessão) ──
// As rotas públicas (status/webhook) NÃO usam isto. As rotas de
// conexão/grupos exigem usuário ADMIN resolvido pelo host — o
// padrão é o mesmo do router de Contratos (server/contratosApi.ts).
export interface UsuarioResolvidoMon {
  id: string;
  email?: string;
  isAdmin: boolean;
}
export type ResolvedorUsuarioMon = (req: any) => UsuarioResolvidoMon | null;

// ── Estado em memória (sessão do servidor) ──────────────────
interface GrupoEstado {
  mensagens: MensagemEntrada[];
  ids: Set<string>;
}
const gruposEstado = new Map<string, GrupoEstado>();
let totalRecebidas = 0;
let totalIgnoradasDuplicadas = 0;

function estadoDoGrupo(grupoJid: string): GrupoEstado {
  let g = gruposEstado.get(grupoJid);
  if (!g) {
    g = { mensagens: [], ids: new Set<string>() };
    gruposEstado.set(grupoJid, g);
  }
  return g;
}

// ── Conversas de clientes (1:1) em memória (sessão) ─────────
// Espelho em memória das conversas diretas registradas — é a
// fonte da tela de WhatsApp quando a persistência (Supabase) não
// está configurada; com persistência, quem manda é mon_mensagens.
interface MensagemClienteEstado {
  mensagemId: string;
  remetenteNome?: string;
  texto: string;
  tipoMidia: string;
  dataHora: Date;
  deMim: boolean;
}
const clientesEstado = new Map<
  string,
  { mensagens: MensagemClienteEstado[]; ids: Set<string> }
>();
let totalClientesRecebidas = 0;

/** Mensagens enviadas da própria conta (fromMe) por conversa —
 *  a tela desenha essas do lado direito. Vale pras conversas de
 *  grupo e de cliente, no modo em memória. */
const deMimPorMensagem = new Map<string, boolean>();
function chaveDeMim(jid: string, mensagemId: string): string {
  return `${jid}:${mensagemId}`;
}

// ── Segredo do webhook ──────────────────────────────────────
function segredoConfere(req: any): boolean {
  const esperado = process.env.MONITORAMENTO_WEBHOOK_SECRET || "";
  if (!esperado) return false;
  const recebido =
    (req.headers["x-monitoramento-secret"] as string) ||
    (req.headers["apikey"] as string) ||
    ((req.headers.authorization as string) || "").replace(/^Bearer\s+/i, "") ||
    (req.query?.secret as string) ||
    "";
  const a = Buffer.from(String(recebido));
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ── Dono dos dados do Monitoramento (user_id das tabelas mon_*) ──
// CAUSA RAIZ de a persistência NUNCA ter gravado nada em produção
// (rodada gravação+histórico, 22/12/2026): as tabelas mon_*
// (migration 002) têm user_id do tipo UUID (padrão Supabase Auth),
// mas o MONITORAMENTO_USER_ID gravado na Vercel é o id do usuário
// LOCAL do Rafael ('lu-admin-1'), que NÃO é um UUID. Todo insert
// quebrava no Postgres (erro 22P02, provado via SQL) e toda
// leitura filtrava por um dono que não existe — resultado:
// mon_mensagens, mon_marcacoes, mon_grupos e mon_config com ZERO
// linhas desde a instalação, com o erro engolido em silêncio pelos
// catch best-effort. O restante do sistema (empreendimentos,
// vendas, app_config) usa user_id TEXTO — por isso lá grava.
// Correção: se o env não for um UUID válido, o servidor resolve o
// dono sozinho — e-mail do admin local → usuário correspondente
// do Supabase Auth (via service role) — e usa esse UUID em TODAS
// as leituras e escritas das tabelas mon_*. O resultado fica em
// cache; falha de resolução é tentada de novo em 1 min.
const UUID_MONITORAMENTO_RE =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
let donoMonCache: { valor: string | null; expira: number } | null = null;

// Diagnóstico da persistência (vai pro /monitoramento/status e
// pros logs da Vercel — antes o erro era engolido sem deixar
// rastro, foi assim que o defeito ficou invisível por dias).
let totalPersistidasBanco = 0;
let totalFalhasPersistencia = 0;
let ultimoErroPersistencia: string | null = null;
function registrarFalhaPersistencia(contexto: string, erro: any) {
  totalFalhasPersistencia++;
  const msg =
    `${contexto}: ${erro?.code || ""} ${erro?.message || String(erro || "")}`
      .trim()
      .slice(0, 300);
  ultimoErroPersistencia = msg;
  console.error("[Monitoramento] Falha de persistência —", msg);
}

export async function resolverUsuarioDonoMonitoramento(): Promise<
  string | null
> {
  const bruto = (process.env.MONITORAMENTO_USER_ID || "").trim();
  if (UUID_MONITORAMENTO_RE.test(bruto)) return bruto;
  const agora = Date.now();
  if (donoMonCache && donoMonCache.expira > agora) return donoMonCache.valor;
  let valor: string | null = null;
  const supabase = clienteServicoSupabase();
  if (supabase) {
    try {
      const locais = await localUsersService.listAll().catch(() => []);
      const admins = (locais || [])
        .filter((u: any) => u?.is_admin)
        .sort(
          (a: any, b: any) =>
            new Date(a?.created_at || 0).getTime() -
            new Date(b?.created_at || 0).getTime()
        );
      const emailAdmin = String(admins[0]?.email || "").toLowerCase();
      const { data, error } = await supabase.auth.admin.listUsers({
        page: 1,
        perPage: 200,
      });
      const usuarios =
        !error && Array.isArray((data as any)?.users)
          ? [...(data as any).users]
          : [];
      usuarios.sort(
        (a: any, b: any) =>
          new Date(a?.created_at || 0).getTime() -
          new Date(b?.created_at || 0).getTime()
      );
      if (usuarios.length) {
        const match = emailAdmin
          ? usuarios.find(
              (u: any) => String(u?.email || "").toLowerCase() === emailAdmin
            )
          : undefined;
        valor = (match || usuarios[0]).id;
      }
    } catch (e: any) {
      console.error(
        "[Monitoramento] Falha ao resolver o dono dos dados:",
        e?.message || e
      );
    }
  }
  donoMonCache = { valor, expira: agora + (valor ? 10 * 60_000 : 60_000) };
  return valor;
}

// ── Persistência best-effort da mensagem bruta ──────────────
async function persistirMensagemBruta(reg: {
  id: string;
  grupoJid: string;
  mensagemId: string;
  remetenteJid?: string;
  remetenteNome?: string;
  texto: string;
  tipoMidia: string;
  recebidaEm: Date;
  resultado: unknown;
  /** Mensagem da própria conta (fromMe): vai dentro do resultado
   *  (jsonb) pra tela desenhar a bolha do lado direito. */
  deMim?: boolean;
  /** Metadados da fila de PDFs (coluna documento de mon_mensagens)
   *  — só presente quando a mensagem é um documento PDF. */
  documento?: Record<string, unknown>;
}): Promise<boolean> {
  const supabase = clienteServicoSupabase();
  const userId = await resolverUsuarioDonoMonitoramento();
  if (!supabase || !userId) return false;
  try {
    const { error } = await supabase.from("mon_mensagens").upsert(
      {
        id: reg.id,
        user_id: userId,
        grupo_jid: reg.grupoJid,
        mensagem_id: reg.mensagemId,
        remetente_jid: reg.remetenteJid ?? null,
        remetente_nome: reg.remetenteNome ?? null,
        texto_original: reg.texto || null,
        tipo_midia: reg.tipoMidia,
        recebida_em: reg.recebidaEm.toISOString(),
        processada: true,
        resultado: {
          ...((reg.resultado as Record<string, unknown>) || {}),
          ...(reg.deMim ? { deMim: true } : {}),
        } as any,
        ...(reg.documento ? { documento: reg.documento } : {}),
      },
      { onConflict: "id", ignoreDuplicates: true }
    );
    if (error) {
      registrarFalhaPersistencia("mon_mensagens.upsert", error);
      return false;
    }
    totalPersistidasBanco++;
    return true;
  } catch (e) {
    registrarFalhaPersistencia("mon_mensagens.upsert", e);
    return false;
  }
}

// ── Extração do formato da Evolution (messages.upsert) ─────
interface MensagemEvolution {
  mensagemId: string;
  grupoJid: string;
  remetenteJid?: string;
  remetenteNome?: string;
  texto: string;
  tipoMidia: string;
  dataHora: Date;
  /** Mensagem enviada da própria conta conectada (key.fromMe). */
  deMim?: boolean;
  /** Conversa direta (1:1, JID @s.whatsapp.net) — NÃO é grupo:
   *  é registrada como conversa de cliente, sem passar pelo motor. */
  ehCliente?: boolean;
  /** ID da mensagem citada (resposta/reply) — dedup por citação no motor. */
  citadaId?: string;
  /** Mensagem apagada/revogada (protocolMessage REVOKE): o alvo
   *  (citadaId = protocolMessage.key.id) ganha o selo de apagada e
   *  a marcação dele é desfeita/sinalizada — ver
   *  processarMensagemApagada. O evento em si NÃO vira bolha. */
  apagada?: boolean;
  /** Documento bruto (só quando tipoMidia = "documento"): a key e a
   *  message originais do evento, pra baixar o arquivo pela
   *  Evolution (getBase64FromMediaMessage), + nome/tipo do arquivo. */
  documentoBruto?: {
    key: any;
    message: any;
    fileName?: string;
    mimeType?: string;
  };
  /** Reação (23/12/2026): a mensagem é um reactionMessage — NÃO é
   *  uma bolha; é o emoji ("" = removeu) aplicado à mensagem alvo. */
  reacao?: { alvoId: string; emoji: string };
  /** Edição de mensagem (23/12/2026): protocolMessage do tipo
   *  MESSAGE_EDIT — aponta pra mensagem ORIGINAL (alvoId) com o
   *  texto NOVO. Não é uma bolha nova: o webhook atualiza o texto
   *  da original e roda a extração de novo (antes a edição caía
   *  como mensagem "outro" sem texto e a original nunca era
   *  reprocessada — a marcação do Max Igor de 23/12 08:24, que só
   *  ganhou o "Cumaru" na edição, ficou na Revisão pra sempre). */
  edicao?: { alvoId: string; novoTexto: string };
}

export function extrairMensagensEvolution(body: any): MensagemEvolution[] {
  const data = body?.data;
  const itens = Array.isArray(data) ? data : data ? [data] : [];
  const saida: MensagemEvolution[] = [];
  for (const item of itens) {
    const key = item?.key ?? {};
    // Conversa que chega pelo código interno (@lid) traz o telefone ao lado.
    const alt = String(key.remoteJidAlt || key.senderPn || "");
    const remoteJid: string =
      String(key.remoteJid || "").endsWith("@lid") && alt.endsWith("@s.whatsapp.net") ? alt : key.remoteJid || "";
    const ehGrupo = remoteJid.endsWith("@g.us");
    const ehCliente = remoteJid.endsWith("@s.whatsapp.net");
    if (!key.id || (!ehGrupo && !ehCliente)) continue;
    const msg = item?.message ?? {};
    const ts = Number(item?.messageTimestamp) || Math.floor(Date.now() / 1000);
    const base = {
      mensagemId: key.id,
      grupoJid: remoteJid,
      remetenteJid: key.participant || key.remoteJid,
      remetenteNome: item?.pushName || undefined,
      dataHora: new Date(ts * 1000),
      deMim: key.fromMe === true,
      ehCliente,
    };
    // Mensagem apagada: chega como protocolMessage do tipo REVOKE,
    // apontando para a mensagem original (protocolMessage.key.id).
    const proto = msg.protocolMessage;
    if (proto && (proto.type === "REVOKE" || proto.type === 0)) {
      saida.push({
        ...base,
        texto: "",
        tipoMidia: "apagada",
        citadaId: proto.key?.id || undefined,
        apagada: true,
      });
      continue;
    }
    // Mensagem EDITADA: protocolMessage do tipo MESSAGE_EDIT
    // (enum 14 no Baileys; a Evolution entrega a string ou o
    // número conforme a versão). O conteúdo novo vem em
    // editedMessage (conversation ou extendedTextMessage) e o
    // alvo em protocolMessage.key.id — o ID da mensagem ORIGINAL,
    // não o deste evento (que tem ID próprio e NÃO vira bolha).
    if (proto && (proto.type === "MESSAGE_EDIT" || proto.type === 14)) {
      const editadaMsg: any = proto.editedMessage || {};
      let novoTexto = "";
      if (typeof editadaMsg.conversation === "string") {
        novoTexto = editadaMsg.conversation;
      } else if (typeof editadaMsg.extendedTextMessage?.text === "string") {
        novoTexto = editadaMsg.extendedTextMessage.text;
      }
      const alvoId = typeof proto.key?.id === "string" ? proto.key.id : "";
      if (alvoId && novoTexto) {
        saida.push({
          ...base,
          texto: novoTexto,
          tipoMidia: "texto",
          edicao: { alvoId, novoTexto },
        });
        continue;
      }
    }
    // Reação (23/12/2026): reactionMessage aponta pra mensagem
    // alvo (key.id) com o emoji em text ("" = reação removida).
    // Não vira bolha nem marcação: o webhook aplica no alvo.
    if (msg.reactionMessage && typeof msg.reactionMessage.key?.id === "string") {
      saida.push({
        ...base,
        texto: String(msg.reactionMessage.text || ""),
        tipoMidia: "reacao",
        reacao: {
          alvoId: msg.reactionMessage.key.id,
          emoji: String(msg.reactionMessage.text || ""),
        },
      });
      continue;
    }
    let texto = "";
    let tipoMidia = "outro";
    // Resposta citando outra mensagem: o ID citado vem no contextInfo.
    let citadaId: string | undefined;
    if (typeof msg.conversation === "string") {
      texto = msg.conversation;
      tipoMidia = "texto";
    } else if (typeof msg.extendedTextMessage?.text === "string") {
      texto = msg.extendedTextMessage.text;
      tipoMidia = "texto";
      const stanzaId = msg.extendedTextMessage?.contextInfo?.stanzaId;
      if (typeof stanzaId === "string" && stanzaId) citadaId = stanzaId;
    } else if (msg.documentMessage) {
      texto = msg.documentMessage.caption || "";
      tipoMidia = "documento";
      saida.push({
        ...base,
        texto,
        tipoMidia,
        citadaId,
        documentoBruto: {
          key,
          message: msg,
          fileName:
            typeof msg.documentMessage.fileName === "string"
              ? msg.documentMessage.fileName
              : undefined,
          mimeType:
            typeof msg.documentMessage.mimetype === "string"
              ? msg.documentMessage.mimetype
              : undefined,
        },
      });
      continue;
    } else if (msg.imageMessage) {
      texto = msg.imageMessage.caption || "";
      tipoMidia = "imagem";
    } else if (msg.videoMessage) {
      texto = msg.videoMessage.caption || "";
      tipoMidia = "video";
    } else if (msg.audioMessage) {
      tipoMidia = "audio";
    } else if (msg.stickerMessage) {
      tipoMidia = "figurinha";
    }
    saida.push({ ...base, texto, tipoMidia, citadaId });
  }
  return saida;
}

/**
 * AVISO DE MENSAGEM APAGADA (25/12/2026): conforme a versão, a Evolution
 * avisa num evento próprio ("messages.delete", ou "messages.update" com
 * status DELETED) em vez de mandar a mensagem de REVOKE. Aqui ele vira a
 * mesma coisa. Qualquer outro evento → lista vazia.
 */
export function extrairApagadasEvolution(body: any): MensagemEvolution[] {
  const evento = String(body?.event || "").toLowerCase().replace(/_/g, ".");
  if (evento !== "messages.delete" && evento !== "messages.update") return [];
  const data = body?.data;
  const itens = Array.isArray(data) ? data : data ? [data] : [];
  const saida: MensagemEvolution[] = [];
  for (const item of itens) {
    const key = item?.key || item?.message?.key || item || {};
    const alvo = key.id || item?.keyId || item?.messageId;
    const jid = String(key.remoteJid || item?.remoteJid || "");
    const ehGrupo = jid.endsWith("@g.us");
    const ehCliente = jid.endsWith("@s.whatsapp.net");
    if (typeof alvo !== "string" || !alvo || (!ehGrupo && !ehCliente)) continue;
    if (evento === "messages.update") {
      const sinal = String(item?.status || item?.update?.status || "").toUpperCase();
      const revogada =
        sinal === "DELETED" ||
        item?.update?.messageStubType === 1 ||
        item?.update?.messageStubType === "REVOKE" ||
        item?.update?.message?.protocolMessage?.type === "REVOKE" ||
        item?.update?.message?.protocolMessage?.type === 0;
      if (!revogada) continue;
    }
    saida.push({
      mensagemId: `apagou:${alvo}`,
      grupoJid: jid,
      remetenteJid: key.participant || item?.participant || jid,
      dataHora: new Date(),
      deMim: key.fromMe === true || item?.fromMe === true,
      ehCliente,
      texto: "",
      tipoMidia: "apagada",
      citadaId: alvo,
      apagada: true,
    } as MensagemEvolution);
  }
  return saida;
}

/**
 * AVISO DE MENSAGEM EDITADA (correção 28/12/2026): nas versões
 * atuais a Evolution DESVIA a mensagem editada do messages.upsert
 * e a entrega num evento PRÓPRIO, "messages.edited"
 * (MESSAGES_EDITED) — o upsert com protocolMessage MESSAGE_EDIT
 * (extrairMensagensEvolution) era o formato antigo. Sem ler este
 * evento, a edição nunca chegava ao reprocessamento e o sistema
 * ficava com a PRIMEIRA versão da marcação pra sempre (relato do
 * Rafael, 28/12/2026: corretor edita "Lote 16 Quadra 2" pra
 * "Lote 12 Quadra 16" e o mapa não muda; na base de produção só
 * constava UMA mensagem com o selo de editada — a de 23/12, do
 * formato antigo). Aqui o evento vira o mesmo item de edição do
 * upsert, em dois formatos:
 *   (a) data.message.protocolMessage MESSAGE_EDIT — alvo em
 *       protocolMessage.key.id, texto novo em editedMessage;
 *   (b) a mensagem editada "cheia" — key.id É o id da mensagem
 *       ORIGINAL e message.conversation/extendedTextMessage
 *       traz o texto NOVO direto.
 * Defensivo: "messages.update" carregando protocolMessage
 * MESSAGE_EDIT em update.message (formato de outras versões)
 * também é aceito. Qualquer outro evento → lista vazia.
 */
export function extrairEdicoesEvolution(body: any): MensagemEvolution[] {
  const evento = String(body?.event || "").toLowerCase().replace(/_/g, ".");
  if (evento !== "messages.edited" && evento !== "messages.update") return [];
  const data = body?.data;
  const itens = Array.isArray(data) ? data : data ? [data] : [];
  const saida: MensagemEvolution[] = [];
  const textoDe = (msg: any): string => {
    if (typeof msg?.conversation === "string") return msg.conversation;
    if (typeof msg?.extendedTextMessage?.text === "string")
      return msg.extendedTextMessage.text;
    return "";
  };
  const montar = (
    key: any,
    item: any,
    alvoId: string,
    novoTexto: string
  ): MensagemEvolution | null => {
    const alt = String(key?.remoteJidAlt || key?.senderPn || "");
    const remoteJid: string =
      String(key?.remoteJid || "").endsWith("@lid") && alt.endsWith("@s.whatsapp.net")
        ? alt
        : key?.remoteJid || "";
    const ehGrupo = remoteJid.endsWith("@g.us");
    const ehCliente = remoteJid.endsWith("@s.whatsapp.net");
    if (!key?.id || !alvoId || !novoTexto || (!ehGrupo && !ehCliente)) return null;
    const ts = Number(item?.messageTimestamp) || Math.floor(Date.now() / 1000);
    return {
      mensagemId: key.id,
      grupoJid: remoteJid,
      remetenteJid: key.participant || key.remoteJid,
      remetenteNome: item?.pushName || undefined,
      texto: novoTexto,
      tipoMidia: "texto",
      dataHora: new Date(ts * 1000),
      deMim: key.fromMe === true,
      ehCliente,
      edicao: { alvoId, novoTexto },
    };
  };
  for (const item of itens) {
    // Formato em update.message (messages.update de outras versões).
    const protoUpdate = item?.update?.message?.protocolMessage;
    if (protoUpdate && (protoUpdate.type === "MESSAGE_EDIT" || protoUpdate.type === 14)) {
      const alvoId =
        typeof protoUpdate.key?.id === "string" ? protoUpdate.key.id : "";
      const m = montar(
        item?.key || item?.update?.key || {},
        item,
        alvoId,
        textoDe(protoUpdate.editedMessage)
      );
      if (m) saida.push(m);
      continue;
    }
    if (evento !== "messages.edited") continue;
    const key = item?.key ?? {};
    const msg = item?.message ?? {};
    const proto = msg.protocolMessage;
    if (proto && (proto.type === "MESSAGE_EDIT" || proto.type === 14)) {
      // (a) protocolMessage dentro do evento de edição.
      const alvoId = typeof proto.key?.id === "string" ? proto.key.id : "";
      const m = montar(key, item, alvoId, textoDe(proto.editedMessage));
      if (m) saida.push(m);
      continue;
    }
    if (proto) continue; // REVOKE e afins não são edição (apagada tem o caminho dela)
    // (b) mensagem cheia: o id do evento é o da ORIGINAL e o
    // texto da mensagem já é o novo.
    const m = montar(key, item, typeof key.id === "string" ? key.id : "", textoDe(msg));
    if (m) saida.push(m);
  }
  return saida;
}

/** Quantos eventos de cada nome chegaram e não foram usados (diagnóstico). */
const eventosNaoUsados: Record<string, number> = {};

// ── Seleção de grupos (o que o webhook pode ler) ────────────
// A seleção mora na config compartilhada (app_config 'shared',
// chave abaixo): { jids: string[], vinculos: { [jid]: nome do
// empreendimento }, atualizadoEm }. Enquanto NENHUMA seleção foi
// salva, o webhook mantém o comportamento original (processa
// todos os grupos). Depois de salva, processa SÓ os selecionados.
// Cache de 30s pra não bater no banco a cada mensagem; salvar
// pela rota de grupos limpa o cache na hora.
const CHAVE_SELECAO_GRUPOS = "monitoramentoGruposSelecionados";

interface SelecaoGrupos {
  configurada: boolean;
  jids: Set<string>;
  vinculos: Record<string, string>;
  /** Nomes de empreendimentos conhecidos (a tela envia ao salvar a
   *  seleção): é a lista que o motor usa pra identificar o
   *  empreendimento NA MENSAGEM dos grupos MULTI (22/12/2026). */
  empreendimentosConhecidos: string[];
}
let selecaoCache: { valor: SelecaoGrupos; expira: number } | null = null;
let selecaoMemoria: SelecaoGrupos | null = null;
let totalIgnoradasGrupoNaoSelecionado = 0;

async function lerSelecaoGrupos(forcar = false): Promise<SelecaoGrupos> {
  const agora = Date.now();
  if (!forcar && selecaoCache && selecaoCache.expira > agora) return selecaoCache.valor;
  let valor: SelecaoGrupos = selecaoMemoria ?? {
    configurada: false,
    jids: new Set<string>(),
    vinculos: {},
    empreendimentosConhecidos: [],
  };
  const cfg = await lerConfigCompartilhada();
  const bruto: any = cfg?.[CHAVE_SELECAO_GRUPOS];
  if (bruto && Array.isArray(bruto.jids)) {
    valor = {
      configurada: true,
      jids: new Set(
        bruto.jids.filter((x: unknown): x is string => typeof x === "string")
      ),
      vinculos:
        bruto.vinculos && typeof bruto.vinculos === "object" ? bruto.vinculos : {},
      empreendimentosConhecidos: Array.isArray(bruto.empreendimentosConhecidos)
        ? bruto.empreendimentosConhecidos.filter(
            (x: unknown): x is string => typeof x === "string" && !!x
          )
        : [],
    };
  }
  selecaoCache = { valor, expira: agora + 30_000 };
  return valor;
}

// ── ABA WHATSAPP: aceites do admin (22/12/2026) ─────────────
// Mecanismo copiado do CRM Rafa Arts (ver o cabeçalho do arquivo):
// grupo só aparece na aba depois que o ADMIN aceita; por usuário,
// só as conversas que o admin aceitou pra aquela pessoa. Mora na
// config compartilhada, no mesmo cofre da seleção de grupos, com
// cache de 30s + memória (mesmo padrão das outras chaves).
const CHAVE_ACEITES_WHATSAPP = "monitoramentoWhatsappAceites";

export interface AceitesWhatsapp {
  /** Jids de grupo aceitos pelo admin (a aba só mostra estes). */
  grupos: string[];
  /** userId → jids (grupos aceitos e/ou clientes) que ele pode ver. */
  visibilidade: Record<string, string[]>;
}
let aceitesCache: { valor: AceitesWhatsapp; expira: number } | null = null;
let aceitesMemoria: AceitesWhatsapp = { grupos: [], visibilidade: {} };
let totalRegistradasAbaWhatsapp = 0;

export async function lerAceitesWhatsapp(
  forcar = false
): Promise<AceitesWhatsapp> {
  const agora = Date.now();
  if (!forcar && aceitesCache && aceitesCache.expira > agora) {
    return aceitesCache.valor;
  }
  let valor: AceitesWhatsapp = aceitesMemoria;
  const cfg = await lerConfigCompartilhada();
  const bruto: any = cfg?.[CHAVE_ACEITES_WHATSAPP];
  if (bruto && typeof bruto === "object") {
    const vis: Record<string, string[]> = {};
    const visBruta: unknown = bruto.visibilidade;
    if (visBruta && typeof visBruta === "object") {
      for (const [uid, lista] of Object.entries(
        visBruta as Record<string, unknown>
      )) {
        if (Array.isArray(lista)) {
          vis[uid] = [
            ...new Set(
              (lista as unknown[]).filter(
                (x): x is string => typeof x === "string" && !!x
              )
            ),
          ];
        }
      }
    }
    const gruposBrutos: unknown[] = Array.isArray(bruto.grupos)
      ? (bruto.grupos as unknown[])
      : [];
    valor = {
      grupos: [
        ...new Set(
          gruposBrutos.filter(
            (x): x is string =>
              typeof x === "string" && x.endsWith("@g.us")
          )
        ),
      ],
      visibilidade: vis,
    };
  }
  aceitesCache = { valor, expira: agora + 30_000 };
  return valor;
}

function definirAceitesWhatsapp(valor: AceitesWhatsapp) {
  aceitesMemoria = valor;
  aceitesCache = { valor, expira: Date.now() + 30_000 };
}

/** A trava da aba, pura: grupo precisa estar ACEITO (pra todos,
 *  inclusive o admin — é o "represado" do CRM); conversa (grupo
 *  aceito ou cliente) precisa estar na lista de visibilidade do
 *  usuário. Admin dispensa a lista, mas não o aceite do grupo. */
export function podeVerConversaAba(
  u: { id: string; isAdmin: boolean },
  aceites: AceitesWhatsapp,
  jid: string
): boolean {
  if (jid.endsWith("@g.us") && !aceites.grupos.includes(jid)) return false;
  if (u.isAdmin) return true;
  return (aceites.visibilidade[u.id] || []).includes(jid);
}

/** Contexto do motor pra um grupo (22/12/2026): vínculo
 *  "__MULTI__" (VINCULO_MULTI) → modo multi: o empreendimento é
 *  identificado NA MENSAGEM, contra a lista de nomes conhecidos da
 *  seleção (na falta dela, os nomes usados nos vínculos dos outros
 *  grupos). Nome comum → modo único com aquele empreendimento. */
function contextoDoGrupo(
  selecao: SelecaoGrupos | null,
  jid: string,
  nomesMesclados?: string[],
  nomesDoGrupo?: string[],
  lotesPorEmpreendimento?: LotesPorEmpreendimento
): ContextoGrupoMotor {
  const vinculo = selecao?.vinculos?.[jid];
  if (vinculo === VINCULO_MULTI) {
    // Lista mesclada (cadastro + seleção, via nomesConhecidosMapas)
    // quando quem chama passou; sem ela, o comportamento antigo
    // (conhecidos da seleção; na falta, os vínculos).
    let conhecidos =
      nomesMesclados && nomesMesclados.length
        ? nomesMesclados
        : selecao?.empreendimentosConhecidos || [];
    if (conhecidos.length === 0 && selecao) {
      conhecidos = [
        ...new Set(
          Object.values(selecao.vinculos).filter((v) => v && v !== VINCULO_MULTI)
        ),
      ];
    }
    // TRAVA POR GRUPO (23/12/2026): com empreendimentos conhecidos
    // DESTE grupo (aprendidos dos mapas postados nele), a
    // identificação procura SÓ entre eles — "Cumaru" no Realiza
    // Monte Alegre é a Chácara Cumaru, nunca o "Cumaru" de
    // Santarém. Grupo ainda sem nenhum conhecido cai na lista
    // geral de sempre.
    const todos = conhecidos;
    if (nomesDoGrupo && nomesDoGrupo.length) {
      conhecidos = restringirAosDoGrupo(conhecidos, nomesDoGrupo);
    }
    return {
      modo: "multi",
      empreendimentosConhecidos: conhecidos,
      todosEmpreendimentos: todos,
      ...(lotesPorEmpreendimento
        ? { lotesPorEmpreendimento }
        : {}),
    };
  }
  return {
    modo: "unico",
    empreendimento: vinculo || undefined,
    ...(lotesPorEmpreendimento ? { lotesPorEmpreendimento } : {}),
  };
}

// ── Cliente da Evolution API (conexão + grupos) ─────────────
// EVOLUTION_API_URL + EVOLUTION_API_KEY por env; a instância é
// EVOLUTION_INSTANCE_NAME (padrão "monitoramento"). Sem as duas
// variáveis, a conexão é "não configurada" — a tela mostra isso,
// sem fingir estado nenhum. Toda chamada tem timeout: endereço
// que não responde vira "inacessível", com o motivo.
const EVOLUTION_TIMEOUT_MS = 9000;

function evolutionBase(): { url: string; key: string; instancia: string } | null {
  const url = (process.env.EVOLUTION_API_URL || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  if (!url || !key) return null;
  return { url, key, instancia: process.env.EVOLUTION_INSTANCE_NAME || "monitoramento" };
}

async function evolutionFetch(
  caminho: string
): Promise<{ ok: boolean; status: number; json: any }> {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), EVOLUTION_TIMEOUT_MS);
  try {
    const r = await fetch(`${base.url}${caminho}`, {
      headers: { apikey: base.key },
      signal: ctrl.signal,
    });
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      /* corpo vazio/não-JSON: tratado por quem chama */
    }
    return { ok: r.ok, status: r.status, json };
  } finally {
    clearTimeout(timer);
  }
}

function descreverFalhaEvolution(e: any): string {
  if (e?.name === "AbortError") return "tempo esgotado sem resposta";
  return String(e?.cause?.message || e?.message || e || "erro de rede");
}

// ── Indicador "qual número caiu / última conexão" (23/12/2026) ──
// Pedido do Rafael: a carta de conexão tem que dizer QUAL número
// está pareado e QUANDO a conexão foi vista de pé pela última vez.
// Os dois moram na config compartilhada, numa chave própria gravada
// com o writer de merge (gravarChaveConfigCompartilhada — nunca
// sobrescreve o objeto inteiro). O carimbo é atualizado quando o
// connectionState responde "open" e quando chega evento de webhook
// com a sessão aberta (mensagem nova ou connection.update). Ao
// desconectar, NADA é apagado: o carimbo é justamente o que a tela
// de desconectado mostra. E ele começa a contar da primeira
// conexão vista de pé DEPOIS desta rodada — o servidor não tem
// como saber retroativamente quando uma queda antiga aconteceu.
const CHAVE_CONEXAO_INFO = "monitoramentoConexaoInfo";

interface ConexaoInfoSalva {
  numero?: string;
  ultimaConexaoEm?: string;
}

let conexaoInfoCache: { valor: ConexaoInfoSalva; expira: number } | null = null;
let ultimaGravacaoConexaoInfoEm = 0;

async function lerConexaoInfoSalva(): Promise<ConexaoInfoSalva> {
  if (conexaoInfoCache && conexaoInfoCache.expira > Date.now()) {
    return conexaoInfoCache.valor;
  }
  let valor: ConexaoInfoSalva = {};
  try {
    const cfg = await lerConfigCompartilhada();
    const bruto = cfg?.[CHAVE_CONEXAO_INFO];
    if (bruto && typeof bruto === "object") {
      valor = {
        ...(typeof bruto.numero === "string" && bruto.numero
          ? { numero: bruto.numero }
          : {}),
        ...(typeof bruto.ultimaConexaoEm === "string" && bruto.ultimaConexaoEm
          ? { ultimaConexaoEm: bruto.ultimaConexaoEm }
          : {}),
      };
    }
  } catch {
    /* sem persistência acessível: devolve vazio — a tela mostra
       "sem registro", nunca uma data inventada */
  }
  conexaoInfoCache = { valor, expira: Date.now() + 30_000 };
  return valor;
}

/**
 * Registra "a conexão está de pé agora" (best-effort, com freio:
 * no máximo 1 gravação por minuto, salvo primeiro registro ou
 * troca de número). Nunca apaga o que já existe.
 */
async function registrarConexaoAberta(numero?: string): Promise<void> {
  try {
    const atual = await lerConexaoInfoSalva();
    const numeroFinal = numero || atual.numero;
    const agora = Date.now();
    const precisaGravar =
      !atual.ultimaConexaoEm ||
      numeroFinal !== atual.numero ||
      agora - ultimaGravacaoConexaoInfoEm >= 60_000;
    if (!precisaGravar) return;
    ultimaGravacaoConexaoInfoEm = agora;
    const novo: ConexaoInfoSalva = {
      ...(numeroFinal ? { numero: numeroFinal } : {}),
      ultimaConexaoEm: new Date(agora).toISOString(),
    };
    const ok = await gravarChaveConfigCompartilhada(CHAVE_CONEXAO_INFO, novo);
    if (ok) {
      conexaoInfoCache = { valor: novo, expira: Date.now() + 30_000 };
    }
  } catch {
    /* o indicador é complementar; nunca quebra o fluxo principal */
  }
}

interface EstadoConexao {
  configurada: boolean;
  acessivel: boolean;
  conectado: boolean;
  estado: string;
  mensagem: string;
  numero?: string;
  /** Número pareado guardado no servidor (vale também com a
   *  conexão caída — é o "qual número caiu" do indicador). */
  numeroPareado?: string;
  /** ISO da última vez que a conexão foi vista aberta. */
  ultimaConexaoEm?: string;
  erro?: string;
}

let conexaoVista: { valor: EstadoConexao; em: number } | null = null;
let conferindoConexao: Promise<EstadoConexao> | null = null;
async function estadoConexaoEvolution(): Promise<EstadoConexao> {
  const valor = await consultarConexaoEvolution();
  conexaoVista = { valor, em: Date.now() };
  return valor;
}
/** Para abrir a lista: o último estado visto, sem esperar a Evolution. Sem
 *  nenhum ainda, espera no máximo 1 segundo e diz "verificando". */
async function estadoConexaoRapido(): Promise<EstadoConexao & { verificando?: boolean }> {
  const idade = conexaoVista ? Date.now() - conexaoVista.em : Infinity;
  if (idade < 25_000) return conexaoVista!.valor;
  const conferir = () => (conferindoConexao ??= estadoConexaoEvolution().finally(() => { conferindoConexao = null; }));
  if (idade < 5 * 60_000 && depoisDaResposta(conferir)) return conexaoVista!.valor;
  const valor = await Promise.race([conferir(), new Promise<null>((ok) => setTimeout(() => ok(null), 1000))]);
  if (valor) return valor;
  depoisDaResposta(conferir);
  return { configurada: true, acessivel: true, conectado: false, estado: "verificando", verificando: true, mensagem: "Verificando a conexão com o WhatsApp…" };
}
async function consultarConexaoEvolution(): Promise<EstadoConexao> {
  const base = evolutionBase();
  if (!base) {
    return {
      configurada: false,
      acessivel: false,
      conectado: false,
      estado: "nao_configurada",
      mensagem:
        "A Evolution do Monitoramento ainda não foi ligada a este sistema: faltam EVOLUTION_API_URL e EVOLUTION_API_KEY nas variáveis do servidor.",
    };
  }
  try {
    const r = await evolutionFetch(
      `/instance/connectionState/${encodeURIComponent(base.instancia)}`
    );
    if (!r.ok) {
      // Texto honesto por tipo de erro (23/12/2026): 401 é a chave,
      // 404 é a instância — nada de misturar os dois num texto só.
      const salva = await lerConexaoInfoSalva();
      const mensagem =
        r.status === 401
          ? "A Evolution recusou a chave da API (HTTP 401) ao consultar a instância — confira a chave nas variáveis do servidor."
          : r.status === 404
            ? `A Evolution não encontrou a instância "${base.instancia}" (HTTP 404) — confira o nome da instância nas variáveis do servidor.`
            : `A Evolution respondeu HTTP ${r.status} ao consultar a instância "${base.instancia}". Tente de novo em alguns segundos.`;
      return {
        configurada: true,
        acessivel: false,
        conectado: false,
        estado: "inacessivel",
        mensagem,
        ...(salva.numero ? { numeroPareado: salva.numero } : {}),
        ...(salva.ultimaConexaoEm
          ? { ultimaConexaoEm: salva.ultimaConexaoEm }
          : {}),
      };
    }
    const state: string = r.json?.instance?.state || r.json?.state || "close";
    const conectado = state === "open";
    let numero: string | undefined;
    if (conectado) {
      // Número conectado: vem do ownerJid das instâncias (best-effort).
      try {
        const inst = await evolutionFetch("/instance/fetchInstances");
        const lista = Array.isArray(inst.json) ? inst.json : inst.json?.instances;
        const minha = (lista || []).find(
          (i: any) =>
            (i?.instance?.instanceName || i?.name) === base.instancia
        );
        const owner = minha?.instance?.ownerJid || minha?.ownerJid;
        if (typeof owner === "string" && owner) numero = owner.split("@")[0];
      } catch {
        /* número é complementar; o estado já foi confirmado */
      }
    }
    // Indicador (23/12/2026): conexão de pé agora → atualiza o
    // carimbo guardado; caída → devolve o que está guardado pra
    // tela dizer qual número caiu e desde quando.
    const salva = await lerConexaoInfoSalva();
    if (conectado) await registrarConexaoAberta(numero);
    return {
      configurada: true,
      acessivel: true,
      conectado,
      estado: conectado ? "conectado" : state === "connecting" ? "conectando" : "desconectado",
      mensagem: conectado
        ? "WhatsApp do Monitoramento conectado e lendo os grupos selecionados."
        : "Evolution acessível, mas o WhatsApp ainda não está conectado — gere o QR Code para parear.",
      ...(numero ? { numero } : {}),
      ...((numero || salva.numero)
        ? { numeroPareado: numero || salva.numero }
        : {}),
      ...(conectado
        ? { ultimaConexaoEm: new Date().toISOString() }
        : salva.ultimaConexaoEm
          ? { ultimaConexaoEm: salva.ultimaConexaoEm }
          : {}),
    };
  } catch (e: any) {
    const salva = await lerConexaoInfoSalva().catch(
      () => ({}) as ConexaoInfoSalva
    );
    return {
      configurada: true,
      acessivel: false,
      conectado: false,
      estado: "inacessivel",
      mensagem:
        "O servidor do Monitoramento não respondeu no endereço configurado (EVOLUTION_API_URL). Ele precisa estar acessível a partir da internet para esta tela funcionar.",
      erro: descreverFalhaEvolution(e),
      ...(salva.numero ? { numeroPareado: salva.numero } : {}),
      ...(salva.ultimaConexaoEm
        ? { ultimaConexaoEm: salva.ultimaConexaoEm }
        : {}),
    };
  }
}

// ── Fila de PDFs dos grupos (acréscimo de 22/12/2026) ──────
// As marcações também chegam como PDFs nos grupos. Quando uma
// mensagem de DOCUMENTO PDF chega de um grupo SELECIONADO (o
// filtro da seleção roda antes, no webhook), o arquivo é baixado
// pela Evolution (getBase64FromMediaMessage), guardado no
// Supabase Storage (bucket "monitoramento-pdfs", env
// MONITORAMENTO_PDF_BUCKET troca o nome) e a mensagem é
// registrada na fila: os metadados moram na coluna `documento`
// de mon_mensagens com status "pendente". A leitura do PDF e o
// lançamento das marcações são MANUAIS, fora do sistema — nada
// aqui interpreta o PDF nem inventa marcação.
// Se o download ou o upload falhar, a fila registra mesmo assim,
// com arquivoSalvo=false e o motivo — estado honesto.
const BUCKET_PDFS_PADRAO = "monitoramento-pdfs";
const EVOLUTION_TIMEOUT_PDF_MS = 45000;

interface DocumentoFila {
  nomeArquivo: string;
  mimeType: string;
  bucket: string;
  storagePath?: string;
  arquivoSalvo: boolean;
  /** "substituido" (23/12/2026): chegou um mapa MAIS NOVO do mesmo
   *  empreendimento — este saiu da fila de pendentes (o arquivo e o
   *  registro ficam guardados; nada é apagado). */
  status: "pendente" | "processado" | "substituido";
  processadoEm: string | null;
  erroDownload?: string;
  /** O PDF ficou no WhatsApp (01/01/2027): só é buscado na hora de
   *  atualizar o mapa e não é guardado. */
  noWhatsapp?: boolean;
  /** Empreendimento identificado automaticamente (nome do arquivo,
   *  conteúdo, aprendizado ou vínculo do grupo) ou manualmente na
   *  fila. Ausente = ainda não identificado (cai na revisão). */
  empreendimento?: string;
  identificadoPor?: "nome" | "conteudo" | "aprendizado" | "vinculo" | "manual";
  /** Quando virou "substituido": por qual arquivo e quando. */
  substituidoPor?: string;
  substituidoEm?: string;
}

function mensagemEhPdf(m: MensagemEvolution): boolean {
  if (m.tipoMidia !== "documento" || !m.documentoBruto) return false;
  const mime = (m.documentoBruto.mimeType || "").toLowerCase();
  const nome = (m.documentoBruto.fileName || "").toLowerCase();
  return mime.includes("pdf") || nome.endsWith(".pdf");
}

async function evolutionPost(
  caminho: string,
  corpo: unknown,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; json: any }> {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base.url}${caminho}`, {
      method: "POST",
      headers: { apikey: base.key, "content-type": "application/json" },
      body: JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      /* tratado por quem chama */
    }
    return { ok: r.ok, status: r.status, json };
  } finally {
    clearTimeout(timer);
  }
}

/** Igual ao evolutionPost, mas com método livre (POST/DELETE) e
 *  corpo opcional — usado pelas ações da aba WhatsApp copiadas do
 *  CRM (editar/apagar mensagem, desconectar o número). */
async function evolutionChamar(
  metodo: string,
  caminho: string,
  corpo: unknown,
  timeoutMs: number
): Promise<{ ok: boolean; status: number; json: any }> {
  const base = evolutionBase();
  if (!base) throw new Error("evolution_nao_configurada");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base.url}${caminho}`, {
      method: metodo,
      headers: { apikey: base.key, "content-type": "application/json" },
      ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}),
      signal: ctrl.signal,
    });
    let json: any = null;
    try {
      json = await r.json();
    } catch {
      /* tratado por quem chama */
    }
    return { ok: r.ok, status: r.status, json };
  } finally {
    clearTimeout(timer);
  }
}

/** Registra o PDF do grupo na fila SEM baixar nem guardar (01/01/2027,
 *  ordem dele): o arquivo fica no WhatsApp e só é buscado quando o mapa
 *  for atualizado. Só quando o nome não diz de qual empreendimento é (e
 *  não é tabela de preço) os bytes passam pela memória, para procurar o
 *  nome no conteúdo. Nunca lança. */
async function enfileirarPdf(m: MensagemEvolution): Promise<DocumentoFila> {
  const bruto = m.documentoBruto!;
  const nomeArquivo = bruto.fileName || `documento-${m.mensagemId}.pdf`;
  const fila: DocumentoFila = {
    nomeArquivo,
    mimeType: bruto.mimeType || "application/pdf",
    bucket: process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO,
    arquivoSalvo: false,
    noWhatsapp: true,
    status: "pendente",
    processadoEm: null,
  };
  try {
    let idt = await identificarMapaDoArquivo(m);
    if ((!idt.empreendimento || idt.por === "vinculo") && !nomeDeArquivoNaoEMapa(nomeArquivo)) {
      const buffer = await baixarPdfDaChegada(m).catch(() => null);
      if (buffer) idt = await identificarMapaDoArquivo(m, buffer);
    }
    if (idt.empreendimento) {
      fila.empreendimento = idt.empreendimento;
      fila.identificadoPor = idt.por;
      // O grupo aprende mais um empreendimento (trava por grupo).
      registrarEmpreendimentoDoGrupo(m.grupoJid, idt.empreendimento);
    }
  } catch {
    /* identificação é complementar */
  }
  return fila;
}

async function baixarPdfDaChegada(m: MensagemEvolution): Promise<Buffer | null> {
  const base = evolutionBase();
  if (!base || !m.documentoBruto) return null;
  const r = await evolutionPost(
    `/chat/getBase64FromMediaMessage/${encodeURIComponent(base.instancia)}`,
    { message: { key: m.documentoBruto.key, message: m.documentoBruto.message } },
    EVOLUTION_TIMEOUT_PDF_MS
  );
  const b64 = typeof r.json?.base64 === "string" ? r.json.base64 : "";
  const buffer = r.ok && b64 ? Buffer.from(b64.replace(/^data:[^;]+;base64,/, ""), "base64") : null;
  return buffer?.length ? buffer : null;
}

/** Gêmea da enfileirarPdf pra IMPORTAÇÃO DE CONVERSA (01/01/2027):
 *  os bytes do PDF já vêm no zip do export (casados pelo NOME do
 *  arquivo com a linha da conversa) — nada de baixar da Evolution.
 *  Sobe pro mesmo bucket, no mesmo caminho de Storage, e roda a
 *  MESMA identificação automática. Nunca lança. */
async function enfileirarPdfImportado(opts: {
  grupoJid: string;
  mensagemId: string;
  nomeArquivo: string;
  bytes: Buffer;
}): Promise<DocumentoFila> {
  const bucket = process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO;
  const fila: DocumentoFila = {
    nomeArquivo: opts.nomeArquivo,
    mimeType: "application/pdf",
    bucket,
    arquivoSalvo: false,
    status: "pendente",
    processadoEm: null,
  };
  const supabase = clienteServicoSupabase();
  if (!supabase) {
    fila.erroDownload = "Persistência não configurada (SUPABASE_SERVICE_ROLE_KEY).";
    return fila;
  }
  const nomeLimpo = opts.nomeArquivo.replace(/[^\w.\-]+/g, "_").slice(-120) || "documento.pdf";
  const storagePath = `${opts.grupoJid.replace(/[^0-9A-Za-z]+/g, "_")}/${opts.mensagemId}/${nomeLimpo}`;
  try {
    const { error } = await supabase.storage.from(bucket).upload(storagePath, opts.bytes, {
      contentType: "application/pdf",
      upsert: true,
    });
    if (error) {
      fila.erroDownload = `Falha ao guardar o arquivo no Storage: ${error.message}`;
      return fila;
    }
  } catch (e: any) {
    fila.erroDownload = `Falha ao guardar o arquivo no Storage: ${String(e?.message || e)}`;
    return fila;
  }
  fila.storagePath = storagePath;
  fila.arquivoSalvo = true;
  try {
    const m = {
      mensagemId: opts.mensagemId,
      grupoJid: opts.grupoJid,
      texto: "",
      tipoMidia: "documento",
      dataHora: new Date(),
      documentoBruto: { key: null, message: null, fileName: opts.nomeArquivo, mimeType: "application/pdf" },
    } as unknown as MensagemEvolution;
    const idt = await identificarMapaDoArquivo(m, opts.bytes);
    if (idt.empreendimento) {
      fila.empreendimento = idt.empreendimento;
      fila.identificadoPor = idt.por;
      registrarEmpreendimentoDoGrupo(opts.grupoJid, idt.empreendimento);
    }
  } catch {
    /* identificação é complementar */
  }
  return fila;
}

// ── Mapas automáticos (23/12/2026, desenho do Rafael) ────────
// Todo PDF de mapa que chega em grupo monitorado é identificado
// SOZINHO, nesta ordem: (1) assinatura APRENDIDA do nome do
// arquivo; (2) NOME do arquivo contra os empreendimentos
// conhecidos; (3) CONTEÚDO (texto extraído do PDF); (4) VÍNCULO
// do grupo. Não identificou → o item fica sem empreendimento na
// fila e a tela pergunta UMA vez; a resposta (POST
// /monitoramento/pdfs/:id/identificar) APRENDE a assinatura do
// nome e, pro grupo sem vínculo, o vínculo do grupo.
// REGRA DE OURO dele: por empreendimento vale SÓ O MAPA MAIS
// NOVO postado — pendente mais antigo do mesmo empreendimento
// vira "substituido" e sai da fila (arquivo e registro ficam).
const CHAVE_APRENDIZADO_MAPAS = "monitoramentoMapasAprendizado";

interface AprendizadoMapas {
  assinaturas: Record<string, string>;
}
let aprendizadoMapasCache: { valor: AprendizadoMapas; expira: number } | null =
  null;
let aprendizadoMapasMemoria: AprendizadoMapas = { assinaturas: {} };

async function lerAprendizadoMapas(
  forcar = false
): Promise<AprendizadoMapas> {
  const agora = Date.now();
  if (!forcar && aprendizadoMapasCache && aprendizadoMapasCache.expira > agora) {
    return aprendizadoMapasCache.valor;
  }
  let valor: AprendizadoMapas = aprendizadoMapasMemoria;
  const cfg = await lerConfigCompartilhada();
  const bruto: any = cfg?.[CHAVE_APRENDIZADO_MAPAS];
  if (bruto && typeof bruto === "object") {
    const assinaturas: Record<string, string> = {};
    const brutas: unknown =
      bruto.assinaturas && typeof bruto.assinaturas === "object"
        ? bruto.assinaturas
        : {};
    for (const [k, v] of Object.entries(brutas as Record<string, unknown>)) {
      if (typeof v === "string" && v) assinaturas[k] = v;
    }
    valor = { assinaturas };
  }
  aprendizadoMapasMemoria = valor;
  aprendizadoMapasCache = { valor, expira: agora + 30_000 };
  return valor;
}

async function aprenderAssinaturaMapa(
  assinatura: string,
  empreendimento: string
): Promise<void> {
  if (!assinatura || !empreendimento) return;
  const atual = await lerAprendizadoMapas().catch(
    () => aprendizadoMapasMemoria
  );
  const novo: AprendizadoMapas = {
    assinaturas: { ...atual.assinaturas, [assinatura]: empreendimento },
  };
  aprendizadoMapasMemoria = novo;
  aprendizadoMapasCache = { valor: novo, expira: Date.now() + 30_000 };
  await gravarChaveConfigCompartilhada(CHAVE_APRENDIZADO_MAPAS, {
    assinaturas: novo.assinaturas,
    atualizadoEm: new Date().toISOString(),
  }).catch(() => false);
}

// ── Nomes do CADASTRO de empreendimentos (correção 23/12/2026) ──
// A lista de nomes conhecidos pra identificar mapas vinha SÓ da
// seleção de grupos salva (empreendimentosConhecidos + vínculos)
// — que estava NULL no banco (a tela de seleção dependia da
// Evolution no ar e ele nunca conseguiu salvar). Lista vazia ⇒
// NENHUM mapa se identificava pelo nome/conteúdo e a caixinha
// "Escolha o empreendimento…" da fila abria sem nenhuma opção.
// A fonte principal passa a ser o CADASTRO (tabela
// empreendimentos, nome em data.nome — o cadastro-mãe), mesclada
// com o que a seleção acrescentar. Cache de 30s + memória, no
// mesmo padrão das outras leituras deste arquivo (seleção,
// aprendizado, aceites): nada de uma query por item da fila.
let nomesCadastroCache: { valor: string[]; expira: number } | null = null;
let nomesCadastroMemoria: string[] = [];

async function lerNomesEmpreendimentosCadastro(
  forcar = false
): Promise<string[]> {
  const agora = Date.now();
  if (!forcar && nomesCadastroCache && nomesCadastroCache.expira > agora) {
    return nomesCadastroCache.valor;
  }
  let valor = nomesCadastroMemoria;
  const supabase = clienteServicoSupabase();
  if (supabase) {
    try {
      const { data, error } = await lerEmpreendimentosCopia(supabase);
      if (!error && Array.isArray(data)) {
        const nomes = new Set<string>();
        for (const linha of data as Array<{ data: any }>) {
          const nome =
            typeof linha?.data?.nome === "string" ? linha.data.nome.trim() : "";
          if (nome) nomes.add(nome);
        }
        if (nomes.size > 0) valor = [...nomes];
      }
    } catch {
      /* cadastro indisponível: fica a memória/seleção */
    }
  }
  nomesCadastroMemoria = valor;
  nomesCadastroCache = { valor, expira: agora + 30_000 };
  return valor;
}

/** Lotes do CADASTRO por empreendimento (23/12/2026): a matéria da
 *  DEDUÇÃO de quadra do motor — nome → pontos {quadra, lote} vindos
 *  de mapaPontos + das chaves de lotesInfo. Mesmo padrão de cache
 *  (30s + memória) da leitura de nomes acima: nada de uma query por
 *  mensagem. Sem banco, vale a memória (vazia = dedução não dispara
 *  e a marcação sem quadra cai na Revisão, nunca no chute). */
export type LotesPorEmpreendimento = Record<
  string,
  Array<{ quadra: string; lote: string }>
>;
let lotesCadastroCache: { valor: LotesPorEmpreendimento; expira: number } | null =
  null;
let lotesCadastroMemoria: LotesPorEmpreendimento = {};

async function lerLotesPorEmpreendimentoCadastro(
  forcar = false
): Promise<LotesPorEmpreendimento> {
  const agora = Date.now();
  if (!forcar && lotesCadastroCache && lotesCadastroCache.expira > agora) {
    return lotesCadastroCache.valor;
  }
  let valor = lotesCadastroMemoria;
  const supabase = clienteServicoSupabase();
  if (supabase) {
    try {
      const { data, error } = await lerEmpreendimentosCopia(supabase);
      if (!error && Array.isArray(data)) {
        const mapa: LotesPorEmpreendimento = {};
        for (const linha of data as Array<{ data: any }>) {
          const d = linha?.data;
          const nome = typeof d?.nome === "string" ? d.nome.trim() : "";
          if (!nome || !d) continue;
          const vistos = new Set<string>();
          const pontos: Array<{ quadra: string; lote: string }> = [];
          const empurrar = (quadra: unknown, lote: unknown) => {
            const q = String(quadra ?? "").trim();
            const l = String(lote ?? "").trim();
            if (!q || !l) return;
            const chave = `${q}|${l}`;
            if (vistos.has(chave)) return;
            vistos.add(chave);
            pontos.push({ quadra: q, lote: l });
          };
          if (Array.isArray(d.mapaPontos)) {
            for (const p of d.mapaPontos) empurrar(p?.quadra, p?.lote);
          }
          if (d.lotesInfo && typeof d.lotesInfo === "object") {
            for (const chave of Object.keys(d.lotesInfo)) {
              const corte = chave.indexOf("-");
              if (corte <= 0) continue;
              empurrar(chave.slice(0, corte), chave.slice(corte + 1));
            }
          }
          if (pontos.length) mapa[nome] = pontos;
        }
        if (Object.keys(mapa).length) valor = mapa;
      }
    } catch {
      /* cadastro indisponível: fica a memória */
    }
  }
  lotesCadastroMemoria = valor;
  lotesCadastroCache = { valor, expira: agora + 30_000 };
  return valor;
}

/** Nomes candidatos pra identificar um mapa/empreendimento:
 *  os do CADASTRO (fonte principal) + os conhecidos da seleção
 *  + os nomes usados nos vínculos dos grupos. */
async function nomesConhecidosMapas(
  selecao: SelecaoGrupos | null
): Promise<string[]> {
  const nomes = new Set<string>();
  const doCadastro = await lerNomesEmpreendimentosCadastro().catch(
    () => nomesCadastroMemoria
  );
  for (const n of doCadastro) {
    if (n) nomes.add(n);
  }
  for (const n of selecao?.empreendimentosConhecidos || []) {
    if (n) nomes.add(n);
  }
  for (const v of Object.values(selecao?.vinculos || {})) {
    if (v && v !== VINCULO_MULTI) nomes.add(v);
  }
  return [...nomes];
}

/** Empreendimentos conhecidos DE UM GRUPO (23/12/2026): os que já
 *  foram identificados nos MAPAS postados naquele grupo (coluna
 *  documento das mensagens de documento — identificação por nome,
 *  conteúdo, aprendizado, vínculo ou manual na fila). É o vínculo
 *  grupo→empreendimentos que o sistema aprende sozinho dos mapas,
 *  sem cadastro manual: no Realiza Monte Alegre, por exemplo, são
 *  Jussaramia e Chácara Cumaru. Alimenta a TRAVA POR GRUPO da
 *  identificação (restringirAosDoGrupo). Cache de 30s por grupo,
 *  mesmo padrão das outras leituras; sem banco, vale a memória da
 *  sessão (que só ganha itens quando um mapa é identificado com a
 *  persistência ligada — registrarEmpreendimentoDoGrupo). */
const empGrupoCache = new Map<string, { valor: string[]; expira: number }>();
const empGrupoMemoria = new Map<string, string[]>();

function registrarEmpreendimentoDoGrupo(jid: string, empreendimento: string) {
  if (!jid || !empreendimento) return;
  const atual = empGrupoMemoria.get(jid) || [];
  if (!atual.includes(empreendimento)) {
    empGrupoMemoria.set(jid, [...atual, empreendimento]);
    empGrupoCache.delete(jid);
  }
}

const CHAVE_AJUSTES_MONITOR = "monitorAjustes";
/** Ordem dos blocos do Painel, POR usuário (29/12/2026): mapa
 *  id-do-usuário → ids dos blocos na ordem que ele salvou. Mora
 *  na config compartilhada como as demais chaves do Monitoramento,
 *  mas o valor é pessoal — cada um só lê e grava o seu. */
const CHAVE_ORDEM_BLOCOS = "monitorOrdemBlocos";
let ajustesCache: { valor: AjustesMonitor; expira: number } | null = null;
/** Ajustes da aba Configuração do Monitoramento (cache de 30 s). */
async function lerAjustesMonitor(): Promise<AjustesMonitor> {
  if (ajustesCache && ajustesCache.expira > Date.now()) return ajustesCache.valor;
  const cfg = await lerConfigCompartilhada().catch(() => null);
  const valor = cfg ? normalizarAjustes(cfg[CHAVE_AJUSTES_MONITOR]) : ajustesCache?.valor || normalizarAjustes(null);
  ajustesCache = { valor, expira: Date.now() + 30_000 };
  return valor;
}

async function empreendimentosDoGrupo(jid: string): Promise<string[]> {
  // Escolhidos por ele na Configuração mandam.
  const escolhidos = (await lerAjustesMonitor()).grupos[jid]?.emps;
  if (escolhidos?.length) return escolhidos;
  const agora = Date.now();
  const cache = empGrupoCache.get(jid);
  if (cache && cache.expira > agora) return cache.valor;
  let valor = empGrupoMemoria.get(jid) || [];
  const supabase = clienteServicoSupabase();
  const userId = await resolverUsuarioDonoMonitoramento();
  if (supabase && userId) {
    try {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("documento")
        .eq("user_id", userId)
        .eq("grupo_jid", jid)
        .eq("tipo_midia", "documento")
        .order("recebida_em", { ascending: false })
        .limit(300);
      const set = new Set<string>(valor);
      for (const r of (data as any[]) || []) {
        const emp = r?.documento?.empreendimento;
        if (typeof emp === "string" && emp) set.add(emp);
      }
      valor = [...set];
    } catch {
      /* banco indisponível: fica a memória */
    }
  }
  empGrupoMemoria.set(jid, valor);
  empGrupoCache.set(jid, { valor, expira: agora + 30_000 });
  return valor;
}

/** Texto legível de um PDF, best-effort e sem biblioteca: varre o
 *  buffer cru e os fluxos FlateDecode descomprimidos atrás das
 *  cadeias de texto "(...)" dos operadores Tj/TJ. Serve pra
 *  identificar o empreendimento na primeira página quando o nome
 *  do arquivo não diz nada. */
export function extrairTextoBrutoPdf(buffer: Buffer): string {
  const partes: string[] = [];
  const colher = (buf: Buffer) => {
    const s = buf.toString("latin1");
    const re = /\((?:\\.|[^\\()]){2,}\)/g;
    let m: RegExpExecArray | null;
    let conta = 0;
    while ((m = re.exec(s)) && conta < 4000) {
      partes.push(
        m[0].slice(1, -1).replace(/\\([()\\])/g, "$1")
      );
      conta++;
    }
  };
  try {
    colher(buffer);
  } catch {
    /* segue */
  }
  // Fluxos comprimidos: procura "stream\r\n"/"stream\n" e tenta
  // descomprimir o trecho até "endstream".
  try {
    let pos = 0;
    let tentativas = 0;
    while (tentativas < 24) {
      const ini = buffer.indexOf("stream", pos);
      if (ini < 0) break;
      let iniDados = ini + 6;
      if (buffer[iniDados] === 0x0d) iniDados++;
      if (buffer[iniDados] === 0x0a) iniDados++;
      const fim = buffer.indexOf("endstream", iniDados);
      if (fim < 0) break;
      pos = fim + 9;
      tentativas++;
      try {
        const des = inflateSync(buffer.subarray(iniDados, fim));
        colher(des);
      } catch {
        /* fluxo não é Flate ou está partido: ignora */
      }
    }
  } catch {
    /* conteúdo é complementar */
  }
  return partes.join(" ");
}

async function identificarMapaDoArquivo(
  m: MensagemEvolution,
  buffer?: Buffer
): Promise<{
  empreendimento?: string;
  por?: DocumentoFila["identificadoPor"];
}> {
  const nomeArquivo = m.documentoBruto?.fileName || "";
  const aprendizado = await lerAprendizadoMapas().catch(
    () => aprendizadoMapasMemoria
  );
  const assinatura = assinaturaNomeArquivoMapa(nomeArquivo);
  if (assinatura && aprendizado.assinaturas[assinatura]) {
    return {
      empreendimento: aprendizado.assinaturas[assinatura],
      por: "aprendizado",
    };
  }
  const selecao = await lerSelecaoGrupos().catch(() => null);
  const todosNomes = await nomesConhecidosMapas(selecao);
  // Nome do arquivo que bate com UM cadastro ("mararu_2_etapa_mapa…" →
  // MARARU VILLE 2). Entre os mapas do grupo primeiro.
  if (nomeArquivo) {
    const doG = await empreendimentosDoGrupo(m.grupoJid).catch(() => [] as string[]);
    const linhasDe = (ns: string[]) => ns.map((nome) => ({ id: nome, data: { nome } }));
    const achou = empreendimentoDoArquivo(nomeArquivo, linhasDe(doG)) || empreendimentoDoArquivo(nomeArquivo, linhasDe(todosNomes));
    if (achou) return { empreendimento: achou.data.nome, por: "nome" };
    // Arquivo no padrão do escritório com nome que não está no cadastro:
    // pergunta a ele, não liga a um parecido.
    if (/mapa[_\s-]*lotes/i.test(nomeArquivo) && todosNomes.length) return {};
  }
  // TRAVA POR GRUPO (23/12/2026) em DOIS TEMPOS, pros mapas:
  // (1) procura entre os empreendimentos DESTE grupo (aprendidos
  // dos mapas dele) — é o que faz "cumaru_mapa.pdf" no Realiza
  // Monte Alegre cair na Chácara Cumaru e não no "Cumaru" de
  // Santarém; casamento único no grupo decide na hora, e ambíguo
  // no grupo NÃO se resolve fora dele (nunca chutar). (2) Nada no
  // grupo → a busca geral de sempre (é assim que o PRIMEIRO mapa
  // de um empreendimento novo entra no grupo e o grupo aprende).
  const doGrupo = await empreendimentosDoGrupo(m.grupoJid).catch(
    () => [] as string[]
  );
  const restritos = doGrupo.length
    ? restringirAosDoGrupo(todosNomes, doGrupo)
    : null;
  if (nomeArquivo && restritos?.length) {
    const noGrupo = identificarEmpreendimentoNoNomeArquivo(
      nomeArquivo,
      restritos
    );
    if (noGrupo && "nome" in noGrupo) {
      return { empreendimento: noGrupo.nome, por: "nome" };
    }
    if (noGrupo && "ambiguo" in noGrupo) return {};
  }
  const nomes = todosNomes;
  if (nomeArquivo && nomes.length) {
    const porNome = identificarEmpreendimentoNoNomeArquivo(nomeArquivo, nomes);
    if (porNome && "nome" in porNome) {
      return { empreendimento: porNome.nome, por: "nome" };
    }
  }
  if (buffer && buffer.length && nomes.length) {
    const texto = extrairTextoBrutoPdf(buffer);
    if (texto) {
      const textoCortado = texto.slice(0, 300_000);
      if (restritos?.length) {
        const noGrupo = identificarEmpreendimentoNoTexto(
          textoCortado,
          restritos
        );
        if (noGrupo && "nome" in noGrupo) {
          return { empreendimento: noGrupo.nome, por: "conteudo" };
        }
        if (noGrupo && "ambiguo" in noGrupo) return {};
      }
      const porConteudo = identificarEmpreendimentoNoTexto(
        textoCortado,
        nomes
      );
      if (porConteudo && "nome" in porConteudo) {
        return { empreendimento: porConteudo.nome, por: "conteudo" };
      }
    }
  }
  const vinculo = selecao?.vinculos?.[m.grupoJid];
  if (vinculo && vinculo !== VINCULO_MULTI) {
    return { empreendimento: vinculo, por: "vinculo" };
  }
  return {};
}

/** REGRA "SÓ O MAPA MAIS NOVO VALE": dado o empreendimento e a
 *  mensagem que acabou de chegar, marca como "substituido" todo
 *  PENDENTE mais antigo do mesmo empreendimento; se já existe um
 *  mapa MAIS NOVO (pendente ou processado), quem nasce substituído
 *  é a própria chegada. Devolve true se a chegada ficou superada. */
export async function aplicarRegraMapaMaisNovo(opts: {
  empreendimento: string;
  grupoJid: string;
  mensagemId: string;
  recebidaEm: Date;
  nomeArquivo: string;
  /** Cliente pronto (a rota de importar mapa já resolveu o
   *  dela; os testes injetam um falso). Sem ele, cria o de
   *  serviço, como sempre. */
  supabaseCliente?: any;
}): Promise<{ superado: boolean; atualizados: string[] }> {
  const supabase = opts.supabaseCliente || clienteServicoSupabase();
  const userId = await resolverUsuarioDonoMonitoramento();
  if (!supabase || !userId) return { superado: false, atualizados: [] };
  const { data } = await supabase
    .from("mon_mensagens")
    .select("id, grupo_jid, mensagem_id, recebida_em, documento")
    .eq("user_id", userId)
    .eq("tipo_midia", "documento")
    .order("recebida_em", { ascending: false })
    .limit(300);
  if (!data) return { superado: false, atualizados: [] };
  const alvo = normalizarTexto(opts.empreendimento);
  const emAtual = opts.recebidaEm.toISOString();
  let superado = false;
  const atualizados: string[] = [];
  // Tabela de preço, licença etc. nunca tira o mapa de verdade da fila
  // — salvo com a chave "Ignorar tabela de preço" DESLIGADA, quando a
  // tabela conta como mapa também nesta regra (29/12/2026).
  const ajRegra = await lerAjustesMonitor().catch(() => null);
  const ignorarTabela = ajRegra?.ignorarTabelaPreco !== false;
  if (nomeDescartadoComoMapa(opts.nomeArquivo, ignorarTabela)) return { superado, atualizados };
  let nomeMaisNovo = opts.nomeArquivo;
  for (const row of data as any[]) {
    const doc: any = row?.documento;
    if (!doc || typeof doc !== "object") continue;
    if (normalizarTexto(doc.empreendimento || "") !== alvo) continue;
    if (nomeDescartadoComoMapa(doc.nomeArquivo, ignorarTabela)) continue;
    const ehAtual =
      row.grupo_jid === opts.grupoJid && row.mensagem_id === opts.mensagemId;
    if (ehAtual) continue;
    if (String(row.recebida_em) > emAtual) {
      superado = true;
      nomeMaisNovo = doc.nomeArquivo || nomeMaisNovo;
      continue;
    }
    if (doc.status === "pendente") {
      await supabase
        .from("mon_mensagens")
        .update({
          documento: {
            ...doc,
            status: "substituido",
            substituidoEm: new Date().toISOString(),
            substituidoPor: opts.nomeArquivo,
          },
        })
        .eq("id", row.id);
      atualizados.push(row.id);
    }
  }
  if (superado) {
    const eu = (data as any[]).find(
      (r) =>
        r.grupo_jid === opts.grupoJid && r.mensagem_id === opts.mensagemId
    );
    if (eu?.documento) {
      await supabase
        .from("mon_mensagens")
        .update({
          documento: {
            ...eu.documento,
            status: "substituido",
            substituidoEm: new Date().toISOString(),
            substituidoPor: nomeMaisNovo,
          },
        })
        .eq("id", eu.id);
      atualizados.push(eu.id);
    }
  }
  return { superado, atualizados };
}

// ── Trava do lote já vendido (tela de WhatsApp, 22/12/2026) ──
// Antes de RESPONDER sobre um lote num grupo, o servidor confere o
// status do lote no CADASTRO (tabela empreendimentos do Supabase,
// campo data): a MESMA fonte da aba Empreendimentos. Função pura
// sobre as linhas da tabela — a rota busca as linhas e chama isto.
export interface AvaliacaoLoteCadastro {
  encontrado: boolean;
  status?: string;
  clienteNome?: string;
  dataVenda?: string;
}

/** Chave comparável de lote: números sem zero à esquerda ("06" = "6"),
 *  texto em maiúsculas — o mesmo critério do cliente (dados.ts). */
function chaveLoteComparavel(quadra: unknown, lote: unknown): string {
  const parte = (v: unknown) => {
    const t = String(v ?? "").trim().toUpperCase();
    return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t;
  };
  return `${parte(quadra)}|${parte(lote)}`;
}

export function avaliarLoteNoCadastro(
  linhas: Array<{ data: any }>,
  empreendimento: string,
  quadra: string,
  lote: string
): AvaliacaoLoteCadastro {
  const alvo = normalizarTexto(empreendimento || "");
  if (!alvo) return { encontrado: false };
  const chaveAlvo = chaveLoteComparavel(quadra, lote);
  // Mesmo cadastro que a descida usa (etapa certa do empreendimento).
  const escolhido = encontrarEmpreendimento(linhas as any, empreendimento, "", [{ quadra, lote }]);
  for (const linha of escolhido ? [escolhido] : []) {
    const d = linha?.data;
    // 1) lotesInfo: chave crua "QUADRA-LOTE" — varre comparando
    //    normalizado (a grafia salva pode ter zero à esquerda).
    let info: any = null;
    for (const [chave, valor] of Object.entries(d.lotesInfo || {})) {
      const corte = chave.indexOf("-");
      if (corte <= 0) continue;
      if (
        chaveLoteComparavel(chave.slice(0, corte), chave.slice(corte + 1)) ===
        chaveAlvo
      ) {
        info = valor;
        break;
      }
    }
    // 2) mapaPontos: a BOLINHA é a autoridade da situação (uma
    //    lista só — decisão do Rafael, 23/12/2026 22:58); o
    //    lotesInfo entra só como fallback de status quando não há
    //    bolinha, e segue fonte dos campos extras (cliente/data).
    const ponto = Array.isArray(d.mapaPontos)
      ? d.mapaPontos.find(
          (p: any) => chaveLoteComparavel(p?.quadra, p?.lote) === chaveAlvo
        )
      : null;
    const status =
      (typeof ponto?.status === "string" && ponto.status) ||
      (typeof info?.status === "string" && info.status) ||
      "";
    if (!status && !info && !ponto) continue;
    return {
      encontrado: !!(info || ponto),
      ...(status ? { status } : {}),
      ...((info?.clienteNome || ponto?.clienteNome)
        ? { clienteNome: info?.clienteNome || ponto?.clienteNome }
        : {}),
      ...((info?.dataVenda || ponto?.dataVenda)
        ? { dataVenda: info?.dataVenda || ponto?.dataVenda }
        : {}),
    };
  }
  return { encontrado: false };
}

/** Status que BLOQUEIA o envio sem confirmação (lote já vendido). */
export const STATUS_LOTE_VENDIDO = new Set(["vendido", "indisponivel", "bloqueado"]);

// ── Gancho ao vivo do Agente (Fase 2, 23/12/2026) ─────────────
// O desenho da Fase 2 (cabeçalho de server/agenteMotor.ts) deixou
// a camada de decisão pronta e pura, consumida sob demanda pela
// rota /monitoramento/agente/acao. Este gancho é a outra ponta:
// o webhook chama a MESMA camada sobre as SAÍDAS do pipeline a
// cada mensagem de grupo monitorado (marcação/revisão/PDF) e a
// cada REVOKE de marcação, e registra as decisões no log do
// servidor. A APLICAÇÃO continua sendo a do pipeline de sempre
// (marcação persiste, reserva deduz, apagada desfaz, PDF entra na
// fila; os alertas do Painel são derivados na leitura) — o agente
// NÃO aplica nada por fora, pra não duplicar o pipeline.
// Trava de segurança: a chamada nos pontos de uso é
// fire-and-forget (void + catch) e registrarDecisoesAgenteAoVivo
// nunca lança — falha da camada do agente NÃO quebra o webhook.
export interface SaidasPipelineAgente {
  grupoJid: string;
  /** ID da mensagem (no REVOKE: o ID da mensagem ALVO). */
  mensagemId: string;
  selecao: {
    configurada: boolean;
    jids: ReadonlySet<string> | readonly string[];
  } | null;
  marcacao?: {
    mensagemId: string;
    empreendimento?: string;
    quadra: string;
    lote: string;
    chave: string;
    tipo: "marcacao" | "venda";
    clienteNome: string | null;
    corretorNome: string;
  } | null;
  revisao?: { motivo: string } | null;
  marcacoesAtivasDoLote?: Array<{
    mensagemId: string;
    clienteNome: string | null;
    tipo: "marcacao" | "venda";
  }>;
  statusLoteCadastro?: string | null;
  apagadaQueEraMarcacao?: boolean;
  pdf?: {
    empreendimentoIdentificado: string | null;
    nomeArquivo: string;
  } | null;
  /**
   * Prazo da reserva em horas LIDO DA CONFIG PERSISTIDA DO PAINEL
   * (relógio único, 23/12/2026). Quem chama pelo router passa o
   * valor do Painel; sem ele, vale o fallback do CONFIG_PADRAO
   * (as mesmas 24h — nunca um relógio paralelo).
   */
  duracaoReservaHoras?: number;
  agora?: Date;
}

/**
 * RELÓGIO ÚNICO DA RESERVA (23/12/2026): monta a config do motor
 * a partir do estado PERSISTIDO do Painel — a `reservaValidade`
 * sai de `config.prazoReservaHoras` (padrão 24h, editável pelo
 * admin), que é a MESMA fonte que o Painel usa pra classificar e
 * exibir. Pura: recebe o estado (ou null) e devolve a config;
 * valor salvo inválido/ausente cai no padrão de 24h do
 * CONFIG_PADRAO. Mudar o prazo no Painel muda motor, pipeline do
 * servidor e Agente juntos — não existe outro relógio.
 */
export function configMotorDoEstadoPainel(
  estado: { config?: { prazoReservaHoras?: unknown } } | null | undefined
): ConfigMonitoramento {
  const bruto = Number(estado?.config?.prazoReservaHoras);
  const horas =
    Number.isFinite(bruto) && bruto >= 1 && bruto <= 168
      ? Math.round(bruto)
      : CONFIG_PADRAO.reservaValidade.valor;
  return {
    ...CONFIG_PADRAO,
    reservaValidade: { modo: "horas", valor: horas },
  };
}

/** Puro: monta as decisões do agente pras saídas de UMA mensagem. */
export function montarDecisoesAgenteAoVivo(
  s: SaidasPipelineAgente
): AcaoAgente[] {
  const liberado = grupoLiberadoParaAgente(s.selecao, s.grupoJid);
  const decisoes = decidirAcoesDaMensagem({
    grupoLiberado: liberado,
    marcacao: s.marcacao ?? null,
    revisao: s.revisao ?? null,
    apagadaQueEraMarcacao: s.apagadaQueEraMarcacao,
    marcacoesAtivasDoLote: s.marcacoesAtivasDoLote,
    statusLoteCadastro: s.statusLoteCadastro ?? null,
    // Relógio único: o prazo vem da config persistida do Painel
    // (quem chama pelo router lê e passa); sem leitura, o fallback
    // é o CONFIG_PADRAO — as mesmas 24h, nunca 48h paralelas.
    duracaoReservaHoras:
      typeof s.duracaoReservaHoras === "number" && s.duracaoReservaHoras > 0
        ? s.duracaoReservaHoras
        : duracaoReservaHorasDaConfig(CONFIG_PADRAO),
    agora: s.agora ?? new Date(),
  });
  // Regra 1 vale pro PDF também: grupo fora da seleção liberada,
  // o agente nem lê — nenhuma decisão de PDF pra ele.
  if (liberado && s.pdf) {
    decisoes.push(
      ...decidirAcaoPdf({
        empreendimentoIdentificado: s.pdf.empreendimentoIdentificado,
        nomeArquivo: s.pdf.nomeArquivo,
      })
    );
  }
  return decisoes;
}

function resumirDecisaoAgente(d: AcaoAgente): string {
  switch (d.tipo) {
    case "alerta":
      return d.resumo;
    case "aplicar_vendido":
    case "aplicar_reserva":
    case "aplicar_liberacao":
      return `lote ${d.chave}${d.empreendimento ? ` (${d.empreendimento})` : ""}`;
    case "atualizar_bolinhas":
      return `empreendimento ${d.empreendimento}`;
    case "revisao":
      return `motivo ${d.motivo}`;
    case "desfazer_marcacao":
      return "marcação desfeita pela mensagem apagada";
    default:
      return "";
  }
}

/**
 * Roda a camada de decisão sobre as saídas de uma mensagem ao
 * vivo e LOGA as decisões (o registro do que o agente decidiu;
 * a aplicação é do pipeline). Busca o status do lote no cadastro
 * quando a marcação tem empreendimento (é o que alimenta o
 * alerta de divergência). NUNCA lança: qualquer falha vira log
 * e o fluxo do webhook segue intacto.
 */
export async function registrarDecisoesAgenteAoVivo(
  s: SaidasPipelineAgente
): Promise<AcaoAgente[]> {
  try {
    if (!grupoLiberadoParaAgente(s.selecao, s.grupoJid)) return [];
    let status = s.statusLoteCadastro ?? null;
    if (status == null && s.marcacao?.empreendimento) {
      try {
        const supabase = clienteServicoSupabase();
        if (supabase) {
          const { data } = await lerEmpreendimentosCopia(supabase);
          if (Array.isArray(data)) {
            const av = avaliarLoteNoCadastro(
              data as Array<{ data: any }>,
              s.marcacao.empreendimento,
              s.marcacao.quadra,
              s.marcacao.lote
            );
            if (av.encontrado && av.status) status = av.status;
          }
        }
      } catch {
        /* cadastro indisponível: decide sem o status do lote */
      }
    }
    const decisoes = montarDecisoesAgenteAoVivo({
      ...s,
      statusLoteCadastro: status,
    });
    for (const d of decisoes) {
      if (d.tipo === "ignorar") continue;
      console.log(
        `[Monitoramento][Agente] decisão ${d.tipo} — grupo ${s.grupoJid}, mensagem ${s.mensagemId}: ${resumirDecisaoAgente(d)}`
      );
    }
    return decisoes;
  } catch (e: any) {
    console.error(
      "[Monitoramento][Agente] falha na camada de decisão (o webhook segue normal):",
      e?.message || e
    );
    return [];
  }
}

// ── Persistência nas tabelas mon_* (rodada 23/12/2026) ─────
// A classificação NÃO vive mais só no `resultado` de
// mon_mensagens: ao classificar, o pipeline deriva e grava
// mon_marcacoes / mon_alertas / mon_mapas_versoes /
// mon_historico pela ponte única de
// server/monitoramentoPersistencia.ts (ids determinísticos —
// replay do webhook não duplica). Fire-and-forget com catch,
// igual ao gancho do Agente: falha aqui NUNCA quebra o webhook;
// o erro vai pro diagnóstico de persistência.
async function persistirDerivacaoDaMensagem(params: {
  linha: LinhaMensagemMon;
  marcacoesDoLote?: MarcacaoDoLoteMon[];
  statusLoteCadastro?: string | null;
  prazoReservaHoras?: number;
}): Promise<void> {
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const derivacao = derivarRegistrosMonitoramento(params.linha, userId, {
      marcacoesDoLote: params.marcacoesDoLote,
      statusLoteCadastro: params.statusLoteCadastro ?? null,
      prazoReservaHoras: params.prazoReservaHoras,
      origemHistorico: "motor",
    });
    if (
      !derivacao.marcacoes.length &&
      !derivacao.alertas.length &&
      !derivacao.mapas.length
    ) {
      return;
    }
    const r = await gravarDerivacaoMonitoramento(supabase, derivacao);
    for (const e of r.erros) registrarFalhaPersistencia("mon_tabelas", e);
  } catch (e) {
    registrarFalhaPersistencia("mon_tabelas", e);
  }
}

/** Todos os lotes que a mensagem marcou + os que não existem no mapa. */
function lotesDoResultado(
  proc: ReturnType<typeof processarMensagens>,
  mensagemId: string
): Record<string, unknown> {
  const lotes = proc.marcacoes
    .filter((x) => x.mensagemId === mensagemId)
    .map((x) => x.chave);
  const fora = proc.revisao.find(
    (x) => x.mensagemId === mensagemId && x.motivo === "lote_inexistente"
  )?.candidatos;
  return { lotes, ...(fora?.length ? { lotesInexistentes: fora } : {}) };
}

/** Status do lote no cadastro-mãe pra uma marcação (alimenta o
 *  alerta de divergência da derivação — o mesmo caminho que o
 *  gancho do Agente usa). Best-effort: sem cadastro, decide sem. */
async function statusLoteCadastroDaMarcacao(marcacao: {
  empreendimento?: string;
  quadra: string;
  lote: string;
}): Promise<string | null> {
  if (!marcacao.empreendimento) return null;
  try {
    const supabase = clienteServicoSupabase();
    if (!supabase) return null;
    const { data } = await lerEmpreendimentosCopia(supabase);
    if (!Array.isArray(data)) return null;
    const av = avaliarLoteNoCadastro(
      data as Array<{ data: any }>,
      marcacao.empreendimento,
      marcacao.quadra,
      marcacao.lote
    );
    return av.encontrado && av.status ? av.status : null;
  } catch {
    return null;
  }
}

/** Descida automática (rodada do mecanismo, 23/12/2026): a
 *  marcação derivada desce pra bolinha do cadastro-mãe
 *  (disponivel → reservado; conflito vira alerta, nunca
 *  sobrescreve). Nunca lança — erro vai pro diagnóstico. */
async function aplicarDescidaMon(linhaId: string): Promise<void> {
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const r = await comNovaTentativa(() =>
      aplicarDescidaDaMensagem(supabase, userId, linhaId)
    );
    for (const e of r.erros) registrarFalhaPersistencia("descida", e);
    await tirarReservaDoOutro(supabase, userId, linhaId).catch((e) => registrarFalhaPersistencia("mapa_reservas", e));
  } catch (e) {
    registrarFalhaPersistencia("descida", e);
  }
}

async function liberarMon(
  pedidos: Parameters<typeof liberarMarcacoes>[2],
  mensagemId: string
): Promise<void> {
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const r = await liberarMarcacoes(supabase, userId, pedidos, mensagemId);
    for (const e of r.erros) registrarFalhaPersistencia("descida", e);
  } catch (e) {
    registrarFalhaPersistencia("descida", e);
  }
}

/** Desfaz a descida das marcações órfãs da mensagem (apagada ou
 *  reclassificada): a bolinha volta a disponivel quando nenhuma
 *  outra marcação ativa segura o lote. Nunca lança. */
async function desfazerDescidaMon(linhaId: string): Promise<void> {
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const r = await comNovaTentativa(() =>
      desfazerDescidaDaMensagem(supabase, userId, linhaId)
    );
    for (const e of r.erros) registrarFalhaPersistencia("descida", e);
  } catch (e) {
    registrarFalhaPersistencia("descida", e);
  }
}

/** Leitura de mapa no servidor (rodada do mecanismo): baixa o
 *  PDF da versão pendente, lê as bolinhas e reconcilia as
 *  marcações pelo ciclo de vida da reserva. Nunca lança; a
 *  falha fica registrada na própria versão (erroLeitura). */
async function processarMapaMon(
  linhaId: string,
  prazoReservaHoras?: number
): Promise<void> {
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const aj = await lerAjustesMonitor();
    if (!aj.bolinhasPdf || aj.grupos[linhaId.split(":")[0]]?.pdf === false) return;
    const r = await processarMapaVersaoServidor(supabase, userId, linhaId, {
      prazoReservaHoras,
      ignorarTabelaPreco: aj.ignorarTabelaPreco,
      vendidoNuncaVolta: aj.vendidoNuncaVolta,
    });
    // PDF que ficou no WhatsApp espera a atualização dele: não é falha.
    if (!r.ok && r.motivo && !/não foi salvo no storage/.test(r.motivo)) {
      registrarFalhaPersistencia("leitura_mapa", r.motivo);
    }
  } catch (e) {
    registrarFalhaPersistencia("leitura_mapa", e);
  }
}

let proximaTarefa = 0, proximaLimpeza = 0;
/** Serviço de casa do Monitoramento, no máximo uma vez por minuto: roda
 *  junto com as mensagens que chegam (o servidor não tem relógio
 *  próprio). Nunca lança. */
async function tarefasDoMonitoramento(prazoReservaHoras?: number): Promise<void> {
  if (Date.now() < proximaTarefa) return;
  proximaTarefa = Date.now() + 60_000;
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const aj = await lerAjustesMonitor();
    const mapa = aj.bolinhasPdf
      ? await lerMapaPendente(supabase, userId, { prazoReservaHoras, ignorarTabelaPreco: aj.ignorarTabelaPreco, vendidoNuncaVolta: aj.vendidoNuncaVolta }, Object.keys(aj.grupos).filter((g) => !aj.grupos[g].pdf))
      : null;
    if (mapa && !mapa.ok && mapa.motivo) {
      registrarFalhaPersistencia("leitura_mapa", mapa.motivo);
    }
    // Só com a fila de PDF vazia: o vencimento consulta o último mapa.
    if (!mapa) {
      const v = await vencerReservas(supabase, userId, { prazoHoras: prazoReservaHoras });
      for (const e of v.erros) registrarFalhaPersistencia("vencimento", e);
    }
    // Ficam 2 PDFs por empreendimento: o último lido e o anterior.
    if (Date.now() >= proximaLimpeza) {
      proximaLimpeza = Date.now() + 10 * 60_000;
      const l = await limparPdfsVelhos(supabase, userId, process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO);
      for (const e of l.erros) registrarFalhaPersistencia("limpeza_pdf", e);
    }
  } catch (e) {
    registrarFalhaPersistencia("tarefas", e);
  }
}

/** Sincroniza as tabelas a partir da linha gravada (apagada,
 *  editada, status do PDF): relê o `resultado` atual e deriva.
 *  Depois da sincronização, o mecanismo acompanha o estado
 *  final: marcação órfã (apagada/editada) tem a descida desfeita;
 *  marcação viva (re)aplica a descida; documento de mapa entra
 *  na leitura do servidor. */
async function sincronizarMensagemMon(linhaId: string): Promise<void> {
  try {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return;
    const r = await sincronizarMensagemNasTabelas(supabase, userId, linhaId, {
      origemHistorico: "motor",
    }).catch(() => null);
    if (r) {
      for (const e of r.erros) registrarFalhaPersistencia("mon_tabelas", e);
    }
    // MECANISMO (23/12/2026): com as tabelas no estado final, a
    // bolinha acompanha — desfaz o que ficou órfão e aplica o
    // que está vivo.
    await desfazerDescidaMon(linhaId);
    const { data: linhaAtual } = await supabase
      .from("mon_mensagens")
      .select("resultado")
      .eq("user_id", userId)
      .eq("id", linhaId)
      .maybeSingle();
    const tipoResultado = (linhaAtual?.resultado as any)?.tipo;
    if (tipoResultado === "venda" || tipoResultado === "marcacao") {
      await aplicarDescidaMon(linhaId);
    } else if (tipoResultado === "documento_mapa") {
      // Sem prazo injetado aqui: o leitor usa o expira_em que a
      // derivação já gravou em cada reserva (relógio único); o
      // fallback de 24h só cobre linha sem expira_em.
      void processarMapaMon(linhaId);
    }
  } catch (e) {
    registrarFalhaPersistencia("mon_tabelas", e);
  }
}

// ── Router ──────────────────────────────────────────────────
export function createMonitoramentoRouter(getUser?: ResolvedorUsuarioMon) {
  const router = Router();
  // Postagens da reserva no grupo EM ANDAMENTO neste processo
  // (chave da postagem + grupo): a segunda camada da idempotência
  // da rota reservar-grupo — duas chamadas simultâneas da mesma
  // reserva leem o mesmo registro na config, mas aqui dentro só
  // uma delas envia (bug da mensagem duplicada, 29/12/2026).
  const postagensReservaEmAndamento = new Set<string>();

  function exigirAdmin(req: any, res: any): UsuarioResolvidoMon | null {
    if (!getUser) {
      res.status(503).json({
        error: "Autenticação não ligada neste servidor para as rotas de conexão.",
      });
      return null;
    }
    const u = getUser(req);
    if (!u) {
      res.status(401).json({ error: "Não autenticado." });
      return null;
    }
    if (!u.isAdmin) {
      res.status(403).json({ error: "Somente o administrador acessa a conexão do Monitoramento." });
      return null;
    }
    return u;
  }

  router.get("/monitoramento/status", async (_req: any, res: any) => {
    const webhookConfigurado = !!process.env.MONITORAMENTO_WEBHOOK_SECRET;
    const evolutionConfigurada = !!process.env.EVOLUTION_API_URL;
    const selecao = await lerSelecaoGrupos().catch(() => null);
    const donoResolvido = await resolverUsuarioDonoMonitoramento().catch(
      () => null
    );
    const conexaoInfo = await lerConexaoInfoSalva().catch(
      () => ({}) as ConexaoInfoSalva
    );
    res.json({
      ok: true,
      conectado: false,
      estado: evolutionConfigurada ? "evolution_configurada" : "aguardando_conexao",
      mensagem: evolutionConfigurada
        ? "Evolution configurada; aguardando a escolha dos grupos para ligar a leitura."
        : "Aguardando conexão: a Evolution API ainda não foi instalada/configurada.",
      webhookConfigurado,
      evolutionConfigurada,
      persistenciaConfigurada: !!process.env.MONITORAMENTO_USER_ID,
      // Diagnóstico da gravação nas tabelas mon_* (rodada
      // gravação+histórico): o env cru pode estar presente mas
      // NÃO ser um UUID — quem manda é o dono resolvido.
      donoMonitoramento: {
        envPresente: !!process.env.MONITORAMENTO_USER_ID,
        envUuidValido: UUID_MONITORAMENTO_RE.test(
          (process.env.MONITORAMENTO_USER_ID || "").trim()
        ),
        resolvido: !!donoResolvido,
      },
      mensagensPersistidasBanco: totalPersistidasBanco,
      falhasPersistenciaBanco: totalFalhasPersistencia,
      ultimoErroPersistenciaBanco: ultimoErroPersistencia,
      selecaoGruposConfigurada: selecao ? selecao.configurada : false,
      gruposSelecionados: selecao ? selecao.jids.size : 0,
      // Indicador (23/12/2026): qual número está pareado e quando
      // a conexão foi vista aberta pela última vez (null = ainda
      // sem registro — o carimbo conta da 1ª conexão após a rodada).
      numeroPareado: conexaoInfo.numero || null,
      ultimaConexaoEm: conexaoInfo.ultimaConexaoEm || null,
      mensagensRecebidas: totalRecebidas,
      mensagensClientesRecebidas: totalClientesRecebidas,
      mensagensIgnoradasDuplicadas: totalIgnoradasDuplicadas,
      eventosNaoUsados,
      mensagensIgnoradasGrupoNaoSelecionado: totalIgnoradasGrupoNaoSelecionado,
      mensagensRegistradasAbaWhatsapp: totalRegistradasAbaWhatsapp,
      gruposComMensagens: gruposEstado.size,
      geradoEm: new Date().toISOString(),
    });
  });

  // ── Conexão do WhatsApp (só admin) ────────────────────────
  router.get("/monitoramento/conexao", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const estado = await estadoConexaoEvolution();
    const aguarde = estado.conectado ? 0 : await faltaParaReconectar();
    res.json({ ok: true, ...estado, ...(aguarde ? { aguarde } : {}), geradoEm: new Date().toISOString() });
  });

  // Depois de desconectar, 1 minuto até o próximo QR (26/12/2026).
  const CHAVE_DESCONECTOU = "monitoramentoDesconectouEm";
  let desconectouMemoria = "";
  async function faltaParaReconectar(): Promise<number> {
    const salvo = (await lerConfigCompartilhada().catch(() => null))?.[CHAVE_DESCONECTOU];
    const em = Math.max(Date.parse(String(salvo || "")) || 0, Date.parse(desconectouMemoria) || 0);
    return Math.max(0, Math.min(60, Math.ceil((em + 60_000 - Date.now()) / 1000)));
  }
  /** Pede o histórico completo ao WhatsApp. Só vale na leitura do QR,
   *  por isso é ligado antes dele; as outras opções ficam como estão. */
  async function ligarHistoricoCompleto(): Promise<boolean> {
    const base = evolutionBase();
    if (!base) return false;
    const inst = encodeURIComponent(base.instancia);
    try {
      const a = await evolutionFetch(`/settings/find/${inst}`);
      if (!a.ok) return false;
      const s = a.json?.settings || a.json || {};
      if (s.syncFullHistory === true) return true;
      const r = await evolutionPost(`/settings/set/${inst}`, {
        rejectCall: s.rejectCall === true,
        ...(s.msgCall ? { msgCall: s.msgCall } : {}),
        groupsIgnore: s.groupsIgnore === true,
        alwaysOnline: s.alwaysOnline === true,
        readMessages: s.readMessages === true,
        readStatus: s.readStatus === true,
        ...(s.wavoipToken ? { wavoipToken: s.wavoipToken } : {}),
        syncFullHistory: true,
      }, 10_000);
      return r.ok;
    } catch {
      return false;
    }
  }

  router.post("/monitoramento/conexao/qr", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const base = evolutionBase();
    if (!base) {
      return res.status(503).json({
        error:
          "Evolution não configurada no servidor: faltam EVOLUTION_API_URL e EVOLUTION_API_KEY.",
      });
    }
    const estado = await estadoConexaoEvolution();
    if (!estado.acessivel) {
      return res.status(502).json({
        error: estado.mensagem,
        detalhe: estado.erro,
      });
    }
    if (estado.conectado) {
      return res.json({ ok: true, conectado: true, numero: estado.numero });
    }
    const aguarde = await faltaParaReconectar();
    if (aguarde) {
      return res.status(429).json({ aguarde, error: `Aguarde ${aguarde} segundos para conectar de novo.` });
    }
    await ligarHistoricoCompleto();
    try {
      const r = await evolutionFetch(
        `/instance/connect/${encodeURIComponent(base.instancia)}`
      );
      const base64: string | undefined =
        r.json?.base64 || r.json?.qrcode?.base64 || undefined;
      const pairingCode: string | undefined =
        r.json?.pairingCode || r.json?.qrcode?.pairingCode || undefined;
      const code: string | undefined = r.json?.code || r.json?.qrcode?.code || undefined;
      if (!r.ok || (!base64 && !pairingCode)) {
        return res.status(502).json({
          error: `A Evolution não devolveu um QR Code (HTTP ${r.status}). Tente de novo em alguns segundos.`,
        });
      }
      return res.json({
        ok: true,
        conectado: false,
        ...(base64 ? { base64 } : {}),
        ...(pairingCode ? { pairingCode } : {}),
        ...(code ? { code } : {}),
        geradoEm: new Date().toISOString(),
      });
    } catch (e: any) {
      return res.status(502).json({
        error: "Não foi possível falar com a Evolution para gerar o QR Code.",
        detalhe: descreverFalhaEvolution(e),
      });
    }
  });

  // ── Grupos da conta + seleção (só admin) ──────────────────
  /** Lista de grupos OFFLINE (23/12/2026): quando a busca ao vivo
   *  na Evolution falha (sessão caída devolve 500), a tela de
   *  seleção NÃO pode ficar sem caixinhas — sem lista, ele não
   *  consegue salvar seleção nenhuma. A lista sai do cache de
   *  grupos do servidor (o mesmo da aba WhatsApp, chave
   *  monitoramentoWhatsappGruposCache), complementada pelos
   *  grupos que o Monitoramento já conhece (mon_grupos) e pelos
   *  grupos da seleção salva que não estejam em nenhuma das duas
   *  fontes (pra seleção salva nunca "sumir" da tela). Devolve os
   *  grupos no mesmo formato bruto da Evolution (id/subject/size)
   *  pra o mapeamento da rota ser um só. */
  async function gruposDoCacheOffline(
    selecao: SelecaoGrupos
  ): Promise<{ grupos: any[]; sincronizadoEm?: string } | null> {
    const mapa = new Map<string, { nome: string; participantes?: number }>();
    let sincronizadoEm: string | undefined;
    const cache = await lerCacheGruposWa().catch(() => null);
    if (cache) {
      sincronizadoEm = cache.atualizadoEm;
      for (const g of cache.grupos) {
        mapa.set(g.jid, {
          nome: g.nome,
          ...(typeof g.participantes === "number"
            ? { participantes: g.participantes }
            : {}),
        });
      }
    }
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (supabase && dono) {
      const { data } = await supabase
        .from("mon_grupos")
        .select("grupo_jid, nome")
        .eq("user_id", dono);
      for (const g of data || []) {
        const jid = typeof g?.grupo_jid === "string" ? g.grupo_jid : "";
        if (jid && jid.endsWith("@g.us") && !mapa.has(jid)) {
          mapa.set(jid, {
            nome: typeof g?.nome === "string" ? g.nome : "",
          });
        }
      }
    }
    for (const jid of selecao.jids) {
      if (!mapa.has(jid)) mapa.set(jid, { nome: "" });
    }
    if (!mapa.size) return null;
    return {
      grupos: [...mapa.entries()].map(([id, v]) => ({
        id,
        subject: v.nome,
        ...(typeof v.participantes === "number" ? { size: v.participantes } : {}),
      })),
      ...(sincronizadoEm ? { sincronizadoEm } : {}),
    };
  }

  router.get("/monitoramento/grupos", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const base = evolutionBase();
    if (!base) {
      return res.json({
        ok: true,
        configurada: false,
        acessivel: false,
        mensagem:
          "A Evolution do Monitoramento ainda não foi ligada a este sistema: faltam EVOLUTION_API_URL e EVOLUTION_API_KEY nas variáveis do servidor.",
        selecaoConfigurada: false,
        grupos: [],
        geradoEm: new Date().toISOString(),
      });
    }
    const selecao = await lerSelecaoGrupos();
    let gruposBrutos: any[] | null = null;
    let statusFalhaAoVivo: number | null = null;
    let erroRedeAoVivo: any = null;
    try {
      const r = await evolutionFetch(
        `/group/fetchAllGroups/${encodeURIComponent(base.instancia)}?getParticipants=false`
      );
      if (r.ok) {
        gruposBrutos = Array.isArray(r.json) ? r.json : r.json?.groups || [];
      } else {
        statusFalhaAoVivo = r.status;
      }
    } catch (e: any) {
      erroRedeAoVivo = e;
    }
    // FALLBACK OFFLINE (23/12/2026): a busca ao vivo falhou → a
    // lista vem do cache do servidor, com a seleção salva aplicada
    // por cima. Marcar e salvar funcionam desconectado; a tela
    // avisa que é a lista da última sincronização (fonte/sincronizadoEm).
    let fonte: "ao_vivo" | "cache" = "ao_vivo";
    let sincronizadoEm: string | undefined;
    if (!gruposBrutos) {
      const offline = await gruposDoCacheOffline(selecao).catch(() => null);
      if (offline && offline.grupos.length) {
        gruposBrutos = offline.grupos;
        fonte = "cache";
        sincronizadoEm = offline.sincronizadoEm;
      }
    }
    if (!gruposBrutos) {
      // Sem lista ao vivo E sem cache: os textos honestos por causa
      // (23/12/2026). Com a sessão do WhatsApp FECHADA, a Evolution
      // devolve HTTP 500 nesta rota — não é chave nem instância
      // (chave errada seria 401 e instância inexistente, 404).
      if (erroRedeAoVivo) {
        return res.json({
          ok: true,
          configurada: true,
          acessivel: false,
          mensagem:
            "O servidor do Monitoramento não respondeu no endereço configurado (EVOLUTION_API_URL) ao listar os grupos.",
          erro: descreverFalhaEvolution(erroRedeAoVivo),
          selecaoConfigurada: selecao.configurada,
          grupos: [],
          geradoEm: new Date().toISOString(),
        });
      }
      let mensagem: string;
      if (statusFalhaAoVivo === 401) {
        mensagem =
          "A Evolution recusou a chave da API (HTTP 401) ao listar os grupos — confira a chave nas variáveis do servidor.";
      } else if (statusFalhaAoVivo === 404) {
        mensagem = `A Evolution não encontrou a instância "${base.instancia}" (HTTP 404) ao listar os grupos — confira o nome da instância nas variáveis do servidor.`;
      } else {
        const conexao = await estadoConexaoEvolution().catch(() => null);
        mensagem =
          conexao && conexao.configurada && conexao.acessivel && !conexao.conectado
            ? "WhatsApp desconectado — conecte de novo pra ver os grupos da conta"
            : `A Evolution respondeu HTTP ${statusFalhaAoVivo} ao listar os grupos. Tente de novo em alguns segundos.`;
      }
      return res.json({
        ok: true,
        configurada: true,
        acessivel: false,
        mensagem,
        selecaoConfigurada: selecao.configurada,
        grupos: [],
        geradoEm: new Date().toISOString(),
      });
    }
    const grupos = gruposBrutos
      .filter((g: any) => g && typeof g.id === "string" && g.id.endsWith("@g.us"))
      .map((g: any) => {
        // Sem assunto na Evolution: nome vem VAZIO e a tela exibe
        // "Grupo sem nome" + os dígitos finais do JID pra ele
        // identificar (ajuste 22/12/2026 — nada de etiqueta crua).
        const nome: string = g.subject || "";
        // SEM pré-marcação automática (23/12/2026): a sugestão por
        // nome da época do Paes (REALIZA ALENQUER / AGENDA &
        // CADASTROS marcados sozinhos) foi REMOVIDA — sem seleção
        // salva, nada vem marcado e nenhum empreendimento vem
        // preenchido. Marcado = só o que ELE salvou.
        return {
          jid: g.id,
          nome,
          participantes:
            typeof g.size === "number"
              ? g.size
              : Array.isArray(g.participants)
                ? g.participants.length
                : undefined,
          selecionado: selecao.configurada ? selecao.jids.has(g.id) : false,
          empreendimento: selecao.configurada
            ? selecao.vinculos[g.id] || ""
            : "",
        };
      })
      .sort((a: any, b: any) => {
        // Grupos sem nome vão pro FIM da lista (ajuste 22/12/2026).
        if (!a.nome && b.nome) return 1;
        if (a.nome && !b.nome) return -1;
        return a.nome.localeCompare(b.nome, "pt-BR");
      });
    return res.json({
      ok: true,
      configurada: true,
      acessivel: true,
      fonte,
      ...(sincronizadoEm ? { sincronizadoEm } : {}),
      selecaoConfigurada: selecao.configurada,
      selecaoSugerida: false,
      grupos,
      geradoEm: new Date().toISOString(),
    });
  });

  router.post("/monitoramento/grupos", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const itens = Array.isArray(req.body?.grupos) ? req.body.grupos : null;
    if (!itens) {
      return res.status(400).json({
        error: "Envie { grupos: [{ jid, empreendimento? }] } com os grupos selecionados.",
      });
    }
    const jids: string[] = [];
    const vinculos: Record<string, string> = {};
    for (const item of itens) {
      const jid = typeof item?.jid === "string" ? item.jid : "";
      if (!jid.endsWith("@g.us")) continue;
      if (!jids.includes(jid)) jids.push(jid);
      if (typeof item?.empreendimento === "string" && item.empreendimento) {
        vinculos[jid] = item.empreendimento;
      }
    }
    const empreendimentosConhecidos: string[] = Array.isArray(
      req.body?.empreendimentosConhecidos
    )
      ? req.body.empreendimentosConhecidos.filter(
          (x: unknown): x is string => typeof x === "string" && !!x
        )
      : (await lerSelecaoGrupos().catch(() => null))?.empreendimentosConhecidos || [];
    const nova: SelecaoGrupos = {
      configurada: true,
      jids: new Set(jids),
      vinculos,
      empreendimentosConhecidos,
    };
    selecaoMemoria = nova;
    selecaoCache = { valor: nova, expira: Date.now() + 30_000 };
    const persistido = await gravarChaveConfigCompartilhada(CHAVE_SELECAO_GRUPOS, {
      jids,
      vinculos,
      empreendimentosConhecidos,
      atualizadoEm: new Date().toISOString(),
    });
    // Best-effort: reflete a seleção em mon_grupos (migration 002),
    // com ativo liga/desliga pros grupos conhecidos (body.todos).
    let monGruposAtualizados = 0;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (supabase && userId) {
      const todos: string[] = Array.isArray(req.body?.todos)
        ? req.body.todos.filter(
            (x: unknown): x is string => typeof x === "string" && x.endsWith("@g.us")
          )
        : jids;
      for (const jid of todos) {
        try {
          const { error } = await supabase.from("mon_grupos").upsert(
            {
              id: jid,
              user_id: userId,
              grupo_jid: jid,
              nome: typeof req.body?.nomes?.[jid] === "string" ? req.body.nomes[jid] : null,
              empreendimento_nome: vinculos[jid] || null,
              ativo: jids.includes(jid),
            },
            { onConflict: "user_id,grupo_jid" }
          );
          if (!error) monGruposAtualizados++;
          else registrarFalhaPersistencia("mon_grupos.upsert", error);
        } catch (e) {
          /* best-effort: a fonte da verdade do filtro é a config */
          registrarFalhaPersistencia("mon_grupos.upsert", e);
        }
      }
    }
    return res.json({
      ok: true,
      persistido,
      totalSelecionados: jids.length,
      monGruposAtualizados,
      mensagem: persistido
        ? "Seleção salva: o Monitoramento lê somente os grupos marcados."
        : "Seleção aplicada neste servidor, mas NÃO foi salva no banco (persistência indisponível) — ela se perde se o servidor reiniciar.",
    });
  });

  // ── Fila de PDFs dos grupos (só admin) ────────────────────
  // A fila mora em mon_mensagens (tipo_midia = "documento", com
  // os metadados na coluna documento). Pendentes primeiro.
  router.get("/monitoramento/pdfs", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) {
      return res.json({
        ok: true,
        configurada: false,
        mensagem:
          "A fila de PDFs depende da persistência do Monitoramento (SUPABASE_SERVICE_ROLE_KEY + MONITORAMENTO_USER_ID), que não está completa neste servidor.",
        itens: [],
        geradoEm: new Date().toISOString(),
      });
    }
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select("id, grupo_jid, remetente_jid, remetente_nome, recebida_em, documento")
      .eq("user_id", userId)
      .eq("tipo_midia", "documento")
      .order("recebida_em", { ascending: false })
      .limit(200);
    if (error) {
      return res.json({
        ok: true,
        configurada: true,
        erro: `Não foi possível ler a fila no banco: ${error.message}`,
        itens: [],
        geradoEm: new Date().toISOString(),
      });
    }
    // Nome dos grupos (best-effort pela Evolution; sem ela, vai o JID).
    const nomesGrupos = new Map<string, string>();
    if (evolutionBase()) {
      try {
        const base = evolutionBase()!;
        const r = await evolutionFetch(
          `/group/fetchAllGroups/${encodeURIComponent(base.instancia)}?getParticipants=false`
        );
        const lista = Array.isArray(r.json) ? r.json : r.json?.groups || [];
        for (const g of lista) {
          if (g?.id && g?.subject) nomesGrupos.set(g.id, g.subject);
        }
      } catch {
        /* nome do grupo é complementar */
      }
    }
    const selecao = await lerSelecaoGrupos().catch(() => null);
    const aprendizado = await lerAprendizadoMapas().catch(
      () => aprendizadoMapasMemoria
    );
    const nomes = await nomesConhecidosMapas(selecao);
    const linhas = (data || []).filter(
      (row: any) => row?.documento && typeof row.documento === "object"
    );
    // IDENTIFICAÇÃO + REGRA DO MAIS NOVO na leitura (23/12/2026):
    // cobre a fila que já existia antes da identificação
    // automática. O que for identificado/substituído aqui é
    // GRAVADO de volta — a fila fica limpa de verdade, e da
    // próxima vez já vem pronto.
    const gravarDocFila = async (row: any) => {
      await supabase
        .from("mon_mensagens")
        .update({ documento: row.documento })
        .eq("user_id", userId)
        .eq("id", row.id);
    };
    for (const row of linhas) {
      const doc: any = row.documento;
      if (doc.empreendimento) continue;
      let achou: { empreendimento: string; por: string } | null = null;
      const assinatura = assinaturaNomeArquivoMapa(doc.nomeArquivo || "");
      if (assinatura && aprendizado.assinaturas[assinatura]) {
        achou = {
          empreendimento: aprendizado.assinaturas[assinatura],
          por: "aprendizado",
        };
      } else if (doc.nomeArquivo && nomes.length) {
        // TRAVA POR GRUPO (23/12/2026) em DOIS TEMPOS, igual à
        // identificação da chegada: (1) os empreendimentos DESTE
        // grupo primeiro — casamento único decide ("cumaru_mapa"
        // no Realiza = Chácara Cumaru), ambíguo no grupo não se
        // resolve fora dele; (2) nada no grupo → a busca geral de
        // sempre (mapa de empreendimento novo no grupo continua
        // se identificando e o grupo aprende).
        const doGrupoFila = await empreendimentosDoGrupo(row.grupo_jid).catch(
          () => [] as string[]
        );
        const restritosFila = doGrupoFila.length
          ? restringirAosDoGrupo(nomes, doGrupoFila)
          : null;
        let ambiguoNoGrupo = false;
        if (restritosFila?.length) {
          const noGrupo = identificarEmpreendimentoNoNomeArquivo(
            doc.nomeArquivo,
            restritosFila
          );
          if (noGrupo && "nome" in noGrupo) {
            achou = { empreendimento: noGrupo.nome, por: "nome" };
          } else if (noGrupo && "ambiguo" in noGrupo) {
            ambiguoNoGrupo = true;
          }
        }
        if (!achou && !ambiguoNoGrupo) {
          const r = identificarEmpreendimentoNoNomeArquivo(
            doc.nomeArquivo,
            nomes
          );
          if (r && "nome" in r) achou = { empreendimento: r.nome, por: "nome" };
        }
      }
      if (!achou) {
        const v = selecao?.vinculos?.[row.grupo_jid];
        if (v && v !== VINCULO_MULTI) {
          achou = { empreendimento: v, por: "vinculo" };
        }
      }
      if (achou) {
        doc.empreendimento = achou.empreendimento;
        doc.identificadoPor = achou.por;
        registrarEmpreendimentoDoGrupo(row.grupo_jid, achou.empreendimento);
        await gravarDocFila(row).catch(() => {});
      }
    }
    // O mapa ATUAL de cada empreendimento = o mais novo postado
    // (entre os que não foram substituídos). Pendente que não é o
    // atual → substituído, gravado.
    const atualPorEmp = new Map<string, any>();
    for (const row of linhas) {
      const doc: any = row.documento;
      if (!doc.empreendimento || doc.status === "substituido") continue;
      const chave = normalizarTexto(doc.empreendimento);
      const atual = atualPorEmp.get(chave);
      if (!atual || String(row.recebida_em) > String(atual.recebida_em)) {
        atualPorEmp.set(chave, row);
      }
    }
    for (const row of linhas) {
      const doc: any = row.documento;
      if (!doc.empreendimento || doc.status !== "pendente") continue;
      const atual = atualPorEmp.get(normalizarTexto(doc.empreendimento));
      if (atual && atual.id !== row.id) {
        doc.status = "substituido";
        doc.substituidoEm = new Date().toISOString();
        doc.substituidoPor = atual.documento?.nomeArquivo || "";
        await gravarDocFila(row).catch(() => {});
      }
    }
    const pesoStatus = (s: string) =>
      s === "pendente" ? 0 : s === "processado" ? 1 : 2;
    const itens = linhas
      .map((row: any) => {
        const doc = row.documento as any;
        const atual = doc.empreendimento
          ? atualPorEmp.get(normalizarTexto(doc.empreendimento))
          : undefined;
        return {
          id: row.id as string,
          grupoJid: row.grupo_jid as string,
          grupoNome: nomesGrupos.get(row.grupo_jid) || undefined,
          empreendimento:
            doc.empreendimento ||
            selecao?.vinculos?.[row.grupo_jid] ||
            undefined,
          identificadoPor: doc.identificadoPor || undefined,
          remetenteNome: row.remetente_nome || undefined,
          remetenteNumero: row.remetente_jid
            ? String(row.remetente_jid).split("@")[0]
            : undefined,
          nomeArquivo: doc.nomeArquivo || "documento.pdf",
          recebidaEm: row.recebida_em as string,
          status:
            doc.status === "processado"
              ? "processado"
              : doc.status === "substituido"
                ? "substituido"
                : "pendente",
          atual: !!atual && atual.id === row.id,
          substituidoPor: doc.substituidoPor || undefined,
          processadoEm: doc.processadoEm || undefined,
          arquivoSalvo: !!doc.arquivoSalvo,
          erroDownload: doc.erroDownload || undefined,
        };
      })
      .sort((a: any, b: any) => {
        // Pendentes primeiro, substituídos por último; dentro de
        // cada grupo, mais novos antes.
        if (a.status !== b.status) {
          return pesoStatus(a.status) - pesoStatus(b.status);
        }
        return a.recebidaEm < b.recebidaEm ? 1 : -1;
      });
    return res.json({
      ok: true,
      configurada: true,
      itens,
      empreendimentosConhecidos: nomes,
      geradoEm: new Date().toISOString(),
    });
  });

  // ── Identificar o mapa manualmente (só admin, 23/12/2026) ──
  // A fila pergunta UMA vez pros mapas não identificados; a
  // resposta grava o empreendimento no item, APRENDE a assinatura
  // do nome do arquivo e — pro grupo sem vínculo (e não-MULTI) —
  // grava o vínculo do grupo na seleção. Depois aplica a regra
  // do mapa mais novo pro empreendimento.
  router.post("/monitoramento/pdfs/:id/identificar", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    let empreendimento =
      typeof req.body?.empreendimento === "string"
        ? req.body.empreendimento.trim()
        : "";
    if (!empreendimento) {
      return res.status(400).json({ error: "Escolha o empreendimento do mapa." });
    }
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) {
      return res.status(503).json({ error: "Persistência do Monitoramento não configurada." });
    }
    const linhasEmp = await linhasComPontos(supabase).catch(() => []);
    const escolhido = linhasEmp.find((l) => l.id === empreendimento);
    if (escolhido) empreendimento = nomeDaMarcacao(escolhido, linhasEmp);
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select("id, grupo_jid, mensagem_id, recebida_em, documento")
      .eq("user_id", userId)
      .eq("id", req.params.id)
      .maybeSingle();
    if (error || !data) {
      return res.status(404).json({ error: "PDF não encontrado na fila." });
    }
    const docAtual: any = (data as any).documento || {};
    const novoDoc = {
      ...docAtual,
      empreendimento,
      identificadoPor: "manual",
    };
    const { error: erroUpdate } = await supabase
      .from("mon_mensagens")
      .update({ documento: novoDoc })
      .eq("user_id", userId)
      .eq("id", req.params.id);
    if (erroUpdate) {
      return res.status(502).json({ error: `Não foi possível gravar a identificação: ${erroUpdate.message}` });
    }
    // APRENDE: assinatura do nome do arquivo…
    const assinatura = assinaturaNomeArquivoMapa(docAtual.nomeArquivo || "");
    if (assinatura) {
      await aprenderAssinaturaMapa(assinatura, empreendimento);
    }
    // …e o grupo ganha o empreendimento no conjunto conhecido
    // (trava por grupo — vale também pra grupo MULTI, onde o
    // vínculo único não é gravado).
    registrarEmpreendimentoDoGrupo((data as any).grupo_jid, empreendimento);
    // …e o vínculo do grupo, se ele ainda não tem nenhum (grupo
    // MULTI mantém o vínculo — lá cada mapa se identifica sozinho).
    const selecao = await lerSelecaoGrupos(true).catch(() => null);
    if (selecao?.configurada && !selecao.vinculos[(data as any).grupo_jid]) {
      const vinculos = {
        ...selecao.vinculos,
        [(data as any).grupo_jid]: empreendimento,
      };
      await gravarChaveConfigCompartilhada(CHAVE_SELECAO_GRUPOS, {
        jids: [...selecao.jids],
        vinculos,
        empreendimentosConhecidos: selecao.empreendimentosConhecidos,
        atualizadoEm: new Date().toISOString(),
      }).catch(() => false);
      selecaoCache = null;
    }
    // Regra do mais novo pro empreendimento recém-identificado.
    const regraIdent = await aplicarRegraMapaMaisNovo({
      empreendimento,
      grupoJid: (data as any).grupo_jid,
      mensagemId: (data as any).mensagem_id,
      recebidaEm: new Date((data as any).recebida_em),
      nomeArquivo: docAtual.nomeArquivo || "documento.pdf",
    }).catch(() => null);
    // Tabelas mon_* (23/12/2026): a versão ganha o
    // empreendimento recém-identificado em mon_mapas_versoes, e
    // as versões que a regra substituiu acompanham o status.
    void sincronizarMensagemMon(req.params.id);
    for (const idAfetado of regraIdent?.atualizados || []) {
      if (idAfetado !== req.params.id) {
        void sincronizarMensagemMon(idAfetado);
      }
    }
    return res.json({
      ok: true,
      empreendimento,
      mensagem:
        "Mapa identificado — os próximos com o mesmo padrão de nome são reconhecidos sozinhos.",
    });
  });

  // ── Importar mapa manualmente (só admin, 01/01/2027) ──────
  // A porta manual da fila de mapas, pedida por ele: no Mapa por
  // corretor, o chip do "Último PDF" abre a folha de importar —
  // ele escolhe o arquivo (o mesmo PDF que iria pro grupo;
  // imagem é convertida em PDF no aparelho antes de enviar) e o
  // HORÁRIO em que o mapa foi salvo. Daqui pra frente é a
  // tubulação de sempre, sem atalho: o arquivo sobe pro mesmo
  // bucket dos mapas de grupo, a linha entra em mon_mensagens
  // com recebida_em = horário informado (é ele que ordena as
  // versões), a regra do mapa mais novo decide se ele vale —
  // mapa importado com horário mais antigo NÃO passa por cima
  // de um mais novo — e o leitor do servidor lê e aplica na
  // hora, com o resumo de volta pra folha. O fluxo automático
  // dos grupos não muda em nada.
  router.post("/monitoramento/importar-mapa", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const empreendimentoId = typeof req.body?.empreendimentoId === "string" ? req.body.empreendimentoId : "";
    const nomeOriginal = typeof req.body?.nomeArquivo === "string" ? req.body.nomeArquivo : "";
    const base64 = typeof req.body?.conteudoBase64 === "string" ? req.body.conteudoBase64.replace(/^data:[^;]+;base64,/, "") : "";
    if (!empreendimentoId) return res.status(400).json({ error: "Escolha o empreendimento do mapa." });
    if (!base64) return res.status(400).json({ error: "Escolha o arquivo do mapa." });
    const agora = new Date();
    const vh = validarHorarioImportacao(req.body?.horario, agora);
    if (!vh.ok) return res.status(400).json({ error: vh.erro });
    const bytes = Buffer.from(base64, "base64");
    if (!bytes.length) return res.status(400).json({ error: "O arquivo chegou vazio — tente de novo." });
    if (bytes.length > 30 * 1024 * 1024) return res.status(400).json({ error: "Arquivo grande demais (o limite é 30 MB)." });
    try {
      validarBytesPdf(bytes);
    } catch {
      return res.status(400).json({ error: "O arquivo não é um PDF válido — envie o PDF do mapa, o mesmo que vai pro grupo." });
    }
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) {
      return res.status(503).json({ error: "Persistência do Monitoramento não configurada." });
    }
    const linhasEmp = await linhasComPontos(supabase).catch(() => [] as Array<{ id: string; data: any }>);
    const escolhido = linhasEmp.find((l) => l.id === empreendimentoId);
    if (!escolhido) return res.status(404).json({ error: "Não achei esse empreendimento no cadastro." });
    const empreendimento = nomeDaMarcacao(escolhido, linhasEmp);
    const bucket = process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO;
    const nomeArquivo = nomeLimpoDoArquivoImportado(nomeOriginal || "mapa.pdf");
    const mensagemId = montarIdImportacao(agora.getTime(), Math.random());
    const storagePath = `${GRUPO_IMPORTACAO_MANUAL}/${mensagemId}/${nomeArquivo}`;
    const { error: erroUpload } = await supabase.storage.from(bucket).upload(storagePath, bytes, {
      contentType: "application/pdf",
      upsert: true,
    });
    if (erroUpload) {
      return res.status(502).json({ error: `Não consegui guardar o arquivo: ${erroUpload.message}` });
    }
    const documento = montarDocumentoImportacaoManual({ nomeArquivo, bucket, storagePath, empreendimento });
    const linhaId = `${GRUPO_IMPORTACAO_MANUAL}:${mensagemId}`;
    const persistida = await persistirMensagemBruta({
      id: linhaId,
      grupoJid: GRUPO_IMPORTACAO_MANUAL,
      mensagemId,
      remetenteNome: "Importação manual",
      texto: "",
      tipoMidia: "documento",
      recebidaEm: vh.horario,
      resultado: { tipo: "documento_mapa", origem: "manual" },
      documento,
    });
    if (!persistida) {
      return res.status(502).json({ error: "Não consegui gravar o mapa na fila — nada foi aplicado." });
    }
    // Regra do mapa mais novo com o horário INFORMADO: pendente
    // mais antigo do mesmo empreendimento sai da fila; se já
    // existe um mapa mais novo, quem nasce substituído é ESTE.
    const regra = await aplicarRegraMapaMaisNovo({
      empreendimento,
      grupoJid: GRUPO_IMPORTACAO_MANUAL,
      mensagemId,
      recebidaEm: vh.horario,
      nomeArquivo,
      supabaseCliente: supabase,
    }).catch(() => null);
    const horarioUsado = vh.horario.toISOString();
    const ajuste = vh.ajustado ? { horarioAjustado: true } : {};
    if (regra?.superado) {
      // A versão vigente (a mais nova não substituída) é a prova
      // que a folha mostra pra ele: o mapa dele não entrou.
      const { data: linhasVig } = await supabase
        .from("mon_mensagens")
        .select("recebida_em, documento")
        .eq("user_id", userId)
        .eq("tipo_midia", "documento")
        .order("recebida_em", { ascending: false })
        .limit(300);
      const alvo = normalizarTexto(empreendimento);
      const vig = (linhasVig || []).find(
        (l: any) => l?.documento && normalizarTexto(l.documento.empreendimento || "") === alvo && l.documento.status !== "substituido"
      ) as any;
      void sincronizarMensagemMon(linhaId);
      for (const idAfetado of regra.atualizados || []) {
        if (idAfetado !== linhaId) void sincronizarMensagemMon(idAfetado);
      }
      return res.json({
        ok: true,
        aplicado: false,
        motivo: "mapa_mais_novo",
        horarioUsado,
        ...ajuste,
        vigente: vig ? { em: vig.recebida_em, arquivo: vig.documento?.nomeArquivo || "" } : null,
      });
    }
    // Deriva a versão (mon_mapas_versoes) antes da leitura, como
    // na chegada pelo grupo, e lê NA HORA com os mesmos ajustes
    // do leitor automático (o backup pré-mapa é do próprio
    // leitor, igual ao dos mapas de grupo).
    await sincronizarMensagemNasTabelas(supabase, userId, linhaId, { origemHistorico: "motor" }).catch(() => null);
    const aj = await lerAjustesMonitor().catch(() => null);
    const prazo = await prazoReservaHorasDoPainel().catch(() => undefined);
    const r = await processarMapaVersaoServidor(supabase, userId, linhaId, {
      prazoReservaHoras: prazo,
      ignorarTabelaPreco: aj?.ignorarTabelaPreco,
      vendidoNuncaVolta: aj?.vendidoNuncaVolta,
    });
    void sincronizarMensagemMon(linhaId);
    for (const idAfetado of regra?.atualizados || []) {
      if (idAfetado !== linhaId) void sincronizarMensagemMon(idAfetado);
    }
    return res.json({
      ok: true,
      aplicado: r.ok,
      ...(r.ok ? {} : { motivo: "leitura_falhou", erroLeitura: r.motivo || "a leitura falhou" }),
      horarioUsado,
      ...ajuste,
      resumo: r,
    });
  });

  // ── IMPORTAR CONVERSA (função C do conjunto manual, 01/01/2027
  // — irmã da importar-mapa acima, na MESMA folha da tela) ─────
  // Ele exporta a conversa no WhatsApp (.zip com mídia ou o .txt
  // solto) e CONFIRMA de qual grupo é (o arquivo não declara o
  // grupo de forma confiável). O sistema lê a conversa INTEIRA e
  // processa SÓ o que ele ainda não tem (regra dele: "ignora o
  // que já tem") — dedupe mensagem a mensagem contra
  // mon_mensagens (horário + remetente + texto, com tolerância
  // de ±2 min), SEM corte seco na última conhecida: o histórico
  // antigo é justamente o que ele quer trazer. Cada mensagem
  // nova entra com o horário ORIGINAL do arquivo (nunca o da
  // importação — senão o relógio de 24h e a ordem dos mapas
  // quebram) e passa pelo MESMO funil do ao vivo (motor →
  // derivação → descida → mapa), com o selo de origem
  // "importacao" no resultado. As proteções de sempre valem:
  // vendido nunca volta, mapa mais novo manda — marcação antiga
  // em conflito cai em duplicidade/divergência na descida, nunca
  // reverte o cadastro. PDFs do export COM mídia casam pelo NOME
  // do arquivo com as linhas de documento e entram na fila de
  // mapas existente. Linha "Mensagem apagada": nunca vira
  // marcação; se casa com UMA mensagem conhecida, a marcação
  // dela é revertida pelo mesmo caminho do ao vivo; se casa com
  // mais de uma, NÃO desfaz no escuro — entra como Revisão
  // (motivo apagada_ambigua). É a reserva do automático: o caso
  // típico é o WhatsApp desconectado.
  router.post("/monitoramento/importar-conversa", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    try {
      const grupoJid =
        typeof req.body?.grupoJid === "string" ? req.body.grupoJid : "";
      const nomeArquivo =
        typeof req.body?.nomeArquivo === "string"
          ? req.body.nomeArquivo
          : "conversa";
      const base64 =
        typeof req.body?.arquivoBase64 === "string"
          ? req.body.arquivoBase64
          : "";
      if (!grupoJid || !base64) {
        return res.status(400).json({
          error: "faltou_arquivo_ou_grupo",
          mensagem:
            "Confirme o grupo e escolha o arquivo da conversa exportada.",
        });
      }
      const bytes = Buffer.from(base64, "base64");
      if (bytes.length > 30 * 1024 * 1024) {
        return res.status(413).json({
          error: "arquivo_muito_grande",
          mensagem:
            "O arquivo passou de 30 MB — exporta um período menor da conversa.",
        });
      }
      const selecao = await lerSelecaoGrupos().catch(() => null);
      if (!selecao?.configurada || !selecao.jids.has(grupoJid)) {
        return res.status(404).json({
          error: "grupo_nao_monitorado",
          mensagem:
            "Esse grupo não está na seleção monitorada — a importação é de um grupo que o Monitoramento acompanha.",
        });
      }
      const arquivo = lerArquivoExportacao(bytes, nomeArquivo);
      if (!arquivo) {
        return res.status(400).json({
          error: "arquivo_invalido",
          mensagem:
            "Não achei a conversa nesse arquivo. Exporta pelo WhatsApp (abrir a conversa → Exportar conversa) e manda o .zip ou o .txt.",
        });
      }
      const mensagens = analisarExportacaoWhatsApp(arquivo.textoChat);
      if (mensagens.length === 0) {
        return res.status(400).json({
          error: "conversa_vazia",
          mensagem:
            "O arquivo não tem mensagens no formato da exportação do WhatsApp.",
        });
      }
      if (mensagens.length > 20000) {
        return res.status(413).json({
          error: "conversa_muito_grande",
          mensagem:
            "A conversa passou de 20 mil mensagens — exporta um período menor.",
        });
      }

      const supabase = clienteServicoSupabase();
      const userId = await resolverUsuarioDonoMonitoramento().catch(
        () => null
      );
      if (!supabase || !userId) {
        return res.status(503).json({
          error: "persistencia_indisponivel",
          mensagem:
            "A persistência do Monitoramento não está configurada neste servidor.",
        });
      }
      const ajustes = await lerAjustesMonitor().catch(() => null);
      const lerMarcacoes = ajustes?.grupos[grupoJid]?.ler !== false;

      // TODAS as linhas já conhecidas deste grupo (a dedupe é
      // contra a conversa inteira, não contra uma janela).
      const conhecidas: LinhaConhecida[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase
          .from("mon_mensagens")
          .select(
            "id, mensagem_id, remetente_nome, remetente_jid, texto_original, tipo_midia, recebida_em, resultado"
          )
          .eq("user_id", userId)
          .eq("grupo_jid", grupoJid)
          .order("recebida_em", { ascending: true })
          .range(de, de + 999);
        if (error) throw new Error(error.message);
        const lote = (data || []) as unknown as LinhaConhecida[];
        conhecidas.push(...lote);
        if (lote.length < 1000) break;
      }
      const idsConhecidos = new Set(conhecidas.map((l) => l.mensagem_id));

      // Quem é ELE no arquivo: o corretor DONO do cadastro de
      // corretores (monitorCorretores, o de dono: true — nomes e
      // JIDs dele). É o equivalente honesto do fromMe do ao vivo:
      // marca as mensagens dele com deMim na linha gravada (a
      // reserva DELE vale como dele na Central).
      const cfgImp = await lerConfigCompartilhada().catch(() => null);
      const donoCorretor = normalizarCorretores(
        (cfgImp as any)?.monitorCorretores
      ).find((c) => c.dono);
      const nomesDele: string[] = donoCorretor
        ? [donoCorretor.nome, ...(donoCorretor.nomes || [])]
        : [];
      const jidsDele: string[] = donoCorretor?.jids || [];
      const ehDele = (msg: MensagemExportada): boolean => {
        const dig = (msg.remetenteJid || "").replace(/\D/g, "");
        if (
          dig &&
          jidsDele.some((j) => String(j).replace(/\D/g, "") === dig)
        ) {
          return true;
        }
        return nomesDele.some((n) =>
          remetentesBatem({ nome: msg.remetenteNome }, { nome: n })
        );
      };

      const resumo = {
        lidas: mensagens.length,
        jaExistiam: 0,
        novas: 0,
        marcacoes: 0,
        mapasEnfileirados: 0,
        apagadasRevertidas: 0,
        apagadasAmbiguas: 0,
        praRevisao: 0,
        falhas: 0,
      };
      const novas: MensagemExportada[] = [];
      const revertidas = new Set<string>();

      // ── Classificação: dedupe, apagadas e o que é novo ──────
      for (const msg of mensagens) {
        if (msg.apagada) {
          const idApag = montarIdMensagemImportada(
            msg.dataHora,
            msg.remetenteNome,
            "apagada"
          );
          if (idsConhecidos.has(idApag)) {
            resumo.jaExistiam++;
            continue;
          }
          const alvos = encontrarAlvosApagada(msg, conhecidas).filter(
            (a) => !revertidas.has(a.mensagem_id)
          );
          if (alvos.length === 1) {
            // REVERTE pelo mesmo caminho do ao vivo: o alvo ganha
            // o selo de apagada e a sincronização desfaz a
            // marcação/descida dele. O evento em si não vira
            // linha (igual ao ao vivo).
            const alvo = alvos[0];
            const eraMarcacao =
              alvo.resultado?.tipo === "venda" ||
              alvo.resultado?.tipo === "marcacao";
            const aplicada = await processarMensagemApagada({
              mensagemId: idApag,
              grupoJid,
              remetenteJid: msg.remetenteJid,
              remetenteNome: msg.remetenteNome,
              texto: "",
              tipoMidia: "apagada",
              dataHora: msg.dataHora,
              deMim: ehDele(msg),
              apagada: true,
              citadaId: alvo.mensagem_id,
            } as MensagemEvolution).catch(() => false);
            if (aplicada) {
              revertidas.add(alvo.mensagem_id);
              alvo.tipo_midia = "apagada";
              await sincronizarMensagemMon(alvo.id).catch(() => {});
              if (eraMarcacao) resumo.apagadasRevertidas++;
            } else {
              resumo.falhas++;
            }
          } else if (alvos.length > 1) {
            // AMBÍGUA (regra dele): não desfaz no escuro — a
            // linha apagada entra como REVISÃO.
            const resultadoAmb: Record<string, unknown> = {
              tipo: "revisao",
              motivo: "apagada_ambigua",
              origem: ORIGEM_IMPORTACAO_CONVERSA,
              apagada: true,
              candidatasApagada: alvos.length,
            };
            const persistida = await persistirMensagemBruta({
              id: `${grupoJid}:${idApag}`,
              grupoJid,
              mensagemId: idApag,
              remetenteJid: msg.remetenteJid || "",
              remetenteNome: msg.remetenteNome,
              texto: "",
              tipoMidia: "apagada",
              recebidaEm: msg.dataHora,
              deMim: ehDele(msg),
              resultado: resultadoAmb,
            });
            if (persistida) {
              idsConhecidos.add(idApag);
              resumo.apagadasAmbiguas++;
              resumo.praRevisao++;
              await persistirDerivacaoDaMensagem({
                linha: {
                  id: `${grupoJid}:${idApag}`,
                  grupo_jid: grupoJid,
                  mensagem_id: idApag,
                  remetente_jid: msg.remetenteJid || "",
                  remetente_nome: msg.remetenteNome,
                  texto_original: "",
                  tipo_midia: "apagada",
                  recebida_em: msg.dataHora.toISOString(),
                  resultado: resultadoAmb,
                },
              });
            } else {
              resumo.falhas++;
            }
          } else {
            // Apagada sem correspondente conhecido: só o registro
            // (a conversa fica completa; nunca vira marcação).
            const persistida = await persistirMensagemBruta({
              id: `${grupoJid}:${idApag}`,
              grupoJid,
              mensagemId: idApag,
              remetenteJid: msg.remetenteJid || "",
              remetenteNome: msg.remetenteNome,
              texto: "",
              tipoMidia: "apagada",
              recebidaEm: msg.dataHora,
              deMim: ehDele(msg),
              resultado: {
                tipo: "apagada",
                origem: ORIGEM_IMPORTACAO_CONVERSA,
              },
            });
            if (persistida) idsConhecidos.add(idApag);
          }
          continue;
        }
        const idImp = montarIdMensagemImportada(
          msg.dataHora,
          msg.remetenteNome,
          msg.texto
        );
        if (
          idsConhecidos.has(idImp) ||
          encontrarConhecida(msg, conhecidas)
        ) {
          resumo.jaExistiam++;
          continue;
        }
        novas.push(msg);
      }

      // ── O que é novo: mesmo funil do ao vivo ────────────────
      if (novas.length) {
        const grupo = estadoDoGrupo(grupoJid);
        const config = await configMotorDoPainel();
        const contexto = contextoDoGrupo(
          selecao,
          grupoJid,
          await nomesConhecidosMapas(selecao),
          await empreendimentosDoGrupo(grupoJid),
          await lerLotesPorEmpreendimentoCadastro().catch(
            () => lotesCadastroMemoria
          )
        );
        const prazo = await prazoReservaHorasDoPainel().catch(
          () => undefined
        );

        // PDFs do zip, casados pelo NOME do arquivo: sobem pra
        // fila de mapas ANTES da rodada — a linha já nasce com o
        // documento, como no ao vivo.
        const filasPorMsg = new Map<string, DocumentoFila>();
        for (const msg of novas) {
          if (msg.tipoMidia !== "documento" || !msg.nomeArquivo) continue;
          const bytesPdf = arquivo.pdfs.get(msg.nomeArquivo);
          if (!bytesPdf) continue;
          const idImp = montarIdMensagemImportada(
            msg.dataHora,
            msg.remetenteNome,
            msg.texto
          );
          const fila = await enfileirarPdfImportado({
            grupoJid,
            mensagemId: idImp,
            nomeArquivo: msg.nomeArquivo,
            bytes: bytesPdf,
          });
          filasPorMsg.set(idImp, fila);
          if (fila.arquivoSalvo) resumo.mapasEnfileirados++;
        }

        const entradas = novas.map((msg) => {
          const idImp = montarIdMensagemImportada(
            msg.dataHora,
            msg.remetenteNome,
            msg.texto
          );
          const entrada: MensagemEntrada = {
            id: idImp,
            grupoId: grupoJid,
            remetenteNome: msg.remetenteNome,
            remetenteJid: msg.remetenteJid || undefined,
            texto: msg.texto,
            dataHora: msg.dataHora,
          };
          if (!grupo.mensagens.some((m) => m.id === idImp)) {
            grupo.mensagens.push(entrada);
          }
          return { msg, entrada };
        });

        // UMA rodada cronológica sobre o histórico mesclado
        // (memória + últimas 48h do banco + o lote importado): é
        // a mesma conta que o ao vivo faz mensagem a mensagem —
        // agir só nas saídas das mensagens IMPORTADAS.
        const historicoGrupo = await historicoComBanco(
          grupoJid,
          grupo.mensagens
        );
        const processamento = processarMensagens(
          historicoGrupo,
          config,
          contexto
        );

        for (const { msg, entrada } of entradas) {
          try {
            const marcacao = lerMarcacoes
              ? processamento.marcacoes.find(
                  (x) => x.mensagemId === entrada.id
                )
              : undefined;
            const itemRevisao = lerMarcacoes
              ? processamento.revisao.find(
                  (x) => x.mensagemId === entrada.id
                )
              : undefined;
            const fila = filasPorMsg.get(entrada.id);
            const resultadoBase: Record<string, unknown> = marcacao
              ? {
                  tipo: marcacao.tipo,
                  confianca: marcacao.confianca,
                  chave: marcacao.chave,
                  ...lotesDoResultado(processamento, entrada.id),
                  ...(marcacao.empreendimento
                    ? { empreendimento: marcacao.empreendimento }
                    : {}),
                  ...(marcacao.quadraDeduzida
                    ? { quadraDeduzida: true }
                    : {}),
                }
              : itemRevisao
                ? {
                    tipo: "revisao",
                    motivo: itemRevisao.motivo,
                    ...(itemRevisao.candidatos
                      ? { candidatos: itemRevisao.candidatos }
                      : {}),
                  }
                : {
                    tipo:
                      msg.tipoMidia === "documento"
                        ? "documento_mapa"
                        : "sem_marcacao",
                  };
            const resultado: Record<string, unknown> = {
              ...resultadoBase,
              origem: ORIGEM_IMPORTACAO_CONVERSA,
              ...(msg.nomeArquivo
                ? { nomeArquivo: msg.nomeArquivo }
                : {}),
              ...(msg.editada ? { editada: true } : {}),
            };
            const linhaId = `${grupoJid}:${entrada.id}`;
            const persistida = await persistirMensagemBruta({
              id: linhaId,
              grupoJid,
              mensagemId: entrada.id,
              remetenteJid: entrada.remetenteJid || "",
              remetenteNome: entrada.remetenteNome || "",
              texto: entrada.texto,
              tipoMidia: msg.tipoMidia,
              recebidaEm: new Date(entrada.dataHora),
              deMim: ehDele(msg),
              documento: fila
                ? (fila as unknown as Record<string, unknown>)
                : undefined,
              resultado,
            });
            if (!persistida) {
              resumo.falhas++;
              continue;
            }
            resumo.novas++;
            idsConhecidos.add(entrada.id);
            conhecidas.push({
              id: linhaId,
              mensagem_id: entrada.id,
              remetente_nome: entrada.remetenteNome,
              remetente_jid: entrada.remetenteJid,
              texto_original: entrada.texto,
              tipo_midia: msg.tipoMidia,
              recebida_em: new Date(entrada.dataHora).toISOString(),
              resultado,
            });
            if (marcacao) {
              resumo.marcacoes += processamento.marcacoes.filter(
                (x) => x.mensagemId === entrada.id
              ).length;
            }
            if (itemRevisao) resumo.praRevisao++;

            // REGRA DO MAPA MAIS NOVO (igual ao ao vivo).
            let mapasAfetados: string[] = [];
            if (fila?.empreendimento) {
              const regra = await aplicarRegraMapaMaisNovo({
                empreendimento: fila.empreendimento,
                grupoJid,
                mensagemId: entrada.id,
                recebidaEm: new Date(entrada.dataHora),
                nomeArquivo: fila.nomeArquivo,
              }).catch(() => null);
              mapasAfetados = regra?.atualizados || [];
            }

            const status = marcacao
              ? await statusLoteCadastroDaMarcacao(marcacao)
              : null;
            await persistirDerivacaoDaMensagem({
              linha: {
                id: linhaId,
                grupo_jid: grupoJid,
                mensagem_id: entrada.id,
                remetente_jid: entrada.remetenteJid || "",
                remetente_nome: entrada.remetenteNome || "",
                texto_original: entrada.texto,
                tipo_midia: msg.tipoMidia,
                recebida_em: new Date(entrada.dataHora).toISOString(),
                resultado: {
                  ...resultado,
                  ...(marcacao?.clienteNome
                    ? { clienteNome: marcacao.clienteNome }
                    : {}),
                },
                ...(fila
                  ? {
                      documento:
                        fila as unknown as Record<string, unknown>,
                    }
                  : {}),
              },
              marcacoesDoLote: marcacao
                ? processamento.marcacoes
                    .filter(
                      (x) =>
                        x.chave === marcacao.chave &&
                        (x.empreendimento || "") ===
                          (marcacao.empreendimento || "") &&
                        x.estado === "aguardando_confirmacao" &&
                        // Marcação de mais de 24h já venceu: não é repetido.
                        marcacao.dataHora.getTime() -
                          x.dataHora.getTime() <
                          (prazo ?? 24) * 3600_000
                    )
                    .map((x) => ({
                      mensagemId: x.mensagemId,
                      clienteNome: x.clienteNome,
                      corretorNome: x.corretorNome,
                    }))
                : undefined,
              statusLoteCadastro: status,
              prazoReservaHoras: prazo,
            });
            const pedidos = processamento.liberacoes.filter(
              (x) => x.mensagemId === entrada.id
            );
            if (pedidos.length) {
              await liberarMon(
                pedidos.map((x) => ({
                  origemLinhaId: `${grupoJid}:${x.origemMensagemId}`,
                  chave: x.chave,
                  tipo: x.tipo,
                })),
                entrada.id
              );
            }
            if (marcacao) {
              await aplicarDescidaMon(linhaId);
            }
            if (
              fila?.empreendimento &&
              fila.arquivoSalvo &&
              !mapasAfetados.includes(linhaId)
            ) {
              await processarMapaMon(linhaId, prazo);
            }
            for (const idAfetado of mapasAfetados) {
              void sincronizarMensagemMon(idAfetado);
            }
          } catch {
            resumo.falhas++;
          }
        }
      }

      // Nome do grupo pra resposta: o cadastro de grupos
      // (mon_grupos); sem ele, o próprio JID.
      let nomeGrupo = grupoJid;
      try {
        const { data } = await supabase
          .from("mon_grupos")
          .select("nome")
          .eq("grupo_jid", grupoJid)
          .limit(1);
        if ((data as any)?.[0]?.nome) nomeGrupo = (data as any)[0].nome;
      } catch {
        /* nome é cosmético */
      }
      return res.json({
        ok: true,
        grupo: nomeGrupo,
        ...resumo,
      });
    } catch (e: any) {
      return res.status(500).json({
        error: "importacao_falhou",
        mensagem: `A importação falhou: ${String(e?.message || e)}`,
      });
    }
  });

  // ── IMPORTAÇÕES EM SEGUNDO PLANO (jobs, 01/01/2027) ──────
  // A correção de fundo das falhas do uso real (ver
  // importacaoJobs.ts): iniciar guarda o arquivo DIRETO no
  // Storage (URL assinada — fora do limite de corpo da API que
  // matou o mapa de ~5 MB) e devolve o recibo; processar anda
  // UMA fatia retomável por chamada; a folha pode fechar e o
  // andamento vive no job (a barrinha lê /importacoes/ativas).
  // As rotas síncronas acima seguem existindo (testes e
  // emergência), mas a folha não as usa mais.

  const bucketJobs = () => process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO;

  async function buscarJob(supabase: any, userId: string, jobId: string): Promise<JobImportacao | null> {
    const { data } = await supabase
      .from("mon_importacoes")
      .select("*")
      .eq("user_id", userId)
      .eq("id", jobId)
      .maybeSingle();
    return (data as JobImportacao) || null;
  }

  async function salvarJob(supabase: any, userId: string, job: JobImportacao, patch: Partial<JobImportacao>): Promise<void> {
    const completo = { ...patch, updated_at: new Date().toISOString() };
    await supabase.from("mon_importacoes").update(completo).eq("user_id", userId).eq("id", job.id);
    Object.assign(job, completo);
  }

  /** Trava otimista: só avança quem leu a versão atual do job
   *  (updated_at é o carimbo da versão). Devolve false quando
   *  outra fatia está com a trava válida. */
  async function travarJob(supabase: any, userId: string, job: JobImportacao): Promise<boolean> {
    if (travaValida(job, Date.now())) return false;
    const { data } = await supabase
      .from("mon_importacoes")
      .update({ travado_em: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("id", job.id)
      .eq("updated_at", job.updated_at)
      .select("id");
    return Array.isArray(data) && data.length > 0;
  }

  async function baixarArquivoDoJob(supabase: any, job: JobImportacao): Promise<Buffer> {
    const { data, error } = await supabase.storage.from(job.bucket).download(job.storage_path);
    if (error || !data) throw new Error(`download: ${error?.message || "arquivo não encontrado"}`);
    return Buffer.from(await data.arrayBuffer());
  }

  /** Contadores da fase de processamento, recalculados dos
   *  itens (crash-safe: item feito guarda o desfecho, então a
   *  soma nunca depende de uma fatia ter salvo no fim). */
  async function contadoresDosItens(supabase: any, userId: string, job: JobImportacao): Promise<Partial<ContadoresImportacao>> {
    const { data } = await supabase
      .from("mon_importacao_itens")
      .select("feito, desfecho, n_marcacoes, revisao")
      .eq("user_id", userId)
      .eq("job_id", job.id);
    const linhas = (data || []) as Array<{ feito: boolean; desfecho: string | null; n_marcacoes: number; revisao: boolean }>;
    const feitos = linhas.filter((l) => l.feito);
    return {
      novas: feitos.filter((l) => l.desfecho === "ok").length,
      falhas: feitos.filter((l) => l.desfecho === "falha").length,
      marcacoes: feitos.filter((l) => l.desfecho === "ok").reduce((s, l) => s + (l.n_marcacoes || 0), 0),
      praRevisao:
        (Number((job.contadores as any)?.praRevisaoClasse) || 0) +
        feitos.filter((l) => l.desfecho === "ok" && l.revisao).length,
    };
  }

  // ── Conversa: fase CLASSIFICAR (fatiada pelo cursor) ─────
  // A MESMA classificação da rota síncrona (dedupe, apagadas
  // com reversão/ambiguidade/registro), mas anda
  // MAX_CLASSIFICACAO_FATIA mensagens por chamada e guarda o
  // cursor no job. Reentrar é seguro: o que esta fase já gravou
  // volta como "conhecida" na leitura seguinte e é pulado SEM
  // contar de novo (linha criada por ESTE job, reconhecida
  // pelo created_at).
  async function avancarClassificacaoConversa(
    supabase: any,
    userId: string,
    job: JobImportacao,
    inicio: number
  ): Promise<void> {
    const grupoJid = job.grupo_jid || "";
    const selecao = await lerSelecaoGrupos().catch(() => null);
    if (!selecao?.configurada || !selecao.jids.has(grupoJid)) {
      throw new Error("grupo_nao_monitorado");
    }
    const bytes = await baixarArquivoDoJob(supabase, job);
    const arquivo = lerArquivoExportacao(bytes, job.nome_arquivo);
    if (!arquivo) throw new Error("arquivo_invalido");
    const mensagens = analisarExportacaoWhatsApp(arquivo.textoChat);
    if (mensagens.length === 0) throw new Error("conversa_vazia");
    if (mensagens.length > 20000) throw new Error("conversa_muito_grande");

    const ajustes = await lerAjustesMonitor().catch(() => null);
    void ajustes;
    const conhecidas: LinhaConhecida[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await supabase
        .from("mon_mensagens")
        .select("id, mensagem_id, remetente_nome, remetente_jid, texto_original, tipo_midia, recebida_em, resultado, created_at")
        .eq("user_id", userId)
        .eq("grupo_jid", grupoJid)
        .order("recebida_em", { ascending: true })
        .range(de, de + 999);
      if (error) throw new Error(error.message);
      const lote = (data || []) as unknown as LinhaConhecida[];
      conhecidas.push(...lote);
      if (lote.length < 1000) break;
    }
    const idsConhecidos = new Set(conhecidas.map((l) => l.mensagem_id));
    const criadasPorEsteJob = new Set(
      conhecidas
        .filter((l: any) => l.resultado?.origem === ORIGEM_IMPORTACAO_CONVERSA && new Date((l as any).created_at || 0).getTime() >= new Date(job.created_at).getTime())
        .map((l) => l.mensagem_id)
    );
    const cfgImp = await lerConfigCompartilhada().catch(() => null);
    const donoCorretor = normalizarCorretores((cfgImp as any)?.monitorCorretores).find((c) => c.dono);
    const nomesDele: string[] = donoCorretor ? [donoCorretor.nome, ...(donoCorretor.nomes || [])] : [];
    const jidsDele: string[] = donoCorretor?.jids || [];
    const ehDele = (msg: MensagemExportada): boolean => {
      const dig = (msg.remetenteJid || "").replace(/\D/g, "");
      if (dig && jidsDele.some((j) => String(j).replace(/\D/g, "") === dig)) return true;
      return nomesDele.some((n) => remetentesBatem({ nome: msg.remetenteNome }, { nome: n }));
    };

    const cont: ContadoresImportacao = { ...contadoresZerados(), ...(job.contadores as ContadoresImportacao) };
    cont.lidas = mensagens.length;
    const revertidas = new Set<string>();
    let i = Math.max(0, job.cursor || 0);
    const fimFatia = Math.min(mensagens.length, i + MAX_CLASSIFICACAO_FATIA);
    for (; i < fimFatia; i++) {
      if (Date.now() - inicio > ORCAMENTO_FATIA_MS) break;
      const msg = mensagens[i];
      if (msg.apagada) {
        const idApag = montarIdMensagemImportada(msg.dataHora, msg.remetenteNome, "apagada");
        if (idsConhecidos.has(idApag)) {
          // Linha que ESTA fase já gravou (ambígua/sem
          // correspondente) não conta como "já existia".
          if (!criadasPorEsteJob.has(idApag)) cont.jaExistiam++;
          continue;
        }
        const alvos = encontrarAlvosApagada(msg, conhecidas).filter((a) => !revertidas.has(a.mensagem_id));
        if (alvos.length === 1) {
          const alvo = alvos[0];
          const eraMarcacao = alvo.resultado?.tipo === "venda" || alvo.resultado?.tipo === "marcacao";
          const aplicada = await processarMensagemApagada({
            mensagemId: idApag,
            grupoJid,
            remetenteJid: msg.remetenteJid,
            remetenteNome: msg.remetenteNome,
            texto: "",
            tipoMidia: "apagada",
            dataHora: msg.dataHora,
            deMim: ehDele(msg),
            apagada: true,
            citadaId: alvo.mensagem_id,
          } as MensagemEvolution).catch(() => false);
          if (aplicada) {
            revertidas.add(alvo.mensagem_id);
            alvo.tipo_midia = "apagada";
            await sincronizarMensagemMon(alvo.id).catch(() => {});
            if (eraMarcacao) cont.apagadasRevertidas++;
          } else {
            cont.falhas++;
          }
        } else if (alvos.length > 1) {
          const resultadoAmb: Record<string, unknown> = {
            tipo: "revisao",
            motivo: "apagada_ambigua",
            origem: ORIGEM_IMPORTACAO_CONVERSA,
            apagada: true,
            candidatasApagada: alvos.length,
          };
          const persistida = await persistirMensagemBruta({
            id: `${grupoJid}:${idApag}`,
            grupoJid,
            mensagemId: idApag,
            remetenteJid: msg.remetenteJid || "",
            remetenteNome: msg.remetenteNome,
            texto: "",
            tipoMidia: "apagada",
            recebidaEm: msg.dataHora,
            deMim: ehDele(msg),
            resultado: resultadoAmb,
          });
          if (persistida) {
            idsConhecidos.add(idApag);
            cont.apagadasAmbiguas++;
            (cont as any).praRevisaoClasse = (Number((cont as any).praRevisaoClasse) || 0) + 1;
            await persistirDerivacaoDaMensagem({
              linha: {
                id: `${grupoJid}:${idApag}`,
                grupo_jid: grupoJid,
                mensagem_id: idApag,
                remetente_jid: msg.remetenteJid || "",
                remetente_nome: msg.remetenteNome,
                texto_original: "",
                tipo_midia: "apagada",
                recebida_em: msg.dataHora.toISOString(),
                resultado: resultadoAmb,
              },
            });
          } else {
            cont.falhas++;
          }
        } else {
          const persistida = await persistirMensagemBruta({
            id: `${grupoJid}:${idApag}`,
            grupoJid,
            mensagemId: idApag,
            remetenteJid: msg.remetenteJid || "",
            remetenteNome: msg.remetenteNome,
            texto: "",
            tipoMidia: "apagada",
            recebidaEm: msg.dataHora,
            deMim: ehDele(msg),
            resultado: { tipo: "apagada", origem: ORIGEM_IMPORTACAO_CONVERSA },
          });
          if (persistida) idsConhecidos.add(idApag);
        }
        continue;
      }
      const idImp = montarIdMensagemImportada(msg.dataHora, msg.remetenteNome, msg.texto);
      if (idsConhecidos.has(idImp) || encontrarConhecida(msg, conhecidas)) {
        cont.jaExistiam++;
        continue;
      }
      // Nova: quem conta e processa é a fase de itens.
    }
    const terminou = i >= mensagens.length;
    await salvarJob(supabase, userId, job, {
      cursor: i,
      total_lidas: mensagens.length,
      contadores: cont,
      fase: terminou ? "preparar" : "classificar",
      travado_em: null,
    });
  }

  // ── Conversa: fase PREPARAR (roda o motor e monta os itens)
  // Espelho da rota síncrona: enfileira os PDFs do zip, roda o
  // motor UMA vez sobre o histórico mesclado e guarda cada
  // mensagem nova como ITEM com o resultado já calculado. As
  // fatias seguintes só executam o funil item a item.
  async function prepararItensConversa(supabase: any, userId: string, job: JobImportacao): Promise<void> {
    const grupoJid = job.grupo_jid || "";
    const selecao = await lerSelecaoGrupos().catch(() => null);
    if (!selecao?.configurada || !selecao.jids.has(grupoJid)) throw new Error("grupo_nao_monitorado");
    const bytes = await baixarArquivoDoJob(supabase, job);
    const arquivo = lerArquivoExportacao(bytes, job.nome_arquivo);
    if (!arquivo) throw new Error("arquivo_invalido");
    const mensagens = analisarExportacaoWhatsApp(arquivo.textoChat);
    const ajustes = await lerAjustesMonitor().catch(() => null);
    const lerMarcacoes = ajustes?.grupos[grupoJid]?.ler !== false;

    const conhecidas: LinhaConhecida[] = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await supabase
        .from("mon_mensagens")
        .select("id, mensagem_id, remetente_nome, remetente_jid, texto_original, tipo_midia, recebida_em, resultado")
        .eq("user_id", userId)
        .eq("grupo_jid", grupoJid)
        .order("recebida_em", { ascending: true })
        .range(de, de + 999);
      if (error) throw new Error(error.message);
      const lote = (data || []) as unknown as LinhaConhecida[];
      conhecidas.push(...lote);
      if (lote.length < 1000) break;
    }
    const idsConhecidos = new Set(conhecidas.map((l) => l.mensagem_id));
    const novas: MensagemExportada[] = [];
    for (const msg of mensagens) {
      if (msg.apagada) continue;
      const idImp = montarIdMensagemImportada(msg.dataHora, msg.remetenteNome, msg.texto);
      if (idsConhecidos.has(idImp) || encontrarConhecida(msg, conhecidas)) continue;
      novas.push(msg);
    }

    // Recomeço limpo dos itens (preparar pode repetir se a
    // função morreu no meio da montagem).
    await supabase.from("mon_importacao_itens").delete().eq("user_id", userId).eq("job_id", job.id);

    const cont: ContadoresImportacao = { ...contadoresZerados(), ...(job.contadores as ContadoresImportacao) };
    if (novas.length === 0) {
      await salvarJob(supabase, userId, job, {
        total_itens: 0,
        itens_feitos: 0,
        contadores: cont,
        fase: "processar",
        travado_em: null,
      });
      return;
    }

    const grupo = estadoDoGrupo(grupoJid);
    const config = await configMotorDoPainel();
    const contexto = contextoDoGrupo(
      selecao,
      grupoJid,
      await nomesConhecidosMapas(selecao),
      await empreendimentosDoGrupo(grupoJid),
      await lerLotesPorEmpreendimentoCadastro().catch(() => lotesCadastroMemoria)
    );
    const prazo = await prazoReservaHorasDoPainel().catch(() => undefined);

    const filasPorMsg = new Map<string, DocumentoFila>();
    for (const msg of novas) {
      if (msg.tipoMidia !== "documento" || !msg.nomeArquivo) continue;
      const bytesPdf = arquivo.pdfs.get(msg.nomeArquivo);
      if (!bytesPdf) continue;
      const idImp = montarIdMensagemImportada(msg.dataHora, msg.remetenteNome, msg.texto);
      const fila = await enfileirarPdfImportado({ grupoJid, mensagemId: idImp, nomeArquivo: msg.nomeArquivo, bytes: bytesPdf });
      filasPorMsg.set(idImp, fila);
      if (fila.arquivoSalvo) cont.mapasEnfileirados++;
    }

    const entradas = novas.map((msg) => {
      const idImp = montarIdMensagemImportada(msg.dataHora, msg.remetenteNome, msg.texto);
      const entrada: MensagemEntrada = {
        id: idImp,
        grupoId: grupoJid,
        remetenteNome: msg.remetenteNome,
        remetenteJid: msg.remetenteJid || undefined,
        texto: msg.texto,
        dataHora: msg.dataHora,
      };
      if (!grupo.mensagens.some((m) => m.id === idImp)) grupo.mensagens.push(entrada);
      return { msg, entrada };
    });

    const historicoGrupo = await historicoComBanco(grupoJid, grupo.mensagens);
    const processamento = processarMensagens(historicoGrupo, config, contexto);

    const itens = entradas.map(({ msg, entrada }, indice) => {
      const marcacao = lerMarcacoes ? processamento.marcacoes.find((x) => x.mensagemId === entrada.id) : undefined;
      const itemRevisao = lerMarcacoes ? processamento.revisao.find((x) => x.mensagemId === entrada.id) : undefined;
      const fila = filasPorMsg.get(entrada.id);
      const resultadoBase: Record<string, unknown> = marcacao
        ? {
            tipo: marcacao.tipo,
            confianca: marcacao.confianca,
            chave: marcacao.chave,
            ...lotesDoResultado(processamento, entrada.id),
            ...(marcacao.empreendimento ? { empreendimento: marcacao.empreendimento } : {}),
            ...(marcacao.quadraDeduzida ? { quadraDeduzida: true } : {}),
          }
        : itemRevisao
          ? {
              tipo: "revisao",
              motivo: itemRevisao.motivo,
              ...(itemRevisao.candidatos ? { candidatos: itemRevisao.candidatos } : {}),
            }
          : { tipo: msg.tipoMidia === "documento" ? "documento_mapa" : "sem_marcacao" };
      const resultado: Record<string, unknown> = {
        ...resultadoBase,
        origem: ORIGEM_IMPORTACAO_CONVERSA,
        ...(msg.nomeArquivo ? { nomeArquivo: msg.nomeArquivo } : {}),
        ...(msg.editada ? { editada: true } : {}),
      };
      const marcacoesDoLote = marcacao
        ? processamento.marcacoes
            .filter(
              (x) =>
                x.chave === marcacao.chave &&
                (x.empreendimento || "") === (marcacao.empreendimento || "") &&
                x.estado === "aguardando_confirmacao" &&
                marcacao.dataHora.getTime() - x.dataHora.getTime() < (prazo ?? 24) * 3600_000
            )
            .map((x) => ({ mensagemId: x.mensagemId, clienteNome: x.clienteNome, corretorNome: x.corretorNome }))
        : null;
      const liberacoes = processamento.liberacoes
        .filter((x) => x.mensagemId === entrada.id)
        .map((x) => ({ origemMensagemId: x.origemMensagemId, chave: x.chave, tipo: x.tipo }));
      const item: ItemImportacaoConversa = {
        entradaId: entrada.id,
        msg: {
          dataHora: msg.dataHora.toISOString(),
          remetenteNome: msg.remetenteNome,
          ...(msg.remetenteJid ? { remetenteJid: msg.remetenteJid } : {}),
          texto: msg.texto,
          tipoMidia: msg.tipoMidia,
          apagada: msg.apagada,
          editada: msg.editada,
          ...(msg.nomeArquivo ? { nomeArquivo: msg.nomeArquivo } : {}),
        },
        resultado,
        marcacao: marcacao ? serializarMarcacao(marcacao) : null,
        nMarcacoes: marcacao ? processamento.marcacoes.filter((x) => x.mensagemId === entrada.id).length : 0,
        ehRevisao: !!itemRevisao,
        marcacoesDoLote,
        liberacoes,
        fila: fila ? (fila as unknown as Record<string, unknown>) : null,
        filaEmpreendimento: fila?.empreendimento || null,
      };
      return {
        id: `${job.id}:${indice}`,
        job_id: job.id,
        user_id: userId,
        indice,
        data: item as unknown as Record<string, unknown>,
        n_marcacoes: item.nMarcacoes,
        revisao: item.ehRevisao,
      };
    });
    for (let de = 0; de < itens.length; de += 100) {
      const { error } = await supabase.from("mon_importacao_itens").insert(itens.slice(de, de + 100));
      if (error) throw new Error(error.message);
    }
    await salvarJob(supabase, userId, job, {
      total_itens: itens.length,
      itens_feitos: 0,
      contadores: cont,
      fase: "processar",
      travado_em: null,
    });
  }

  // ── Conversa: fase PROCESSAR (fatias de itens) ───────────
  // O MESMO corpo por mensagem da rota síncrona — persistir,
  // regra do mapa, derivação, liberações, descida e leitura
  // de mapa — um item por vez, com orçamento de tempo.
  async function avancarItensConversa(supabase: any, userId: string, job: JobImportacao, inicio: number): Promise<void> {
    const grupoJid = job.grupo_jid || "";
    const { data: pendentes } = await supabase
      .from("mon_importacao_itens")
      .select("id, indice")
      .eq("user_id", userId)
      .eq("job_id", job.id)
      .eq("feito", false);
    const fila = ((pendentes || []) as Array<{ id: string; indice: number }>).sort((a, b) => a.indice - b.indice);
    if (fila.length === 0) {
      await concluirJobConversa(supabase, userId, job);
      return;
    }
    const prazo = await prazoReservaHorasDoPainel().catch(() => undefined);
    const cfgImp = await lerConfigCompartilhada().catch(() => null);
    const donoCorretor = normalizarCorretores((cfgImp as any)?.monitorCorretores).find((c) => c.dono);
    const nomesDele: string[] = donoCorretor ? [donoCorretor.nome, ...(donoCorretor.nomes || [])] : [];
    const jidsDele: string[] = donoCorretor?.jids || [];

    let feitosNestaFatia = 0;
    for (const ref of fila) {
      if (feitosNestaFatia >= MAX_ITENS_FATIA) break;
      if (feitosNestaFatia > 0 && Date.now() - inicio > ORCAMENTO_FATIA_MS) break;
      const { data: linhasItem } = await supabase
        .from("mon_importacao_itens")
        .select("data")
        .eq("user_id", userId)
        .eq("id", ref.id)
        .limit(1);
      const item = (linhasItem?.[0]?.data || null) as ItemImportacaoConversa | null;
      if (!item) continue;
      const msg = {
        dataHora: new Date(item.msg.dataHora),
        remetenteNome: item.msg.remetenteNome,
        remetenteJid: item.msg.remetenteJid,
        texto: item.msg.texto,
        tipoMidia: item.msg.tipoMidia,
        apagada: item.msg.apagada,
        editada: item.msg.editada,
        nomeArquivo: item.msg.nomeArquivo,
      } as MensagemExportada;
      const deMim = (() => {
        const dig = (msg.remetenteJid || "").replace(/\D/g, "");
        if (dig && jidsDele.some((j) => String(j).replace(/\D/g, "") === dig)) return true;
        return nomesDele.some((n) => remetentesBatem({ nome: msg.remetenteNome }, { nome: n }));
      })();
      const marcacao = reviverMarcacao(item.marcacao);
      const filaDoc = (item.fila || undefined) as unknown as DocumentoFila | undefined;
      let desfecho: "ok" | "falha" = "ok";
      try {
        const linhaId = `${grupoJid}:${item.entradaId}`;
        const persistida = await persistirMensagemBruta({
          id: linhaId,
          grupoJid,
          mensagemId: item.entradaId,
          remetenteJid: msg.remetenteJid || "",
          remetenteNome: msg.remetenteNome || "",
          texto: msg.texto,
          tipoMidia: msg.tipoMidia,
          recebidaEm: msg.dataHora,
          deMim,
          documento: filaDoc ? (filaDoc as unknown as Record<string, unknown>) : undefined,
          resultado: item.resultado,
        });
        if (!persistida) {
          desfecho = "falha";
        } else {
          let mapasAfetados: string[] = [];
          if (item.filaEmpreendimento && filaDoc) {
            const regra = await aplicarRegraMapaMaisNovo({
              empreendimento: item.filaEmpreendimento,
              grupoJid,
              mensagemId: item.entradaId,
              recebidaEm: msg.dataHora,
              nomeArquivo: filaDoc.nomeArquivo,
            }).catch(() => null);
            mapasAfetados = regra?.atualizados || [];
          }
          const status = marcacao ? await statusLoteCadastroDaMarcacao(marcacao) : null;
          await persistirDerivacaoDaMensagem({
            linha: {
              id: linhaId,
              grupo_jid: grupoJid,
              mensagem_id: item.entradaId,
              remetente_jid: msg.remetenteJid || "",
              remetente_nome: msg.remetenteNome || "",
              texto_original: msg.texto,
              tipo_midia: msg.tipoMidia,
              recebida_em: msg.dataHora.toISOString(),
              resultado: {
                ...item.resultado,
                ...(marcacao?.clienteNome ? { clienteNome: marcacao.clienteNome } : {}),
              },
              ...(filaDoc ? { documento: filaDoc as unknown as Record<string, unknown> } : {}),
            },
            marcacoesDoLote: item.marcacoesDoLote || undefined,
            statusLoteCadastro: status,
            prazoReservaHoras: prazo,
          });
          if (item.liberacoes.length) {
            await liberarMon(
              item.liberacoes.map((x) => ({ origemLinhaId: `${grupoJid}:${x.origemMensagemId}`, chave: x.chave, tipo: x.tipo as any })),
              item.entradaId
            );
          }
          if (marcacao) await aplicarDescidaMon(linhaId);
          if (filaDoc?.empreendimento && filaDoc.arquivoSalvo && !mapasAfetados.includes(linhaId)) {
            await processarMapaMon(linhaId, prazo);
          }
          for (const idAfetado of mapasAfetados) {
            void sincronizarMensagemMon(idAfetado);
          }
        }
      } catch {
        desfecho = "falha";
      }
      await supabase
        .from("mon_importacao_itens")
        .update({ feito: true, desfecho })
        .eq("user_id", userId)
        .eq("id", ref.id);
      feitosNestaFatia++;
    }
    const parciais = await contadoresDosItens(supabase, userId, job);
    const { count } = await supabase
      .from("mon_importacao_itens")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("job_id", job.id)
      .eq("feito", true);
    const feitos = typeof count === "number" ? count : job.itens_feitos + feitosNestaFatia;
    const cont: ContadoresImportacao = { ...contadoresZerados(), ...(job.contadores as ContadoresImportacao), ...parciais };
    if (feitos >= (job.total_itens || 0)) {
      await salvarJob(supabase, userId, job, { itens_feitos: feitos, contadores: cont, travado_em: null });
      await concluirJobConversa(supabase, userId, job);
    } else {
      await salvarJob(supabase, userId, job, { itens_feitos: feitos, contadores: cont, travado_em: null });
    }
  }

  async function concluirJobConversa(supabase: any, userId: string, job: JobImportacao): Promise<void> {
    const grupoJid = job.grupo_jid || "";
    let nomeGrupo = grupoJid;
    try {
      const { data } = await supabase.from("mon_grupos").select("nome").eq("grupo_jid", grupoJid).limit(1);
      if ((data as any)?.[0]?.nome) nomeGrupo = (data as any)[0].nome;
    } catch { /* nome é cosmético */ }
    const cont: ContadoresImportacao = { ...contadoresZerados(), ...(job.contadores as ContadoresImportacao) };
    const resumo = {
      grupo: nomeGrupo,
      lidas: cont.lidas || job.total_lidas || 0,
      jaExistiam: cont.jaExistiam || 0,
      novas: cont.novas || 0,
      marcacoes: cont.marcacoes || 0,
      mapasEnfileirados: cont.mapasEnfileirados || 0,
      apagadasRevertidas: cont.apagadasRevertidas || 0,
      apagadasAmbiguas: cont.apagadasAmbiguas || 0,
      praRevisao: cont.praRevisao || 0,
      falhas: cont.falhas || 0,
    };
    await salvarJob(supabase, userId, job, { status: "concluida", fase: null, resumo, erro: null, travado_em: null });
  }

  // ── Mapa: enfileirar (a leitura é do mecanismo) ──────────
  // O mesmo começo da rota síncrona — guardar o arquivo, gravar
  // a linha na fila com o horário informado, regra do mapa mais
  // novo, derivar a versão — mas SEM ler na mesma requisição: a
  // leitura é disparada pelo caminho de sempre (processarMapaMon
  // + a varredura de pendentes das tarefas do Monitoramento) e
  // o job acompanha o documento da linha até a leitura sair.
  async function avancarJobMapa(supabase: any, userId: string, job: JobImportacao, inicio: number): Promise<void> {
    void inicio;
    if (!job.linha_id) {
      const bytes = await baixarArquivoDoJob(supabase, job);
      try {
        validarBytesPdf(bytes);
      } catch {
        throw new Error("O arquivo não é um PDF válido");
      }
      const linhasEmp = await linhasComPontos(supabase).catch(() => [] as Array<{ id: string; data: any }>);
      const escolhido = linhasEmp.find((l) => l.id === job.empreendimento_id);
      if (!escolhido) throw new Error("Empreendimento não encontrado no cadastro.");
      const empreendimento = nomeDaMarcacao(escolhido, linhasEmp);
      const bucket = bucketJobs();
      const nomeArquivo = nomeLimpoDoArquivoImportado(job.nome_arquivo || "mapa.pdf");
      const mensagemId = montarIdImportacao(Date.now(), Math.random());
      const storagePath = `${GRUPO_IMPORTACAO_MANUAL}/${mensagemId}/${nomeArquivo}`;
      const { error: erroUpload } = await supabase.storage.from(bucket).upload(storagePath, bytes, {
        contentType: "application/pdf",
        upsert: true,
      });
      if (erroUpload) throw new Error(`upload: ${erroUpload.message}`);
      const documento = montarDocumentoImportacaoManual({ nomeArquivo, bucket, storagePath, empreendimento });
      const linhaId = `${GRUPO_IMPORTACAO_MANUAL}:${mensagemId}`;
      const horario = job.horario_mapa ? new Date(job.horario_mapa) : new Date();
      const persistida = await persistirMensagemBruta({
        id: linhaId,
        grupoJid: GRUPO_IMPORTACAO_MANUAL,
        mensagemId,
        remetenteNome: "Importação manual",
        texto: "",
        tipoMidia: "documento",
        recebidaEm: horario,
        resultado: { tipo: "documento_mapa", origem: "manual" },
        documento,
      });
      if (!persistida) throw new Error("Não consegui gravar o mapa na fila — nada foi aplicado.");
      const regra = await aplicarRegraMapaMaisNovo({
        empreendimento,
        grupoJid: GRUPO_IMPORTACAO_MANUAL,
        mensagemId,
        recebidaEm: horario,
        nomeArquivo,
        supabaseCliente: supabase,
      }).catch(() => null);
      const horarioUsado = horario.toISOString();
      if (regra?.superado) {
        const { data: linhasVig } = await supabase
          .from("mon_mensagens")
          .select("recebida_em, documento")
          .eq("user_id", userId)
          .eq("tipo_midia", "documento")
          .order("recebida_em", { ascending: false })
          .limit(300);
        const alvo = normalizarTexto(empreendimento);
        const vig = (linhasVig || []).find(
          (l: any) => l?.documento && normalizarTexto(l.documento.empreendimento || "") === alvo && l.documento.status !== "substituido"
        ) as any;
        void sincronizarMensagemMon(linhaId);
        for (const idAfetado of regra.atualizados || []) {
          if (idAfetado !== linhaId) void sincronizarMensagemMon(idAfetado);
        }
        await salvarJob(supabase, userId, job, {
          status: "concluida",
          fase: null,
          linha_id: linhaId,
          resumo: {
            aplicado: false,
            motivo: "mapa_mais_novo",
            horarioUsado,
            vigente: vig ? { em: vig.recebida_em, arquivo: vig.documento?.nomeArquivo || "" } : null,
          },
          travado_em: null,
        });
        return;
      }
      await sincronizarMensagemNasTabelas(supabase, userId, linhaId, { origemHistorico: "motor" }).catch(() => null);
      await salvarJob(supabase, userId, job, {
        fase: "lendo",
        linha_id: linhaId,
        resumo: { horarioUsado },
        travado_em: null,
      });
      const prazo = await prazoReservaHorasDoPainel().catch(() => undefined);
      void processarMapaMon(linhaId, prazo);
      return;
    }
    // Fase LENDO: acompanha o documento da linha.
    const { data } = await supabase
      .from("mon_mensagens")
      .select("documento")
      .eq("user_id", userId)
      .eq("id", job.linha_id)
      .maybeSingle();
    const doc: any = (data as any)?.documento || null;
    // Só o erro do leitor VIGENTE encerra o job: o de leitor antigo
    // volta pra fila e é relido pelo leitor novo (varredura), então
    // o job segue acompanhando — e cutucando — em vez de morrer com
    // um veredito que o próprio sistema já marcou pra rever.
    if (erroDeLeituraEhFinal(doc, VERSAO_LEITOR_MAPA)) {
      await salvarJob(supabase, userId, job, {
        status: "falhou",
        erro: `A leitura do mapa falhou: ${String(doc.erroLeitura)}`,
        travado_em: null,
      });
      return;
    }
    if (doc?.leituraServidor || doc?.processadoEm) {
      await salvarJob(supabase, userId, job, {
        status: "concluida",
        fase: null,
        resumo: { ...(job.resumo || {}), aplicado: true, resumo: doc.leituraServidor || null },
        travado_em: null,
      });
      return;
    }
    // Ainda lendo (ou erro de leitor antigo esperando a releitura):
    // cutuca o leitor se a última tentativa esfriou.
    const tentadoEm = doc?.tentadoEm ? new Date(doc.tentadoEm).getTime() : 0;
    if (Date.now() - tentadoEm > 45_000) {
      const prazo = await prazoReservaHorasDoPainel().catch(() => undefined);
      void processarMapaMon(job.linha_id, prazo);
    }
    await salvarJob(supabase, userId, job, { travado_em: null });
  }

  /** Uma fatia do job (a trava garante uma de cada vez). */
  async function avancarJob(supabase: any, userId: string, job: JobImportacao): Promise<JobImportacao> {
    const inicio = Date.now();
    if (job.status === "aguardando_upload") {
      // O arquivo precisa ter chegado ao Storage.
      const { data, error } = await supabase.storage.from(job.bucket).download(job.storage_path);
      if (error || !data) return job; // ainda não chegou — a folha tenta de novo
      await salvarJob(supabase, userId, job, { status: "processando", fase: job.tipo === "mapa" ? "enfileirar" : "classificar" });
    }
    if (!(await travarJob(supabase, userId, job))) return job;
    try {
      if (job.tipo === "mapa") {
        await avancarJobMapa(supabase, userId, job, inicio);
      } else if (job.fase === "preparar") {
        await prepararItensConversa(supabase, userId, job);
        await salvarJob(supabase, userId, job, { travado_em: null });
      } else if (job.fase === "processar") {
        await avancarItensConversa(supabase, userId, job, inicio);
      } else {
        await avancarClassificacaoConversa(supabase, userId, job, inicio);
      }
    } catch (e) {
      await salvarJob(supabase, userId, job, { status: "falhou", erro: mensagemSimplesDeErro(e), travado_em: null }).catch(() => {});
    }
    const fresco = await buscarJob(supabase, userId, job.id);
    return fresco || job;
  }

  const jobPublico = (job: JobImportacao) => ({
    id: job.id,
    tipo: job.tipo,
    status: job.status,
    fase: job.fase,
    nomeArquivo: job.nome_arquivo,
    grupoJid: job.grupo_jid,
    empreendimentoId: job.empreendimento_id,
    empreendimentoNome: job.empreendimento_nome,
    progresso: progressoDoJob(job),
    contadores: { ...contadoresZerados(), ...(job.contadores as ContadoresImportacao) },
    resumo: job.resumo,
    erro: job.erro,
    criadaEm: job.created_at,
  });

  router.post("/monitoramento/importacoes/iniciar", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) {
      return res.status(503).json({ error: "persistencia_indisponivel", mensagem: "A persistência do Monitoramento não está configurada neste servidor." });
    }
    const tipo = req.body?.tipo === "mapa" ? "mapa" : req.body?.tipo === "conversa" ? "conversa" : null;
    const nomeArquivo = typeof req.body?.nomeArquivo === "string" ? req.body.nomeArquivo : "";
    if (!tipo || !nomeArquivo) {
      return res.status(400).json({ error: "faltou_tipo_ou_arquivo", mensagem: "Escolha o arquivo pra importar." });
    }
    const bucket = bucketJobs();
    const jobId = `job-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
    const nomeLimpo = nomeArquivo.replace(/[^\w.\-]+/g, "_").slice(-120) || "arquivo";
    const storagePath = `importacoes/${jobId}/${nomeLimpo}`;
    const base: Partial<JobImportacao> = {
      id: jobId,
      user_id: userId,
      tipo,
      status: "aguardando_upload",
      nome_arquivo: nomeArquivo,
      storage_path: storagePath,
      bucket,
      contadores: contadoresZerados(),
    };
    if (tipo === "conversa") {
      const grupoJid = typeof req.body?.grupoJid === "string" ? req.body.grupoJid : "";
      if (!grupoJid) return res.status(400).json({ error: "faltou_grupo", mensagem: "Confirme o grupo da conversa." });
      const selecao = await lerSelecaoGrupos().catch(() => null);
      if (!selecao?.configurada || !selecao.jids.has(grupoJid)) {
        return res.status(404).json({ error: "grupo_nao_monitorado", mensagem: "Esse grupo não está na seleção monitorada — a importação é de um grupo que o Monitoramento acompanha." });
      }
      // Trava extra (diagnóstico de 01/01/2027): a importação
      // que falhou no uso real teve DUAS submissões sobrepostas
      // da mesma conversa — uma importação de conversa por
      // grupo de cada vez. Job "processando" bloqueia sempre
      // (ele retoma e termina pela barrinha); "aguardando_upload"
      // bloqueia só na janela do envio (30 min) — passou disso
      // sem arquivo, o envio morreu e não segura a próxima.
      const { data: rodandoGrupo } = await supabase
        .from("mon_importacoes")
        .select("id, status, created_at")
        .eq("user_id", userId)
        .eq("tipo", "conversa")
        .eq("grupo_jid", grupoJid)
        .in("status", ["aguardando_upload", "processando"])
        .order("created_at", { ascending: false })
        .limit(5);
      const emAndamento = (rodandoGrupo || []).some((j: any) =>
        j.status === "processando" ||
        (j.status === "aguardando_upload" && Date.now() - new Date(j.created_at).getTime() < 30 * 60_000));
      if (emAndamento) {
        return res.status(409).json({ error: "importacao_em_andamento", mensagem: "Já tem uma importação desta conversa rodando pra este grupo — espera ela terminar. O andamento aparece no topo do Mapa por corretor." });
      }
      base.grupo_jid = grupoJid;
      base.fase = "classificar";
    } else {
      const empreendimentoId = typeof req.body?.empreendimentoId === "string" ? req.body.empreendimentoId : "";
      if (!empreendimentoId) return res.status(400).json({ error: "faltou_empreendimento", mensagem: "Escolha o empreendimento do mapa." });
      const vh = validarHorarioImportacao(req.body?.horario, new Date());
      if (vh.ok === false) return res.status(400).json({ error: "horario_invalido", mensagem: vh.erro });
      const linhasEmp = await linhasComPontos(supabase).catch(() => [] as Array<{ id: string; data: any }>);
      const escolhido = linhasEmp.find((l) => l.id === empreendimentoId);
      if (!escolhido) return res.status(404).json({ error: "empreendimento_nao_encontrado", mensagem: "Não achei esse empreendimento no cadastro." });
      base.empreendimento_id = empreendimentoId;
      base.empreendimento_nome = nomeDaMarcacao(escolhido, linhasEmp);
      base.horario_mapa = vh.horario.toISOString();
      base.fase = "enfileirar";
      (base as any).horarioAjustado = undefined;
      if (vh.ajustado) (base as any).resumo = { horarioAjustado: true, horarioUsado: vh.horario.toISOString() };
    }
    const { error: erroJob } = await supabase.from("mon_importacoes").insert(base);
    if (erroJob) {
      return res.status(502).json({ error: "job_falhou", mensagem: "Não consegui abrir a importação. Tenta de novo." });
    }
    const { data: assinado, error: erroAssinatura } = await supabase.storage.from(bucket).createSignedUploadUrl(storagePath);
    if (erroAssinatura || !assinado) {
      await supabase.from("mon_importacoes").delete().eq("user_id", userId).eq("id", jobId);
      return res.status(502).json({ error: "upload_indisponivel", mensagem: "Não consegui preparar o envio do arquivo. Tenta de novo." });
    }
    return res.json({
      ok: true,
      jobId,
      upload: { bucket, path: storagePath, token: (assinado as any).token, signedUrl: (assinado as any).signedUrl },
      ...(tipo === "mapa" && (base as any).resumo?.horarioAjustado ? { horarioAjustado: true } : {}),
    });
  });

  router.post("/monitoramento/importacoes/:id/processar", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return res.status(503).json({ error: "persistencia_indisponivel", mensagem: "A persistência do Monitoramento não está configurada neste servidor." });
    const job = await buscarJob(supabase, userId, String(req.params.id || ""));
    if (!job) return res.status(404).json({ error: "job_nao_encontrado", mensagem: "Não achei essa importação." });
    if (job.status === "concluida" || job.status === "falhou") return res.json({ ok: true, job: jobPublico(job) });
    const avancado = await avancarJob(supabase, userId, job);
    return res.json({ ok: true, job: jobPublico(avancado) });
  });

  router.get("/monitoramento/importacoes/ativas", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return res.status(503).json({ error: "persistencia_indisponivel", mensagem: "A persistência do Monitoramento não está configurada neste servidor." });
    const { data } = await supabase
      .from("mon_importacoes")
      .select("*")
      .eq("user_id", userId)
      .eq("vista", false)
      .order("created_at", { ascending: false })
      .limit(5);
    const jobs = ((data || []) as JobImportacao[]).map(jobPublico);
    return res.json({ ok: true, jobs });
  });

  router.post("/monitoramento/importacoes/:id/vista", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return res.status(503).json({ error: "persistencia_indisponivel" });
    await supabase.from("mon_importacoes").update({ vista: true }).eq("user_id", userId).eq("id", String(req.params.id || ""));
    return res.json({ ok: true });
  });

  router.get("/monitoramento/pdfs/:id/url", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) {
      return res.status(503).json({ error: "Persistência do Monitoramento não configurada." });
    }
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select("id, grupo_jid, mensagem_id, documento")
      .eq("user_id", userId)
      .eq("id", req.params.id)
      .maybeSingle();
    if (error || !data) {
      return res.status(404).json({ error: "PDF não encontrado na fila." });
    }
    const doc: any = (data as any).documento || {};
    // PDF que ficou no WhatsApp: abre direto de lá, sem guardar.
    if (doc.noWhatsapp && !doc.arquivoSalvo) {
      const origem = String(doc.origemLinha || (data as any).id);
      const corte = origem.lastIndexOf(":");
      const u = exigirUsuario(req, res);
      if (!u) return;
      const token = criarTokenMidia(u.id, origem.slice(0, corte), origem.slice(corte + 1));
      return token
        ? res.json({ ok: true, url: `/api/whatsapp/midia?t=${encodeURIComponent(token)}` })
        : res.status(503).json({ error: "Não consegui abrir o PDF agora." });
    }
    if (!doc.arquivoSalvo || !doc.storagePath) {
      // RECUPERAÇÃO TARDIA (23/12/2026): o arquivo não foi guardado
      // quando a mensagem chegou (a sessão tinha caído bem na
      // hora, por exemplo). Abrir a prévia tenta buscar os bytes
      // AGORA — da cópia de mídia ou da Evolution — e, conseguindo,
      // GUARDA a cópia na fila pra não depender da conexão da
      // próxima vez. Sem cópia e sem conexão, a resposta é a
      // mensagem honesta (nada de tela em branco).
      const grupoJid = String((data as any).grupo_jid || "");
      const mensagemId = String((data as any).mensagem_id || "");
      const midia =
        grupoJid && mensagemId
          ? await obterBytesMidia(grupoJid, mensagemId).catch(() => null)
          : null;
      if (!midia) {
        return res.status(404).json({
          error:
            "O conteúdo deste arquivo ainda não foi guardado no sistema — ele chega quando o WhatsApp reconectar" +
            (doc.erroDownload ? ` (na chegada: ${doc.erroDownload})` : "."),
        });
      }
      const bucketRec =
        doc.bucket || process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO;
      const nomeLimpo =
        String(doc.nomeArquivo || "documento.pdf").replace(/[^\w.\-]+/g, "_").slice(-120) ||
        "documento.pdf";
      const storagePathRec = `${grupoJid.replace(/[^0-9A-Za-z]+/g, "_")}/${mensagemId}/${nomeLimpo}`;
      const { error: erroUploadRec } = await supabase.storage
        .from(bucketRec)
        .upload(storagePathRec, midia.buffer, {
          contentType: doc.mimeType || midia.contentType || "application/pdf",
          upsert: true,
        });
      if (erroUploadRec) {
        return res.status(502).json({
          error: `Achei o arquivo, mas não consegui guardá-lo no sistema: ${erroUploadRec.message}`,
        });
      }
      const { erroDownload: _ignorado, ...docSemErro } = doc;
      await supabase
        .from("mon_mensagens")
        .update({
          documento: {
            ...docSemErro,
            bucket: bucketRec,
            storagePath: storagePathRec,
            arquivoSalvo: true,
          },
        })
        .eq("user_id", userId)
        .eq("id", req.params.id);
      doc.bucket = bucketRec;
      doc.storagePath = storagePathRec;
      doc.arquivoSalvo = true;
    }
    const bucket = doc.bucket || process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO;
    const { data: assinada, error: erroUrl } = await supabase.storage
      .from(bucket)
      .createSignedUrl(doc.storagePath, 3600);
    if (erroUrl || !assinada?.signedUrl) {
      return res.status(502).json({
        error: `Não foi possível gerar o link do arquivo: ${erroUrl?.message || "erro desconhecido"}`,
      });
    }
    return res.json({ ok: true, url: assinada.signedUrl });
  });

  router.post("/monitoramento/pdfs/:id/processado", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) {
      return res.status(503).json({ error: "Persistência do Monitoramento não configurada." });
    }
    const processado = req.body?.processado !== false;
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select("id, documento")
      .eq("user_id", userId)
      .eq("id", req.params.id)
      .maybeSingle();
    if (error || !data) {
      return res.status(404).json({ error: "PDF não encontrado na fila." });
    }
    const docAtual: any = (data as any).documento || {};
    const novoDoc = {
      ...docAtual,
      status: processado ? "processado" : "pendente",
      processadoEm: processado ? new Date().toISOString() : null,
    };
    const { error: erroUpdate } = await supabase
      .from("mon_mensagens")
      .update({ documento: novoDoc })
      .eq("user_id", userId)
      .eq("id", req.params.id);
    if (erroUpdate) {
      return res.status(502).json({ error: `Não foi possível atualizar a fila: ${erroUpdate.message}` });
    }
    // Tabelas mon_* (23/12/2026): a versão do mapa acompanha o
    // status novo (leitura/processadoEm) em mon_mapas_versoes.
    void sincronizarMensagemMon(req.params.id);
    return res.json({
      ok: true,
      status: novoDoc.status,
      mensagem: processado
        ? "PDF marcado como processado."
        : "PDF de volta para pendente.",
    });
  });

  // ── Área de REVISÃO (22/12/2026): mensagens de grupos MULTI com
  // lote e SEM empreendimento identificado (ou com nome ambíguo).
  // Nada foi marcado por elas — ficam aqui pra classificação manual
  // (texto original, grupo, remetente, hora). A lista é recalculada
  // do histórico em memória desta sessão (a mesma base que o
  // processamento usa); com persistência, cada item também fica em
  // mon_mensagens com resultado tipo "revisao".
  router.get("/monitoramento/revisao", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const selecao = await lerSelecaoGrupos().catch(() => null);
    const nomesCtx = await nomesConhecidosMapas(selecao);
    const itens: any[] = [];
    const vistos = new Set<string>();
    for (const [jid, grupo] of gruposEstado.entries()) {
      if (selecao?.configurada && !selecao.jids.has(jid)) continue;
      const proc = processarMensagens(
        grupo.mensagens,
        await configMotorDoPainel(),
        contextoDoGrupo(selecao, jid, nomesCtx, await empreendimentosDoGrupo(jid), await lerLotesPorEmpreendimentoCadastro().catch(() => lotesCadastroMemoria))
      );
      for (const item of proc.revisao) {
        const chave = `${jid}:${item.mensagemId}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        itens.push({
          id: chave,
          grupoJid: jid,
          mensagemId: item.mensagemId,
          remetenteNome: item.remetenteNome || null,
          texto: item.textoOriginal,
          dataHora:
            item.dataHora instanceof Date
              ? item.dataHora.toISOString()
              : item.dataHora,
          motivo: item.motivo,
          ...(item.candidatos ? { candidatos: item.candidatos } : {}),
        });
      }
    }
    // Marcações DESFEITAS por mensagem apagada (23/12/2026): o
    // motor ignora a mensagem apagada, então ela nunca apareceria
    // aqui pela memória — quem sinaliza é o registro gravado
    // (resultado tipo "revisao", motivo "mensagem_apagada", gravado
    // por processarMensagemApagada). Mescla best-effort: sem banco,
    // a lista segue só com a memória.
    try {
      const supabaseRev = clienteServicoSupabase();
      const donoRev = await resolverUsuarioDonoMonitoramento().catch(
        () => null
      );
      if (supabaseRev && donoRev) {
        const { data } = await supabaseRev
          .from("mon_mensagens")
          .select(
            "grupo_jid, mensagem_id, remetente_nome, texto_original, recebida_em, resultado"
          )
          .eq("user_id", donoRev)
          .eq("tipo_midia", "apagada")
          .order("recebida_em", { ascending: false })
          .limit(500);
        for (const r of (data || []) as any[]) {
          const resultado: any = r.resultado || {};
          if (
            resultado.tipo !== "revisao" ||
            resultado.motivo !== "mensagem_apagada"
          )
            continue;
          if (selecao?.configurada && !selecao.jids.has(r.grupo_jid))
            continue;
          const chave = `${r.grupo_jid}:${r.mensagem_id}`;
          if (vistos.has(chave)) continue;
          vistos.add(chave);
          itens.push({
            id: chave,
            grupoJid: r.grupo_jid,
            mensagemId: r.mensagem_id,
            remetenteNome: r.remetente_nome || null,
            texto: r.texto_original || "",
            dataHora: r.recebida_em,
            motivo: "mensagem_apagada",
            ...(typeof resultado.chave === "string" && resultado.chave
              ? { chave: resultado.chave }
              : {}),
            ...(typeof resultado.empreendimento === "string" &&
            resultado.empreendimento
              ? { empreendimento: resultado.empreendimento }
              : {}),
          });
        }
      }
    } catch {
      /* best-effort: a revisão da memória já foi montada */
    }
    itens.sort((a, b) => String(b.dataHora).localeCompare(String(a.dataHora)));
    return res.json({ ok: true, itens });
  });

  router.post("/monitoramento/webhook", async (req: any, res: any) => {
    if (!process.env.MONITORAMENTO_WEBHOOK_SECRET) {
      return res.status(503).json({
        error:
          "Monitoramento não configurado no servidor: falta MONITORAMENTO_WEBHOOK_SECRET.",
      });
    }
    if (!segredoConfere(req)) {
      return res.status(401).json({ error: "Segredo do webhook inválido." });
    }

    const evento = req.body?.event;
    // Indicador de conexão (23/12/2026): connection.update com a
    // sessão aberta prova que a conexão está de pé — atualiza o
    // carimbo de "última conexão" e segue ignorado pro motor.
    if (evento === "connection.update" || evento === "CONNECTION_UPDATE") {
      const state =
        req.body?.data?.state ||
        req.body?.data?.connection?.state ||
        req.body?.state;
      if (state === "open") await registrarConexaoAberta();
      return res.json({ ok: true, ignorado: "evento_nao_monitorado", evento });
    }
    const apagadas = extrairApagadasEvolution(req.body);
    // Edição (28/12/2026): a Evolution atual entrega a mensagem
    // editada no evento messages.edited — sem extrair aqui, o
    // portão abaixo a descartava como "evento_nao_monitorado" e
    // a marcação ficava com o texto original pra sempre.
    const edicoes = apagadas.length ? [] : extrairEdicoesEvolution(req.body);
    // Recibos e ligações (26/12/2026): não são mensagem — gravam e saem.
    const recibos = apagadas.length || edicoes.length ? [] : extrairRecibos(req.body);
    if (recibos.length) await extras.gravarRecibos(recibos).catch(() => {});
    const ligacoes = extrairLigacoes(req.body);
    if (ligacoes.length) await extras.tratarLigacoes(ligacoes).catch(() => {});
    if (recibos.length || ligacoes.length) {
      if (recibos.length && !depoisDaResposta(() => avisarTelas([{ event: "recibo" }]))) await avisarTelas([{ event: "recibo" }]);
      return res.json({ ok: true, recibos: recibos.length, ligacoes: ligacoes.length });
    }
    if (evento && evento !== "messages.upsert" && apagadas.length === 0 && edicoes.length === 0) {
      const nome = String(evento).slice(0, 40);
      eventosNaoUsados[nome] = (eventosNaoUsados[nome] || 0) + 1;
      return res.json({ ok: true, ignorado: "evento_nao_monitorado", evento });
    }
    // Mensagem chegando = sessão aberta por definição (a Evolution
    // só entrega mensagem com o WhatsApp conectado): alimenta o
    // mesmo carimbo do indicador (com freio de 1 gravação/minuto).
    await registrarConexaoAberta();

    const mensagens = apagadas.length
      ? apagadas
      : edicoes.length
        ? edicoes
        : extrairMensagensEvolution(req.body);
    const resultados: any[] = [];
    const avisos: AvisoTela[] = [];
    let clientesRegistradas = 0;

    // Filtro da seleção do Rafael (aba Monitor → Grupos): com a
    // seleção salva, SÓ os grupos marcados são processados. Sem
    // seleção salva, mantém o comportamento original (todos).
    const selecao = await lerSelecaoGrupos().catch(() => null);

    for (const m of mensagens) {
      // ── REAÇÃO (23/12/2026): não é bolha nem marcação — aplica
      // o emoji (ou a remoção) na mensagem alvo e segue. Vale pra
      // grupo e pra cliente, fora do filtro da seleção (a mensagem
      // alvo já passou por ele quando chegou).
      if (m.reacao) {
        await registrarReacao(
          m.grupoJid,
          m.reacao.alvoId,
          m.deMim ? "conta" : m.remetenteJid || m.grupoJid,
          m.remetenteNome,
          m.reacao.emoji,
          !!m.deMim
        ).catch(() => {});
        resultados.push({
          mensagemId: m.mensagemId,
          grupoJid: m.grupoJid,
          reacao: { alvo: m.reacao.alvoId, emoji: m.reacao.emoji },
        });
        continue;
      }
      // ── EDIÇÃO DE MENSAGEM (23/12/2026): também não é bolha —
      // o evento tem ID próprio, mas quem muda é a mensagem
      // ORIGINAL: texto novo nela e extração rodada de novo. O
      // evento em si NÃO entra no histórico nem vira registro.
      if (m.edicao) {
        const aplicada = await reprocessarMensagemEditada(m).catch(
          () => false
        );
        // Tabelas mon_* (23/12/2026): a mensagem ORIGINAL foi
        // reclassificada — sincroniza a marcação dela (nova
        // classificação grava; a antiga, se não vale mais, vira
        // "corrigida" sem sumir).
        await sincronizarMensagemMon(`${m.grupoJid}:${m.edicao.alvoId}`);
        resultados.push({
          mensagemId: m.mensagemId,
          grupoJid: m.grupoJid,
          edicao: { alvo: m.edicao.alvoId, aplicada },
        });
        continue;
      }
      // ── MENSAGEM APAGADA NO WHATSAPP (23/12/2026): protocolMessage
      // REVOKE — também NÃO é bolha: o evento tem ID próprio, mas
      // quem muda é a mensagem ORIGINAL (a de protocolMessage.key.id,
      // que a extração entrega em citadaId): ela ganha o selo de
      // apagada e, se tinha gerado marcação, a marcação é DESFEITA
      // e sinalizada na Revisão. Antes o evento caía no fluxo comum
      // e virava uma linha solta (a das 08:46 de 23/12, do Max Igor),
      // enquanto a original seguia normal — a venda apagada
      // continuava contando no mapa em silêncio.
      if (m.apagada) {
        // GANCHO DO AGENTE AO VIVO (Fase 2, 23/12/2026): a linha
        // do ALVO é lida ANTES de o desfazer reescrever o
        // resultado dela — é o resultado anterior que diz se ela
        // era marcação. A leitura dispara sem bloquear o fluxo e
        // a decisão (desfazer + Revisão) é registrada no log pela
        // mesma camada das outras mensagens, em fire-and-forget.
        const linhaAlvoPromise = m.citadaId
          ? buscarLinhaMensagem(m.grupoJid, m.citadaId).catch(() => null)
          : Promise.resolve(null);
        const aplicada = await processarMensagemApagada(m).catch(
          () => false
        );
        void (async () => {
          const linha: any = await linhaAlvoPromise;
          const tipo = linha?.resultado?.tipo;
          await registrarDecisoesAgenteAoVivo({
            grupoJid: m.grupoJid,
            mensagemId: m.citadaId || m.mensagemId,
            selecao: await lerSelecaoGrupos().catch(() => null),
            apagadaQueEraMarcacao: tipo === "marcacao" || tipo === "venda",
          });
        })().catch(() => {});
        // Tabelas mon_* (23/12/2026): o alvo teve o resultado
        // reescrito por processarMensagemApagada (marcação
        // desfeita → revisão) — sincroniza: a marcação vira
        // "cancelada" e o alerta de revisão abre, sem apagar a
        // linha de histórico.
        if (m.citadaId) {
          await sincronizarMensagemMon(`${m.grupoJid}:${m.citadaId}`);
        }
        resultados.push({
          mensagemId: m.mensagemId,
          grupoJid: m.grupoJid,
          revogada: { alvo: m.citadaId || null, aplicada },
        });
        continue;
      }
      // ── Conversa de CLIENTE (1:1): só REGISTRA (não passa pelo
      // motor, não entra na seleção de grupos). A leitura dela é
      // gated por permissão nas rotas /whatsapp/*.
      if (m.ehCliente) {
        let conv = clientesEstado.get(m.grupoJid);
        if (!conv) {
          conv = { mensagens: [], ids: new Set<string>() };
          clientesEstado.set(m.grupoJid, conv);
        }
        if (conv.ids.has(m.mensagemId)) {
          resultados.push({
            mensagemId: m.mensagemId,
            conversaCliente: true,
            ignorada: "duplicada",
          });
          continue;
        }
        conv.ids.add(m.mensagemId);
        totalClientesRecebidas++;
        clientesRegistradas++;
        conv.mensagens.push({
          mensagemId: m.mensagemId,
          remetenteNome: m.remetenteNome,
          texto: m.texto,
          tipoMidia: m.tipoMidia,
          dataHora: m.dataHora,
          deMim: !!m.deMim,
        });
        if (conv.mensagens.length > 5000) {
          conv.mensagens.splice(0, conv.mensagens.length - 5000);
        }
        deMimPorMensagem.set(chaveDeMim(m.grupoJid, m.mensagemId), !!m.deMim);
        // Documento de cliente: guarda os bytes NA CHEGADA — a
        // conversa 1:1 não passa pela fila de PDFs, e sem a cópia
        // a prévia dependeria da Evolution estar de pé.
        if (m.tipoMidia === "documento") {
          await guardarBytesDocumentoChegada(m).catch(() => false);
        }
        const persistida = await persistirMensagemBruta({
          id: `${m.grupoJid}:${m.mensagemId}`,
          grupoJid: m.grupoJid,
          mensagemId: m.mensagemId,
          remetenteJid: m.remetenteJid,
          remetenteNome: m.remetenteNome,
          texto: m.texto,
          tipoMidia: m.tipoMidia,
          recebidaEm: m.dataHora,
          deMim: !!m.deMim,
          resultado: {
            tipo: "conversa_cliente",
            // Documento de cliente não passa pela fila: nome/tipo
            // do arquivo vão no resultado pra bolha reconhecer PDF
            // pelo TIPO (Frente 1, 23/12/2026).
            ...(m.tipoMidia === "documento" && m.documentoBruto?.fileName
              ? { nomeArquivo: m.documentoBruto.fileName }
              : {}),
            ...(m.tipoMidia === "documento" && m.documentoBruto?.mimeType
              ? { mimeType: m.documentoBruto.mimeType }
              : {}),
          },
        });
        resultados.push({
          mensagemId: m.mensagemId,
          conversaCliente: true,
          registrada: true,
          persistidaNoBanco: persistida,
        });
        continue;
      }
      if (selecao?.configurada && !selecao.jids.has(m.grupoJid)) {
        // ABA WHATSAPP (22/12/2026): grupo ACEITO na aba mas FORA da
        // seleção do Monitor → a mensagem bruta é REGISTRADA pra
        // conversa da aba (sem motor de marcações, sem fila de PDFs,
        // sem revisão) — o mesmo tratamento das conversas de
        // clientes. O Monitoramento não muda em nada com isto.
        const aceites = await lerAceitesWhatsapp().catch(() => null);
        if (aceites && aceites.grupos.includes(m.grupoJid)) {
          const grupo = estadoDoGrupo(m.grupoJid);
          if (grupo.ids.has(m.mensagemId)) {
            resultados.push({
              mensagemId: m.mensagemId,
              grupoJid: m.grupoJid,
              ignorada: "duplicada",
            });
            continue;
          }
          grupo.ids.add(m.mensagemId);
          totalRegistradasAbaWhatsapp++;
          deMimPorMensagem.set(chaveDeMim(m.grupoJid, m.mensagemId), !!m.deMim);
          grupo.mensagens.push({
            id: m.mensagemId,
            grupoId: m.grupoJid,
            remetenteNome: m.remetenteNome,
            remetenteJid: m.remetenteJid,
            texto: m.texto,
            dataHora: m.dataHora,
            citadaId: m.citadaId,
            apagada: m.apagada,
          });
          if (grupo.mensagens.length > 5000) {
            grupo.mensagens.splice(0, grupo.mensagens.length - 5000);
          }
          // Documento de grupo aceito só na aba: guarda os bytes
          // NA CHEGADA (este fluxo não passa pela fila de PDFs).
          if (m.tipoMidia === "documento") {
            await guardarBytesDocumentoChegada(m).catch(() => false);
          }
          const persistida = await persistirMensagemBruta({
            id: `${m.grupoJid}:${m.mensagemId}`,
            grupoJid: m.grupoJid,
            mensagemId: m.mensagemId,
            remetenteJid: m.remetenteJid,
            remetenteNome: m.remetenteNome,
            texto: m.texto,
            tipoMidia: m.tipoMidia,
            recebidaEm: m.dataHora,
            deMim: !!m.deMim,
            resultado: {
              tipo: "conversa_grupo",
              ...(m.citadaId ? { citadaId: m.citadaId } : {}),
              // Idem cliente: documento de grupo só-da-aba guarda
              // nome/tipo no resultado (Frente 1, 23/12/2026).
              ...(m.tipoMidia === "documento" && m.documentoBruto?.fileName
                ? { nomeArquivo: m.documentoBruto.fileName }
                : {}),
              ...(m.tipoMidia === "documento" && m.documentoBruto?.mimeType
                ? { mimeType: m.documentoBruto.mimeType }
                : {}),
            },
          });
          resultados.push({
            mensagemId: m.mensagemId,
            grupoJid: m.grupoJid,
            registradaAbaWhatsapp: true,
            persistidaNoBanco: persistida,
          });
          continue;
        }
        totalIgnoradasGrupoNaoSelecionado++;
        resultados.push({
          mensagemId: m.mensagemId,
          grupoJid: m.grupoJid,
          ignorada: "grupo_nao_selecionado",
        });
        continue;
      }
      const grupo = estadoDoGrupo(m.grupoJid);
      if (grupo.ids.has(m.mensagemId)) {
        totalIgnoradasDuplicadas++;
        resultados.push({ mensagemId: m.mensagemId, ignorada: "duplicada" });
        continue;
      }
      grupo.ids.add(m.mensagemId);
      totalRecebidas++;
      deMimPorMensagem.set(chaveDeMim(m.grupoJid, m.mensagemId), !!m.deMim);

      const entrada: MensagemEntrada = {
        id: m.mensagemId,
        grupoId: m.grupoJid,
        remetenteNome: m.remetenteNome,
        remetenteJid: m.remetenteJid,
        texto: m.texto,
        dataHora: m.dataHora,
        citadaId: m.citadaId,
        apagada: m.apagada,
      };
      grupo.mensagens.push(entrada);
      if (grupo.mensagens.length > 5000) {
        grupo.mensagens.splice(0, grupo.mensagens.length - 5000);
      }

      // Roda o motor sobre o histórico do grupo (deduplicado por ID, por
      // citação e sem mensagens apagadas). A marcação é localizada pelo
      // mensagemId — uma mensagem pode gerar várias (vários lotes).
      // Grupo MULTI (22/12/2026): o motor só marca se a mensagem
      // identificar o empreendimento; senão, a mensagem cai na lista
      // de REVISÃO do processamento (nada é marcado).
      // O servidor dorme e acorda (e pode ter mais de uma cópia no ar): a
      // memória não tem a conversa inteira. Mensagem com lote é lida junto
      // das últimas 48h gravadas no banco.
      const historicoGrupo =
        /\d/.test(m.texto || "") && /\b(L(OTES?|TS?)?|Q(UADRAS?|D)?)[\b\s.\d]/i.test(m.texto || "")
          || soDizVendido(m.texto || "")
          ? await historicoComBanco(m.grupoJid, grupo.mensagens)
          : grupo.mensagens;
      const processamento = processarMensagens(
        historicoGrupo,
        await configMotorDoPainel(),
        contextoDoGrupo(
          selecao,
          m.grupoJid,
          await nomesConhecidosMapas(selecao),
          await empreendimentosDoGrupo(m.grupoJid),
          await lerLotesPorEmpreendimentoCadastro().catch(
            () => lotesCadastroMemoria
          )
        )
      );
      const lerMarcacoes = (await lerAjustesMonitor()).grupos[m.grupoJid]?.ler !== false;
      const marcacao = lerMarcacoes ? processamento.marcacoes.find(
        (x) => x.mensagemId === m.mensagemId
      ) : undefined;
      const itemRevisao = lerMarcacoes ? processamento.revisao.find(
        (x) => x.mensagemId === m.mensagemId
      ) : undefined;
      // Fila de PDFs: documento PDF (de grupo já filtrado pela
      // seleção) é baixado da Evolution e guardado no Storage; os
      // metadados da fila acompanham a persistência da mensagem.
      const documentoFila = mensagemEhPdf(m) ? await enfileirarPdf(m) : undefined;
      // Documento que NÃO é PDF de mapa (não entra na fila): os
      // bytes vão pro cache de mídia na chegada, pra prévia e
      // download não dependerem da conexão depois.
      if (m.tipoMidia === "documento" && !documentoFila) {
        await guardarBytesDocumentoChegada(m).catch(() => false);
      }

      const persistida = await persistirMensagemBruta({
        id: `${m.grupoJid}:${m.mensagemId}`,
        grupoJid: m.grupoJid,
        mensagemId: m.mensagemId,
        remetenteJid: m.remetenteJid,
        remetenteNome: m.remetenteNome,
        texto: m.texto,
        tipoMidia: m.tipoMidia,
        recebidaEm: m.dataHora,
        deMim: !!m.deMim,
        documento: documentoFila
          ? (documentoFila as unknown as Record<string, unknown>)
          : undefined,
        resultado: marcacao
          ? {
              tipo: marcacao.tipo,
              confianca: marcacao.confianca,
              chave: marcacao.chave,
              ...lotesDoResultado(processamento, m.mensagemId),
              ...(marcacao.empreendimento
                ? { empreendimento: marcacao.empreendimento }
                : {}),
              // Reserva de quadra DEDUZIDA do cadastro (23/12/2026):
              // a flag viaja no resultado pra ficar visível no Painel
              // como reserva aguardando confirmação — nunca venda.
              ...(marcacao.quadraDeduzida
                ? { origem: "quadra_deduzida" }
                : {}),
              ...(m.citadaId ? { citadaId: m.citadaId } : {}),
            }
          : itemRevisao
            ? {
                // Área de revisão: texto/remetente/grupo/hora ficam na
                // própria linha de mon_mensagens pra classificação manual.
                tipo: "revisao",
                motivo: itemRevisao.motivo,
                ...(itemRevisao.candidatos
                  ? { candidatos: itemRevisao.candidatos }
                  : {}),
                ...(m.citadaId ? { citadaId: m.citadaId } : {}),
              }
            : {
                tipo: m.apagada
                  ? "apagada"
                  : m.tipoMidia === "documento"
                    ? "documento_mapa"
                    : "sem_marcacao",
                ...(m.citadaId ? { citadaId: m.citadaId } : {}),
              },
      });

      // REGRA DO MAPA MAIS NOVO (23/12/2026): identificou o
      // empreendimento do PDF → os pendentes mais antigos do
      // mesmo empreendimento saem da fila como "substituido"
      // (e, se já havia um mais novo, quem sai é a própria chegada).
      let mapasAfetados: string[] = [];
      if (documentoFila?.empreendimento && persistida) {
        const regra = await aplicarRegraMapaMaisNovo({
          empreendimento: documentoFila.empreendimento,
          grupoJid: m.grupoJid,
          mensagemId: m.mensagemId,
          recebidaEm: m.dataHora,
          nomeArquivo: documentoFila.nomeArquivo,
        }).catch(() => null);
        mapasAfetados = regra?.atualizados || [];
      }

      // GANCHO DO AGENTE AO VIVO (Fase 2, 23/12/2026): a camada
      // de decisão (server/agenteMotor.ts) roda sobre as saídas
      // DESTA mensagem — marcação, revisão e/ou PDF — e registra
      // as decisões no log do servidor. Fire-and-forget com
      // catch: a decisão do agente nunca atrasa nem quebra o
      // webhook, e quem APLICA segue sendo este pipeline.
      // Relógio único (23/12/2026): o prazo da reserva que o
      // agente usa é o da config persistida do Painel (leitura
      // com cache de 30s; sem leitura, undefined → fallback 24h).
      const prazoAgente = await prazoReservaHorasDoPainel().catch(
        () => undefined
      );
      void registrarDecisoesAgenteAoVivo({
        grupoJid: m.grupoJid,
        mensagemId: m.mensagemId,
        selecao,
        duracaoReservaHoras: prazoAgente,
        marcacao: marcacao
          ? {
              mensagemId: marcacao.mensagemId,
              ...(marcacao.empreendimento
                ? { empreendimento: marcacao.empreendimento }
                : {}),
              quadra: marcacao.quadra,
              lote: marcacao.lote,
              chave: marcacao.chave,
              tipo: marcacao.tipo,
              clienteNome: marcacao.clienteNome,
              corretorNome: marcacao.corretorNome,
            }
          : null,
        revisao: itemRevisao ? { motivo: itemRevisao.motivo } : null,
        marcacoesAtivasDoLote: marcacao
          ? processamento.marcacoes
              .filter((x) => x.chave === marcacao.chave)
              .map((x) => ({
                mensagemId: x.mensagemId,
                clienteNome: x.clienteNome,
                tipo: x.tipo,
              }))
          : [],
        pdf: documentoFila
          ? {
              empreendimentoIdentificado:
                documentoFila.empreendimento ?? null,
              nomeArquivo: documentoFila.nomeArquivo,
            }
          : null,
      }).catch(() => {});

      // PERSISTÊNCIA NAS TABELAS mon_* (rodada 23/12/2026): a
      // classificação desta mensagem é derivada e gravada em
      // mon_marcacoes / mon_alertas / mon_mapas_versoes /
      // mon_historico — não vive mais só no `resultado`. Só com
      // a mensagem bruta persistida (a linha-mãe das FKs). O
      // cliente da marcação entra SÓ na derivação (o `resultado`
      // gravado segue o formato de sempre); o status do lote no
      // cadastro alimenta o alerta de divergência.
      if (persistida) {
        await (async () => {
          // "await": no servidor da Vercel, o que fica solto depois da
          // resposta pode ser interrompido no meio.
          const status = marcacao
            ? await statusLoteCadastroDaMarcacao(marcacao)
            : null;
          await persistirDerivacaoDaMensagem({
            linha: {
              id: `${m.grupoJid}:${m.mensagemId}`,
              grupo_jid: m.grupoJid,
              mensagem_id: m.mensagemId,
              remetente_jid: m.remetenteJid,
              remetente_nome: m.remetenteNome,
              texto_original: m.texto,
              tipo_midia: m.tipoMidia,
              recebida_em: m.dataHora.toISOString(),
              resultado: marcacao
                ? {
                    tipo: marcacao.tipo,
                    confianca: marcacao.confianca,
                    chave: marcacao.chave,
                    ...lotesDoResultado(processamento, m.mensagemId),
                    ...(marcacao.empreendimento
                      ? { empreendimento: marcacao.empreendimento }
                      : {}),
                    ...(marcacao.clienteNome
                      ? { clienteNome: marcacao.clienteNome }
                      : {}),
                    ...(marcacao.quadraDeduzida
                      ? { origem: "quadra_deduzida" }
                      : {}),
                  }
                : itemRevisao
                  ? {
                      tipo: "revisao",
                      motivo: itemRevisao.motivo,
                      ...(itemRevisao.candidatos
                        ? { candidatos: itemRevisao.candidatos }
                        : {}),
                    }
                  : {
                      tipo: m.apagada
                        ? "apagada"
                        : m.tipoMidia === "documento"
                          ? "documento_mapa"
                          : "sem_marcacao",
                    },
              ...(documentoFila
                ? {
                    documento:
                      documentoFila as unknown as Record<string, unknown>,
                  }
                : {}),
            },
            marcacoesDoLote: marcacao
              ? processamento.marcacoes
                  .filter(
                    (x) =>
                      x.chave === marcacao.chave &&
                      (x.empreendimento || "") ===
                        (marcacao.empreendimento || "") &&
                      x.estado === "aguardando_confirmacao" &&
                      // Marcação de mais de 24h já venceu: não é repetido.
                      marcacao.dataHora.getTime() - x.dataHora.getTime() <
                        (prazoAgente ?? 24) * 3600_000
                  )
                  .map((x) => ({
                    mensagemId: x.mensagemId,
                    clienteNome: x.clienteNome,
                    corretorNome: x.corretorNome,
                  }))
              : undefined,
            statusLoteCadastro: status,
            prazoReservaHoras: prazoAgente,
          });
          // MECANISMO (23/12/2026): com a derivação gravada, a
          // marcação DESCE pra bolinha do cadastro (descida
          // automática) e o mapa novo é LIDO no servidor e
          // reconcilia as marcações. Mesma IIFE de persistência:
          // a ordem (derivar → descer/ler) é a garantia.
          const pedidos = processamento.liberacoes.filter(
            (x) => x.mensagemId === m.mensagemId
          );
          if (pedidos.length) {
            await liberarMon(
              pedidos.map((x) => ({
                origemLinhaId: `${m.grupoJid}:${x.origemMensagemId}`,
                chave: x.chave,
                tipo: x.tipo,
              })),
              m.mensagemId
            );
          }
          if (marcacao) {
            await aplicarDescidaMon(`${m.grupoJid}:${m.mensagemId}`);
          }
          // O mapa só é lido agora se ele ligou a automática; nos outros
          // modos a tela recebe o aviso de mapa novo e espera.
          if (documentoFila?.empreendimento && !nomeDeArquivoNaoEMapa(documentoFila.nomeArquivo)) {
            for (const a of await mapasDoPdf(documentoFila.empreendimento).catch(() => [])) {
              avisos.push({ event: "mapa", payload: { emp: a.emp } });
              if (a.auto && (await atualizarMapaDoGrupo(a.emp).catch(() => null))?.estado === "atualizado") avisos.push({ event: "mapa_lido", payload: { emp: a.emp } });
            }
          }
        })().catch(() => {});
      }

      // Versões que a regra do mapa mais novo substituiu nesta
      // chegada (incl. a própria, se chegou já superada)
      // acompanham o status em mon_mapas_versoes.
      for (const idAfetado of mapasAfetados) {
        void sincronizarMensagemMon(idAfetado);
      }

      resultados.push({
        mensagemId: m.mensagemId,
        grupoJid: m.grupoJid,
        tipoMidia: m.tipoMidia,
        ...(m.apagada ? { ignorada: "apagada" } : {}),
        marcacao: marcacao
          ? {
              tipo: marcacao.tipo,
              quadra: marcacao.quadra,
              lote: marcacao.lote,
              cliente: marcacao.clienteNome,
              confianca: marcacao.confianca,
              estado: marcacao.estado,
              ...(marcacao.empreendimento
                ? { empreendimento: marcacao.empreendimento }
                : {}),
            }
          : null,
        ...(itemRevisao
          ? {
              revisao: {
                motivo: itemRevisao.motivo,
                ...(itemRevisao.candidatos
                  ? { candidatos: itemRevisao.candidatos }
                  : {}),
              },
            }
          : {}),
        persistidaNoBanco: persistida,
        ...(documentoFila
          ? {
              pdf: {
                enfileirado: true,
                arquivoSalvo: documentoFila.arquivoSalvo,
                nomeArquivo: documentoFila.nomeArquivo,
                ...(documentoFila.erroDownload
                  ? { erroDownload: documentoFila.erroDownload }
                  : {}),
              },
            }
          : {}),
      });
    }

    if (resultados.some((r) => r.ignorada !== "duplicada")) avisos.push({ event: "mensagem" });
    if (apagadas.length || edicoes.length || resultados.some((r) => r.marcacao || r.revisao)) avisos.push({ event: "marcacao" });
    if (!depoisDaResposta(() => avisarTelas(avisos))) await avisarTelas(avisos);
    await tarefasDoMonitoramento(
      await prazoReservaHorasDoPainel().catch(() => undefined)
    );
    return res.json({
      ok: true,
      // "recebidas" mantém o significado histórico: mensagens de
      // GRUPO extraídas do evento. As de cliente vão no campo próprio.
      recebidas: mensagens.filter((m) => !m.ehCliente).length,
      clientesRegistradas,
      resultados,
    });
  });

  // ══════════════════════════════════════════════════════════════
  // TELA DE WHATSAPP DO MONITORAMENTO (22/12/2026, desenho fechado
  // com o Rafael em 22/12/2026 07:53 + 16:55–16:57):
  // - Lista de conversas: SÓ os grupos selecionados + as conversas
  //   de clientes (1:1) — estas, só pra quem tem a permissão.
  // - Responder nos grupos: só quem o admin liberar, grupo a grupo;
  //   com trava do lote já vendido (confere no cadastro antes).
  // - Modo colar: interpreta a conversa colada e APLICA (grava) só
  //   quando o usuário manda aplicar.
  // As checagens de permissão são feitas AQUI, no servidor — a tela
  // só reflete o que a API devolve.
  // ══════════════════════════════════════════════════════════════

  function exigirUsuario(req: any, res: any): UsuarioResolvidoMon | null {
    if (!getUser) {
      res.status(503).json({
        error: "Autenticação não ligada neste servidor para a tela de WhatsApp.",
      });
      return null;
    }
    const u = getUser(req);
    if (!u) {
      res.status(401).json({ error: "Não autenticado." });
      return null;
    }
    return u;
  }

  // ── Permissões da tela de WhatsApp ──────────────────────────
  // Ver clientes (1:1): chave NOVA no permissions do local_users
  // (o mesmo modelo de permissões por seção do app), ligada/
  // desligada pelo admin na tela de permissões do Monitor.
  const CHAVE_PERM_VER_CLIENTES = "monitoramento_clientes";
  // Responder por grupo: mapa { grupoJid: [userIds] } na config
  // compartilhada (o mesmo cofre da seleção de grupos).
  const CHAVE_RESPONDER = "monitoramentoWhatsappResponder";
  let responderCache: { valor: Record<string, string[]>; expira: number } | null =
    null;
  let responderMemoria: Record<string, string[]> = {};

  async function lerResponder(forcar = false): Promise<Record<string, string[]>> {
    const agora = Date.now();
    if (!forcar && responderCache && responderCache.expira > agora) {
      return responderCache.valor;
    }
    let valor: Record<string, string[]> = responderMemoria;
    const cfg = await lerConfigCompartilhada();
    const bruto: any = cfg?.[CHAVE_RESPONDER];
    if (bruto && typeof bruto === "object") {
      valor = {};
      for (const [jid, lista] of Object.entries(bruto)) {
        if (Array.isArray(lista)) {
          valor[jid] = lista.filter(
            (x: unknown): x is string => typeof x === "string" && !!x
          );
        }
      }
    }
    responderCache = { valor, expira: agora + 30_000 };
    return valor;
  }

  async function podeVerClientes(u: UsuarioResolvidoMon): Promise<boolean> {
    if (u.isAdmin) return true;
    try {
      const row = await localUsersService.findById(u.id);
      return row?.permissions?.[CHAVE_PERM_VER_CLIENTES] === true;
    } catch {
      return false;
    }
  }

  function podeResponderEm(
    u: UsuarioResolvidoMon,
    mapa: Record<string, string[]>,
    jid: string
  ): boolean {
    if (u.isAdmin) return true;
    return Array.isArray(mapa[jid]) && mapa[jid].includes(u.id);
  }

  // ── Registros de mensagens (banco ou memória) ───────────────
  interface RegistroMensagem {
    chave: string;
    jid: string;
    mensagemId: string;
    remetenteNome?: string;
    remetenteJid?: string;
    texto: string;
    tipoMidia: string;
    em: string;
    deMim: boolean;
    resultadoTipo?: string;
    /** Transcrição do áudio (Groq) já gravada junto da mensagem
     *  (resultado.transcricao) — a bolha mostra sem retranscrever. */
    transcricao?: string;
    /** Nome do arquivo de um documento (coluna documento da fila). */
    nomeArquivo?: string;
    /** Tipo (mimetype) do documento (coluna documento da fila) —
     *  é o que diz se um documento É PDF mesmo sem nome de arquivo
     *  (Frente 1, 23/12/2026: a bolha da conversa reconhecia PDF só
     *  pelo nome e documento sem nome caía no "sem visualização"). */
    mimeArquivo?: string;
    /** Mensagem que ESTA cita (stanzaId do WhatsApp), quando há. */
    citadaId?: string;
    /** Citação gravada nas respostas enviadas pela tela. */
    citadaInfo?: { id: string; autor?: string; texto: string };
    /** Mensagem editada depois de enviada (selo "editada"). */
    editada?: boolean;
    /** Tipo que a mensagem tinha antes de ser apagada. */
    tipoAntes?: string;
    /** Reações na mensagem (23/12/2026): uma por pessoa; deMim =
     *  reação da própria conta conectada. No banco mora em
     *  resultado.reacoes ({ [remetenteJid|"conta"]: {emoji, nome,
     *  deConta} }); em memória, no mapa reacoesPorMensagem. */
    reacoes?: Array<{ emoji: string; nome?: string; deMim: boolean }>;
  }

  /** Mensagens editadas nesta sessão (registros em memória não têm
   *  onde guardar a marca; no banco ela vai em resultado.editada). */
  const editadasPorMensagem = new Map<string, boolean>();

  /** Reações desta sessão: `${jid}:${alvoId}` → remetenteChave →
   *  { emoji, nome, deConta }. remetenteChave = "conta" pra reação
   *  da própria conta conectada; senão o JID de quem reagiu. */
  const reacoesPorMensagem = new Map<
    string,
    Map<string, { emoji: string; nome?: string; deConta?: boolean }>
  >();

  /** Aplica uma reação (emoji "" remove) na memória E no banco
   *  (resultado.reacoes da linha alvo, read-modify-write). */
  async function registrarReacao(
    jid: string,
    alvoId: string,
    remetenteChave: string,
    remetenteNome: string | undefined,
    emoji: string,
    deConta: boolean
  ): Promise<void> {
    const chave = `${jid}:${alvoId}`;
    let mapa = reacoesPorMensagem.get(chave);
    if (!mapa) {
      mapa = new Map();
      reacoesPorMensagem.set(chave, mapa);
    }
    if (emoji) {
      mapa.set(remetenteChave, {
        emoji,
        ...(remetenteNome ? { nome: remetenteNome } : {}),
        ...(deConta ? { deConta: true } : {}),
      });
    } else {
      mapa.delete(remetenteChave);
    }
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) return;
    const { data } = await supabase
      .from("mon_mensagens")
      .select("id, resultado")
      .eq("user_id", userId)
      .eq("grupo_jid", jid)
      .eq("mensagem_id", alvoId)
      .maybeSingle();
    if (!data) return;
    const resultado: any = (data as any).resultado || {};
    const reacoes: Record<string, any> = { ...(resultado.reacoes || {}) };
    if (emoji) {
      reacoes[remetenteChave] = {
        emoji,
        ...(remetenteNome ? { nome: remetenteNome } : {}),
        ...(deConta ? { deConta: true } : {}),
      };
    } else {
      delete reacoes[remetenteChave];
    }
    resultado.reacoes = reacoes;
    await supabase
      .from("mon_mensagens")
      .update({ resultado })
      .eq("id", (data as any).id);
  }

  /** Reações de uma mensagem a partir do mapa em memória. */
  function reacoesDaMemoria(
    jid: string,
    mensagemId: string
  ): RegistroMensagem["reacoes"] {
    const mapa = reacoesPorMensagem.get(`${jid}:${mensagemId}`);
    if (!mapa || mapa.size === 0) return undefined;
    return [...mapa.values()].map((r) => ({
      emoji: r.emoji,
      ...(r.nome ? { nome: r.nome } : {}),
      deMim: r.deConta === true,
    }));
  }

  /** Bloco citado das respostas enviadas pela tela, nesta sessão
   *  (no banco ele vai em resultado.citada). */
  const citadasInfoPorMensagem = new Map<
    string,
    { id: string; autor?: string; texto: string }
  >();

  function registroDeLinhaDb(r: any): RegistroMensagem {
    const citadaBruta = r.resultado?.citada;
    return {
      chave: r.id,
      jid: r.grupo_jid,
      mensagemId: r.mensagem_id,
      remetenteNome: r.remetente_nome || undefined,
      remetenteJid: r.remetente_jid || undefined,
      texto: r.texto_original || "",
      tipoMidia: r.tipo_midia || "texto",
      em: r.recebida_em,
      deMim: r.resultado?.deMim === true,
      resultadoTipo:
        typeof r.resultado?.tipo === "string" ? r.resultado.tipo : undefined,
      transcricao:
        typeof r.resultado?.transcricao?.texto === "string" &&
        r.resultado.transcricao.texto
          ? r.resultado.transcricao.texto
          : undefined,
      nomeArquivo:
        typeof r.documento?.nomeArquivo === "string" && r.documento.nomeArquivo
          ? r.documento.nomeArquivo
          : typeof r.resultado?.nomeArquivo === "string" &&
              r.resultado.nomeArquivo
            ? r.resultado.nomeArquivo
            : undefined,
      mimeArquivo:
        typeof r.documento?.mimeType === "string" && r.documento.mimeType
          ? r.documento.mimeType
          : typeof r.resultado?.mimeType === "string" && r.resultado.mimeType
            ? r.resultado.mimeType
            : undefined,
      reacoes: (() => {
        const brutas = r.resultado?.reacoes;
        if (!brutas || typeof brutas !== "object") return undefined;
        const lista = Object.values(brutas as Record<string, any>)
          .filter((x) => x && typeof x.emoji === "string" && x.emoji)
          .map((x) => ({
            emoji: String(x.emoji),
            ...(typeof x.nome === "string" && x.nome
              ? { nome: String(x.nome) }
              : {}),
            deMim: x.deConta === true,
          }));
        return lista.length ? lista : undefined;
      })(),
      citadaId:
        typeof r.resultado?.citadaId === "string"
          ? r.resultado.citadaId
          : undefined,
      citadaInfo:
        citadaBruta && typeof citadaBruta === "object"
          ? {
              id: String(citadaBruta.id || ""),
              ...(typeof citadaBruta.autor === "string"
                ? { autor: citadaBruta.autor }
                : {}),
              texto: String(citadaBruta.texto || ""),
            }
          : undefined,
      editada: r.resultado?.editada === true,
      ...(typeof r.resultado?.tipoAntes === "string" ? { tipoAntes: r.resultado.tipoAntes } : {}),
    };
  }

  /** Últimas mensagens de TODAS as conversas (pro resumo da lista).
   *  null = persistência indisponível (a tela cai pra memória). */
  async function lerRegistrosRecentes(): Promise<RegistroMensagem[] | null> {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) return null;
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select(
        "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento"
      )
      .eq("user_id", userId)
      .order("recebida_em", { ascending: false })
      .limit(800);
    if (error || !data) return null;
    return data.map(registroDeLinhaDb);
  }

  // Nome e última mensagem de TODAS as conversas de clientes, sem
  // depender do recorte de 800 acima (ver indiceContatos.ts).
  const indiceContatos = criarIndiceContatos({
    async lerPagina(de, ate) {
      const supabase = clienteServicoSupabase();
      const userId = await resolverUsuarioDonoMonitoramento();
      if (!supabase || !userId) return [];
      const { data, error } = await supabase
        .from("mon_mensagens")
        .select("id, grupo_jid, recebida_em, remetente_nome, deMim:resultado->>deMim")
        .eq("user_id", userId)
        .like("grupo_jid", `%${SUFIXO_CLIENTE}`)
        .order("recebida_em", { ascending: false })
        .order("id", { ascending: false })
        .range(de, ate);
      // Página além do fim da tabela não é falha: é o fim.
      if (error?.code === "PGRST103") return [];
      if (error || !data) throw new Error("indice_contatos_indisponivel");
      return data as any[];
    },
    async lerContatosEvolution() {
      const base = evolutionBase();
      if (!base) return [];
      const r = await evolutionPost(
        `/chat/findContacts/${encodeURIComponent(base.instancia)}`,
        { where: {} },
        4000
      );
      if (!r.ok) throw new Error(`evolution_http_${r.status}`);
      return Array.isArray(r.json) ? r.json : [];
    },
  });

  /** Reação solta e aviso do WhatsApp sem texto não servem de prévia. */
  const temOQueMostrar = (r: RegistroMensagem) =>
    !!r.texto || !["outro", "reacao"].includes(r.tipoMidia);

  /** Mensagens recentes + a última de cada conversa de cliente que
   *  ficou fora do recorte: nenhuma conversa some da lista. */
  async function lerRegistrosDaLista(): Promise<RegistroMensagem[] | null> {
    const recentes = await lerRegistrosRecentes();
    if (!recentes) return null;
    try {
      const ids = await indiceContatos.ultimasForaDe(
        new Set(recentes.map((r) => r.jid))
      );
      const supabase = clienteServicoSupabase();
      if (!supabase) return recentes;
      // Grupo parado também fica fora do recorte (26/12/2026): traz as
      // últimas dele, senão a lista diz "Sem mensagens ainda".
      const dono = await resolverUsuarioDonoMonitoramento();
      const grupos = (await lerAceitesWhatsapp().catch(() => aceitesMemoria)).grupos;
      const uteis = new Set(recentes.filter(temOQueMostrar).map((r) => r.jid));
      const dosGrupos = await Promise.all(
        grupos.filter((j) => !uteis.has(j)).map(async (j) => {
          const { data } = await supabase
            .from("mon_mensagens")
            .select(
              "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento"
            )
            .eq("user_id", dono)
            .eq("grupo_jid", j)
            .order("recebida_em", { ascending: false })
            .limit(30);
          return (data || []).map(registroDeLinhaDb);
        })
      );
      const jaTem = new Set(recentes.map((r) => r.chave));
      recentes.push(...dosGrupos.flat().filter((r) => !jaTem.has(r.chave)));
      if (!ids.length) return recentes;
      const lotes: string[][] = [];
      for (let i = 0; i < ids.length; i += 80) lotes.push(ids.slice(i, i + 80));
      const extras = await Promise.all(
        lotes.map(async (lote) => {
          const { data } = await supabase
            .from("mon_mensagens")
            .select(
              "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento"
            )
            .in("id", lote);
          return (data || []).map(registroDeLinhaDb);
        })
      );
      return [...recentes, ...extras.flat()];
    } catch {
      return recentes;
    }
  }

  function registrosDaMemoria(): RegistroMensagem[] {
    const saida: RegistroMensagem[] = [];
    for (const [jid, g] of gruposEstado.entries()) {
      for (const m of g.mensagens) {
        saida.push({
          chave: `${jid}:${m.id}`,
          jid,
          mensagemId: m.id,
          remetenteNome: m.remetenteNome,
          remetenteJid: m.remetenteJid,
          texto: m.texto,
          tipoMidia: m.apagada ? "apagada" : "texto",
          em: new Date(m.dataHora).toISOString(),
          deMim: deMimPorMensagem.get(chaveDeMim(jid, m.id)) === true,
          ...(m.citadaId ? { citadaId: m.citadaId } : {}),
          ...(citadasInfoPorMensagem.get(`${jid}:${m.id}`)
            ? { citadaInfo: citadasInfoPorMensagem.get(`${jid}:${m.id}`) }
            : {}),
          ...(editadasPorMensagem.get(`${jid}:${m.id}`)
            ? { editada: true }
            : {}),
          ...(reacoesDaMemoria(jid, m.id)
            ? { reacoes: reacoesDaMemoria(jid, m.id) }
            : {}),
        });
      }
    }
    for (const [jid, c] of clientesEstado.entries()) {
      for (const m of c.mensagens) {
        saida.push({
          chave: `${jid}:${m.mensagemId}`,
          jid,
          mensagemId: m.mensagemId,
          remetenteNome: m.remetenteNome,
          texto: m.texto,
          tipoMidia: m.tipoMidia,
          em: m.dataHora.toISOString(),
          deMim: m.deMim,
          resultadoTipo: "conversa_cliente",
          ...(reacoesDaMemoria(jid, m.mensagemId)
            ? { reacoes: reacoesDaMemoria(jid, m.mensagemId) }
            : {}),
        });
      }
    }
    return saida.sort((a, b) => b.em.localeCompare(a.em));
  }

  /** Mensagens de UMA conversa, da mais antiga pra mais nova. */
  /** Memória da sessão + últimas 48h do banco, sem repetir. Conversa
   *  importada fica de fora (é só leitura). */
  async function historicoComBanco(
    jid: string,
    memoria: MensagemEntrada[]
  ): Promise<MensagemEntrada[]> {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !userId) return memoria;
    try {
      const { data, error } = await supabase
        .from("mon_mensagens")
        .select("mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado")
        .eq("user_id", userId)
        .eq("grupo_jid", jid)
        .gte("recebida_em", new Date(Date.now() - 48 * 3600_000).toISOString())
        .order("recebida_em", { ascending: false })
        .limit(600);
      if (error || !Array.isArray(data)) return memoria;
      const porId = new Map<string, MensagemEntrada>();
      for (const r of data as any[]) {
        const origem = r.resultado?.origem;
        if (origem === "importado" || origem === "exportado") continue;
        porId.set(r.mensagem_id, {
          id: r.mensagem_id,
          grupoId: jid,
          remetenteNome: r.remetente_nome || undefined,
          remetenteJid: r.remetente_jid || undefined,
          texto: r.texto_original || "",
          dataHora: new Date(r.recebida_em),
          citadaId: r.resultado?.citadaId,
          apagada: r.tipo_midia === "apagada" || r.resultado?.apagada === true,
        });
      }
      // O banco é o mais novo pra edição/exclusão; a memória completa.
      for (const x of memoria) if (!porId.has(x.id)) porId.set(x.id, x);
      return [...porId.values()];
    } catch {
      return memoria;
    }
  }

  async function lerRegistrosDaConversa(
    jid: string,
    limite: number
  ): Promise<RegistroMensagem[]> {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (supabase && userId) {
      const { data, error } = await supabase
        .from("mon_mensagens")
        .select(
          "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado, documento"
        )
        .eq("user_id", userId)
        .eq("grupo_jid", jid)
        .order("recebida_em", { ascending: false })
        .limit(limite);
      if (!error && data) return data.map(registroDeLinhaDb).reverse();
    }
    return registrosDaMemoria()
      .filter((r) => r.jid === jid)
      .sort((a, b) => a.em.localeCompare(b.em))
      .slice(-limite);
  }

  // ── Nomes e fotos dos grupos ────────────────────────────────
  async function nomesDosGrupos(jids: string[]): Promise<Map<string, string>> {
    const nomes = new Map<string, string>();
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (supabase && userId && jids.length) {
      try {
        const { data } = await supabase
          .from("mon_grupos")
          .select("grupo_jid, nome")
          .eq("user_id", userId)
          .in("grupo_jid", jids);
        for (const r of data || []) {
          if (r?.grupo_jid && r?.nome) nomes.set(r.grupo_jid, r.nome);
        }
      } catch {
        /* nome é complementar */
      }
    }
    const faltando = jids.filter((j) => !nomes.has(j));
    if (faltando.length && evolutionBase()) {
      try {
        const base = evolutionBase()!;
        const r = await evolutionFetch(
          `/group/fetchAllGroups/${encodeURIComponent(base.instancia)}?getParticipants=false`
        );
        const lista = Array.isArray(r.json) ? r.json : r.json?.groups || [];
        for (const g of lista) {
          if (g?.id && g?.subject && faltando.includes(g.id)) {
            nomes.set(g.id, g.subject);
          }
        }
      } catch {
        /* nome é complementar */
      }
    }
    return nomes;
  }

  function rotuloGrupo(jid: string, nomes: Map<string, string>): string {
    const nome = nomes.get(jid);
    if (nome) return nome;
    const digitos = jid.replace(/\D/g, "");
    return `Grupo sem nome · final ${digitos.slice(-4)}`;
  }

  const fotoCache = new Map<string, { url: string | null; expira: number }>();
  async function fotoDoChat(jid: string): Promise<string | null> {
    const base = evolutionBase();
    if (!base) return null;
    const agora = Date.now();
    const emCache = fotoCache.get(jid);
    if (emCache && emCache.expira > agora) return emCache.url;
    let url: string | null = null;
    // Receita do CRM Rafa Arts, provada em produção contra a
    // Evolution 2.3.x (rodada gravação+histórico, 22/12/2026): a
    // foto vem do POST com { number: jid } — o GET com ?number=
    // usado antes devolvia null pra TODOS os 31 grupos em
    // produção (cache inteiro com fotoUrl null, provado via SQL).
    try {
      const r = await evolutionPost(
        `/chat/fetchProfilePictureUrl/${encodeURIComponent(base.instancia)}`,
        { number: jid },
        EVOLUTION_TIMEOUT_MS
      );
      const u = r.json?.profilePictureUrl || r.json?.url;
      if (r.ok && typeof u === "string" && u) url = u;
    } catch {
      /* foto é complementar: tenta os fallbacks */
    }
    if (!url) {
      try {
        const r = await evolutionFetch(
          `/chat/fetchProfilePictureUrl/${encodeURIComponent(base.instancia)}?number=${encodeURIComponent(jid)}`
        );
        if (r.ok && typeof r.json?.profilePictureUrl === "string" && r.json.profilePictureUrl) {
          url = r.json.profilePictureUrl;
        }
      } catch {
        /* foto é complementar */
      }
    }
    // Grupo: a info do grupo na Evolution também traz a foto
    // (pictureUrl) — mesmo fallback do CRM.
    if (!url && jid.endsWith("@g.us")) {
      try {
        let r = await evolutionFetch(
          `/group/findGroupInfos/${encodeURIComponent(base.instancia)}?groupJid=${encodeURIComponent(jid)}`
        );
        if (!r.ok && (r.status === 400 || r.status === 404 || r.status === 405)) {
          r = await evolutionPost(
            `/group/findGroupInfos/${encodeURIComponent(base.instancia)}`,
            { groupJid: jid },
            EVOLUTION_TIMEOUT_MS
          );
        }
        const u = r.json?.pictureUrl || r.json?.profilePictureUrl;
        if (r.ok && typeof u === "string" && u) url = u;
      } catch {
        /* foto é complementar */
      }
    }
    fotoCache.set(jid, { url, expira: agora + 600_000 });
    return url;
  }

  // ── Lista de conversas ──────────────────────────────────────
  router.get("/monitoramento/whatsapp/conversas", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const [selecao, responder, verClientes, conexao] = await Promise.all([
      lerSelecaoGrupos().catch(() => null),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      podeVerClientes(u),
      estadoConexaoEvolution().catch(() => null),
    ]);
    const registrosDb = await lerRegistrosRecentes().catch(() => null);
    const registros = registrosDb ?? registrosDaMemoria();
    const jids = selecao ? [...selecao.jids] : [];
    const nomes = jids.length ? await nomesDosGrupos(jids) : new Map<string, string>();

    const resumoUltima = (lista: RegistroMensagem[]) => {
      const ultima = lista[0];
      return ultima
        ? {
            texto: ultima.texto,
            remetenteNome: ultima.remetenteNome || null,
            em: ultima.em,
            tipoMidia: ultima.tipoMidia,
            deMim: ultima.deMim,
          }
        : null;
    };

    const grupos = jids
      .map((jid) => {
        const doGrupo = registros.filter((r) => r.jid === jid);
        const vinculo = selecao?.vinculos?.[jid] || "";
        return {
          jid,
          tipo: "grupo" as const,
          nome: rotuloGrupo(jid, nomes),
          empreendimento:
            vinculo && vinculo !== VINCULO_MULTI ? vinculo : null,
          multi: vinculo === VINCULO_MULTI,
          totalMensagens: doGrupo.length,
          ultimaMensagem: resumoUltima(doGrupo),
          possoResponder: podeResponderEm(u, responder, jid),
          fotoUrl: undefined as string | undefined,
        };
      })
      .sort((a, b) =>
        (b.ultimaMensagem?.em || "").localeCompare(a.ultimaMensagem?.em || "")
      );

    let clientes: any[] = [];
    if (verClientes) {
      const porJid = new Map<string, RegistroMensagem[]>();
      for (const r of registros) {
        if (!r.jid.endsWith("@s.whatsapp.net")) continue;
        const lista = porJid.get(r.jid) ?? [];
        lista.push(r);
        porJid.set(r.jid, lista);
      }
      clientes = [...porJid.entries()]
        .map(([jid, lista]) => {
          const nomeMsg = lista.find((r) => !r.deMim && r.remetenteNome);
          return {
            jid,
            tipo: "cliente" as const,
            nome: nomeMsg?.remetenteNome || jid.split("@")[0],
            numero: jid.split("@")[0],
            totalMensagens: lista.length,
            ultimaMensagem: resumoUltima(lista),
            possoResponder: false,
          };
        })
        .sort((a, b) =>
          (b.ultimaMensagem?.em || "").localeCompare(a.ultimaMensagem?.em || "")
        );
    }

    if (conexao?.conectado) {
      await Promise.all(
        grupos.map(async (g) => {
          const f = await fotoDoChat(g.jid);
          if (f) g.fotoUrl = f;
        })
      );
    }

    const euRow = await localUsersService.findById(u.id).catch(() => null);
    return res.json({
      ok: true,
      eu: {
        id: u.id,
        nome: euRow?.profile?.nome || u.email || null,
        isAdmin: u.isAdmin,
        podeVerClientes: verClientes,
      },
      conexao: conexao
        ? {
            configurada: conexao.configurada,
            conectado: conexao.conectado,
            estado: conexao.estado,
            numero: conexao.numero || null,
            mensagem: conexao.mensagem,
          }
        : null,
      selecaoConfigurada: !!selecao?.configurada,
      persistenciaConfigurada: registrosDb !== null,
      grupos,
      clientes,
      geradoEm: new Date().toISOString(),
    });
  });

  // ── Mensagens de uma conversa ───────────────────────────────
  router.get(
    "/monitoramento/whatsapp/conversas/:jid/mensagens",
    async (req: any, res: any) => {
      const u = exigirUsuario(req, res);
      if (!u) return;
      const jid = String(req.params.jid || "");
      const limite = Math.max(
        1,
        Math.min(500, Number(req.query?.limite) || 200)
      );
      if (jid.endsWith("@s.whatsapp.net")) {
        // CLIENTE (1:1): a checagem é NO SERVIDOR — sem a permissão,
        // a conversa nem é entregue, nem pela API.
        if (!(await podeVerClientes(u))) {
          return res.status(403).json({
            error:
              "Você não tem permissão para ver conversas de clientes. Quem libera é o administrador, na tela de permissões do Monitor.",
          });
        }
        const msgs = await lerRegistrosDaConversa(jid, limite);
        const nomeMsg = msgs.find((m) => !m.deMim && m.remetenteNome);
        return res.json({
          ok: true,
          conversa: {
            jid,
            tipo: "cliente",
            nome: nomeMsg?.remetenteNome || jid.split("@")[0],
            numero: jid.split("@")[0],
            possoResponder: false,
          },
          mensagens: msgs,
        });
      }
      const selecao = await lerSelecaoGrupos().catch(() => null);
      if (!jid.endsWith("@g.us") || !selecao?.jids.has(jid)) {
        return res.status(404).json({
          error: "Conversa não encontrada entre os grupos monitorados.",
        });
      }
      const responder = await lerResponder().catch(
        () => ({}) as Record<string, string[]>
      );
      const nomes = await nomesDosGrupos([jid]);
      const vinculo = selecao.vinculos?.[jid] || "";
      const msgs = await lerRegistrosDaConversa(jid, limite);
      return res.json({
        ok: true,
        conversa: {
          jid,
          tipo: "grupo",
          nome: rotuloGrupo(jid, nomes),
          empreendimento:
            vinculo && vinculo !== VINCULO_MULTI ? vinculo : null,
          multi: vinculo === VINCULO_MULTI,
          possoResponder: podeResponderEm(u, responder, jid),
        },
        mensagens: msgs,
      });
    }
  );

  // ── Núcleo do envio pra grupo (trava + Evolution + registro) ─
  // Extraído do handler original em 22/12/2026 pra ser usado pelas
  // DUAS telas: a do Monitor (checagens de seleção) e a aba WhatsApp
  // (checagens de aceite/visibilidade). As checagens de permissão
  // ficam em cada handler; daqui pra baixo o comportamento é UM só
  // — inclusive as respostas de erro, que os testes conhecem.
  interface ResultadoEnvio {
    status: number;
    body: any;
  }

  async function executarEnvioGrupo(
    u: UsuarioResolvidoMon,
    args: {
      jid: string;
      texto: string;
      lote?: any;
      /** Etiqueta NOVA (rodada Monitoramento completo, 23/12/2026):
       *  vários lotes de uma vez + o empreendimento escolhido. */
      lotes?: any;
      empreendimento?: string;
      confirmadoVendido?: boolean;
      vinculo?: string;
      citadaId?: string;
      /** Marcação feita no mapa do sistema (25/12/2026): vira a mesma
       *  marcação de quem escreve no grupo. */
      marcar?: { tipo: "venda" | "marcacao"; forcar: boolean };
    }
  ): Promise<ResultadoEnvio> {
    const { jid, texto } = args;

    // Trava do lote já vendido: se a mensagem é SOBRE um lote, o
    // servidor confere o status no cadastro antes de enviar.
    // ETIQUETA NOVA: a conferência roda em TODOS os lotes da
    // seleção e o 409 lista TODOS os já vendidos (lotesVendidos),
    // mantendo o campo `lote` (o primeiro vendido) pro cliente
    // antigo. Com a etiqueta, o envio grava a marcação estruturada
    // (resultado.etiqueta, origem "etiqueta") na mesma linha da
    // mensagem — é ela que o painel do Monitoramento lê.
    const vinculo = args.vinculo || "";
    const itensEtiqueta: Array<{ quadra: string; lote: string }> = [];
    if (Array.isArray(args.lotes)) {
      for (const it of args.lotes) {
        const q = String(it?.quadra ?? "").trim();
        const l = String(it?.lote ?? "").trim();
        if (q && l) itensEtiqueta.push({ quadra: q, lote: l });
      }
    }
    const loteBody = args.lote;
    if (itensEtiqueta.length === 0 && loteBody?.quadra && loteBody?.lote) {
      itensEtiqueta.push({
        quadra: String(loteBody.quadra),
        lote: String(loteBody.lote),
      });
    }
    const empreendimentoEtiqueta =
      typeof args.empreendimento === "string" && args.empreendimento
        ? args.empreendimento
        : typeof loteBody?.empreendimento === "string" && loteBody.empreendimento
          ? loteBody.empreendimento
          : vinculo && vinculo !== VINCULO_MULTI
            ? vinculo
            : "";
    let loteVerificado = false;
    if (itensEtiqueta.length > 0 && empreendimentoEtiqueta) {
      const supabase = clienteServicoSupabase();
      if (supabase) {
        const { data } = await lerEmpreendimentosCopia(supabase);
        const linhas = (data || []) as Array<{ data: any }>;
        const vendidos: any[] = [];
        for (const item of itensEtiqueta) {
          const av = avaliarLoteNoCadastro(
            linhas,
            empreendimentoEtiqueta,
            item.quadra,
            item.lote
          );
          if (av.encontrado) loteVerificado = true;
          if (av.encontrado && av.status && STATUS_LOTE_VENDIDO.has(av.status)) {
            vendidos.push({
              empreendimento: empreendimentoEtiqueta,
              quadra: item.quadra,
              lote: item.lote,
              status: av.status,
              ...(av.clienteNome ? { clienteNome: av.clienteNome } : {}),
              ...(av.dataVenda ? { dataVenda: av.dataVenda } : {}),
            });
          }
        }
        if (vendidos.length > 0 && args.confirmadoVendido !== true) {
          return {
            status: 409,
            body: {
              error: "lote_ja_vendido",
              mensagem:
                vendidos.length === 1
                  ? "Este lote já está vendido no cadastro. Confira o aviso e confirme para enviar mesmo assim."
                  : `${vendidos.length} lotes da seleção já estão vendidos no cadastro. Confira o aviso e confirme para enviar mesmo assim.`,
              lote: vendidos[0],
              lotesVendidos: vendidos,
            },
          };
        }
      }
    }

    // MARCAR PELO MAPA: confere de novo na hora de enviar (outro corretor
    // pode ter marcado enquanto a tela estava aberta).
    let marcaMapa: Awaited<ReturnType<typeof contextoMarcar>> | null = null;
    if (args.marcar) {
      marcaMapa = await contextoMarcar(u).catch(() => null);
      const alvo = marcaMapa?.linhas.find(
        (l) => normalizarTexto(l.data.nome) === normalizarTexto(empreendimentoEtiqueta)
      );
      if (!marcaMapa || !alvo || itensEtiqueta.length === 0) {
        return { status: 409, body: { error: "marcar_sem_mapa", mensagem: "Não consegui conferir os lotes agora — nada foi enviado. Tente de novo." } };
      }
      const situ = marcaMapa.situacao[alvo.id] || {};
      const noPrazo = itensEtiqueta
        .map((i) => ({ ...i, sit: situ[chaveDoLote(i.quadra, i.lote)] }))
        .filter((i) => i.sit?.s === "contando" && i.sit.jid !== marcaMapa!.eu.jid);
      if (noPrazo.length && !args.marcar.forcar) {
        return {
          status: 409,
          body: {
            error: "lote_no_prazo",
            mensagem: `${noPrazo.map((i) => `Q${i.quadra}, LT${i.lote}: ${i.sit!.corretor} marcou primeiro`).join("; ")}. Nada foi enviado.`,
          },
        };
      }
    }

    const base = evolutionBase();
    if (!base) {
      return {
        status: 503,
        body: {
          error:
            "A Evolution do Monitoramento não está configurada no servidor (EVOLUTION_API_URL/EVOLUTION_API_KEY) — nada foi enviado.",
        },
      };
    }
    const conexao = await estadoConexaoEvolution();
    if (!conexao.conectado) {
      return {
        status: 409,
        body: {
          error: "whatsapp_nao_conectado",
          mensagem:
            "O WhatsApp do Monitoramento não está conectado agora — nada foi enviado. Conecte na seção Conexão e tente de novo.",
        },
      };
    }

    // Citação (mecanismo do CRM): resolve a mensagem citada nos
    // registros da conversa pra montar o `quoted` da Evolution e
    // pra bolha mostrar o bloco citado. Não achou → envia sem citar
    // (e diz isso na resposta), nunca trava o envio por isso.
    let citadaInfo: {
      id: string;
      autor?: string;
      texto: string;
      deMim: boolean;
      remetenteJid?: string;
      documento?: string;
    } | null = null;
    const pdfCitado = args.citadaId ? marcaMapa?.docs.find((d) => d.jid === jid && d.mensagemId === args.citadaId) : null;
    if (pdfCitado) {
      citadaInfo = {
        id: pdfCitado.mensagemId,
        autor: pdfCitado.remetente,
        texto: `📄 ${pdfCitado.arquivo}`,
        deMim: pdfCitado.deMim,
        remetenteJid: pdfCitado.remetenteJid,
        documento: pdfCitado.arquivo,
      };
    } else if (args.citadaId) {
      const regs = await lerRegistrosDaConversa(jid, 500).catch(
        () => [] as RegistroMensagem[]
      );
      const alvo = regs.find((r) => r.mensagemId === args.citadaId);
      if (alvo) {
        citadaInfo = {
          id: alvo.mensagemId,
          autor: alvo.remetenteNome,
          texto: alvo.texto,
          deMim: alvo.deMim,
          remetenteJid: alvo.remetenteJid,
        };
      }
    }

    let resposta: { ok: boolean; status: number; json: any };
    const mandar = (message: Record<string, unknown>) =>
      evolutionPost(
        `/message/sendText/${encodeURIComponent(base.instancia)}`,
        {
          number: jid,
          text: texto,
          ...(citadaInfo
            ? {
                quoted: {
                  key: {
                    remoteJid: jid,
                    fromMe: citadaInfo.deMim,
                    id: citadaInfo.id,
                    ...(!citadaInfo.deMim && citadaInfo.remetenteJid
                      ? { participant: citadaInfo.remetenteJid }
                      : {}),
                  },
                  message,
                },
              }
            : {}),
        },
        15000
      );
    const soTexto = { conversation: citadaInfo?.texto || "" };
    try {
      resposta = await mandar(
        citadaInfo?.documento
          ? { documentMessage: { fileName: citadaInfo.documento, title: citadaInfo.documento, mimetype: "application/pdf" } }
          : soTexto
      );
      // Recusou a citação do PDF (nada saiu): cita só com o nome dele.
      if (citadaInfo?.documento && resposta.status === 400) resposta = await mandar(soTexto);
    } catch (e: any) {
      return {
        status: 502,
        body: {
          error: `Falha ao falar com a Evolution para enviar: ${descreverFalhaEvolution(e)}`,
        },
      };
    }
    if (!resposta.ok) {
      return {
        status: 502,
        body: {
          error: `A Evolution recusou o envio (HTTP ${resposta.status}) — a mensagem NÃO foi enviada.`,
        },
      };
    }
    const mensagemId: string =
      resposta.json?.key?.id || `env-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    // Registra a resposta no histórico da conversa (aparece na tela
    // e fica no mesmo banco das demais mensagens).
    const euRow = await localUsersService.findById(u.id).catch(() => null);
    const meuNome = euRow?.profile?.nome || u.email || "Você";
    const individual = jid.endsWith(SUFIXO_CLIENTE);
    if (individual) {
      const conv = clientesEstado.get(jid) || { mensagens: [], ids: new Set<string>() };
      clientesEstado.set(jid, conv);
      if (!conv.ids.has(mensagemId)) {
        conv.ids.add(mensagemId);
        conv.mensagens.push({ mensagemId, remetenteNome: meuNome, texto, tipoMidia: "texto", dataHora: new Date(), deMim: true });
      }
    }
    const grupo = individual ? null : estadoDoGrupo(jid);
    if (grupo && !grupo.ids.has(mensagemId)) {
      grupo.ids.add(mensagemId);
      grupo.mensagens.push({
        id: mensagemId,
        grupoId: jid,
        remetenteNome: meuNome,
        texto,
        dataHora: new Date(),
        ...(citadaInfo ? { citadaId: citadaInfo.id } : {}),
      });
    }
    deMimPorMensagem.set(chaveDeMim(jid, mensagemId), true);
    if (citadaInfo) {
      citadasInfoPorMensagem.set(`${jid}:${mensagemId}`, {
        id: citadaInfo.id,
        ...(citadaInfo.autor ? { autor: citadaInfo.autor } : {}),
        texto: citadaInfo.texto,
      });
    }
    // Marcação do mapa sai com o MESMO formato (e a mesma pessoa) da que
    // o leitor do grupo faria: os dois caminhos gravam a mesma linha.
    const alvoMarca = marcaMapa?.linhas.find(
      (l) => normalizarTexto(l.data.nome) === normalizarTexto(empreendimentoEtiqueta)
    );
    const chavesMarca = itensEtiqueta.map((i) => chaveDoLote(i.quadra, i.lote));
    await persistirMensagemBruta({
      id: `${jid}:${mensagemId}`,
      grupoJid: jid,
      mensagemId,
      ...(marcaMapa ? { remetenteJid: marcaMapa.eu.jid, remetenteNome: marcaMapa.eu.nomeNoGrupo } : { remetenteNome: meuNome }),
      texto,
      tipoMidia: "texto",
      recebidaEm: new Date(),
      deMim: true,
      resultado: {
        ...(marcaMapa && alvoMarca
          ? {
              tipo: args.marcar!.tipo,
              confianca: "alta",
              chave: chavesMarca[0],
              lotes: chavesMarca,
              empreendimento: nomeDaMarcacao(alvoMarca, marcaMapa.linhas, itensEtiqueta),
              origem: "mapa",
            }
          : { tipo: individual ? "conversa_cliente" : "resposta_manual" }),
        autorId: u.id,
        ...(citadaInfo
          ? {
              citada: {
                id: citadaInfo.id,
                ...(citadaInfo.autor ? { autor: citadaInfo.autor } : {}),
                texto: citadaInfo.texto,
              },
            }
          : {}),
        // Marcação estruturada da etiqueta nova: o painel do
        // Monitoramento lê estes itens como marcações de origem
        // "etiqueta", no mesmo fluxo das marcações de texto.
        ...(itensEtiqueta.length > 0 && empreendimentoEtiqueta && !marcaMapa
          ? {
              etiqueta: {
                origem: "etiqueta",
                empreendimento: empreendimentoEtiqueta,
                itens: itensEtiqueta,
              },
            }
          : {}),
      },
    });
    if (marcaMapa) await sincronizarMensagemMon(`${jid}:${mensagemId}`);
    return {
      status: 200,
      body: {
        ok: true,
        mensagemId,
        loteVerificado,
        citacaoAplicada: !!citadaInfo,
        ...(itensEtiqueta.length > 0
          ? { etiqueta: { empreendimento: empreendimentoEtiqueta, itens: itensEtiqueta } }
          : {}),
        mensagem: individual ? "Mensagem enviada." : "Mensagem enviada ao grupo.",
      },
    };
  }

  // ── Responder num grupo (permissão + trava do lote vendido) ─
  router.post("/monitoramento/whatsapp/enviar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const texto = typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
    if (!jid.endsWith("@g.us")) {
      return res.status(400).json({
        error: "O envio é só para GRUPOS monitorados (conversas de cliente são somente leitura nesta tela).",
      });
    }
    if (!texto) {
      return res.status(400).json({ error: "Escreva a mensagem antes de enviar." });
    }
    if (texto.length > 4096) {
      return res.status(400).json({ error: "Mensagem muito longa (máximo 4096 caracteres)." });
    }
    const selecao = await lerSelecaoGrupos().catch(() => null);
    if (!selecao?.jids.has(jid)) {
      return res.status(404).json({
        error: "Este grupo não está entre os monitorados — nada foi enviado.",
      });
    }
    const responder = await lerResponder().catch(
      () => ({}) as Record<string, string[]>
    );
    if (!podeResponderEm(u, responder, jid)) {
      return res.status(403).json({
        error:
          "Você não tem permissão para responder neste grupo. Quem libera é o administrador, na tela de permissões do Monitor.",
      });
    }
    const r = await executarEnvioGrupo(u, {
      jid,
      texto,
      lote: req.body?.lote,
      lotes: req.body?.lotes,
      empreendimento:
        typeof req.body?.empreendimento === "string"
          ? req.body.empreendimento
          : undefined,
      confirmadoVendido: req.body?.confirmadoVendido === true,
      vinculo: selecao.vinculos?.[jid] || "",
      citadaId:
        typeof req.body?.citadaId === "string" ? req.body.citadaId : undefined,
    });
    return res.status(r.status).json(r.body);
  });

  // ── Permissões da tela de WhatsApp (só admin) ───────────────
  router.get("/monitoramento/whatsapp/permissoes", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const [selecao, responder, usuarios] = await Promise.all([
      lerSelecaoGrupos().catch(() => null),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      localUsersService.listAll().catch(() => []),
    ]);
    const jids = selecao ? [...selecao.jids] : [];
    const nomes = jids.length
      ? await nomesDosGrupos(jids)
      : new Map<string, string>();
    return res.json({
      ok: true,
      usuarios: usuarios.map((usr: any) => ({
        id: usr.id,
        nome: usr.profile?.nome || usr.email,
        email: usr.email,
        isAdmin: !!usr.is_admin,
        verClientes:
          !!usr.is_admin ||
          usr.permissions?.[CHAVE_PERM_VER_CLIENTES] === true,
      })),
      grupos: jids.map((jid) => {
        const vinculo = selecao?.vinculos?.[jid] || "";
        return {
          jid,
          nome: rotuloGrupo(jid, nomes),
          empreendimento:
            vinculo && vinculo !== VINCULO_MULTI ? vinculo : null,
          multi: vinculo === VINCULO_MULTI,
          responder: responder[jid] || [],
        };
      }),
      geradoEm: new Date().toISOString(),
    });
  });

  /** Limpa um mapa { jid: [userIds] } de responder: só grupos,
   *  ids únicos, e (quando o conjunto é dado) só jids permitidos. */
  function limparMapaResponder(
    bruto: unknown,
    jidsPermitidos: Set<string> | null
  ): Record<string, string[]> {
    const limpo: Record<string, string[]> = {};
    if (!bruto || typeof bruto !== "object") return limpo;
    for (const [jid, lista] of Object.entries(bruto as Record<string, unknown>)) {
      if (!jid.endsWith("@g.us")) continue;
      if (jidsPermitidos && !jidsPermitidos.has(jid)) continue;
      if (!Array.isArray(lista)) continue;
      limpo[jid] = [
        ...new Set(
          lista.filter(
            (x: unknown): x is string => typeof x === "string" && !!x
          )
        ),
      ];
    }
    return limpo;
  }

  /** Grava o mapa de responder (memória + config compartilhada). */
  async function salvarResponder(
    limpo: Record<string, string[]>
  ): Promise<boolean> {
    responderMemoria = limpo;
    responderCache = { valor: limpo, expira: Date.now() + 30_000 };
    return gravarChaveConfigCompartilhada(CHAVE_RESPONDER, limpo);
  }

  /** Atualiza UMA linha de mon_mensagens (best-effort) — usado
   *  pela edição/exclusão de mensagem da aba WhatsApp pra refletir
   *  no histórico gravado (texto novo, selo editada, apagada). */
  async function atualizarRegistroMensagem(
    jid: string,
    mensagemId: string,
    patch: {
      texto?: string;
      tipoMidia?: string;
      resultadoPatch: Record<string, unknown>;
      /** Apagada: guarda o tipo que a mensagem tinha. */
      guardarTipo?: boolean;
    }
  ): Promise<void> {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) return;
    try {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("id, resultado, tipo_midia")
        .eq("user_id", userId)
        .eq("grupo_jid", jid)
        .eq("mensagem_id", mensagemId)
        .limit(1);
      const row = (data || [])[0] as any;
      if (!row) return;
      const upd: Record<string, unknown> = {
        resultado: {
          ...((row.resultado as any) || {}),
          ...(patch.guardarTipo && row.tipo_midia && row.tipo_midia !== "apagada" ? { tipoAntes: row.tipo_midia } : {}),
          ...patch.resultadoPatch,
        },
      };
      if (typeof patch.texto === "string") upd.texto_original = patch.texto;
      if (typeof patch.tipoMidia === "string") upd.tipo_midia = patch.tipoMidia;
      await supabase.from("mon_mensagens").update(upd).eq("id", row.id);
    } catch {
      /* best-effort: a memória já reflete nesta sessão */
    }
  }

  /** Chaves "Q-L" que um resultado de classificação cobre: a chave
   *  principal, a lista de lotes e os itens da etiqueta. */
  function chavesDoResultadoMon(r: any): string[] {
    const s = new Set<string>();
    if (typeof r?.chave === "string" && r.chave) s.add(r.chave);
    if (Array.isArray(r?.lotes)) {
      for (const c of r.lotes) if (typeof c === "string" && c) s.add(c);
    }
    if (Array.isArray(r?.etiqueta?.itens)) {
      for (const it of r.etiqueta.itens) {
        const q = String(it?.quadra ?? "").trim();
        const l = String(it?.lote ?? "").trim();
        if (q && l) s.add(`${q}-${l}`);
      }
    }
    return [...s];
  }

  /** TRILHA EDITADA/APAGADA (28/12/2026, prévia aprovada pelo
   *  Rafael): grava em mon_historico o evento que o pipeline ACABOU
   *  de processar — a mensagem da marcação foi EDITADA ou APAGADA
   *  no grupo — pra o histórico do lote mostrar o selo com a hora,
   *  mesmo depois que a mensagem some do WhatsApp. Insert-only e
   *  idempotente: o id carrega a hora do evento (e, na edição, um
   *  resumo do destino), então replay do mesmo webhook não duplica.
   *  Só entra o que o pipeline processou de verdade: edição/apagada
   *  de antes desta publicação não tem registro — nada é
   *  retroinventado. */
  async function registrarEventoMarcacaoMon(
    linhaId: string,
    acao: "editada" | "apagada",
    em: Date,
    detalhe: Record<string, unknown>,
    sufixoId = ""
  ): Promise<void> {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId || !linhaId || Number.isNaN(+em)) return;
    try {
      await supabase.from("mon_historico").upsert(
        {
          id: `hist:marcacao:${linhaId}:${acao}:${em.getTime()}${sufixoId}`,
          user_id: userId,
          entidade: "marcacao",
          entidade_id: linhaId,
          acao,
          detalhe,
          ator:
            typeof detalhe.corretorNome === "string" && detalhe.corretorNome
              ? detalhe.corretorNome
              : "grupo",
          created_at: em.toISOString(),
        },
        { onConflict: "id", ignoreDuplicates: true }
      );
    } catch {
      /* best-effort: a trilha nunca trava o pipeline */
    }
  }

  /** MENSAGEM EDITADA NO WHATSAPP (23/12/2026): aplica o texto
   *  novo na mensagem ORIGINAL e, nos grupos monitorados, roda a
   *  extração de novo — o resultado gravado é substituído pelo do
   *  texto novo (marcação antiga some, nova entra, Revisão é
   *  reavaliada). Conservador: alvo inexistente, alvo com etiqueta
   *  estruturada da aba ou texto igual ao atual → nada muda além
   *  do selo "editada" quando o alvo existe. Devolve true quando o
   *  alvo foi encontrado (e o texto aplicado). */
  async function reprocessarMensagemEditada(
    m: MensagemEvolution
  ): Promise<boolean> {
    if (!m.edicao) return false;
    const { alvoId, novoTexto } = m.edicao;
    const jid = m.grupoJid;

    // Conversa de CLIENTE (1:1): sem motor — só o texto e o selo.
    if (m.ehCliente) {
      const conv = clientesEstado.get(jid);
      const alvo = conv?.mensagens.find((x) => x.mensagemId === alvoId);
      if (alvo) alvo.texto = novoTexto;
      editadasPorMensagem.set(`${jid}:${alvoId}`, true);
      await atualizarRegistroMensagem(jid, alvoId, {
        texto: novoTexto,
        resultadoPatch: { editada: true },
      });
      return !!alvo;
    }

    const selecao = await lerSelecaoGrupos().catch(() => null);
    const monitorado = !selecao?.configurada || selecao.jids.has(jid);

    // Grupo só da ABA (fora da seleção do Monitor): sem motor —
    // texto novo + selo, igual ao cliente.
    if (!monitorado) {
      const grupo = estadoDoGrupo(jid);
      const alvo = grupo.mensagens.find((x) => x.id === alvoId);
      if (alvo) alvo.texto = novoTexto;
      editadasPorMensagem.set(`${jid}:${alvoId}`, true);
      await atualizarRegistroMensagem(jid, alvoId, {
        texto: novoTexto,
        resultadoPatch: { editada: true },
      });
      return !!alvo;
    }

    // Grupo MONITORADO: atualiza o texto no histórico e re-roda o
    // motor. Histórico da memória quando o alvo está nela (é o
    // estado vivo da sessão); senão, reconstrói do banco.
    const grupo = estadoDoGrupo(jid);
    let historico: MensagemEntrada[] = grupo.mensagens;
    const alvoMem = grupo.mensagens.find((x) => x.id === alvoId);
    if (alvoMem) {
      if (alvoMem.texto === novoTexto) {
        // Edição sem mudança de texto: nada a refazer no motor —
        // só o selo "editada" entra no registro.
        editadasPorMensagem.set(`${jid}:${alvoId}`, true);
        await atualizarRegistroMensagem(jid, alvoId, {
          resultadoPatch: { editada: true },
        });
        return true;
      }
      alvoMem.texto = novoTexto;
    } else {
      const registros = await lerRegistrosDaConversa(jid, 500).catch(
        () => [] as RegistroMensagem[]
      );
      if (!registros.some((r) => r.mensagemId === alvoId)) return false;
      historico = registros.map((r) => ({
        id: r.mensagemId,
        grupoId: jid,
        remetenteNome: r.remetenteNome,
        remetenteJid: r.remetenteJid,
        texto: r.mensagemId === alvoId ? novoTexto : r.texto,
        dataHora: new Date(r.em),
        citadaId: r.citadaId,
        apagada: r.tipoMidia === "apagada",
      }));
    }
    editadasPorMensagem.set(`${jid}:${alvoId}`, true);

    const processamento = processarMensagens(
      historico,
      await configMotorDoPainel(),
      contextoDoGrupo(
        selecao,
        jid,
        await nomesConhecidosMapas(selecao),
        await empreendimentosDoGrupo(jid),
        await lerLotesPorEmpreendimentoCadastro().catch(
          () => lotesCadastroMemoria
        )
      )
    );
    const marcacao = processamento.marcacoes.find(
      (x) => x.mensagemId === alvoId
    );
    const itemRevisao = processamento.revisao.find(
      (x) => x.mensagemId === alvoId
    );

    // Grava: texto novo + resultado NOVO no lugar do velho,
    // preservando o que não é do processamento (deMim, citação,
    // reações, transcrição, nome/tipo de arquivo).
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (supabase && userId) {
      try {
        const { data } = await supabase
          .from("mon_mensagens")
          .select("id, resultado, texto_original, remetente_nome, recebida_em")
          .eq("user_id", userId)
          .eq("grupo_jid", jid)
          .eq("mensagem_id", alvoId)
          .limit(1);
        const row = (data || [])[0] as any;
        if (row) {
          const antigo: Record<string, any> = (row.resultado as any) || {};
          // Trilha da edição (28/12/2026): o ANTES sai do registro
          // gravado — texto, lotes e empreendimento da marcação que
          // valia até esta edição.
          const textoAntes =
            typeof row.texto_original === "string" ? row.texto_original : "";
          const deChaves = chavesDoResultadoMon(antigo);
          const detalheEventoEdicao = (
            paraChaves: string[],
            tipoMarcacao: string
          ): Record<string, unknown> => ({
            mensagemId: alvoId,
            grupoJid: jid,
            origem: "grupo",
            empreendimento:
              typeof antigo.empreendimento === "string"
                ? antigo.empreendimento
                : null,
            deChaves,
            paraChaves,
            marcadaEm:
              typeof row.recebida_em === "string" ? row.recebida_em : null,
            corretorNome:
              typeof row.remetente_nome === "string"
                ? row.remetente_nome
                : m.remetenteNome || null,
            tipoMarcacao,
            // Os dois textos (28/12/2026): a lista do Monitoramento
            // mostra a versão anterior LOGO ABAIXO da nova — sem o
            // texto guardado aqui, a edição sobrescreve o
            // texto_original da mensagem e a versão antiga se perde
            // (a linha da marcação corrigida só guarda o texto
            // quando a troca de lote preserva a linha antiga).
            textoAntes: textoAntes || null,
            textoDepois: novoTexto || null,
          });
          if (antigo.etiqueta) {
            // Marcação estruturada da etiqueta da aba: a edição de
            // texto não desfaz etiqueta — só atualiza texto e selo.
            await supabase
              .from("mon_mensagens")
              .update({
                texto_original: novoTexto,
                resultado: { ...antigo, editada: true },
              })
              .eq("id", row.id);
            // A trilha registra a edição mesmo sem troca de lote:
            // saiu de e voltou pros mesmos lotes da etiqueta.
            if (deChaves.length && textoAntes !== novoTexto) {
              await registrarEventoMarcacaoMon(
                `${jid}:${alvoId}`,
                "editada",
                m.dataHora,
                detalheEventoEdicao(deChaves, "marcacao")
              );
            }
            return true;
          }
          const preservado: Record<string, unknown> = {};
          for (const k of [
            "deMim",
            "citadaId",
            "citada",
            "reacoes",
            "transcricao",
            "nomeArquivo",
            "mimeType",
          ]) {
            if (antigo[k] !== undefined) preservado[k] = antigo[k];
          }
          const novoResultado: Record<string, unknown> = marcacao
            ? {
                tipo: marcacao.tipo,
                confianca: marcacao.confianca,
                chave: marcacao.chave,
                ...lotesDoResultado(processamento, alvoId),
                ...(marcacao.empreendimento
                  ? { empreendimento: marcacao.empreendimento }
                  : {}),
                ...(marcacao.quadraDeduzida
                  ? { origem: "quadra_deduzida" }
                  : {}),
              }
            : itemRevisao
              ? {
                  tipo: "revisao",
                  motivo: itemRevisao.motivo,
                  ...(itemRevisao.candidatos
                    ? { candidatos: itemRevisao.candidatos }
                    : {}),
                }
              : { tipo: "sem_marcacao" };
          await supabase
            .from("mon_mensagens")
            .update({
              texto_original: novoTexto,
              resultado: { ...novoResultado, ...preservado, editada: true },
            })
            .eq("id", row.id);
          // Trilha da edição (28/12/2026): grava o evento quando a
          // mensagem tinha ou passou a ter marcação e algo mudou
          // (texto, lotes ou tipo) — é o que o histórico do lote
          // mostra com o selo "✎ EDITADA" e a hora da edição.
          const paraChaves = chavesDoResultadoMon(novoResultado);
          const mudou =
            textoAntes !== novoTexto ||
            deChaves.join("|") !== paraChaves.join("|") ||
            antigo.tipo !== novoResultado.tipo;
          if ((deChaves.length || paraChaves.length) && mudou) {
            const detalhe = detalheEventoEdicao(
              paraChaves,
              novoResultado.tipo === "venda" || novoResultado.tipo === "marcacao"
                ? String(novoResultado.tipo)
                : antigo.tipo === "venda"
                  ? "venda"
                  : "marcacao"
            );
            if (typeof novoResultado.empreendimento === "string") {
              detalhe.empreendimento = novoResultado.empreendimento;
            }
            // O sufixo separa duas edições distintas que a Evolution
            // entregue com o mesmo carimbo (formato de mensagem
            // cheia carrega a hora da postagem original).
            let h = 0;
            const semente = `${deChaves.join(",")}>${paraChaves.join(",")}:${novoTexto}`;
            for (let i = 0; i < semente.length; i++) {
              h = (h * 31 + semente.charCodeAt(i)) | 0;
            }
            await registrarEventoMarcacaoMon(
              `${jid}:${alvoId}`,
              "editada",
              m.dataHora,
              detalhe,
              `:${(h >>> 0).toString(36)}`
            );
          }
        }
      } catch {
        /* best-effort: a memória já reflete nesta sessão */
      }
    }
    return true;
  }

  /** MENSAGEM APAGADA NO WHATSAPP (23/12/2026): aplica o selo de
   *  apagada na mensagem ORIGINAL (alvo = citadaId da extração do
   *  REVOKE) e reconcilia a marcação dela, no mesmo espírito da
   *  edição. Conversa de cliente e grupo só-da-aba: sem motor — só
   *  o selo (tipo_midia "apagada" + flag no resultado), que é o que
   *  a bolha da aba usa pra renderizar "Mensagem apagada". Grupo
   *  MONITORADO: além do selo, se a mensagem tinha gerado marcação
   *  (resultado venda/marcacao ou etiqueta estruturada), a marcação
   *  é DESFEITA — o resultado vira tipo "revisao" com motivo
   *  "mensagem_apagada" e a marcação anterior fica guardada em
   *  marcacaoAnterior — pra venda apagada não continuar contando
   *  no mapa em silêncio e o Rafael ver o caso na Revisão. Alvo
   *  inexistente (nem na memória nem no banco): ignora sem erro e
   *  devolve false. Devolve true quando o alvo foi localizado. */
  async function processarMensagemApagada(
    m: MensagemEvolution
  ): Promise<boolean> {
    const alvoId = m.citadaId || "";
    if (!alvoId) return false;
    const jid = m.grupoJid;

    // Conversa de CLIENTE (1:1): sem motor — só o selo.
    if (m.ehCliente) {
      const conv = clientesEstado.get(jid);
      const alvo = conv?.mensagens.find((x) => x.mensagemId === alvoId);
      if (alvo) alvo.tipoMidia = "apagada";
      await atualizarRegistroMensagem(jid, alvoId, {
        tipoMidia: "apagada",
        resultadoPatch: { apagada: true },
        guardarTipo: true,
      });
      return !!alvo;
    }

    const selecao = await lerSelecaoGrupos().catch(() => null);
    const monitorado = !selecao?.configurada || selecao.jids.has(jid);

    // Grupo só da ABA (fora da seleção do Monitor): sem motor —
    // só o selo, igual ao cliente.
    if (!monitorado) {
      const grupo = estadoDoGrupo(jid);
      const alvo = grupo.mensagens.find((x) => x.id === alvoId);
      if (alvo) alvo.apagada = true;
      await atualizarRegistroMensagem(jid, alvoId, {
        tipoMidia: "apagada",
        resultadoPatch: { apagada: true },
        guardarTipo: true,
      });
      return !!alvo;
    }

    // Grupo MONITORADO: selo na memória (o motor ignora apagadas —
    // a marcação some das próximas rodadas) + reconciliação no
    // registro gravado, que é a fonte viva do painel.
    const grupo = estadoDoGrupo(jid);
    const alvoMem = grupo.mensagens.find((x) => x.id === alvoId);
    if (alvoMem) alvoMem.apagada = true;

    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) return !!alvoMem;
    try {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("id, resultado, tipo_midia, remetente_nome, recebida_em, texto_original")
        .eq("user_id", userId)
        .eq("grupo_jid", jid)
        .eq("mensagem_id", alvoId)
        .limit(1);
      const row = (data || [])[0] as any;
      if (!row) return !!alvoMem;
      const antigo: Record<string, any> = (row.resultado as any) || {};
      const preservado: Record<string, unknown> = {};
      for (const k of [
        "deMim",
        "citadaId",
        "citada",
        "reacoes",
        "transcricao",
        "nomeArquivo",
        "mimeType",
        "editada",
        "tipoAntes",
        "apagadaPorId",
      ]) {
        if (antigo[k] !== undefined) preservado[k] = antigo[k];
      }
      if (row.tipo_midia && row.tipo_midia !== "apagada") {
        preservado.tipoAntes = row.tipo_midia;
      }
      const tinhaMarcacao =
        antigo.tipo === "venda" ||
        antigo.tipo === "marcacao" ||
        (antigo.etiqueta &&
          Array.isArray(antigo.etiqueta.itens) &&
          antigo.etiqueta.itens.length > 0);
      const novoResultado: Record<string, unknown> = tinhaMarcacao
        ? {
            // Marcação DESFEITA e sinalizada: sai do painel como
            // venda/marcacao e entra na Revisão como
            // "mensagem_apagada", com o antes guardado.
            tipo: "revisao",
            motivo: "mensagem_apagada",
            apagada: true,
            ...(typeof antigo.chave === "string" && antigo.chave
              ? { chave: antigo.chave }
              : {}),
            ...(antigo.empreendimento
              ? { empreendimento: antigo.empreendimento }
              : {}),
            marcacaoAnterior: {
              tipo:
                typeof antigo.tipo === "string" ? antigo.tipo : "marcacao",
              ...(antigo.chave ? { chave: antigo.chave } : {}),
              ...(antigo.empreendimento
                ? { empreendimento: antigo.empreendimento }
                : {}),
              ...(antigo.confianca ? { confianca: antigo.confianca } : {}),
              ...(antigo.etiqueta ? { etiqueta: antigo.etiqueta } : {}),
            },
            ...preservado,
          }
        : { ...antigo, ...preservado, apagada: true };
      await supabase
        .from("mon_mensagens")
        .update({ tipo_midia: "apagada", resultado: novoResultado })
        .eq("id", row.id);
      // Trilha da apagada (28/12/2026): a marcação foi desfeita —
      // o evento fica guardado com quem marcou, quando marcou e a
      // hora em que apagou, mesmo com a mensagem sumida do grupo.
      // É o selo "🗑 APAGADA" do histórico do lote.
      if (tinhaMarcacao) {
        await registrarEventoMarcacaoMon(
          `${jid}:${alvoId}`,
          "apagada",
          m.dataHora,
          {
            mensagemId: alvoId,
            grupoJid: jid,
            origem: "grupo",
            empreendimento:
              typeof antigo.empreendimento === "string"
                ? antigo.empreendimento
                : null,
            deChaves: chavesDoResultadoMon(antigo),
            paraChaves: [],
            marcadaEm:
              typeof row.recebida_em === "string" ? row.recebida_em : null,
            corretorNome:
              typeof row.remetente_nome === "string"
                ? row.remetente_nome
                : null,
            tipoMarcacao: antigo.tipo === "venda" ? "venda" : "marcacao",
            // O texto da mensagem apagada (28/12/2026): o item fica
            // na lista do Monitoramento, opaco e legível — o texto
            // também vive na linha cancelada da marcação; guardar
            // aqui deixa a lista independente dessa correspondência.
            texto:
              typeof row.texto_original === "string"
                ? row.texto_original
                : null,
          }
        );
      }
      return true;
    } catch {
      /* best-effort: a memória já reflete nesta sessão */
      return !!alvoMem;
    }
  }

  router.post("/monitoramento/whatsapp/permissoes", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const selecao = await lerSelecaoGrupos().catch(() => null);
    let atualizadosVerClientes = 0;
    const verClientesBody = req.body?.verClientes;
    if (verClientesBody && typeof verClientesBody === "object") {
      for (const [userId, valor] of Object.entries(verClientesBody)) {
        const row = await localUsersService.findById(userId).catch(() => null);
        if (!row || row.is_admin) continue;
        const merged = {
          ...(row.permissions || {}),
          [CHAVE_PERM_VER_CLIENTES]: valor === true,
        };
        await localUsersService.updatePermissions(userId, merged);
        atualizadosVerClientes++;
      }
    }
    let persistidoResponder: boolean | null = null;
    const responderBody = req.body?.responder;
    if (responderBody && typeof responderBody === "object") {
      const limpo = limparMapaResponder(
        responderBody,
        selecao ? selecao.jids : null
      );
      persistidoResponder = await salvarResponder(limpo);
    }
    return res.json({
      ok: true,
      atualizadosVerClientes,
      persistidoResponder,
      mensagem:
        persistidoResponder === false
          ? "Permissões aplicadas neste servidor, mas a parte de responder NÃO foi salva no banco (persistência indisponível) — ela se perde se o servidor reiniciar."
          : "Permissões salvas.",
    });
  });

  // ── Modo colar: aplicar a conversa colada ───────────────────
  router.post(
    "/monitoramento/whatsapp/aplicar-colagem",
    async (req: any, res: any) => {
      const u = exigirUsuario(req, res);
      if (!u) return;
      const grupoJid =
        typeof req.body?.grupoJid === "string" ? req.body.grupoJid : "";
      const texto =
        typeof req.body?.texto === "string" ? req.body.texto : "";
      if (!grupoJid.endsWith("@g.us") || !texto.trim()) {
        return res.status(400).json({
          error: "Envie { grupoJid, texto } com a conversa colada.",
        });
      }
      if (texto.length > 200_000) {
        return res.status(400).json({ error: "Conversa colada muito longa." });
      }
      const selecao = await lerSelecaoGrupos().catch(() => null);
      if (!selecao?.jids.has(grupoJid)) {
        return res.status(404).json({
          error:
            "Este grupo não está entre os monitorados — nada foi gravado. Selecione o grupo na seção Grupos monitorados.",
        });
      }
      const analise = analisarConversaColada(texto, grupoJid);
      if (analise.mensagens.length === 0) {
        return res.status(400).json({
          error:
            "Não reconheci nenhuma mensagem nessa colagem. Copie a conversa do WhatsApp com nome e horário de cada mensagem.",
          linhasOrfas: analise.linhasOrfas.slice(0, 5),
        });
      }
      const contexto = contextoDoGrupo(
        selecao,
        grupoJid,
        await nomesConhecidosMapas(selecao),
        await empreendimentosDoGrupo(grupoJid),
        await lerLotesPorEmpreendimentoCadastro().catch(
          () => lotesCadastroMemoria
        )
      );
      const interp = interpretarColagem(analise.mensagens, contexto);

      const grupo = estadoDoGrupo(grupoJid);
      const novas = analise.mensagens.filter((m) => !grupo.ids.has(m.id));
      for (const m of analise.mensagens) {
        if (grupo.ids.has(m.id)) continue;
        grupo.ids.add(m.id);
        grupo.mensagens.push(m);
      }
      if (grupo.mensagens.length > 5000) {
        grupo.mensagens.splice(0, grupo.mensagens.length - 5000);
      }

      const marcPorMsg = new Map<string, (typeof interp.marcacoes)[number]>();
      for (const m of interp.marcacoes) {
        if (!marcPorMsg.has(m.mensagemId)) marcPorMsg.set(m.mensagemId, m);
      }
      const dupMsgs = new Set(
        interp.duplicidades.flatMap((d) => d.repetidas.map((r) => r.mensagemId))
      );
      const revPorMsg = new Map(interp.revisao.map((r) => [r.mensagemId, r]));
      let persistidas = 0;
      for (const msg of novas) {
        const marc = marcPorMsg.get(msg.id);
        const rev = revPorMsg.get(msg.id);
        const resultado = marc
          ? {
              tipo: marc.tipo,
              confianca: marc.confianca,
              chave: marc.chave,
              ...(marc.empreendimento
                ? { empreendimento: marc.empreendimento }
                : {}),
              ...(interp.idsDeIncompletas.includes(marc.id)
                ? { incompleta: true }
                : {}),
              origem: "colagem",
              ...(marc.quadraDeduzida ? { quadraDeduzida: true } : {}),
              autorColagemId: u.id,
            }
          : dupMsgs.has(msg.id)
            ? { tipo: "duplicidade_colagem", origem: "colagem", autorColagemId: u.id }
            : rev
              ? {
                  tipo: "revisao",
                  motivo: rev.motivo,
                  ...(rev.candidatos ? { candidatos: rev.candidatos } : {}),
                  origem: "colagem",
                  autorColagemId: u.id,
                }
              : { tipo: "sem_marcacao", origem: "colagem", autorColagemId: u.id };
        const ok = await persistirMensagemBruta({
          id: `${grupoJid}:${msg.id}`,
          grupoJid,
          mensagemId: msg.id,
          remetenteNome: msg.remetenteNome,
          remetenteJid: msg.remetenteJid,
          texto: msg.texto,
          tipoMidia: "texto",
          recebidaEm: new Date(msg.dataHora),
          resultado,
        });
        if (ok) persistidas++;
      }

      return res.json({
        ok: true,
        novas: novas.length,
        jaExistiam: analise.mensagens.length - novas.length,
        persistidas,
        persistenciaConfigurada: !!(
          clienteServicoSupabase() &&
          (await resolverUsuarioDonoMonitoramento())
        ),
        interpretacao: {
          marcacoes: interp.marcacoes,
          duplicidades: interp.duplicidades,
          naoEntendidas: interp.naoEntendidas,
          revisao: interp.revisao,
          consultas: interp.consultas,
          totalMensagens: interp.totalMensagens,
          idsDeIncompletas: interp.idsDeIncompletas,
        },
      });
    }
  );

  // ════════════════════════════════════════════════════════════
  // ABA WHATSAPP DEDICADA (22/12/2026) — rotas /whatsapp/*
  // Mecanismos de grupo copiados do CRM Rafa Arts (ver o cabeçalho
  // do arquivo e o inventário da rodada); a TRAVA de aceite e de
  // visibilidade é aplicada AQUI, no servidor, em toda rota.
  // ════════════════════════════════════════════════════════════

  const nomeClienteSemNome = (jid: string) => {
    return numeroDoContato(jid) || "Cliente";
  };

  // Nome da conversa 1:1 = nome do CONTATO (a outra ponta), nunca
  // o do dono da conta: o remetenteNome só vale vindo de mensagem
  // DELE (!deMim). Mensagem minha carrega o MEU pushName — era ele
  // que vazava pro título da conversa quando a última mensagem com
  // nome era do Rafael (print 24/12/2026: nome "Rafael Tavares
  // Corretor" com a foto da cliente). Mesmo critério que as rotas
  // do Monitor já usavam. Sem nenhuma mensagem dele com nome, cai
  // pro rótulo pelo final do número.
  const nomeDoContato = (registros: RegistroMensagem[], jid: string) =>
    [...registros]
      .reverse()
      .find((r) => r.jid === jid && !r.deMim && r.remetenteNome)
      ?.remetenteNome || nomeClienteSemNome(jid);

  const rotuloGrupoSemNome = (jid: string) => {
    const digitos = jid.replace(/\D/g, "");
    return `Grupo sem nome · final ${digitos.slice(-4)}`;
  };

  /** Nome + nº de participantes dos grupos DA INSTÂNCIA
   *  (fetchAllGroups — o CRM usa o mesmo endpoint). Best-effort:
   *  sem Evolution configurada, devolve mapa vazio. */
  async function infosDaInstancia(): Promise<
    Map<string, { nome: string; participantes?: number; foto?: string }>
  > {
    const mapa = new Map<string, { nome: string; participantes?: number; foto?: string }>();
    const base = evolutionBase();
    if (!base) return mapa;
    try {
      const r = await evolutionFetch(
        `/group/fetchAllGroups/${encodeURIComponent(base.instancia)}?getParticipants=false`
      );
      if (r.ok && Array.isArray(r.json)) {
        for (const g of r.json) {
          const jid = typeof g?.id === "string" ? g.id : "";
          if (!jid.endsWith("@g.us")) continue;
          mapa.set(jid, {
            nome:
              typeof g?.subject === "string" && g.subject
                ? g.subject
                : rotuloGrupoSemNome(jid),
            ...(typeof g?.size === "number" ? { participantes: g.size } : {}),
            ...(typeof g?.pictureUrl === "string" ? { foto: g.pictureUrl } : {}),
          });
        }
      }
    } catch {
      /* sem instância acessível: mapa vazio */
    }
    return mapa;
  }

  function resumoDaConversa(
    registros: RegistroMensagem[],
    jid: string,
    vistos: Record<string, string>
  ) {
    const minhas = registros.filter((r) => r.jid === jid);
    // ÚLTIMA MENSAGEM DE VERDADE (correção 23/12/2026): os registros
    // chegam em ordem DECRESCENTE de recebida_em (lerRegistrosRecentes)
    // ou da memória — pegar pelo MAIOR `em`, sem depender da ordem da
    // fonte. Antes valia o último do array filtrado (o mais ANTIGO da
    // janela) e a lista mostrava prévia velha — ex.: "Bom dia" de
    // 17/11 no Realiza Monte Alegre com o grupo ativo hoje.
    let ultima: RegistroMensagem | undefined;
    for (const r of minhas) {
      if (temOQueMostrar(r) && (!ultima || r.em >= ultima.em)) ultima = r;
    }
    for (const r of ultima ? [] : minhas) {
      if (!ultima || r.em >= ultima.em) ultima = r;
    }
    const visto = vistos[jid] || "";
    let naoLidas = 0;
    for (const r of minhas) {
      if (!r.deMim && r.em > visto) naoLidas++;
    }
    return { ultima, total: minhas.length, naoLidas: Math.min(naoLidas, 99) };
  }

  // ── CACHE PERSISTENTE DA LISTA DE GRUPOS DA ABA (22/12/2026,
  //    rodada cache-whatsapp) ───────────────────────────────────
  // Queixa do Rafael: "demora o carregamento dos grupos, não fica
  // nada salvo". Antes, TODA abertura da aba refazia ao vivo o
  // trabalho pesado: fetchAllGroups na Evolution + 1 chamada de
  // foto POR grupo e POR cliente — e o único cache de fotos era
  // um Map em memória (10 min) que o serverless apaga a cada
  // instância nova.
  // Desenho (stale-while-revalidate, no padrão da casa):
  //  - A lista (jid, nome, fotoUrl, nº de participantes) fica
  //    SALVA na config compartilhada (app_config 'shared', chave
  //    abaixo) + espelho em memória. Só a URL da foto — a imagem
  //    nunca é baixada nem guardada.
  //  - Havendo lista salva, a rota responde NA HORA com ela
  //    (aceites e visibilidade aplicados por cima, como sempre) e,
  //    se ela estiver vencida (> 5 min) ou faltar algum grupo
  //    aceito, dispara a atualização em segundo plano, sem travar
  //    a resposta; o front recarrega a lista a cada 30s, então a
  //    novidade aparece sozinha no ciclo seguinte.
  //  - Sem lista salva (primeira vez), busca ao vivo uma vez,
  //    salva e responde.
  //  - Falha da Evolution com lista salva existente = responde a
  //    salva: a atualização só sobrescreve o cache quando o
  //    fetchAllGroups devolve grupos — nunca apaga o que estava
  //    bom. A aba não quebra por causa da Evolution.
  const CHAVE_CACHE_GRUPOS_WA = "monitoramentoWhatsappGruposCache";
  const TTL_CACHE_GRUPOS_WA_MS = 5 * 60_000;
  const FOTOS_POR_RODADA = 30;

  interface GrupoCacheWa {
    jid: string;
    nome: string;
    fotoUrl: string | null;
    participantes?: number;
  }
  interface CacheGruposWa {
    grupos: GrupoCacheWa[];
    fotosClientes: Record<string, string | null>;
    /** Quando a foto de cada conversa foi pedida pela última vez. */
    fotosEm: Record<string, string>;
    atualizadoEm: string;
  }
  let cacheGruposWaMemoria: CacheGruposWa | null = null;
  let cacheGruposWaLeitura: {
    valor: CacheGruposWa | null;
    expira: number;
  } | null = null;
  let refreshGruposWaEmAndamento: Promise<void> | null = null;

  function normalizarCacheGruposWa(bruto: any): CacheGruposWa | null {
    if (!bruto || typeof bruto !== "object" || !Array.isArray(bruto.grupos)) {
      return null;
    }
    const grupos: GrupoCacheWa[] = [];
    for (const g of bruto.grupos) {
      if (!g || typeof g.jid !== "string" || !g.jid.endsWith("@g.us")) continue;
      grupos.push({
        jid: g.jid,
        nome: typeof g.nome === "string" && g.nome ? g.nome : rotuloGrupoSemNome(g.jid),
        fotoUrl: typeof g.fotoUrl === "string" && g.fotoUrl ? g.fotoUrl : null,
        ...(typeof g.participantes === "number"
          ? { participantes: g.participantes }
          : {}),
      });
    }
    if (!grupos.length) return null;
    const fotosClientes: Record<string, string | null> = {};
    if (bruto.fotosClientes && typeof bruto.fotosClientes === "object") {
      for (const [jid, url] of Object.entries(bruto.fotosClientes)) {
        fotosClientes[jid] =
          typeof url === "string" && url ? (url as string) : null;
      }
    }
    return {
      grupos,
      fotosClientes,
      fotosEm: bruto.fotosEm && typeof bruto.fotosEm === "object" ? { ...bruto.fotosEm } : {},
      atualizadoEm:
        typeof bruto.atualizadoEm === "string" && bruto.atualizadoEm
          ? bruto.atualizadoEm
          : new Date(0).toISOString(),
    };
  }

  async function lerCacheGruposWa(): Promise<CacheGruposWa | null> {
    const agora = Date.now();
    if (cacheGruposWaLeitura && cacheGruposWaLeitura.expira > agora) {
      return cacheGruposWaLeitura.valor;
    }
    let valor: CacheGruposWa | null = cacheGruposWaMemoria;
    const cfg = await lerConfigCompartilhada().catch(() => null);
    const normalizado = normalizarCacheGruposWa(cfg?.[CHAVE_CACHE_GRUPOS_WA]);
    if (normalizado) valor = normalizado;
    cacheGruposWaMemoria = valor;
    cacheGruposWaLeitura = { valor, expira: agora + 30_000 };
    return valor;
  }

  function definirCacheGruposWa(valor: CacheGruposWa) {
    cacheGruposWaMemoria = valor;
    cacheGruposWaLeitura = { valor, expira: Date.now() + 30_000 };
    void gravarChaveConfigCompartilhada(CHAVE_CACHE_GRUPOS_WA, valor).catch(
      () => false
    );
  }

  /** Busca ao vivo (fetchAllGroups + foto por grupo/cliente) e
   *  SALVA o resultado. Só sobrescreve o cache quando a Evolution
   *  devolve a lista de grupos: erro ou lista vazia mantém o que
   *  estava salvo. Chamadas simultâneas dividem a mesma busca. */
  async function atualizarCacheGruposWa(): Promise<void> {
    if (refreshGruposWaEmAndamento) return refreshGruposWaEmAndamento;
    refreshGruposWaEmAndamento = (async () => {
      try {
        const infos = await infosDaInstancia();
        if (!infos.size) return; // Evolution falhou/vazia: mantém o salvo
        const antigo = await lerCacheGruposWa().catch(() => null);
        const registros = (await lerRegistrosDaLista().catch(() => null)) ?? registrosDaMemoria();
        const recente = new Map<string, string>();
        for (const r of registros) {
          if (r.em > (recente.get(r.jid) || "")) recente.set(r.jid, r.em);
        }
        const maisNova = (a: string, b: string) => (recente.get(b) || "").localeCompare(recente.get(a) || "");
        const clientes = [...recente.keys()].filter((j) => j.endsWith(SUFIXO_CLIENTE)).sort(maisNova);
        const aceitos = (await lerAceitesWhatsapp().catch(() => aceitesMemoria)).grupos;
        const outros = [...infos.keys()].filter((j) => !aceitos.includes(j)).sort(maisNova);

        // A foto que já se tinha só sai quando vence. Primeiro as que vêm
        // prontas nas listas; depois um pouco por rodada, das conversas
        // mais recentes: pedir as ~400 juntas (até 26/12/2026) fazia o
        // WhatsApp recusar todas, e o vazio era salvo por cima.
        const fotos: Record<string, string | null> = { ...(antigo?.fotosClientes || {}) };
        for (const g of antigo?.grupos || []) fotos[g.jid] = g.fotoUrl;
        const fotosEm: Record<string, string> = { ...(antigo?.fotosEm || {}) };
        const base = evolutionBase();
        const lista = async (rota: string) => {
          if (!base) return [];
          const r = await evolutionPost(`/chat/${rota}/${encodeURIComponent(base.instancia)}`, { where: {} }, 8000).catch(() => null);
          return Array.isArray(r?.json) ? r!.json : [];
        };
        const prontas = fotosDasListas(...(await Promise.all([lista("findContacts"), lista("findChats")])), [...infos].map(([id, i]) => ({ id, pictureUrl: i.foto })));
        const agoraIso = new Date().toISOString();
        for (const [jid, url] of Object.entries(prontas)) {
          if (!fotoValida(fotos[jid])) { fotos[jid] = url; fotosEm[jid] = agoraIso; }
        }
        let vazias = 0;
        const fim = Date.now() + 25_000;
        await emFila(
          fotosParaBuscar([...aceitos.filter((j) => infos.has(j)), ...clientes, ...outros], fotos, fotosEm, FOTOS_POR_RODADA),
          3,
          async (jid) => {
            const url = await fotoDoChat(jid);
            fotosEm[jid] = new Date().toISOString();
            if (url) { fotos[jid] = url; vazias = 0; } else { vazias++; if (!fotoValida(fotos[jid])) fotos[jid] = null; }
          },
          () => vazias >= 12 || Date.now() > fim
        );
        definirCacheGruposWa({
          grupos: [...infos.entries()]
            .map(([jid, info]) => ({
              jid,
              nome: info.nome,
              fotoUrl: fotos[jid] ?? null,
              ...(info.participantes ? { participantes: info.participantes } : {}),
            }))
            .sort((a, b) => a.nome.localeCompare(b.nome)),
          fotosClientes: Object.fromEntries(clientes.map((j) => [j, fotos[j] ?? null])),
          fotosEm: Object.fromEntries([...infos.keys(), ...clientes].filter((j) => fotosEm[j]).map((j) => [j, fotosEm[j]])),
          atualizadoEm: new Date().toISOString(),
        });
      } catch {
        /* o cache antigo segue valendo */
      }
    })();
    try {
      await refreshGruposWaEmAndamento;
    } finally {
      refreshGruposWaEmAndamento = null;
    }
  }

  /** Dispara a atualização em segundo plano quando o cache está
   *  vencido ou não cobre algum grupo aceito. Nunca trava a rota. */
  function talvezAtualizarCacheGruposWa(
    cache: CacheGruposWa,
    jidsAceitos: string[]
  ) {
    const vencido =
      Date.now() - new Date(cache.atualizadoEm).getTime() >
      TTL_CACHE_GRUPOS_WA_MS;
    const faltaAceito = jidsAceitos.some(
      (jid) => !cache.grupos.some((g) => g.jid === jid)
    );
    if (vencido || faltaAceito) void atualizarCacheGruposWa();
  }

  // ── Lista de conversas da aba ───────────────────────────────
  router.get("/whatsapp/conversas", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    let vistos: Record<string, string> = {};
    try {
      const bruto =
        typeof req.query?.vistos === "string"
          ? JSON.parse(req.query.vistos)
          : null;
      if (bruto && typeof bruto === "object") {
        for (const [k, v] of Object.entries(bruto)) {
          if (typeof v === "string") vistos[k] = v;
        }
      }
    } catch {
      /* vistos inválido: tudo conta como não lido */
    }
    const [aceites, responder, selecao, conexao] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      lerSelecaoGrupos().catch(() => null),
      estadoConexaoRapido(),
    ]);
    const registros: RegistroMensagem[] =
      (await lerRegistrosDaLista().catch(() => null)) ?? registrosDaMemoria();
    const nomePorContato = await indiceContatos.nomes();
    // CACHE DA LISTA (rodada cache-whatsapp): com lista salva, nome,
    // foto e participantes vêm DELA — nenhuma chamada à Evolution
    // nesta rota — e a atualização roda em segundo plano. Sem
    // lista salva, busca ao vivo uma vez (comportamento antigo),
    // coleta as fotos e SALVA pra próxima abertura ser imediata.
    const cacheWa = await lerCacheGruposWa().catch(() => null);
    const fotosColetadas = new Map<string, string | null>();
    const fotosClientesColetadas = new Map<string, string | null>();
    let infos: Map<string, { nome: string; participantes?: number }>;
    let nomes: Map<string, string>;
    let fotoDoGrupo: (jid: string) => Promise<string | null>;
    let fotoDoCliente: (jid: string) => Promise<string | null>;
    if (cacheWa) {
      infos = new Map(
        cacheWa.grupos.map((g) => [
          g.jid,
          {
            nome: g.nome,
            ...(g.participantes ? { participantes: g.participantes } : {}),
          },
        ])
      );
      nomes = new Map<string, string>(
        cacheWa.grupos.map((g) => [g.jid, g.nome] as [string, string])
      );
      const fotoPorGrupo = new Map<string, string | null>(
        cacheWa.grupos.map((g) => [g.jid, g.fotoUrl] as [string, string | null])
      );
      fotoDoGrupo = async (jid) => fotoPorGrupo.get(jid) ?? null;
      fotoDoCliente = async (jid) => cacheWa.fotosClientes[jid] ?? null;
      talvezAtualizarCacheGruposWa(cacheWa, aceites.grupos);
    } else {
      infos = await infosDaInstancia();
      nomes = await nomesDosGrupos(aceites.grupos).catch(
        () => new Map<string, string>()
      );
      fotoDoGrupo = async (jid) => {
        const f = await fotoDoChat(jid);
        fotosColetadas.set(jid, f);
        return f;
      };
      // Sem lista salva: só as primeiras ao vivo; o resto vem aos poucos.
      let aoVivo = 0;
      fotoDoCliente = async (jid) => {
        if (++aoVivo > 12) return null;
        const f = await fotoDoChat(jid);
        fotosClientesColetadas.set(jid, f);
        return f;
      };
    }
    // Tracinho da última mensagem minha de cada conversa.
    const ultimas = new Map<string, RegistroMensagem>();
    for (const r of registros) {
      if (temOQueMostrar(r) && r.em > (ultimas.get(r.jid)?.em || "")) ultimas.set(r.jid, r);
    }
    const entregas = await extras.entregas(
      [...ultimas.values()].filter((r) => r.deMim && r.tipoMidia !== "apagada").map((r) => ({
        id: r.mensagemId, em: r.em,
        pessoas: r.jid.endsWith("@g.us") ? Math.max(1, (infos.get(r.jid)?.participantes || 100_000) - 1) : 1,
      }))
    );
    if (u.isAdmin && !depoisDaResposta(() => extras.garantirEventos())) await extras.garantirEventos().catch(() => {});
    const grupos = await Promise.all(
      aceites.grupos
        .filter((jid) => podeVerConversaAba(u, aceites, jid))
        .map(async (jid) => {
          const info = infos.get(jid);
          const { ultima, total, naoLidas } = resumoDaConversa(
            registros,
            jid,
            vistos
          );
          return {
            tipo: "grupo" as const,
            jid,
            nome: info?.nome || nomes.get(jid) || rotuloGrupoSemNome(jid),
            ...(info?.participantes
              ? { participantes: info.participantes }
              : {}),
            ...(cacheWa || conexao.conectado
              ? { fotoUrl: await fotoDoGrupo(jid) }
              : {}),
            vinculo: selecao?.vinculos?.[jid] || "",
            possoResponder: podeResponderEm(u, responder, jid),
            ultima: ultima
              ? {
                  texto: ultima.tipoMidia === "apagada" ? "" : ultima.texto,
                  tipoMidia: ultima.tipoMidia,
                  em: ultima.em,
                  deMim: ultima.deMim,
                  ...(entregas.get(ultima.mensagemId) ? { entrega: entregas.get(ultima.mensagemId) } : {}),
                  // Autor da última mensagem: a prévia do grupo
                  // mostra "Max: ..." igual ao WhatsApp (23/12/2026).
                  ...(ultima.remetenteNome
                    ? { autor: ultima.remetenteNome }
                    : {}),
                }
              : undefined,
            em: ultima?.em,
            totalMensagens: total,
            naoLidas,
          };
        })
    );
    grupos.sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
    const jidsClientes: string[] = [
      ...new Set(
        registros
          .filter((r) => r.jid.endsWith("@s.whatsapp.net"))
          .map((r) => String(r.jid))
      ),
    ];
    const clientes = await Promise.all(
      jidsClientes
        .filter((jid) => podeVerConversaAba(u, aceites, jid))
        .map(async (jid) => {
          const { ultima, total, naoLidas } = resumoDaConversa(
            registros,
            jid,
            vistos
          );
          return {
            tipo: "cliente" as const,
            jid,
            nome: nomePorContato(jid) || nomeDoContato(registros, jid),
            ...(cacheWa || conexao.conectado
              ? { fotoUrl: await fotoDoCliente(jid) }
              : {}),
            possoResponder: u.isAdmin,
            ultima: ultima
              ? {
                  texto: ultima.tipoMidia === "apagada" ? "" : ultima.texto,
                  tipoMidia: ultima.tipoMidia,
                  em: ultima.em,
                  deMim: ultima.deMim,
                  ...(entregas.get(ultima.mensagemId) ? { entrega: entregas.get(ultima.mensagemId) } : {}),
                }
              : undefined,
            em: ultima?.em,
            totalMensagens: total,
            naoLidas,
          };
        })
    );
    clientes.sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
    // Primeira vez (sem cache): salva a lista recém-buscada pra
    // próxima abertura responder na hora (rodada cache-whatsapp).
    if (!cacheWa && infos.size) {
      const fotosClientesObj: Record<string, string | null> = {};
      for (const [jid, f] of fotosClientesColetadas) {
        fotosClientesObj[jid] = f;
      }
      definirCacheGruposWa({
        grupos: [...infos.entries()].map(([jid, info]) => ({
          jid,
          nome: info.nome,
          fotoUrl: fotosColetadas.get(jid) ?? null,
          ...(info.participantes ? { participantes: info.participantes } : {}),
        })),
        fotosClientes: fotosClientesObj,
        fotosEm: {},
        atualizadoEm: new Date().toISOString(),
      });
    }
    // Pendentes de aceite (só o admin vê): grupos que existem na
    // instância ou já têm mensagens gravadas e ainda NÃO foram
    // aceitos — é a fila "represada" do CRM.
    let pendentesAceite: Array<{ jid: string; nome: string }> = [];
    if (u.isAdmin) {
      const conhecidos = new Set<string>([
        ...infos.keys(),
        ...registros
          .filter((r) => r.jid.endsWith("@g.us"))
          .map((r) => r.jid),
      ]);
      // Com cache, os nomes dos pendentes já estão no mapa salvo —
      // nada de buscar ao vivo só pra montar esta lista.
      const nomesPend = cacheWa
        ? nomes
        : await nomesDosGrupos([...conhecidos]).catch(
            () => new Map<string, string>()
          );
      pendentesAceite = [...conhecidos]
        .filter((jid) => !aceites.grupos.includes(jid))
        .map((jid) => ({
          jid,
          nome: infos.get(jid)?.nome || nomesPend.get(jid) || rotuloGrupoSemNome(jid),
        }));
    }
    const euRow = await localUsersService.findById(u.id).catch(() => null);
    return res.json({
      ok: true,
      eu: {
        id: u.id,
        nome: euRow?.profile?.nome || u.email,
        isAdmin: u.isAdmin,
      },
      // Usuário comum NÃO recebe o número conectado (23/12/2026):
      // a conexão é assunto do admin — a tela dele nem mostra a
      // pílula de status, e o payload não vaza o número.
      conexao: u.isAdmin ? conexao : { ...conexao, numero: null },
      grupos,
      clientes,
      pendentesAceite,
      geradoEm: new Date().toISOString(),
    });
  });

  // ── Mensagens de uma conversa da aba ────────────────────────
  router.get(
    "/whatsapp/conversas/:jid/mensagens",
    async (req: any, res: any) => {
      const u = exigirUsuario(req, res);
      if (!u) return;
      const jid = decodeURIComponent(String(req.params?.jid || ""));
      const limite = Math.min(
        500,
        Math.max(1, Number(req.query?.limite) || 200)
      );
      const [aceites, responder, selecao, conexao] = await Promise.all([
        lerAceitesWhatsapp().catch(() => aceitesMemoria),
        lerResponder().catch(() => ({}) as Record<string, string[]>),
        lerSelecaoGrupos().catch(() => null),
        estadoConexaoEvolution(),
      ]);
      const ehGrupo = jid.endsWith("@g.us");
      // TRAVA 1: grupo não aceito nem existe pra aba (404) — nem
      // pro admin, igual ao "represado" do CRM.
      if (ehGrupo && !aceites.grupos.includes(jid)) {
        return res.status(404).json({
          error:
            "Este grupo não está aceito na aba WhatsApp. Quem aceita é o administrador, em Configurações → Usuários.",
        });
      }
      // TRAVA 2: sem aceite de visibilidade pra este usuário = 403
      // NO SERVIDOR (a tela nem recebe as mensagens).
      if (!podeVerConversaAba(u, aceites, jid)) {
        return res.status(403).json({
          error:
            "Esta conversa não foi liberada pra você pelo administrador.",
        });
      }
      const registros = await lerRegistrosDaConversa(jid, limite);
      const pessoas = ehGrupo
        ? Math.max(1, ((await lerCacheGruposWa().catch(() => null))?.grupos.find((g) => g.jid === jid)?.participantes || 100_000) - 1)
        : 1;
      const entregas: Map<string, Entrega> = await extras.entregas(
        registros.filter((r) => r.deMim && r.tipoMidia !== "apagada").map((r) => ({ id: r.mensagemId, em: r.em, pessoas }))
      );
      const mensagens = registros.map((r) => ({
        id: r.mensagemId,
        autor: r.remetenteNome,
        ...(u.isAdmin && ehGrupo && !r.deMim && r.remetenteJid ? { autorJid: r.remetenteJid } : {}),
        // Apagada: o texto só vai para o administrador, e só das que
        // saíram do número dele.
        texto: r.tipoMidia === "apagada" && !(u.isAdmin && r.deMim) ? "" : r.texto,
        tipoMidia: r.tipoMidia,
        ...(r.tipoMidia === "apagada" && u.isAdmin && r.deMim && r.tipoAntes ? { tipoAntes: r.tipoAntes } : {}),
        ...(entregas.get(r.mensagemId) ? { entrega: entregas.get(r.mensagemId) } : {}),
        em: r.em,
        deMim: r.deMim,
        ...(r.citadaId ? { citadaId: r.citadaId } : {}),
        ...(r.citadaInfo ? { citada: r.citadaInfo } : {}),
        ...(r.editada ? { editada: true } : {}),
        ...(r.transcricao ? { transcricao: r.transcricao } : {}),
        ...(r.nomeArquivo ? { nomeArquivo: r.nomeArquivo } : {}),
        ...(r.mimeArquivo ? { mimeArquivo: r.mimeArquivo } : {}),
        ...(r.reacoes?.length ? { reacoes: r.reacoes } : {}),
      }));
      let nome = rotuloGrupoSemNome(jid);
      let participantes: number | undefined;
      // Nome, participantes e foto: primeiro o CACHE SALVO da
      // lista (rodada cache-whatsapp) — abrir a conversa também
      // não pode esperar a Evolution. Sem o jid no cache, cai pro
      // caminho ao vivo de sempre.
      const cacheMsg = await lerCacheGruposWa().catch(() => null);
      if (cacheMsg) talvezAtualizarCacheGruposWa(cacheMsg, aceites.grupos);
      let fotoUrl: string | null = null;
      let fotoResolvida = false;
      if (ehGrupo) {
        const gCache = cacheMsg?.grupos.find((g) => g.jid === jid);
        if (gCache) {
          nome = gCache.nome;
          participantes = gCache.participantes;
          fotoUrl = gCache.fotoUrl;
          fotoResolvida = true;
        } else {
          const infos = await infosDaInstancia();
          const info = infos.get(jid);
          if (info) {
            nome = info.nome;
            participantes = info.participantes;
          } else {
            const nomes = await nomesDosGrupos([jid]).catch(
              () => new Map<string, string>()
            );
            nome = nomes.get(jid) || nome;
          }
        }
      } else {
        nome =
          (await indiceContatos.nomes())(jid) || nomeDoContato(registros, jid);
        if (cacheMsg && jid in cacheMsg.fotosClientes) {
          fotoUrl = cacheMsg.fotosClientes[jid];
          fotoResolvida = true;
        }
      }
      return res.json({
        ok: true,
        jid,
        tipo: ehGrupo ? "grupo" : "cliente",
        nome,
        ...(participantes ? { participantes } : {}),
        ...(fotoResolvida
          ? { fotoUrl }
          : conexao.conectado
            ? { fotoUrl: await fotoDoChat(jid) }
            : {}),
        vinculo: ehGrupo ? selecao?.vinculos?.[jid] || "" : "",
        monitorado: ehGrupo && !!selecao?.jids.has(jid),
        possoResponder: ehGrupo ? podeResponderEm(u, responder, jid) : u.isAdmin,
        ...(ehGrupo ? {} : { numero: numeroDoContato(jid) }),
        conectado: conexao.conectado,
        mensagens,
        geradoEm: new Date().toISOString(),
      });
    }
  );

  // ── Responder num grupo PELA ABA (aceite + visibilidade +
  //    responder; mesmo núcleo de envio do Monitor) ───────────
  router.post("/whatsapp/enviar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const texto =
      typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
    // Conversa individual (26/12/2026): só o administrador escreve.
    const individual = jid.endsWith(SUFIXO_CLIENTE);
    if (!jid.endsWith("@g.us") && !individual) {
      return res.status(400).json({ error: "Essa conversa não aceita envio por aqui." });
    }
    if (individual && !u.isAdmin) {
      return res.status(403).json({ error: "Só o administrador escreve em conversa individual. Nada foi enviado." });
    }
    if (!texto) {
      return res
        .status(400)
        .json({ error: "Escreva a mensagem antes de enviar." });
    }
    if (texto.length > 4096) {
      return res
        .status(400)
        .json({ error: "Mensagem muito longa (máximo 4096 caracteres)." });
    }
    const [aceites, responder, selecao] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      lerSelecaoGrupos().catch(() => null),
    ]);
    if (!individual && !aceites.grupos.includes(jid)) {
      return res.status(404).json({
        error:
          "Este grupo não está aceito na aba WhatsApp — nada foi enviado. Quem aceita é o administrador, em Configurações → Usuários.",
      });
    }
    if (!podeVerConversaAba(u, aceites, jid)) {
      return res.status(403).json({
        error:
          "Esta conversa não foi liberada pra você pelo administrador — nada foi enviado.",
      });
    }
    if (!podeResponderEm(u, responder, jid)) {
      return res.status(403).json({
        error:
          "Você pode ver este grupo, mas não responder nele. Quem libera a resposta é o administrador, em Configurações → Usuários.",
      });
    }
    const r = await executarEnvioGrupo(u, {
      jid,
      texto,
      // Conversa individual não marca lote.
      lote: individual ? undefined : req.body?.lote,
      lotes: individual ? undefined : req.body?.lotes,
      empreendimento:
        typeof req.body?.empreendimento === "string"
          ? req.body.empreendimento
          : undefined,
      confirmadoVendido: req.body?.confirmadoVendido === true,
      vinculo: selecao?.vinculos?.[jid] || "",
      citadaId:
        typeof req.body?.citadaId === "string" ? req.body.citadaId : undefined,
      ...(!individual && (req.body?.marcar?.tipo === "venda" || req.body?.marcar?.tipo === "marcacao")
        ? { marcar: { tipo: req.body.marcar.tipo, forcar: req.body.marcar.forcar === true } }
        : {}),
    });
    return res.status(r.status).json(r.body);
  });

  // O carimbo que amarra a postagem NESTE evento de reserva: o
  // carimbo mais novo das entradas `aguardandoGrupo` no histórico
  // dos pontos pedidos (carimboDaEntradaReserva: o LANÇAMENTO —
  // desde o horário informado de 01/01/2027 o `data` da entrada é
  // o horário em que o corretor reservou, e quem identifica ESTE
  // lançamento é o `registradoEm`). A rota de postar e a de
  // VERIFICAR usam a MESMA conta — se divergirem, a conferência
  // procura a reserva errada e o falso fracasso volta.
  const carimboDaReserva = (pontosCad: any[], lotes: LoteQl[]): string => {
    const chavesPedidas = new Set(lotes.map((l) => chaveDoLote(l.quadra, l.lote)));
    let carimbo = "";
    for (const p of pontosCad) {
      if (!chavesPedidas.has(chaveDoLote(p?.quadra, p?.lote))) continue;
      for (const h of Array.isArray(p?.historico) ? p.historico : []) {
        if (h?.aguardandoGrupo !== true) continue;
        const c = carimboDaEntradaReserva(h);
        if (c > carimbo) carimbo = c;
      }
    }
    return carimbo;
  };

  // ── Reservar pelo mapa do Monitoramento (28/12/2026; rota de
  //    volta em 29/12/2026 10:36, refinando a ordem da madrugada
  //    que tinha desligado tudo: postagem AUTOMÁTICA continua
  //    proibida — a reserva automática do site não posta nunca;
  //    esta rota só atende a caixinha manual dele): a reserva
  //    JÁ foi gravada no cadastro pelo app (botão Reservar da barra
  //    de seleção); esta rota só posta a MARCAÇÃO no(s) grupo(s) do
  //    empreendimento — e só é chamada quando ele marca a caixinha
  //    "Enviar no grupo" no cartão de confirmação (sem a
  //    caixinha, o Reservar não posta nada). Grupos pela MESMA
  //    régua do Reservar automático (gruposDoEmpreendimento),
  //    textos pelo mesmo formato de 5 linhas com a 4ª linha
  //    "Vendido" (planoPostagemReserva com a situação "Vendido" —
  //    regra dele: postou, sai como "Vendido"), e o envio pelo
  //    MESMO canal das
  //    marcações feitas no mapa (executarEnvioGrupo com marcar
  //    "marcacao": persiste a mensagem, a sincronização cria a
  //    marcação com o prazo padrão e a descida FUNDE com a reserva
  //    gravada — carimbo aguardandoGrupo). `soJids` limita a
  //    postagem (a nova tentativa depois de uma falha parcial só
  //    reposta nos grupos que falharam).
  router.post("/monitoramento/reservar-grupo", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const empreendimentoId = typeof req.body?.empreendimentoId === "string" ? req.body.empreendimentoId : "";
    const lotesBrutos: LoteQl[] = (Array.isArray(req.body?.lotes) ? req.body.lotes : [])
      .map((l: any) => ({ quadra: String(l?.quadra ?? "").trim(), lote: String(l?.lote ?? "").trim() }))
      .filter((l: LoteQl) => !!l.quadra && !!l.lote)
      .slice(0, 40);
    if (!empreendimentoId || !lotesBrutos.length) {
      return res.status(400).json({ error: "Diga o empreendimento e os lotes da reserva." });
    }
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) {
      return res.status(503).json({ error: "Banco do Monitoramento fora do ar — a reserva ficou gravada, mas nada foi postado." });
    }
    const cfg = ((await lerConfigCompartilhada().catch(() => null)) || {}) as Record<string, any>;
    const { data: empRow } = await supabase.from("empreendimentos").select("data").eq("id", empreendimentoId).maybeSingle();
    const nomeCadastro = String((empRow as any)?.data?.nome || "");
    if (!nomeCadastro) {
      return res.status(404).json({ error: "Não achei esse empreendimento — a reserva ficou gravada, mas nada foi postado." });
    }
    // IDEMPOTÊNCIA (bug dele, 29/12/2026 13:26: a reserva mostrou
    // "falhou" mas a mensagem saiu DUAS VEZES no grupo): a chave
    // da postagem amarra neste EVENTO de reserva — empreendimento
    // + lotes + o carimbo `aguardandoGrupo` mais novo do histórico
    // dos pontos (o instante do LANÇAMENTO da reserva pelo botão
    // Reservar — carimboDaEntradaReserva). Repetição da mesma reserva cai na mesma chave e
    // devolve o post existente; cancelar e reservar de novo gera
    // carimbo novo, chave nova, e posta de novo.
    const pontosCad: any[] = Array.isArray((empRow as any)?.data?.mapaPontos) ? (empRow as any).data.mapaPontos : [];
    const carimboReserva = carimboDaReserva(pontosCad, lotesBrutos);
    const chavePost = chavePostagemReserva(empreendimentoId, lotesBrutos, carimboReserva);
    const postagens: RegistroPostagensReserva = podarPostagensReserva(
      ((cfg[CHAVE_POSTAGENS_RESERVA_GRUPO] || {}) as RegistroPostagensReserva),
      Date.now()
    );
    const gravarPostagens = async () => {
      await gravarChaveConfigCompartilhada(CHAVE_POSTAGENS_RESERVA_GRUPO, postagens).catch(() => false);
    };
    const g = await gruposDoEmpreendimento(supabase, dono, empreendimentoId, cfg);
    const plano = planoPostagemReserva(lotesBrutos, g.nomeGrupo, "Vendido");
    const soJids: string[] = Array.isArray(req.body?.soJids) ? req.body.soJids.map(String) : [];
    const jids = soJids.length ? g.jids.filter((j) => soJids.includes(j)) : g.jids;
    if (!jids.length) {
      return res.json({ ok: true, postado: false, motivo: "sem_grupo", grupos: [], textos: plano.map((p) => p.texto), envios: [] });
    }
    const [aceites, responder, selecao] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      lerSelecaoGrupos().catch(() => null),
    ]);
    const envios: { grupo: string; jid: string; ok: boolean; erro?: string; jaPostado?: boolean }[] = [];
    for (const jid of jids) {
      const nomeG = g.nomes[jid] || jid;
      const liberado = aceites.grupos.includes(jid) && podeVerConversaAba(u, aceites, jid) && podeResponderEm(u, responder, jid);
      if (!liberado) {
        envios.push({ grupo: nomeG, jid, ok: false, erro: "grupo não liberado pra responder por aqui" });
        continue;
      }
      // Esta reserva já postou neste grupo (ou outra chamada da
      // MESMA reserva está postando agora): devolve o post
      // existente como sucesso — NUNCA posta a segunda vez. A
      // trava em andamento neste processo cobre as chamadas
      // simultâneas, que leram o mesmo registro na config.
      const chaveGrupoPost = `${chavePost}|${jid}`;
      const estadoAnt = postagens[chavePost]?.grupos?.[jid];
      if (postagensReservaEmAndamento.has(chaveGrupoPost) || decisaoPostagemReserva(estadoAnt, Date.now()) !== "postar") {
        envios.push({ grupo: nomeG, jid, ok: true, jaPostado: true });
        continue;
      }
      postagensReservaEmAndamento.add(chaveGrupoPost);
      try {
        // Trava ANTES de enviar, guardando o progresso por quadra:
        // se a resposta desta chamada se perder no caminho (foi o
        // que duplicou a mensagem dele), a nova tentativa lê a
        // trava/assento e não duplica; se a tentativa morreu no
        // meio do plano, a retomada pula as quadras já postas.
        if (!postagens[chavePost]) postagens[chavePost] = { grupos: {} };
        const quadrasFeitas: string[] = [...(estadoAnt?.quadras || [])];
        const idsPostados: string[] = [...(estadoAnt?.mensagemIds || [])];
        postagens[chavePost].grupos[jid] = { estado: "enviando", em: new Date().toISOString(), quadras: [...quadrasFeitas], mensagemIds: [...idsPostados] };
        await gravarPostagens();
        let okGrupo = true;
        let erroGrupo = "";
        for (const p of plano) {
          if (quadrasFeitas.includes(p.quadra)) continue;
          const r = await executarEnvioGrupo(u, {
            jid,
            texto: p.texto,
            lotes: p.lotes,
            empreendimento: nomeCadastro,
            vinculo: selecao?.vinculos?.[jid] || "",
            marcar: { tipo: "marcacao", forcar: false },
          });
          if (r.status !== 200) {
            okGrupo = false;
            erroGrupo = String((r.body as any)?.mensagem || (r.body as any)?.error || `HTTP ${r.status}`);
            break;
          }
          quadrasFeitas.push(p.quadra);
          const mid = (r.body as any)?.mensagemId;
          if (mid) idsPostados.push(String(mid));
          postagens[chavePost].grupos[jid] = { estado: "enviando", em: new Date().toISOString(), quadras: [...quadrasFeitas], mensagemIds: [...idsPostados] };
          await gravarPostagens();
        }
        if (okGrupo) {
          postagens[chavePost].grupos[jid] = { estado: "postado", em: new Date().toISOString(), quadras: quadrasFeitas, mensagemIds: idsPostados };
        } else if (quadrasFeitas.length) {
          // Parcial: guarda o progresso — a nova tentativa retoma
          // de onde parou, sem repostar o que já saiu.
          postagens[chavePost].grupos[jid] = { estado: "parcial", em: new Date().toISOString(), quadras: quadrasFeitas, mensagemIds: idsPostados };
        } else {
          // Falha de verdade, nada saiu: solta a trava — a nova
          // tentativa desta reserva pode (e deve) tentar de novo.
          delete postagens[chavePost].grupos[jid];
          if (!Object.keys(postagens[chavePost].grupos).length) delete postagens[chavePost];
        }
        await gravarPostagens();
        envios.push({ grupo: nomeG, jid, ok: okGrupo, ...(okGrupo ? {} : { erro: erroGrupo }) });
      } finally {
        postagensReservaEmAndamento.delete(chaveGrupoPost);
      }
    }
    const postado = envios.length > 0 && envios.every((e) => e.ok);
    return res.json({
      ok: true,
      postado,
      ...(postado ? {} : { motivo: "falha_envio" }),
      grupos: jids.map((j) => g.nomes[j] || j),
      textos: plano.map((p) => p.texto),
      envios,
    });
  });

  // ── VERIFICAR a postagem da reserva (BUG 31/12/2026 16:22) ──
  // A postagem de Q46 L1–6 SAIU no grupo, mas a resposta da rota
  // se perdeu no 4G ("Load failed" no fetch) e o app declarou
  // falha — falso fracasso, com risco de duplicar no "tentar de
  // novo". Agora, quando a resposta do post se perde, o app
  // chama ESTA rota antes de mostrar qualquer falha: ela confere
  // a verdade — a mensagem no feed do grupo (mon_mensagens:
  // grupo certo, texto do plano ou id do envio, janela colada
  // no carimbo da reserva) e o registro de idempotência. Se a
  // mensagem está no grupo mas o registro não assentou, ela
  // ASSENTA o registro (cura): a próxima chamada da rota de
  // postar devolve jaPostado em vez de postar a segunda vez.
  // Vereditos por grupo: postado / nao_postado / incerto (trava
  // "enviando" fresca — outra chamada ainda pode estar postando;
  // a tela NÃO declara falha nesse caso).
  router.post("/monitoramento/reservar-grupo/verificar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const empreendimentoId = typeof req.body?.empreendimentoId === "string" ? req.body.empreendimentoId : "";
    const lotesBrutos: LoteQl[] = (Array.isArray(req.body?.lotes) ? req.body.lotes : [])
      .map((l: any) => ({ quadra: String(l?.quadra ?? "").trim(), lote: String(l?.lote ?? "").trim() }))
      .filter((l: LoteQl) => !!l.quadra && !!l.lote)
      .slice(0, 40);
    if (!empreendimentoId || !lotesBrutos.length) {
      return res.status(400).json({ error: "Diga o empreendimento e os lotes da reserva." });
    }
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) {
      return res.status(503).json({ error: "Banco do Monitoramento fora do ar — não consegui verificar agora." });
    }
    const cfg = ((await lerConfigCompartilhada().catch(() => null)) || {}) as Record<string, any>;
    const { data: empRow } = await supabase.from("empreendimentos").select("data").eq("id", empreendimentoId).maybeSingle();
    if (!String((empRow as any)?.data?.nome || "")) {
      return res.status(404).json({ error: "Não achei esse empreendimento — não consegui verificar." });
    }
    const pontosCad: any[] = Array.isArray((empRow as any)?.data?.mapaPontos) ? (empRow as any).data.mapaPontos : [];
    const carimboReserva = carimboDaReserva(pontosCad, lotesBrutos);
    const chavePost = chavePostagemReserva(empreendimentoId, lotesBrutos, carimboReserva);
    const postagens: RegistroPostagensReserva = podarPostagensReserva(
      ((cfg[CHAVE_POSTAGENS_RESERVA_GRUPO] || {}) as RegistroPostagensReserva),
      Date.now()
    );
    const g = await gruposDoEmpreendimento(supabase, dono, empreendimentoId, cfg);
    const plano = planoPostagemReserva(lotesBrutos, g.nomeGrupo, "Vendido");
    const soJids: string[] = Array.isArray(req.body?.soJids) ? req.body.soJids.map(String) : [];
    const jids = soJids.length ? g.jids.filter((j) => soJids.includes(j)) : g.jids;
    if (!jids.length) {
      return res.json({ ok: true, verificado: "nao_postado", postado: false, grupos: [], textos: plano.map((p) => p.texto), envios: [] });
    }
    // Janela da conferência no feed: a postagem sai segundos
    // depois da gravação da reserva — 2 min antes do carimbo
    // (relógios) até agora. Sem carimbo, os últimos 30 min.
    const msCarimbo = carimboReserva ? +new Date(carimboReserva) : NaN;
    const desde = new Date((Number.isFinite(msCarimbo) ? msCarimbo : Date.now()) - (Number.isFinite(msCarimbo) ? 2 * 60_000 : 30 * 60_000)).toISOString();
    const textosPlano = plano.map((p) => p.texto);
    const quadrasPlano = plano.map((p) => String(p.quadra));
    const envios: { grupo: string; jid: string; ok: boolean; jaPostado?: boolean; verificado: string }[] = [];
    let curou = false;
    for (const jid of jids) {
      const nomeG = g.nomes[jid] || jid;
      const estadoAnt = postagens[chavePost]?.grupos?.[jid];
      const { data: msgs } = await supabase
        .from("mon_mensagens")
        .select("mensagem_id, texto_original")
        .eq("user_id", dono)
        .eq("grupo_jid", jid)
        .gte("recebida_em", desde)
        .order("recebida_em", { ascending: false })
        .limit(100);
      const achou = mensagemConferePostagem(textosPlano, (msgs || []) as any[], estadoAnt?.mensagemIds || []);
      const verificado = decidirVerificacaoPostagem({ estado: estadoAnt, achouNoGrupo: achou, quadrasPlano, agoraMs: Date.now() });
      if (verificado === "postado" && estadoAnt?.estado !== "postado") {
        // Cura do registro: a mensagem ESTÁ no grupo; assenta
        // pra rota de postar reconhecer a repetição e nunca
        // duplicar — mesmo se o assento original se perdeu.
        if (!postagens[chavePost]) postagens[chavePost] = { grupos: {} };
        const idsAchados = (msgs || [])
          .filter((m: any) => mensagemConferePostagem(textosPlano, [m], estadoAnt?.mensagemIds || []))
          .map((m: any) => String(m.mensagem_id || ""))
          .filter(Boolean);
        postagens[chavePost].grupos[jid] = {
          estado: "postado",
          em: new Date().toISOString(),
          quadras: [...new Set([...(estadoAnt?.quadras || []), ...quadrasPlano])],
          mensagemIds: [...new Set([...(estadoAnt?.mensagemIds || []), ...idsAchados])],
        };
        curou = true;
      }
      envios.push({ grupo: nomeG, jid, ok: verificado === "postado", ...(verificado === "postado" ? { jaPostado: true } : {}), verificado });
    }
    if (curou) {
      await gravarChaveConfigCompartilhada(CHAVE_POSTAGENS_RESERVA_GRUPO, postagens).catch(() => false);
    }
    const postado = envios.length > 0 && envios.every((e) => e.ok);
    const verificado = postado ? "postado" : envios.some((e) => e.verificado === "incerto") ? "incerto" : "nao_postado";
    return res.json({
      ok: true,
      verificado,
      postado,
      ...(postado ? {} : { motivo: verificado === "incerto" ? "inconfirmado" : "falha_envio" }),
      grupos: jids.map((j) => g.nomes[j] || j),
      textos: textosPlano,
      envios,
    });
  });

  // ── Recibos, ligação, avisos e tela do grupo ────────────────
  const extras = criarWhatsappExtras(router, {
    exigirUsuario,
    exigirAdmin,
    async podeVer(u, jid) {
      const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
      if (jid.endsWith("@g.us") && !aceites.grupos.includes(jid)) return { status: 404, error: "Este grupo não está na sua lista." };
      return podeVerConversaAba(u, aceites, jid) ? null : { status: 403, error: "Esta conversa não foi liberada pra você pelo administrador." };
    },
    base: evolutionBase,
    get: evolutionFetch,
    post: evolutionPost,
    registros: lerRegistrosDaConversa,
    nomes: () => indiceContatos.nomes(),
    async numeroConectado() {
      const c = await estadoConexaoEvolution();
      return (c.numero || c.numeroPareado || "").replace(/\D/g, "");
    },
    foto: fotoDoChat,
    fotosParticipantes: () => lerFotosParticipantes(),
    guardarFotos(f) {
      fotosParticipantesMemoria = f;
      void gravarChaveConfigCompartilhada(CHAVE_FOTOS_PARTICIPANTES, f).catch(() => false);
    },
    esquecerGrupos() {
      fotoCache.clear();
      if (cacheGruposWaMemoria) cacheGruposWaMemoria = { ...cacheGruposWaMemoria, atualizadoEm: new Date(0).toISOString() };
      cacheGruposWaLeitura = null;
    },
    dono: resolverUsuarioDonoMonitoramento,
  });

  // ── Nova conversa: pelo número ou por alguém do grupo (só admin) ──
  router.post("/whatsapp/contato", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    const base = evolutionBase();
    if (!base) return res.status(503).json({ error: "O WhatsApp não está configurado no servidor." });
    const inst = encodeURIComponent(base.instancia);
    const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const abrir = async (jid: string, nome = "") =>
      res.json({ ok: true, jid, numero: numeroDoContato(jid), nome: (await indiceContatos.nomes())(jid) || nome });

    const participante = texto(req.body?.participante);
    if (participante) {
      const nome = texto(req.body?.nome);
      const direto = jidDoParticipante({ id: participante });
      if (direto) return abrir(direto, nome);
      const grupo = texto(req.body?.grupo);
      const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
      if (!aceites.grupos.includes(grupo)) return res.status(404).json({ error: "Este grupo não está na sua lista." });
      let info: any = null;
      try {
        const r = await evolutionFetch(`/group/findGroupInfos/${inst}?groupJid=${encodeURIComponent(grupo)}`);
        info = r.json?.id ? r.json : r.json?.data || null;
      } catch { /* cai no nome */ }
      const p = (Array.isArray(info?.participants) ? info.participants : []).find((x: any) => String(x?.id || "") === participante || String(x?.lid || "") === participante);
      const jid = jidDoParticipante(p);
      if (jid) return abrir(jid, nome);
      // O WhatsApp escondeu o número: serve a conversa que ele já tem
      // com alguém do MESMO nome, se for uma só.
      const iguais = nome ? await indiceContatos.comNome(nome) : [];
      if (iguais.length === 1) return abrir(iguais[0], nome);
      return res.status(404).json({ error: `O WhatsApp não mostra o número de ${nome || "quem escreveu"}. Toque em Nova conversa e digite o número.` });
    }

    const numero = numeroParaWhatsapp(req.body?.numero);
    if (!numero) return res.status(400).json({ error: "Digite o número com DDD. Exemplo: 93 99999-9999." });
    try {
      const r = await evolutionPost(`/chat/whatsappNumbers/${inst}`, { numbers: [numero] }, 12_000);
      const lista: any[] = Array.isArray(r.json) ? r.json : [];
      if (!r.ok || !lista.length) return res.status(502).json({ error: "Não consegui conferir esse número agora. Tente de novo." });
      const achado = lista.find((x) => x?.exists === true);
      const jid = jidDoParticipante({ id: achado?.jid }) || (achado ? `${numero}${SUFIXO_CLIENTE}` : "");
      if (!jid) return res.status(404).json({ error: "Esse número não tem WhatsApp. Confira o DDD e o número." });
      return abrir(jid);
    } catch {
      return res.status(502).json({ error: "Não consegui conferir esse número agora. Tente de novo." });
    }
  });

  // ── Marcar lote pelo mapa: grupos, mapas, último PDF e quem marcou ─
  router.get("/whatsapp/marcar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    try {
      const c = await contextoMarcar(u);
      return res.json({
        ok: true,
        eu: { nome: c.eu.nome, jid: c.eu.jid },
        grupos: c.grupos,
        situacao: c.situacao,
        reservadosPorMim: c.reservadosPorMim,
      });
    } catch (e: any) {
      return res.status(503).json({ error: e?.message || "Não consegui carregar os mapas." });
    }
  });

  let linhasMarcarCache: { valor: Array<{ id: string; data: any }>; expira: number } | null = null;
  /** Empreendimentos só com nome e bolinhas (cache de 20 s). */
  async function linhasComPontos(supabase: any): Promise<Array<{ id: string; data: any }>> {
    if (!linhasMarcarCache || linhasMarcarCache.expira < Date.now()) {
      const { data, error } = await lerEmpreendimentosCopia(supabase);
      if (error || !Array.isArray(data)) throw new Error("Não consegui ler os empreendimentos.");
      linhasMarcarCache = {
        expira: Date.now() + 20_000,
        valor: (data as any[]).map((e) => ({
          id: e.id,
          data: {
            nome: e.data?.nome || "",
            mapaPontos: (Array.isArray(e.data?.mapaPontos) ? e.data.mapaPontos : []).map((p: any) => ({ quadra: p?.quadra, lote: p?.lote, status: p?.status })),
          },
        })),
      };
    }
    return linhasMarcarCache!.valor;
  }

  let linhasCentralCache: { valor: Array<{ id: string; data: any }>; expira: number } | null = null;
  /** Empreendimentos com a bolinha COMPLETA que a Central lê
   *  (histórico, reserva do painel e o carimbo de vencida): sem
   *  eles, montarCentral não enxerga a reserva do cadastro — foi
   *  o caso Q44 do Paes (31/12/2026), em que a reserva dele feita
   *  pelo painel não segurava o "contando" e o lote saía com o
   *  selo errado de vencida. Cache próprio de 20 s, só da rota
   *  /monitoramento/central (o fluxo de Marcar segue com a versão
   *  enxuta acima). */
  async function linhasComPontosCompletos(supabase: any): Promise<Array<{ id: string; data: any }>> {
    if (!linhasCentralCache || linhasCentralCache.expira < Date.now()) {
      const { data, error } = await lerEmpreendimentosCopia(supabase);
      if (error || !Array.isArray(data)) throw new Error("Não consegui ler os empreendimentos.");
      linhasCentralCache = {
        expira: Date.now() + 20_000,
        valor: (data as any[]).map((e) => ({
          id: e.id,
          data: {
            nome: e.data?.nome || "",
            mapaPontos: (Array.isArray(e.data?.mapaPontos) ? e.data.mapaPontos : []).map((p: any) => ({
              quadra: p?.quadra, lote: p?.lote, status: p?.status,
              ...(p?.reserva ? { reserva: p.reserva } : {}),
              ...(p?.reservaVencida ? { reservaVencida: p.reservaVencida } : {}),
              ...(Array.isArray(p?.historico) ? { historico: p.historico } : {}),
            })),
          },
        })),
      };
    }
    return linhasCentralCache!.valor;
  }
  async function contextoMarcar(u: UsuarioResolvidoMon) {
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) throw new Error("Banco do Monitoramento fora do ar.");
    const [aceites, responder, selecao] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      lerSelecaoGrupos().catch(() => null),
    ]);
    const jids = [...(selecao?.jids || [])].filter(
      (j) => podeVerConversaAba(u, aceites, j) && podeResponderEm(u, responder, j)
    );
    const agora = new Date();
    const dias = (n: number) => new Date(agora.getTime() - n * 86_400_000).toISOString();
    const linhas = await linhasComPontos(supabase);
    const [docsR, marcR, meuR, reservasR, prazo, usuario, nomes] = await Promise.all([
      supabase
        .from("mon_mensagens")
        .select("mensagem_id, grupo_jid, remetente_jid, remetente_nome, recebida_em, deMim:resultado->>deMim, apagada:resultado->>apagada, arquivo:documento->>nomeArquivo, emp:documento->>empreendimento, por:documento->>identificadoPor")
        .eq("user_id", dono)
        .eq("tipo_midia", "documento")
        .in("grupo_jid", jids.length ? jids : ["-"])
        .gte("recebida_em", dias(120))
        .order("recebida_em", { ascending: false })
        .limit(400),
      supabase
        .from("mon_marcacoes")
        .select("id, empreendimento_id, quadra, lote, corretor_nome, corretor_jid, estado, ocorrida_em, expira_em, mensagem_id, texto_original, data")
        .eq("user_id", dono)
        .gte("ocorrida_em", dias(60))
        .limit(3000),
      supabase
        .from("mon_mensagens")
        .select("remetente_jid, remetente_nome")
        .eq("user_id", dono)
        .eq("resultado->>deMim", "true")
        .like("grupo_jid", "%@g.us")
        .not("remetente_jid", "is", null)
        .order("recebida_em", { ascending: false })
        .limit(1),
      u.isAdmin
        ? supabase.from("mapas_reserva").select("empreendimento_id, lotes")
        : Promise.resolve({ data: [] as any[] }),
      prazoReservaHorasDoPainel().catch(() => 24),
      localUsersService.findById(u.id).catch(() => null),
      nomesDosGrupos(jids).catch(() => new Map<string, string>()),
    ]);
    if (marcR.error) throw new Error("Não consegui ler as marcações.");
    const nome = usuario?.profile?.nome || u.email || "Você";
    // O número conectado é o do administrador: é ele no grupo. Outra
    // pessoa que marque pelo sistema leva o próprio nome.
    const meu: any = u.isAdmin ? (meuR.data || [])[0] : null;
    const eu = {
      nome,
      jid: meu?.remetente_jid || `usuario:${u.id}`,
      nomeNoGrupo: meu?.remetente_nome || nome,
    };
    const docs = ((docsR.data || []) as any[])
      .filter((d) => d.arquivo && d.apagada !== "true" && !nomeDeArquivoNaoEMapa(d.arquivo))
      .map((d) => ({
        jid: d.grupo_jid as string,
        mensagemId: d.mensagem_id as string,
        arquivo: d.arquivo as string,
        remetente: (d.remetente_nome || "") as string,
        remetenteJid: (d.remetente_jid || undefined) as string | undefined,
        em: d.recebida_em as string,
        deMim: d.deMim === "true",
        empId: (empreendimentoDoArquivo(d.arquivo, linhas) ||
          (d.por === "manual" ? encontrarEmpreendimento(linhas, d.emp || "") : null))?.id || "",
      }));
    const marcacoes = (marcR.data || []) as MarcacaoBanco[];
    const situacao = situacaoDosLotes(marcacoes, linhas, agora, prazo);
    const comMapa = new Set(linhas.filter((l) => l.data.mapaPontos.length > 0).map((l) => l.id));
    const grupos = jids.map((jid) => {
      const ids = new Set<string>();
      const pdf: Record<string, { mensagemId: string; arquivo: string; em: string; remetente: string }> = {};
      for (const d of docs) {
        if (d.jid !== jid || !comMapa.has(d.empId)) continue;
        ids.add(d.empId);
        pdf[d.empId] ||= { mensagemId: d.mensagemId, arquivo: d.arquivo, em: d.em, remetente: d.remetente };
      }
      const vinculo = selecao?.vinculos?.[jid] || "";
      const nomesDele = marcacoes.filter((m) => m.data?.grupoJid === jid).map((m) => m.empreendimento_id || "");
      if (vinculo && vinculo !== VINCULO_MULTI) nomesDele.push(vinculo);
      for (const n of new Set(nomesDele)) {
        const l = encontrarEmpreendimento(linhas, n);
        if (l && comMapa.has(l.id)) ids.add(l.id);
      }
      return { jid, nome: rotuloGrupo(jid, nomes), mapas: [...ids], pdf };
    });
    const reservadosPorMim: Record<string, string[]> = {};
    for (const r of ((reservasR as any).data || []) as any[]) {
      reservadosPorMim[r.empreendimento_id] = Object.entries(r.lotes || {})
        .filter(([, s]) => s === "livre")
        .map(([k]) => k);
    }
    return { eu, grupos, situacao, linhas, docs, reservadosPorMim };
  }

  // ── Editar/apagar mensagem minha (mecanismo do CRM) ─────────
  const ehConversa = (jid: string) => jid.endsWith("@g.us") || jid.endsWith(SUFIXO_CLIENTE);
  async function checarAcaoNaConversa(
    u: UsuarioResolvidoMon,
    jid: string
  ): Promise<{ status: number; error: string } | null> {
    // Conversa individual: só o administrador mexe.
    if (jid.endsWith(SUFIXO_CLIENTE)) {
      return u.isAdmin ? null : { status: 403, error: "Só o administrador escreve em conversa individual. Nada foi feito." };
    }
    const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
    if (!aceites.grupos.includes(jid)) {
      return {
        status: 404,
        error: "Este grupo não está aceito na aba WhatsApp.",
      };
    }
    if (!podeVerConversaAba(u, aceites, jid)) {
      return {
        status: 403,
        error: "Esta conversa não foi liberada pra você pelo administrador.",
      };
    }
    const responder = await lerResponder().catch(
      () => ({}) as Record<string, string[]>
    );
    if (!podeResponderEm(u, responder, jid)) {
      return {
        status: 403,
        error:
          "Editar/apagar exige a permissão de responder neste grupo. Quem libera é o administrador, em Configurações → Usuários.",
      };
    }
    return null;
  }

  async function checarEvolutionPronta(): Promise<{
    status: number;
    body: any;
  } | null> {
    const base = evolutionBase();
    if (!base) {
      return {
        status: 503,
        body: {
          error:
            "A Evolution do Monitoramento não está configurada no servidor — nada foi feito.",
        },
      };
    }
    const conexao = await estadoConexaoEvolution();
    if (!conexao.conectado) {
      return {
        status: 409,
        body: {
          error: "whatsapp_nao_conectado",
          mensagem:
            "O WhatsApp não está conectado agora — nada foi feito. Conecte em WhatsApp → Conexão e tente de novo.",
        },
      };
    }
    return null;
  }

  router.post("/whatsapp/editar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    const novoTexto =
      typeof req.body?.texto === "string" ? req.body.texto.trim() : "";
    if (!ehConversa(jid)) {
      return res
        .status(400)
        .json({ error: "Conversa inválida." });
    }
    if (!mensagemId) {
      return res.status(400).json({ error: "Faltou o id da mensagem." });
    }
    if (!novoTexto) {
      return res
        .status(400)
        .json({ error: "Escreva o novo texto da mensagem." });
    }
    if (novoTexto.length > 4096) {
      return res
        .status(400)
        .json({ error: "Mensagem muito longa (máximo 4096 caracteres)." });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) {
      return res.status(bloqueio.status).json({ error: bloqueio.error });
    }
    const regs = await lerRegistrosDaConversa(jid, 500).catch(
      () => [] as RegistroMensagem[]
    );
    const alvo = regs.find((r) => r.mensagemId === mensagemId);
    if (!alvo) {
      return res
        .status(404)
        .json({ error: "Mensagem não encontrada nesta conversa." });
    }
    if (!alvo.deMim) {
      return res.status(403).json({
        error:
          "Só dá pra editar mensagem enviada por você (pelo número conectado).",
      });
    }
    const pronta = await checarEvolutionPronta();
    if (pronta) return res.status(pronta.status).json(pronta.body);
    const base = evolutionBase()!;
    let r: { ok: boolean; status: number; json: any };
    try {
      r = await evolutionChamar(
        "POST",
        `/chat/updateMessage/${encodeURIComponent(base.instancia)}`,
        {
          number: jid,
          text: novoTexto,
          key: { remoteJid: jid, fromMe: true, id: mensagemId },
        },
        15000
      );
    } catch (e: any) {
      return res.status(502).json({
        error: `Falha ao falar com a Evolution para editar: ${descreverFalhaEvolution(e)}`,
      });
    }
    if (!r.ok) {
      return res.status(502).json({
        error: `A Evolution recusou a edição (HTTP ${r.status}) — a mensagem NÃO foi editada.`,
      });
    }
    const g = gruposEstado.get(jid);
    const mem = g?.mensagens.find((m) => m.id === mensagemId);
    if (mem) mem.texto = novoTexto;
    const memCliente = clientesEstado.get(jid)?.mensagens.find((m) => m.mensagemId === mensagemId);
    if (memCliente) memCliente.texto = novoTexto;
    editadasPorMensagem.set(`${jid}:${mensagemId}`, true);
    await atualizarRegistroMensagem(jid, mensagemId, {
      texto: novoTexto,
      resultadoPatch: { editada: true },
    });
    return res.json({ ok: true, mensagem: "Mensagem editada." });
  });

  router.post("/whatsapp/apagar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    if (!ehConversa(jid)) {
      return res
        .status(400)
        .json({ error: "Conversa inválida." });
    }
    if (!mensagemId) {
      return res.status(400).json({ error: "Faltou o id da mensagem." });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) {
      return res.status(bloqueio.status).json({ error: bloqueio.error });
    }
    const regs = await lerRegistrosDaConversa(jid, 500).catch(
      () => [] as RegistroMensagem[]
    );
    const alvo = regs.find((r) => r.mensagemId === mensagemId);
    if (!alvo) {
      return res
        .status(404)
        .json({ error: "Mensagem não encontrada nesta conversa." });
    }
    if (!alvo.deMim) {
      return res.status(403).json({
        error:
          "Só dá pra apagar mensagem enviada por você (pelo número conectado).",
      });
    }
    const pronta = await checarEvolutionPronta();
    if (pronta) return res.status(pronta.status).json(pronta.body);
    const base = evolutionBase()!;
    let r: { ok: boolean; status: number; json: any };
    try {
      r = await evolutionChamar(
        "DELETE",
        `/chat/deleteMessageForEveryone/${encodeURIComponent(base.instancia)}`,
        { id: mensagemId, remoteJid: jid, fromMe: true },
        15000
      );
    } catch (e: any) {
      return res.status(502).json({
        error: `Falha ao falar com a Evolution para apagar: ${descreverFalhaEvolution(e)}`,
      });
    }
    if (!r.ok) {
      return res.status(502).json({
        error: `A Evolution recusou apagar (HTTP ${r.status}) — a mensagem NÃO foi apagada.`,
      });
    }
    // Igual ao CRM: a linha NUNCA some do histórico — vira
    // "mensagem apagada" (selo), com quem apagou registrado.
    const g = gruposEstado.get(jid);
    const mem = g?.mensagens.find((m) => m.id === mensagemId);
    if (mem) mem.apagada = true;
    const memCliente = clientesEstado.get(jid)?.mensagens.find((m) => m.mensagemId === mensagemId);
    if (memCliente) memCliente.tipoMidia = "apagada";
    await atualizarRegistroMensagem(jid, mensagemId, {
      tipoMidia: "apagada",
      resultadoPatch: { tipo: "apagada", apagadaPorId: u.id },
      guardarTipo: true,
    });
    return res.json({ ok: true, mensagem: "Mensagem apagada para todos." });
  });

  // ── Aceites e permissões da aba (só admin) ──────────────────
  // ══════════════════════════════════════════════════════════
  // CONVERSA COMPLETA (23/12/2026) — mecanismos copiados do CRM
  // Rafa Arts (spec em proactivity/rodada-monitoramento-conversa-
  // 23dez/spec-crm.md), adaptados às travas DESTA aba: toda ação
  // de escrita passa por checarAcaoNaConversa (aceite 404,
  // visibilidade 403, pode-responder 403) e por
  // checarEvolutionPronta (409 sem conexão). Arquivo NÃO passa
  // pelo corpo da API: o cliente sobe direto pro bucket privado
  // whatsapp-midia com URL de upload assinada, e a Evolution
  // recebe uma URL de leitura assinada (1h).
  // ══════════════════════════════════════════════════════════

  /** Resolve a mensagem citada (pra montar o quoted da Evolution
   *  e a bolha mostrar o bloco) — o mesmo critério do envio de
   *  texto: não achou, envia sem citar. */
  async function resolverCitadaInfo(
    jid: string,
    citadaId?: string
  ): Promise<{
    id: string;
    autor?: string;
    texto: string;
    deMim: boolean;
    remetenteJid?: string;
  } | null> {
    if (!citadaId) return null;
    const regs = await lerRegistrosDaConversa(jid, 500).catch(
      () => [] as RegistroMensagem[]
    );
    const alvo = regs.find((r) => r.mensagemId === citadaId);
    if (!alvo) return null;
    return {
      id: alvo.mensagemId,
      autor: alvo.remetenteNome,
      texto: alvo.texto,
      deMim: alvo.deMim,
      remetenteJid: alvo.remetenteJid,
    };
  }

  function quotedEvolution(
    jid: string,
    citadaInfo: {
      id: string;
      texto: string;
      deMim: boolean;
      remetenteJid?: string;
    } | null
  ): Record<string, unknown> {
    if (!citadaInfo) return {};
    return {
      quoted: {
        key: {
          remoteJid: jid,
          fromMe: citadaInfo.deMim,
          id: citadaInfo.id,
          ...(!citadaInfo.deMim && citadaInfo.remetenteJid
            ? { participant: citadaInfo.remetenteJid }
            : {}),
        },
        message: { conversation: citadaInfo.texto },
      },
    };
  }

  /** Registra na conversa (memória + banco) uma mensagem enviada
   *  pela tela — o mesmo rastro do envio de texto. */
  async function registrarMensagemEnviadaNaConversa(
    u: UsuarioResolvidoMon,
    args: {
      jid: string;
      mensagemId: string;
      tipoMidia: string;
      texto: string;
      nomeArquivo?: string;
      citadaInfo?: {
        id: string;
        autor?: string;
        texto: string;
        deMim: boolean;
        remetenteJid?: string;
      } | null;
    }
  ): Promise<void> {
    const euRow = await localUsersService.findById(u.id).catch(() => null);
    const meuNome = euRow?.profile?.nome || u.email || "Você";
    const individual = args.jid.endsWith(SUFIXO_CLIENTE);
    if (individual) {
      const conv = clientesEstado.get(args.jid) || { mensagens: [], ids: new Set<string>() };
      clientesEstado.set(args.jid, conv);
      if (!conv.ids.has(args.mensagemId)) {
        conv.ids.add(args.mensagemId);
        conv.mensagens.push({ mensagemId: args.mensagemId, remetenteNome: meuNome, texto: args.texto, tipoMidia: args.tipoMidia, dataHora: new Date(), deMim: true });
      }
    }
    const grupo = individual ? null : estadoDoGrupo(args.jid);
    if (grupo && !grupo.ids.has(args.mensagemId)) {
      grupo.ids.add(args.mensagemId);
      grupo.mensagens.push({
        id: args.mensagemId,
        grupoId: args.jid,
        remetenteNome: meuNome,
        texto: args.texto,
        dataHora: new Date(),
        ...(args.citadaInfo ? { citadaId: args.citadaInfo.id } : {}),
      });
    }
    deMimPorMensagem.set(chaveDeMim(args.jid, args.mensagemId), true);
    if (args.citadaInfo) {
      citadasInfoPorMensagem.set(`${args.jid}:${args.mensagemId}`, {
        id: args.citadaInfo.id,
        ...(args.citadaInfo.autor ? { autor: args.citadaInfo.autor } : {}),
        texto: args.citadaInfo.texto,
      });
    }
    await persistirMensagemBruta({
      id: `${args.jid}:${args.mensagemId}`,
      grupoJid: args.jid,
      mensagemId: args.mensagemId,
      remetenteNome: meuNome,
      texto: args.texto,
      tipoMidia: args.tipoMidia,
      recebidaEm: new Date(),
      deMim: true,
      resultado: {
        tipo: individual ? "conversa_cliente" : "resposta_manual",
        autorId: u.id,
        ...(args.nomeArquivo ? { nomeArquivo: args.nomeArquivo } : {}),
        ...(args.citadaInfo
          ? {
              citada: {
                id: args.citadaInfo.id,
                ...(args.citadaInfo.autor
                  ? { autor: args.citadaInfo.autor }
                  : {}),
                texto: args.citadaInfo.texto,
              },
            }
          : {}),
      },
    });
  }

  /** Envia mídia pra Evolution (sendMedia / sendWhatsAppAudio /
   *  sendSticker, payloads do CRM) a partir de uma URL que a
   *  Evolution consiga baixar. */
  async function enviarMidiaEvolution(
    jid: string,
    opts: {
      tipo: "imagem" | "video" | "documento" | "audio" | "figurinha";
      url: string;
      mimeType?: string;
      nomeArquivo?: string;
      legenda?: string;
      citadaInfo?: {
        id: string;
        texto: string;
        deMim: boolean;
        remetenteJid?: string;
      } | null;
    }
  ): Promise<{ ok: boolean; status: number; json: any }> {
    const base = evolutionBase();
    if (!base) throw new Error("evolution_nao_configurada");
    const inst = encodeURIComponent(base.instancia);
    const quoted = quotedEvolution(jid, opts.citadaInfo ?? null);
    if (opts.tipo === "audio") {
      return evolutionPost(
        `/message/sendWhatsAppAudio/${inst}`,
        { number: jid, audio: opts.url, encoding: true, ...quoted },
        30000
      );
    }
    if (opts.tipo === "figurinha") {
      return evolutionPost(
        `/message/sendSticker/${inst}`,
        { number: jid, sticker: opts.url },
        30000
      );
    }
    const mediatype =
      opts.tipo === "imagem"
        ? "image"
        : opts.tipo === "video"
          ? "video"
          : "document";
    return evolutionPost(
      `/message/sendMedia/${inst}`,
      {
        number: jid,
        mediatype,
        mimetype: opts.mimeType || "application/octet-stream",
        caption: opts.legenda || "",
        media: opts.url,
        fileName: opts.nomeArquivo || "arquivo",
        ...quoted,
      },
      30000
    );
  }

  async function urlLeituraMidiaEnviada(
    storagePath: string
  ): Promise<string | null> {
    const supabase = clienteServicoSupabase();
    if (!supabase) return null;
    const { data, error } = await supabase.storage
      .from(BUCKET_MIDIA)
      .createSignedUrl(storagePath, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  // ── URL de upload assinada (arquivo vai direto pro Storage) ─
  router.post("/whatsapp/midia-upload-url", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const nomeArquivo =
      typeof req.body?.nomeArquivo === "string" && req.body.nomeArquivo
        ? req.body.nomeArquivo
        : "arquivo";
    if (!ehConversa(jid)) {
      return res.status(400).json({
        error: "Conversa inválida.",
      });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const supabase = clienteServicoSupabase();
    if (!supabase) {
      return res.status(503).json({
        error: "O envio de arquivos não está configurado neste servidor (persistência).",
      });
    }
    const nomeLimpo =
      nomeArquivo.replace(/[^\w.\-]+/g, "_").slice(-100) || "arquivo";
    const storagePath = `envios/${u.id}/${Date.now()}-${nomeLimpo}`;
    const { data, error } = await supabase.storage
      .from(BUCKET_MIDIA)
      .createSignedUploadUrl(storagePath);
    if (error || !data?.signedUrl) {
      return res.status(502).json({
        error: `Não foi possível preparar o envio do arquivo: ${error?.message || "erro desconhecido"}`,
      });
    }
    return res.json({ ok: true, uploadUrl: data.signedUrl, storagePath });
  });

  // ── Enviar mídia (foto, vídeo, documento, áudio, figurinha) ─
  router.post("/whatsapp/enviar-midia", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const tipo = String(req.body?.tipo || "") as
      | "imagem"
      | "video"
      | "documento"
      | "audio"
      | "figurinha";
    const storagePath =
      typeof req.body?.storagePath === "string" ? req.body.storagePath : "";
    if (!ehConversa(jid)) {
      return res.status(400).json({
        error: "Conversa inválida.",
      });
    }
    if (!["imagem", "video", "documento", "audio", "figurinha"].includes(tipo)) {
      return res.status(400).json({ error: "Tipo de arquivo não suportado." });
    }
    // Só arquivo que o PRÓPRIO usuário subiu nesta aba.
    if (!storagePath.startsWith(`envios/${u.id}/`)) {
      return res.status(400).json({
        error: "Arquivo inválido — envie o arquivo de novo.",
      });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const naoPronta = await checarEvolutionPronta();
    if (naoPronta) return res.status(naoPronta.status).json(naoPronta.body);
    const url = await urlLeituraMidiaEnviada(storagePath);
    if (!url) {
      return res.status(502).json({
        error: "Não foi possível preparar o arquivo pra envio — tente de novo.",
      });
    }
    const citadaInfo = await resolverCitadaInfo(
      jid,
      typeof req.body?.citadaId === "string" ? req.body.citadaId : undefined
    );
    let resposta: { ok: boolean; status: number; json: any };
    try {
      resposta = await enviarMidiaEvolution(jid, {
        tipo,
        url,
        mimeType:
          typeof req.body?.mimeType === "string" ? req.body.mimeType : undefined,
        nomeArquivo:
          typeof req.body?.nomeArquivo === "string"
            ? req.body.nomeArquivo
            : undefined,
        legenda:
          typeof req.body?.legenda === "string" ? req.body.legenda : "",
        citadaInfo,
      });
    } catch (e: any) {
      return res.status(502).json({
        error: `Falha ao falar com a Evolution para enviar: ${descreverFalhaEvolution(e)}`,
      });
    }
    if (!resposta.ok) {
      return res.status(502).json({
        error: `A Evolution recusou o envio do arquivo (HTTP ${resposta.status}) — nada foi enviado.`,
      });
    }
    const mensagemId: string =
      resposta.json?.key?.id ||
      `env-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    await registrarMensagemEnviadaNaConversa(u, {
      jid,
      mensagemId,
      tipoMidia: tipo,
      texto: typeof req.body?.legenda === "string" ? req.body.legenda : "",
      nomeArquivo:
        typeof req.body?.nomeArquivo === "string"
          ? req.body.nomeArquivo
          : undefined,
      citadaInfo,
    });
    return res.json({
      ok: true,
      mensagemId,
      mensagem: "Arquivo enviado.",
    });
  });

  // ── Reagir a uma mensagem (👍❤️; emoji "" remove a minha) ──
  router.post("/whatsapp/reagir", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    const emoji = typeof req.body?.emoji === "string" ? req.body.emoji : "";
    if (!jid || !mensagemId) {
      return res.status(400).json({ error: "Envie { jid, mensagemId, emoji }." });
    }
    if (emoji.length > 8) {
      return res.status(400).json({ error: "Reação inválida." });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const naoPronta = await checarEvolutionPronta();
    if (naoPronta) return res.status(naoPronta.status).json(naoPronta.body);
    const regs = await lerRegistrosDaConversa(jid, 500).catch(
      () => [] as RegistroMensagem[]
    );
    const alvo = regs.find((r) => r.mensagemId === mensagemId);
    const base = evolutionBase()!;
    let evolutionStatus = 0;
    try {
      const r = await evolutionPost(
        `/message/sendReaction/${encodeURIComponent(base.instancia)}`,
        {
          key: {
            remoteJid: jid,
            fromMe: alvo?.deMim === true,
            id: mensagemId,
          },
          reaction: emoji,
        },
        15000
      );
      evolutionStatus = r.status;
      // Igual ao CRM: a reação fica gravada mesmo se a Evolution
      // devolver erro — ela entra no histórico da conversa.
      if (!r.ok) {
        console.warn(
          `[Monitoramento] sendReaction devolveu HTTP ${r.status} (reação gravada localmente).`
        );
      }
    } catch (e: any) {
      console.warn(
        `[Monitoramento] sendReaction falhou (${descreverFalhaEvolution(e)}) — reação gravada localmente.`
      );
    }
    const euRow = await localUsersService.findById(u.id).catch(() => null);
    const meuNome = euRow?.profile?.nome || u.email || "Você";
    await registrarReacao(jid, mensagemId, "conta", meuNome, emoji, true);
    return res.json({
      ok: true,
      evolutionStatus,
      mensagem: emoji ? "Reação enviada." : "Reação removida.",
    });
  });

  // ── Encaminhar (reenvio de conteúdo, igual ao CRM: NÃO é o
  //    selo "Encaminhada" nativo do WhatsApp) ─────────────────
  router.post("/whatsapp/encaminhar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const deJid = typeof req.body?.deJid === "string" ? req.body.deJid : "";
    const paraJid =
      typeof req.body?.paraJid === "string" ? req.body.paraJid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    if (!deJid || !paraJid || !mensagemId) {
      return res
        .status(400)
        .json({ error: "Envie { deJid, mensagemId, paraJid }." });
    }
    if (!ehConversa(paraJid)) {
      return res.status(400).json({
        error: "Conversa inválida.",
      });
    }
    // Origem: precisa poder VER a conversa de origem.
    const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
    if (deJid.endsWith("@g.us") && !aceites.grupos.includes(deJid)) {
      return res.status(404).json({ error: "A conversa de origem não está aceita nesta aba." });
    }
    if (!podeVerConversaAba(u, aceites, deJid)) {
      return res.status(403).json({ error: "Você não pode ver a conversa de origem." });
    }
    // Destino: as mesmas travas de qualquer envio.
    const bloqueio = await checarAcaoNaConversa(u, paraJid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const naoPronta = await checarEvolutionPronta();
    if (naoPronta) return res.status(naoPronta.status).json(naoPronta.body);
    const regs = await lerRegistrosDaConversa(deJid, 500).catch(
      () => [] as RegistroMensagem[]
    );
    const origem = regs.find((r) => r.mensagemId === mensagemId);
    if (!origem) {
      return res.status(404).json({
        error: "Não achei a mensagem pra encaminhar (ela pode ser antiga demais).",
      });
    }
    const base = evolutionBase()!;
    const inst = encodeURIComponent(base.instancia);
    let resposta: { ok: boolean; status: number; json: any };
    try {
      if (
        origem.tipoMidia === "texto" ||
        (!origem.tipoMidia && origem.texto)
      ) {
        resposta = await evolutionPost(
          `/message/sendText/${inst}`,
          { number: paraJid, text: origem.texto },
          15000
        );
      } else {
        const midia = await obterBytesMidia(deJid, mensagemId);
        if (!midia) {
          return res.status(404).json({
            error:
              "Não consegui obter o arquivo da mensagem original — nada foi encaminhado.",
          });
        }
        const supabase = clienteServicoSupabase();
        if (!supabase) {
          return res.status(503).json({
            error: "Persistência não configurada — não dá pra encaminhar arquivos.",
          });
        }
        const nomeArquivo =
          midia.nomeArquivo || `arquivo-${mensagemId}`;
        const caminho = `envios/${u.id}/fwd-${Date.now()}-${nomeArquivo.replace(/[^\w.\-]+/g, "_").slice(-80)}`;
        const { error: erroUp } = await supabase.storage
          .from(BUCKET_MIDIA)
          .upload(caminho, midia.buffer, {
            contentType: midia.contentType,
            upsert: true,
          });
        if (erroUp) {
          return res.status(502).json({
            error: `Falha ao preparar o arquivo pra encaminhar: ${erroUp.message}`,
          });
        }
        const url = await urlLeituraMidiaEnviada(caminho);
        if (!url) {
          return res.status(502).json({
            error: "Não foi possível preparar o arquivo pra encaminhar.",
          });
        }
        const tipo =
          origem.tipoMidia === "imagem"
            ? "imagem"
            : origem.tipoMidia === "video"
              ? "video"
              : origem.tipoMidia === "audio"
                ? "audio"
                : origem.tipoMidia === "figurinha"
                  ? "figurinha"
                  : "documento";
        resposta = await enviarMidiaEvolution(paraJid, {
          tipo,
          url,
          mimeType: midia.contentType,
          nomeArquivo,
          legenda: origem.texto || "",
        });
      }
    } catch (e: any) {
      return res.status(502).json({
        error: `Falha ao encaminhar: ${descreverFalhaEvolution(e)}`,
      });
    }
    if (!resposta.ok) {
      return res.status(502).json({
        error: `A Evolution recusou o encaminhamento (HTTP ${resposta.status}) — nada foi enviado.`,
      });
    }
    const novoId: string =
      resposta.json?.key?.id ||
      `env-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    await registrarMensagemEnviadaNaConversa(u, {
      jid: paraJid,
      mensagemId: novoId,
      tipoMidia: origem.tipoMidia || "texto",
      texto: origem.texto || "",
      nomeArquivo: origem.nomeArquivo,
    });
    return res.json({
      ok: true,
      mensagemId: novoId,
      mensagem: "Mensagem encaminhada.",
    });
  });

  // ── Participantes do grupo COM FOTO ─────────────────────────
  const CHAVE_FOTOS_PARTICIPANTES =
    "monitoramentoWhatsappFotosParticipantes";
  type CacheFotosParticipantes = Record<
    string,
    { url: string | null; em: string }
  >;
  let fotosParticipantesMemoria: CacheFotosParticipantes = {};

  async function lerFotosParticipantes(): Promise<CacheFotosParticipantes> {
    const cfg = await lerConfigCompartilhada().catch(() => null);
    const bruto: any = cfg?.[CHAVE_FOTOS_PARTICIPANTES];
    if (bruto && typeof bruto === "object") {
      const saida: CacheFotosParticipantes = {};
      for (const [k, v] of Object.entries(bruto as Record<string, any>)) {
        if (v && typeof v === "object") {
          saida[k] = {
            url: typeof v.url === "string" ? v.url : null,
            em: typeof v.em === "string" ? v.em : "",
          };
        }
      }
      fotosParticipantesMemoria = saida;
      return saida;
    }
    return fotosParticipantesMemoria;
  }

  router.get(
    "/whatsapp/grupos/:jid/participantes",
    async (req: any, res: any) => {
      const u = exigirUsuario(req, res);
      if (!u) return;
      const jid = decodeURIComponent(String(req.params?.jid || ""));
      if (!jid.endsWith("@g.us")) {
        return res.status(400).json({ error: "Participantes é só de grupo." });
      }
      const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
      if (!aceites.grupos.includes(jid)) {
        return res.status(404).json({ error: "Este grupo não está aceito nesta aba." });
      }
      if (!podeVerConversaAba(u, aceites, jid)) {
        return res.status(403).json({
          error: "Esta conversa não foi liberada pra você pelo administrador.",
        });
      }
      const base = evolutionBase();
      if (!base) {
        return res.status(503).json({
          error: "A Evolution não está configurada — não dá pra listar os participantes agora.",
        });
      }
      const inst = encodeURIComponent(base.instancia);
      let info: any = null;
      try {
        const r = await evolutionFetch(
          `/group/findGroupInfos/${inst}?groupJid=${encodeURIComponent(jid)}`
        );
        info = r.json?.id ? r.json : r.json?.data || null;
        if (!info) {
          const r2 = await evolutionPost(
            `/group/findGroupInfos/${inst}`,
            { groupJid: jid },
            15000
          );
          info = r2.json?.id ? r2.json : r2.json?.data || null;
        }
      } catch {
        info = null;
      }
      if (!info) {
        return res.status(502).json({
          error:
            "A Evolution não devolveu os dados do grupo agora (pode ser a conexão caída). Tente de novo com o WhatsApp conectado.",
        });
      }
      const brutos: any[] = Array.isArray(info.participants)
        ? info.participants
        : [];
      // Nome de quem já falou no grupo (das mensagens gravadas).
      const nomesPorJid = new Map<string, string>();
      const regs = await lerRegistrosDaConversa(jid, 500).catch(
        () => [] as RegistroMensagem[]
      );
      for (const r of regs) {
        if (r.remetenteJid && r.remetenteNome) {
          nomesPorJid.set(r.remetenteJid, r.remetenteNome);
        }
      }
      const fotos = await lerFotosParticipantes();
      const agora = Date.now();
      const LIMITE_FOTOS_NOVAS = 40;
      let buscadas = 0;
      const participantes = brutos.map((p: any) => {
        const pid = String(p?.id || "");
        return {
          jid: pid,
          numero: numeroDoContato(jidDoParticipante(p)),
          nome: nomesPorJid.get(pid) || undefined,
          admin: p?.admin === "admin" || p?.admin === "superadmin",
          fotoUrl: fotos[pid]?.url ?? null,
          _fotoEm: fotos[pid]?.em || "",
        };
      });
      // Busca as fotos que faltam (ou venceram: 7 dias), em lotes
      // de 8, até o teto por chamada — o resto fica pro próximo
      // abrir (o cache guarda tudo que já foi buscado).
      const pendentes = participantes.filter((p: any) => {
        if (!p.jid) return false;
        const em = p._fotoEm ? new Date(p._fotoEm).getTime() : 0;
        // Sem foto na última vez: tenta de novo no mesmo dia.
        return agora - em > (fotoValida(p.fotoUrl) ? 3 * 24 : 6) * 3600 * 1000;
      });
      let mudouCache = false;
      for (let i = 0; i < pendentes.length && buscadas < LIMITE_FOTOS_NOVAS; i += 4) {
        const lote = pendentes.slice(i, i + 4).slice(0, LIMITE_FOTOS_NOVAS - buscadas);
        await Promise.all(
          lote.map(async (p: any) => {
            buscadas++;
            let url: string | null = null;
            try {
              const r = await evolutionPost(
                `/chat/fetchProfilePictureUrl/${inst}`,
                { number: p.jid },
                12000
              );
              url =
                (typeof r.json?.profilePictureUrl === "string" &&
                  r.json.profilePictureUrl) ||
                (typeof r.json?.url === "string" && r.json.url) ||
                null;
            } catch {
              url = null;
            }
            // Falhou agora, mas a antiga ainda vale: fica a antiga.
            if (!url && fotoValida(fotos[p.jid]?.url)) url = fotos[p.jid].url;
            fotos[p.jid] = { url, em: new Date().toISOString() };
            mudouCache = true;
            const alvo = participantes.find((x: any) => x.jid === p.jid);
            if (alvo) alvo.fotoUrl = url;
          })
        );
      }
      if (mudouCache) {
        fotosParticipantesMemoria = fotos;
        void gravarChaveConfigCompartilhada(CHAVE_FOTOS_PARTICIPANTES, fotos)
          .catch(() => false);
      }
      return res.json({
        ok: true,
        jid,
        nome: typeof info.subject === "string" ? info.subject : undefined,
        total: participantes.length,
        participantes: participantes.map(({ _fotoEm, ...p }: any) => p),
      });
    }
  );

  // ── Fixados (conversa no topo + mensagem fixada na conversa) ─
  // Mecanismo do CRM: estado PRÓPRIO (não usa a Evolution), por
  // usuário, na config compartilhada. Máx. 3 conversas fixadas.
  const CHAVE_FIXADOS_WA = "monitoramentoWhatsappFixados";
  const LIMITE_CONVERSAS_FIXADAS = 3;
  interface FixadosUsuario {
    conversas: string[];
    /** Mensagens favoritas (estrela), por conversa. */
    favoritas?: Record<string, string[]>;
    mensagens: Record<
      string,
      { mensagemId: string; texto: string; autor?: string; em: string }
    >;
  }
  async function lerTodosFixados(): Promise<Record<string, FixadosUsuario>> {
    const cfg = await lerConfigCompartilhada().catch(() => null);
    const bruto: any = cfg?.[CHAVE_FIXADOS_WA];
    const saida: Record<string, FixadosUsuario> = {};
    if (bruto && typeof bruto === "object") {
      for (const [uid, v] of Object.entries(bruto as Record<string, any>)) {
        if (!v || typeof v !== "object") continue;
        saida[uid] = {
          conversas: Array.isArray(v.conversas)
            ? v.conversas.filter((x: unknown): x is string => typeof x === "string")
            : [],
          mensagens:
            v.mensagens && typeof v.mensagens === "object"
              ? v.mensagens
              : {},
          favoritas: v.favoritas && typeof v.favoritas === "object" ? v.favoritas : {},
        };
      }
    }
    return saida;
  }

  router.get("/whatsapp/fixados", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const todos = await lerTodosFixados();
    return res.json({
      ok: true,
      fixados: todos[u.id] || { conversas: [], mensagens: {} },
    });
  });

  router.post("/whatsapp/fixados", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const tipo = String(req.body?.tipo || "");
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const fixar = req.body?.fixar !== false;
    if (!jid || (tipo !== "conversa" && tipo !== "mensagem" && tipo !== "favorita")) {
      return res.status(400).json({ error: "Envie { tipo, jid, fixar }." });
    }
    // Só fixa conversa que o usuário pode VER.
    const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
    if (jid.endsWith("@g.us") && !aceites.grupos.includes(jid)) {
      return res.status(404).json({ error: "Esta conversa não está aceita nesta aba." });
    }
    if (!podeVerConversaAba(u, aceites, jid)) {
      return res.status(403).json({ error: "Você não pode ver esta conversa." });
    }
    const todos = await lerTodosFixados();
    const meus: FixadosUsuario = todos[u.id] || { conversas: [], mensagens: {} };
    if (tipo === "favorita") {
      const id = typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
      if (!id) return res.status(400).json({ error: "Falta a mensagem." });
      const outras = (meus.favoritas?.[jid] || []).filter((x) => x !== id);
      meus.favoritas = { ...meus.favoritas, [jid]: fixar ? [...outras, id].slice(-300) : outras };
      if (!meus.favoritas[jid].length) delete meus.favoritas[jid];
    } else if (tipo === "conversa") {
      if (fixar) {
        if (!meus.conversas.includes(jid)) {
          if (meus.conversas.length >= LIMITE_CONVERSAS_FIXADAS) {
            return res.status(400).json({
              error: `Você só pode fixar ${LIMITE_CONVERSAS_FIXADAS} conversas. Desafixe uma primeiro.`,
            });
          }
          meus.conversas = [jid, ...meus.conversas];
        }
      } else {
        meus.conversas = meus.conversas.filter((c) => c !== jid);
      }
    } else {
      const mensagemId =
        typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
      if (fixar) {
        if (!mensagemId) {
          return res.status(400).json({ error: "Falta a mensagem pra fixar." });
        }
        meus.mensagens[jid] = {
          mensagemId,
          texto: String(req.body?.texto || "").slice(0, 300),
          ...(typeof req.body?.autor === "string" && req.body.autor
            ? { autor: String(req.body.autor) }
            : {}),
          em: typeof req.body?.em === "string" ? req.body.em : new Date().toISOString(),
        };
      } else {
        delete meus.mensagens[jid];
      }
    }
    todos[u.id] = meus;
    const gravou = await gravarChaveConfigCompartilhada(
      CHAVE_FIXADOS_WA,
      todos
    ).catch(() => false);
    return res.json({
      ok: true,
      persistido: gravou,
      fixados: meus,
      mensagem: fixar ? "Fixado." : "Desafixado.",
    });
  });

  // ── Figurinhas: acervo de referências (a figurinha mora na
  //    conversa de origem; salvar guarda a REFERÊNCIA, igual ao
  //    CRM — enviar busca os bytes e manda como sticker) ──────
  const CHAVE_FIGURINHAS_WA = "monitoramentoFigurinhas";
  interface FigurinhaItem {
    id: string;
    nome: string;
    jid: string;
    mensagemId: string;
    salvaEm: string;
  }
  async function lerFigurinhas(): Promise<FigurinhaItem[]> {
    const cfg = await lerConfigCompartilhada().catch(() => null);
    const bruto: any = cfg?.[CHAVE_FIGURINHAS_WA];
    const itens: unknown = bruto?.itens;
    if (!Array.isArray(itens)) return [];
    return itens.filter(
      (x: any): x is FigurinhaItem =>
        x && typeof x.id === "string" && typeof x.mensagemId === "string"
    );
  }

  router.get("/whatsapp/figurinhas", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    return res.json({ ok: true, itens: await lerFigurinhas() });
  });

  router.post("/whatsapp/figurinhas/salvar", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    if (!jid || !mensagemId) {
      return res.status(400).json({ error: "Envie { jid, mensagemId }." });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const regs = await lerRegistrosDaConversa(jid, 500).catch(
      () => [] as RegistroMensagem[]
    );
    const alvo = regs.find((r) => r.mensagemId === mensagemId);
    if (!alvo || alvo.tipoMidia !== "figurinha") {
      return res.status(404).json({ error: "Não achei essa figurinha na conversa." });
    }
    const itens = await lerFigurinhas();
    if (itens.some((i) => i.jid === jid && i.mensagemId === mensagemId)) {
      return res.json({ ok: true, itens, mensagem: "Essa figurinha já está no acervo." });
    }
    itens.unshift({
      id: `fig-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      nome: alvo.remetenteNome
        ? `Figurinha de ${alvo.remetenteNome}`
        : "Figurinha",
      jid,
      mensagemId,
      salvaEm: new Date().toISOString(),
    });
    await gravarChaveConfigCompartilhada(CHAVE_FIGURINHAS_WA, {
      itens,
      atualizadoEm: new Date().toISOString(),
    }).catch(() => false);
    return res.json({ ok: true, itens, mensagem: "Figurinha salva no acervo." });
  });

  router.post("/whatsapp/enviar-figurinha", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const figurinhaId =
      typeof req.body?.figurinhaId === "string" ? req.body.figurinhaId : "";
    if (!ehConversa(jid) || !figurinhaId) {
      return res.status(400).json({ error: "Envie { jid, figurinhaId }." });
    }
    const bloqueio = await checarAcaoNaConversa(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const naoPronta = await checarEvolutionPronta();
    if (naoPronta) return res.status(naoPronta.status).json(naoPronta.body);
    const itens = await lerFigurinhas();
    const item = itens.find((i) => i.id === figurinhaId);
    if (!item) {
      return res.status(404).json({ error: "Figurinha não encontrada no acervo." });
    }
    const midia = await obterBytesMidia(item.jid, item.mensagemId);
    if (!midia) {
      return res.status(404).json({
        error: "Não consegui obter a imagem da figurinha (pode ter expirado no WhatsApp).",
      });
    }
    const supabase = clienteServicoSupabase();
    if (!supabase) {
      return res.status(503).json({ error: "Persistência não configurada." });
    }
    const caminho = `figurinhas/${item.id}.webp`;
    const { error: erroUp } = await supabase.storage
      .from(BUCKET_MIDIA)
      .upload(caminho, midia.buffer, {
        contentType: midia.contentType || "image/webp",
        upsert: true,
      });
    if (erroUp) {
      return res.status(502).json({
        error: `Falha ao preparar a figurinha: ${erroUp.message}`,
      });
    }
    const url = await urlLeituraMidiaEnviada(caminho);
    if (!url) {
      return res.status(502).json({ error: "Não foi possível preparar a figurinha." });
    }
    let resposta: { ok: boolean; status: number; json: any };
    try {
      resposta = await enviarMidiaEvolution(jid, { tipo: "figurinha", url });
    } catch (e: any) {
      return res.status(502).json({
        error: `Falha ao enviar a figurinha: ${descreverFalhaEvolution(e)}`,
      });
    }
    if (!resposta.ok) {
      return res.status(502).json({
        error: `A Evolution recusou a figurinha (HTTP ${resposta.status}) — nada foi enviado.`,
      });
    }
    const mensagemId: string =
      resposta.json?.key?.id ||
      `env-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    await registrarMensagemEnviadaNaConversa(u, {
      jid,
      mensagemId,
      tipoMidia: "figurinha",
      texto: "",
    });
    return res.json({ ok: true, mensagemId, mensagem: "Figurinha enviada." });
  });

  router.get("/whatsapp/permissoes", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const [aceites, responder, usuarios, selecao] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      localUsersService.listAll().catch(() => [] as any[]),
      lerSelecaoGrupos().catch(() => null),
    ]);
    const registros: RegistroMensagem[] =
      (await lerRegistrosDaLista().catch(() => null)) ?? registrosDaMemoria();
    const nomePorContato = await indiceContatos.nomes();
    const infos = await infosDaInstancia();
    const jidsRegistros: string[] = [
      ...new Set(
        registros
          .filter((r) => r.jid.endsWith("@g.us"))
          .map((r) => String(r.jid))
      ),
    ];
    const nomes = await nomesDosGrupos([
      ...new Set([...infos.keys(), ...jidsRegistros]),
    ]).catch(() => new Map<string, string>());
    const gruposInstancia = [...infos.entries()].map(([jid, info]) => ({
      jid,
      nome: info.nome,
      ...(info.participantes ? { participantes: info.participantes } : {}),
      aceito: aceites.grupos.includes(jid),
      monitorado: selecao?.jids.has(jid) === true,
    }));
    const gruposConhecidos = jidsRegistros
      .filter((jid) => !infos.has(jid))
      .map((jid) => ({
        jid,
        nome: nomes.get(jid) || rotuloGrupoSemNome(jid),
        aceito: aceites.grupos.includes(jid),
        monitorado: selecao?.jids.has(jid) === true,
      }));
    const clientesConhecidos = [
      ...new Set(
        registros
          .filter((r) => r.jid.endsWith("@s.whatsapp.net"))
          .map((r) => String(r.jid))
      ),
    ].map((jid) => ({
      jid,
      nome: nomePorContato(jid) || nomeDoContato(registros, jid),
    }));
    return res.json({
      ok: true,
      usuarios: (usuarios as any[]).map((x) => ({
        id: x.id,
        nome: x.profile?.nome || x.email,
        email: x.email,
        isAdmin: !!x.is_admin,
      })),
      gruposInstancia,
      gruposConhecidos,
      clientesConhecidos,
      gruposAceitos: aceites.grupos,
      visibilidade: aceites.visibilidade,
      responder,
      geradoEm: new Date().toISOString(),
    });
  });

  router.post("/whatsapp/permissoes", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const atuais = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
    let gruposEfetivos = atuais.grupos;
    let visibilidadeEfetiva = atuais.visibilidade;
    const temAceitos = Array.isArray(req.body?.gruposAceitos);
    const temVisibilidade =
      !!req.body?.visibilidade && typeof req.body.visibilidade === "object";
    if (temAceitos) {
      gruposEfetivos = [
        ...new Set(
          (req.body.gruposAceitos as unknown[]).filter(
            (x): x is string => typeof x === "string" && x.endsWith("@g.us")
          )
        ),
      ];
    }
    if (temVisibilidade) {
      // Visibilidade de GRUPO só vale pra grupo aceito (senão a
      // pessoa "veria" um grupo que nem aparece pra ninguém).
      const aceitosSet = new Set(gruposEfetivos);
      const limpa: Record<string, string[]> = {};
      for (const [uid, lista] of Object.entries(
        req.body.visibilidade as Record<string, unknown>
      )) {
        if (!Array.isArray(lista)) continue;
        limpa[uid] = [
          ...new Set(
            lista.filter(
              (x): x is string =>
                typeof x === "string" &&
                !!x &&
                (!x.endsWith("@g.us") || aceitosSet.has(x))
            )
          ),
        ];
      }
      visibilidadeEfetiva = limpa;
    }
    let persistidoAceites: boolean | null = null;
    if (temAceitos || temVisibilidade) {
      const novo: AceitesWhatsapp = {
        grupos: gruposEfetivos,
        visibilidade: visibilidadeEfetiva,
      };
      definirAceitesWhatsapp(novo);
      persistidoAceites = await gravarChaveConfigCompartilhada(
        CHAVE_ACEITES_WHATSAPP,
        novo
      );
    }
    let persistidoResponder: boolean | null = null;
    if (req.body?.responder && typeof req.body.responder === "object") {
      persistidoResponder = await salvarResponder(
        limparMapaResponder(req.body.responder, new Set(gruposEfetivos))
      );
    }
    return res.json({
      ok: true,
      persistidoAceites,
      persistidoResponder,
      gruposAceitos: gruposEfetivos,
      visibilidade: visibilidadeEfetiva,
      mensagem:
        persistidoAceites === false || persistidoResponder === false
          ? "Aplicado neste servidor, mas parte NÃO foi salva no banco (persistência indisponível) — pode se perder se o servidor reiniciar."
          : "Aceites e permissões da aba WhatsApp salvos (Configurações → Usuários).",
    });
  });

  // ── Desconectar o número (só admin) ─────────────────────────
  // ── Importar HISTÓRICO da Evolution (rodada gravação+histórico,
  //    22/12/2026 — pedido do Rafael: "quero que o Evolution traga
  //    as conversas antigas do grupo") ───────────────────────────
  // A Evolution guarda as mensagens no banco DELA (findMessages);
  // o webhook só enxerga o que chega DEPOIS do pareamento. Esta
  // ação (só admin) copia o que a Evolution tem pros grupos
  // ACEITOS na aba + grupos da seleção do Monitoramento e pras
  // conversas de clientes (1:1), gravando em mon_mensagens com o
  // MESMO id determinístico do webhook (jid:mensagemId) — rodar
  // de novo não duplica nada.
  // Mensagem importada é HISTÓRICO DE LEITURA: entra com
  // resultado.origem = "importado" e processada = true, e NÃO
  // passa pelo motor de marcações (o motor só roda no webhook,
  // sobre a memória — nunca sobre linhas do banco), então nada
  // importado vira marcação, ranking ou revisão.
  // Desenho anti-timeout (função serverless de 30s, mesmo motivo
  // do import do CRM): uma chamada importa UM chat; o front chama
  // em laço até concluir e mostra o resumo por grupo.
  const IMPORT_MAX_PAGINAS = 15; // 15 × 100 = até 1.500 msgs/chamada
  const IMPORT_TAMANHO_PAGINA = 100;

  async function alvosDaImportacao(): Promise<
    { jid: string; nome: string; tipo: "grupo" | "cliente"; codigo?: string }[]
  > {
    const base = evolutionBase();
    if (!base) return [];
    const [aceites, selecao, infos] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerSelecaoGrupos().catch(() => null),
      infosDaInstancia().catch(() => new Map<string, any>()),
    ]);
    const grupos = new Set<string>([
      ...(aceites.grupos || []),
      ...(selecao ? [...selecao.jids] : []),
    ]);
    const alvos: { jid: string; nome: string; tipo: "grupo" | "cliente"; codigo?: string }[] =
      [];
    for (const jid of grupos) {
      alvos.push({
        jid,
        nome: infos.get(jid)?.nome || rotuloGrupoSemNome(jid),
        tipo: "grupo",
      });
    }
    // Clientes: os chats 1:1 que a Evolution conhece (findChats) e, desde
    // 26/12/2026, todos os que já têm conversa gravada aqui: quando a
    // lista da Evolution vinha vazia, só os grupos eram importados.
    const clientes = new Map<string, { nome: string; codigo?: string }>();
    const juntar = (jid: string, nome: string, codigo?: string) => {
      const a = clientes.get(jid);
      clientes.set(jid, { nome: a?.nome || nome, codigo: a?.codigo || codigo });
    };
    try {
      const r = await evolutionPost(
        `/chat/findChats/${encodeURIComponent(base.instancia)}`,
        {},
        20000
      );
      const lista: any[] = Array.isArray(r.json)
        ? r.json
        : r.json?.chats || r.json?.records || [];
      for (const c of lista) {
        const bruto = String(c?.remoteJid || c?.id || "");
        // Conversa guardada pelo código interno (@lid): o telefone vem
        // ao lado; o código serve para buscar as mensagens dela.
        const alt = [c?.remoteJidAlt, c?.lastMessage?.key?.remoteJidAlt, c?.lastMessage?.key?.senderPn]
          .map(String).find((v) => v.endsWith(SUFIXO_CLIENTE));
        const jid = bruto.endsWith("@lid") ? alt || "" : bruto;
        if (!jid.endsWith(SUFIXO_CLIENTE)) continue;
        const nome = String(c?.pushName || c?.name || c?.notify || "").trim();
        juntar(jid, nome, bruto.endsWith("@lid") ? bruto : undefined);
      }
    } catch {
      /* sem findChats: importa só os grupos desta vez */
    }
    const [nomes, gravadas] = await Promise.all([indiceContatos.nomes(), indiceContatos.jids()]);
    for (const jid of gravadas) juntar(jid, nomes(jid));
    for (const [jid, c] of clientes) {
      alvos.push({ jid, nome: c.nome || nomes(jid) || nomeClienteSemNome(jid), tipo: "cliente", ...(c.codigo ? { codigo: c.codigo } : {}) });
    }
    return alvos;
  }

  async function importarUmChat(jid: string, codigo = ""): Promise<{
    importadas: number;
    jaExistiam: number;
    encontradas: number;
    restaram: boolean;
    vazioNaEvolution: boolean;
    maisAntiga: string | null;
  }> {
    const base = evolutionBase();
    if (!base) throw new Error("evolution_nao_configurada");
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !dono) throw new Error("persistencia_indisponivel");
    const { data: jaGravadas } = await supabase
      .from("mon_mensagens")
      .select("mensagem_id")
      .eq("user_id", dono)
      .eq("grupo_jid", jid)
      .limit(20000);
    const existentes = new Set<string>(
      (jaGravadas || []).map((r: any) => String(r.mensagem_id))
    );
    const ehCliente = jid.endsWith("@s.whatsapp.net");
    let importadas = 0;
    let jaExistiam = 0;
    let encontradas = 0;
    let maisAntiga = null as Date | null;
    let restaram = false;
    const vistosNestaVolta = new Set<string>();
    for (const chave of codigo ? [jid, codigo] : [jid])
    for (let pagina = 1; pagina <= IMPORT_MAX_PAGINAS; pagina++) {
      const r = await evolutionPost(
        `/chat/findMessages/${encodeURIComponent(base.instancia)}`,
        {
          where: { key: { remoteJid: chave } },
          page: pagina,
          limit: IMPORT_TAMANHO_PAGINA,
        },
        25000
      );
      if (!r.ok) {
        if (pagina === 1) throw new Error(`evolution_http_${r.status}`);
        break;
      }
      const records: any[] =
        r.json?.messages?.records || (Array.isArray(r.json) ? r.json : []);
      if (!records.length) break;
      const extraidas = extrairMensagensEvolution({
        data: chave === jid ? records : records.map((x) => ({ ...x, key: { ...x?.key, remoteJid: jid } })),
      });
      for (const m of extraidas) {
        if (vistosNestaVolta.has(m.mensagemId)) continue;
        vistosNestaVolta.add(m.mensagemId);
        encontradas++;
        if (!maisAntiga || m.dataHora < maisAntiga) maisAntiga = m.dataHora;
        if (existentes.has(m.mensagemId)) {
          jaExistiam++;
          continue;
        }
        const ok = await persistirMensagemBruta({
          id: `${jid}:${m.mensagemId}`,
          grupoJid: jid,
          mensagemId: m.mensagemId,
          remetenteJid: m.remetenteJid,
          remetenteNome: m.remetenteNome,
          texto: m.texto,
          tipoMidia: m.tipoMidia,
          recebidaEm: m.dataHora,
          deMim: !!m.deMim,
          resultado: {
            tipo: ehCliente ? "conversa_cliente" : "conversa_grupo",
            origem: "importado",
            ...(m.citadaId ? { citadaId: m.citadaId } : {}),
          },
        });
        if (ok) {
          importadas++;
          existentes.add(m.mensagemId);
        }
      }
      const totalPaginas = Number(r.json?.messages?.pages) || 0;
      if (totalPaginas && pagina >= totalPaginas) break;
      if (pagina === IMPORT_MAX_PAGINAS && totalPaginas > IMPORT_MAX_PAGINAS) {
        restaram = true;
      }
    }
    return {
      importadas,
      jaExistiam,
      encontradas,
      restaram,
      vazioNaEvolution: encontradas === 0,
      maisAntiga: maisAntiga ? maisAntiga.toISOString() : null,
    };
  }

  router.post("/whatsapp/importar-historico", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const base = evolutionBase();
    if (!base) {
      return res.status(503).json({
        error:
          "A Evolution do Monitoramento não está configurada no servidor — nada foi importado.",
      });
    }
    const dono = await resolverUsuarioDonoMonitoramento();
    if (!clienteServicoSupabase() || !dono) {
      return res.status(503).json({
        error:
          "A gravação no banco (tabelas do Monitoramento) está indisponível neste servidor — nada foi importado. Avise o suporte.",
      });
    }
    try {
      if (req.body?.listar === true) {
        const alvos = await alvosDaImportacao();
        return res.json({ ok: true, alvos });
      }
      const jid = String(req.body?.jid || "");
      if (!jid.endsWith("@g.us") && !jid.endsWith("@s.whatsapp.net")) {
        return res.status(400).json({ error: "Conversa inválida pra importar." });
      }
      if (jid.endsWith("@g.us")) {
        const alvos = await alvosDaImportacao();
        if (!alvos.some((a) => a.jid === jid)) {
          return res.status(404).json({
            error:
              "Este grupo não está aceito na aba nem na seleção do Monitoramento — nada foi importado.",
          });
        }
      }
      const codigo = String(req.body?.codigo || "");
      const r = await importarUmChat(jid, /^\d+@lid$/.test(codigo) && jid.endsWith(SUFIXO_CLIENTE) ? codigo : "");
      // Manual completo (não restou página na Evolution) = o
      // histórico automático progressivo não precisa mais puxar
      // nada deste chat.
      if (!r.restaram) {
        await salvarHistAutoJid(jid, {
          ate: new Date(0).toISOString(),
          concluido: true,
          atualizadoEm: new Date().toISOString(),
        }).catch(() => {});
      }
      return res.json({ ok: true, jid, ...r });
    } catch (e: any) {
      return res.status(502).json({
        error: "Falha ao importar desta conversa na Evolution.",
        detalhe: descreverFalhaEvolution(e),
      });
    }
  });

  // ── Histórico AUTOMÁTICO e PROGRESSIVO (acréscimo do Rafael,
  //    22/12/2026 22:42: "enquanto eu vou usando o sistema, ele
  //    vai puxando as conversas antigas; primeiro puxa da semana,
  //    aí depois vai puxando mais pra trás") ─────────────────────
  // Ao abrir uma conversa na aba, o front chama esta rota em
  // segundo plano (sem travar a tela): se ainda houver passado
  // não importado daquele chat, ela traz SOZINHA o próximo
  // pedaço, do mais recente pro mais antigo — 1ª janela: últimos
  // 7 dias; seguintes: blocos de 30 dias pra trás, sempre com
  // teto de páginas por abertura pra não martelar a Evolution.
  // O cursor (até onde cada chat já foi coberto) fica salvo no
  // SERVIDOR (config compartilhada), então não repete nem pula
  // entre aparelhos e aberturas — e a fronteira só anda pra
  // timestamps REALMENTE vistos na varredura. Mesmo dedupe por
  // id determinístico e mesma regra do manual: histórico de
  // leitura (origem 'importado'), NUNCA vira marcação/ranking.
  // O botão manual (acima) continua como "trazer tudo agora" e,
  // ao concluir um chat, marca o cursor dele como concluído.
  const CHAVE_HIST_AUTO = "monitoramentoWhatsappHistAuto";
  const AUTO_JANELA_INICIAL_DIAS = 7;
  const AUTO_JANELA_DIAS = 30;
  // A busca na Evolution sempre começa da página 1 (mais recentes)
  // e pagina até passar da janela — o teto é a válvula de
  // segurança por abertura (mesmo teto do manual: 15 × 100 =
  // 1.500 registros). Chat com mais que isso alcança o fundo pelo
  // botão manual em voltas sucessivas.
  const AUTO_MAX_PAGINAS = 15;
  interface HistAutoEstado {
    /** Próxima janela termina aqui (ISO). */
    ate: string;
    concluido: boolean;
    atualizadoEm: string;
  }
  let histAutoCache: {
    valor: Record<string, HistAutoEstado>;
    expira: number;
  } | null = null;
  const histAutoEmAndamento = new Set<string>();

  async function lerHistAuto(): Promise<Record<string, HistAutoEstado>> {
    const agora = Date.now();
    if (histAutoCache && histAutoCache.expira > agora) {
      return histAutoCache.valor;
    }
    let valor: Record<string, HistAutoEstado> = {};
    const cfg = await lerConfigCompartilhada().catch(() => null);
    const bruto: any = cfg?.[CHAVE_HIST_AUTO];
    if (bruto && typeof bruto === "object") {
      for (const [jid, est] of Object.entries(bruto as any)) {
        const e: any = est as any;
        if (e && typeof e.ate === "string" && !Number.isNaN(Date.parse(e.ate))) {
          valor[jid] = {
            ate: e.ate,
            concluido: e.concluido === true,
            atualizadoEm: String(e.atualizadoEm || ""),
          };
        }
      }
    }
    histAutoCache = { valor, expira: agora + 15_000 };
    return valor;
  }

  async function salvarHistAutoJid(
    jid: string,
    estado: HistAutoEstado
  ): Promise<void> {
    const mapa = { ...(await lerHistAuto()), [jid]: estado };
    histAutoCache = { valor: mapa, expira: Date.now() + 15_000 };
    await gravarChaveConfigCompartilhada(CHAVE_HIST_AUTO, mapa);
  }

  /** Importa as mensagens de UM chat dentro da janela [de, ate).
   *  Devolve também a evidência de cobertura: `viuMaisAntiga`
   *  (existe registro mais antigo que a janela = ainda há
   *  passado), `esgotou` (a varredura chegou ao fim dos
   *  registros da Evolution) e `maisAntigaVista` (menor
   *  timestamp varrido — a fronteira segura pro cursor). */
  async function importarJanelaDoChat(
    jid: string,
    de: Date,
    ate: Date
  ): Promise<{
    importadas: number;
    jaExistiam: number;
    encontradas: number;
    viuMaisAntiga: boolean;
    esgotou: boolean;
    maisAntigaVista: number | null;
  }> {
    const base = evolutionBase();
    if (!base) throw new Error("evolution_nao_configurada");
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !dono) throw new Error("persistencia_indisponivel");
    const { data: jaGravadas } = await supabase
      .from("mon_mensagens")
      .select("mensagem_id")
      .eq("user_id", dono)
      .eq("grupo_jid", jid)
      .limit(20000);
    const existentes = new Set<string>(
      (jaGravadas || []).map((r: any) => String(r.mensagem_id))
    );
    const ehCliente = jid.endsWith("@s.whatsapp.net");
    const deMs = de.getTime();
    const ateMs = ate.getTime();
    let importadas = 0;
    let jaExistiam = 0;
    let encontradas = 0;
    let viuMaisAntiga = false;
    let esgotou = false;
    let maisAntigaVista: number | null = null;
    const vistosNestaVolta = new Set<string>();
    for (let pagina = 1; pagina <= AUTO_MAX_PAGINAS; pagina++) {
      const r = await evolutionPost(
        `/chat/findMessages/${encodeURIComponent(base.instancia)}`,
        {
          where: { key: { remoteJid: jid } },
          page: pagina,
          limit: IMPORT_TAMANHO_PAGINA,
        },
        25000
      );
      if (!r.ok) {
        if (pagina === 1) throw new Error(`evolution_http_${r.status}`);
        break;
      }
      const records: any[] =
        r.json?.messages?.records || (Array.isArray(r.json) ? r.json : []);
      if (!records.length) {
        esgotou = true;
        break;
      }
      const extraidas = extrairMensagensEvolution({ data: records });
      for (const m of extraidas) {
        const ts = m.dataHora.getTime();
        if (maisAntigaVista === null || ts < maisAntigaVista) {
          maisAntigaVista = ts;
        }
        if (ts < deMs) {
          viuMaisAntiga = true;
          continue;
        }
        if (ts >= ateMs) continue;
        if (vistosNestaVolta.has(m.mensagemId)) continue;
        vistosNestaVolta.add(m.mensagemId);
        encontradas++;
        if (existentes.has(m.mensagemId)) {
          jaExistiam++;
          continue;
        }
        const ok = await persistirMensagemBruta({
          id: `${jid}:${m.mensagemId}`,
          grupoJid: jid,
          mensagemId: m.mensagemId,
          remetenteJid: m.remetenteJid,
          remetenteNome: m.remetenteNome,
          texto: m.texto,
          tipoMidia: m.tipoMidia,
          recebidaEm: m.dataHora,
          deMim: !!m.deMim,
          resultado: {
            tipo: ehCliente ? "conversa_cliente" : "conversa_grupo",
            origem: "importado",
            ...(m.citadaId ? { citadaId: m.citadaId } : {}),
          },
        });
        if (ok) {
          importadas++;
          existentes.add(m.mensagemId);
        }
      }
      const totalPaginas = Number(r.json?.messages?.pages) || 0;
      if (totalPaginas && pagina >= totalPaginas) {
        esgotou = true;
        break;
      }
      if (!totalPaginas && records.length < IMPORT_TAMANHO_PAGINA) {
        esgotou = true;
        break;
      }
    }
    return {
      importadas,
      jaExistiam,
      encontradas,
      viuMaisAntiga,
      esgotou,
      maisAntigaVista,
    };
  }

  router.post(
    "/whatsapp/importar-historico-auto",
    async (req: any, res: any) => {
      const u = exigirUsuario(req, res);
      if (!u) return;
      const jid = String(req.body?.jid || "");
      if (!jid.endsWith("@g.us") && !jid.endsWith("@s.whatsapp.net")) {
        return res.status(400).json({ error: "Conversa inválida." });
      }
      const base = evolutionBase();
      if (!base) {
        return res.status(503).json({
          error:
            "A Evolution do Monitoramento não está configurada no servidor — nada foi importado.",
        });
      }
      // Mesmas travas da leitura da conversa: grupo não aceito
      // nem existe pra aba (404) e sem visibilidade é 403.
      const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
      if (jid.endsWith("@g.us") && !aceites.grupos.includes(jid)) {
        return res.status(404).json({
          error:
            "Este grupo não está aceito na aba WhatsApp. Quem aceita é o administrador, em Configurações → Usuários.",
        });
      }
      if (!podeVerConversaAba(u, aceites, jid)) {
        return res.status(403).json({
          error:
            "Esta conversa não foi liberada pra você pelo administrador.",
        });
      }
      const dono = await resolverUsuarioDonoMonitoramento();
      if (!clienteServicoSupabase() || !dono) {
        return res.status(503).json({
          error:
            "A gravação no banco (tabelas do Monitoramento) está indisponível neste servidor — nada foi importado. Avise o suporte.",
        });
      }
      if (histAutoEmAndamento.has(jid)) {
        return res.json({
          ok: true,
          jid,
          importadas: 0,
          emAndamento: true,
          concluido: false,
        });
      }
      const mapa = await lerHistAuto();
      const estado = mapa[jid];
      if (estado?.concluido) {
        return res.json({ ok: true, jid, importadas: 0, concluido: true });
      }
      histAutoEmAndamento.add(jid);
      try {
        const agora = new Date();
        const ate = estado?.ate ? new Date(estado.ate) : agora;
        const dias = estado ? AUTO_JANELA_DIAS : AUTO_JANELA_INICIAL_DIAS;
        const de = new Date(ate.getTime() - dias * 86_400_000);
        const r = await importarJanelaDoChat(jid, de, ate);
        // Próxima fronteira (o cursor é a borda de cima da
        // próxima janela; as janelas descem coladas, sem buraco):
        // - janela COBERTA (viu registro mais antigo que ela):
        //   desce pra borda de baixo — a próxima janela começa
        //   onde esta terminou. Se a varredura também esgotou e
        //   NÃO há nada mais antigo, concluiu.
        // - esgotou sem nada mais antigo: concluiu.
        // - teto de páginas no meio da janela: desce só até o
        //   registro mais antigo REALMENTE visto (nunca pra
        //   frente, nunca além da janela) — a próxima janela
        //   cobre o pedaço que faltou, com dedupe.
        // - nada visto: não avança (tenta de novo depois).
        let proximoAte: Date;
        let concluido = false;
        if (r.viuMaisAntiga) {
          proximoAte = de;
        } else if (r.esgotou) {
          concluido = true;
          proximoAte = de;
        } else if (
          r.maisAntigaVista !== null &&
          r.maisAntigaVista >= de.getTime() &&
          r.maisAntigaVista < ate.getTime()
        ) {
          proximoAte = new Date(r.maisAntigaVista);
        } else {
          proximoAte = ate;
        }
        await salvarHistAutoJid(jid, {
          ate: proximoAte.toISOString(),
          concluido,
          atualizadoEm: new Date().toISOString(),
        }).catch(() => {});
        return res.json({
          ok: true,
          jid,
          importadas: r.importadas,
          jaExistiam: r.jaExistiam,
          janelaDe: de.toISOString(),
          janelaAte: ate.toISOString(),
          concluido,
          restaram: !concluido,
        });
      } catch (e: any) {
        return res.status(502).json({
          error: "Falha ao puxar o histórico desta conversa na Evolution.",
          detalhe: descreverFalhaEvolution(e),
        });
      } finally {
        histAutoEmAndamento.delete(jid);
      }
    }
  );

  router.post("/whatsapp/conexao/desconectar", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const base = evolutionBase();
    if (!base) {
      return res.status(503).json({
        error:
          "A Evolution do Monitoramento não está configurada no servidor — nada foi feito.",
      });
    }
    try {
      await evolutionChamar(
        "DELETE",
        `/instance/logout/${encodeURIComponent(base.instancia)}`,
        undefined,
        15000
      );
    } catch {
      // O CRM já viu a Evolution responder erro mesmo tendo
      // deslogado — por isso o estado real é conferido abaixo.
    }
    await new Promise((r) => setTimeout(r, 1200));
    const estado = await estadoConexaoEvolution();
    if (!estado.conectado) {
      desconectouMemoria = new Date().toISOString();
      await gravarChaveConfigCompartilhada(CHAVE_DESCONECTOU, desconectouMemoria).catch(() => false);
    }
    return res.json({
      ok: true,
      conectado: estado.conectado,
      estado: estado.estado,
      mensagem: estado.conectado
        ? "A Evolution ainda mostra o número conectado — aguarde alguns segundos e confira de novo."
        : "Número desconectado. A instância continua existindo; para reconectar, gere o QR Code.",
    });
  });

  // ════════════════════════════════════════════════════════════════
  // RODADA MONITORAMENTO COMPLETO (23/12/2026) — frentes 1, 3 e 4
  // ════════════════════════════════════════════════════════════════
  // FRENTE 1: GET /monitoramento/painel devolve as marcações REAIS
  // (mon_mensagens do dono, resultado tipo venda/marcacao + as
  // marcações estruturadas da etiqueta) e o ESTADO do painel
  // (resoluções de duplicidade, reservas manuais, lotes liberados,
  // config das reservas e os interruptores do Alerta do Corretor),
  // que mora na config compartilhada (chave monitoramentoPainel)
  // com espelho em memória — mesmo padrão da seleção de grupos.
  // POST /monitoramento/painel/estado (só admin) salva esse estado.
  // POST /monitoramento/alertar-corretor (só admin) manda o aviso
  // pro WhatsApp do corretor (número achado das mensagens dele).
  //
  // FRENTE 4: mídia das conversas da aba. O CRM Rafa Arts busca a
  // mídia AO VIVO na Evolution (getBase64FromMediaMessage só com o
  // ID da mensagem) e serve os bytes com suporte a Range. Aqui o
  // desenho é o mesmo, com dois acréscimos do Rafael: (a) a
  // autenticação é a da aba — o cliente pede um token curto
  // (POST /whatsapp/midia-token, com as MESMAS travas da conversa:
  // grupo não aceito = 404, sem visibilidade = 403) e as tags
  // <img>/<audio>/<iframe> usam a URL com o token; (b) os bytes
  // ficam em CACHE num bucket PRIVADO do Rumo ("whatsapp-midia")
  // pra não baixar da Evolution toda vez. PDF de grupo monitorado
  // continua alimentando a fila do Monitoramento no webhook (a
  // mídia daqui reaproveita o arquivo da fila quando ele existe).
  // POST /whatsapp/transcrever: baixa o áudio pelo mesmo caminho,
  // transcreve na Groq (whisper-large-v3-turbo, a MESMA receita da
  // Nova Venda/Cadastro por Conversa) e GRAVA a transcrição junto
  // da mensagem (resultado.transcricao) — abrir de novo não
  // retranscreve.

  // ── Estado do painel ──────────────────────────────────────────
  const CHAVE_PAINEL = "monitoramentoPainel";

  interface ReservaManualPainel {
    id: string;
    empreendimento: string;
    quadra: string;
    lote: string;
    corretorNome: string;
    criadaEm: string;
    prazoHoras: number;
  }
  interface LiberadoPainel {
    id: string;
    empreendimento: string;
    quadra: string;
    lote: string;
    motivo: string;
    quando: string;
    por?: string;
  }
  interface PainelEstadoMon {
    duplicidades: Record<
      string,
      { status: string; por?: string; quando?: string }
    >;
    reservas: ReservaManualPainel[];
    liberados: LiberadoPainel[];
    config: { prazoReservaHoras: number; avisoReservaMin: number };
    alertaCorretor: Record<string, boolean>;
    alertados: string[];
  }

  function painelEstadoPadrao(): PainelEstadoMon {
    return {
      duplicidades: {},
      reservas: [],
      liberados: [],
      config: { prazoReservaHoras: 24, avisoReservaMin: 60 },
      alertaCorretor: {},
      alertados: [],
    };
  }

  function normalizarPainelEstado(bruto: any): PainelEstadoMon {
    const base = painelEstadoPadrao();
    if (!bruto || typeof bruto !== "object") return base;
    if (bruto.duplicidades && typeof bruto.duplicidades === "object") {
      for (const [k, v] of Object.entries<any>(bruto.duplicidades)) {
        if (v && typeof v === "object" && typeof v.status === "string") {
          base.duplicidades[k] = {
            status: v.status,
            ...(typeof v.por === "string" ? { por: v.por } : {}),
            ...(typeof v.quando === "string" ? { quando: v.quando } : {}),
          };
        }
      }
    }
    if (Array.isArray(bruto.reservas)) {
      base.reservas = bruto.reservas.filter(
        (r: any) =>
          r &&
          typeof r.id === "string" &&
          typeof r.empreendimento === "string" &&
          typeof r.quadra === "string" &&
          typeof r.lote === "string"
      );
    }
    if (Array.isArray(bruto.liberados)) {
      base.liberados = bruto.liberados.filter(
        (r: any) =>
          r &&
          typeof r.id === "string" &&
          typeof r.empreendimento === "string" &&
          typeof r.quadra === "string" &&
          typeof r.lote === "string"
      );
    }
    if (bruto.config && typeof bruto.config === "object") {
      const p = Number(bruto.config.prazoReservaHoras);
      const a = Number(bruto.config.avisoReservaMin);
      if (Number.isFinite(p) && p >= 1 && p <= 168) base.config.prazoReservaHoras = Math.round(p);
      if (Number.isFinite(a) && a >= 0 && a <= 1440) base.config.avisoReservaMin = Math.round(a);
    }
    if (bruto.alertaCorretor && typeof bruto.alertaCorretor === "object") {
      for (const [k, v] of Object.entries(bruto.alertaCorretor)) {
        if (typeof v === "boolean") base.alertaCorretor[k] = v;
      }
    }
    if (Array.isArray(bruto.alertados)) {
      base.alertados = bruto.alertados.filter(
        (x: unknown): x is string => typeof x === "string"
      ).slice(-500);
    }
    return base;
  }

  let painelCache: { valor: PainelEstadoMon; expira: number } | null = null;
  let painelMemoria: PainelEstadoMon = painelEstadoPadrao();

  async function lerPainelEstado(forcar = false): Promise<PainelEstadoMon> {
    const agora = Date.now();
    if (!forcar && painelCache && painelCache.expira > agora) return painelCache.valor;
    let valor = painelMemoria;
    const cfg = await lerConfigCompartilhada().catch(() => null);
    if (cfg && cfg[CHAVE_PAINEL]) valor = normalizarPainelEstado(cfg[CHAVE_PAINEL]);
    painelMemoria = valor;
    painelCache = { valor, expira: agora + 30_000 };
    return valor;
  }

  async function salvarPainelEstado(novo: PainelEstadoMon): Promise<boolean> {
    painelMemoria = novo;
    painelCache = { valor: novo, expira: Date.now() + 30_000 };
    return gravarChaveConfigCompartilhada(CHAVE_PAINEL, novo).catch(() => false);
  }

  // RELÓGIO ÚNICO DA RESERVA (23/12/2026): TODOS os consumidores
  // de servidor do prazo (motor via processarMensagens e o gancho
  // do Agente) leem a config DESTE estado persistido — a mesma
  // que o Painel salva quando o admin ajusta o prazo. Sem leitura
  // (dev/teste), cai no padrão honesto de 24h da função pura.
  async function configMotorDoPainel(): Promise<ConfigMonitoramento> {
    const estado = await lerPainelEstado().catch(() => null);
    return configMotorDoEstadoPainel(estado);
  }

  async function prazoReservaHorasDoPainel(): Promise<number> {
    return (await configMotorDoPainel()).reservaValidade.valor;
  }

  // ── GET /monitoramento/painel ─────────────────────────────────
  // ── Tela simples (etapa 8, 25/12/2026) ──────────────────────
  router.get("/monitoramento/resumo", async (req: any, res: any) => {
    if (!exigirUsuario(req, res)) return;
    const prazo = await prazoReservaHorasDoPainel().catch(() => undefined);
    await tarefasDoMonitoramento(prazo);
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) {
      return res.status(503).json({ error: "Banco do Monitoramento fora do ar." });
    }
    const agora = new Date();
    const desde = (dias: number) => new Date(agora.getTime() - dias * 86_400_000).toISOString();
    const [marc, alertas, docs, selecao, gruposNomes] = await Promise.all([
      supabase
        .from("mon_marcacoes")
        .select("id, empreendimento_id, quadra, lote, corretor_nome, corretor_jid, estado, ocorrida_em, expira_em, mensagem_id")
        .eq("user_id", dono)
        .gte("ocorrida_em", desde(30))
        .limit(3000),
      supabase
        .from("mon_alertas")
        .select("id, tipo, resumo, evidencias, created_at")
        .eq("user_id", dono)
        .eq("estado", "pendente")
        .in("tipo", ["revisao", "mapa_divergente", "lote_indisponivel_marcado"])
        .gte("created_at", desde(3))
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("mon_mensagens")
        .select("id, recebida_em, documento")
        .eq("user_id", dono)
        .eq("tipo_midia", "documento")
        .gte("recebida_em", desde(15))
        .order("recebida_em", { ascending: false })
        .limit(200),
      lerSelecaoGrupos().catch(() => null),
      supabase.from("mon_grupos").select("grupo_jid, nome").eq("user_id", dono),
    ]);
    if (marc.error) return res.status(502).json({ error: "Não consegui ler as marcações." });
    const marcacoes: MarcacaoResumo[] = (marc.data || []).map((m: any) => ({
      id: m.id,
      empreendimento: m.empreendimento_id || "",
      quadra: String(m.quadra ?? ""),
      lote: String(m.lote ?? ""),
      corretor: m.corretor_nome || "Sem nome",
      corretorId: m.corretor_jid,
      estado: m.estado,
      ocorridaEm: m.ocorrida_em,
      expiraEm: m.expira_em,
      mensagem: m.mensagem_id,
    }));
    // Quem mandou a mensagem que está na conferência.
    const idsMsg = (alertas.data || [])
      .map((a: any) =>
        a.evidencias?.mensagemId && a.evidencias?.grupoJid
          ? `${a.evidencias.grupoJid}:${a.evidencias.mensagemId}`
          : ""
      )
      .filter(Boolean);
    const quemPorId = new Map<string, string>();
    if (idsMsg.length) {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("id, remetente_nome")
        .in("id", idsMsg);
      for (const l of data || []) quemPorId.set(l.id, l.remetente_nome || "");
    }
    const vistos = new Set<string>();
    const mapas: any[] = [];
    for (const l of docs.data || []) {
      const d: any = l.documento;
      if (!d?.empreendimento || nomeDeArquivoNaoEMapa(d.nomeArquivo)) continue;
      const k = normalizarTexto(d.empreendimento);
      if (vistos.has(k)) continue;
      vistos.add(k);
      const v = d.leituraServidor?.vermelhos;
      mapas.push({
        id: l.id,
        empreendimento: d.empreendimento,
        em: l.recebida_em,
        lido: Array.isArray(v),
        vermelhos: Array.isArray(v) ? v.length : 0,
        erro: d.leitorVersao ? d.erroLeitura || "" : "",
      });
    }
    const nomes = new Map<string, string>(
      (gruposNomes.data || []).map((g: any) => [g.grupo_jid, g.nome])
    );
    const grupos = await Promise.all(
      [...(selecao?.jids || [])].map(async (jid) => ({
        nome: nomes.get(jid) || rotuloGrupoSemNome(jid),
        empreendimentos: await empreendimentosDoGrupo(jid).catch(() => [] as string[]),
      }))
    );
    return res.json({
      ok: true,
      reservas: reservasDeAgora(marcacoes, agora, prazo),
      ranking: rankingDeCorretores(marcacoes),
      conferencia: (alertas.data || []).map((a: any) => ({
        id: a.id,
        quem: quemPorId.get(`${a.evidencias?.grupoJid}:${a.evidencias?.mensagemId}`) || "",
        texto: String(a.evidencias?.texto || "").slice(0, 200),
        motivo: a.resumo || "",
        em: a.created_at,
      })),
      mapas,
      grupos,
    });
  });

  // ── Monitoramento: a tela inteira de uma vez (26/12/2026) ─────
  const CHAVE_CORRETORES = "monitorCorretores";
  const CHAVE_DECISOES = "monitorDecisoes";
  // ── QUANDO O MAPA ATUALIZA (01/01/2027) ─────────────────────
  // Regras em atualizacaoMapas.ts. O PDF vem do WhatsApp na hora, é
  // lido e descartado; só o primeiro do empreendimento fica guardado.
  const docParaMapa = (d: any): DocMapa => ({
    id: d.id, recebida_em: d.recebida_em, apagada: d.apagada === "true", arquivo: d.arquivo || "", emp: d.emp || "",
    lido: !!Number(d.versao), erro: d.erro || "", salvo: d.salvo === "true", ...(d.origem ? { origem: d.origem } : {}),
  });
  /** Mapas que este PDF atualiza e se a automática deles está ligada. */
  async function mapasDoPdf(docEmp: string): Promise<{ emp: string; auto: boolean }[]> {
    const supabase = clienteServicoSupabase();
    if (!supabase) return [];
    const linhas = await linhasComPontosCompletos(supabase);
    const cfg = normalizarAtualizacoes((await lerConfigCompartilhada())?.[CHAVE_ATUALIZACAO_MAPAS]);
    return linhas
      .filter((l) => l.data.mapaPontos.length && pdfServeAoMapa(docEmp, l, linhas))
      .map((l) => ({ emp: l.id, auto: automaticaLigada(cfg[l.id], new Date()) }));
  }
  type DesfechoMapa = { estado: "atualizado" | "sem_novidade" | "sem_pdf" | "nao_abriu" | "falhou" | "desligado" | "ocupado"; mensagem: string; em?: string; arquivo?: string; bytes?: number; resumo?: any };
  const mapasAtualizando = new Set<string>();
  async function atualizarMapaDoGrupo(empId: string, op: { conferir?: boolean; insistir?: boolean } = {}): Promise<DesfechoMapa> {
    if (mapasAtualizando.has(empId)) return { estado: "ocupado", mensagem: "Este mapa já está atualizando. Espere terminar." };
    mapasAtualizando.add(empId);
    try {
      return await buscarELerMapa(empId, !!op.conferir, !!op.insistir);
    } finally {
      mapasAtualizando.delete(empId);
    }
  }
  async function buscarELerMapa(empId: string, soConferir: boolean, insistir: boolean): Promise<DesfechoMapa> {
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) return { estado: "falhou", mensagem: "O banco do Monitoramento está fora do ar." };
    const aj = await lerAjustesMonitor();
    if (!aj.bolinhasPdf) return { estado: "desligado", mensagem: "A leitura de mapas em PDF está desligada nas Configurações." };
    const linhas = await linhasComPontosCompletos(supabase);
    const emp = linhas.find((l) => l.id === empId);
    if (!emp) return { estado: "falhou", mensagem: "Não achei esse empreendimento no cadastro." };
    const { data, error } = await supabase
      .from("mon_mensagens")
      .select("id, grupo_jid, mensagem_id, recebida_em, apagada:resultado->>apagada, arquivo:documento->>nomeArquivo, emp:documento->>empreendimento, versao:documento->>leitorVersao, erro:documento->>erroLeitura, salvo:documento->>arquivoSalvo, origem:documento->>origemLinha")
      .eq("user_id", dono).eq("tipo_midia", "documento").gte("recebida_em", new Date(Date.now() - 45 * 86_400_000).toISOString())
      .not("documento", "is", null).order("recebida_em", { ascending: false }).limit(300);
    if (error || !Array.isArray(data)) return { estado: "falhou", mensagem: "Não consegui ler os PDFs dos grupos. Tente de novo." };
    const validos = (data as any[]).filter((d) => aj.grupos[d.grupo_jid]?.pdf !== false);
    const docs = validos.map(docParaMapa);
    const alvo = escolherPdfDoMapa(docs, emp, linhas, aj.ignorarTabelaPreco);
    if (!alvo) return { estado: "sem_pdf", mensagem: "Nenhum PDF deste mapa nos grupos nos últimos 45 dias." };
    const base = { em: alvo.doc.recebida_em, arquivo: alvo.doc.arquivo };
    // PDF que já deu erro só é baixado de novo quando é ele que pede.
    if (alvo.lido && !(alvo.erro && insistir) && !soConferir) return { estado: "sem_novidade", mensagem: "Este mapa já está com o último PDF do grupo.", ...base };
    const linhaDoc = validos.find((d) => d.id === alvo.doc.id)!;
    const midia = await obterBytesMidia(String(linhaDoc.grupo_jid), String(linhaDoc.mensagem_id)).catch(() => null);
    if (!midia) return { estado: "nao_abriu", mensagem: "O WhatsApp não devolveu o PDF. Ele pode ter expirado ou o número está desconectado. Peça para reenviar no grupo ou importe o PDF.", ...base };
    try {
      validarBytesPdf(midia.buffer);
    } catch {
      return { estado: "nao_abriu", mensagem: "O arquivo que veio do WhatsApp não é um PDF válido.", ...base };
    }
    if (soConferir) return { estado: "sem_novidade", mensagem: "PDF encontrado no WhatsApp.", bytes: midia.buffer.length, ...base };
    // PDF do empreendimento inteiro para uma etapa: a leitura da etapa
    // tem a própria linha, para não misturar com a da outra.
    let linhaId = alvo.doc.id;
    if (alvo.familia) {
      const mensagemId = idDaEtapa(empId, alvo.doc.id);
      linhaId = `${GRUPO_IMPORTACAO_MANUAL}:${mensagemId}`;
      if (!docs.some((d) => d.id === linhaId)) {
        const gravou = await persistirMensagemBruta({
          id: linhaId, grupoJid: GRUPO_IMPORTACAO_MANUAL, mensagemId, remetenteNome: "PDF do grupo", texto: "", tipoMidia: "documento",
          recebidaEm: new Date(alvo.doc.recebida_em), resultado: { tipo: "documento_mapa", origem: "etapa" },
          documento: { nomeArquivo: alvo.doc.arquivo, mimeType: "application/pdf", bucket: process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO, arquivoSalvo: false, noWhatsapp: true, status: "pendente", processadoEm: null, empreendimento: emp.data.nome, identificadoPor: "vinculo", origemLinha: alvo.doc.id },
        });
        if (!gravou) return { estado: "falhou", mensagem: "Não consegui gravar a leitura. Nada mudou no mapa.", ...base };
      }
    }
    await sincronizarMensagemNasTabelas(supabase, dono, linhaId, { origemHistorico: "motor" }).catch(() => null);
    const r = await processarMapaVersaoServidor(supabase, dono, linhaId, {
      bytes: new Uint8Array(midia.buffer),
      prazoReservaHoras: await prazoReservaHorasDoPainel().catch(() => undefined),
      ignorarTabelaPreco: aj.ignorarTabelaPreco,
      vendidoNuncaVolta: aj.vendidoNuncaVolta,
      ignorarSubstituido: true,
    });
    linhasCentralCache = null;
    await sincronizarMensagemMon(linhaId).catch(() => {});
    if (!r.ok) return { estado: "falhou", mensagem: `Não consegui ler o mapa: ${r.motivo || "erro na leitura"}.`, ...base };
    // O primeiro PDF do empreendimento é o único que fica guardado.
    if (!docs.some((d) => d.salvo && pdfServeAoMapa(d.emp, emp, linhas))) await guardarPrimeiroPdf(supabase, dono, linhaId, midia.buffer).catch(() => {});
    return { estado: "atualizado", mensagem: "Mapa atualizado.", resumo: r, ...base };
  }
  async function guardarPrimeiroPdf(supabase: any, dono: string, linhaId: string, bytes: Buffer): Promise<void> {
    const { data } = await supabase.from("mon_mensagens").select("grupo_jid, mensagem_id, documento").eq("user_id", dono).eq("id", linhaId).maybeSingle();
    const doc = data?.documento;
    if (!doc) return;
    const bucket = doc.bucket || BUCKET_PDFS_PADRAO;
    const storagePath = `${String(data.grupo_jid).replace(/[^0-9A-Za-z]+/g, "_")}/${data.mensagem_id}/${String(doc.nomeArquivo || "mapa.pdf").replace(/[^\w.\-]+/g, "_").slice(-120)}`;
    const { error } = await supabase.storage.from(bucket).upload(storagePath, bytes, { contentType: "application/pdf", upsert: true });
    if (!error) await supabase.from("mon_mensagens").update({ documento: { ...doc, bucket, storagePath, arquivoSalvo: true } }).eq("user_id", dono).eq("id", linhaId);
  }

  // Ele tocou em Atualizar.
  router.post("/monitoramento/mapa/atualizar", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const emp = typeof req.body?.emp === "string" ? req.body.emp : "";
    if (!emp) return res.status(400).json({ error: "Escolha o mapa." });
    return res.json({ ok: true, ...(await atualizarMapaDoGrupo(emp, { insistir: true })) });
  });
  // A escolha dele para um mapa: manual, horários ou automática.
  router.post("/monitoramento/mapa/quando", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const emp = typeof req.body?.emp === "string" ? req.body.emp : "";
    if (!emp) return res.status(400).json({ error: "Escolha o mapa." });
    const valor = normalizarAtualizacao(req.body?.quando);
    const atual = normalizarAtualizacoes((await lerConfigCompartilhada())?.[CHAVE_ATUALIZACAO_MAPAS]);
    const ok = await gravarChaveConfigCompartilhada(CHAVE_ATUALIZACAO_MAPAS, { ...atual, [emp]: valor });
    return ok ? res.json({ ok: true, quando: valor }) : res.status(502).json({ error: "Não consegui salvar. Tente de novo." });
  });
  // Quem chama é o banco, no horário escolhido: vale a chave dele, não o
  // login (tabela painel_vm, que só o servidor lê).
  router.post("/monitoramento/mapa/agendado", async (req: any, res: any) => {
    const supabase = clienteServicoSupabase();
    const veio = Buffer.from(String(req.headers["x-agenda-mapas"] || ""));
    if (!supabase || veio.length !== 48) return res.status(401).json({ error: "chave" });
    const { data } = await supabase.from("painel_vm").select("token").eq("id", "agenda-mapas").maybeSingle();
    const certo = Buffer.from(String((data as any)?.token || ""));
    if (certo.length !== veio.length || !timingSafeEqual(certo, veio)) return res.status(401).json({ error: "chave" });
    const emp = typeof req.body?.emp === "string" ? req.body.emp : "";
    if (!emp) return res.status(400).json({ error: "emp" });
    const r = await atualizarMapaDoGrupo(emp, { conferir: req.body?.conferir === true });
    if (r.estado === "atualizado") await avisarTelas([{ event: "mapa_lido", payload: { emp } }]);
    return res.json({ ok: true, estado: r.estado, mensagem: r.mensagem, em: r.em, arquivo: r.arquivo, bytes: r.bytes });
  });

  router.get("/monitoramento/central", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const prazo = await prazoReservaHorasDoPainel().catch(() => 24);
    // A tela não espera PDF nem vencimento: eles andam por trás e o que
    // mudar aparece na próxima atualização (1 em 1 minuto).
    if (!depoisDaResposta(() => tarefasDoMonitoramento(prazo))) await tarefasDoMonitoramento(prazo);
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) return res.status(503).json({ error: "Banco do Monitoramento fora do ar." });
    const agora = new Date();
    const desde = (dias: number) => new Date(agora.getTime() - dias * 86_400_000).toISOString();
    try {
      const [linhas, cfg, marc, vendas, docs, revis, reservas, selecao, gruposNomes, estado, minhas, hist] = await Promise.all([
        linhasComPontosCompletos(supabase),
        lerConfigCompartilhada(),
        supabase.from("mon_marcacoes")
          .select("id, empreendimento_id, quadra, lote, corretor_nome, corretor_jid, estado, ocorrida_em, expira_em, mensagem_id, texto_original, data")
          .eq("user_id", dono).gte("ocorrida_em", desde(400)).order("ocorrida_em", { ascending: false }).limit(5000),
        supabase.from("vendas").select("id, empreendimentoId:data->>empreendimentoId, quadra:data->>quadra, lote:data->>numeroLote, vendedor:data->>vendedor, status:data->>status, data:data->>dataVenda").limit(10000),
        supabase.from("mon_mensagens")
          .select("id, grupo_jid, remetente_nome, recebida_em, apagada:resultado->>apagada, arquivo:documento->>nomeArquivo, emp:documento->>empreendimento, versao:documento->>leitorVersao, erro:documento->>erroLeitura, vermelhos:documento->leituraServidor->vermelhos, salvo:documento->>arquivoSalvo, origem:documento->>origemLinha, mudanca:documento->leituraServidor->mudanca, novosLotes:documento->leituraServidor->novosLotes, novos:documento->leituraServidor->novosVendidos, incertos:documento->leituraServidor->parcial->incertosLeitura, numeracao:documento->leituraServidor->parcial->numeracao, desenho:documento->leituraServidor->desenho")
          .eq("user_id", dono).eq("tipo_midia", "documento").gte("recebida_em", desde(45)).not("documento", "is", null).order("recebida_em", { ascending: false }).limit(300),
        supabase.from("mon_mensagens")
          .select("id, grupo_jid, remetente_nome, recebida_em, texto_original, motivo:resultado->>motivo")
          .eq("user_id", dono).eq("resultado->>tipo", "revisao").gte("recebida_em", desde(5)).order("recebida_em", { ascending: false }).limit(60),
        supabase.from("mapas_reserva").select("empreendimento_id, lotes"),
        lerSelecaoGrupos().catch(() => null),
        supabase.from("mon_grupos").select("grupo_jid, nome").eq("user_id", dono),
        lerPainelEstado(),
        supabase.from("mon_mensagens").select("remetente_jid").eq("user_id", dono).eq("resultado->>deMim", "true").like("grupo_jid", "%@g.us").order("recebida_em", { ascending: false }).limit(100),
        // Trilha editada/apagada (28/12/2026): os eventos que o
        // webhook gravou em mon_historico ao processar a edição ou
        // a exclusão da mensagem da marcação.
        supabase.from("mon_historico")
          .select("acao, created_at, detalhe")
          .eq("user_id", dono).in("acao", ["editada", "apagada"])
          .gte("created_at", desde(400)).order("created_at", { ascending: false }).limit(2000),
      ]);
      if (marc.error || vendas.error) return res.status(502).json({ error: "Não consegui ler as marcações." });
      const ajustes = normalizarAjustes(cfg?.[CHAVE_AJUSTES_MONITOR]);
      const decisoes: Record<string, Decisao> = cfg?.[CHAVE_DECISOES] && typeof cfg[CHAVE_DECISOES] === "object" ? cfg[CHAVE_DECISOES] : {};
      const listaCorretores = comODono(
        normalizarCorretores(cfg?.[CHAVE_CORRETORES]),
        [...(marc.data || []).map((m: any) => ({ nome: m.corretor_nome || "", jid: m.corretor_jid })), ...(vendas.data || []).map((v: any) => ({ nome: v.vendedor || "" }))],
        [...new Set(((minhas.data || []) as any[]).map((m) => m.remetente_jid).filter((j) => /@lid$/.test(j || "")))] as string[]
      );
      const mapasPdf = ((docs.data || []) as any[]).filter((d) => d.apagada !== "true" && d.arquivo && !nomeDeArquivoNaoEMapa(d.arquivo));
      const c = montarCentral({
        marcacoes: (marc.data || []) as MarcacaoBanco[],
        vendas: ((vendas.data || []) as any[]).map((v) => ({ ...v, vendedor: v.vendedor || "", status: v.status || "", data: v.data || "" })),
        linhas, corretores: listaCorretores, decisoes, agora, prazoHoras: prazo,
        nomeMapa: (l) => tituloMapa(l.data.nome),
        eventos: ((hist.data || []) as any[]).map((h) => ({ acao: h.acao, em: h.created_at, detalhe: h.detalhe })),
        vermelhosPdf: mapasPdf.filter((d) => d.emp && Array.isArray(d.vermelhos) && d.vermelhos.length).map((d) => ({ empreendimento: d.emp, em: d.recebida_em, lotes: d.vermelhos })),
        guardados: ((reservas.data || []) as any[]).flatMap((r) => Object.entries(r.lotes || {}).filter(([, s]) => s === "livre").map(([k]) => `${r.empreendimento_id}|${k}`)),
      });

      const jids = [...(selecao?.jids || [])];
      const nomes = new Map<string, string>((gruposNomes.data || []).map((g: any) => [g.grupo_jid, g.nome]));
      const comMapa = linhas.filter((l) => l.data.mapaPontos.length > 0);
      const mapaPorNome = (n: string) => {
        const l = encontrarEmpreendimento(linhas, n);
        return l && l.data.mapaPontos.length ? l : null;
      };
      const grupos = await Promise.all(jids.map(async (jid) => {
        const aj = ajustes.grupos[jid];
        const nms = await empreendimentosDoGrupo(jid).catch(() => [] as string[]);
        return {
          jid, nome: nomes.get(jid) || rotuloGrupoSemNome(jid),
          ler: aj?.ler !== false, pdf: aj?.pdf !== false,
          emps: [...new Set(nms.map((n) => mapaPorNome(n)?.id || "").filter(Boolean))],
        };
      }));

      // Mensagens e PDFs que o leitor não resolveu sozinho.
      const comMarca = new Set((marc.data || []).map((m: any) => m.mensagem_id));
      const pendMsg: PendenciaCentral[] = [];
      for (const m of (revis.data || []) as any[]) {
        const jid = String(m.grupo_jid || "");
        if (!jids.includes(jid) || comMarca.has(m.id) || decisoes[`msg:${m.id}`]) continue;
        // "Lote 4 Q 10 livre": não é venda, só avisa.
        const soVer = !["venda", "marcacao", "incompleta", "outra"].includes(classificarMensagem(m.texto_original || "").tipo);
        const opcoes = soVer ? [] : sugestoesDaMensagem(m.texto_original || "", (grupos.find((g) => g.jid === jid)?.emps || []).map((id) => ({ id, nome: tituloMapa(linhas.find((l) => l.id === id)!.data.nome) })), linhas);
        const p = partesDaMensagem(m.texto_original || "");
        pendMsg.push({
          id: `msg:${m.id}`, ids: [`msg:${m.id}`], t: "msg", titulo: `“${String(m.texto_original || "").replace(/\s+/g, " ").slice(0, 140)}”`,
          mapa: "", detalhe: nomeDoCorretor(m.remetente_nome || ""), em: m.recebida_em,
          opcoes: opcoes.map((o) => ({ rotulo: o.rotulo, r: JSON.stringify({ emp: o.emp, quadras: o.quadras, lotes: o.lotes }) })),
          conversa: { jid, mensagemId: m.id.slice(jid.length + 1) }, soVer, partes: { quadras: p.quadras.join(","), lotes: p.lotes.join(",") },
        });
      }
      const cincoDias = desde(5);
      for (const d of mapasPdf) {
        if (d.emp || d.recebida_em < cincoDias || !jids.includes(d.grupo_jid) || decisoes[`pdf:${d.id}`] || !/\.pdf$/i.test(d.arquivo)) continue;
        pendMsg.push({
          id: `pdf:${d.id}`, ids: [`pdf:${d.id}`], t: "msg", titulo: `De qual mapa é este PDF?`, mapa: "", detalhe: d.arquivo, em: d.recebida_em,
          opcoes: [], conversa: { jid: d.grupo_jid, mensagemId: d.id.slice(d.grupo_jid.length + 1) },
        });
      }

      const avisos = avisosDeMapa(mapasPdf.flatMap((d) => {
        const l = d.emp && jids.includes(d.grupo_jid) ? encontrarEmpreendimento(linhas, d.emp) : null;
        return l ? [{
          id: d.id, jid: d.grupo_jid, em: d.recebida_em, emp: l.id, nome: tituloMapa(l.data.nome), erro: d.erro || "",
          mudanca: d.mudanca || null, novosLotes: Array.isArray(d.novosLotes) ? d.novosLotes : null, novos: Number(d.novos) || 0,
          incertos: Array.isArray(d.incertos) ? d.incertos : null,
          numeracao: Array.isArray(d.numeracao) ? d.numeracao : null,
          desenho: d.desenho || null,
        }] : [];
      }), decisoes);
      const vistos = new Set<string>();
      const mapas = mapasPdf.flatMap((d) => {
        const l = d.emp ? encontrarEmpreendimento(linhas, d.emp) : null;
        const k = l?.id || normalizarTexto(d.emp || "");
        if (!k || vistos.has(k)) return [];
        vistos.add(k);
        return [{
          id: d.id, emp: l?.id || "", nome: tituloMapa(l?.data?.nome || d.emp), em: d.recebida_em, arquivo: d.arquivo,
          grupo: nomes.get(d.grupo_jid) || "", vermelhos: Array.isArray(d.vermelhos) ? d.vermelhos.length : 0,
          erro: !Array.isArray(d.vermelhos) && d.versao ? "não consegui ler" : "",
          salvo: d.salvo === "true",
        }];
      });
      // Última importação AUTOMÁTICA por empreendimento (correção
      // dele, 01/01/2027): o cartãozinho do canto do mapa mostra o
      // último mapa que chegou SOZINHO pelo grupo — a importação
      // manual NÃO move esse relógio (ela é a reserva do
      // automático: o caso de não haver automática recente é,
      // na prática, o WhatsApp desconectado). mapasPdf já vem
      // do mais novo pro mais antigo; o primeiro de grupo de
      // cada empreendimento é a última automática dele.
      // Desde 01/01/2027 o horário é o do último PDF LIDO; `novo` diz
      // que há um mais novo no grupo esperando ele atualizar.
      const docsMapa = mapasPdf.map(docParaMapa);
      const atualizacaoMapas = normalizarAtualizacoes(cfg?.[CHAVE_ATUALIZACAO_MAPAS]);
      const mapasAuto = comMapa.flatMap((l) => {
        const doGrupo = mapasPdf.filter((d) => {
          if (d.grupo_jid === GRUPO_IMPORTACAO_MANUAL && !d.origem) return false;
          return pdfServeAoMapa(d.emp || "", l, linhas) === "direto";
        });
        const ultimo = escolherPdfDoMapa(docsMapa, l, linhas, ajustes.ignorarTabelaPreco);
        const em = (doGrupo.find((d) => Number(d.versao)) || doGrupo[0])?.recebida_em || ultimo?.doc.recebida_em;
        return em ? [{ emp: l.id, em, ...(ultimo && !ultimo.lido ? { novo: ultimo.doc.recebida_em } : {}) }] : [];
      });
      const historico = Object.entries(decisoes)
        .sort((a, b) => +new Date(b[1].em) - +new Date(a[1].em)).slice(0, 400)
        .map(([id, d]) => ({ id, r: d.r, em: d.em, por: d.por || "", lote: d.lote || id, titulo: d.titulo || "", mapa: d.mapa || "", rotulo: d.rotulo || "" }));
      return res.json({
        ok: true, admin: !!u.isAdmin, agora: agora.toISOString(),
        ...c,
        corretores: c.corretores.map((x) => {
          const k = listaCorretores.find((y) => y.id === x.id);
          return { id: x.id, nome: x.nome, cor: x.cor, ...(u.isAdmin ? { nomes: k?.nomes || [x.nomeOriginal], jids: k?.jids || x.jids, antigos: k?.antigos || [], dono: !!k?.dono } : {}) };
        }),
        pendencias: u.isAdmin ? [...avisos.pendencias, ...c.pendencias.filter((p) => p.t === "dup"), ...pendMsg, ...c.pendencias.filter((p) => p.t === "pos")] : [],
        historico: u.isAdmin ? [...historico, ...avisos.historico].sort((a, b) => +new Date(b.em) - +new Date(a.em)) : [],
        empreendimentos: comMapa.filter((l) => !c.absorvidos.includes(l.id)).map((l) => ({ id: l.id, nome: tituloMapa(l.data.nome) })).sort((a, b) => a.nome.localeCompare(b.nome, "pt", { numeric: true })),
        mapas, mapasAuto, atualizacaoMapas, grupos, ajustes, prazoHoras: prazo, avisoMin: estado.config.avisoReservaMin,
        // A ordem dos blocos DESTE usuário (vazia = a de sempre).
        ordemBlocos: normalizarOrdemBlocos((cfg?.[CHAVE_ORDEM_BLOCOS] as Record<string, unknown> | undefined)?.[u.id]),
      });
    } catch (e: any) {
      return res.status(502).json({ error: e?.message || "Não consegui montar o Monitoramento." });
    }
  });

  // Decisão dele num item de "Precisa de você". r = null desfaz.
  router.post("/monitoramento/central/decidir", async (req: any, res: any) => {
    const u = exigirAdmin(req, res);
    if (!u) return;
    const ids: string[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((x: unknown): x is string => typeof x === "string" && /^(dup|pos|msg|pdf|dono|mapa):/.test(x)).slice(0, 200);
    const r: string | null = typeof req.body?.r === "string" ? req.body.r : null;
    if (!ids.length) return res.status(400).json({ error: "Nada para salvar." });
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    const cfg = await lerConfigCompartilhada();
    if (!supabase || !dono || !cfg) return res.status(503).json({ error: "Banco do Monitoramento fora do ar." });
    const atuais: Record<string, Decisao> = { ...(cfg[CHAVE_DECISOES] || {}) };
    const texto = (v: unknown, n: number) => String(v || "").slice(0, n);
    const linhaMsg = /^msg:(.+)$/.exec(ids[0])?.[1];
    let antes: any = atuais[ids[0]]?.antes;
    if (linhaMsg) {
      const { data: msg } = await supabase.from("mon_mensagens").select("id, resultado").eq("user_id", dono).eq("id", linhaMsg).maybeSingle();
      if (!msg) return res.status(404).json({ error: "Não achei essa mensagem." });
      if (r && r !== "ignorar") {
        let esc: any = null;
        try { esc = JSON.parse(r); } catch { /* abaixo */ }
        const linhas = await linhasComPontos(supabase);
        const alvo = linhas.find((l) => l.id === esc?.emp);
        const lista = (v: unknown) => String(v || "").split(/[,;/\s]+|\be\b/i).map((x) => x.trim()).filter(Boolean);
        const chaves = lista(esc?.quadras).flatMap((q) => lista(esc?.lotes).map((l) => chaveDoLote(q, l)));
        if (!alvo || !chaves.length) return res.status(400).json({ error: "Diga o mapa, a quadra e o lote." });
        const existe = new Set((alvo.data.mapaPontos as any[]).map((p) => chaveDoLote(p.quadra, p.lote)));
        const fora = chaves.filter((k) => !existe.has(k));
        if (fora.length) return res.status(400).json({ error: `Não existe nesse mapa: ${fora.map((k) => `quadra ${k.split("-")[0]} lote ${k.split("-")[1]}`).join(", ")}.` });
        antes ??= msg.resultado;
        const { error } = await supabase.from("mon_mensagens")
          .update({ resultado: { ...(msg.resultado as any), tipo: "venda", confianca: "alta", chave: chaves[0], lotes: chaves, empreendimento: nomeDaMarcacao(alvo, linhas, chaves.map((k) => ({ quadra: k.split("-")[0], lote: k.split("-")[1] }))), origem: "manual" } })
          .eq("user_id", dono).eq("id", linhaMsg);
        if (error) return res.status(502).json({ error: "Não consegui salvar." });
        await sincronizarMensagemMon(linhaMsg);
      } else if (r === null && antes) {
        await supabase.from("mon_mensagens").update({ resultado: antes }).eq("user_id", dono).eq("id", linhaMsg);
        await sincronizarMensagemMon(linhaMsg);
        await supabase.from("mon_marcacoes").update({ estado: "corrigida", updated_at: new Date().toISOString() }).eq("user_id", dono).eq("mensagem_id", linhaMsg);
      }
      linhasMarcarCache = null;
    }
    for (const [i, id] of ids.entries()) {
      if (r === null) delete atuais[id];
      else atuais[id] = {
        r, por: u.id, em: new Date().toISOString(), titulo: texto(req.body?.titulo, 160), mapa: texto(req.body?.mapa, 80), rotulo: texto(req.body?.rotulo, 80), lote: ids[0],
        ...(i === 0 && antes ? { antes } : {}),
      };
    }
    const ok = await gravarChaveConfigCompartilhada(CHAVE_DECISOES, atuais);
    if (!ok) return res.status(502).json({ error: "Não consegui salvar. Tente de novo." });
    // Lote reservado: a bolinha guarda o novo dono, porque é ela que o
    // link do cliente lê (31/12/2026).
    if (r !== null && typeof req.body?.dono === "string") {
      const salvo = await donoNaBolinha(supabase, ids.filter((x) => x.startsWith("dono:")), texto(req.body.dono, 80), String((u as any).email || u.id)).catch(() => false);
      if (!salvo) return res.status(502).json({ error: "Não consegui salvar de quem é a reserva. Tente de novo." });
    }
    return res.json({ ok: true });
  });

  router.post("/monitoramento/central/config", async (req: any, res: any) => {
    const b = req.body || {};
    // Ordem dos blocos do Painel (29/12/2026): é DE CADA usuário —
    // qualquer usuário logado salva a PRÓPRIA ordem (gravada no
    // mapa por usuário), sem tocar na dos outros. As demais
    // configurações desta rota seguem só do admin, abaixo.
    if (b.ordemBlocos !== undefined) {
      const u = exigirUsuario(req, res);
      if (!u) return;
      const cfg = await lerConfigCompartilhada().catch(() => null);
      const mapa: Record<string, string[]> = { ...((cfg?.[CHAVE_ORDEM_BLOCOS] as Record<string, string[]> | undefined) || {}) };
      mapa[u.id] = normalizarOrdemBlocos(b.ordemBlocos);
      const gravou = await gravarChaveConfigCompartilhada(CHAVE_ORDEM_BLOCOS, mapa);
      const soOrdem = !b.ajustes && !b.corretores && b.prazoHoras === undefined && b.avisoMin === undefined;
      if (!gravou) return res.status(502).json({ error: "Não consegui salvar. Tente de novo." });
      if (soOrdem) return res.json({ ok: true });
    }
    if (!exigirAdmin(req, res)) return;
    let ok = true;
    if (b.ajustes) {
      const valor = normalizarAjustes(b.ajustes);
      // A tela manda o id do mapa; fica gravado o nome que as marcações usam.
      const supabase = clienteServicoSupabase();
      const linhas = supabase ? await linhasComPontos(supabase).catch(() => []) : [];
      for (const g of Object.values(valor.grupos)) {
        g.emps = [...new Set(g.emps.map((e) => { const l = linhas.find((x) => x.id === e); return l ? nomeDaMarcacao(l, linhas) : e; }))];
      }
      ok = (await gravarChaveConfigCompartilhada(CHAVE_AJUSTES_MONITOR, valor)) && ok;
      ajustesCache = { valor, expira: Date.now() + 30_000 };
      empGrupoCache.clear();
    }
    if (b.corretores) ok = (await gravarChaveConfigCompartilhada(CHAVE_CORRETORES, normalizarCorretores(b.corretores))) && ok;
    if (b.prazoHoras !== undefined || b.avisoMin !== undefined) {
      const atual = await lerPainelEstado(true);
      ok = (await salvarPainelEstado(normalizarPainelEstado({
        ...atual,
        config: { prazoReservaHoras: b.prazoHoras ?? atual.config.prazoReservaHoras, avisoReservaMin: b.avisoMin ?? atual.config.avisoReservaMin },
      }))) && ok;
    }
    return ok ? res.json({ ok: true }) : res.status(502).json({ error: "Não consegui salvar. Tente de novo." });
  });

  router.get("/monitoramento/painel", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    // Abrir a tela também põe a casa em dia (reserva vencida, PDF novo).
    await tarefasDoMonitoramento(
      await prazoReservaHorasDoPainel().catch(() => undefined)
    );
    const agora = new Date();
    const deQ = typeof req.query?.de === "string" ? new Date(req.query.de) : null;
    const ateQ = typeof req.query?.ate === "string" ? new Date(req.query.ate) : null;
    const de = deQ && !Number.isNaN(deQ.getTime())
      ? deQ
      : new Date(agora.getTime() - 30 * 86400_000);
    const ate = ateQ && !Number.isNaN(ateQ.getTime()) ? ateQ : agora;
    const [selecao, estado, euRow] = await Promise.all([
      lerSelecaoGrupos().catch(() => null),
      lerPainelEstado(),
      localUsersService.findById(u.id).catch(() => null),
    ]);
    const vinculoDe = (jid: string) => selecao?.vinculos?.[jid] || "";
    const marcacoes: any[] = [];
    let fonte: "banco" | "memoria" = "memoria";
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    let linhas: any[] | null = null;
    if (supabase && dono) {
      const { data, error } = await supabase
        .from("mon_mensagens")
        .select(
          "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado"
        )
        .eq("user_id", dono)
        .gte("recebida_em", de.toISOString())
        .lte("recebida_em", ate.toISOString())
        .order("recebida_em", { ascending: true })
        .limit(3000);
      if (!error && Array.isArray(data)) linhas = data;
    }
    if (linhas) {
      fonte = "banco";
      for (const r of linhas) {
        const resultado: any = r.resultado || {};
        const vinculo = vinculoDe(r.grupo_jid);
        if (resultado.tipo === "venda" || resultado.tipo === "marcacao") {
          const chave = typeof resultado.chave === "string" ? resultado.chave : "";
          // EXPANSÃO POR LOTE (reconciliação 23/12/2026): o
          // resultado guarda só o PRIMEIRO lote da mensagem, mas
          // a mensagem pode marcar vários ("Lote 56, 55, 54,
          // 53"). O payload ganha UMA marcação por lote (a
          // primeira com o id da mensagem; as demais com
          // "id:chave", a convenção do motor) — é por lote que o
          // Painel conta classificação, grupos, listas e
          // reservas; contar por mensagem escondia lote e gente.
          const itens = expandirItensDaMarcacao(
            r.texto_original || "",
            chave,
            resultado.lotes
          );
          const itensFinais =
            itens.length > 0
              ? itens
              : [
                  {
                    quadra: chave.indexOf("-") > 0 ? chave.slice(0, chave.indexOf("-")) : "",
                    lote: chave.indexOf("-") > 0 ? chave.slice(chave.indexOf("-") + 1) : "",
                    chave,
                  },
                ];
          const empNome =
            typeof resultado.empreendimento === "string" && resultado.empreendimento
              ? resultado.empreendimento
              : vinculo && vinculo !== VINCULO_MULTI
                ? vinculo
                : "";
          for (const [idxItem, item] of itensFinais.entries()) {
            // TRADUÇÃO DE CHAVE (auditoria 24/12/2026): marcação
            // do Paes anterior à renumeração traz a numeração
            // ANTIGA do sistema; o cadastro vive na IMPRESSA.
            // O payload sai traduzido pra todo cruzamento com o
            // cadastro ler o lote certo. O ID fica com a chave
            // ORIGINAL — é a convenção determinística da
            // derivação (mon_marcacoes) e do motor.
            const trad = traduzirChavePaes(
              empNome,
              item.quadra,
              item.lote,
              r.recebida_em
            );
            marcacoes.push({
              id: idxItem === 0 ? r.id : `${r.id}:${item.chave}`,
              grupoJid: r.grupo_jid,
              mensagemId: r.mensagem_id,
              corretorNome: r.remetente_nome || "—",
              ...(r.remetente_jid ? { corretorJid: r.remetente_jid } : {}),
              texto: r.texto_original || "",
              dataHora: r.recebida_em,
              tipo: resultado.tipo,
              chave: trad.chave,
              quadra: trad.quadra,
              lote: trad.lote,
              empreendimento: empNome,
              confianca:
                typeof resultado.confianca === "string" ? resultado.confianca : "media",
              origem: typeof resultado.origem === "string" ? resultado.origem : "grupo",
            });
          }
        }
        // Marcação estruturada da etiqueta nova (origem "etiqueta").
        const etq = resultado.etiqueta;
        if (etq && Array.isArray(etq.itens)) {
          for (const item of etq.itens) {
            const q = String(item?.quadra ?? "");
            const l = String(item?.lote ?? "");
            if (!q || !l) continue;
            // Mesma tradução de chave do bloco de cima (o id
            // fica com a quadra/lote originais da etiqueta).
            const tradEtq = traduzirChavePaes(
              typeof etq.empreendimento === "string" ? etq.empreendimento : "",
              q,
              l,
              r.recebida_em
            );
            marcacoes.push({
              id: `${r.id}:etq:${q}-${l}`,
              grupoJid: r.grupo_jid,
              mensagemId: r.mensagem_id,
              corretorNome: r.remetente_nome || "—",
              ...(r.remetente_jid ? { corretorJid: r.remetente_jid } : {}),
              texto: r.texto_original || "",
              dataHora: r.recebida_em,
              tipo: "marcacao",
              chave: tradEtq.chave,
              quadra: tradEtq.quadra,
              lote: tradEtq.lote,
              empreendimento:
                typeof etq.empreendimento === "string" ? etq.empreendimento : "",
              confianca: "alta",
              origem: "etiqueta",
            });
          }
        }
      }
    } else {
      // Sem banco (testes/dev): roda o motor sobre o histórico em
      // memória desta sessão — o mesmo caminho da área de Revisão.
      for (const [jid, grupo] of gruposEstado.entries()) {
        const proc = processarMensagens(
          grupo.mensagens,
          await configMotorDoPainel(),
          contextoDoGrupo(
            selecao,
            jid,
            await nomesConhecidosMapas(selecao),
            await empreendimentosDoGrupo(jid),
            await lerLotesPorEmpreendimentoCadastro().catch(
              () => lotesCadastroMemoria
            )
          )
        );
        for (const m of proc.marcacoes) {
          const dh = m.dataHora instanceof Date ? m.dataHora : new Date(m.dataHora as any);
          if (dh < de || dh > ate) continue;
          marcacoes.push({
            id: `${jid}:${m.mensagemId}:${m.chave}`,
            grupoJid: jid,
            mensagemId: m.mensagemId,
            corretorNome: m.corretorNome,
            ...(m.corretorJid ? { corretorJid: m.corretorJid } : {}),
            texto: m.textoOriginal,
            dataHora: dh.toISOString(),
            tipo: m.tipo,
            chave: m.chave,
            quadra: m.quadra,
            lote: m.lote,
            empreendimento: m.empreendimento || "",
            confianca: m.confianca,
            origem: m.quadraDeduzida ? "quadra_deduzida" : "grupo",
          });
        }
      }
      marcacoes.sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)));
    }
    // ESTADO DO CICLO POR MARCAÇÃO (auditoria 24/12/2026): a
    // Classificação do Painel conta o "aguardando mapa" a partir
    // do estado gravado em mon_marcacoes — a linha nasce
    // aguardando_confirmacao e a leitura de mapas do servidor
    // transiciona (confirmada/em_negociacao/liberada). O join é
    // pelo id determinístico da derivação (o da mensagem pro
    // primeiro lote; "id:chave" pros demais, com a chave
    // ORIGINAL, pré-tradução). Sem linha (backfill antigo só tem
    // a do primeiro lote), a marcação vai sem estadoCiclo e o
    // cliente conta pelo status do lote, como antes.
    if (fonte === "banco" && supabase && dono && marcacoes.length > 0) {
      const { data } = await supabase
        .from("mon_marcacoes")
        .select("id, estado")
        .eq("user_id", dono)
        .gte("ocorrida_em", de.toISOString())
        .lte("ocorrida_em", ate.toISOString())
        .limit(3000);
      if (Array.isArray(data)) {
        const estadoPorId = new Map<string, string>(
          (data as any[]).map((l) => [String(l.id), String(l.estado || "")])
        );
        for (const m of marcacoes) {
          const est = estadoPorId.get(String(m.id));
          if (est) m.estadoCiclo = est;
        }
      }
    }
    // Nomes dos grupos — ordem da rodada 23/12/2026 (acréscimo do
    // Painel: as linhas vinham todas como "Grupo" seco porque o
    // nome só era buscado nas marcações): cache de grupos do
    // servidor → mon_grupos.nome → Evolution ao vivo (best-effort,
    // só quando falta nome) → rótulo "Grupo sem nome · final
    // XXXX". NUNCA o "Grupo" seco repetido.
    const cacheWa = await lerCacheGruposWa().catch(() => null);
    const fotosCache = new Map<string, string>();
    const nomes = new Map<string, string>();
    for (const g of cacheWa?.grupos || []) {
      if (g?.jid && g?.nome) nomes.set(g.jid, g.nome);
      if (g?.jid && typeof g?.fotoUrl === "string" && g.fotoUrl)
        fotosCache.set(g.jid, g.fotoUrl);
    }
    if (supabase && dono) {
      const { data } = await supabase
        .from("mon_grupos")
        .select("grupo_jid, nome")
        .eq("user_id", dono);
      for (const g of data || []) {
        if (g?.grupo_jid && g?.nome && !nomes.has(g.grupo_jid))
          nomes.set(g.grupo_jid, g.nome);
      }
    }
    // Grupos da seção "Empreendimentos e grupos": os
    // SELECIONADOS da seleção salva (palavra dele: "Era para
    // mostrar aqui os selecionados mesmo"); sem seleção salva,
    // os aceitos da aba WhatsApp (vínculo "" = MULTI no cliente).
    const jidsSelecao = selecao?.configurada
      ? selecao.jids && selecao.jids.size > 0
        ? [...selecao.jids]
        : Object.keys(selecao.vinculos || {})
      : [];
    let paresSel: Array<[string, string]> = jidsSelecao.map(
      (jid): [string, string] => [jid, selecao?.vinculos?.[jid] || ""]
    );
    if (paresSel.length === 0) {
      const aceites = await lerAceitesWhatsapp().catch(() => null);
      paresSel = (aceites?.grupos || []).map(
        (jid: string): [string, string] => [jid, ""]
      );
    }
    const faltaNome =
      paresSel.some(([jid]) => !nomes.has(jid)) ||
      marcacoes.some((m) => !nomes.has(m.grupoJid));
    if (faltaNome) {
      const infos = await infosDaInstancia().catch(
        () => new Map<string, { nome: string }>()
      );
      for (const [jid, info] of infos) {
        if (info?.nome && !nomes.has(jid)) nomes.set(jid, info.nome);
      }
    }
    for (const m of marcacoes) {
      m.grupoNome = nomes.get(m.grupoJid) || rotuloGrupoSemNome(m.grupoJid);
    }
    const gruposSelecionados = paresSel.map(([jid, vinculo]) => ({
      jid,
      vinculo,
      nome: nomes.get(jid) || rotuloGrupoSemNome(jid),
      ...(fotosCache.get(jid) ? { fotoUrl: fotosCache.get(jid) } : {}),
    }));
    // Ciclo da reserva (23/12/2026): quando chegou a versão de mapa
    // vigente de cada empreendimento — o Painel cruza esse carimbo com
    // a validade de cada reserva para decidir "em negociação" ×
    // "liberada". Sem banco, fica vazio (nenhum mapa posterior conta).
    let mapasVigentes: Record<string, string> = {};
    if (supabase && dono) {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("recebida_em, documento")
        .eq("user_id", dono)
        .eq("tipo_midia", "documento")
        .order("recebida_em", { ascending: false })
        .limit(300);
      if (Array.isArray(data)) {
        mapasVigentes = ultimoMapaPorEmpreendimento(data as any);
      }
    }
    // Alertas gravados (rodada 23/12/2026): os PENDENTES de
    // mon_alertas — a classificação agora ESCREVE nas tabelas, e
    // a seção de alertas do Painel lê daqui (revisão e
    // duplicidade/divergência registradas pelo motor), em vez de
    // depender só do que a sessão em memória enxerga. Sem banco,
    // lista vazia (o comportamento antigo segue pelas derivações
    // em memória do cliente).
    let alertasBanco: any[] = [];
    if (supabase && dono) {
      const { data } = await supabase
        .from("mon_alertas")
        .select(
          "id, tipo, empreendimento_id, quadra, lote, chave, resumo, evidencias, estado, created_at"
        )
        .eq("user_id", dono)
        .eq("estado", "pendente")
        .order("created_at", { ascending: false })
        .limit(200);
      if (Array.isArray(data)) {
        alertasBanco = (data as any[]).map((a) => ({
          id: a.id,
          tipo: a.tipo,
          empreendimento: a.empreendimento_id || "",
          quadra: a.quadra || "",
          lote: a.lote || "",
          chave: a.chave || "",
          resumo: a.resumo || "",
          evidencias: a.evidencias || {},
          criadoEm: a.created_at,
        }));
      }
    }
    return res.json({
      ok: true,
      fonte,
      marcacoes,
      alertas: alertasBanco,
      estado,
      gruposSelecionados,
      ultimoMapaPorEmpreendimento: mapasVigentes,
      selecao: {
        configurada: !!selecao?.configurada,
        vinculos: selecao?.vinculos || {},
      },
      eu: {
        id: u.id,
        nome: euRow?.profile?.nome || u.email || "Você",
        isAdmin: !!u.isAdmin,
      },
      geradoEm: new Date().toISOString(),
    });
  });

  // ── POST /monitoramento/painel/estado (só admin) ──────────────
  router.post("/monitoramento/painel/estado", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const atual = await lerPainelEstado(true);
    const corpo: any = req.body || {};
    const candidato: any = { ...atual };
    for (const chave of [
      "duplicidades",
      "reservas",
      "liberados",
      "config",
      "alertaCorretor",
      "alertados",
    ] as const) {
      if (corpo[chave] !== undefined) candidato[chave] = corpo[chave];
    }
    const novo = normalizarPainelEstado(candidato);
    const persistido = await salvarPainelEstado(novo);
    return res.json({
      ok: true,
      persistido,
      estado: novo,
      mensagem: persistido
        ? "Estado do painel salvo."
        : "Estado aplicado neste servidor, mas NÃO foi salvo no banco (persistência indisponível).",
    });
  });

  // ── POST /monitoramento/alertar-corretor (só admin) ───────────
  router.post("/monitoramento/alertar-corretor", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const corretorNome = String(req.body?.corretorNome || "").trim();
    const texto = String(req.body?.texto || "").trim();
    if (!corretorNome || !texto) {
      return res.status(400).json({ error: "Envie { corretorNome, texto }." });
    }
    const estado = await lerPainelEstado();
    if (estado.alertaCorretor[normalizarTexto(corretorNome)] !== true) {
      return res.json({
        ok: true,
        enviado: false,
        motivo: "alerta_desligado",
        mensagem: `O Alerta do corretor está desligado para ${corretorNome}.`,
      });
    }
    // O número sai das mensagens que o próprio corretor mandou nos
    // grupos (remetente_jid gravado) — nada de número inventado.
    let jid: string | null = null;
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (supabase && dono) {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("remetente_nome, remetente_jid")
        .eq("user_id", dono)
        .not("remetente_jid", "is", null)
        .order("recebida_em", { ascending: false })
        .limit(800);
      const alvo = normalizarTexto(corretorNome);
      const achou = (data || []).find(
        (r: any) =>
          r?.remetente_jid &&
          normalizarTexto(r.remetente_nome || "") === alvo
      );
      if (achou) jid = achou.remetente_jid;
    }
    if (!jid) {
      const alvo = normalizarTexto(corretorNome);
      for (const grupo of gruposEstado.values()) {
        for (let i = grupo.mensagens.length - 1; i >= 0 && !jid; i--) {
          const m = grupo.mensagens[i];
          if (m.remetenteJid && normalizarTexto(m.remetenteNome || "") === alvo) {
            jid = m.remetenteJid;
          }
        }
        if (jid) break;
      }
    }
    if (!jid) {
      return res.json({
        ok: true,
        enviado: false,
        motivo: "sem_numero",
        mensagem: `Não achei o número de ${corretorNome} nas mensagens dos grupos — o aviso não foi enviado.`,
      });
    }
    const base = evolutionBase();
    if (!base) {
      return res.json({
        ok: true,
        enviado: false,
        motivo: "evolution_nao_configurada",
        mensagem: "A Evolution não está configurada no servidor — o aviso não foi enviado.",
      });
    }
    try {
      const r = await evolutionPost(
        `/message/sendText/${encodeURIComponent(base.instancia)}`,
        { number: jid, text: texto },
        15000
      );
      if (!r.ok) {
        return res.json({
          ok: true,
          enviado: false,
          motivo: "evolution_recusou",
          mensagem: `A Evolution recusou o aviso (HTTP ${r.status}).`,
        });
      }
    } catch (e: any) {
      return res.json({
        ok: true,
        enviado: false,
        motivo: "falha_evolution",
        mensagem: `Falha ao enviar o aviso: ${descreverFalhaEvolution(e)}`,
      });
    }
    return res.json({
      ok: true,
      enviado: true,
      mensagem: `Aviso enviado para ${corretorNome}.`,
    });
  });

  // ── FRENTE 4: mídia das conversas ─────────────────────────────
  const BUCKET_MIDIA = process.env.WHATSAPP_MIDIA_BUCKET || "whatsapp-midia";
  const MIDIA_TOKEN_MS = 15 * 60_000;

  function segredoMidia(): string {
    return (
      process.env.MONITORAMENTO_WEBHOOK_SECRET ||
      process.env.JWT_SECRET ||
      process.env.EVOLUTION_API_KEY ||
      ""
    );
  }

  function criarTokenMidia(uid: string, jid: string, mensagemId: string): string | null {
    const segredo = segredoMidia();
    if (!segredo) return null;
    const payload = Buffer.from(
      JSON.stringify({ u: uid, j: jid, m: mensagemId, e: Date.now() + MIDIA_TOKEN_MS })
    ).toString("base64url");
    const sig = createHmac("sha256", segredo).update(payload).digest("base64url");
    return `${payload}.${sig}`;
  }

  function validarTokenMidia(
    token: string
  ): { uid: string; jid: string; mensagemId: string } | null {
    const segredo = segredoMidia();
    if (!segredo || !token || !token.includes(".")) return null;
    const [payload, sig] = token.split(".");
    const esperado = createHmac("sha256", segredo).update(payload).digest("base64url");
    const a = Buffer.from(sig || "");
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
      const dados = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (!dados?.j || !dados?.m || typeof dados?.e !== "number") return null;
      if (dados.e < Date.now()) return null;
      return { uid: String(dados.u || ""), jid: String(dados.j), mensagemId: String(dados.m) };
    } catch {
      return null;
    }
  }

  /** As MESMAS travas da rota de mensagens da aba: grupo não
   *  aceito = 404; sem visibilidade = 403 (vale pra grupo e pra
   *  cliente, igual à leitura das mensagens). */
  async function checarAcessoMidia(
    u: UsuarioResolvidoMon,
    jid: string
  ): Promise<{ status: number; error: string } | null> {
    const aceites = await lerAceitesWhatsapp().catch(() => aceitesMemoria);
    if (jid.endsWith("@g.us") && !aceites.grupos.includes(jid)) {
      return {
        status: 404,
        error:
          "Este grupo não está aceito na aba WhatsApp. Quem aceita é o administrador, em Configurações → Usuários.",
      };
    }
    if (!podeVerConversaAba(u, aceites, jid)) {
      return {
        status: 403,
        error: "Esta conversa não foi liberada pra você pelo administrador.",
      };
    }
    return null;
  }

  async function buscarLinhaMensagem(jid: string, mensagemId: string): Promise<any | null> {
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) return null;
    const { data } = await supabase
      .from("mon_mensagens")
      .select("id, tipo_midia, texto_original, resultado, documento")
      .eq("user_id", dono)
      .eq("id", `${jid}:${mensagemId}`)
      .maybeSingle();
    return data || null;
  }

  function caminhoCacheMidia(jid: string, mensagemId: string): string {
    return `${jid.replace(/[^0-9A-Za-z]+/g, "_")}/${mensagemId.replace(/[^0-9A-Za-z_-]+/g, "_")}`;
  }

  /** Guarda os bytes de um DOCUMENTO recém-chegado, NA HORA, no
   *  cache privado de mídia (bucket whatsapp-midia, no caminho
   *  que obterBytesMidia lê). É pros fluxos que NÃO passam pela
   *  fila de PDFs do Monitoramento — conversa de cliente (1:1) e
   *  grupo aceito só na aba WhatsApp: antes, esses documentos só
   *  existiam "sob demanda" na Evolution, e com a sessão caída a
   *  miniatura e o visualizador abriam em branco. Best-effort,
   *  nunca lança: falhou, a mensagem segue registrada e a leitura
   *  cai na mensagem honesta de "chega quando reconectar". */
  async function guardarBytesDocumentoChegada(
    m: MensagemEvolution
  ): Promise<boolean> {
    if (m.tipoMidia !== "documento" || !m.documentoBruto) return false;
    const supabase = clienteServicoSupabase();
    const base = evolutionBase();
    if (!supabase || !base) return false;
    try {
      const bruto = m.documentoBruto;
      const r = await evolutionPost(
        `/chat/getBase64FromMediaMessage/${encodeURIComponent(base.instancia)}`,
        { message: { key: bruto.key, message: bruto.message } },
        EVOLUTION_TIMEOUT_PDF_MS
      );
      let b64: string | undefined =
        typeof r.json?.base64 === "string"
          ? r.json.base64
          : typeof r.json?.data === "string"
            ? r.json.data
            : undefined;
      if (!r.ok || !b64) return false;
      let contentType: string =
        typeof r.json?.mimetype === "string" && r.json.mimetype
          ? r.json.mimetype
          : bruto.mimeType || "application/octet-stream";
      const prefixo = /^data:([^;,]+)[^,]*;base64,/i.exec(b64);
      if (prefixo) {
        contentType = contentType || prefixo[1];
        b64 = b64.slice(prefixo[0].length);
      }
      const buffer = Buffer.from(
        b64.replace(/^data:[^;]+;base64,/, ""),
        "base64"
      );
      if (buffer.length === 0) return false;
      const { error } = await supabase.storage
        .from(BUCKET_MIDIA)
        .upload(caminhoCacheMidia(m.grupoJid, m.mensagemId), buffer, {
          contentType,
          upsert: true,
        });
      return !error;
    } catch {
      return false;
    }
  }

  /** Resolve os bytes da mídia: (1) arquivo já guardado na fila de
   *  PDFs do Monitoramento; (2) cache no bucket privado; (3) baixa
   *  da Evolution pelo ID (receita do CRM) e guarda no cache. */
  async function obterBytesMidia(
    jid: string,
    mensagemId: string
  ): Promise<{ buffer: Buffer; contentType: string; nomeArquivo?: string } | null> {
    const linha = await buscarLinhaMensagem(jid, mensagemId).catch(() => null);
    const supabase = clienteServicoSupabase();
    if (linha?.documento?.arquivoSalvo && linha.documento.storagePath && supabase) {
      try {
        const { data, error } = await supabase.storage
          .from(linha.documento.bucket || BUCKET_PDFS_PADRAO)
          .download(linha.documento.storagePath);
        if (!error && data) {
          return {
            buffer: Buffer.from(await data.arrayBuffer()),
            contentType:
              linha.documento.mimeType || data.type || "application/octet-stream",
            ...(linha.documento.nomeArquivo
              ? { nomeArquivo: linha.documento.nomeArquivo }
              : {}),
          };
        }
      } catch {
        /* cai pras próximas fontes */
      }
    }
    const caminho = caminhoCacheMidia(jid, mensagemId);
    if (supabase) {
      try {
        const { data, error } = await supabase.storage.from(BUCKET_MIDIA).download(caminho);
        if (!error && data && data.size > 0) {
          return {
            buffer: Buffer.from(await data.arrayBuffer()),
            contentType: data.type || "application/octet-stream",
            ...(linha?.documento?.nomeArquivo
              ? { nomeArquivo: linha.documento.nomeArquivo }
              : {}),
          };
        }
      } catch {
        /* cache frio: baixa da Evolution */
      }
    }
    const base = evolutionBase();
    if (!base) return null;
    const buscar = () =>
      evolutionPost(
        `/chat/getBase64FromMediaMessage/${encodeURIComponent(base.instancia)}`,
        { message: { key: { id: mensagemId } }, convertToMp4: false },
        45000
      );
    let r = await buscar();
    if (!r.ok) {
      // A Evolution pode ainda não ter gravado a mensagem que acabou
      // de chegar (o CRM espera e tenta de novo — mesma tolerância).
      await new Promise((resolve) => setTimeout(resolve, 1200));
      r = await buscar();
    }
    if (!r.ok) return null;
    let b64: string | undefined =
      typeof r.json?.base64 === "string"
        ? r.json.base64
        : typeof r.json?.data === "string"
          ? r.json.data
          : undefined;
    if (!b64) return null;
    let contentType: string =
      typeof r.json?.mimetype === "string" && r.json.mimetype ? r.json.mimetype : "";
    const prefixo = /^data:([^;,]+)[^,]*;base64,/i.exec(b64);
    if (prefixo) {
      contentType = contentType || prefixo[1];
      b64 = b64.slice(prefixo[0].length);
    }
    const buffer = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buffer.length === 0) return null;
    if (!contentType) contentType = "application/octet-stream";
    // PDF de mapa fica só no WhatsApp: não vai para o cache (01/01/2027).
    if (supabase && !linha?.documento?.noWhatsapp) {
      try {
        await supabase.storage.from(BUCKET_MIDIA).upload(caminho, buffer, {
          contentType,
          upsert: true,
        });
      } catch {
        /* cache é melhor-esforço: os bytes já estão na mão */
      }
    }
    return {
      buffer,
      contentType,
      ...(linha?.documento?.nomeArquivo
        ? { nomeArquivo: linha.documento.nomeArquivo }
        : {}),
    };
  }

  // ── POST /whatsapp/midia-token ────────────────────────────────
  router.post("/whatsapp/midia-token", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    if (!jid || !mensagemId) {
      return res.status(400).json({ error: "Envie { jid, mensagemId }." });
    }
    const bloqueio = await checarAcessoMidia(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    const token = criarTokenMidia(u.id, jid, mensagemId);
    if (!token) {
      return res.status(503).json({
        error:
          "A mídia não está disponível neste servidor (segredo de assinatura não configurado).",
      });
    }
    return res.json({
      ok: true,
      url: `/api/whatsapp/midia?t=${encodeURIComponent(token)}`,
      expiraEm: new Date(Date.now() + MIDIA_TOKEN_MS).toISOString(),
    });
  });

  // ── GET /whatsapp/midia ───────────────────────────────────────
  router.get("/whatsapp/midia", async (req: any, res: any) => {
    const token = typeof req.query?.t === "string" ? req.query.t : "";
    const dados = validarTokenMidia(token);
    if (!dados) {
      return res.status(401).json({
        error: "Link de mídia inválido ou vencido — abra a conversa de novo.",
      });
    }
    const midia = await obterBytesMidia(dados.jid, dados.mensagemId).catch(() => null);
    if (!midia) {
      // Mensagem honesta por causa (23/12/2026): sem cópia guardada
      // e com o WhatsApp desconectado, o conteúdo NÃO tem como
      // chegar agora — a tela mostra este texto em vez de abrir em
      // branco. Conectado e mesmo assim sem bytes: aí sim pode ter
      // expirado no WhatsApp.
      const conexao = await estadoConexaoEvolution().catch(() => null);
      if (!conexao || !conexao.conectado) {
        return res.status(404).json({
          error:
            "O conteúdo deste arquivo ainda não foi guardado no sistema — ele chega quando o WhatsApp reconectar.",
        });
      }
      return res.status(404).json({
        error: "Mídia não encontrada (pode ter expirado no WhatsApp).",
      });
    }
    const total = midia.buffer.length;
    const baixar = req.query?.baixar === "1";
    const nomeDownload = (midia.nomeArquivo || `arquivo-${dados.mensagemId}`).replace(
      /["\r\n]+/g,
      "_"
    );
    res.setHeader("Content-Type", midia.contentType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader(
      "Content-Disposition",
      `${baixar ? "attachment" : "inline"}; filename="${nomeDownload}"`
    );
    // Range: <audio>/<video> e o visualizador de PDF pedem por
    // partes — sem 206 o Safari nem toca o áudio (receita do CRM).
    const pedido = /^bytes=(\d*)-(\d*)$/.exec(
      String(req.headers?.range || "").trim()
    );
    if (pedido && (pedido[1] !== "" || pedido[2] !== "")) {
      let inicio: number;
      let fim: number;
      if (pedido[1] === "") {
        inicio = Math.max(0, total - Number(pedido[2]));
        fim = total - 1;
      } else {
        inicio = Number(pedido[1]);
        fim = pedido[2] === "" ? total - 1 : Math.min(Number(pedido[2]), total - 1);
      }
      if (inicio >= total || inicio > fim) {
        res.setHeader("Content-Range", `bytes */${total}`);
        return res.status(416).end();
      }
      res.setHeader("Content-Range", `bytes ${inicio}-${fim}/${total}`);
      res.setHeader("Content-Length", String(fim - inicio + 1));
      return res.status(206).send(midia.buffer.subarray(inicio, fim + 1));
    }
    res.setHeader("Content-Length", String(total));
    return res.status(200).send(midia.buffer);
  });

  // ── Transcrição de áudio (Groq) ───────────────────────────────
  class ErroTranscricaoMon extends Error {
    status: number;
    constructor(status: number, mensagem: string) {
      super(mensagem);
      this.status = status;
    }
  }

  function formatoAudioMon(contentType: string): { ext: string; mime: string } {
    const ct = (contentType || "").toLowerCase();
    if (ct.includes("ogg")) return { ext: "ogg", mime: "audio/ogg" };
    if (ct.includes("mpeg") || ct.includes("mp3")) return { ext: "mp3", mime: "audio/mpeg" };
    if (ct.includes("mp4") || ct.includes("m4a")) return { ext: "mp4", mime: "audio/mp4" };
    if (ct.includes("webm")) return { ext: "webm", mime: "audio/webm" };
    if (ct.includes("wav")) return { ext: "wav", mime: "audio/wav" };
    if (ct.includes("flac")) return { ext: "flac", mime: "audio/flac" };
    // Áudio de voz do WhatsApp é OGG/Opus.
    return { ext: "ogg", mime: "audio/ogg" };
  }

  /** A MESMA receita da Nova Venda (api/index.ts): Groq
   *  whisper-large-v3-turbo, idioma fixo "pt", verbose_json pra
   *  detectar "sem fala" pelos segmentos, e a segunda tentativa
   *  mp4→m4a quando a Groq recusa o formato (áudio do iPhone). */
  async function transcreverAudioGroqMon(
    buffer: Buffer,
    contentType: string
  ): Promise<string> {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new ErroTranscricaoMon(
        503,
        "A transcrição não está configurada neste servidor (GROQ_API_KEY)."
      );
    }
    if (buffer.length > 25 * 1024 * 1024) {
      throw new ErroTranscricaoMon(413, "Áudio muito grande pra transcrever (limite de 25 MB).");
    }
    const url =
      process.env.GROQ_API_URL ||
      "https://api.groq.com/openai/v1/audio/transcriptions";
    const tentar = async (ext: string, mime: string) => {
      const form = new FormData();
      form.append(
        "file",
        new Blob([new Uint8Array(buffer)], { type: mime }),
        `audio.${ext}`
      );
      form.append("model", "whisper-large-v3-turbo");
      form.append("language", "pt");
      form.append("response_format", "verbose_json");
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 60000);
      try {
        return await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };
    const { ext, mime } = formatoAudioMon(contentType);
    let resp: Response;
    try {
      resp = await tentar(ext, mime);
    } catch (e: any) {
      throw new ErroTranscricaoMon(
        502,
        `Não foi possível falar com o serviço de transcrição: ${String(e?.message || e)}`
      );
    }
    if (resp.status === 422 && ext === "mp4") {
      // Áudio do iPhone: a Groq às vezes recusa o .mp4 e aceita o
      // mesmo conteúdo como .m4a — segunda (e última) tentativa.
      try {
        resp = await tentar("m4a", "audio/mp4");
      } catch {
        /* mantém a resposta original */
      }
    }
    if (!resp.ok) {
      const corpo = await resp.text().catch(() => "");
      if (resp.status === 401) {
        throw new ErroTranscricaoMon(502, "Chave GROQ_API_KEY inválida. Verifique a chave criada no console da Groq.");
      }
      if (resp.status === 413) {
        throw new ErroTranscricaoMon(413, "Áudio muito grande pra transcrever (limite de 25 MB).");
      }
      if (resp.status === 422) {
        throw new ErroTranscricaoMon(422, "Formato de áudio não suportado para transcrição.");
      }
      if (resp.status >= 500) {
        throw new ErroTranscricaoMon(502, "O serviço de transcrição da Groq está instável. Tente novamente em instantes.");
      }
      throw new ErroTranscricaoMon(
        502,
        `O serviço de transcrição recusou esse áudio (HTTP ${resp.status}). ${corpo.slice(0, 120)}`.trim()
      );
    }
    let json: any = null;
    try {
      json = await resp.json();
    } catch {
      throw new ErroTranscricaoMon(502, "Resposta inválida do serviço de transcrição.");
    }
    const texto = typeof json?.text === "string" ? json.text.trim() : "";
    const segmentos: any[] = Array.isArray(json?.segments) ? json.segments : [];
    const semFala =
      segmentos.length > 0 &&
      segmentos.every((s) => Number(s?.no_speech_prob ?? 0) > 0.9);
    if (!texto || semFala) {
      throw new ErroTranscricaoMon(422, "Não identifiquei fala neste áudio.");
    }
    return texto;
  }

  /** Passa um áudio para texto e grava junto da mensagem: abrir de
   *  novo NÃO retranscreve. Serve a conversa e a Transmissão. */
  async function transcreverMensagem(
    jid: string,
    mensagemId: string
  ): Promise<{ texto: string; gravada: boolean }> {
    const linha = await buscarLinhaMensagem(jid, mensagemId).catch(() => null);
    const jaTem =
      typeof linha?.resultado?.transcricao?.texto === "string"
        ? linha.resultado.transcricao.texto
        : "";
    if (jaTem) return { texto: jaTem, gravada: true };
    if (linha && linha.tipo_midia && linha.tipo_midia !== "audio") {
      throw new ErroTranscricaoMon(400, "Esta mensagem não é um áudio.");
    }
    const midia = await obterBytesMidia(jid, mensagemId).catch(() => null);
    if (!midia) {
      throw new ErroTranscricaoMon(
        502,
        "Não consegui baixar o áudio do WhatsApp agora — tente de novo em instantes."
      );
    }
    const texto = await transcreverAudioGroqMon(midia.buffer, midia.contentType);
    let gravada = false;
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (supabase && dono && linha) {
      const novoResultado = {
        ...((linha.resultado as Record<string, unknown>) || {}),
        transcricao: {
          texto,
          em: new Date().toISOString(),
          origem: "groq-whisper-large-v3-turbo",
        },
      };
      const { error } = await supabase
        .from("mon_mensagens")
        .update({ resultado: novoResultado })
        .eq("user_id", dono)
        .eq("id", `${jid}:${mensagemId}`);
      gravada = !error;
    }
    return { texto, gravada };
  }

  // ── POST /whatsapp/transcrever ────────────────────────────────
  router.post("/whatsapp/transcrever", async (req: any, res: any) => {
    const u = exigirUsuario(req, res);
    if (!u) return;
    const jid = typeof req.body?.jid === "string" ? req.body.jid : "";
    const mensagemId =
      typeof req.body?.mensagemId === "string" ? req.body.mensagemId : "";
    if (!jid || !mensagemId) {
      return res.status(400).json({ error: "Envie { jid, mensagemId }." });
    }
    const bloqueio = await checarAcessoMidia(u, jid);
    if (bloqueio) return res.status(bloqueio.status).json({ error: bloqueio.error });
    try {
      return res.json({ ok: true, ...(await transcreverMensagem(jid, mensagemId)) });
    } catch (e: any) {
      const status = e instanceof ErroTranscricaoMon ? e.status : 502;
      return res.status(status).json({ error: String(e?.message || e) });
    }
  });

  // ── Aba Transmissão (só administrador; não envia nada) ────────
  criarTransmissao(router, {
    exigirAdmin,
    dono: resolverUsuarioDonoMonitoramento,
    nomes: () => indiceContatos.nomes(),
    transcrever: async (jid, id) => (await transcreverMensagem(jid, id)).texto,
  });

  return router;
}
