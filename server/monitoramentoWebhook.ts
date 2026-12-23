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

import { Router } from "express";
import { timingSafeEqual } from "crypto";
import {
  processarMensagens,
  CONFIG_PADRAO,
  VINCULO_MULTI,
  type ContextoGrupoMotor,
  type MensagemEntrada,
} from "../src/monitoramento/motor.js";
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
  /** Mensagem apagada/revogada (protocolMessage REVOKE) — motor ignora. */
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
}

function extrairMensagensEvolution(body: any): MensagemEvolution[] {
  const data = body?.data;
  const itens = Array.isArray(data) ? data : data ? [data] : [];
  const saida: MensagemEvolution[] = [];
  for (const item of itens) {
    const key = item?.key ?? {};
    const remoteJid: string = key.remoteJid || "";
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
    } else if (msg.audioMessage) {
      tipoMidia = "audio";
    }
    saida.push({ ...base, texto, tipoMidia, citadaId });
  }
  return saida;
}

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

/** Sugestão inicial de seleção pelo NOME do grupo (antes da 1ª
 *  seleção salva): os dois grupos do Paes de Carvalho já vêm
 *  marcados; os demais (BASE GEO, GRUPO EXCLUSIVO...) desmarcados. */
/** Contexto do motor pra um grupo (22/12/2026): vínculo
 *  "__MULTI__" (VINCULO_MULTI) → modo multi: o empreendimento é
 *  identificado NA MENSAGEM, contra a lista de nomes conhecidos da
 *  seleção (na falta dela, os nomes usados nos vínculos dos outros
 *  grupos). Nome comum → modo único com aquele empreendimento. */
function contextoDoGrupo(
  selecao: SelecaoGrupos | null,
  jid: string
): ContextoGrupoMotor {
  const vinculo = selecao?.vinculos?.[jid];
  if (vinculo === VINCULO_MULTI) {
    let conhecidos = selecao?.empreendimentosConhecidos || [];
    if (conhecidos.length === 0 && selecao) {
      conhecidos = [
        ...new Set(
          Object.values(selecao.vinculos).filter((v) => v && v !== VINCULO_MULTI)
        ),
      ];
    }
    return { modo: "multi", empreendimentosConhecidos: conhecidos };
  }
  return { modo: "unico", empreendimento: vinculo || undefined };
}

