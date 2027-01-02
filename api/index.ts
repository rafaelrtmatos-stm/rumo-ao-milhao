import { rotaLerMapa } from "../server/mapaLimpo.js";
import express from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import pg from "pg";
import { eq, and, ne, inArray, sql } from "drizzle-orm";
import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { join } from "path";
import { existsSync } from "fs";
import { db, initDatabaseTables } from "../server/db.js";
import {
  empreendimentos,
  clientes,
  vendas,
  appConfig,
} from "../shared/schema.js";
import { gerarContratoParceladoPadrao } from "../server/contratoParceladoPadrao.js";
import { gerarReciboAVistaPadrao } from "../server/reciboAVistaPadrao.js";
import { localUsersService } from "../server/localUsersService.js";
import { createContratosRouter, handleAssinarOgPage } from "../server/contratosApi.js";
import { createMonitoramentoRouter } from "../server/monitoramentoWebhook.js";
import { createAgenteRouter } from "../server/agenteRouter.js";
import { createConsumoPainelRouter } from "../server/consumoPainel.js";
import { createArquivosPainelRouter } from "../server/arquivosPainel.js";
import { createReservasSiteRouter } from "../server/reservasSite.js";
import { createReservaAutomaticaRouter, gruposDoEmpreendimento } from "../server/reservaAutomatica.js";
import { clienteServicoSupabase, lerConfigCompartilhada } from "../server/configCompartilhada.js";
import { resolverUsuarioDonoMonitoramento } from "../server/monitoramentoWebhook.js";
import {
  CAMPOS_IMAGEM_DEV,
  CAMPOS_PESADOS_CLIENTE,
  camposImagemDoEmpreendimento,
  clienteParaLista,
  empreendimentoParaLista,
  preservarCamposPesados,
} from "../server/listasLeves.js";
import { converterCamposImagemParaStorage, dataUrlParaBytes, subirMapaParaStorage, ehPdf, subirMinutaParaStorage, type StorageUploader } from "../server/mapaImagemServidor.js";
import {
  assinarFotosCliente,
  mesclarFotosCliente,
  temFotoStorage,
} from "../server/fotosCliente.js";
import { montarMapaVersoes } from "../server/syncVersoes.js";
import { supabase } from "../server/supabase.js";
import { aplicarEdicaoVenda } from "../server/edicaoVenda.js";
import { novoPasse, GEO_CORRETOR_URL } from "../server/passeGeoCorretor.js";
import { aplicarMudanca, normalizarConfigMapa } from "../server/mapaReservas.js";
import { limparConversaRecebida, TIPOS_CONVERSA, LIMITE_CONVERSAS } from "../server/conversasCadastro.js";
import { lerLocalizacao, ehLinkGoogleMaps } from "../src/lib/localizacao.js";
import { mesclarLotesInfo, mesclarPontos } from "../src/lib/pontosDelta.js";
import {
  corpoConflito,
  corpoSemVersao,
  criarExecutorDrizzle,
  ErroTravaVersao,
  gravarComTrava,
  mesmoConteudo,
  versaoDoPedido,
  versaoDoRegistro,
  type ExecutorEmpreendimentos,
} from "../server/empreendimentoVersao.js";

// Etapa 1 — trava de versão: as rotas de empreendimentos gravam pelo
// executor (CAS no drizzle em produção). O setter existe só pros
// testes chamarem as rotas reais com um dublê em memória, sem banco.
let executorEmpreendimentos: ExecutorEmpreendimentos = criarExecutorDrizzle(
  db,
  empreendimentos
);
export function definirExecutorEmpreendimentosParaTeste(
  ex: ExecutorEmpreendimentos | null
) {
  executorEmpreendimentos = ex ?? criarExecutorDrizzle(db, empreendimentos);
}
import { registrarVendaComLote, excluirVendaComLote } from "../server/vendaComLote.js";
import { salvarListaClientes, salvarListaVendas } from "../server/salvarLista.js";

/** Cliente de Storage do Supabase (service role no servidor) adaptado
 *  pras interfaces mínimas dos cortes de egress. Null quando o Supabase
 *  não está configurado — quem usa cai no comportamento anterior. */
function storageDoBucket(bucket: string) {
  if (!supabase) return null;
  const st = supabase.storage.from(bucket);
  return {
    upload: (path: string, buffer: Buffer, opts: any) => st.upload(path, buffer as any, opts),
    getPublicUrl: (path: string) => st.getPublicUrl(path),
    createSignedUrl: (path: string, exp: number) => st.createSignedUrl(path, exp),
  };
}

/** ?ids=a,b,c das rotas de lista (Corte 3): baixa só os registros
 *  pedidos. Sem o parâmetro, devolve null = lista completa (padrão). */
function idsDaQuery(req: any): string[] | null {
  const raw = req?.query?.ids;
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ids = raw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 500);
  return ids.length > 0 ? ids : null;
}

const app = express();
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Debug endpoint
app.get("/api/debug", (_req: any, res: any) => {
  res.json({
    hasSupabaseUrl: !!process.env.VITE_SUPABASE_URL,
    hasSupabaseKey: !!process.env.VITE_SUPABASE_ANON_KEY,
    hasSession: !!process.env.SESSION_SECRET,
    hasDb: !!process.env.DATABASE_URL,
    node: process.version,
  });
});

// Endpoint para verificar status do banco de dados e contagem de dados
app.get("/api/db-status", async (_req: any, res: any) => {
  try {
    const [devs, vds, cls] = await Promise.all([
      db.query.empreendimentos.findMany({ columns: { id: true } }),
      db.query.vendas.findMany({ columns: { id: true } }),
      db.query.clientes.findMany({ columns: { id: true } }),
    ]);
    res.json({
      supabase: {
        configured: !!process.env.VITE_SUPABASE_URL,
        ok: true,
        error: null,
        isQuotaExceeded: false,
      },
      counts: {
        empreendimentos: devs.length,
        vendas: vds.length,
        clientes: cls.length,
      },
    });
  } catch (e: any) {
    res.json({
      supabase: {
        configured: !!process.env.VITE_SUPABASE_URL,
        ok: false,
        error: e?.message || "Erro ao consultar banco de dados",
        isQuotaExceeded: false,
      },
      counts: { empreendimentos: 0, vendas: 0, clientes: 0 },
    });
  }
});

// Configurar session store — PgSession se DATABASE_URL disponível, senão MemoryStore
const PgSession = connectPgSimple(session);
const sessionTtl = 7 * 24 * 60 * 60 * 1000;

const pgPool = process.env.DATABASE_URL ? new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false },
  max: 5,
  connectionTimeoutMillis: 5000,
}) : null;

// Testar conexão e logar claramente
if (pgPool) {
  pgPool.query('SELECT 1').then(() => {
    console.log('[db] Pool PostgreSQL conectado com sucesso');
  }).catch((e: any) => {
    console.error('[db] ERRO na conexão PostgreSQL:', e.message);
  });
} else {
  console.warn('[db] DATABASE_URL não definida — usando MemoryStore para sessões');
}

const sessionStore = pgPool ? new PgSession({
  pool: pgPool,
  tableName: 'session',
  createTableIfMissing: true,
}) : undefined; // undefined = MemoryStore padrão do express-session

app.use(
  session({
    ...(sessionStore ? { store: sessionStore } : {}),
    secret: process.env.SESSION_SECRET || "dev-secret-rumo-ao-milhao-2025",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: sessionTtl,
      sameSite: 'lax',
    },
  })
);

// ============================================================
// BANCO DE DADOS — liga as tabelas e a flag isDbAvailable.
// É o MESMO passo que o servidor standalone faz no startServer()
// (server/server.ts: await initDatabaseTables()). A entrada da
// Vercel nunca chamava esta função, então a flag ficava desligada
// pra sempre e os serviços de usuários (login, perfil, painel de
// usuários e select de vendedores) caíam TODOS pra base de
// arquivo/memória (data/local_users.json + admins-semente), em vez
// da base verdadeira do banco (tabela local_users, com o perfil
// real do Rafael e o usuário Daniel Andrade). A inicialização
// roda uma única vez por processo e cada requisição aguarda ela
// antes de seguir, pra nenhuma rota enxergar a flag desligada
// durante o cold start. Se o banco estiver fora, o init resolve
// com a flag desligada e o app segue no fallback de arquivo.
// ============================================================
let dbInitPromise: Promise<void> | null = null;
app.use((_req: any, _res: any, next: any) => {
  if (!dbInitPromise) {
    dbInitPromise = initDatabaseTables().catch((e: any) => {
      console.error("[DB] initDatabaseTables falhou:", e?.message);
    });
  }
  dbInitPromise.then(
    () => next(),
    () => next()
  );
});

const GEMINI_KEY =
  process.env.GEMINI_API_KEY ||
  process.env.GOOGLE_API_KEY ||
  process.env.AI_INTEGRATIONS_GEMINI_API_KEY;

// Modelos tentados, em ordem. O gemini-2.0-flash foi DESLIGADO pelo Google
// em 01/06/2026: toda chamada a ele volta 404 "model is no longer
// available" — era esse o "serviço indisponível" da leitura de foto/
// documento (a chave estava certa; o modelo é que não existia mais). O
// primeiro da fila é o substituto recomendado pelo Google na página de
// depreciações; se um modelo sair do ar de novo (404), a chamada tenta o
// próximo automaticamente. GEMINI_MODEL no ambiente, se existir, entra na
// frente da fila.
const GEMINI_MODELOS: string[] = Array.from(
  new Set(
    [
      process.env.GEMINI_MODEL,
      "gemini-3.6-flash",
      "gemini-3.5-flash",
      "gemini-flash-latest",
    ].filter(Boolean) as string[]
  )
);

// Fila da EXTRAÇÃO DE DOCUMENTOS (rota extract-files, a leitura de
// foto/documento do Cadastro por Conversa e do Cadastro Colado): o
// modelo LEVE (classe Lite) tenta PRIMEIRO — leitura de documento é
// tarefa rápida e o Lite responde em poucos segundos; os Flash
// completos ficam de reserva, na ordem da fila geral.
const GEMINI_MODELOS_EXTRACAO: string[] = Array.from(
  new Set(["gemini-flash-lite-latest", ...GEMINI_MODELOS].filter(Boolean) as string[])
);

// MECANISMO ANTI-TRAVAMENTO (22/12/2026): teto POR TENTATIVA de 9s —
// nenhum modelo segura a função (o limite total na Vercel é 30s,
// vercel.json). Estourou o teto, respondeu 503/429/5xx ou caiu a
// rede → cai pro PRÓXIMO modelo da fila. Em 503, UMA nova tentativa
// rápida no mesmo modelo antes de desistir dele. Antes: sem teto
// (um modelo lento estourava os 30s da função = 504 pro cliente) e
// qualquer erro que não fosse 404 devolvia 502 NA HORA, sem tentar
// o resto da fila (foi assim no 503 "high demand" das 00:39 e na
// falha das 13:39 — a mensagem ao cliente era a mesma).
const GEMINI_TENTATIVA_TIMEOUT_MS = 9000;
const GEMINI_RETRY_503_MS = 600;

function geminiUrl(modelo: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${GEMINI_KEY}`;
}

// Chama o Gemini SEM repassar o status da API externa ao cliente. Se a API
// recusar (ex.: 401/403 por chave inválida, 429, 5xx), o problema é do
// serviço de leitura (IA) — nunca da autenticação do app. Repassar o
// status cru já fez um erro de chave parecer "Erro 401" de login no
// Cadastro por Conversa. Aqui: registra o detalhe no log do servidor e
// devolve 502 com mensagem clara. Retorna o JSON da resposta, ou null
// quando já respondeu o erro.
async function chamarGemini(body: any, rota: string, res: any, modelos: string[] = GEMINI_MODELOS): Promise<any | null> {
  if (!GEMINI_KEY) {
    console.error(`[gemini] ${rota}: nenhuma chave configurada (GEMINI_API_KEY/GOOGLE_API_KEY ausentes no ambiente)`);
    res.status(502).json({ error: "O serviço de leitura (IA) está indisponível no momento. Tente novamente em instantes." });
    return null;
  }
  // Tipo da ÚLTIMA falha da fila — decide a mensagem final ao cliente.
  let ultimaFalha: "limite" | "invalida" | "indisponivel" = "indisponivel";
  for (let i = 0; i < modelos.length; i++) {
    const modelo = modelos[i];
    // Em 503 (modelo sobrecarregado), UMA nova tentativa rápida no
    // MESMO modelo antes de cair pro próximo da fila.
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      let response: Response;
      try {
        response = await fetch(geminiUrl(modelo), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(GEMINI_TENTATIVA_TIMEOUT_MS),
        });
      } catch (e: any) {
        const timeout = e?.name === "TimeoutError" || e?.name === "AbortError";
        console.error(`[gemini] ${rota}: ${timeout ? `timeout de ${GEMINI_TENTATIVA_TIMEOUT_MS / 1000}s` : "falha de rede"} no modelo ${modelo}: ${e?.message || e} — tentando o próximo da fila`);
        ultimaFalha = "indisponivel";
        break;
      }
      const raw = await response.text().catch(() => "");
      if (response.ok) {
        try {
          return JSON.parse(raw || "{}");
        } catch {
          console.error(`[gemini] ${rota}: resposta 200 sem JSON válido (${modelo}): ${raw.slice(0, 200)} — tentando o próximo da fila`);
          ultimaFalha = "invalida";
          break;
        }
      }
      if (response.status === 503 && tentativa === 0) {
        console.error(`[gemini] ${rota}: modelo ${modelo} respondeu 503 (sobrecarregado) — uma nova tentativa rápida`);
        await new Promise((r) => setTimeout(r, GEMINI_RETRY_503_MS));
        continue;
      }
      // 404 (modelo aposentado), 429, 5xx: cai pro próximo da fila.
      console.error(`[gemini] ${rota}: API externa respondeu HTTP ${response.status} (${modelo}): ${raw.slice(0, 300)} — tentando o próximo da fila`);
      ultimaFalha = response.status === 429 ? "limite" : "indisponivel";
      break;
    }
  }
  if (ultimaFalha === "limite") {
    res.status(502).json({ error: "O serviço de leitura (IA) está com muitas solicitações no momento. Aguarde alguns instantes e tente novamente." });
  } else if (ultimaFalha === "invalida") {
    res.status(502).json({ error: "O serviço de leitura (IA) devolveu uma resposta inválida. Tente novamente." });
  } else {
    res.status(502).json({ error: "O serviço de leitura (IA) está indisponível no momento. Tente novamente em instantes." });
  }
  return null;
}

// --- Transcrição de áudio (Groq / Whisper) ---
// Mesma solução do CRM Rafa Arts (api/_lib/groq-transcricao.js): a chave fica
// SÓ no servidor (env GROQ_API_KEY, na Vercel) — nunca no navegador/bundle.
// Sem dependência nova: fetch/FormData/Blob nativos do Node.
const GROQ_TRANSCRICAO_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_TRANSCRICAO_MODELO = "whisper-large-v3-turbo";
const GROQ_TRANSCRICAO_MAX_BYTES = 25 * 1024 * 1024; // limite da Groq no plano gratuito
const GROQ_TRANSCRICAO_TIMEOUT_MS = 20 * 1000;

class ErroTranscricao extends Error {
  status: number;
  temporario: boolean;
  constructor(status: number, message: string, temporario = false) {
    super(message);
    this.status = status;
    this.temporario = temporario;
  }
}

// A Groq descobre o formato pela extensão do nome do arquivo (flac, mp3, mp4,
// mpeg, mpga, m4a, ogg, wav, webm). Gravação do navegador: OGG/Opus ou
// WebM/Opus no Chrome/Android; MP4/AAC no Safari do iPhone — todos aceitos.
// CORREÇÃO 22/12/2026 (áudio do iPhone rejeitado ao vivo): a família MP4
// vai com a extensão VERDADEIRA do contêiner que o iPhone entrega —
// "mp4", não "m4a". E se a Groq ainda assim recusar o formato, o envio
// tenta a extensão irmã (mp4 ↔ m4a) antes de devolver o 422 — ver
// transcreverAudioGroq.
function groqFormatoAudio(contentType: string): { ext: string; mime: string } {
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (/(ogg|opus|ogx)/.test(mime)) return { ext: "ogg", mime: "audio/ogg" };
  if (/(mpeg|mp3|mpga)/.test(mime)) return { ext: "mp3", mime: "audio/mpeg" };
  if (/(mp4|m4a|aac)/.test(mime)) return { ext: "mp4", mime: "audio/mp4" };
  if (/(wav|wave)/.test(mime)) return { ext: "wav", mime: "audio/wav" };
  if (/webm/.test(mime)) return { ext: "webm", mime: "audio/webm" };
  if (/flac/.test(mime)) return { ext: "flac", mime: "audio/flac" };
  return { ext: "ogg", mime: "audio/ogg" };
}

// O Whisper "inventa" texto quando o áudio é silêncio/ruído. Considera sem
// fala só quando TODOS os trechos (segments do verbose_json) têm alta
// probabilidade de não-fala e baixa confiança — critério conservador (o mesmo
// do CRM), pra nunca descartar um áudio com fala real.
function groqSemFala(segments: any[]): boolean {
  if (!Array.isArray(segments) || segments.length === 0) return false;
  return segments.every((s: any) => Number(s?.no_speech_prob) > 0.6 && Number(s?.avg_logprob) < -1);
}

// Traduz a resposta de erro da Groq. `temporario` = vale tentar de novo depois.
function groqErroTranscricao(status: number, corpo: string): ErroTranscricao {
  let mensagemGroq = "";
  try { mensagemGroq = JSON.parse(corpo)?.error?.message || ""; } catch { /* corpo sem JSON */ }
  console.error(`[transcricao][groq] HTTP ${status}: ${String(mensagemGroq || corpo || "").replace(/\s+/g, " ").slice(0, 300)}`);
  if (status === 401) return new ErroTranscricao(502, "Chave GROQ_API_KEY inválida na Vercel. Verifique a chave criada no console da Groq.");
  if (status === 403) return new ErroTranscricao(502, "Acesso negado pela API da Groq. Verifique as permissões da chave.");
  if (status === 413) return new ErroTranscricao(413, "Áudio muito grande pra transcrever (limite de 25 MB).");
  if (status === 429) return new ErroTranscricao(502, "Limite de uso da API da Groq atingido. Tente novamente em instantes.", true);
  if (status >= 500) return new ErroTranscricao(502, "O serviço de transcrição da Groq está instável. Tente novamente em instantes.", true);
  if (status === 400 && /format|file type|following types|invalid file|could not process|unsupported/i.test(mensagemGroq)) {
    return new ErroTranscricao(422, "Formato de áudio não suportado para transcrição.");
  }
  return new ErroTranscricao(502, mensagemGroq ? `Groq: ${mensagemGroq}` : "O serviço de transcrição recusou esse áudio.");
}

// Manda o áudio pra Groq e devolve o texto em português. Lança ErroTranscricao.
async function transcreverAudioGroq(buffer: Buffer, contentType: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new ErroTranscricao(500, "Transcrição não configurada — adicione a variável GROQ_API_KEY no painel da Vercel (Settings > Environment Variables).");
  }
  if (buffer.length > GROQ_TRANSCRICAO_MAX_BYTES) {
    throw new ErroTranscricao(413, "Áudio muito grande pra transcrever (limite de 25 MB).");
  }

  const { ext, mime } = groqFormatoAudio(contentType);
  const tentar = async (extEnvio: string): Promise<Response> => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(buffer)], { type: mime }), `audio.${extEnvio}`);
    form.append("model", GROQ_TRANSCRICAO_MODELO);
    // Fixar "pt" melhora precisão/velocidade e garante a transcrição em português.
    form.append("language", "pt");
    form.append("response_format", "verbose_json");
    form.append("temperature", "0");
    try {
      return await fetch(GROQ_TRANSCRICAO_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` }, // sem Content-Type: o fetch monta o multipart com o boundary
        body: form,
        signal: AbortSignal.timeout(GROQ_TRANSCRICAO_TIMEOUT_MS),
      });
    } catch (err: any) {
      const timeout = err?.name === "TimeoutError" || err?.name === "AbortError";
      console.error(`[transcricao][groq] ${timeout ? `timeout (${GROQ_TRANSCRICAO_TIMEOUT_MS / 1000}s)` : "falha de rede"}:`, err?.message || err);
      throw new ErroTranscricao(timeout ? 504 : 502, timeout ? "O serviço de transcrição demorou demais para responder." : "Não foi possível falar com o serviço de transcrição.", true);
    }
  };

  let resp = await tentar(ext);
  if (!resp.ok) {
    const erro = groqErroTranscricao(resp.status, await resp.text().catch(() => ""));
    // Formato recusado na família MP4 (o caso do iPhone): tenta a
    // extensão irmã (mp4 ↔ m4a) UMA vez antes de devolver o 422 —
    // a Groq aceita as duas, mas é sensível à extensão do envio.
    if (erro.status === 422 && (ext === "mp4" || ext === "m4a")) {
      const alternativa = ext === "mp4" ? "m4a" : "mp4";
      console.error(`[transcricao][groq] formato recusado como .${ext} — tentando .${alternativa}`);
      resp = await tentar(alternativa);
      if (!resp.ok) {
        throw groqErroTranscricao(resp.status, await resp.text().catch(() => ""));
      }
    } else {
      throw erro;
    }
  }

  let json: any;
  try {
    json = await resp.json();
  } catch {
    console.error("[transcricao][groq] resposta 200 sem JSON válido");
    throw new ErroTranscricao(502, "Resposta inválida do serviço de transcrição.", true);
  }

  const texto = String(json?.text || "").trim();
  if (!texto || groqSemFala(json?.segments)) {
    console.warn(`[transcricao][groq] sem fala identificável (${buffer.length} bytes, ${ext})`);
    throw new ErroTranscricao(422, "Não foi possível identificar fala neste áudio.");
  }
  return texto;
}

const AUTH_SECRET = process.env.SESSION_SECRET || "dev-secret-rumo-ao-milhao";

const isAuthenticated: RequestHandler = (req: any, res, next) => {
  // JWT primeiro — único método confiável na Vercel (sem estado entre instâncias)
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (token) {
    try {
      const decoded = jwt.verify(token, AUTH_SECRET) as any;
      if (decoded?.id) {
        (req as any).tokenUser = {
          id: decoded.id,
          email: decoded.email,
          isAdmin: decoded.isAdmin,
        };
        return next();
      }
    } catch {}
  }

  // Fallback: sessão Express (funciona apenas localmente)
  if ((req.session as any)?.localUser?.id) return next();

  return res.status(401).json({ message: "Unauthorized" });
};

function getRequestUser(req: any) {
  return (req.session as any)?.localUser || (req as any).tokenUser;
}

function getUserId(req: any): string {
  return getRequestUser(req)?.id;
}

const isAdminUser: RequestHandler = async (req: any, res, next) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });
    const self = await localUsersService.findById(userId);
    if (!self?.is_admin) return res.status(403).json({ error: "Acesso restrito." });
    return next();
  } catch {
    return res.status(500).json({ error: "Erro ao validar administrador." });
  }
};


// --- HTML/PDF helpers: renderizacao real via Puppeteer/Chromium ---

function corrigirEspacosSimplesmente(texto: string): string {
  return String(texto || "")
    .replace(/simplesmente\s+(VENDEDORA|VENDEDOR|COMPRADORA|COMPRADOR)/g, "simplesmente $1")
    .replace(/simplesmente\s+de\s+(VENDEDORA|VENDEDOR|COMPRADORA|COMPRADOR)/g, "simplesmente $1")
    .replace(/simplesmente(VENDEDORA|VENDEDOR|COMPRADORA|COMPRADOR)/g, "simplesmente $1")
    .replace(/simplesmente  +(VENDEDORA|VENDEDOR|COMPRADORA|COMPRADOR)/g, "simplesmente $1");
}

function escapeHtml(value: any): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function brl(value: any): string {
  const n = Number(value) || 0;
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function dataExtensoPdf(value: any): string {
  const d = value ? new Date(String(value).split("T")[0] + "T12:00:00") : new Date();
  const meses = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  return `${d.getDate()} de ${meses[d.getMonth()]} de ${d.getFullYear()}`;
}

function normalizarGenero(value: any): "M" | "F" {
  return String(value || "").toUpperCase().startsWith("F") ? "F" : "M";
}

function genderizeEstadoCivilPdf(raw: any, generoRaw: any): string {
  const genero = normalizarGenero(generoRaw);
  const base = String(raw || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[()]/g, "").replace(/\ba\b/g, "").replace(/_/g, " ").trim();
  const masc: Record<string, string> = { solteiro: "solteiro", casado: "casado", divorciado: "divorciado", viuvo: "viúvo", separado: "separado", "uniao estavel": "união estável" };
  const fem: Record<string, string> = { solteiro: "solteira", casado: "casada", divorciado: "divorciada", viuvo: "viúva", separado: "separada", "uniao estavel": "união estável" };
  return (genero === "F" ? fem : masc)[base] || String(raw || "").toLowerCase();
}

function generoPessoaPdf(pessoa: any, papelBase: "VENDEDOR" | "COMPRADOR") {
  const genero = normalizarGenero(pessoa?.genero);
  const fem = genero === "F";
  const papel = papelBase === "VENDEDOR" ? (fem ? "VENDEDORA" : "VENDEDOR") : (fem ? "COMPRADORA" : "COMPRADOR");
  return {
    genero,
    tratamento: fem ? "Sra." : "Sr.",
    artigo: fem ? "a" : "o",
    nacionalidade: fem ? "brasileira" : "brasileiro",
    estadoCivil: genderizeEstadoCivilPdf(pessoa?.estadoCivil, genero),
    portador: fem ? "portadora" : "portador",
    domiciliado: fem ? "domiciliada" : "domiciliado",
    chamado: fem ? "chamada" : "chamado",
    papel,
    aoA: fem ? "à" : "ao",
  };
}

function enderecoPessoaPdf(pessoa: any): string {
  return [pessoa?.endereco, pessoa?.numero ? `nº ${pessoa.numero}` : "", pessoa?.bairro ? `Bairro ${pessoa.bairro}` : "", [pessoa?.cidade, pessoa?.estado].filter(Boolean).join(" - "), pessoa?.cep ? `CEP ${pessoa.cep}` : ""].filter(Boolean).join(", ");
}

function dimensoesLotePdf(venda: any): string {
  return `${venda?.medidaFrente || "___"} metros de frente, ${venda?.medidaLateralDir || "___"} metros pela lateral direita, ${venda?.medidaLateralEsq || "___"} metros pela lateral esquerda e ${venda?.medidaFundos || "___"} metros de fundos, com área total de ${venda?.areaTotal || "___"} m²`;
}

function primeiraParcelaPdf(dateStr: any): string {
  if (!dateStr) return "___/___/______";
  const d = new Date(String(dateStr).split("T")[0] + "T12:00:00");
  d.setMonth(d.getMonth() + 1);
  return d.toLocaleDateString("pt-BR");
}

function contratoBaseCssPdf(): string {
  return `
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: "Times New Roman", serif; color: #000; }
    .page { width: 210mm; min-height: 297mm; padding: 18mm 20mm; margin: 0 auto; background: #fff; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    h1 { text-align: center; font-size: 14pt; margin: 0 0 12mm; text-transform: uppercase; }
    p { font-size: 12pt; line-height: 1.42; margin: 0 0 4mm; text-align: justify; }
    .valor { text-align: center; font-weight: bold; margin-bottom: 7mm; }
    .clausula { font-weight: bold; text-transform: uppercase; margin-top: 5mm; }
    .assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 18mm; margin-top: 24mm; break-inside: avoid; page-break-inside: avoid; }
    .assinatura { text-align: center; font-size: 11pt; border-top: 1px solid #000; padding-top: 2mm; }
    .logo { width: 34mm; height: auto; object-fit: contain; }
    .avoid-break { break-inside: avoid; page-break-inside: avoid; }
  `;
}

function wrapContratoHtmlPdf(titulo: string, body: string): string {
  return corrigirEspacosSimplesmente(`<!doctype html><html><head><meta charset="utf-8"/><title>${escapeHtml(titulo)}</title><style>${contratoBaseCssPdf()}</style></head><body><main class="page">${body}</main></body></html>`);
}

function renderContratoParceladoHtmlPdf(params: any): string {
  const { vendedor, cliente, empreendimento, venda } = params;
  const gv = generoPessoaPdf(vendedor, "VENDEDOR");
  const gc = generoPessoaPdf(cliente, "COMPRADOR");
  const valorTotal = Number(venda?.valorLote) || 0;
  const entrada = Number(venda?.valorEntrada) || 0;
  const saldo = Math.max(0, valorTotal - entrada);
  const qtd = Number(venda?.quantidadeParcelas) || 0;
  const valorParcela = Number(venda?.valorParcela) || 0;
  const cidadeForum = empreendimento?.cidade || vendedor?.cidade || "Santarém";
  const estadoForum = empreendimento?.estado || vendedor?.estado || "PA";
  const phones = [cliente?.telefone1, cliente?.telefone2].filter(Boolean).join(" / ");
  const body = `
    <h1>Contrato Particular de Compra e Venda de Imóvel</h1>
    <p class="valor">R$ ${brl(valorTotal)}</p>
    <p>Pelo presente instrumento particular de compra e venda de imóvel, de um lado ${gv.artigo} ${gv.tratamento} <strong>${escapeHtml(String(vendedor?.nome || "").toUpperCase())}</strong>, ${gv.nacionalidade}, ${gv.estadoCivil}, ${gv.portador} da carteira de identidade nº ${escapeHtml(vendedor?.rg || "___")} e do CPF nº ${escapeHtml(vendedor?.cpf || "___")}, residente e ${gv.domiciliado} em ${escapeHtml(enderecoPessoaPdf(vendedor))}, ora em diante ${gv.chamado} simplesmente ${gv.papel}; e de outro lado ${gc.artigo} ${gc.tratamento} <strong>${escapeHtml(String(cliente?.nome || "").toUpperCase())}</strong>, ${gc.nacionalidade}, ${gc.estadoCivil}, ${gc.portador} da carteira de identidade nº ${escapeHtml(cliente?.rg || "___")} e do CPF nº ${escapeHtml(cliente?.cpf || "___")}${phones ? `, telefone ${escapeHtml(phones)}` : ""}, residente e ${gc.domiciliado} em ${escapeHtml(enderecoPessoaPdf(cliente))}, ora em diante ${gc.chamado} simplesmente ${gc.papel}, têm entre si justo e contratado o seguinte:</p>
    <p class="clausula">Cláusula Primeira - Do Imóvel</p>
    <p>${gv.artigo.toUpperCase()} ${gv.papel} vende ${gc.aoA} ${gc.papel} o Lote ${escapeHtml(venda?.numeroLote || "___")} da Quadra ${escapeHtml(venda?.quadra || "___")}, situado no empreendimento ${escapeHtml(empreendimento?.nome || "___")}, ${escapeHtml(empreendimento?.comunidade || "")}, ${escapeHtml(empreendimento?.cidade || "")}/${escapeHtml(empreendimento?.estado || "")}, com as seguintes dimensões: ${escapeHtml(dimensoesLotePdf(venda))}.</p>
    <p class="clausula">Cláusula Segunda - Do Preço e Pagamento</p>
    <p>O valor total da venda é de R$ ${brl(valorTotal)}, que ${gc.artigo} ${gc.papel} pagará ${gv.aoA} ${gv.papel} da seguinte forma: entrada de R$ ${brl(entrada)} e saldo de R$ ${brl(saldo)} em ${qtd} parcela(s) de R$ ${brl(valorParcela)}, com vencimento no dia ${escapeHtml(venda?.dataVencimento || "___")} de cada mês, vencendo a primeira em ${escapeHtml(primeiraParcelaPdf(venda?.dataVenda))}.</p>
    <p class="clausula">Cláusula Terceira - Da Posse e Quitação</p>
    <p>A posse definitiva será transferida ${gc.aoA} ${gc.papel} após a quitação integral. Após o pagamento total, ${gv.artigo} ${gv.papel} dará ${gc.aoA} ${gc.papel} plena, geral e irrevogável quitação.</p>
    <p>${gc.artigo.toUpperCase()} ${gc.papel} declara conhecer o imóvel e aceitá-lo nas condições em que se encontra.</p>
    <p style="text-align:center;margin-top:10mm;">${escapeHtml(cidadeForum)}-${escapeHtml(estadoForum)}, ${escapeHtml(dataExtensoPdf(venda?.dataVenda))}.</p>
    <div class="assinaturas"><div class="assinatura">${gv.papel} - ${escapeHtml(String(vendedor?.nome || "").toUpperCase())}</div><div class="assinatura">${gc.papel} - ${escapeHtml(String(cliente?.nome || "").toUpperCase())}</div></div>
  `;
  return wrapContratoHtmlPdf("Contrato Parcelado", body);
}

function renderReciboAvistaHtmlPdf(params: any): string {
  const { vendedor, cliente, empreendimento, venda } = params;
  const gv = generoPessoaPdf(vendedor, "VENDEDOR");
  const gc = generoPessoaPdf(cliente, "COMPRADOR");
  const valorTotal = Number(venda?.valorLote) || 0;
  const cidadeForum = empreendimento?.cidade || vendedor?.cidade || "Santarém";
  const estadoForum = empreendimento?.estado || vendedor?.estado || "PA";
  const body = `
    <h1>Contrato Particular de Compra e Venda de Imóvel à Vista</h1>
    <p class="valor">R$ ${brl(valorTotal)}</p>
    <p>Pelo presente instrumento particular de compra e venda de imóvel, de um lado ${gv.artigo} ${gv.tratamento} <strong>${escapeHtml(String(vendedor?.nome || "").toUpperCase())}</strong>, ${gv.nacionalidade}, ${gv.estadoCivil}, ${gv.portador} da carteira de identidade nº ${escapeHtml(vendedor?.rg || "___")} e do CPF nº ${escapeHtml(vendedor?.cpf || "___")}, residente e ${gv.domiciliado} em ${escapeHtml(enderecoPessoaPdf(vendedor))}, ora em diante ${gv.chamado} simplesmente ${gv.papel}; e de outro lado ${gc.artigo} ${gc.tratamento} <strong>${escapeHtml(String(cliente?.nome || "").toUpperCase())}</strong>, ${gc.nacionalidade}, ${gc.estadoCivil}, ${gc.portador} da carteira de identidade nº ${escapeHtml(cliente?.rg || "___")} e do CPF nº ${escapeHtml(cliente?.cpf || "___")}, residente e ${gc.domiciliado} em ${escapeHtml(enderecoPessoaPdf(cliente))}, ora em diante ${gc.chamado} simplesmente ${gc.papel}, têm entre si justo e contratado o seguinte:</p>
    <p class="clausula">Do Imóvel</p>
    <p>${gv.artigo.toUpperCase()} ${gv.papel} vende ${gc.aoA} ${gc.papel} o Lote ${escapeHtml(venda?.numeroLote || "___")} da Quadra ${escapeHtml(venda?.quadra || "___")}, situado no empreendimento ${escapeHtml(empreendimento?.nome || "___")}, ${escapeHtml(empreendimento?.cidade || "")}/${escapeHtml(empreendimento?.estado || "")}, com as seguintes dimensões: ${escapeHtml(dimensoesLotePdf(venda))}.</p>
    <p class="clausula">Do Pagamento e Quitação</p>
    <p>${gv.artigo.toUpperCase()} ${gv.papel} declara que ${gc.artigo} ${gc.papel} pagou a importância de R$ ${brl(valorTotal)}, referente à compra do imóvel descrito acima, e ${gv.artigo} ${gv.papel} recebeu o referido valor, dando ${gc.aoA} ${gc.papel} plena, geral e irrevogável quitação.</p>
    <p>${gc.artigo.toUpperCase()} ${gc.papel} declara conhecer o imóvel e aceitá-lo nas condições em que se encontra.</p>
    <p style="text-align:center;margin-top:10mm;">${escapeHtml(cidadeForum)}-${escapeHtml(estadoForum)}, ${escapeHtml(dataExtensoPdf(venda?.dataVenda))}.</p>
    <div class="assinaturas"><div class="assinatura">${gv.papel} - ${escapeHtml(String(vendedor?.nome || "").toUpperCase())}</div><div class="assinatura">${gc.papel} - ${escapeHtml(String(cliente?.nome || "").toUpperCase())}</div></div>
  `;
  return wrapContratoHtmlPdf("Contrato à Vista", body);
}

async function criarPdfPorNavegador(_html: string): Promise<Buffer> {
  // Puppeteer is stripped in container environment; client handles PDF export via jsPDF/html2canvas
  throw new Error("Geração de PDF por Chromium não disponível no container. Use o exportador nativo pelo navegador.");
}

function safeParseJson(text: string | undefined | null): any {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (match) {
      try {
        return JSON.parse(match[1].trim());
      } catch {}
    }
    return {};
  }
}

// --- Auth Setup ---
app.get("/api/auth/setup", async (_req, res) => {
  try {
    const count = await localUsersService.count();
    res.json({ needsSetup: count === 0 });
  } catch (e: any) {
    res.status(500).json({ error: e?.message });
  }
});

app.post("/api/auth/setup", async (req: any, res) => {
  try {
    const count = await localUsersService.count();
    if (count > 0)
      return res.status(403).json({ error: "Setup já realizado." });
    const { email, password } = req.body;
    if (!email || !password || password.length < 6)
      return res.status(400).json({ error: "E-mail e senha (mínimo 6 caracteres) são obrigatórios." });
    await localUsersService.create({ id: `lu-admin-${Date.now()}`, email, password, isAdmin: true });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao criar administrador." });
  }
});

// --- Auth ---
app.post("/api/auth/register", isAuthenticated, async (req: any, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password || password.length < 6)
      return res.status(400).json({ error: "E-mail e senha (mínimo 6 caracteres) são obrigatórios." });
    const existing = await localUsersService.findByEmail(email);
    if (existing)
      return res.status(400).json({ error: "Este e-mail já está cadastrado." });
    const user = await localUsersService.create({ id: `lu-${Date.now()}`, email, password, isAdmin: false });
    res.json({ id: user.id, email: user.email });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao criar conta." });
  }
});

app.post("/api/auth/login", async (req: any, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: "Preencha e-mail e senha." });
    const user = await localUsersService.findByEmail(email);
    if (!user)
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    const match = await localUsersService.verifyPassword(user, password);
    if (!match)
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    (req.session as any).localUser = { id: user.id, email: user.email, isAdmin: user.is_admin };
    await new Promise<void>((resolve, reject) => {
      req.session.save((err: any) => {
        if (err) reject(err);
        else resolve();
      });
    });
    const token = jwt.sign(
      { id: user.id, email: user.email, isAdmin: user.is_admin },
      AUTH_SECRET,
      { expiresIn: "7d" }
    );
    res.json({
      id: user.id,
      email: user.email,
      isAdmin: user.is_admin,
      permissions: user.permissions ?? {},
      profile: user.profile ?? {},
      token,
    });
  } catch (e: any) {
    console.error('[auth/login] Erro:', e?.message, e?.code, e?.stack?.split('\n')[1]);
    res.status(500).json({ 
      error: e?.message || "Erro ao entrar.",
      code: e?.code,
      hint: !process.env.DATABASE_URL ? "DATABASE_URL não configurada na Vercel" : undefined
    });
  }
});