function sugestaoSelecaoPorNome(nome: string): { selecionado: boolean; empreendimento: string } {
  const n = (nome || "").toUpperCase();
  if (n.includes("REALIZA ALENQUER")) return { selecionado: true, empreendimento: "PAES DE CARVALHO" };
  if (n.includes("AGENDA") && n.includes("CADASTRO")) return { selecionado: true, empreendimento: "PAES DE CARVALHO" };
  return { selecionado: false, empreendimento: "" };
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

interface EstadoConexao {
  configurada: boolean;
  acessivel: boolean;
  conectado: boolean;
  estado: string;
  mensagem: string;
  numero?: string;
  erro?: string;
}

async function estadoConexaoEvolution(): Promise<EstadoConexao> {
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
      return {
        configurada: true,
        acessivel: false,
        conectado: false,
        estado: "inacessivel",
        mensagem: `A Evolution respondeu HTTP ${r.status} ao consultar a instância "${base.instancia}" — confira a chave da API e se a instância existe.`,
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
    return {
      configurada: true,
      acessivel: true,
      conectado,
      estado: conectado ? "conectado" : state === "connecting" ? "conectando" : "desconectado",
      mensagem: conectado
        ? "WhatsApp do Monitoramento conectado e lendo os grupos selecionados."
        : "Evolution acessível, mas o WhatsApp ainda não está conectado — gere o QR Code para parear.",
      ...(numero ? { numero } : {}),
    };
  } catch (e: any) {
    return {
      configurada: true,
      acessivel: false,
      conectado: false,
      estado: "inacessivel",
      mensagem:
        "O servidor do Monitoramento não respondeu no endereço configurado (EVOLUTION_API_URL). Ele precisa estar acessível a partir da internet para esta tela funcionar.",
      erro: descreverFalhaEvolution(e),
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
  status: "pendente" | "processado";
  processadoEm: string | null;
  erroDownload?: string;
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

/** Baixa o PDF na Evolution, sobe pro Storage e monta os
 *  metadados da fila. Nunca lança: falha vira arquivoSalvo=false. */
async function enfileirarPdf(m: MensagemEvolution): Promise<DocumentoFila> {
  const bucket = process.env.MONITORAMENTO_PDF_BUCKET || BUCKET_PDFS_PADRAO;
  const bruto = m.documentoBruto!;
  const nomeArquivo = bruto.fileName || `documento-${m.mensagemId}.pdf`;
  const fila: DocumentoFila = {
    nomeArquivo,
    mimeType: bruto.mimeType || "application/pdf",
    bucket,
    arquivoSalvo: false,
    status: "pendente",
    processadoEm: null,
  };
  const base = evolutionBase();
  if (!base) {
    fila.erroDownload = "Evolution não configurada no servidor (EVOLUTION_API_URL/EVOLUTION_API_KEY).";
    return fila;
  }
  let buffer: Buffer;
  try {
    const r = await evolutionPost(
      `/chat/getBase64FromMediaMessage/${encodeURIComponent(base.instancia)}`,
      { message: { key: bruto.key, message: bruto.message } },
      EVOLUTION_TIMEOUT_PDF_MS
    );
    const b64: string | undefined =
      typeof r.json?.base64 === "string" ? r.json.base64 : undefined;
    if (!r.ok || !b64) {
      fila.erroDownload = `A Evolution não devolveu o arquivo (HTTP ${r.status}).`;
      return fila;
    }
    buffer = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ""), "base64");
    if (buffer.length === 0) {
      fila.erroDownload = "O arquivo baixado veio vazio.";
      return fila;
    }
  } catch (e: any) {
    fila.erroDownload = `Falha ao baixar o arquivo: ${descreverFalhaEvolution(e)}`;
    return fila;
  }
  const supabase = clienteServicoSupabase();
  if (!supabase) {
    fila.erroDownload = "Persistência não configurada (SUPABASE_SERVICE_ROLE_KEY).";
    return fila;
  }
  const nomeLimpo = nomeArquivo.replace(/[^\w.\-]+/g, "_").slice(-120) || "documento.pdf";
  const storagePath = `${m.grupoJid.replace(/[^0-9A-Za-z]+/g, "_")}/${m.mensagemId}/${nomeLimpo}`;
  try {
    const { error } = await supabase.storage.from(bucket).upload(storagePath, buffer, {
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
  return fila;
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
  for (const linha of linhas || []) {
    const d = linha?.data;
    if (!d || normalizarTexto(d.nome || "") !== alvo) continue;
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
    // 2) mapaPontos: o ponto carrega status e, quando vendido pelo
    //    sistema, clienteNome/dataVenda.
    const ponto = Array.isArray(d.mapaPontos)
      ? d.mapaPontos.find(
          (p: any) => chaveLoteComparavel(p?.quadra, p?.lote) === chaveAlvo
        )
      : null;
    const status =
      (typeof info?.status === "string" && info.status) ||
      (typeof ponto?.status === "string" && ponto.status) ||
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

// ── Router ──────────────────────────────────────────────────
export function createMonitoramentoRouter(getUser?: ResolvedorUsuarioMon) {
  const router = Router();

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
      mensagensRecebidas: totalRecebidas,
      mensagensClientesRecebidas: totalClientesRecebidas,
      mensagensIgnoradasDuplicadas: totalIgnoradasDuplicadas,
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
    res.json({ ok: true, ...estado, geradoEm: new Date().toISOString() });
  });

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
    let gruposBrutos: any[] = [];
    try {
      const r = await evolutionFetch(
        `/group/fetchAllGroups/${encodeURIComponent(base.instancia)}?getParticipants=false`
      );
      if (!r.ok) {
        return res.json({
          ok: true,
          configurada: true,
          acessivel: false,
          mensagem: `A Evolution respondeu HTTP ${r.status} ao listar os grupos — confira a chave da API e a instância.`,
          selecaoConfigurada: selecao.configurada,
          grupos: [],
          geradoEm: new Date().toISOString(),
        });
      }
      gruposBrutos = Array.isArray(r.json) ? r.json : r.json?.groups || [];
    } catch (e: any) {
      return res.json({
        ok: true,
        configurada: true,
        acessivel: false,
        mensagem:
          "O servidor do Monitoramento não respondeu no endereço configurado (EVOLUTION_API_URL) ao listar os grupos.",
        erro: descreverFalhaEvolution(e),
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
        const salvo = selecao.configurada ? selecao.jids.has(g.id) : undefined;
        const sugestao = sugestaoSelecaoPorNome(nome);
        return {
          jid: g.id,
          nome,
          participantes:
            typeof g.size === "number"
              ? g.size
              : Array.isArray(g.participants)
                ? g.participants.length
                : undefined,
          selecionado: salvo !== undefined ? salvo : sugestao.selecionado,
          empreendimento: selecao.configurada
            ? selecao.vinculos[g.id] || ""
            : sugestao.empreendimento,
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
      selecaoConfigurada: selecao.configurada,
      selecaoSugerida: !selecao.configurada,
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
      : [];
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
    const itens = (data || [])
      .filter((row: any) => row?.documento && typeof row.documento === "object")
      .map((row: any) => {
        const doc = row.documento as any;
        return {
          id: row.id as string,
          grupoJid: row.grupo_jid as string,
          grupoNome: nomesGrupos.get(row.grupo_jid) || undefined,
          empreendimento: selecao?.vinculos?.[row.grupo_jid] || undefined,
          remetenteNome: row.remetente_nome || undefined,
          remetenteNumero: row.remetente_jid
            ? String(row.remetente_jid).split("@")[0]
            : undefined,
          nomeArquivo: doc.nomeArquivo || "documento.pdf",
          recebidaEm: row.recebida_em as string,
          status: doc.status === "processado" ? "processado" : "pendente",
          processadoEm: doc.processadoEm || undefined,
          arquivoSalvo: !!doc.arquivoSalvo,
          erroDownload: doc.erroDownload || undefined,
        };
      })
      .sort((a: any, b: any) => {
        // Pendentes primeiro; dentro de cada grupo, mais novos antes.
        if (a.status !== b.status) return a.status === "pendente" ? -1 : 1;
        return a.recebidaEm < b.recebidaEm ? 1 : -1;
      });
    return res.json({
      ok: true,
      configurada: true,
      itens,
      geradoEm: new Date().toISOString(),
    });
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
      .select("id, documento")
      .eq("user_id", userId)
      .eq("id", req.params.id)
      .maybeSingle();
    if (error || !data) {
      return res.status(404).json({ error: "PDF não encontrado na fila." });
    }
    const doc: any = (data as any).documento || {};
    if (!doc.arquivoSalvo || !doc.storagePath) {
      return res.status(404).json({
        error:
          "O arquivo deste PDF não foi baixado quando a mensagem chegou" +
          (doc.erroDownload ? `: ${doc.erroDownload}` : "."),
      });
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
    const itens: any[] = [];
    const vistos = new Set<string>();
    for (const [jid, grupo] of gruposEstado.entries()) {
      if (selecao?.configurada && !selecao.jids.has(jid)) continue;
      const proc = processarMensagens(
        grupo.mensagens,
        CONFIG_PADRAO,
        contextoDoGrupo(selecao, jid)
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
    if (evento && evento !== "messages.upsert") {
      return res.json({ ok: true, ignorado: "evento_nao_monitorado", evento });
    }

    const mensagens = extrairMensagensEvolution(req.body);
    const resultados: any[] = [];
    let clientesRegistradas = 0;

    // Filtro da seleção do Rafael (aba Monitor → Grupos): com a
    // seleção salva, SÓ os grupos marcados são processados. Sem
    // seleção salva, mantém o comportamento original (todos).
    const selecao = await lerSelecaoGrupos().catch(() => null);

    for (const m of mensagens) {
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
          resultado: { tipo: "conversa_cliente" },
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
      const processamento = processarMensagens(
        grupo.mensagens,
        CONFIG_PADRAO,
        contextoDoGrupo(selecao, m.grupoJid)
      );
      const marcacao = processamento.marcacoes.find(
        (x) => x.mensagemId === m.mensagemId
      );
      const itemRevisao = processamento.revisao.find(
        (x) => x.mensagemId === m.mensagemId
      );
      // Fila de PDFs: documento PDF (de grupo já filtrado pela
      // seleção) é baixado da Evolution e guardado no Storage; os
      // metadados da fila acompanham a persistência da mensagem.
      const documentoFila = mensagemEhPdf(m) ? await enfileirarPdf(m) : undefined;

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
              ...(marcacao.empreendimento
                ? { empreendimento: marcacao.empreendimento }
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
    /** Mensagem que ESTA cita (stanzaId do WhatsApp), quando há. */
    citadaId?: string;
    /** Citação gravada nas respostas enviadas pela tela. */
    citadaInfo?: { id: string; autor?: string; texto: string };
    /** Mensagem editada depois de enviada (selo "editada"). */
    editada?: boolean;
  }

  /** Mensagens editadas nesta sessão (registros em memória não têm
   *  onde guardar a marca; no banco ela vai em resultado.editada). */
  const editadasPorMensagem = new Map<string, boolean>();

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
        "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado"
      )
      .eq("user_id", userId)
      .order("recebida_em", { ascending: false })
      .limit(800);
    if (error || !data) return null;
    return data.map(registroDeLinhaDb);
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
        });
      }
    }
    return saida.sort((a, b) => b.em.localeCompare(a.em));
  }

  /** Mensagens de UMA conversa, da mais antiga pra mais nova. */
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
          "id, grupo_jid, mensagem_id, remetente_jid, remetente_nome, texto_original, tipo_midia, recebida_em, resultado"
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
      confirmadoVendido?: boolean;
      vinculo?: string;
      citadaId?: string;
    }
  ): Promise<ResultadoEnvio> {
    const { jid, texto } = args;

    // Trava do lote já vendido: se a mensagem é SOBRE um lote, o
    // servidor confere o status no cadastro antes de enviar.
    const loteBody = args.lote;
    let loteVerificado = false;
    if (loteBody?.quadra && loteBody?.lote) {
      const vinculo = args.vinculo || "";
      const empreendimento =
        typeof loteBody.empreendimento === "string" && loteBody.empreendimento
          ? loteBody.empreendimento
          : vinculo && vinculo !== VINCULO_MULTI
            ? vinculo
            : "";
      if (empreendimento) {
        const supabase = clienteServicoSupabase();
        if (supabase) {
          const { data } = await supabase
            .from("empreendimentos")
            .select("id, data");
          const av = avaliarLoteNoCadastro(
            (data || []) as Array<{ data: any }>,
            empreendimento,
            String(loteBody.quadra),
            String(loteBody.lote)
          );
          loteVerificado = av.encontrado;
          if (
            av.encontrado &&
            av.status &&
            STATUS_LOTE_VENDIDO.has(av.status) &&
            args.confirmadoVendido !== true
          ) {
            return {
              status: 409,
              body: {
                error: "lote_ja_vendido",
                mensagem:
                  "Este lote já está vendido no cadastro. Confira o aviso e confirme para enviar mesmo assim.",
                lote: {
                  empreendimento,
                  quadra: String(loteBody.quadra),
                  lote: String(loteBody.lote),
                  status: av.status,
                  ...(av.clienteNome ? { clienteNome: av.clienteNome } : {}),
                  ...(av.dataVenda ? { dataVenda: av.dataVenda } : {}),
                },
              },
            };
          }
        }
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
    } | null = null;
    if (args.citadaId) {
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
    try {
      resposta = await evolutionPost(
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
                  message: { conversation: citadaInfo.texto },
                },
              }
            : {}),
        },
        15000
      );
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
    const grupo = estadoDoGrupo(jid);
    if (!grupo.ids.has(mensagemId)) {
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
    await persistirMensagemBruta({
      id: `${jid}:${mensagemId}`,
      grupoJid: jid,
      mensagemId,
      remetenteNome: meuNome,
      texto,
      tipoMidia: "texto",
      recebidaEm: new Date(),
      deMim: true,
      resultado: {
        tipo: "resposta_manual",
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
      },
    });
    return {
      status: 200,
      body: {
        ok: true,
        mensagemId,
        loteVerificado,
        citacaoAplicada: !!citadaInfo,
        mensagem: "Mensagem enviada ao grupo.",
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
    }
  ): Promise<void> {
    const supabase = clienteServicoSupabase();
    const userId = await resolverUsuarioDonoMonitoramento();
    if (!supabase || !userId) return;
    try {
      const { data } = await supabase
        .from("mon_mensagens")
        .select("id, resultado")
        .eq("user_id", userId)
        .eq("grupo_jid", jid)
        .eq("mensagem_id", mensagemId)
        .limit(1);
      const row = (data || [])[0] as any;
      if (!row) return;
      const upd: Record<string, unknown> = {
        resultado: { ...((row.resultado as any) || {}), ...patch.resultadoPatch },
      };
      if (typeof patch.texto === "string") upd.texto_original = patch.texto;
      if (typeof patch.tipoMidia === "string") upd.tipo_midia = patch.tipoMidia;
      await supabase.from("mon_mensagens").update(upd).eq("id", row.id);
    } catch {
      /* best-effort: a memória já reflete nesta sessão */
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
      const contexto = contextoDoGrupo(selecao, grupoJid);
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
    const digitos = jid.replace(/\D/g, "");
    return digitos.length >= 4
      ? `Cliente · final ${digitos.slice(-4)}`
      : "Cliente";
  };

  const rotuloGrupoSemNome = (jid: string) => {
    const digitos = jid.replace(/\D/g, "");
    return `Grupo sem nome · final ${digitos.slice(-4)}`;
  };

  /** Nome + nº de participantes dos grupos DA INSTÂNCIA
   *  (fetchAllGroups — o CRM usa o mesmo endpoint). Best-effort:
   *  sem Evolution configurada, devolve mapa vazio. */
  async function infosDaInstancia(): Promise<
    Map<string, { nome: string; participantes?: number }>
  > {
    const mapa = new Map<string, { nome: string; participantes?: number }>();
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
    const ultima = minhas[minhas.length - 1];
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

  interface GrupoCacheWa {
    jid: string;
    nome: string;
    fotoUrl: string | null;
    participantes?: number;
  }
  interface CacheGruposWa {
    grupos: GrupoCacheWa[];
    fotosClientes: Record<string, string | null>;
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
        const grupos: GrupoCacheWa[] = [];
        await Promise.all(
          [...infos.entries()].map(async ([jid, info]) => {
            grupos.push({
              jid,
              nome: info.nome,
              fotoUrl: await fotoDoChat(jid),
              ...(info.participantes
                ? { participantes: info.participantes }
                : {}),
            });
          })
        );
        grupos.sort((a, b) => a.nome.localeCompare(b.nome));
        const registros =
          (await lerRegistrosRecentes().catch(() => null)) ??
          registrosDaMemoria();
        const jidsClientes: string[] = [
          ...new Set<string>(
            registros
              .filter((r) => r.jid.endsWith("@s.whatsapp.net"))
              .map((r) => String(r.jid))
          ),
        ];
        const fotosClientes: Record<string, string | null> = {};
        await Promise.all(
          jidsClientes.map(async (jid) => {
            fotosClientes[jid] = await fotoDoChat(jid);
          })
        );
        definirCacheGruposWa({
          grupos,
          fotosClientes,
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
      estadoConexaoEvolution(),
    ]);
    const registros: RegistroMensagem[] =
      (await lerRegistrosRecentes().catch(() => null)) ?? registrosDaMemoria();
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
      fotoDoCliente = async (jid) => {
        const f = await fotoDoChat(jid);
        fotosClientesColetadas.set(jid, f);
        return f;
      };
    }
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
                  texto: ultima.texto,
                  tipoMidia: ultima.tipoMidia,
                  em: ultima.em,
                  deMim: ultima.deMim,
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
          const ultComNome = [...registros]
            .reverse()
            .find((r) => r.jid === jid && r.remetenteNome);
          return {
            tipo: "cliente" as const,
            jid,
            nome: ultComNome?.remetenteNome || nomeClienteSemNome(jid),
            ...(cacheWa || conexao.conectado
              ? { fotoUrl: await fotoDoCliente(jid) }
              : {}),
            possoResponder: false,
            ultima: ultima
              ? {
                  texto: ultima.texto,
                  tipoMidia: ultima.tipoMidia,
                  em: ultima.em,
                  deMim: ultima.deMim,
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
      conexao,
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
      const mensagens = registros.map((r) => ({
        id: r.mensagemId,
        autor: r.remetenteNome,
        texto: r.texto,
        tipoMidia: r.tipoMidia,
        em: r.em,
        deMim: r.deMim,
        ...(r.citadaId ? { citadaId: r.citadaId } : {}),
        ...(r.citadaInfo ? { citada: r.citadaInfo } : {}),
        ...(r.editada ? { editada: true } : {}),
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
        const ultComNome = [...registros]
          .reverse()
          .find((r) => r.remetenteNome);
        nome = ultComNome?.remetenteNome || nomeClienteSemNome(jid);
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
        possoResponder: ehGrupo ? podeResponderEm(u, responder, jid) : false,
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
    if (!jid.endsWith("@g.us")) {
      return res.status(400).json({
        error:
          "O envio é só para GRUPOS. Conversas de clientes são somente leitura nesta aba.",
      });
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
    if (!aceites.grupos.includes(jid)) {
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
      lote: req.body?.lote,
      confirmadoVendido: req.body?.confirmadoVendido === true,
      vinculo: selecao?.vinculos?.[jid] || "",
      citadaId:
        typeof req.body?.citadaId === "string" ? req.body.citadaId : undefined,
    });
    return res.status(r.status).json(r.body);
  });

  // ── Editar/apagar mensagem minha (mecanismo do CRM) ─────────
  async function checarAcaoNaConversa(
    u: UsuarioResolvidoMon,
    jid: string
  ): Promise<{ status: number; error: string } | null> {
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
    if (!jid.endsWith("@g.us")) {
      return res
        .status(400)
        .json({ error: "Editar mensagem é só em grupos, nesta aba." });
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
    if (!jid.endsWith("@g.us")) {
      return res
        .status(400)
        .json({ error: "Apagar mensagem é só em grupos, nesta aba." });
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
    await atualizarRegistroMensagem(jid, mensagemId, {
      tipoMidia: "apagada",
      resultadoPatch: { tipo: "apagada", apagadaPorId: u.id },
    });
    return res.json({ ok: true, mensagem: "Mensagem apagada para todos." });
  });

  // ── Aceites e permissões da aba (só admin) ──────────────────
  router.get("/whatsapp/permissoes", async (req: any, res: any) => {
    if (!exigirAdmin(req, res)) return;
    const [aceites, responder, usuarios, selecao] = await Promise.all([
      lerAceitesWhatsapp().catch(() => aceitesMemoria),
      lerResponder().catch(() => ({}) as Record<string, string[]>),
      localUsersService.listAll().catch(() => [] as any[]),
      lerSelecaoGrupos().catch(() => null),
    ]);
    const registros: RegistroMensagem[] =
      (await lerRegistrosRecentes().catch(() => null)) ?? registrosDaMemoria();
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
    ].map((jid) => {
      const ultComNome = [...registros]
        .reverse()
        .find((r) => r.jid === jid && r.remetenteNome);
      return { jid, nome: ultComNome?.remetenteNome || nomeClienteSemNome(jid) };
    });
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
    { jid: string; nome: string; tipo: "grupo" | "cliente" }[]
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
    const alvos: { jid: string; nome: string; tipo: "grupo" | "cliente" }[] =
      [];
    for (const jid of grupos) {
      alvos.push({
        jid,
        nome: infos.get(jid)?.nome || rotuloGrupoSemNome(jid),
        tipo: "grupo",
      });
    }
    // Clientes: os chats 1:1 que a Evolution conhece (findChats).
    try {
      const r = await evolutionPost(
        `/chat/findChats/${encodeURIComponent(base.instancia)}`,
        {},
        20000
      );
      const lista: any[] = Array.isArray(r.json)
        ? r.json
        : r.json?.chats || r.json?.records || [];
      const vistos = new Set<string>();
      for (const c of lista) {
        const jid = String(c?.remoteJid || c?.id || "");
        if (!jid.endsWith("@s.whatsapp.net") || vistos.has(jid)) continue;
        vistos.add(jid);
        alvos.push({
          jid,
          nome:
            String(c?.pushName || c?.name || c?.notify || "").trim() ||
            nomeClienteSemNome(jid),
          tipo: "cliente",
        });
      }
    } catch {
      /* sem findChats: importa só os grupos desta vez */
    }
    return alvos;
  }

  async function importarUmChat(jid: string): Promise<{
    importadas: number;
    jaExistiam: number;
    encontradas: number;
    restaram: boolean;
    vazioNaEvolution: boolean;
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
    let restaram = false;
    const vistosNestaVolta = new Set<string>();
    for (let pagina = 1; pagina <= IMPORT_MAX_PAGINAS; pagina++) {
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
      if (!records.length) break;
      const extraidas = extrairMensagensEvolution({ data: records });
      for (const m of extraidas) {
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
      const r = await importarUmChat(jid);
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
    return res.json({
      ok: true,
      conectado: estado.conectado,
      estado: estado.estado,
      mensagem: estado.conectado
        ? "A Evolution ainda mostra o número conectado — aguarde alguns segundos e confira de novo."
        : "Número desconectado. A instância continua existindo; para reconectar, gere o QR Code.",
    });
  });

  return router;
}