app.post("/api/auth/logout", (req: any, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/auth/user", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  const u = getRequestUser(req);
  // Renovação deslizante do token (correção do "Erro 401" ao salvar,
  // 28/12/2026): quem chegou autenticado por JWT recebe um token
  // NOVO nesta resposta, e o app o adota — o vencimento de 7 dias
  // empurra pra frente a cada abertura/revalidação, em vez de o
  // token morrer no meio do uso e toda gravação voltar 401.
  // Autenticação NÃO muda: sem token válido, o isAuthenticated
  // continua barrando com 401 antes de chegar aqui.
  const tokenRenovado = (req as any).tokenUser?.id
    ? jwt.sign(
        { id: u.id, email: u.email, isAdmin: u.isAdmin },
        AUTH_SECRET,
        { expiresIn: "7d" }
      )
    : undefined;
  try {
    const row = await localUsersService.findById(u.id);
    const publicUser = {
      id: u.id,
      email: row?.email ?? u.email,
      isAdmin: row?.is_admin ?? false,
      permissions: row?.permissions ?? {},
      profile: row?.profile ?? {},
    };
    res.json({
      ...publicUser,
      ...(tokenRenovado ? { token: tokenRenovado } : {}),
      // JUNÇÃO CONTRATOS (fase 2): o módulo Contratos lê o usuário
      // atual de `body.user` no formato dele (is_admin). Chave
      // ADITIVA — o front do Rumo continua lendo os campos do topo.
      user: {
        id: publicUser.id,
        email: publicUser.email,
        is_admin: publicUser.isAdmin,
        permissions: publicUser.permissions,
        profile: publicUser.profile,
        created_at: row?.created_at
          ? new Date(row.created_at).toISOString()
          : undefined,
      },
    });
  } catch {
    res.json({ id: u.id, email: u.email, isAdmin: false, permissions: {}, profile: {}, ...(tokenRenovado ? { token: tokenRenovado } : {}) });
  }
});

app.get("/api/auth/profile", isAuthenticated, async (req: any, res) => {
  const u = getRequestUser(req);
  try {
    const row = await localUsersService.findById(u.id);
    res.json({
      id: u.id,
      email: row?.email ?? u.email,
      isAdmin: row?.is_admin ?? false,
      permissions: row?.permissions ?? {},
      profile: row?.profile ?? {},
      ...(row?.profile ?? {}),
    });
  } catch {
    res.json({ id: u.id, email: u.email, isAdmin: false, permissions: {}, profile: {} });
  }
});

app.patch("/api/auth/profile", isAuthenticated, async (req: any, res) => {
  try {
    const u = getRequestUser(req);
    const { nome, creci, telefone, assinaturaUrl, logoUrl, assinaturaReciboUrl } = req.body;
    const upd: Record<string, unknown> = { nome, creci, telefone };
    if (assinaturaUrl !== undefined) upd.assinaturaUrl = assinaturaUrl;
    if (logoUrl !== undefined) upd.logoUrl = logoUrl;
    if (assinaturaReciboUrl !== undefined) upd.assinaturaReciboUrl = assinaturaReciboUrl;
    await localUsersService.updateProfile(u.id, upd as any);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao atualizar perfil." });
  }
});

// --- Vendedores (select do recibo) ---
// Lista enxuta dos usuários/vendedores do sistema pro select de
// vendedor do modal do recibo: qualquer usuário LOGADO pode ler
// (só id/nome/creci — nenhum dado sensível). O /api/admin/users
// continua restrito ao admin.
app.get("/api/vendedores", isAuthenticated, async (_req: any, res) => {
  try {
    const rows = await localUsersService.listAll();
    res.json(rows.map(r => ({ id: r.id, nome: (r.profile as any)?.nome || r.email, creci: (r.profile as any)?.creci || "" })));
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao buscar vendedores." });
  }
});

// --- Admin ---
app.get("/api/admin/users", isAuthenticated, isAdminUser, async (_req: any, res) => {
  try {
    const rows = await localUsersService.listAll();
    res.json(rows.map(r => ({ id: r.id, email: r.email, isAdmin: r.is_admin, createdAt: r.created_at, permissions: r.permissions ?? {}, profile: r.profile ?? {} })));
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao buscar usuários." });
  }
});

app.post("/api/admin/users", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { email, password, isAdmin } = req.body;
    if (!email || !password || password.length < 6) {
      return res.status(400).json({ error: "E-mail e senha (mínimo 6 caracteres) são obrigatórios." });
    }
    
    const existing = await localUsersService.findByEmail(email);
    if (existing) {
      return res.status(400).json({ error: "Este e-mail já está cadastrado." });
    }
    
    const newUser = await localUsersService.create({ 
      id: `lu-${Date.now()}`, 
      email, 
      password, 
      isAdmin: isAdmin || false 
    });
    
    res.json({ id: newUser.id, email: newUser.email, isAdmin: newUser.is_admin });
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao criar usuário." });
  }
});

app.delete("/api/admin/users/:id", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const requesterId = (req as any).tokenUser?.id || (req.session as any)?.localUser?.id;
    if (req.params.id === requesterId) return res.status(400).json({ error: "Você não pode excluir sua própria conta." });
    await localUsersService.deleteById(req.params.id);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao excluir usuário." });
  }
});

app.patch("/api/admin/users/:id/permissions", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { permissions } = req.body;
    if (!permissions || typeof permissions !== "object") {
      return res.status(400).json({ error: "Permissões inválidas." });
    }
    await localUsersService.updatePermissions(req.params.id, permissions);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao salvar permissões." });
  }
});

app.patch("/api/admin/users/:id/profile", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { nome, creci, telefone, assinaturaUrl, logoUrl, assinaturaReciboUrl } = req.body;
    const upd: Record<string, unknown> = { nome, creci, telefone };
    if (assinaturaUrl !== undefined) upd.assinaturaUrl = assinaturaUrl;
    if (logoUrl !== undefined) upd.logoUrl = logoUrl;
    if (assinaturaReciboUrl !== undefined) upd.assinaturaReciboUrl = assinaturaReciboUrl;
    await localUsersService.updateProfile(req.params.id, upd as any);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao salvar perfil." });
  }
});

// --- Migração de dados legados (userId individual → "shared") ---
app.post("/api/admin/migrate-to-shared", isAuthenticated, isAdminUser, async (_req: any, res) => {
  try {
    const SHARED = "shared";
    const moved = { empreendimentos: 0, clientes: 0, vendas: 0, config: 0 };

    const oldDevs = await db.select().from(empreendimentos).where(ne(empreendimentos.userId, SHARED));
    for (const row of oldDevs) {
      await db.insert(empreendimentos).values({ id: row.id, userId: SHARED, data: row.data }).onConflictDoUpdate({ target: empreendimentos.id, set: { data: row.data } });
      await db.delete(empreendimentos).where(and(eq(empreendimentos.id, row.id), ne(empreendimentos.userId, SHARED)));
      moved.empreendimentos++;
    }

    const oldClients = await db.select().from(clientes).where(ne(clientes.userId, SHARED));
    for (const row of oldClients) {
      await db.insert(clientes).values({ id: row.id, userId: SHARED, data: row.data }).onConflictDoUpdate({ target: clientes.id, set: { data: row.data } });
      await db.delete(clientes).where(and(eq(clientes.id, row.id), ne(clientes.userId, SHARED)));
      moved.clientes++;
    }

    const oldVendas = await db.select().from(vendas).where(ne(vendas.userId, SHARED));
    for (const row of oldVendas) {
      await db.insert(vendas).values({ id: row.id, userId: SHARED, data: row.data }).onConflictDoUpdate({ target: vendas.id, set: { data: row.data } });
      await db.delete(vendas).where(and(eq(vendas.id, row.id), ne(vendas.userId, SHARED)));
      moved.vendas++;
    }

    const sharedConfig = await db.select().from(appConfig).where(eq(appConfig.userId, SHARED));
    if (sharedConfig.length === 0) {
      const oldConfigs = await db.select().from(appConfig).where(ne(appConfig.userId, SHARED));
      if (oldConfigs.length > 0) {
        await db.insert(appConfig).values({ userId: SHARED, data: oldConfigs[0].data }).onConflictDoUpdate({ target: appConfig.userId, set: { data: oldConfigs[0].data } });
        moved.config = oldConfigs.length;
      }
    }

    res.json({ ok: true, moved });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro na migração." });
  }
});

// --- Empreendimentos ---
// Dados compartilhados entre todos os usuários da empresa (sem filtro por userId)
const SHARED_USER = "shared";

app.get("/api/empreendimentos", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const ids = idsDaQuery(req);
    // Com ?ids= o banco manda só os pedidos (antes vinham todos e sobravam).
    const filtradas = ids
      ? ids.length ? await db.select({ id: empreendimentos.id, data: empreendimentos.data }).from(empreendimentos).where(and(eq(empreendimentos.userId, SHARED_USER), inArray(empreendimentos.id, ids))) : []
      : await executorEmpreendimentos.listar(SHARED_USER);
    // LISTA LEVE (21/12/2026): sem as imagens de mapa em base64 — elas só
    // são usadas quando aquele mapa abre (GET /:id/mapa, sob demanda).
    // O `_versao` vai junto: é ele que a tela declara ao gravar.
    res.json(filtradas.map((r: any) => empreendimentoParaLista({ ...r.data, id: r.id })));
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch empreendimentos" });
  }
});

// Campos de imagem de UM empreendimento, sob demanda (a lista não os
// carrega mais — ver empreendimentoParaLista em server/listasLeves).
app.get("/api/empreendimentos/:id/mapa", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const data = await executorEmpreendimentos.ler(req.params.id, SHARED_USER);
    if (!data) return res.status(404).json({ error: "Empreendimento não encontrado" });
    res.json(camposImagemDoEmpreendimento(data as any));
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch mapa do empreendimento" });
  }
});

// POST da lista — Etapa 1 (trava de versão): transação real (tudo ou
// nada), diff canônico (item igual ao banco não regrava nem sobe a
// versão) e CAS por item alterado. Salvar NUNCA apaga: quem ficou
// fora da lista continua no banco (correção de 25/12/2026); excluir
// é só pela rota DELETE /api/empreendimentos/:id. A resposta traz as
// versões finais pra tela adotar e não cair em autoconflito.
app.post("/api/empreendimentos", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const items: any[] = Array.isArray(req.body) ? req.body : [];
    const versoes = await executorEmpreendimentos.transacao(async (tx) => {
      const existing = await tx.listar(SHARED_USER);
      const existingData = new Map(existing.map((e: any) => [e.id, e.data]));
      const finais: Record<string, number> = {};
      // Pré-conferência de TODOS antes da primeira escrita.
      const plano: Array<{ item: any; dataFinal: any; esperada: number; atual: any }> = [];
      for (const item of items) {
        if (!item?.id) throw new ErroTravaVersao(400, { ok: false, error: "Item sem id na lista de empreendimentos." });
        const esperada = versaoDoPedido(item);
        if (esperada === null) throw new ErroTravaVersao(400, corpoSemVersao(item.id));
        const atual = existingData.get(item.id) ?? null;
        // Item vindo de uma lista leve não traz as imagens em base64: sem
        // esta preservação, o salvamento em lote apagaria a imagem salva.
        const dataFinal = preservarCamposPesados(item, atual, CAMPOS_IMAGEM_DEV);
        if (atual && mesmoConteudo(dataFinal, atual)) {
          finais[item.id] = versaoDoRegistro(atual);
          continue;
        }
        if (atual && versaoDoRegistro(atual) !== esperada) {
          throw new ErroTravaVersao(409, corpoConflito(item.id, versaoDoRegistro(atual)));
        }
        if (!atual && esperada !== 0) {
          throw new ErroTravaVersao(409, corpoConflito(item.id, null));
        }
        plano.push({ item, dataFinal, esperada, atual });
      }
      for (const passo of plano) {
        const r = await gravarComTrava(tx, {
          id: passo.item.id,
          userId: SHARED_USER,
          dados: passo.dataFinal,
          versaoEsperada: passo.esperada,
          permitirCriar: true,
        });
        if (!r.ok) {
          throw new ErroTravaVersao(
            409,
            corpoConflito(passo.item.id, r.motivo === "conflito" ? r.versaoAtual : null)
          );
        }
        finais[passo.item.id] = r.versao;
      }
      return finais;
    });
    res.json({ ok: true, versoes });
  } catch (e: any) {
    if (e instanceof ErroTravaVersao) return res.status(e.status).json(e.corpo);
    res.status(500).json({ error: e?.message || "Failed to save empreendimentos" });
  }
});

// --- Clientes ---
app.get("/api/clientes", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const ids = idsDaQuery(req);
    const rows = ids
      ? await db.select().from(clientes).where(and(eq(clientes.userId, SHARED_USER), inArray(clientes.id, ids)))
      : await db.select().from(clientes).where(eq(clientes.userId, SHARED_USER));
    // LISTA LEVE (21/12/2026): sem o campo `fotos` (o app não o lê em
    // nenhuma tela; segue no banco e no GET /api/clientes/:id).
    res.json(rows.map((r: any) => clienteParaLista({ ...r.data, id: r.id })));
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch clientes" });
  }
});

app.post("/api/clientes", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const items: any[] = req.body;
    if (!Array.isArray(items)) return res.status(400).json({ error: "Lista de clientes inválida." });
    // SALVAR NUNCA APAGA: grava só quem veio na lista. Quem ficou fora
    // (lista incompleta ou vazia) continua no banco; excluir é só pelo
    // DELETE /api/clientes/:id. Ver server/salvarLista.ts.
    await salvarListaClientes(items, {
      listarExistentes: () => db.select().from(clientes).where(eq(clientes.userId, SHARED_USER)),
      gravar: async (id, dataFinal) => {
        await db.insert(clientes).values({ id, userId: SHARED_USER, data: dataFinal }).onConflictDoUpdate({ target: clientes.id, set: { data: dataFinal } });
      },
    }, (item, existente) => {
      // Idem empreendimentos: item de lista leve não traz `fotos` — o
      // salvamento em lote não pode apagar as fotos guardadas.
      let dataFinal = preservarCamposPesados(item, existente, CAMPOS_PESADOS_CLIENTE);
      // Corte 2: se o banco guarda REFERÊNCIA de Storage e o item traz
      // base64 (aparelho com cache velho), a referência vence — o
      // documento não volta embutido pro JSON.
      const fotosMescladas = mesclarFotosCliente(
        (dataFinal as any).fotos,
        (existente as any)?.fotos,
      );
      if (fotosMescladas) dataFinal = { ...dataFinal, fotos: fotosMescladas };
      return dataFinal;
    });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to save clientes" });
  }
});

// --- Vendas ---
app.get("/api/vendas", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const ids = idsDaQuery(req);
    const rows = ids
      ? await db.select().from(vendas).where(and(eq(vendas.userId, SHARED_USER), inArray(vendas.id, ids)))
      : await db.select().from(vendas).where(eq(vendas.userId, SHARED_USER));
    res.json(rows.map((r: any) => ({ ...r.data, id: r.id })));
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch vendas" });
  }
});

app.post("/api/vendas", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const items: any[] = req.body;
    if (!Array.isArray(items)) return res.status(400).json({ error: "Lista de vendas inválida." });
    // SALVAR NUNCA APAGA: idem clientes — quem ficou fora da lista
    // continua no banco; excluir é só pelo DELETE /api/vendas/:id.
    await salvarListaVendas(items, {
      listarExistentes: async () => [],
      gravar: async (id, data) => {
        await db.insert(vendas).values({ id, userId: SHARED_USER, data }).onConflictDoUpdate({ target: vendas.id, set: { data } });
      },
    });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to save vendas" });
  }
});

// --- Endpoints atômicos individuais (evitam sobrescrever dados entre navegadores) ---

// Upsert individual de uma venda
app.put("/api/vendas/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const item = req.body;
    if (!item || !req.params.id) return res.status(400).json({ error: "Dados inválidos." });
    const gravar = (con: any) => con.insert(vendas).values({ id: req.params.id, userId: SHARED_USER, data: item })
      .onConflictDoUpdate({ target: vendas.id, set: { data: item } });
    const [existe] = await db.select({ id: vendas.id }).from(vendas)
      .where(and(eq(vendas.id, req.params.id), eq(vendas.userId, SHARED_USER)));
    if (existe) {
      await gravar(db);
    } else {
      // Venda NOVA por aqui só vem de aparelho com o aplicativo antigo
      // aberto (o mapa que ele manda é recusado pela trava): marca o lote
      // junto. Se outra venda já segura o lote, grava só a venda, como antes.
      await comEmpreendimentoTravado(item.empreendimentoId, async (tx, dev, doDev) => {
        const r = registrarVendaComLote({
          venda: item, dev, vendas: doDev,
          usuario: getRequestUser(req)?.email || null, agora: new Date().toISOString(),
        });
        await gravar(tx);
        if (r.ok && r.dev) await gravarDevDaVenda(tx, dev, r.dev);
      });
    }
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to upsert venda" });
  }
});

// EDITAR VENDA (25/12/2026): troca de lote, valores e nome. Tudo numa
// transação com os registros lidos e travados agora — o mapa aberto no
// aparelho nunca é gravado por cima do banco.
app.post("/api/vendas/:id/editar", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { patch, antes, confirmarOcupado } = req.body || {};
    const saida = await db.transaction(async (tx) => {
      const ler = async (tabela: string, id: string) => {
        const r: any = await tx.execute(
          sql`select data from ${sql.identifier(tabela)} where id = ${id} and user_id = ${SHARED_USER} for update`
        );
        return r.rows?.[0]?.data ?? null;
      };
      // Empreendimento travado ANTES da venda: duas trocas ao mesmo tempo
      // esperam uma pela outra e a segunda já enxerga o lote ocupado.
      const [previa] = await db.select().from(vendas)
        .where(and(eq(vendas.id, req.params.id), eq(vendas.userId, SHARED_USER)));
      const devId = (previa?.data as any)?.empreendimentoId;
      const novoId = typeof patch?.empreendimentoId === "string" && patch.empreendimentoId !== devId ? patch.empreendimentoId : null;
      // Dois empreendimentos: sempre na mesma ordem, para uma edição não
      // travar a outra.
      const lidos: Record<string, any> = {};
      for (const id of [devId, novoId].filter(Boolean).sort()) lidos[id] = await ler("empreendimentos", id);
      const dev = devId ? lidos[devId] : null;
      const devNovo = novoId ? lidos[novoId] : null;
      const venda = await ler("vendas", req.params.id);
      const linhas: any = devId
        ? await tx.execute(sql`select data from vendas where user_id = ${SHARED_USER} and (data->>'empreendimentoId' = ${devId} or data->>'empreendimentoId' = ${novoId || devId})`)
        : { rows: [] };
      const r = aplicarEdicaoVenda({
        venda,
        dev,
        devNovo,
        vendas: linhas.rows.map((x: any) => x.data),
        patch: patch || {},
        antes,
        confirmarOcupado: confirmarOcupado === true,
        usuario: getRequestUser(req)?.email || null,
        agora: new Date().toISOString(),
      });
      if (r.ok === false) return { r };
      await tx.update(vendas).set({ data: r.venda })
        .where(and(eq(vendas.id, req.params.id), eq(vendas.userId, SHARED_USER)));
      if (r.dev) {
        // Trava de versão: a escrita interna também sobe o _versao,
        // senão uma tela antiga gravaria por cima sem conflito.
        r.dev = { ...r.dev, _versao: versaoDoRegistro(dev) + 1 };
        await tx.update(empreendimentos).set({ data: r.dev })
          .where(and(eq(empreendimentos.id, devId), eq(empreendimentos.userId, SHARED_USER)));
      }
      if (r.devNovo && novoId) {
        r.devNovo = { ...r.devNovo, _versao: versaoDoRegistro(devNovo) + 1 };
        await tx.update(empreendimentos).set({ data: r.devNovo })
          .where(and(eq(empreendimentos.id, novoId), eq(empreendimentos.userId, SHARED_USER)));
      }
      // Correção do nome vale também no cadastro do cliente (é dele que
      // saem o contrato e o cadastro); os demais dados não mudam.
      let cliente: any = null;
      if (r.venda.clienteNome !== venda.clienteNome && r.venda.clienteId) {
        const atual = await ler("clientes", r.venda.clienteId);
        if (atual) {
          cliente = { ...atual, nome: r.venda.clienteNome };
          await tx.update(clientes).set({ data: cliente })
            .where(and(eq(clientes.id, r.venda.clienteId), eq(clientes.userId, SHARED_USER)));
        }
      }
      return { r, cliente };
    });
    const { r } = saida;
    if (r.ok === false) return res.status(r.status).json({ error: r.erro, codigo: r.codigo });
    res.json({
      ok: true,
      venda: r.venda,
      cliente: saida.cliente ? clienteParaLista(saida.cliente) : null,
      empreendimento: r.dev ? empreendimentoParaLista(r.dev) : null,
      empreendimentoNovo: r.devNovo ? empreendimentoParaLista(r.devNovo) : null,
      trocou: r.trocou,
      liberou: r.liberou,
    });
  } catch (e: any) {
    console.error("[vendas/editar]", e?.message || e);
    res.status(500).json({ error: "Não consegui salvar a edição. Nada foi alterado." });
  }
});

// GEO CORRETOR DENTRO DO RUMO: passe de entrada para a conta com o MESMO
// e-mail do usuário logado (lido do cadastro, nunca do pedido).
app.post("/api/geo-corretor/passe", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const eu: any = await localUsersService.findById(getUserId(req));
    const email = String(eu?.email || "").trim().toLowerCase();
    if (!email) return res.status(403).json({ error: "Usuário não encontrado. Entre de novo no Rumo ao Milhão." });
    const c: any = await db.execute(sql`select telefone from portal_acessos where lower(email) = ${email} limit 2`);
    if (c.rows.length !== 1) {
      return res.status(404).json({ error: `Não há conta no Geo Corretor com o e-mail ${email}.` });
    }
    const p = novoPasse();
    await db.execute(sql`insert into portal_tokens (token_hash, tipo, telefone, expira_em)
      values (${p.hash}, 'rumo', ${c.rows[0].telefone}, ${p.expiraEm})`);
    // Passes velhos não servem para nada: limpa os de mais de um dia.
    await db.execute(sql`delete from portal_tokens where tipo = 'rumo' and expira_em < now() - interval '1 day'`);
    res.json({ passe: p.passe, url: process.env.GEO_CORRETOR_URL || GEO_CORRETOR_URL });
  } catch (e: any) {
    console.error("[geo-corretor/passe]", e?.message || e);
    res.status(500).json({ error: "Não consegui abrir o Geo Corretor agora. Tente de novo." });
  }
});

// MAPA DE RESERVAS: tabela própria, só mudanças — nunca grava no
// empreendimento (o mapa oficial fica como está).
const paraTelaMapaReservas = (x: any) => ({
  empreendimentoId: x.empreendimento_id,
  ligado: !!x.ligado,
  lotes: x.lotes || {},
  config: normalizarConfigMapa(x.config),
});
app.get("/api/mapas-reserva", isAuthenticated, isAdminUser, async (_req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const r: any = await db.execute(sql`select empreendimento_id, ligado, lotes, config from mapas_reserva`);
    res.json(r.rows.map(paraTelaMapaReservas));
  } catch (e: any) {
    res.status(500).json({ error: "Não consegui carregar os mapas de reservas." });
  }
});
app.patch("/api/mapas-reserva/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    // Por enquanto só o ADM (Rafael, 25/12/2026).
    const eu: any = await localUsersService.findById(getUserId(req)).catch(() => null);
    if (!eu?.is_admin) {
      return res.status(403).json({ error: "O Mapa de reservas é só para o administrador." });
    }
    const id = String(req.params.id);
    const saida = await db.transaction(async (tx) => {
      const [dev] = await tx.select().from(empreendimentos)
        .where(and(eq(empreendimentos.id, id), eq(empreendimentos.userId, SHARED_USER)));
      if (!dev) return null;
      await tx.execute(sql`insert into mapas_reserva (empreendimento_id) values (${id}) on conflict do nothing`);
      const r: any = await tx.execute(sql`select ligado, lotes, config from mapas_reserva where empreendimento_id = ${id} for update`);
      const novo = aplicarMudanca(r.rows[0], req.body || {}, dev.data);
      const g: any = await tx.execute(
        sql`update mapas_reserva set ligado = ${novo.ligado}, lotes = ${JSON.stringify(novo.lotes)}::jsonb,
              config = ${JSON.stringify(novo.config)}::jsonb,
              versao = versao + 1, atualizado_em = now(), atualizado_por = ${getRequestUser(req)?.email || null}
            where empreendimento_id = ${id} returning empreendimento_id, ligado, lotes, config`
      );
      return { mapa: paraTelaMapaReservas(g.rows[0]), recusados: novo.recusados };
    });
    if (!saida) return res.status(404).json({ error: "Empreendimento não encontrado." });
    res.json(saida);
  } catch (e: any) {
    console.error("[mapas-reserva]", e?.message || e);
    res.status(500).json({ error: "Não consegui salvar. Nada foi alterado." });
  }
});

// Grupos onde o mapa deste empreendimento roda (pro cartão do Mapa de
// reservas dizer "Grupo deste mapa: ..."). Leitura só, admin.
app.get("/api/mapas-reserva/:id/grupos", isAuthenticated, isAdminUser, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const supabase = clienteServicoSupabase();
    const dono = await resolverUsuarioDonoMonitoramento().catch(() => null);
    if (!supabase || !dono) return res.json({ grupos: [], nomeGrupo: "" });
    const cfg = (await lerConfigCompartilhada()) || {};
    const g = await gruposDoEmpreendimento(supabase, dono, String(req.params.id), cfg);
    res.json({ grupos: g.jids.map((j) => ({ jid: j, nome: g.nomes[j] || "" })), nomeGrupo: g.nomeGrupo });
  } catch (e: any) {
    console.error("[mapas-reserva/grupos]", e?.message || e);
    res.json({ grupos: [], nomeGrupo: "" });
  }
});

// Histórico das conversas de cadastro: cada um só vê as próprias.
app.get("/api/conversas", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const tipo = String(req.query.tipo || "");
    if (!(TIPOS_CONVERSA as readonly string[]).includes(tipo)) return res.status(400).json({ error: "Tipo inválido." });
    const r: any = await db.execute(
      sql`select data from conversas_cadastro where user_id = ${String(getUserId(req))} and tipo = ${tipo}
          order by data->>'salvaEm' desc limit ${LIMITE_CONVERSAS}`
    );
    res.json(r.rows.map((x: any) => x.data));
  } catch (e: any) {
    res.status(500).json({ error: "Não consegui carregar o histórico." });
  }
});

app.put("/api/conversas/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const c = limparConversaRecebida(req.params.id, req.body, new Date().toISOString());
    if (!c) return res.status(400).json({ error: "Conversa inválida." });
    await db.execute(
      sql`insert into conversas_cadastro (id, user_id, tipo, data)
          values (${c.id}, ${String(getUserId(req))}, ${c.tipo}, ${JSON.stringify(c)}::jsonb)
          on conflict (user_id, id) do update set data = excluded.data`
    );
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: "Não consegui guardar a conversa." });
  }
});

// Delete individual de uma venda
// VENDA E LOTE JUNTOS (25/12/2026): lê o cadastro e as vendas travados,
// confere o lote como está AGORA e grava os dois na mesma transação.
async function comEmpreendimentoTravado(
  devId: string | undefined,
  fn: (tx: any, dev: any | null, vendasDoDev: any[]) => Promise<any>,
) {
  return db.transaction(async (tx: any) => {
    let dev: any = null;
    let doDev: any[] = [];
    if (devId) {
      const r: any = await tx.execute(sql`select data from empreendimentos where id = ${devId} and user_id = ${SHARED_USER} for update`);
      dev = r.rows?.[0]?.data ?? null;
      const v: any = await tx.execute(sql`select data from vendas where user_id = ${SHARED_USER} and data->>'empreendimentoId' = ${devId}`);
      doDev = v.rows.map((x: any) => x.data);
    }
    return fn(tx, dev, doDev);
  });
}
async function gravarDevDaVenda(tx: any, dev: any, novo: any) {
  const data = { ...novo, _versao: versaoDoRegistro(dev) + 1 };
  await tx.update(empreendimentos).set({ data })
    .where(and(eq(empreendimentos.id, dev.id), eq(empreendimentos.userId, SHARED_USER)));
  return empreendimentoParaLista(data);
}

app.post("/api/vendas/registrar", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { venda, conhecidas, situacaoVista, origem } = req.body || {};
    if (!venda?.id) return res.status(400).json({ error: "Venda sem dados." });
    const saida = await comEmpreendimentoTravado(venda.empreendimentoId, async (tx, dev, doDev) => {
      const r = registrarVendaComLote({
        venda, dev, vendas: doDev,
        conhecidas: Array.isArray(conhecidas) ? conhecidas : [],
        situacaoVista: situacaoVista || null,
        origem: origem === "restauracao" ? "restauracao" : "venda",
        usuario: getRequestUser(req)?.email || null,
        agora: new Date().toISOString(),
      });
      if (r.ok === false) return { r };
      await tx.insert(vendas).values({ id: venda.id, userId: SHARED_USER, data: r.venda })
        .onConflictDoUpdate({ target: vendas.id, set: { data: r.venda } });
      return { r, lista: r.dev ? await gravarDevDaVenda(tx, dev, r.dev) : null };
    });
    const { r } = saida;
    if (r.ok === false) return res.status(r.status).json({ error: r.erro, codigo: r.codigo });
    res.json({ ok: true, venda: r.venda, empreendimento: saida.lista });
  } catch (e: any) {
    console.error("[vendas/registrar]", e?.message || e);
    res.status(500).json({ error: "Não consegui salvar a venda. Nada foi gravado." });
  }
});

app.post("/api/vendas/:id/excluir", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const onde = and(eq(vendas.id, req.params.id), eq(vendas.userId, SHARED_USER));
    const [previa] = await db.select().from(vendas).where(onde);
    const devId = (previa?.data as any)?.empreendimentoId;
    const saida = await comEmpreendimentoTravado(devId, async (tx, dev, doDev) => {
      const venda = devId ? doDev.find((v) => v.id === req.params.id) ?? null : (previa?.data as any) ?? null;
      const r = excluirVendaComLote({
        venda, dev, vendas: doDev,
        liberarLote: req.body?.liberarLote === true,
        usuario: getRequestUser(req)?.email || null,
        agora: new Date().toISOString(),
      });
      if (r.ok === false) return { r };
      await tx.delete(vendas).where(onde);
      return { r, lista: r.dev ? await gravarDevDaVenda(tx, dev, r.dev) : null };
    });
    const { r } = saida;
    if (r.ok === false) return res.status(r.status).json({ error: r.erro, codigo: r.codigo });
    res.json({ ok: true, empreendimento: saida.lista, liberou: r.liberou === true });
  } catch (e: any) {
    console.error("[vendas/excluir]", e?.message || e);
    res.status(500).json({ error: "Não consegui excluir a venda. Nada foi alterado." });
  }
});

app.delete("/api/vendas/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    await db.delete(vendas).where(and(eq(vendas.id, req.params.id), eq(vendas.userId, SHARED_USER)));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to delete venda" });
  }
});

// Upsert individual de um cliente
app.get("/api/clientes/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const [row] = await db.select().from(clientes)
      .where(and(eq(clientes.id, req.params.id), eq(clientes.userId, SHARED_USER)));
    if (!row) return res.status(404).json({ error: "Cliente não encontrado" });
    // Corte 2: documentos guardados como referência de Storage PRIVADO
    // viram URL assinada de 1h — só aqui, numa rota autenticada. A
    // referência crua nunca sai como URL pública.
    let data: any = row.data;
    if (data?.fotos && temFotoStorage(data.fotos)) {
      const assinadas = await assinarFotosCliente(data.fotos, (bucket) => storageDoBucket(bucket));
      if (assinadas) data = { ...data, fotos: assinadas };
    }
    res.json(data);
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch cliente" });
  }
});

app.put("/api/clientes/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    let item = req.body;
    if (!item || !req.params.id) return res.status(400).json({ error: "Dados inválidos." });
    // Corte 2: idem POST em lote — referência de Storage vence base64
    // de cache velho, e salvamento sem `fotos` não apaga documento.
    const [existing] = await db.select().from(clientes)
      .where(and(eq(clientes.id, req.params.id), eq(clientes.userId, SHARED_USER)));
    const fotosMescladas = mesclarFotosCliente(item.fotos, (existing?.data as any)?.fotos);
    if (fotosMescladas) item = { ...item, fotos: fotosMescladas };
    await db.insert(clientes).values({ id: req.params.id, userId: SHARED_USER, data: item })
      .onConflictDoUpdate({ target: clientes.id, set: { data: item } });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to upsert cliente" });
  }
});

app.delete("/api/clientes/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    await db.delete(clientes).where(and(eq(clientes.id, req.params.id), eq(clientes.userId, SHARED_USER)));
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to delete cliente" });
  }
});

// Upsert individual de um empreendimento (sem mapaImagemBase64 — enviada via /mapa para evitar 413)
// Etapa 1: exige `_versao` no pedido e grava com CAS — versão velha
// (outra tela gravou antes) volta 409 e nada é sobrescrito. A
// proteção de imagens/campos pesados abaixo é a de sempre, intacta.
app.put("/api/empreendimentos/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const item = req.body;
    if (!item || !req.params.id) return res.status(400).json({ error: "Dados inválidos." });
    const esperada = versaoDoPedido(item);
    if (esperada === null) return res.status(400).json(corpoSemVersao(req.params.id));
    // Preservar campos pesados existentes que não vêm no payload base (stripHeavy os remove)
    let dataToSave = item;
    const existingData = await executorEmpreendimentos.ler(req.params.id, SHARED_USER);
    if (existingData) {
      const prev = existingData as any;
      // Só tratar como "recorte" quando o cliente sinaliza explicitamente essa intenção.
      // A simples presença de mapaCrop/mapaPdfUrl residual no payload NÃO pode disparar limpeza.
      const isRecortado = item.mapaRecortado === true;
      dataToSave = {
        // CRÍTICO: partir de prev. O cliente envia stripHeavy(item), que remove vários campos
        // pesados; sem o spread de prev, todo campo ausente no payload era apagado no banco.
        ...prev,
        ...item,
        // Preservar imagens se não vieram no payload
        ...((!item.mapaImagemBase64 && prev.mapaImagemBase64) ? { mapaImagemBase64: prev.mapaImagemBase64 } : {}),
        ...((!item.mapaImagemLeveBase64 && prev.mapaImagemLeveBase64) ? { mapaImagemLeveBase64: prev.mapaImagemLeveBase64 } : {}),
        ...((!item.mapaImagemMedResBase64 && prev.mapaImagemMedResBase64) ? { mapaImagemMedResBase64: prev.mapaImagemMedResBase64 } : {}),
        ...((!item.mapaImagemHighResBase64 && prev.mapaImagemHighResBase64) ? { mapaImagemHighResBase64: prev.mapaImagemHighResBase64 } : {}),
        ...((!isRecortado && !item.mapaPdfOriginalBase64 && prev.mapaPdfOriginalBase64) ? { mapaPdfOriginalBase64: prev.mapaPdfOriginalBase64 } : {}),
        // Nunca apagar uma mapaImagemUrl já salva com um payload vazio.
        ...((!item.mapaImagemUrl && prev.mapaImagemUrl) ? { mapaImagemUrl: prev.mapaImagemUrl } : {}),
        // Referências do PDF de origem — sem elas o mapa não pode ser re-renderizado.
        ...((!isRecortado && !item.mapaPdfUrl && prev.mapaPdfUrl) ? { mapaPdfUrl: prev.mapaPdfUrl } : {}),
        ...((!isRecortado && !item.mapaPdfOriginalName && prev.mapaPdfOriginalName) ? { mapaPdfOriginalName: prev.mapaPdfOriginalName } : {}),
        ...((!isRecortado && !item.mapaPdfPagina && prev.mapaPdfPagina) ? { mapaPdfPagina: prev.mapaPdfPagina } : {}),
        // CRÍTICO: preservar mapaPontos e lotesInfo — nunca apagar bolinhas!
        ...((!item.mapaPontos && prev.mapaPontos) ? { mapaPontos: prev.mapaPontos } : {}),
        ...((!item.lotesInfo && prev.lotesInfo) ? { lotesInfo: prev.lotesInfo } : {}),
      };
      if (isRecortado) {
        // CORTE NÃO-DESTRUTIVO: NÃO apagar mais os campos do PDF ao recortar
        // (antes zerava mapaPdfOriginalBase64/mapaPdfUrl/nome/página e o original
        // se perdia). O estado pré-corte fica guardado em mapaOriginalBackup.
        dataToSave.mapaRecortado = true;
      }
      // Diff canônico: conteúdo idêntico ao banco não regrava nem sobe
      // a versão (reenvio da mesma tela não vira conflito falso).
      if (mesmoConteudo(dataToSave, prev)) {
        return res.json({ ok: true, _versao: versaoDoRegistro(prev), versao: versaoDoRegistro(prev) });
      }
    }
    const r = await gravarComTrava(executorEmpreendimentos, {
      id: req.params.id,
      userId: SHARED_USER,
      dados: { ...dataToSave, id: req.params.id },
      versaoEsperada: esperada,
      permitirCriar: true,
    });
    if (!r.ok) {
      if (r.motivo === "nao-encontrado") return res.status(409).json(corpoConflito(req.params.id, null));
      return res.status(409).json(corpoConflito(req.params.id, r.versaoAtual));
    }
    res.json({ ok: true, _versao: r.versao, versao: r.versao });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to upsert empreendimento" });
  }
});

// Rota separada para mapaPontos (bolinhas) — evita 413. Com trava:
// `_versao` no corpo, CAS no UPDATE, nova versão na resposta.
// Dois modos: `mapaPontos` (a lista inteira, como sempre) ou
// `alterados` (DELTA do pacote de velocidade, 28/12/2026: só os
// pontos mudados — o servidor mescla sobre o que tem, sem tocar nos
// demais; é o que faz um toque de status custar poucos KB em vez de
// subir a lista inteira).
app.put("/api/empreendimentos/:id/pontos", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { mapaPontos, alterados } = req.body || {};
    if (!req.params.id) return res.status(400).json({ error: "ID inválido." });
    const esperada = versaoDoPedido(req.body);
    if (esperada === null) return res.status(400).json(corpoSemVersao(req.params.id));
    const existing = await executorEmpreendimentos.ler(req.params.id, SHARED_USER);
    if (!existing) return res.status(404).json({ error: "Empreendimento não encontrado." });
    const pontosFinais = Array.isArray(alterados)
      ? mesclarPontos((existing as any).mapaPontos || [], alterados)
      : mapaPontos;
    const updatedData = { ...(existing as any), mapaPontos: pontosFinais };
    if (mesmoConteudo(updatedData, existing)) {
      return res.json({ ok: true, _versao: versaoDoRegistro(existing), versao: versaoDoRegistro(existing) });
    }
    const r = await gravarComTrava(executorEmpreendimentos, {
      id: req.params.id,
      userId: SHARED_USER,
      dados: updatedData,
      versaoEsperada: esperada,
    });
    if (!r.ok) {
      if (r.motivo === "nao-encontrado") return res.status(404).json({ error: "Empreendimento não encontrado." });
      return res.status(409).json(corpoConflito(req.params.id, r.versaoAtual));
    }
    res.json({ ok: true, _versao: r.versao, versao: r.versao });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to update mapaPontos" });
  }
});

// Rota separada para lotesInfo — evita 413. Com trava (idem pontos).
// Dois modos: `lotesInfo` (o objeto inteiro, como sempre) ou
// `alterados` (DELTA: só as chaves mudadas — mescla sobre o atual).
app.put("/api/empreendimentos/:id/lotes", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { lotesInfo, alterados } = req.body || {};
    if (!req.params.id) return res.status(400).json({ error: "ID inválido." });
    const esperada = versaoDoPedido(req.body);
    if (esperada === null) return res.status(400).json(corpoSemVersao(req.params.id));
    const existing = await executorEmpreendimentos.ler(req.params.id, SHARED_USER);
    if (!existing) return res.status(404).json({ error: "Empreendimento não encontrado." });
    const infoFinal =
      alterados && typeof alterados === "object" && !Array.isArray(alterados)
        ? mesclarLotesInfo((existing as any).lotesInfo || {}, alterados)
        : lotesInfo;
    const updatedData = { ...(existing as any), lotesInfo: infoFinal };
    if (mesmoConteudo(updatedData, existing)) {
      return res.json({ ok: true, _versao: versaoDoRegistro(existing), versao: versaoDoRegistro(existing) });
    }
    const r = await gravarComTrava(executorEmpreendimentos, {
      id: req.params.id,
      userId: SHARED_USER,
      dados: updatedData,
      versaoEsperada: esperada,
    });
    if (!r.ok) {
      if (r.motivo === "nao-encontrado") return res.status(404).json({ error: "Empreendimento não encontrado." });
      return res.status(409).json(corpoConflito(req.params.id, r.versaoAtual));
    }
    res.json({ ok: true, _versao: r.versao, versao: r.versao });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to update lotesInfo" });
  }
});

// Guarda a imagem do mapa e devolve o endereço dela, sem mexer no
// cadastro (31/12/2026). O envio direto do aparelho ao Storage é recusado
// (o login do Rumo não é o do Supabase): o recorte gravava as bolinhas
// novas sobre a imagem antiga. Quem chama só grava depois de ter a URL.
app.post("/api/empreendimentos/:id/imagem-mapa", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  const bytes = dataUrlParaBytes(req.body?.imagem);
  if (!bytes || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(bytes.mime)) {
    return res.status(400).json({ error: "Imagem do mapa inválida." });
  }
  if (!(await executorEmpreendimentos.ler(req.params.id, SHARED_USER))) return res.status(404).json({ error: "Empreendimento não encontrado." });
  const url = await subirMapaParaStorage(storageDoBucket("mapas"), req.params.id, bytes);
  if (!url) return res.status(502).json({ error: "A imagem do mapa não foi guardada. Tente de novo." });
  res.json({ url });
});

// ── MINUTA do empreendimento (01/01/2027) ─────────────────────────
// Guarda o PDF da minuta no Storage (bucket `mapas`, prefixo
// `minutas/`) e devolve a referência, SEM mexer no cadastro — mesma
// filosofia da imagem-mapa acima: quem chama grava a referência no
// cadastro ao salvar o formulário. O campo `minuta` do cadastro é a
// estrutura de TODOS os empreendimentos (existentes e futuros).
let storageMinutaTeste: StorageUploader | null | undefined;
export function definirStorageMinutaParaTeste(s: StorageUploader | null) {
  storageMinutaTeste = s;
}
function storageMinutaAtual(): StorageUploader | null {
  return storageMinutaTeste !== undefined ? storageMinutaTeste : (storageDoBucket("mapas") as StorageUploader | null);
}

app.post("/api/empreendimentos/:id/minuta", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  const bytes = dataUrlParaBytes(req.body?.arquivo);
  if (!bytes || !ehPdf(bytes)) {
    return res.status(400).json({ error: "A minuta precisa ser um arquivo PDF." });
  }
  if (bytes.buffer.length > 10 * 1024 * 1024) {
    return res.status(413).json({ error: "A minuta é grande demais (máximo de 10 MB)." });
  }
  if (!(await executorEmpreendimentos.ler(req.params.id, SHARED_USER))) return res.status(404).json({ error: "Empreendimento não encontrado." });
  const r = await subirMinutaParaStorage(storageMinutaAtual(), req.params.id, bytes);
  if (!r) return res.status(502).json({ error: "A minuta não foi guardada. Tente de novo." });
  const nomeBruto = typeof req.body?.nome === "string" ? req.body.nome.trim() : "";
  res.json({
    url: r.url,
    path: r.path,
    nome: nomeBruto || "minuta.pdf",
    tamanho: bytes.buffer.length,
    atualizadaEm: new Date().toISOString(),
  });
});

// Upload separado da imagem do mapa (evita 413 — imagens base64 podem ter vários MB)
// Com trava: `_versao` no corpo; versão velha é recusada ANTES da
// conversão pra Storage e de novo no CAS do UPDATE.
app.put("/api/empreendimentos/:id/mapa", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const {
      mapaImagemBase64,
      mapaImagemUrl,
      mapaPdfUrl,
      mapaPdfOriginalBase64,
      mapaPdfOriginalName,
      mapaPdfPagina,
      mapaRecortado,
      mapaCrop,
      mapaOrientacao,
      mapaMarkerReferenceWidth,
      mapaImagemNaturalWidth,
      mapaImagemNaturalHeight,
      mapaOriginalBackup,
      mapaOriginal,
      mapaMarkerSizePercent,
      mapaEnquadramento,
    } = req.body || {};
    if (!req.params.id) return res.status(400).json({ error: "ID inválido." });
    const esperada = versaoDoPedido(req.body);
    if (esperada === null) return res.status(400).json(corpoSemVersao(req.params.id));
    const existing = await executorEmpreendimentos.ler(req.params.id, SHARED_USER);
    if (!existing) return res.status(404).json({ error: "Empreendimento não encontrado." });
    if (versaoDoRegistro(existing) !== esperada) {
      return res.status(409).json(corpoConflito(req.params.id, versaoDoRegistro(existing)));
    }
    // CORTE 1 DO EGRESS: imagem/PDF que chega em base64 (fallback do
    // aparelho quando o upload direto falha) é convertido pro Storage
    // AQUI — o JSON guarda só a URL, nunca mais o base64. Se a
    // conversão falhar, os campos seguem como vieram (não perder mapa).
    const conv = await converterCamposImagemParaStorage(
      storageDoBucket("mapas"),
      req.params.id,
      { mapaImagemBase64, mapaImagemUrl, mapaPdfOriginalBase64, mapaPdfUrl },
    );
    const imgBase64Final = conv.campos.mapaImagemBase64;
    const imgUrlFinal = conv.campos.mapaImagemUrl;
    const pdfBase64Final = conv.campos.mapaPdfOriginalBase64;
    const pdfUrlFinal = conv.campos.mapaPdfUrl;
    const converteuImg = conv.convertidos.includes("mapaImagemBase64");
    const converteuPdf = conv.convertidos.includes("mapaPdfOriginalBase64");
    // CORTE NÃO-DESTRUTIVO: aplica só os campos enviados e NUNCA apaga os campos
    // do PDF por causa de um recorte. mapaOriginalBackup guarda o estado pré-corte
    // (imagem original + pontos originais) para reeditar/restaurar.
    const updatedData = {
      ...(existing as any),
      ...(mapaImagemBase64 !== undefined ? { mapaImagemBase64: imgBase64Final ?? null } : {}),
      ...((mapaImagemUrl !== undefined || converteuImg) ? { mapaImagemUrl: imgUrlFinal } : {}),
      ...((mapaPdfUrl !== undefined || converteuPdf) ? { mapaPdfUrl: pdfUrlFinal } : {}),
      ...(mapaPdfOriginalBase64 !== undefined ? { mapaPdfOriginalBase64: pdfBase64Final } : {}),
      ...(mapaPdfOriginalName !== undefined ? { mapaPdfOriginalName } : {}),
      ...(mapaPdfPagina !== undefined ? { mapaPdfPagina } : {}),
      ...(mapaRecortado !== undefined ? { mapaRecortado } : {}),
      ...(mapaCrop !== undefined ? { mapaCrop } : {}),
      ...(mapaOrientacao !== undefined ? { mapaOrientacao } : {}),
      ...(mapaMarkerReferenceWidth !== undefined ? { mapaMarkerReferenceWidth } : {}),
      ...(mapaImagemNaturalWidth !== undefined ? { mapaImagemNaturalWidth } : {}),
      ...(mapaImagemNaturalHeight !== undefined ? { mapaImagemNaturalHeight } : {}),
      ...(mapaOriginalBackup !== undefined ? { mapaOriginalBackup } : {}),
      ...(mapaOriginal !== undefined ? { mapaOriginal } : {}),
      ...(mapaMarkerSizePercent !== undefined ? { mapaMarkerSizePercent } : {}),
      ...(mapaEnquadramento !== undefined ? { mapaEnquadramento } : {}),
    };
    if (mesmoConteudo(updatedData, existing)) {
      return res.json({ ok: true, _versao: versaoDoRegistro(existing), versao: versaoDoRegistro(existing) });
    }
    const r = await gravarComTrava(executorEmpreendimentos, {
      id: req.params.id,
      userId: SHARED_USER,
      dados: updatedData,
      versaoEsperada: esperada,
    });
    if (!r.ok) {
      if (r.motivo === "nao-encontrado") return res.status(404).json({ error: "Empreendimento não encontrado." });
      return res.status(409).json(corpoConflito(req.params.id, r.versaoAtual));
    }
    res.json({ ok: true, _versao: r.versao, versao: r.versao });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to update mapa imagem" });
  }
});

// Excluir empreendimento é SÓ por aqui (salvar nunca apaga — o POST
// da lista não exclui quem ficou fora). Não existia nesta entrada
// (produção); o server/server.ts já tinha a dele.
app.delete("/api/empreendimentos/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const excluidos = await executorEmpreendimentos.excluir(req.params.id, SHARED_USER);
    res.json({ ok: true, excluidos });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to delete empreendimento" });
  }
});

// --- Corte 3 do egress: versões leves pra sincronização delta ---
// Devolve SÓ id + md5 do JSON de cada registro (calculado pelo
// Postgres; o dado pesado não sai do banco). O cliente compara com as
// impressões guardadas e baixa, via ?ids= nas listas, só o que mudou.
// Sem esta rota, cada abertura baixava as três coleções inteiras.
app.get("/api/sync/versoes", isAuthenticated, async (_req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const hashDaTabela = (tabela: any) =>
      db
        .select({ id: tabela.id, hash: sql<string>`md5(${tabela.data}::text)` })
        .from(tabela)
        .where(eq(tabela.userId, SHARED_USER));
    const [emp, cli, ven, cfg] = await Promise.all([
      hashDaTabela(empreendimentos),
      hashDaTabela(clientes),
      hashDaTabela(vendas),
      db
        .select({ hash: sql<string>`md5(${appConfig.data}::text)` })
        .from(appConfig)
        .where(eq(appConfig.userId, SHARED_USER)),
    ]);
    res.json({
      versoes: {
        empreendimentos: montarMapaVersoes(emp as any),
        clientes: montarMapaVersoes(cli as any),
        vendas: montarMapaVersoes(ven as any),
      },
      configHash: (cfg as any)?.[0]?.hash ?? null,
    });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch sync versions" });
  }
});

// --- Config ---
// Config compartilhada entre todos (tema, configurações globais)
app.get("/api/config", isAuthenticated, async (_req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const [row] = await db.select().from(appConfig).where(eq(appConfig.userId, SHARED_USER));
    res.json(row ? row.data : { theme: "standard" });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to fetch config" });
  }
});

app.post("/api/config", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    // MERGE, nunca substituição (correção 23/12/2026): a linha 'shared'
    // do app_config guarda também chaves que são SÓ do servidor
    // (monitoramentoGruposSelecionados, monitoramentoWhatsappAceites,
    // HistAuto, Responder, GruposCache, snapshots do painel...). O
    // objeto que o app cliente envia não conhece essas chaves — gravar
    // o objeto inteiro por cima APAGAVA todas elas a cada salvamento
    // de config (era por isso que a seleção de grupos do Monitoramento
    // "salvava e depois sumia"). Agora: lê o atual, mescla com o que o
    // cliente mandou (chave do cliente vence na chave dele) e grava o
    // mesclado, preservando o que o cliente não conhece.
    const [row] = await db.select().from(appConfig).where(eq(appConfig.userId, SHARED_USER));
    const atual: Record<string, any> =
      row?.data && typeof row.data === "object" ? (row.data as Record<string, any>) : {};
    const parcial: Record<string, any> =
      req.body && typeof req.body === "object" ? req.body : {};
    const mesclado = { ...atual, ...parcial };
    await db.insert(appConfig).values({ userId: SHARED_USER, data: mesclado }).onConflictDoUpdate({ target: appConfig.userId, set: { data: mesclado } });
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to save config" });
  }
});

// --- Recibo: numeração sequencial ---
// Contador persistido na config compartilhada (reciboContador). Cada
// chamada reserva o próximo número (000001, 000002, ...) — o front
// guarda o número na venda (numeroRecibo) pra reimpressões manterem
// o mesmo número.
app.post("/api/recibo/proximo-numero", isAuthenticated, async (_req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const [row] = await db.select().from(appConfig).where(eq(appConfig.userId, SHARED_USER));
    const cfg: any = row?.data && typeof row.data === "object" ? { ...row.data } : {};
    const atual = Number.isFinite(Number(cfg.reciboContador)) ? Number(cfg.reciboContador) : 0;
    const proximo = atual + 1;
    cfg.reciboContador = proximo;
    await db.insert(appConfig).values({ userId: SHARED_USER, data: cfg }).onConflictDoUpdate({ target: appConfig.userId, set: { data: cfg } });
    res.json({ numero: String(proximo).padStart(6, "0") });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Failed to allocate receipt number" });
  }
});

// --- Gemini ---
app.post("/api/gemini/extract-sale", isAuthenticated, async (req, res) => {
  try {
    const { rawText } = req.body;
    const data = await chamarGemini({
        contents: [{ role: "user", parts: [{ text: `Extraia os dados do texto abaixo e responda SOMENTE em JSON puro, sem markdown, sem explicações, no formato: {"nomeComprador":"","cpf":"","rg":"","nascimento":"YYYY-MM-DD ou vazio","estadoCivil":"","profissao":"","nacionalidade":"","endereco":"","numero":"","bairro":"","cidade":"","estado":"","cep":"","telefone1":"","telefone2":"","numeroLote":"","quadra":"","valorLote":null,"valorEntrada":null,"quantidadeParcelas":null,"valorParcela":null,"dataVencimento":"YYYY-MM-DD ou vazio","vendedor":""}. IMPORTANTE: nascimento e dataVencimento devem estar no formato YYYY-MM-DD. Campos não encontrados retorne "" ou null.\n\nTexto:\n${rawText}` }] }],
      }, "extract-sale", res);
    if (data === null) return;
    res.json(safeParseJson(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}"));
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post("/api/gemini/smart-paste", isAuthenticated, async (req, res) => {
  try {
    const { rawText } = req.body;
    if (!rawText?.trim()) return res.status(400).json({ error: "Texto vazio." });
    const data = await chamarGemini({
        contents: [{ role: "user", parts: [{ text: `Extraia os dados do texto abaixo e retorne APENAS um JSON válido, sem markdown, sem explicação.\n\nTexto:\n${rawText}\n\nRetorne exatamente neste formato:\n{"nome":"","nacionalidade":"","rg":"","cpf":"","estadoCivil":"","profissao":"","nascimento":"YYYY-MM-DD","endereco":"","numero":"","bairro":"","cidade":"","estado":"","cep":"","telefone1":"","telefone2":"","lote":"","quadra":"","empreendimento":"","valorTotal":0,"entrada":0,"numeroParcelas":0,"valorParcela":0,"diaVencimento":""}` }] }],
      }, "smart-paste", res);
    if (data === null) return;
    res.json(safeParseJson(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}"));
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

app.post("/api/gemini/extract-files", isAuthenticated, async (req, res) => {
  try {
    const { files } = req.body;
    if (!files?.length)
      return res.status(400).json({ error: "Nenhum arquivo enviado" });
    const parts: any[] = files.map((f: any) => ({ inlineData: { mimeType: f.mimeType, data: f.base64 } }));
    parts.push({ text: `Extraia os dados dos documentos e responda SOMENTE em JSON puro, sem markdown, no formato: {"nomeComprador":"","cpf":"","rg":"","nascimento":"YYYY-MM-DD ou vazio","estadoCivil":"","profissao":"","nacionalidade":"","endereco":"","numero":"","bairro":"","cidade":"","estado":"","cep":"","telefone1":"","telefone2":"","numeroLote":"","quadra":"","valorLote":null,"valorEntrada":null,"quantidadeParcelas":null,"valorParcela":null,"dataVencimento":"YYYY-MM-DD ou vazio","vendedor":""}. Campos não encontrados: "" ou null.` });
    const data = await chamarGemini({ contents: [{ role: "user", parts }] }, "extract-files", res, GEMINI_MODELOS_EXTRACAO);
    if (data === null) return;
    res.json(safeParseJson(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}"));
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// Transcrição de áudio (Groq/Whisper — mesma solução do CRM Rafa Arts).
// Recebe a gravação em base64 e devolve SÓ o texto: { text }. A extração dos
// campos do cadastro acontece no front, a partir do texto, como se o usuário
// tivesse digitado. Sem GROQ_API_KEY no ambiente, responde o erro claro de
// chave ausente — nunca finge uma transcrição.
app.post("/api/transcrever-audio", isAuthenticated, async (req, res) => {
  try {
    const { base64, mimeType } = req.body || {};
    if (!base64) return res.status(400).json({ error: "Nenhum áudio enviado" });
    const buffer = Buffer.from(String(base64), "base64");
    if (!buffer.length) return res.status(400).json({ error: "Nenhum áudio enviado" });
    const text = await transcreverAudioGroq(buffer, mimeType || "audio/webm");
    res.json({ text });
  } catch (err: any) {
    if (err instanceof ErroTranscricao) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("Transcrever áudio error:", err?.message || err);
    res.status(500).json({ error: "Erro interno ao transcrever o áudio." });
  }
});

app.post("/api/mapa-limpo/ler", isAuthenticated, rotaLerMapa);

app.post("/api/gemini/analyze-map", isAuthenticated, async (req, res) => {
  try {
    const { base64Data, mimeType } = req.body;
    const data = await chamarGemini({
        contents: [{ role: "user", parts: [
          { inlineData: { mimeType, data: base64Data } },
          { text: `Analise este mapa de loteamento e extraia as informações de lotes, quadras e ruas. Retorne APENAS JSON puro (sem markdown): {"lotes":[{"quadra":"A","lote":"01","rua":"Nome da Rua"}],"totalLotes":0,"ruasEncontradas":["Rua 1"]}` },
        ]}],
      }, "analyze-map", res);
    if (data === null) return;
    res.json(safeParseJson(data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}"));
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- Contrato ---
// ── ROTAS PÚBLICAS (SEM AUTH) — RESERVA DE CLIENTES ──

// Dados públicos do empreendimento
app.get('/api/publico/empreendimento/:id', async (req: any, res: any) => {
  try {
    const empId = req.params.id;
    // Buscar direto por ID (PK = ID do empreendimento)
    let empRows = await db.select().from(empreendimentos).where(eq(empreendimentos.id, empId));
    if (!empRows.length) {
      const all = await db.select().from(empreendimentos);
      const found = all.find((e: any) => e.data && (e.data as any).id === empId);
      if (found) empRows = [found];
    }
    if (!empRows.length) return res.status(404).json({ error: 'Empreendimento nao encontrado: ' + empId });
    const emp = empRows[0];
    // Dados do empreendimento ficam em emp.data (jsonb)
    const empData = (emp as any).data || {};
    const pontos: any[] = empData.mapaPontos || [];
    const lotesInfo: any = empData.lotesInfo || {};
    const allVendas = await db.select().from(vendas);
    const vendasEmp = allVendas.filter((v: any) => {
      const vData = v.data || v;
      return String(vData.empreendimentoId || v.empreendimentoId) === empId && vData.status !== 'cancelado';
    });
    const pontosPublicos = pontos.map((p: any) => {
      const venda = vendasEmp.find((v: any) => {
        const vd = v.data || v;
        return String(vd.quadra) === String(p.quadra) &&
          (String(vd.numeroLote) === String(p.lote) || String(vd.lote) === String(p.lote));
      });
      const vd = venda ? (venda.data || venda) : null;
      const infoKey = p.quadra + '-' + p.lote;
      const info = lotesInfo[infoKey] || {};
      return {
        id: p.id, quadra: p.quadra, lote: p.lote || p.numeroLote,
        xPercent: p.xPercent, yPercent: p.yPercent,
        status: vd ? (vd.status === 'rascunho' ? 'reservado' : 'vendido') : (p.status || 'disponivel'),
        preco: info.preco || 0,
        valorEntrada: info.entrada || 0,
        quantidadeParcelas: info.parcelas || 0,
        valorParcela: info.parcelas > 0 ? Math.round((info.preco - info.entrada) / info.parcelas) : 0,
      };
    });
    res.json({
      id: emp.id, nome: (emp as any).nome, cidade: (emp as any).cidade, estado: (emp as any).estado,
      mapaImagemUrl: empData.mapaImagemUrl || '',
      mapaImagemBase64: empData.mapaImagemLeveBase64 || empData.mapaImagemBase64 || '',
      totalLotes: (emp as any).totalLotes,
      pontos: pontosPublicos,
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});




// ── NORMALIZAR CIDADES DOS EMPREENDIMENTOS ───────────────────────────────────
app.post('/api/admin/normalizar-cidades', isAuthenticated, async (_req: any, res: any) => {
  try {
    const rows = await db.select().from(empreendimentos);
    let atualizados = 0;
    for (const emp of rows) {
      const d = (emp as any).data || {};
      const cidadeOriginal = (d.cidade || '').trim();
      let cidadeNova = cidadeOriginal;
      const lower = cidadeOriginal.toLowerCase();
      if (lower.includes('santar')) cidadeNova = 'Santarém';
      else if (lower.includes('alenq')) cidadeNova = 'Alenquer';
      else if (lower.includes('monte')) cidadeNova = 'Monte Alegre';
      
      if (cidadeNova !== cidadeOriginal) {
        await db.update(empreendimentos)
          .set({ data: { ...d, cidade: cidadeNova, estado: 'Pará', _versao: versaoDoRegistro(d) + 1 } as any })
          .where(eq(empreendimentos.id, emp.id));
        console.log(`[normalizar] ${d.nome}: "${cidadeOriginal}" → "${cidadeNova}"`);
        atualizados++;
      }
    }
    res.json({ ok: true, atualizados, total: rows.length });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ── CONVERTER BASE64 → SUPABASE STORAGE ─────────────────────────────────────
app.post('/api/admin/converter-mapa-base64/:id', async (req: any, res: any) => {
  try {
    const empId = req.params.id;
    const rows = await db.select().from(empreendimentos).where(eq(empreendimentos.id, empId));
    if (!rows.length) return res.status(404).json({ error: 'Empreendimento não encontrado' });
    
    const emp = rows[0];
    const d = (emp as any).data || {};
    
    // Verificar se já tem URL do Supabase
    if (d.mapaImagemUrl && d.mapaImagemUrl.includes('supabase.co')) {
      return res.json({ ok: true, msg: 'Já tem URL do Supabase', url: d.mapaImagemUrl });
    }
    
    // Pegar Base64
    const base64 = d.mapaImagemBase64 || d.mapaImagemLeveBase64 || '';
    if (!base64 || !base64.startsWith('data:')) {
      return res.status(400).json({ error: 'Sem imagem Base64 para converter' });
    }
    
    // Extrair tipo e dados
    const match = base64.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return res.status(400).json({ error: 'Base64 inválido' });
    
    const mimeType = match[1];
    const imgBuffer = Buffer.from(match[2], 'base64');
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
    const nome = `${empId}_${Date.now()}.${ext}`;
    
    // Upload para Supabase via API REST
    const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://uftxcwcryqpkfdfxzlno.supabase.co';
    const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || '';
    
    const uploadUrl = `${SUPABASE_URL}/storage/v1/object/mapas/${nome}`;
    const fetch = (await import('node-fetch')).default as any;
    const uploadResp = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': mimeType,
        'x-upsert': 'true',
      },
      body: imgBuffer,
    });
    
    if (!uploadResp.ok) {
      const errText = await uploadResp.text();
      return res.status(502).json({ error: 'Upload Supabase falhou: ' + errText });
    }
    
    const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/mapas/${nome}`;
    
    // Salvar URL no banco e limpar Base64
    const newData = {
      ...d,
      _versao: versaoDoRegistro(d) + 1,
      mapaImagemUrl: publicUrl,
      mapaImagemBase64: null,
      mapaImagemLeveBase64: null,
    };
    
    await db.update(empreendimentos)
      .set({ data: newData as any })
      .where(eq(empreendimentos.id, empId));
    
    console.log(`[converter] ${d.nome || empId}: Base64 → Supabase OK: ${publicUrl}`);
    res.json({ ok: true, url: publicUrl, tamanho: imgBuffer.length });
  } catch (e: any) {
    console.error('[converter]', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── DIAGNÓSTICO PÚBLICO ─────────────────────────────────────────────────────
app.get('/api/publico/diagnostico/:id', async (req: any, res: any) => {
  try {
    const empId = req.params.id;
    const rows = await db.select().from(empreendimentos).where(eq(empreendimentos.id, empId));
    if (!rows.length) {
      const all = await db.select({ id: empreendimentos.id }).from(empreendimentos);
      return res.json({ encontrado: false, empId, idsNobanco: all.map((e:any) => e.id) });
    }
    const emp = rows[0];
    const d = (emp as any).data || {};
    return res.json({
      encontrado: true,
      empId,
      nome: d.nome,
      temMapaUrl: !!d.mapaImagemUrl,
      mapaUrl: d.mapaImagemUrl ? d.mapaImagemUrl.substring(0, 80) + '...' : null,
      temBase64: !!d.mapaImagemBase64,
      totalPontos: (d.mapaPontos || []).length,
    });
  } catch(e: any) { res.status(500).json({ error: e.message }); }
});

// ── PROXY DE IMAGEM DO MAPA (evita CORS) ────────────────────────────────────
app.get('/api/publico/mapa-imagem/:id', async (req: any, res: any) => {
  try {
    const empId = req.params.id;
    const rows = await db.select().from(empreendimentos).where(eq(empreendimentos.id, empId));
    if (!rows.length) return res.status(404).send('Não encontrado');
    const d = (rows[0] as any).data || {};
    const url = d.mapaImagemUrl || '';
    const base64Data = d.mapaImagemBase64 || d.mapaImagemLeveBase64 || '';
    if (!url && !base64Data) return res.status(404).send('Sem imagem de mapa');
    // Se tem URL do Supabase, fazer proxy
    if (url) {
      const https = await import('https');
      const http = await import('http');
      const client = url.startsWith('https') ? https : http;
      client.get(url, (imgResp: any) => {
        res.setHeader('Content-Type', imgResp.headers['content-type'] || 'image/webp');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        imgResp.pipe(res);
      }).on('error', (e: any) => res.status(502).send(e.message));
      return;
    }
    // Servir Base64 diretamente
    const match = base64Data.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return res.status(500).send('Base64 invalido');
    const imgBuffer = Buffer.from(match[2], 'base64');
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(imgBuffer);
    return;
  } catch(e: any) { res.status(500).send(e.message); }
});

// ── PÁGINA DE EMBED DO MAPA ─────────────────────────────────────────────────
// Uso: <iframe src="https://rumoaomilhao.imb.br/mapa/ID_EMPREENDIMENTO" />
// Ou acesso direto: https://rumoaomilhao.imb.br/mapa/ID_EMPREENDIMENTO
app.get('/mapa/:id', async (req: any, res: any) => {
  try {
    const empId = req.params.id;
    const modoReserva = req.query.reserva === '1';

    // Buscar empreendimento
    let empRows = await db.select().from(empreendimentos).where(eq(empreendimentos.id, empId));
    if (!empRows.length) {
      const all = await db.select().from(empreendimentos);
      const found = all.find((e: any) => e.data && (e.data as any).id === empId);
      if (found) empRows = [found];
    }
    if (!empRows.length) return res.status(404).send(`<h2 style="font-family:sans-serif;padding:40px">Empreendimento não encontrado: ${empId}</h2>`);

    const emp = empRows[0];
    const d = (emp as any).data || {};

    // Imagem do mapa — URL ou Base64
    const mapaUrl = d.mapaImagemUrl || '';
    const base64Raw = d.mapaImagemBase64 || d.mapaImagemLeveBase64 || '';
    // Usar proxy para ambos os casos
    const imgSrc = mapaUrl ? `/api/publico/mapa-imagem/${empId}` : (base64Raw ? `/api/publico/mapa-imagem/${empId}` : '');

    if (!imgSrc) {
      return res.status(404).send('<h2 style="font-family:sans-serif;padding:40px;color:#ef4444">Nenhuma imagem de mapa cadastrada. Faça upload no painel.</h2>');
    }

    const pontos: any[] = d.mapaPontos || [];
    const nomeEmp = d.nome || 'Empreendimento';
    const disponiveis = pontos.filter((p: any) => !p.status || p.status === 'disponivel').length;
    const total = pontos.length;
    const markerSizePct = Number(d.markerSizePercent || 100);
    const refWidth = Number(d.mapaMarkerReferenceWidth || 794);

    // Buscar vendas para status dos lotes
    const todasVendas = await db.select().from(vendas);
    const vendasEmp = todasVendas.filter((v: any) => {
      const vd = (v.data || v) as any;
      return String(vd.empreendimentoId) === empId && vd.status !== 'cancelado';
    });

    const pontosPublicos = pontos.map((p: any) => {
      const venda = vendasEmp.find((v: any) => {
        const vd = (v.data || v) as any;
        return String(vd.quadra) === String(p.quadra) && String(vd.numeroLote) === String(p.lote);
      });
      const status = venda
        ? ((venda.data || venda as any).status === 'rascunho' ? 'reservado' : 'vendido')
        : (p.status || 'disponivel');
      return { quadra: p.quadra, lote: p.lote, x: p.xPercent, y: p.yPercent, status };
    });

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"/>
<title>${nomeEmp} — Mapa de Lotes</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
  html,body{width:100%;height:100%;overflow:hidden;font-family:system-ui,sans-serif;background:#1a1a2e}
  #header{background:#1a4a1a;color:white;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0;z-index:10}
  #header h1{font-size:15px;font-weight:800;letter-spacing:-0.3px}
  #header .stats{font-size:11px;opacity:0.75}
  #legenda{display:flex;gap:14px;padding:7px 16px;background:white;border-bottom:1px solid #e2e8f0;flex-shrink:0}
  .leg{display:flex;align-items:center;gap:5px;font-size:11px;color:#475569;font-weight:600}
  .leg-dot{width:11px;height:11px;border-radius:50%;border:1.5px solid white;box-shadow:0 0 0 1px rgba(0,0,0,0.15)}
  #wrap{position:relative;flex:1;overflow:hidden;touch-action:none;cursor:grab;background:#f1f5f9}
  #wrap:active{cursor:grabbing}
  #viewport{position:absolute;top:0;left:0;transform-origin:0 0;will-change:transform}
  #mapa-img{display:block;max-width:none;user-select:none;pointer-events:none}
  #pontos{position:absolute;top:0;left:0;pointer-events:auto}
  .bolinha{position:absolute;border-radius:50%;border:2px solid white;transform:translate(-50%,-50%);box-shadow:0 1px 4px rgba(0,0,0,0.35);transition:transform 0.12s;cursor:${modoReserva ? 'pointer' : 'default'}}
  ${modoReserva ? '.bolinha.disponivel:hover{transform:translate(-50%,-50%) scale(1.4);z-index:10}' : ''}
  .disponivel{background:#2563eb}
  .reservado{background:#d97706}
  .vendido{background:#ef4444}
  .indisponivel{background:#94a3b8}
  #tooltip{position:fixed;background:rgba(15,23,42,0.92);color:white;padding:5px 10px;border-radius:8px;font-size:11px;font-weight:600;pointer-events:none;display:none;z-index:9999;white-space:nowrap;backdrop-filter:blur(4px)}
  #loading{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#64748b;gap:12px;z-index:5}
  #loading .spinner{width:36px;height:36px;border:3px solid #e2e8f0;border-top-color:#1a4a1a;border-radius:50%;animation:spin 0.8s linear infinite}
  @keyframes spin{to{transform:rotate(360deg)}}
  #footer{background:white;border-top:1px solid #e2e8f0;padding:5px 16px;font-size:10px;color:#94a3b8;text-align:center;flex-shrink:0}
  #app{display:flex;flex-direction:column;width:100%;height:100vh}
  /* Modal reserva */
  #modal-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,0.65);z-index:9999;align-items:center;justify-content:center;padding:16px}
  .modal-box{background:white;border-radius:18px;width:100%;max-width:400px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.4)}
  .modal-head{background:#1a4a1a;color:white;padding:14px 18px;display:flex;align-items:center;justify-content:space-between}
  .modal-head h3{font-size:15px;font-weight:700;margin:0}
  .modal-head p{font-size:11px;opacity:0.7;margin:3px 0 0}
  .modal-body{padding:18px}
  .field{margin-bottom:13px}
  .field label{display:block;font-size:11px;font-weight:700;color:#374151;margin-bottom:5px;text-transform:uppercase;letter-spacing:0.4px}
  .field input{width:100%;padding:10px 13px;border:1.5px solid #e5e7eb;border-radius:10px;font-size:14px;outline:none;transition:border-color 0.15s}
  .field input:focus{border-color:#1a4a1a}
  .erro{color:#ef4444;font-size:11px;margin:0 0 10px;display:none}
  .btns{display:flex;gap:10px}
  .btn-cancel{flex:1;padding:11px;border:1.5px solid #e5e7eb;border-radius:10px;background:white;font-size:13px;font-weight:600;cursor:pointer;color:#6b7280}
  .btn-ok{flex:2;padding:11px;background:#1a4a1a;color:white;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer}
  #confirmacao{display:none;text-align:center;padding:10px 0}
  #confirmacao .icon{font-size:44px;margin-bottom:10px}
  #confirmacao h3{color:#1a4a1a;font-size:17px;margin:0 0 7px}
  #confirmacao p{color:#6b7280;font-size:13px;margin:0 0 18px}
  .btn-wpp{display:block;padding:11px;background:#25D366;color:white;border-radius:10px;font-weight:700;font-size:13px;text-decoration:none;margin-bottom:8px}
  .btn-fechar{width:100%;padding:11px;background:#1a4a1a;color:white;border:none;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer}
</style>
</head>
<body>
<div id="app">
  <div id="header">
    <h1>${nomeEmp}</h1>
    <span class="stats">${disponiveis} disponíveis · ${total} lotes</span>
  </div>
  <div id="legenda">
    <div class="leg"><div class="leg-dot" style="background:#2563eb"></div>Disponível</div>
    <div class="leg"><div class="leg-dot" style="background:#d97706"></div>Reservado</div>
    <div class="leg"><div class="leg-dot" style="background:#ef4444"></div>Vendido</div>
    <div class="leg"><div class="leg-dot" style="background:#94a3b8"></div>Indisponível</div>
  </div>
  <div id="wrap">
    <div id="loading"><div class="spinner"></div><p>Carregando mapa...</p></div>
    <div id="viewport">
      <img id="mapa-img" src="${imgSrc}" alt="Mapa"/>
      <div id="pontos"></div>
    </div>
  </div>
  <div id="footer">rumoaomilhao.imb.br · Toque para ver detalhes</div>
</div>
<div id="tooltip"></div>

${modoReserva ? `
<div id="modal-overlay" style="display:none">
  <div class="modal-box">
    <div class="modal-head">
      <div><h3 id="modal-titulo">Reservar Lote</h3><p id="modal-sub"></p></div>
      <button onclick="fecharModal()" style="background:rgba(255,255,255,0.2);border:none;color:white;width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px">✕</button>
    </div>
    <div class="modal-body">
      <div id="form-res">
        <div class="field"><label>Nome completo *</label><input id="inp-nome" type="text" placeholder="Seu nome"/></div>
        <div class="field"><label>WhatsApp *</label><input id="inp-tel" type="tel" placeholder="(93) 99999-9999"/></div>
        <p class="erro" id="erro-msg"></p>
        <div class="btns">
          <button class="btn-cancel" onclick="fecharModal()">Cancelar</button>
          <button class="btn-ok" id="btn-res" onclick="enviarReserva()">Reservar</button>
        </div>
      </div>
      <div id="confirmacao">
        <div class="icon">✅</div>
        <h3>Pré-reserva confirmada!</h3>
        <p>Aguarde nosso contato para finalizar.</p>
        <a class="btn-wpp" id="btn-wpp" href="#" target="_blank">💬 Confirmar pelo WhatsApp</a>
        <button class="btn-fechar" onclick="fecharModal()">OK</button>
      </div>
    </div>
  </div>
</div>` : ''}

<script>
const PONTOS = ${JSON.stringify(pontosPublicos)};
const EMP_ID = '${empId}';
const EMP_NOME = '${nomeEmp}';
const REF_W = ${refWidth};
const MARKER_PCT = ${markerSizePct};
const MODO_RESERVA = ${modoReserva};
const WPP = '5593992332012';
const COR = {disponivel:'#2563eb',reservado:'#d97706',vendido:'#ef4444',indisponivel:'#94a3b8'};
const STATUS_LABEL = {disponivel:'Disponível',reservado:'Reservado',vendido:'Vendido',indisponivel:'Indisponível'};

const img = document.getElementById('mapa-img');
const pontosCont = document.getElementById('pontos');
const viewport = document.getElementById('viewport');
const wrap = document.getElementById('wrap');
const tooltip = document.getElementById('tooltip');
const loading = document.getElementById('loading');

// Tamanho do container
function getWrapSize() {
  return { w: wrap.offsetWidth, h: wrap.offsetHeight };
}

// Renderizar bolinhas
function renderBolinhas() {
  pontosCont.innerHTML = '';
  const imgW = img.offsetWidth;
  const imgH = img.offsetHeight;
  if (!imgW || !imgH) return;
  viewport.style.width = imgW + 'px';
  viewport.style.height = imgH + 'px';
  const pct = Math.max(40, Math.min(220, MARKER_PCT)) / 100;
  const sz = Math.max(6, Math.round(10 * (imgW / REF_W) * pct));
  PONTOS.forEach(p => {
    if (p.x == null || p.y == null) return;
    const el = document.createElement('div');
    el.className = 'bolinha ' + (p.status || 'disponivel');
    el.style.left = p.x + '%';
    el.style.top = p.y + '%';
    el.style.width = sz + 'px';
    el.style.height = sz + 'px';
    el.style.background = COR[p.status] || COR.disponivel;
    el.dataset.quadra = p.quadra;
    el.dataset.lote = p.lote;
    el.dataset.status = p.status;
    pontosCont.appendChild(el);
  });
  loading.style.display = 'none';
  // Centralizar mapa
  centralizarMapa();
}

function centralizarMapa() {
  const imgW = img.offsetWidth;
  const imgH = img.offsetHeight;
  const { w, h } = getWrapSize();
  const scaleX = w / imgW;
  const scaleY = h / imgH;
  zoom = Math.min(scaleX, scaleY, 1);
  panX = (w - imgW * zoom) / 2;
  panY = (h - imgH * zoom) / 2;
  applyTransform(false);
}

// Tooltip
pontosCont.addEventListener('mouseover', e => {
  const el = e.target.closest('.bolinha');
  if (!el) return;
  tooltip.style.display = 'block';
  tooltip.textContent = 'Q' + el.dataset.quadra + ' · L' + el.dataset.lote + ' — ' + (STATUS_LABEL[el.dataset.status] || el.dataset.status);
});
pontosCont.addEventListener('mousemove', e => {
  tooltip.style.left = (e.clientX + 14) + 'px';
  tooltip.style.top = (e.clientY - 12) + 'px';
});
pontosCont.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });

// Clique (só se MODO_RESERVA)
if (MODO_RESERVA) {
  pontosCont.addEventListener('click', e => {
    const el = e.target.closest('.bolinha');
    if (!el) return;
    tooltip.style.display = 'none';
    if (el.dataset.status === 'disponivel') {
      abrirFormulario(el.dataset.quadra, el.dataset.lote, el);
    }
  });
}

// Carregar imagem
img.onload = () => { renderBolinhas(); };
img.onerror = () => { loading.innerHTML = '<p style="color:#ef4444;padding:20px;text-align:center">Erro ao carregar imagem do mapa</p>'; };
if (img.complete && img.naturalWidth) { renderBolinhas(); }

// Resize
window.addEventListener('resize', () => { renderBolinhas(); });

// ── ZOOM & PAN ──
let zoom = 1, panX = 0, panY = 0;
const MIN_ZOOM = 0.3, MAX_ZOOM = 8;

function applyTransform(animate) {
  viewport.style.transition = animate ? 'transform 0.15s ease' : 'none';
  viewport.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';
}

function clampPan() {
  const imgW = img.offsetWidth * zoom;
  const imgH = img.offsetHeight * zoom;
  const { w, h } = getWrapSize();
  const minPanX = Math.min(0, w - imgW);
  const minPanY = Math.min(0, h - imgH);
  panX = Math.max(minPanX, Math.min(panX, imgW > w ? 0 : (w - imgW) / 2));
  panY = Math.max(minPanY, Math.min(panY, imgH > h ? 0 : (h - imgH) / 2));
}

function zoomAt(newZoom, fx, fy) {
  newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, newZoom));
  const ratio = newZoom / zoom;
  panX = fx - (fx - panX) * ratio;
  panY = fy - (fy - panY) * ratio;
  zoom = newZoom;
  clampPan();
  applyTransform(false);
}

// Mouse pan
let drag = null;
wrap.addEventListener('mousedown', e => { drag = { x: e.clientX - panX, y: e.clientY - panY }; });
window.addEventListener('mousemove', e => {
  if (!drag) return;
  panX = e.clientX - drag.x;
  panY = e.clientY - drag.y;
  clampPan();
  applyTransform(false);
});
window.addEventListener('mouseup', () => { drag = null; });

// Scroll zoom
wrap.addEventListener('wheel', e => {
  e.preventDefault();
  const rect = wrap.getBoundingClientRect();
  const delta = e.deltaY < 0 ? 0.15 : -0.15;
  zoomAt(zoom + delta, e.clientX - rect.left, e.clientY - rect.top);
}, { passive: false });

// Touch
let touches = {};
wrap.addEventListener('touchstart', e => {
  [...e.changedTouches].forEach(t => touches[t.identifier] = { x: t.clientX, y: t.clientY });
  if (e.touches.length === 1) drag = { x: e.touches[0].clientX - panX, y: e.touches[0].clientY - panY };
  else drag = null;
}, { passive: true });

wrap.addEventListener('touchmove', e => {
  e.preventDefault();
  if (e.touches.length === 2) {
    const t0 = e.touches[0], t1 = e.touches[1];
    const p0 = touches[t0.identifier], p1 = touches[t1.identifier];
    if (!p0 || !p1) return;
    const prevD = Math.hypot(p0.x - p1.x, p0.y - p1.y);
    const newD  = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
    if (prevD < 1) return;
    const rect = wrap.getBoundingClientRect();
    const fx = (t0.clientX + t1.clientX) / 2 - rect.left;
    const fy = (t0.clientY + t1.clientY) / 2 - rect.top;
    zoomAt(zoom * (newD / prevD), fx, fy);
    [...e.changedTouches].forEach(t => touches[t.identifier] = { x: t.clientX, y: t.clientY });
  } else if (e.touches.length === 1 && drag) {
    panX = e.touches[0].clientX - drag.x;
    panY = e.touches[0].clientY - drag.y;
    clampPan();
    applyTransform(false);
  }
}, { passive: false });

wrap.addEventListener('touchend', e => {
  [...e.changedTouches].forEach(t => delete touches[t.identifier]);
  if (e.touches.length === 0) drag = null;
}, { passive: true });

${modoReserva ? `
// ── RESERVA ──
let loteAtual = null;
function abrirFormulario(quadra, lote, el) {
  loteAtual = { quadra, lote, el };
  document.getElementById('modal-titulo').textContent = 'Q' + quadra + ' · L' + lote;
  document.getElementById('modal-sub').textContent = EMP_NOME;
  document.getElementById('form-res').style.display = 'block';
  document.getElementById('confirmacao').style.display = 'none';
  document.getElementById('inp-nome').value = '';
  document.getElementById('inp-tel').value = '';
  document.getElementById('erro-msg').style.display = 'none';
  const ov = document.getElementById('modal-overlay');
  ov.style.display = 'flex';
  setTimeout(() => document.getElementById('inp-nome').focus(), 100);
}
function fecharModal() {
  document.getElementById('modal-overlay').style.display = 'none';
  loteAtual = null;
}
document.getElementById('modal-overlay').addEventListener('click', function(e) {
  if (e.target === this) fecharModal();
});
async function enviarReserva() {
  const nome = document.getElementById('inp-nome').value.trim();
  const tel = document.getElementById('inp-tel').value.trim();
  const err = document.getElementById('erro-msg');
  if (!nome || !tel) { err.textContent = 'Preencha nome e WhatsApp.'; err.style.display = 'block'; return; }
  const btn = document.getElementById('btn-res');
  btn.textContent = 'Reservando...'; btn.disabled = true;
  try {
    const r = await fetch('/api/publico/reservar-lote', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ empreendimentoId: EMP_ID, empreendimentoNome: EMP_NOME, quadra: loteAtual.quadra, lote: loteAtual.lote, clienteNome: nome, clienteTelefone: tel })
    });
    const data = await r.json();
    if (!r.ok) { err.textContent = data.error || 'Erro. Tente novamente.'; err.style.display = 'block'; btn.textContent = 'Reservar'; btn.disabled = false; return; }
    loteAtual.el.style.background = '#d97706';
    loteAtual.el.className = loteAtual.el.className.replace('disponivel','reservado');
    const msg = encodeURIComponent('Olá! Pré-reserva: ' + nome + ' · Q' + loteAtual.quadra + ' L' + loteAtual.lote + ' · ' + EMP_NOME + ' · Tel: ' + tel);
    document.getElementById('btn-wpp').href = 'https://wa.me/' + WPP + '?text=' + msg;
    document.getElementById('form-res').style.display = 'none';
    document.getElementById('confirmacao').style.display = 'block';
  } catch(e) { err.textContent = 'Erro de conexão.'; err.style.display = 'block'; btn.textContent = 'Reservar'; btn.disabled = false; }
}` : '// Modo visualização — sem reserva'}
</script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('X-Frame-Options', 'ALLOWALL');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(html);
  } catch (e: any) {
    res.status(500).send('<h2 style="font-family:sans-serif;padding:40px;color:#ef4444">Erro: ' + e.message + '</h2>');
  }
});


app.post('/api/publico/pre-reserva', async (req: any, res: any) => {
  try {
    const body = req.body;
    if (!body.empreendimentoId || !body.quadra || !body.numeroLote || !body.clienteNome)
      return res.status(400).json({ error: 'Dados obrigatórios ausentes' });
    const allClientes = await db.query.clientes.findMany();
    let clienteExist = body.clienteCpf ? allClientes.find((c: any) => c.cpf === body.clienteCpf) : null;
    let clienteId = clienteExist ? clienteExist.id : String(Date.now());
    if (!clienteExist) {
      await db.insert(schema.clientes).values({
        id: clienteId, nome: body.clienteNome, cpf: body.clienteCpf || '',
        telefone1: body.clienteTelefone || '', telefone2: body.clienteWhatsapp || '',
        dataNascimento: body.clienteDataNascimento || '', endereco: body.clienteEndereco || '',
        dataCadastro: new Date().toISOString(),
      } as any).onConflictDoNothing();
    }
    const vendaId = String(Date.now() + 1);
    await db.insert(schema.vendas).values({
      id: vendaId, clienteId, empreendimentoId: body.empreendimentoId,
      empreendimentoNome: body.empreendimentoNome || '', clienteNome: body.clienteNome,
      quadra: body.quadra, numeroLote: body.numeroLote,
      valorLote: body.valorLote || 0, valorEntrada: body.valorEntrada || 0,
      quantidadeParcelas: body.quantidadeParcelas || 0, valorParcela: body.valorParcela || 0,
      dataVencimento: '', dataVenda: new Date().toISOString().split('T')[0],
      status: 'rascunho', vendedor: '', origemReserva: 'site_publico',
      documentos: JSON.stringify(body.documentos || []),
      createdAt: new Date().toISOString(),
    } as any).onConflictDoNothing();
    console.log('[Pre-reserva] ' + body.clienteNome + ' Q' + body.quadra + 'L' + body.numeroLote);
    res.json({ ok: true, vendaId, clienteId });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});


// ── RESERVA SIMPLIFICADA DO EMBED PÚBLICO ────────────────────────────────────
app.post('/api/publico/reservar-lote', async (req: any, res: any) => {
  try {
    const { empreendimentoId, empreendimentoNome, quadra, lote, clienteNome, clienteTelefone } = req.body;
    if (!empreendimentoId || !quadra || !lote || !clienteNome || !clienteTelefone)
      return res.status(400).json({ error: 'Dados obrigatórios: empreendimentoId, quadra, lote, clienteNome, clienteTelefone' });

    // Verificar se lote já está reservado/vendido
    const todasVendas = await db.select().from(vendas);
    const jaReservado = todasVendas.some((v: any) => {
      const vd = v.data || v;
      return String(vd.empreendimentoId) === String(empreendimentoId) &&
        String(vd.quadra) === String(quadra) &&
        String(vd.numeroLote) === String(lote) &&
        vd.status !== 'cancelado';
    });
    if (jaReservado) return res.status(409).json({ error: 'Este lote já está reservado ou vendido.' });

    // Criar cliente
    const clienteId = 'CLI-' + Date.now();
    await db.insert(clientes).values({
      id: clienteId,
      userId: SHARED_USER,
      data: {
        id: clienteId,
        nome: clienteNome,
        telefone1: clienteTelefone,
        dataCadastro: new Date().toISOString(),
        origemReserva: 'embed_publico',
      }
    } as any).onConflictDoNothing();

    // Criar venda/reserva
    const vendaId = 'VND-' + (Date.now() + 1);
    await db.insert(vendas).values({
      id: vendaId,
      userId: SHARED_USER,
      data: {
        id: vendaId,
        clienteId,
        clienteNome,
        clienteTelefone,
        empreendimentoId,
        empreendimentoNome: empreendimentoNome || '',
        quadra: String(quadra),
        numeroLote: String(lote),
        valorLote: 0, valorEntrada: 0,
        quantidadeParcelas: 0, valorParcela: 0,
        dataVenda: new Date().toISOString().split('T')[0],
        status: 'rascunho',
        origemReserva: 'site_publico',
        contratoGerado: false,
        documentos: [],
        createdAt: new Date().toISOString(),
      }
    } as any).onConflictDoNothing();

    console.log('[Reserva Embed] ' + clienteNome + ' Q' + quadra + ' L' + lote + ' - ' + empreendimentoNome);
    res.json({ ok: true, vendaId, clienteId, mensagem: 'Pré-reserva confirmada!' });
  } catch (e: any) {
    console.error('[Reserva Embed] Erro:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Upload público de documento
app.post('/api/publico/upload-doc', async (req: any, res: any) => {
  try {
    const multer = (await import('multer')).default;
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }).single('arquivo');
    upload(req, res, async (err: any) => {
      if (err) return res.status(400).json({ error: err.message });
      if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo' });
      const { createClient } = await import('@supabase/supabase-js');
      const sb = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!);
      const nomeArq = req.body.nomeArquivo || req.file.originalname;
      const clienteNome = (req.body.clienteNome || 'cliente').replace(/[^a-zA-Z0-9]/g, '_');
      const path = 'clientes/publico/' + clienteNome + '/' + Date.now() + '_' + nomeArq;
      const { error } = await sb.storage.from('documentos').upload(path, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
      if (error) return res.status(500).json({ error: error.message });
      const { data: u } = sb.storage.from('documentos').getPublicUrl(path);
      res.json({ ok: true, url: u.publicUrl, nome: nomeArq });
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// ── API EXTERNA DE VENDAS ──

// Chave API para acesso externo — definida na variável de ambiente VENDAS_API_KEY
const VENDAS_API_KEY = process.env.VENDAS_API_KEY || '';

// Middleware de autenticação por chave
const autenticarApiKey = (req: any, res: any, next: any) => {
  const key = req.headers['x-api-key'];
  if (!key || key !== VENDAS_API_KEY || !VENDAS_API_KEY) {
    return res.status(401).json({ error: 'Chave de API inválida ou não configurada.' });
  }
  next();
};

// GET /api/info — rota pública para ver IDs dos empreendimentos (sem autenticação)
app.get("/api/info", async (req: any, res: any) => {
  try {
    const devs = await db.query.empreendimentos.findMany({
      columns: { id: true, data: true }
    });
    const result = devs.map((d: any) => ({
      id: d.id,
      nome: d.data?.nome || d.data?.name || "(sem nome)",
      cidade: d.data?.cidade || "",
    }));
    res.json({ empreendimentos: result });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/external/empreendimentos — listar empreendimentos (para descobrir IDs)
app.get('/api/external/empreendimentos', autenticarApiKey, async (req: any, res: any) => {
  try {
    const devs = await db.query.empreendimentos.findMany({
      columns: { id: true, nome: true, cidade: true, estado: true }
    });
    res.json({ ok: true, empreendimentos: devs });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/external/vendas — registrar venda de lote externamente
app.post('/api/external/vendas', autenticarApiKey, async (req: any, res: any) => {
  try {
    const {
      empreendimentoId, quadra, lote,
      clienteNome, clienteCpf, clienteTelefone, clienteEmail,
      valorTotal, entrada, parcelas, valorParcela,
      vendedorNome, dataVenda, observacao
    } = req.body;

    if (!empreendimentoId || !quadra || !lote || !clienteNome) {
      return res.status(400).json({ error: 'Campos obrigatórios: empreendimentoId, quadra, lote, clienteNome' });
    }

    // Verificar se empreendimento existe
    const dev = await db.query.empreendimentos.findFirst({
      where: (t: any, { eq }: any) => eq(t.id, empreendimentoId)
    });
    if (!dev) return res.status(404).json({ error: 'Empreendimento não encontrado.' });

    // Criar venda no banco
    const vendaId = 'ext_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    const novaVenda = {
      id: vendaId,
      empreendimentoId,
      quadra: String(quadra),
      lote: String(lote),
      clienteNome: String(clienteNome),
      clienteCpf: clienteCpf ? String(clienteCpf) : '',
      clienteTelefone: clienteTelefone ? String(clienteTelefone) : '',
      clienteEmail: clienteEmail ? String(clienteEmail) : '',
      valorTotal: Number(valorTotal) || 0,
      valorEntrada: Number(entrada) || 0,
      numeroParcelas: Number(parcelas) || 0,
      valorParcela: Number(valorParcela) || 0,
      vendedorNome: vendedorNome ? String(vendedorNome) : 'API Externa',
      dataVenda: dataVenda || new Date().toISOString().split('T')[0],
      observacao: observacao ? String(observacao) : 'Venda registrada via API externa',
      status: 'ativo',
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
    };

    await db.insert(schema.vendas).values(novaVenda);

    console.log(`[API Externa] Venda registrada: ${vendaId} - ${clienteNome} - Q${quadra}L${lote}`);
    res.json({ ok: true, vendaId, mensagem: `Venda de Q${quadra} L${lote} para ${clienteNome} registrada com sucesso!` });
  } catch (e: any) {
    console.error('[API Externa] Erro ao registrar venda:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// GET /api/external/vendas/:empreendimentoId — listar vendas de um empreendimento
app.get('/api/external/vendas/:empreendimentoId', autenticarApiKey, async (req: any, res: any) => {
  try {
    const { empreendimentoId } = req.params;
    const vendas = await db.query.vendas.findMany({
      where: (t: any, { eq }: any) => eq(t.empreendimentoId, empreendimentoId)
    });
    res.json({ ok: true, total: vendas.length, vendas });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ── UPLOAD DE DOCUMENTOS DE CLIENTES ──
app.post('/api/external/upload-documento', autenticarApiKey, async (req: any, res: any) => {
  try {
    const multer = (await import('multer')).default;
    const storage = multer.memoryStorage();
    const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } }).single('arquivo');
    
    upload(req, res, async (err: any) => {
      if (err) return res.status(400).json({ error: 'Erro no upload: ' + err.message });
      if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
      
      const { clienteId, clienteNome, nomeArquivo } = req.body;
      if (!clienteId) return res.status(400).json({ error: 'clienteId obrigatório' });

      const { createClient } = await import('@supabase/supabase-js');
      const sb = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!);
      
      const ext = (nomeArquivo || req.file.originalname).split('.').pop();
      const path = `clientes/${clienteId}/${Date.now()}.${ext}`;
      
      const { error } = await sb.storage.from('documentos').upload(path, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: true,
      });
      if (error) return res.status(500).json({ error: error.message });
      
      const { data: urlData } = sb.storage.from('documentos').getPublicUrl(path);
      
      console.log(`[Upload Doc] Cliente: ${clienteNome || clienteId} — ${nomeArquivo || req.file.originalname}`);
      res.json({ ok: true, url: urlData.publicUrl, path, nome: nomeArquivo || req.file.originalname });
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

// ── DETECÇÃO DE BOLINHAS VIA CLAUDE VISION ──
// ─── Nome de arquivo padrão dos contratos (regra do Rafael, 21/12/2026) ───
// Parcelado: C_<parcelas>_L<lote>_Q<quadra>_<DOIS_PRIMEIROS_NOMES>_<DDMESAA>.docx
// À vista:   R__L<lote>_Q<quadra>_<DOIS_PRIMEIROS_NOMES>_<DDMESAA>.docx
const MESES_ABREV_ARQ = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
function slugArquivoContrato(valor: any): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "_");
}
function slugLoteQuadraArq(valor: any, rotulo: "lote" | "quadra"): string {
  const bruto = String(valor ?? "").trim();
  if (!bruto) return "";
  const semPrefixo = bruto
    .replace(rotulo === "lote" ? /^lote\s*[:#-]?\s*/i : /^quadra\s*[:#-]?\s*/i, "")
    .replace(rotulo === "lote" ? /^l\s*[:#-]?\s*/i : /^q\s*[:#-]?\s*/i, "")
    .trim();
  return slugArquivoContrato(semPrefixo || bruto);
}
function nomeArquivoContratoPadrao(opts: {
  parcelado: boolean;
  quantidadeParcelas?: any;
  lote?: any;
  quadra?: any;
  nomeCliente?: any;
  ext: string;
}): string {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(new Date());
  const parte = (t: string) => Number(partes.find((p) => p.type === t)?.value || 0);
  const dd = String(parte("day")).padStart(2, "0");
  const mes = MESES_ABREV_ARQ[parte("month") - 1] || "";
  const ano = parte("year");
  const dataStr = `${dd}${mes}${String(ano).slice(-2)}`;
  const nomeSlug =
    slugArquivoContrato(opts.nomeCliente).split("_").filter(Boolean).slice(0, 2).join("_") || "CONTRATO";
  const lotePart = `L${slugLoteQuadraArq(opts.lote, "lote")}`;
  const quadraPart = `Q${slugLoteQuadraArq(opts.quadra, "quadra")}`;
  const ext = String(opts.ext).replace(/^\./, "").toLowerCase();
  if (opts.parcelado) {
    const qtdNum = Number(opts.quantidadeParcelas);
    const qtd =
      opts.quantidadeParcelas != null && opts.quantidadeParcelas !== "" && Number.isFinite(qtdNum)
        ? String(qtdNum)
        : "";
    return `C_${qtd}_${lotePart}_${quadraPart}_${nomeSlug}_${dataStr}.${ext}`;
  }
  return `R__${lotePart}_${quadraPart}_${nomeSlug}_${dataStr}.${ext}`;
}

app.post("/api/contrato/parcelado-padrao", isAuthenticated, async (req, res) => {
  try {
    const { vendedor, cliente, empreendimento, venda, outputFormat } = req.body;
    if (!vendedor || !cliente || !empreendimento || !venda)
      return res.status(400).json({ error: "Dados incompletos para gerar o contrato." });
    const buffer = await gerarContratoParceladoPadrao({ vendedor, cliente, empreendimento, venda });
    const filename = nomeArquivoContratoPadrao({
      parcelado: true,
      quantidadeParcelas: (venda as any).quantidadeParcelas,
      lote: (venda as any).numeroLote,
      quadra: (venda as any).quadra,
      nomeCliente: cliente.nome,
      ext: "docx",
    });
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- Contrato À Vista Padrão (usa recibo_avista_template.docx) ---
app.post("/api/contrato/avista-padrao", isAuthenticated, async (req: any, res: any) => {
  try {
    const { vendedor, cliente, empreendimento, venda, outputFormat } = req.body;
    if (!vendedor || !cliente || !empreendimento || !venda)
      return res.status(400).json({ error: "Dados incompletos para gerar o contrato à vista." });
    const userRow = await localUsersService.findById((req as any).userId || req.user?.id || "");
    const corretor = { nome: userRow?.profile?.nome, creci: userRow?.profile?.creci, telefone: userRow?.profile?.telefone };
    const buffer = await gerarReciboAVistaPadrao({ corretor, vendedor, cliente, empreendimento, venda });
    const filename = nomeArquivoContratoPadrao({
      parcelado: false,
      lote: (venda as any).numeroLote,
      quadra: (venda as any).quadra,
      nomeCliente: cliente.nome,
      ext: "docx",
    });
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- Helper: DOCX Buffer → PDF via LibreOffice local ou API externa ---
async function convertDocxToPdfLocal(docxBuffer: Buffer, filename: string): Promise<Buffer> {
  const fs = await import("fs");
  const os = await import("os");
  const path = await import("path");
  const { execFile } = await import("child_process");
  const { promisify } = await import("util");

  const execFileAsync = promisify(execFile);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "docx-pdf-"));
  const safeFilename = String(filename || "contrato.docx")
    .replace(/[^\w.\-]+/g, "_")
    .replace(/\.pdf$/i, ".docx");
  const docxPath = path.join(
    tempDir,
    safeFilename.toLowerCase().endsWith(".docx") ? safeFilename : `${safeFilename}.docx`
  );

  const commands = [
    process.env.LIBREOFFICE_PATH,
    "soffice",
    "libreoffice",
  ].filter(Boolean) as string[];

  try {
    fs.writeFileSync(docxPath, docxBuffer);

    let lastError: any = null;
    for (const command of commands) {
      try {
        await execFileAsync(command, [
          "--headless",
          "--nologo",
          "--nofirststartwizard",
          "--convert-to",
          "pdf",
          "--outdir",
          tempDir,
          docxPath,
        ], { timeout: 60000 });
        lastError = null;
        break;
      } catch (err: any) {
        lastError = err;
        if (err?.code !== "ENOENT") break;
      }
    }

    if (lastError) {
      throw lastError;
    }

    const pdfPath = docxPath.replace(/\.docx$/i, ".pdf");

    if (!fs.existsSync(pdfPath)) {
      throw new Error("PDF não foi gerado pelo LibreOffice.");
    }

    return fs.readFileSync(pdfPath);
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
  }
}

async function convertDocxToPdfExternal(docxBuffer: Buffer, filename: string): Promise<Buffer> {
  const converterUrl = process.env.PDF_CONVERTER_API_URL;
  if (!converterUrl) throw new Error("PDF_CONVERTER_API_URL não configurada.");

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.PDF_CONVERTER_API_KEY) {
    headers["X-API-Key"] = process.env.PDF_CONVERTER_API_KEY;
  }

  const response = await fetch(converterUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      filename,
      docxBase64: docxBuffer.toString("base64"),
    }),
  });

  if (!response.ok) {
    let detail = "Falha na API externa de conversão.";
    try {
      const data: any = await response.json();
      detail = data?.error || detail;
    } catch {
      try { detail = await response.text(); } catch {}
    }
    throw new Error(detail);
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data: any = await response.json();
    if (!data?.pdfBase64) throw new Error("API externa não retornou pdfBase64.");
    return Buffer.from(data.pdfBase64, "base64");
  }

  return Buffer.from(await response.arrayBuffer());
}

async function convertDocxToPdfViaLibreOffice(docxBuffer: Buffer, filename: string): Promise<Buffer> {
  // 1. ILovePDF — método principal na Vercel
  const ilovepdfKey = process.env.ILOVEPDF_SECRET_KEY;
  console.log('[pdf] ILOVEPDF_SECRET_KEY configurada:', !!ilovepdfKey, ilovepdfKey ? '('+ilovepdfKey.slice(0,8)+'...)' : 'NÃO CONFIGURADA');
  if (ilovepdfKey) {
    try {
      return await convertDocxToPdfILovePDF(docxBuffer, filename, ilovepdfKey);
    } catch (e: any) {
      console.warn("[pdf] ILovePDF falhou:", e?.message);
      // Não tentar LibreOffice — não existe na Vercel
      throw new Error("Falha na conversão PDF via ILovePDF: " + e?.message);
    }
  }
  // 2. API externa configurada
  if (process.env.PDF_CONVERTER_API_URL) {
    return convertDocxToPdfExternal(docxBuffer, filename);
  }
  // 3. LibreOffice local — só funciona em servidores com LibreOffice instalado
  // Na Vercel isso vai falhar com ENOENT — configure ILOVEPDF_SECRET_KEY
  console.warn("[pdf] ILOVEPDF_SECRET_KEY não configurada — tentando LibreOffice local (vai falhar na Vercel)");
  return convertDocxToPdfLocal(docxBuffer, filename);
}

async function convertDocxToPdfILovePDF(docxBuffer: Buffer, filename: string, secretKey: string): Promise<Buffer> {
  // 1. Autenticar e obter token JWT
  const authRes = await fetch("https://api.ilovepdf.com/v1/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ public_key: secretKey }),
  });
  if (!authRes.ok) throw new Error("ILovePDF auth failed: " + authRes.status);
  const { token } = await authRes.json() as { token: string };

  // 2. Iniciar task de office2pdf
  const taskRes = await fetch("https://api.ilovepdf.com/v1/start/officepdf", {
    headers: { Authorization: "Bearer " + token },
  });
  if (!taskRes.ok) throw new Error("ILovePDF start task failed: " + taskRes.status);
  const { server, task } = await taskRes.json() as { server: string; task: string };

  // 3. Upload do DOCX
  const formData = new FormData();
  formData.append("task", task);
  formData.append("file", new Blob([docxBuffer], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), filename);
  const uploadRes = await fetch(`https://${server}/v1/upload`, {
    method: "POST",
    headers: { Authorization: "Bearer " + token },
    body: formData,
  });
  if (!uploadRes.ok) throw new Error("ILovePDF upload failed: " + uploadRes.status);
  const { server_filename } = await uploadRes.json() as { server_filename: string };

  // 4. Processar conversão
  const processRes = await fetch(`https://${server}/v1/process`, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      task,
      tool: "officepdf",
      files: [{ server_filename, filename }],
    }),
  });
  if (!processRes.ok) {
    let errDetail = '';
    try { errDetail = JSON.stringify(await processRes.json()); } catch {}
    console.error('[ILovePDF] process error:', processRes.status, errDetail);
    throw new Error("ILovePDF process failed: " + processRes.status + ' ' + errDetail);
  }

  // 5. Download do PDF
  const downloadRes = await fetch(`https://${server}/v1/download/${task}`, {
    headers: { Authorization: "Bearer " + token },
  });
  if (!downloadRes.ok) throw new Error("ILovePDF download failed: " + downloadRes.status);
  const pdfBuffer = Buffer.from(await downloadRes.arrayBuffer());
  console.log("[pdf] ILovePDF converteu com sucesso:", pdfBuffer.length, "bytes");
  return pdfBuffer;
}

// API externa de conversão. Use esta rota no Replit/Railway/Render, onde há LibreOffice.
app.post("/api/convert-docx-to-pdf", async (req: any, res: any) => {
  try {
    const expectedKey = process.env.PDF_CONVERTER_API_KEY;
    if (expectedKey && req.headers["x-api-key"] !== expectedKey) {
      return res.status(401).json({ error: "Chave da API de conversão inválida." });
    }

    const { filename, docxBase64 } = req.body || {};
    if (!docxBase64) {
      return res.status(400).json({ error: "Envie docxBase64 para converter." });
    }

    const docxBuffer = Buffer.from(String(docxBase64), "base64");
    const pdfBuffer = await convertDocxToPdfLocal(docxBuffer, filename || "contrato.docx");
    const pdfFilename = String(filename || "contrato.docx").replace(/\.docx$/i, ".pdf");

    res.setHeader("Content-Disposition", `attachment; filename="${pdfFilename}"`);
    res.setHeader("Content-Type", "application/pdf");
    res.send(pdfBuffer);
  } catch (err: any) {
    console.error("Erro na API convert-docx-to-pdf:", err?.message || err);
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- PDF do Contrato Parcelado (DOCX → LibreOffice → PDF) ---
app.post("/api/contrato/parcelado-padrao-pdf", isAuthenticated, async (req: any, res: any) => {
  try {
    const { vendedor, cliente, empreendimento, venda } = req.body;
    if (!vendedor || !cliente || !empreendimento || !venda)
      return res.status(400).json({ error: "Dados incompletos para gerar o PDF." });

    const docxBuffer = await gerarContratoParceladoPadrao({ vendedor, cliente, empreendimento, venda });

    const docxFilename = nomeArquivoContratoPadrao({
      parcelado: true,
      quantidadeParcelas: (venda as any).quantidadeParcelas,
      lote: (venda as any).numeroLote,
      quadra: (venda as any).quadra,
      nomeCliente: cliente.nome,
      ext: "docx",
    });
    const pdfFilename = docxFilename.replace(/\.docx$/i, ".pdf");

    const pdfBuffer = await convertDocxToPdfViaLibreOffice(Buffer.from(docxBuffer), docxFilename);

    res.setHeader("Content-Disposition", `attachment; filename="${pdfFilename}"`);
    res.setHeader("Content-Type", "application/pdf");
    res.send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- PDF do Contrato À Vista (DOCX → LibreOffice → PDF) ---
app.post("/api/contrato/avista-padrao-pdf", isAuthenticated, async (req: any, res: any) => {
  try {
    const { vendedor, cliente, empreendimento, venda } = req.body;
    if (!vendedor || !cliente || !empreendimento || !venda)
      return res.status(400).json({ error: "Dados incompletos para gerar o PDF à vista." });

    const userRow = await localUsersService.findById((req as any).userId || req.user?.id || "");
    const corretor = { nome: userRow?.profile?.nome, creci: userRow?.profile?.creci, telefone: userRow?.profile?.telefone };
    const docxBuffer = await gerarReciboAVistaPadrao({ corretor, vendedor, cliente, empreendimento, venda });

    const docxFilename = nomeArquivoContratoPadrao({
      parcelado: false,
      lote: (venda as any).numeroLote,
      quadra: (venda as any).quadra,
      nomeCliente: cliente.nome,
      ext: "docx",
    });
    const pdfFilename = docxFilename.replace(/\.docx$/i, ".pdf");

    const pdfBuffer = await convertDocxToPdfViaLibreOffice(Buffer.from(docxBuffer), docxFilename);

    res.setHeader("Content-Disposition", `attachment; filename="${pdfFilename}"`);
    res.setHeader("Content-Type", "application/pdf");
    res.send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// Resolver link encurtado do Google Maps e extrair coordenadas
app.post("/api/resolve-maps-url", isAuthenticated, async (req: any, res: any) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL não fornecida." });

    // Leitor único (src/lib/localizacao.ts): pino exato, graus, decimal ou link longo
    const direto = lerLocalizacao(url);
    if (direto) return res.json({ ...direto, resolvedUrl: url });
    // Só abre link do Google — não busca endereço qualquer pelo servidor.
    if (!ehLinkGoogleMaps(url)) return res.json({ resolvedUrl: url, lat: null, lng: null, hint: "Não é um link do Google Maps." });

    // Link encurtado: seguir redirect com diferentes user agents
    const userAgents = [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
      "GoogleMapsLocator/1.0",
    ];

    let finalUrl = url;
    let html = "";

    for (const ua of userAgents) {
      try {
        const response = await fetch(url, {
          method: "GET",
          redirect: "follow",
          headers: { "User-Agent": ua, "Accept-Language": "pt-BR,pt;q=0.9" },
          signal: AbortSignal.timeout(8000),
        });
        finalUrl = response.url;
        html = await response.text().catch(() => "");

        // Tentar na URL final primeiro (o Google às vezes põe o link na página de consentimento)
        const naUrl = lerLocalizacao(finalUrl) || lerLocalizacao(new URL(finalUrl).searchParams.get("continue") || new URL(finalUrl).searchParams.get("link"));
        if (naUrl) return res.json({ ...naUrl, resolvedUrl: finalUrl });

        // Tentar no HTML
        const htmlPatterns = [
          /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
          /@(-?\d+\.\d+),(-?\d+\.\d+)/,
          /center=(-?\d+\.\d+),(-?\d+\.\d+)/,
          /"lat":(-?\d+\.\d+),"lng":(-?\d+\.\d+)/,
          /\["",(-?\d+\.\d+),(-?\d+\.\d+)\]/,
          /ll=(-?\d+\.\d+),(-?\d+\.\d+)/,
          new RegExp('place/[^@]+@(-?\\d+\\.\\d+),(-?\\d+\\.\\d+)'),
        ];
        for (const pat of htmlPatterns) {
          const m = html.match(pat);
          if (m && Math.abs(parseFloat(m[1])) <= 90 && Math.abs(parseFloat(m[2])) <= 180) {
            return res.json({ lat: parseFloat(m[1]), lng: parseFloat(m[2]), resolvedUrl: finalUrl });
          }
        }

        if (finalUrl !== url) break; // Conseguiu redirecionar, parar de tentar
      } catch {}
    }

    return res.json({ resolvedUrl: finalUrl, lat: null, lng: null, hint: "Link encurtado não pôde ser resolvido. Cole as coordenadas diretamente." });
  } catch (err: any) {
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// ============================================================
// JUNÇÃO CONTRATOS (fase 2) — endpoints do módulo Contratos
// (/api/contracts/*, /api/saved-parties, /api/auth/users) montados
// por ÚLTIMO: todas as rotas acima têm prioridade; estas são novas
// e não colidem com nenhuma existente. Autenticação = a MESMA do
// Rumo (JWT do login único verificado com o mesmo segredo, ou a
// sessão local); a identidade validada é repassada ao router
// (server/contratosApi.ts, também montado no server/server.ts).
// O vercel.json NÃO foi alterado: ele já manda todo /api/* para
// esta função.
// ============================================================
app.use(
  "/api",
  createContratosRouter((req: any) => {
    // Mesma verificação do isAuthenticated acima (JWT do login
    // único com o AUTH_SECRET do Rumo, ou a sessão local) — o
    // router faz a própria checagem por rota para não bloquear
    // nenhuma rota pública que não seja dele.
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (token) {
      try {
        const decoded = jwt.verify(token, AUTH_SECRET) as any;
        if (decoded?.id) {
          return { id: decoded.id, email: decoded.email, isAdmin: !!decoded.isAdmin };
        }
      } catch {}
    }
    const u = (req.session as any)?.localUser;
    return u?.id ? { id: u.id, email: u.email, isAdmin: !!u.isAdmin } : null;
  })
);

// ============================================================
// MONITORAMENTO — status + webhook da Evolution API
// (server/monitoramentoWebhook.ts, também montado no
// server/server.ts). O webhook NÃO usa o login do Rumo: valida o
// próprio segredo (MONITORAMENTO_WEBHOOK_SECRET). Sem a Evolution
// configurada, o status responde "aguardando_conexao".
// As rotas de conexão/grupos do MESMO router exigem ADMIN: a
// identidade resolvida (JWT do login único ou sessão) é repassada
// como resolvedor, igual ao router de Contratos acima.
// ============================================================
const resolverUsuarioAdmin = (req: any) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (token) {
    try {
      const decoded = jwt.verify(token, AUTH_SECRET) as any;
      if (decoded?.id) {
        return { id: decoded.id, email: decoded.email, isAdmin: !!decoded.isAdmin };
      }
    } catch {}
  }
  const u = (req.session as any)?.localUser;
  return u?.id ? { id: u.id, email: u.email, isAdmin: !!u.isAdmin } : null;
};
app.use("/api", createMonitoramentoRouter(resolverUsuarioAdmin));
app.use("/api", createAgenteRouter(resolverUsuarioAdmin));
app.use("/api", createConsumoPainelRouter(resolverUsuarioAdmin));
app.use("/api", createArquivosPainelRouter(resolverUsuarioAdmin));
app.use("/api", createReservasSiteRouter(resolverUsuarioAdmin));
app.use("/api", createReservaAutomaticaRouter());

// Página pública de assinatura: injeta o nome do cliente no título
// (prévia do WhatsApp). Na Vercel, o vercel.json manda /assinar/*
// para o index.html estático, então lá quem atende é a SPA (a
// assinatura funciona do mesmo jeito, via RPC); este handler vale
// para o servidor Express (server/server.ts) e fica pronto aqui
// caso o roteamento mude no futuro — sem tocar no vercel.json.
app.get("/assinar/:token", (req: any, res: any, next: any) =>
  handleAssinarOgPage(req, res, next)
);

export default app;
