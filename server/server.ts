import express from "express";
import { createServer } from "http";
import path from "path";
import fs from "fs";
import { setupAuth } from "./replit_integrations/auth/index.js";
import { db, initDatabaseTables, isDbAvailable } from "./db.js";
import { empreendimentos, clientes, vendas, appConfig } from "../shared/schema.js";
import { eq, and, ne, sql } from "drizzle-orm";
import type { RequestHandler } from "express";
import { localUsersService } from "./localUsersService.js";
import { createContratosRouter, handleAssinarOgPage } from "./contratosApi.js";
import { createMonitoramentoRouter } from "./monitoramentoWebhook.js";
import { createAgenteRouter } from "./agenteRouter.js";
import { createVercelConsumoRouter } from "./vercelConsumo.js";
import { supabase } from "./supabase.js";
import { gerarContratoParceladoPadrao } from "./contratoParceladoPadrao.js";
import { gerarReciboAVistaPadrao } from "./reciboAVistaPadrao.js";
import {
  ErroVersaoEmpreendimento,
  aplicarPatchLotesInfo,
  aplicarPatchPontos,
  comNovaVersao,
  conferirVersaoBase,
  dadosEquivalentesSemVersao,
  gravarComTravaVersao,
  versaoBaseDoPedido,
  versaoDoRegistro,
} from "./empreendimentoVersao.js";
import { GoogleGenAI } from "@google/genai";
import jwt from "jsonwebtoken";

const app = express();
const httpServer = createServer(app);

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// CORS
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// ── MODO COM LOGIN ────────────────────────────────────────────────────────────
const AUTH_ENABLED = true;
const DEFAULT_USER_ID = "default";
const JWT_SECRET = process.env.JWT_SECRET || process.env.SESSION_SECRET || "rumo-ao-milhao-jwt-secret-2025";
// ─────────────────────────────────────────────────────────────────────────────

// In-Memory Data Storage Fallback & Local Disk Persistence
const inMemoryEmpreendimentos = new Map<string, any>();
const inMemoryClientes = new Map<string, any>();
const inMemoryVendas = new Map<string, any>();
let inMemoryConfig: any = { theme: "standard" };

// Arquivos de persistência local em disco (data/*.json)
const DATA_DIR = path.resolve(process.cwd(), "data");
const EMPREENDIMENTOS_FILE = path.join(DATA_DIR, "empreendimentos.json");
const CLIENTES_FILE = path.join(DATA_DIR, "clientes.json");
const VENDAS_FILE = path.join(DATA_DIR, "vendas.json");
const CONFIG_FILE = path.join(DATA_DIR, "app_config.json");

let supabaseStatus = {
  ok: true,
  lastChecked: Date.now(),
  error: null as string | null,
};

function isSupabaseAvailableForRead(): boolean {
  if (!supabase) return false;
  if (!supabaseStatus.ok && (supabaseStatus.error || "").includes("exceed_egress_quota")) {
    const FIVE_MINUTES = 5 * 60 * 1000;
    if (Date.now() - supabaseStatus.lastChecked < FIVE_MINUTES) {
      return false; // Evita requisições repetidas e flood de erros no console enquanto a cota de egress estiver excedida
    }
  }
  return true;
}

process.on("unhandledRejection", (reason) => {
  console.warn("[Server] Unhandled Promise Rejection:", reason);
});
process.on("uncaughtException", (error) => {
  console.error("[Server] Uncaught Exception:", error);
});

function syncSupabaseInBackground(table: string, op: 'upsert' | 'delete', payload: any) {
  if (!supabase) return;
  (async () => {
    try {
      if (op === 'upsert') {
        const { error } = await supabase.from(table).upsert(payload);
        if (error) {
          supabaseStatus = { ok: false, lastChecked: Date.now(), error: error.message };
          console.warn(`[Supabase sync] ${table} upsert aviso:`, error.message);
        } else {
          supabaseStatus = { ok: true, lastChecked: Date.now(), error: null };
        }
      } else if (op === 'delete') {
        const { error } = await supabase.from(table).delete().eq("id", payload);
        if (error) {
          console.warn(`[Supabase sync] ${table} delete aviso:`, error.message);
        }
      }
    } catch (e: any) {
      console.warn(`[Supabase sync] ${table} exceção:`, e?.message);
    }
  })();
}

function syncDbInBackground(fn: () => Promise<any>) {
  if (!isDbAvailable) return;
  fn().catch((e: any) => console.warn("[DB local sync] aviso:", e?.message));
}

function loadLocalFilesData() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(EMPREENDIMENTOS_FILE)) {
      const raw = fs.readFileSync(EMPREENDIMENTOS_FILE, "utf-8");
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.id) inMemoryEmpreendimentos.set(item.id, item);
        }
        console.log(`[LocalStorage] Carregados ${inMemoryEmpreendimentos.size} empreendimentos do disco.`);
      }
    }
    if (fs.existsSync(CLIENTES_FILE)) {
      const raw = fs.readFileSync(CLIENTES_FILE, "utf-8");
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.id) inMemoryClientes.set(item.id, item);
        }
        console.log(`[LocalStorage] Carregados ${inMemoryClientes.size} clientes do disco.`);
      }
    }
    if (fs.existsSync(VENDAS_FILE)) {
      const raw = fs.readFileSync(VENDAS_FILE, "utf-8");
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.id) inMemoryVendas.set(item.id, item);
        }
        console.log(`[LocalStorage] Carregadas ${inMemoryVendas.size} vendas do disco.`);
      }
    }
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, "utf-8");
      inMemoryConfig = JSON.parse(raw);
      console.log(`[LocalStorage] Configuração carregada do disco.`);
    }
  } catch (e) {
    console.warn("[LocalStorage] Erro ao carregar dados locais dos arquivos:", e);
  }
}

function saveEmpreendimentosToFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const list = Array.from(inMemoryEmpreendimentos.values());
    fs.writeFileSync(EMPREENDIMENTOS_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch (e) {
    console.warn("[LocalStorage] Erro ao salvar empreendimentos no disco:", e);
  }
}

// ── ETAPA 1 DA AUDITORIA (25/12/2026) — leitura fresca e
// gravação condicional (atômica) dos empreendimentos ────────
// As rotas de gravação de empreendimento NÃO usam mais o
// inMemoryEmpreendimentos como base (era a cópia velha que
// sobrescrevia o registro) e NÃO respondem ok antes de gravar:
// lêem o estado FRESCO do banco, conferem a versão e gravam
// com a versão esperada NA CONDIÇÃO da escrita (nenhuma linha
// alterada = 409) — só respondem depois da gravação
// confirmada. Ver server/empreendimentoVersao.ts.

/** Estado FRESCO de um empreendimento, direto da fonte:
 *  Supabase (cadastro-mãe compartilhado) → DB local → memória
 *  (último recurso, quando nenhuma fonte responde). */
async function lerEmpreendimentoFresco(id: string): Promise<any | null> {
  if (supabase && isSupabaseAvailableForRead()) {
    try {
      const { data, error } = await supabase
        .from("empreendimentos")
        .select("id, data")
        .eq("id", id)
        .maybeSingle();
      if (!error && data?.data) return { ...data.data, id: data.id || id };
      if (error) {
        supabaseStatus = { ok: false, lastChecked: Date.now(), error: error.message };
      }
    } catch (e: any) {
      supabaseStatus = { ok: false, lastChecked: Date.now(), error: e?.message || "Erro Supabase" };
    }
  }
  if (isDbAvailable) {
    try {
      const rows = await db
        .select()
        .from(empreendimentos)
        .where(eq(empreendimentos.id, id));
      if (rows && rows.length > 0 && rows[0].data) return rows[0].data;
    } catch (e: any) {
      console.warn("[Empreendimentos] DB local fetch error:", e?.message);
    }
  }
  return inMemoryEmpreendimentos.get(id) ?? null;
}

/** Ids existentes hoje no banco (pra POST distinguir criação
 *  de sobrescrita na conferência de versão). */
async function idsEmpreendimentosExistentes(): Promise<Set<string> | null> {
  if (supabase && isSupabaseAvailableForRead()) {
    try {
      const { data, error } = await supabase.from("empreendimentos").select("id");
      if (!error && Array.isArray(data)) {
        return new Set(data.map((r: any) => String(r.id)));
      }
    } catch {}
  }
  if (isDbAvailable) {
    try {
      const rows = await db
        .select({ id: empreendimentos.id })
        .from(empreendimentos)
        .where(eq(empreendimentos.userId, SHARED_DATA_USER));
      return new Set(rows.map((r: any) => String(r.id)));
    } catch {}
  }
  // Nenhuma fonte externa respondeu (modo só-local): a memória
  // do processo é a fonte que resta.
  return new Set(Array.from(inMemoryEmpreendimentos.keys()));
}

/**
 * Grava UM empreendimento de forma CONDICIONAL (atômica) e
 * ESPERA a confirmação. `dataSemVersao` é o dado a gravar SEM
 * o carimbo final: a versão gravada é sempre base+1, carimbada
 * aqui dentro (comNovaVersao).
 *
 * A condição de versão viaja NA PRÓPRIA ESCRITA — é o que
 * fecha a janela de corrida que existia entre "ler, conferir
 * e gravar": duas gravações simultâneas com a mesma base NÃO
 * passam juntas, porque a primeira muda a versão no banco e a
 * segunda não encontra mais nenhuma linha na versão esperada.
 * Nenhuma linha alterada = ErroVersaoEmpreendimento
 * (conflito_versao) → a rota responde 409.
 *
 * Onde a condição vale (a "fonte principal"):
 *  · Supabase configurado → ele é o cadastro-mãe: UPDATE
 *    condicional em data->>'versaoRegistro'
 *    (gravarComTravaVersao, a mesma primitiva CAS dos fluxos
 *    de servidor); criação (existia=false) = INSERT, e id
 *    duplicado no INSERT é conflito, não erro 500.
 *  · Sem Supabase, com DB local → UPDATE condicional
 *    equivalente no Postgres local (mesma condição no jsonb);
 *    criação = INSERT com onConflictDoNothing + returning.
 *  · Sem nenhuma fonte (modo só-local) → confere-e-grava
 *    SÍNCRONO sobre a memória do processo: sem await entre
 *    conferir e gravar, é atômico dentro do processo.
 * Os espelhos (DB local quando o Supabase é a fonte; memória e
 * arquivo sempre, como cache do processo) recebem o MESMO dado
 * já carimbado, sem condição — quem decide é a fonte
 * principal. Falha da fonte principal = exceção (a rota
 * responde erro e NADA muda em memória).
 */
async function gravarEmpreendimentoCondicional(
  id: string,
  base: number,
  existia: boolean,
  dataSemVersao: any
): Promise<void> {
  const dataToSave = comNovaVersao({ ...dataSemVersao, id }, base);
  const novoConflito = async (): Promise<ErroVersaoEmpreendimento> => {
    const fresco = await lerEmpreendimentoFresco(id).catch(() => null);
    return new ErroVersaoEmpreendimento(
      "conflito_versao",
      fresco ? versaoDoRegistro(fresco) : null,
      `Gravação recusada: este registro foi alterado por outra gravação ao mesmo tempo (sua cópia está na versão ${base}). Recarregue o empreendimento e tente de novo — nada foi gravado.`
    );
  };

  if (supabase) {
    if (existia) {
      let gravou = false;
      try {
        gravou = await gravarComTravaVersao(supabase, id, base, { ...dataSemVersao, id });
      } catch (e: any) {
        supabaseStatus = { ok: false, lastChecked: Date.now(), error: e?.message || "Erro Supabase" };
        throw new Error(`Falha ao gravar no cadastro: ${e?.message || String(e)}`);
      }
      if (!gravou) throw await novoConflito();
    } else {
      const { error } = await supabase
        .from("empreendimentos")
        .insert({ id, user_id: SHARED_DATA_USER, data: dataToSave });
      if (error) {
        supabaseStatus = { ok: false, lastChecked: Date.now(), error: error.message };
        // Id duplicado = outro processo criou o mesmo registro
        // no meio do caminho: é conflito de versão, não erro 500.
        if ((error as any).code === "23505" || /duplicate|unique/i.test(error.message || "")) {
          throw await novoConflito();
        }
        throw new Error(`Falha ao gravar no cadastro: ${error.message}`);
      }
    }
    supabaseStatus = { ok: true, lastChecked: Date.now(), error: null };
    if (isDbAvailable) {
      await db
        .insert(empreendimentos)
        .values({ id, userId: SHARED_DATA_USER, data: dataToSave })
        .onConflictDoUpdate({ target: empreendimentos.id, set: { data: dataToSave } });
    }
  } else if (isDbAvailable) {
    if (existia) {
      const condVersao =
        base > 0
          ? sql`${empreendimentos.data}->>'versaoRegistro' = ${String(base)}`
          : sql`${empreendimentos.data}->>'versaoRegistro' IS NULL`;
      const afetados = await db
        .update(empreendimentos)
        .set({ data: dataToSave })
        .where(and(eq(empreendimentos.id, id), condVersao))
        .returning({ id: empreendimentos.id });
      if (!afetados || afetados.length !== 1) throw await novoConflito();
    } else {
      const inseridos = await db
        .insert(empreendimentos)
        .values({ id, userId: SHARED_DATA_USER, data: dataToSave })
        .onConflictDoNothing({ target: empreendimentos.id })
        .returning({ id: empreendimentos.id });
      if (!inseridos || inseridos.length !== 1) throw await novoConflito();
    }
  } else {
    // Modo só-local: confere-e-grava síncrono — sem await
    // entre a conferência e a gravação na memória, o par é
    // atômico dentro do processo (no caminho de sucesso; na
    // recusa nada é gravado).
    const atualMem = inMemoryEmpreendimentos.get(id);
    if (existia) {
      if (!atualMem || versaoDoRegistro(atualMem) !== base) throw await novoConflito();
    } else if (atualMem) {
      throw await novoConflito();
    }
  }
  inMemoryEmpreendimentos.set(id, dataToSave);
  saveEmpreendimentosToFile();
}

/** Resposta padrão de erro da trava de versão. */
function responderErroVersao(res: any, e: unknown): boolean {
  if (e instanceof ErroVersaoEmpreendimento) {
    res.status(e.codigo === "conflito_versao" ? 409 : 400).json({
      ok: false,
      error: e.message,
      codigo: e.codigo,
      versaoAtual: e.versaoAtual,
    });
    return true;
  }
  return false;
}

function saveClientesToFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const list = Array.from(inMemoryClientes.values());
    fs.writeFileSync(CLIENTES_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch (e) {
    console.warn("[LocalStorage] Erro ao salvar clientes no disco:", e);
  }
}

function saveVendasToFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const list = Array.from(inMemoryVendas.values());
    fs.writeFileSync(VENDAS_FILE, JSON.stringify(list, null, 2), "utf-8");
  } catch (e) {
    console.warn("[LocalStorage] Erro ao salvar vendas no disco:", e);
  }
}

function saveConfigFile() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(inMemoryConfig, null, 2), "utf-8");
  } catch (e) {
    console.warn("[LocalStorage] Erro ao salvar config no disco:", e);
  }
}

// Carregar dados persistidos no disco na inicialização do módulo
loadLocalFilesData();

let geminiAIClient: GoogleGenAI | null = null;
function getGeminiAI(): GoogleGenAI | null {
  const apiKey = process.env.AI_INTEGRATIONS_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return null;
  if (!geminiAIClient) {
    geminiAIClient = new GoogleGenAI({
      apiKey,
      ...(process.env.AI_INTEGRATIONS_GEMINI_BASE_URL ? {
        httpOptions: { apiVersion: "", baseUrl: process.env.AI_INTEGRATIONS_GEMINI_BASE_URL },
      } : {}),
    });
  }
  return geminiAIClient;
}

const GEMINI_MODEL = "gemini-2.5-flash";

async function geminiText(prompt: string): Promise<string> {
  const client = getGeminiAI();
  if (!client) {
    throw new Error("GEMINI_API_KEY não configurada.");
  }
  const response = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: [{ role: "user", parts: [{ text: prompt }] }],
  });
  return response.text ?? "{}";
}

async function geminiMultipart(parts: any[]): Promise<string> {
  const client = getGeminiAI();
  if (!client) {
    throw new Error("GEMINI_API_KEY não configurada.");
  }
  const response = await client.models.generateContent({
    model: GEMINI_MODEL,
    contents: [{ role: "user", parts }],
  });
  return response.text ?? "{}";
}

// --- Transcrição de áudio (Groq / Whisper) ---
// Mesma solução do CRM Rafa Arts (api/_lib/groq-transcricao.js): a chave fica
// SÓ no servidor (env GROQ_API_KEY) — nunca no navegador/bundle.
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
function groqFormatoAudio(contentType: string): { ext: string; mime: string } {
  const mime = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (/(ogg|opus|ogx)/.test(mime)) return { ext: "ogg", mime: "audio/ogg" };
  if (/(mpeg|mp3|mpga)/.test(mime)) return { ext: "mp3", mime: "audio/mpeg" };
  // Família MP4: extensão VERDADEIRA do contêiner do iPhone —
  // "mp4", não "m4a" (correção 22/12/2026; ver transcreverAudioGroq).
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
    // extensão irmã (mp4 ↔ m4a) UMA vez antes de devolver o 422.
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

// --- JWT Auth helpers ---
function signToken(payload: { id: string; email: string; isAdmin?: boolean }): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

function verifyToken(token: string): { id: string; email: string; isAdmin?: boolean } | null {
  try {
    return jwt.verify(token, JWT_SECRET) as { id: string; email: string; isAdmin?: boolean };
  } catch {
    return null;
  }
}

function extractToken(req: any): string | null {
  const authHeader = req.headers["authorization"];
  if (authHeader?.startsWith("Bearer ")) return authHeader.slice(7);
  return null;
}

// --- Local Auth middleware ---
const isAuthenticated: RequestHandler = (req: any, res, next) => {
  if (!AUTH_ENABLED) return next();

  // JWT token
  const token = extractToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload) {
      req.jwtUser = payload;
      return next();
    }
  }

  // Sessão Express
  if ((req.session as any)?.localUser?.id) return next();
  if (req.isAuthenticated?.() && req.user?.claims?.sub) return next();

  return res.status(401).json({ message: "Unauthorized" });
};

// Dados compartilhados entre todos os usuários autenticados da empresa.
const SHARED_DATA_USER = "shared";

function getUserId(_req: any): string {
  return SHARED_DATA_USER;
}

function getRequestUser(req: any) {
  return req.jwtUser || (req.session as any)?.localUser || req.user?.claims;
}

// Middleware: only admin users can proceed
const isAdminUser: RequestHandler = async (req: any, res, next) => {
  const user = getRequestUser(req);
  if (!user?.id) return res.status(401).json({ error: "Não autenticado." });
  try {
    const dbUser = await localUsersService.findById(user.id);
    if (!dbUser?.is_admin && !user.isAdmin) return res.status(403).json({ error: "Acesso restrito ao administrador." });
    next();
  } catch {
    res.status(500).json({ error: "Erro ao verificar permissão." });
  }
};

// POST /api/auth/register
app.post("/api/auth/register", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password || password.length < 6) {
      return res.status(400).json({ error: "E-mail e senha (mínimo 6 caracteres) são obrigatórios." });
    }
    const existing = await localUsersService.findByEmail(email);
    if (existing) {
      return res.status(400).json({ error: "Este e-mail já está cadastrado." });
    }
    const user = await localUsersService.create({ id: `lu-${Date.now()}`, email, password, isAdmin: false });
    res.json({ id: user.id, email: user.email });
  } catch (e: any) {
    console.error("Register error:", e);
    res.status(500).json({ error: e?.message || "Erro ao criar usuário." });
  }
});

// POST /api/admin/users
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
    const user = await localUsersService.create({ id: `lu-${Date.now()}`, email, password, isAdmin: isAdmin || false });
    res.json({ id: user.id, email: user.email, isAdmin: user.is_admin, createdAt: user.created_at, permissions: user.permissions ?? {} });
  } catch (e: any) {
    console.error("Create user error:", e);
    res.status(500).json({ error: e?.message || "Erro ao criar usuário." });
  }
});

// GET /api/vendedores — lista enxuta dos usuários/vendedores do
// sistema pro select de vendedor do modal do recibo: qualquer
// usuário LOGADO pode ler (só id/nome/creci — nenhum dado
// sensível). O /api/admin/users continua restrito ao admin.
app.get("/api/vendedores", isAuthenticated, async (_req: any, res) => {
  try {
    const rows = await localUsersService.listAll();
    res.json(rows.map(r => ({ id: r.id, nome: (r.profile as any)?.nome || r.email, creci: (r.profile as any)?.creci || "" })));
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao buscar vendedores." });
  }
});

// GET /api/admin/users
app.get("/api/admin/users", isAuthenticated, isAdminUser, async (_req, res) => {
  try {
    const rows = await localUsersService.listAll();
    res.json(rows.map(u => ({ id: u.id, email: u.email, isAdmin: u.is_admin, createdAt: u.created_at, permissions: u.permissions ?? {}, profile: u.profile ?? {} })));
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao buscar usuários." });
  }
});

// PATCH /api/admin/users/:id/profile
app.patch("/api/admin/users/:id/profile", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { id } = req.params;
    const { nome, creci, telefone, assinaturaUrl, logoUrl, assinaturaReciboUrl } = req.body;
    const upd: Record<string, unknown> = { nome, creci, telefone };
    if (assinaturaUrl !== undefined) upd.assinaturaUrl = assinaturaUrl;
    if (logoUrl !== undefined) upd.logoUrl = logoUrl;
    if (assinaturaReciboUrl !== undefined) upd.assinaturaReciboUrl = assinaturaReciboUrl;
    await localUsersService.updateProfile(id, upd as any);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao salvar perfil." });
  }
});

// DELETE /api/admin/users/:id
app.delete("/api/admin/users/:id", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { id } = req.params;
    const requester = getRequestUser(req);
    if (id === requester?.id) return res.status(400).json({ error: "Você não pode excluir sua própria conta." });
    await localUsersService.deleteById(id);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao excluir usuário." });
  }
});

// PATCH /api/admin/users/:id/permissions
app.patch("/api/admin/users/:id/permissions", isAuthenticated, isAdminUser, async (req: any, res) => {
  try {
    const { id } = req.params;
    const { permissions } = req.body;
    if (!permissions || typeof permissions !== "object") {
      return res.status(400).json({ error: "Permissões inválidas." });
    }
    await localUsersService.updatePermissions(id, permissions);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao salvar permissões." });
  }
});

// GET /api/auth/profile
app.get("/api/auth/profile", isAuthenticated, async (req: any, res) => {
  try {
    const reqUser = getRequestUser(req);
    const user = await localUsersService.findById(reqUser?.id || "");
    if (!user) return res.status(404).json({ error: "Usuário não encontrado." });
    res.json(user.profile ?? {});
  } catch (e: any) {
    res.status(500).json({ error: "Erro ao buscar perfil." });
  }
});

// PATCH /api/auth/profile
app.patch("/api/auth/profile", isAuthenticated, async (req: any, res) => {
  try {
    const reqUser = getRequestUser(req);
    const { nome, creci, telefone, assinaturaUrl, logoUrl, assinaturaReciboUrl } = req.body;
    const upd: Record<string, unknown> = { nome, creci, telefone };
    if (assinaturaUrl !== undefined) upd.assinaturaUrl = assinaturaUrl;
    if (logoUrl !== undefined) upd.logoUrl = logoUrl;
    if (assinaturaReciboUrl !== undefined) upd.assinaturaReciboUrl = assinaturaReciboUrl;
    await localUsersService.updateProfile(reqUser?.id || "", upd as any);
    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao salvar perfil." });
  }
});

// POST /api/auth/login
app.post("/api/auth/login", async (req: any, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Preencha e-mail e senha." });
    }
    const user = await localUsersService.findByEmail(email);
    if (!user) {
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }
    const match = await localUsersService.verifyPassword(user, password);
    if (!match) {
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }

    if (req.session) {
      (req.session as any).localUser = { id: user.id, email: user.email, isAdmin: user.is_admin };
    }

    const token = signToken({ id: user.id, email: user.email, isAdmin: user.is_admin });
    res.json({
      id: user.id,
      email: user.email,
      isAdmin: user.is_admin,
      permissions: user.permissions ?? {},
      profile: user.profile ?? {},
      token,
    });
  } catch (e: any) {
    console.error("Login error:", e);
    res.status(500).json({ error: e?.message || "Erro ao entrar." });
  }
});

// POST /api/auth/logout
app.post("/api/auth/logout", (req: any, res) => {
  if (req.session) {
    (req.session as any).localUser = null;
    req.session.destroy(() => {});
  }
  res.json({ ok: true });
});

// GET /api/auth/user
app.get("/api/auth/user", async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!AUTH_ENABLED) {
    return res.json({ id: DEFAULT_USER_ID, email: "admin@sistema.local", isAdmin: true, permissions: {} });
  }

  const token = extractToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload) {
      try {
        const row = await localUsersService.findById(payload.id);
        const publicUser = {
          id: payload.id,
          email: row?.email ?? payload.email,
          isAdmin: row?.is_admin ?? payload.isAdmin ?? false,
          permissions: row?.permissions ?? {},
          profile: row?.profile ?? {},
        };
        return res.json({
          ...publicUser,
          // JUNÇÃO CONTRATOS (fase 2): chave ADITIVA no formato que
          // o módulo Contratos espera (body.user, com is_admin) —
          // o front do Rumo continua lendo os campos do topo.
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
        return res.json({ id: payload.id, email: payload.email, isAdmin: payload.isAdmin ?? false, permissions: {}, profile: {} });
      }
    }
    return res.status(401).json({ message: "Token inválido." });
  }

  const localUser = (req.session as any)?.localUser;
  if (localUser?.id) {
    try {
      const row = await localUsersService.findById(localUser.id);
      const publicUser = {
        id: localUser.id,
        email: row?.email ?? localUser.email,
        isAdmin: row?.is_admin ?? localUser.isAdmin ?? false,
        permissions: row?.permissions ?? {},
        profile: row?.profile ?? {},
      };
      return res.json({
        ...publicUser,
        // JUNÇÃO CONTRATOS (fase 2): mesma chave aditiva `user`
        // da branch por token, no formato do módulo Contratos.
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
      return res.json({ id: localUser.id, email: localUser.email, isAdmin: false, permissions: {}, profile: {} });
    }
  }

  if (req.isAuthenticated?.()) {
    const userId = req.user?.claims?.sub;
    return res.json({ id: userId, email: req.user?.claims?.email, isAdmin: false, permissions: {} });
  }

  return res.status(401).json({ message: "Unauthorized" });
});

// ============================================================
// JUNÇÃO CONTRATOS (fase 2) — endpoints do módulo Contratos
// (/api/contracts/*, /api/saved-parties, /api/auth/users), os
// mesmos montados na função da Vercel (api/index.ts) a partir do
// módulo compartilhado server/contratosApi.ts. Autenticação = a
// deste servidor (isAuthenticated: JWT do login único ou sessão);
// a identidade validada é repassada ao router. Montado aqui, antes
// do fallback estático registrado em startServer().
// ============================================================
app.use(
  "/api",
  createContratosRouter((req: any) => {
    // Mesma verificação do isAuthenticated deste servidor (JWT do
    // login único via verifyToken, ou a sessão local) — o router
    // faz a própria checagem por rota para não bloquear as rotas
    // públicas registradas depois daqui (/api/db-status,
    // /api/auth/setup, /api/proxy-image...).
    const token = extractToken(req);
    if (token) {
      const payload = verifyToken(token);
      if (payload?.id) {
        return { id: payload.id, email: payload.email, isAdmin: !!payload.isAdmin };
      }
    }
    const u = (req.session as any)?.localUser;
    return u?.id ? { id: u.id, email: u.email, isAdmin: !!u.isAdmin } : null;
  })
);

// ============================================================
// MONITORAMENTO — status + webhook da Evolution API
// (server/monitoramentoWebhook.ts, também montado na função da
// Vercel em api/index.ts). O webhook NÃO usa o login do Rumo:
// valida o próprio segredo (MONITORAMENTO_WEBHOOK_SECRET). Sem a
// Evolution configurada, o status responde "aguardando_conexao".
// As rotas de conexão/grupos do MESMO router exigem ADMIN: a
// identidade resolvida (JWT via verifyToken ou sessão) é
// repassada como resolvedor, igual ao router de Contratos acima.
// PAINEL DE CONSUMO DA VERCEL (server/vercelConsumo.ts): também
// só admin, com o mesmo resolvedor.
// ============================================================
const resolverUsuarioAdmin = (req: any) => {
  const token = extractToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload?.id) {
      return { id: payload.id, email: payload.email, isAdmin: !!payload.isAdmin };
    }
  }
  const u = (req.session as any)?.localUser;
  return u?.id ? { id: u.id, email: u.email, isAdmin: !!u.isAdmin } : null;
};
app.use("/api", createMonitoramentoRouter(resolverUsuarioAdmin));
app.use("/api", createAgenteRouter(resolverUsuarioAdmin));
app.use("/api", createVercelConsumoRouter(resolverUsuarioAdmin));

// Página pública de assinatura com o nome do cliente no título
// (prévia do WhatsApp). Em dev (Vite) a página é servida pelo
// middleware do Vite; em produção, este handler injeta as metas
// no index.html do build. Qualquer falha cai para o próximo
// handler (a SPA normal).
app.get("/assinar/:token", (req: any, res: any, next: any) => {
  if (process.env.NODE_ENV !== "production") return next();
  return handleAssinarOgPage(req, res, next);
});

function safeParseJson(text: string | undefined | null): any {
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (match) {
      try { return JSON.parse(match[1].trim()); } catch {}
    }
    return {};
  }
}

// --- Proxy de imagens e arquivos remotos (evita bloqueios de CORS e canvas tainted no download de mapas) ---
app.get("/api/proxy-image", async (req: any, res) => {
  const fileUrl = req.query.url as string;
  if (!fileUrl || (!fileUrl.startsWith("http://") && !fileUrl.startsWith("https://"))) {
    return res.status(400).json({ error: "URL inválida." });
  }
  try {
    const upstream = await fetch(fileUrl);
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Falha ao obter imagem remota: ${upstream.statusText}` });
    }
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    const arrayBuffer = await upstream.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "public, max-age=86400");
    return res.send(buffer);
  } catch (err: any) {
    console.error("[proxy-image] Erro ao carregar arquivo remoto:", err?.message || err);
    return res.status(500).json({ error: err?.message || "Erro no proxy de imagem." });
  }
});

// --- Upload e armazenamento local de mapas (independente de nuvem/Supabase) ---
const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");
const MAPAS_DIR = path.join(UPLOADS_DIR, "mapas");
if (!fs.existsSync(MAPAS_DIR)) {
  fs.mkdirSync(MAPAS_DIR, { recursive: true });
}
app.use("/uploads", express.static(UPLOADS_DIR, {
  maxAge: "30d",
  setHeaders: (res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
}));

app.post("/api/upload-mapa", express.raw({ type: "*/*", limit: "150mb" }), async (req: any, res) => {
  try {
    const rawFilename = req.headers["x-filename"] || `mapa_${Date.now()}.webp`;
    const safeName = decodeURIComponent(String(rawFilename)).replace(/[^a-zA-Z0-9._-]/g, "_");
    const filePath = path.join(MAPAS_DIR, safeName);
    fs.writeFileSync(filePath, req.body);
    const publicUrl = `/uploads/mapas/${safeName}`;
    console.log(`[Upload] Mapa salvo localmente com sucesso: ${filePath} (${req.body.length} bytes)`);
    return res.json({ ok: true, url: publicUrl, size: req.body.length });
  } catch (err: any) {
    console.error("[Upload] Erro ao salvar mapa localmente:", err?.message || err);
    return res.status(500).json({ error: err?.message || "Erro no upload local" });
  }
});

// --- Empreendimentos ---
app.get("/api/empreendimentos", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (isSupabaseAvailableForRead()) {
      const { data, error } = await supabase.from("empreendimentos").select("id, data");
      if (error) {
        supabaseStatus = { ok: false, lastChecked: Date.now(), error: error.message };
        if (!error.message.includes("exceed_egress_quota")) {
          console.warn("[Empreendimentos] Supabase query error:", error.message);
        }
      } else if (data && data.length > 0) {
        supabaseStatus = { ok: true, lastChecked: Date.now(), error: null };
        const items = data.map((r: any) => ({
          ...(r.data || {}),
          id: r.id || r.data?.id,
        }));
        for (const item of items) {
          if (item.id) inMemoryEmpreendimentos.set(item.id, item);
        }
        saveEmpreendimentosToFile();
        return res.json(items);
      }
    }
  } catch (e: any) {
    supabaseStatus = { ok: false, lastChecked: Date.now(), error: e?.message || "Erro Supabase" };
  }
  try {
    if (isDbAvailable) {
      const rows = await db.select().from(empreendimentos);
      if (rows && rows.length > 0) {
        return res.json(rows.map((r: any) => r.data));
      }
    }
  } catch (e: any) {
    console.warn("[Empreendimentos] DB fetch error, falling back to memory:", e?.message);
  }
  res.json(Array.from(inMemoryEmpreendimentos.values()));
});

app.post("/api/empreendimentos", isAuthenticated, async (req: any, res) => {
  try {
    const items: any[] = Array.isArray(req.body) ? req.body : [];
    // ETAPA 1 DA AUDITORIA (25/12/2026) + REVISÃO (25/12/2026):
    //  · SALVAR NUNCA APAGA: esta rota NÃO exclui mais os ids
    //    que não vieram no POST (a versão anterior apagava do
    //    Supabase e do DB local todo registro fora da lista —
    //    lista incompleta ou vazia apagava tudo). Excluir é só
    //    pela rota DELETE /api/empreendimentos/:id.
    //  · SÓ O QUE MUDOU: antes de gravar QUALQUER item, confere
    //    tudo contra o estado fresco. Item cujo conteúdo (mesclado
    //    sobre o fresco) é IGUAL ao do banco não é regravado e
    //    NÃO sobe de versão — salvar a lista não pode subir a
    //    versão dos registros que ninguém mexeu. Item ALTERADO
    //    de registro existente sem versão ou com versão
    //    divergente recusa o POST INTEIRO antes de qualquer
    //    escrita. Item com id NOVO é criação: nasce na versão 1.
    //    (No api/index.ts, o mesmo desenho roda dentro de uma
    //    transação do Postgres; aqui a fonte é o Supabase via
    //    REST, que não oferece transação multi-registro — a
    //    pré-conferência de TODOS os itens antes da PRIMEIRA
    //    escrita + a condição de versão em cada escrita é o
    //    equivalente: conflito de versão, a causa realista de
    //    parada no meio, é detectado antes de gravar qualquer
    //    coisa.)
    const existentes = await idsEmpreendimentosExistentes();
    const preparados: Array<{ id: string; data: any; base: number; existia: boolean; novaVersao: number }> = [];
    const versoes: Record<string, number> = {};
    for (const item of items) {
      if (!item?.id) continue;
      const id = String(item.id);
      const jaExiste = existentes ? existentes.has(id) : false;
      let atual: any | null = null;
      if (jaExiste) {
        atual = await lerEmpreendimentoFresco(id);
      }
      if (atual !== null) {
        // Mescla de comparação: o que o item traria de novo
        // sobre o estado fresco. Se não traz nada, não grava.
        const mesclado = { ...atual, ...item, id };
        if (dadosEquivalentesSemVersao(mesclado, atual)) {
          versoes[id] = versaoDoRegistro(atual);
          continue;
        }
      }
      const base = conferirVersaoBase(atual, versaoBaseDoPedido(item));
      // O dado viaja SEM o carimbo final: quem carimba
      // base+1 é a gravação condicional, na hora da escrita —
      // a pré-conferência acima não basta sozinha (entre ela e
      // a escrita outra gravação pode passar); a condição na
      // escrita é o que fecha a corrida de verdade.
      preparados.push({ id, data: { ...item, id }, base, existia: atual !== null, novaVersao: base + 1 });
      versoes[id] = base + 1;
    }
    // Grava um a um SÓ os alterados/novos, ESPERANDO cada
    // gravação condicional: a resposta ok só sai depois de
    // tudo gravado; conflito ou erro no meio responde erro
    // (409/500).
    for (const p of preparados) {
      await gravarEmpreendimentoCondicional(p.id, p.base, p.existia, p.data);
    }
    res.json({ ok: true, versoes });
  } catch (e: any) {
    if (responderErroVersao(res, e)) return;
    console.error("POST /api/empreendimentos error:", e);
    res.status(500).json({ ok: false, error: e?.message || "Erro ao salvar empreendimentos." });
  }
});

app.put("/api/empreendimentos/:id", isAuthenticated, async (req: any, res) => {
  try {
    const item = req.body;
    if (!item || !req.params.id) return res.status(400).json({ error: "Dados inválidos." });

    // ETAPA 1 DA AUDITORIA (25/12/2026): a base da mescla é o
    // estado FRESCO do banco (não a memória do processo) e a
    // versão que o cliente usou de base tem que bater com a
    // atual — sem versão ou divergente, recusa sem gravar nada.
    const fresco = await lerEmpreendimentoFresco(req.params.id);
    const base = conferirVersaoBase(fresco, versaoBaseDoPedido(item));
    const prev = fresco || {};
    // CORREÇÃO: só considerar "recortado" quando o cliente sinaliza explicitamente essa intenção
    // (mapaRecortado === true). Antes, a simples presença de um mapaCrop residual no payload
    // (ex: de uma edição anterior revertida) já disparava a limpeza do PDF/mapa em QUALQUER
    // salvamento genérico do empreendimento (preço, status de lote, etc.), apagando o mapa
    // mesmo sem o usuário ter recortado nada. Isso fazia mapas cadastrados (ex: Botão, Céu Azul)
    // perderem a referência da imagem/PDF silenciosamente.
    const isRecortado = item.mapaRecortado === true;
    const prevPontos = Array.isArray(prev.mapaPontos) ? prev.mapaPontos : [];
    const itemPontos = Array.isArray(item.mapaPontos) ? item.mapaPontos : null;
    const shouldKeepPrevPontos = prevPontos.length > 0 && (!itemPontos || (itemPontos.length === 0 && !item.forcarLimparPontos));

    const dataToSave = {
      ...prev,
      ...item,
      ...((!item.mapaImagemBase64 && prev.mapaImagemBase64) ? { mapaImagemBase64: prev.mapaImagemBase64 } : {}),
      ...((!item.mapaImagemLeveBase64 && prev.mapaImagemLeveBase64) ? { mapaImagemLeveBase64: prev.mapaImagemLeveBase64 } : {}),
      ...((!item.mapaImagemMedResBase64 && prev.mapaImagemMedResBase64) ? { mapaImagemMedResBase64: prev.mapaImagemMedResBase64 } : {}),
      ...((!item.mapaImagemHighResBase64 && prev.mapaImagemHighResBase64) ? { mapaImagemHighResBase64: prev.mapaImagemHighResBase64 } : {}),
      ...((!item.mapaPdfOriginalBase64 && prev.mapaPdfOriginalBase64) ? { mapaPdfOriginalBase64: prev.mapaPdfOriginalBase64 } : {}),
      ...((!item.mapaImagemUrl && prev.mapaImagemUrl) ? { mapaImagemUrl: prev.mapaImagemUrl } : {}),
      ...((!item.mapaPdfUrl && prev.mapaPdfUrl) ? { mapaPdfUrl: prev.mapaPdfUrl } : {}),
      ...((!item.mapaPdfOriginalName && prev.mapaPdfOriginalName) ? { mapaPdfOriginalName: prev.mapaPdfOriginalName } : {}),
      ...((!item.mapaPdfPagina && prev.mapaPdfPagina) ? { mapaPdfPagina: prev.mapaPdfPagina } : {}),
      ...(shouldKeepPrevPontos ? { mapaPontos: prevPontos } : {}),
      ...((!item.lotesInfo && prev.lotesInfo) ? { lotesInfo: prev.lotesInfo } : {}),
    };
    if (isRecortado) {
      dataToSave.mapaRecortado = true;
    }
    // A versão gravada é SEMPRE base+1 (o versaoRegistro que
    // veio no corpo era a base, não um valor a persistir) —
    // quem carimba é a gravação condicional, na escrita.
    await gravarEmpreendimentoCondicional(req.params.id, base, fresco !== null, {
      ...dataToSave,
      id: req.params.id,
    });

    res.json({ ok: true, versaoRegistro: base + 1 });
  } catch (e: any) {
    if (responderErroVersao(res, e)) return;
    console.error("PUT /api/empreendimentos/:id error:", e);
    res.status(500).json({ ok: false, error: e?.message || "Erro ao salvar empreendimento." });
  }
});

app.put("/api/empreendimentos/:id/pontos", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { mapaPontos } = req.body;
    if (!req.params.id) return res.status(400).json({ error: "ID inválido." });
    // ETAPA 1 DA AUDITORIA (25/12/2026): base = estado FRESCO
    // do banco + versão conferida; só o campo mapaPontos vem
    // do pedido (patch) — o resto é o que está no banco.
    const fresco = await lerEmpreendimentoFresco(req.params.id);
    const base = conferirVersaoBase(fresco, versaoBaseDoPedido(req.body));
    const updatedData = { ...aplicarPatchPontos(fresco || {}, mapaPontos), id: req.params.id };
    await gravarEmpreendimentoCondicional(req.params.id, base, fresco !== null, updatedData);

    res.json({ ok: true, versaoRegistro: base + 1 });
  } catch (e: any) {
    if (responderErroVersao(res, e)) return;
    console.error("PUT /api/empreendimentos/:id/pontos error:", e);
    res.status(500).json({ ok: false, error: e?.message || "Erro ao salvar pontos." });
  }
});

app.put("/api/empreendimentos/:id/lotes", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { lotesInfo } = req.body;
    if (!req.params.id) return res.status(400).json({ error: "ID inválido." });
    // ETAPA 1 DA AUDITORIA (25/12/2026): base fresca + versão
    // conferida; só o campo lotesInfo vem do pedido (patch).
    const fresco = await lerEmpreendimentoFresco(req.params.id);
    const base = conferirVersaoBase(fresco, versaoBaseDoPedido(req.body));
    const updatedData = { ...aplicarPatchLotesInfo(fresco || {}, lotesInfo), id: req.params.id };
    await gravarEmpreendimentoCondicional(req.params.id, base, fresco !== null, updatedData);

    res.json({ ok: true, versaoRegistro: base + 1 });
  } catch (e: any) {
    if (responderErroVersao(res, e)) return;
    console.error("PUT /api/empreendimentos/:id/lotes error:", e);
    res.status(500).json({ ok: false, error: e?.message || "Erro ao salvar lotes." });
  }
});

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
    } = req.body;
    if (!req.params.id) return res.status(400).json({ error: "ID inválido." });
    // ETAPA 1 DA AUDITORIA (25/12/2026): base fresca + versão
    // conferida; só os campos de mapa do pedido mudam (patch).
    const fresco = await lerEmpreendimentoFresco(req.params.id);
    const base = conferirVersaoBase(fresco, versaoBaseDoPedido(req.body));
    const existing = fresco || {};
    // CORTE NÃO-DESTRUTIVO: este endpoint NÃO apaga mais os campos do PDF quando o
    // mapa é recortado (antes zerava mapaPdfOriginalBase64/mapaPdfUrl/nome/página,
    // destruindo o original). O estado pré-corte viaja em mapaOriginalBackup.
    const updatedDataSemVersao = {
      ...existing,
      ...(mapaImagemUrl !== undefined ? { mapaImagemUrl } : {}),
      ...(mapaPdfUrl !== undefined ? { mapaPdfUrl } : {}),
      ...(mapaPdfOriginalBase64 !== undefined ? { mapaPdfOriginalBase64 } : {}),
      ...(mapaPdfOriginalName !== undefined ? { mapaPdfOriginalName } : {}),
      ...(mapaPdfPagina !== undefined ? { mapaPdfPagina } : {}),
      ...(mapaImagemBase64 !== undefined ? { mapaImagemBase64: mapaImagemBase64 ?? null } : {}),
      ...(mapaRecortado !== undefined ? { mapaRecortado } : {}),
      ...(mapaCrop !== undefined ? { mapaCrop } : {}),
      ...(mapaOrientacao !== undefined ? { mapaOrientacao } : {}),
      ...(mapaMarkerReferenceWidth !== undefined ? { mapaMarkerReferenceWidth } : {}),
      ...(mapaImagemNaturalWidth !== undefined ? { mapaImagemNaturalWidth } : {}),
      ...(mapaImagemNaturalHeight !== undefined ? { mapaImagemNaturalHeight } : {}),
      ...(mapaOriginalBackup !== undefined ? { mapaOriginalBackup } : {}),
    };
    await gravarEmpreendimentoCondicional(req.params.id, base, fresco !== null, {
      ...updatedDataSemVersao,
      id: req.params.id,
    });

    res.json({ ok: true, versaoRegistro: base + 1 });
  } catch (e: any) {
    if (responderErroVersao(res, e)) return;
    console.error("PUT /api/empreendimentos/:id/mapa error:", e);
    res.status(500).json({ ok: false, error: e?.message || "Erro ao salvar mapa." });
  }
});

app.delete("/api/empreendimentos/:id", isAuthenticated, async (req: any, res) => {
  try {
    const { id } = req.params;
    inMemoryEmpreendimentos.delete(id);
    saveEmpreendimentosToFile();

    res.json({ ok: true });

    syncSupabaseInBackground("empreendimentos", "delete", id);
    syncDbInBackground(async () => {
      await db.delete(empreendimentos).where(and(eq(empreendimentos.id, id), eq(empreendimentos.userId, SHARED_DATA_USER)));
    });
  } catch (e: any) {
    console.error(e);
    res.json({ ok: true });
  }
});

// --- Clientes ---
app.get("/api/clientes", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (isSupabaseAvailableForRead()) {
      const { data, error } = await supabase.from("clientes").select("id, data");
      if (error) {
        supabaseStatus = { ok: false, lastChecked: Date.now(), error: error.message };
      } else if (data && data.length > 0) {
        supabaseStatus = { ok: true, lastChecked: Date.now(), error: null };
        const items = data.map((r: any) => ({
          ...(r.data || {}),
          id: r.id || r.data?.id,
        }));
        for (const it of items) {
          if (it.id) inMemoryClientes.set(it.id, it);
        }
        saveClientesToFile();
        return res.json(items);
      }
    }
  } catch (e: any) {
    console.warn("[Clientes] Supabase fetch error:", e?.message);
  }
  try {
    if (isDbAvailable) {
      const rows = await db.select().from(clientes);
      if (rows && rows.length > 0) {
        return res.json(rows.map((r: any) => r.data));
      }
    }
  } catch (e: any) {
    console.warn("[Clientes] DB fetch error, falling back to memory:", e?.message);
  }
  res.json(Array.from(inMemoryClientes.values()));
});

app.get("/api/clientes/:id", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  const mem = inMemoryClientes.get(req.params.id);
  if (mem) return res.json(mem);
  try {
    if (supabase) {
      const { data, error } = await supabase.from("clientes").select("id, data").eq("id", req.params.id).maybeSingle();
      if (!error && data?.data) return res.json({ ...data.data, id: data.id });
    }
    if (isDbAvailable) {
      const [row] = await db.select().from(clientes).where(eq(clientes.id, req.params.id));
      if (row) return res.json(row.data);
    }
  } catch {}
  res.status(404).json({ error: "Cliente não encontrado" });
});

app.post("/api/clientes", isAuthenticated, async (req: any, res) => {
  try {
    const items: any[] = req.body;
    for (const item of items) {
      inMemoryClientes.set(item.id, item);
    }
    saveClientesToFile();
    res.json({ ok: true });

    if (supabase) {
      const rows = items.map((item) => ({
        id: item.id,
        user_id: SHARED_DATA_USER,
        data: item,
      }));
      syncSupabaseInBackground("clientes", "upsert", rows);
    }
    syncDbInBackground(async () => {
      const existing = await db.select({ id: clientes.id }).from(clientes).where(eq(clientes.userId, SHARED_DATA_USER));
      const existingIds = new Set(existing.map((e: any) => e.id));
      const newIds = new Set(items.map((e: any) => e.id));
      for (const id of existingIds) {
        if (!newIds.has(id)) {
          await db.delete(clientes).where(and(eq(clientes.id, id as string), eq(clientes.userId, SHARED_DATA_USER)));
        }
      }
      for (const item of items) {
        await db.insert(clientes).values({ id: item.id, userId: SHARED_DATA_USER, data: item }).onConflictDoUpdate({ target: clientes.id, set: { data: item } });
      }
    });
  } catch (e: any) {
    console.error("POST /api/clientes error:", e);
    res.json({ ok: true });
  }
});

app.put("/api/clientes/:id", isAuthenticated, async (req: any, res) => {
  try {
    const item = req.body;
    if (!item || !req.params.id) return res.status(400).json({ error: "Dados inválidos." });
    inMemoryClientes.set(req.params.id, item);
    saveClientesToFile();

    res.json({ ok: true });

    syncSupabaseInBackground("clientes", "upsert", {
      id: req.params.id,
      user_id: SHARED_DATA_USER,
      data: item,
    });
    syncDbInBackground(async () => {
      await db.insert(clientes)
        .values({ id: req.params.id, userId: SHARED_DATA_USER, data: item })
        .onConflictDoUpdate({ target: clientes.id, set: { data: item } });
    });
  } catch (e: any) {
    console.error("PUT /api/clientes/:id error:", e);
    res.json({ ok: true });
  }
});

app.delete("/api/clientes/:id", isAuthenticated, async (req: any, res) => {
  try {
    inMemoryClientes.delete(req.params.id);
    saveClientesToFile();

    res.json({ ok: true });

    syncSupabaseInBackground("clientes", "delete", req.params.id);
    syncDbInBackground(async () => {
      await db.delete(clientes).where(and(eq(clientes.id, req.params.id), eq(clientes.userId, SHARED_DATA_USER)));
    });
  } catch (e: any) {
    console.error("DELETE /api/clientes/:id error:", e);
    res.json({ ok: true });
  }
});

// --- Vendas ---
app.get("/api/vendas", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (isSupabaseAvailableForRead()) {
      const { data, error } = await supabase.from("vendas").select("id, data");
      if (error) {
        supabaseStatus = { ok: false, lastChecked: Date.now(), error: error.message };
      } else if (data && data.length > 0) {
        supabaseStatus = { ok: true, lastChecked: Date.now(), error: null };
        const items = data.map((r: any) => ({
          ...(r.data || {}),
          id: r.id || r.data?.id,
        }));
        for (const it of items) {
          if (it.id) inMemoryVendas.set(it.id, it);
        }
        saveVendasToFile();
        return res.json(items);
      }
    }
  } catch (e: any) {
    console.warn("[Vendas] Supabase fetch error:", e?.message);
  }
  try {
    if (isDbAvailable) {
      const rows = await db.select().from(vendas);
      if (rows && rows.length > 0) {
        return res.json(rows.map((r: any) => r.data));
      }
    }
  } catch (e: any) {
    console.warn("[Vendas] DB fetch error, falling back to memory:", e?.message);
  }
  res.json(Array.from(inMemoryVendas.values()));
});

app.post("/api/vendas", isAuthenticated, async (req: any, res) => {
  try {
    const items: any[] = req.body;
    for (const item of items) {
      inMemoryVendas.set(item.id, item);
    }
    saveVendasToFile();
    res.json({ ok: true });

    if (supabase) {
      const rows = items.map((item) => ({
        id: item.id,
        user_id: SHARED_DATA_USER,
        data: item,
      }));
      syncSupabaseInBackground("vendas", "upsert", rows);
    }
    syncDbInBackground(async () => {
      const existing = await db.select({ id: vendas.id }).from(vendas).where(eq(vendas.userId, SHARED_DATA_USER));
      const existingIds = new Set(existing.map((e: any) => e.id));
      const newIds = new Set(items.map((e: any) => e.id));
      for (const id of existingIds) {
        if (!newIds.has(id)) {
          await db.delete(vendas).where(and(eq(vendas.id, id as string), eq(vendas.userId, SHARED_DATA_USER)));
        }
      }
      for (const item of items) {
        await db.insert(vendas).values({ id: item.id, userId: SHARED_DATA_USER, data: item }).onConflictDoUpdate({ target: vendas.id, set: { data: item } });
      }
    });
  } catch (e: any) {
    console.error("POST /api/vendas error:", e);
    res.json({ ok: true });
  }
});

app.put("/api/vendas/:id", isAuthenticated, async (req: any, res) => {
  try {
    const item = req.body;
    if (!item || !req.params.id) return res.status(400).json({ error: "Dados inválidos." });
    inMemoryVendas.set(req.params.id, item);
    saveVendasToFile();

    res.json({ ok: true });

    syncSupabaseInBackground("vendas", "upsert", {
      id: req.params.id,
      user_id: SHARED_DATA_USER,
      data: item,
    });
    syncDbInBackground(async () => {
      await db.insert(vendas)
        .values({ id: req.params.id, userId: SHARED_DATA_USER, data: item })
        .onConflictDoUpdate({ target: vendas.id, set: { data: item } });
    });
  } catch (e: any) {
    console.error("PUT /api/vendas/:id error:", e);
    res.json({ ok: true });
  }
});

app.delete("/api/vendas/:id", isAuthenticated, async (req: any, res) => {
  try {
    inMemoryVendas.delete(req.params.id);
    saveVendasToFile();

    res.json({ ok: true });

    syncSupabaseInBackground("vendas", "delete", req.params.id);
    syncDbInBackground(async () => {
      await db.delete(vendas).where(and(eq(vendas.id, req.params.id), eq(vendas.userId, SHARED_DATA_USER)));
    });
  } catch (e: any) {
    console.error("DELETE /api/vendas/:id error:", e);
    res.json({ ok: true });
  }
});

// --- App Config ---
// CORREÇÃO 23/12/2026 (seleção de grupos do Monitoramento "salvava e
// sumia"): a linha canônica do app_config é user_id = SHARED_DATA_USER
// ('shared'). Leituras antigas usavam .limit(1) SEM filtro — com mais
// de uma linha na tabela, a linha devolvida era arbitrária. E o POST
// gravava o objeto do cliente INTEIRO por cima da linha, apagando as
// chaves que são só do servidor (monitoramentoGruposSelecionados,
// monitoramentoWhatsappAceites, HistAuto, Responder, GruposCache).
// Daqui pra frente: leitura SEMPRE filtrada pela linha 'shared' e
// escrita SEMPRE por merge (lê o atual → mescla → grava), preservando
// as chaves que quem grava não conhece.
async function lerConfigCompartilhadaSupabase(): Promise<Record<string, any> | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("app_config")
    .select("data")
    .eq("user_id", SHARED_DATA_USER)
    .maybeSingle();
  if (error || !data?.data) return null;
  return data.data as Record<string, any>;
}

async function gravarConfigCompartilhadaMerge(
  parcial: Record<string, any>
): Promise<Record<string, any>> {
  const atual = (await lerConfigCompartilhadaSupabase()) ?? {};
  const mesclado = { ...atual, ...parcial };
  if (supabase) {
    const { error } = await supabase
      .from("app_config")
      .upsert({ user_id: SHARED_DATA_USER, data: mesclado });
    if (error) console.warn("[Config] merge upsert aviso:", error.message);
  }
  return mesclado;
}

app.get("/api/config", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (supabase) {
      const dados = await lerConfigCompartilhadaSupabase();
      if (dados) {
        inMemoryConfig = dados;
        return res.json(dados);
      }
    }
  } catch (e: any) {
    console.warn("[Config] Supabase fetch error:", e?.message);
  }
  try {
    if (isDbAvailable) {
      const [row] = await db.select().from(appConfig).where(eq(appConfig.userId, SHARED_DATA_USER));
      if (row?.data) return res.json(row.data);
    }
  } catch (e: any) {
    console.warn("[Config] DB fetch error, falling back to memory:", e?.message);
  }
  res.json(inMemoryConfig);
});

app.post("/api/config", isAuthenticated, async (req: any, res) => {
  try {
    const config = req.body;
    inMemoryConfig = { ...inMemoryConfig, ...config };
    saveConfigFile();

    res.json({ ok: true });

    // Merge no Supabase (nunca substituição): preserva as chaves de
    // servidor que o objeto do cliente não conhece.
    void (async () => {
      const mesclado = await gravarConfigCompartilhadaMerge(config);
      inMemoryConfig = mesclado;
      saveConfigFile();
    })().catch((e: any) => console.warn("[Config] merge aviso:", e?.message));
    syncDbInBackground(async () => {
      const [rowDb] = await db.select().from(appConfig).where(eq(appConfig.userId, SHARED_DATA_USER));
      const atualDb: Record<string, any> =
        rowDb?.data && typeof rowDb.data === "object" ? (rowDb.data as Record<string, any>) : {};
      const mescladoDb = { ...atualDb, ...config };
      await db.insert(appConfig).values({ userId: SHARED_DATA_USER, data: mescladoDb }).onConflictDoUpdate({ target: appConfig.userId, set: { data: mescladoDb } });
    });
  } catch (e: any) {
    console.error("POST /api/config error:", e);
    res.json({ ok: true });
  }
});

// --- Recibo: numeração sequencial ---
// Mesmo contrato da API de produção: reserva o próximo número do
// contador persistido na config compartilhada (reciboContador).
app.post("/api/recibo/proximo-numero", isAuthenticated, async (req: any, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    // Recarrega a config mais recente (linha 'shared', leitura
    // filtrada) antes de incrementar, pra não sobrescrever mudanças
    // feitas em outra sessão.
    try {
      const dados = await lerConfigCompartilhadaSupabase();
      if (dados) inMemoryConfig = dados;
    } catch (e: any) {
      console.warn("[Recibo] Supabase fetch error:", e?.message);
    }
    const atual = Number.isFinite(Number(inMemoryConfig?.reciboContador)) ? Number(inMemoryConfig.reciboContador) : 0;
    const proximo = atual + 1;
    inMemoryConfig = { ...inMemoryConfig, reciboContador: proximo };
    saveConfigFile();
    // Merge: grava SÓ o contador por cima do objeto atual da linha —
    // nunca o objeto inteiro (preserva as chaves de servidor).
    void gravarConfigCompartilhadaMerge({ reciboContador: proximo }).catch(
      (e: any) => console.warn("[Recibo] merge aviso:", e?.message)
    );
    syncDbInBackground(async () => {
      await db.insert(appConfig).values({ userId: SHARED_DATA_USER, data: inMemoryConfig }).onConflictDoUpdate({ target: appConfig.userId, set: { data: inMemoryConfig } });
    });
    res.json({ numero: String(proximo).padStart(6, "0") });
  } catch (e: any) {
    console.error("POST /api/recibo/proximo-numero error:", e);
    res.status(500).json({ error: e?.message || "Failed to allocate receipt number" });
  }
});

// --- Gemini AI Proxy ---
app.post("/api/gemini/extract-sale", isAuthenticated, async (req, res) => {
  try {
    const { rawText } = req.body;
    const prompt = `Extraia os dados do texto abaixo e responda SOMENTE em JSON puro, sem markdown, sem explicações, no formato: {"nomeComprador":"","cpf":"","rg":"","orgaoEmissor":"","nascimento":"YYYY-MM-DD ou vazio","estadoCivil":"","profissao":"","nacionalidade":"","endereco":"","numero":"","bairro":"","cidade":"","estado":"","cep":"","telefone1":"","telefone2":"","numeroLote":"","quadra":"","empreendimento":"","lotesExtras":[],"gruposQuadras":[],"valorLote":null,"valorEntrada":null,"quantidadeParcelas":null,"valorParcela":null,"avista":false,"dataVencimento":"YYYY-MM-DD ou vazio","vendedor":""}.\n\nREGRAS DE NEGÓCIO (obrigatórias):\n- NUNCA invente ou estime dado: campo que não estiver no texto retorna "" ou null. Nunca complete dígitos de CPF, RG, telefone ou CEP; nunca presuma estado civil, dia de vencimento ou valores.\n- FÓRMULA DO TOTAL: valorLote = valorEntrada + quantidadeParcelas × valorParcela. Se o texto traz entrada, nº de parcelas e valor da parcela mas NÃO traz o total, calcule e preencha valorLote pela fórmula. Se o texto traz um total diferente da fórmula, mantenha o total do texto.\n- ABREVIAÇÕES: "500 e 100x300" = entrada 500 e 100 parcelas de 300; "NxVALOR" = N parcelas de VALOR; "700 de entrada e 100 parcelas de 350".\n- À VISTA: se o texto diz "à vista" ou "a vista", retorne avista=true e valorEntrada igual ao valor total citado.\n- EMPREENDIMENTOS ESPECIAIS (Mararu Ville, Mararu Ville 2, Bela Vista do Mararu): a entrada é R$ 600 por lote (some 600 por cada lote da venda); NÃO preencha valorLote (deixe null) mesmo que dê pra calcular — nesses empreendimentos o valor total fica em branco; quantidadeParcelas só se estiver no texto (os planos deles são 36, 120 ou 180).\n- LOTES: numeroLote é o lote principal; outros lotes da MESMA quadra vão em lotesExtras (ex: ["11","12"]); lotes de OUTRAS quadras vão em gruposQuadras (ex: [{"quadra":"13","lotes":["5"]}]).\n- VENDEDOR: só preencha quando o texto citar o vendedor.\n\nIMPORTANTE: nascimento e dataVencimento devem estar no formato YYYY-MM-DD (ex: 1990-05-20). Campos não encontrados retorne "" ou null.\n\nTexto:\n${rawText}`;
    const raw = await geminiText(prompt);
    res.json(safeParseJson(raw.replace(/```json|```/g, "").trim()));
  } catch (err: any) {
    // A causa real (inclusive status da API externa, ex.: chave inválida)
    // fica SÓ no log do servidor. Ao cliente vai 502 com mensagem clara —
    // nunca o status cru da IA, para não ser confundido com o 401 de login.
    console.error("Gemini extract-sale error:", err?.message || err);
    res.status(502).json({ error: "O serviço de leitura (IA) está indisponível no momento. Tente novamente em instantes." });
  }
});

app.post("/api/gemini/smart-paste", isAuthenticated, async (req, res) => {
  try {
    const { rawText } = req.body;
    if (!rawText?.trim()) return res.status(400).json({ error: "Texto vazio." });

    const prompt = `Extraia os dados do texto abaixo e retorne APENAS um JSON válido, sem markdown, sem explicação.\n\nTexto:\n${rawText}\n\nRetorne exatamente neste formato:\n{\n  "nome": "",\n  "nacionalidade": "",\n  "rg": "",\n  "cpf": "",\n  "estadoCivil": "",\n  "profissao": "",\n  "nascimento": "YYYY-MM-DD",\n  "endereco": "",\n  "numero": "",\n  "bairro": "",\n  "cidade": "",\n  "estado": "",\n  "cep": "",\n  "telefone1": "",\n  "telefone2": "",\n  "lote": "",\n  "quadra": "",\n  "empreendimento": "",\n  "lotesExtras": [],\n  "gruposQuadras": [],\n  "avista": false,\n  "orgaoEmissor": "",\n  "vendedor": "",\n  "valorTotal": 0,\n  "entrada": 0,\n  "numeroParcelas": 0,\n  "valorParcela": 0,\n  "diaVencimento": ""\n}\n\nRegras:\n- nascimento: converta DD/MM/YYYY para YYYY-MM-DD\n- cpf: mantenha a máscara 000.000.000-00\n- rg: somente os números/letras do RG, sem órgão emissor; o órgão emissor (ex: SSP AM) vai no campo orgaoEmissor\n- telefone1 e telefone2: apenas dígitos (sem formatação), ex: 92990725820\n- cep: apenas dígitos, ex: 69085190\n- estadoCivil: normalize para Solteiro, Solteira, Casado, Casada, Divorciado, Divorciada, Viúvo, Viúva ou União Estável\n- nacionalidade: ex: Brasileira, Brasileira nata, Portuguesa (capitalize primeira letra)\n- profissao: texto simples, ex: Agricultor, Vendedor, Autônomo\n- valorTotal, entrada, valorParcela: apenas número decimal, sem R$ ou pontos, ex: 18000.00\n- numeroParcelas: apenas o número inteiro\n- diaVencimento: apenas o número do dia, ex: 20\n- Se um campo não existir no texto, retorne string vazia ou 0\n\nREGRAS DE NEGÓCIO (obrigatórias):\n- NUNCA invente ou estime dado: nunca complete dígitos de CPF, RG, telefone ou CEP; nunca presuma estado civil, dia de vencimento ou valores\n- FÓRMULA DO TOTAL: valorTotal = entrada + numeroParcelas × valorParcela. Se o texto traz entrada, nº de parcelas e valor da parcela mas NÃO traz o total, calcule e preencha valorTotal pela fórmula. Se o texto traz um total diferente da fórmula, mantenha o total do texto\n- ABREVIAÇÕES: "500 e 100x300" = entrada 500 e 100 parcelas de 300; "NxVALOR" = N parcelas de VALOR; "700 de entrada e 100 parcelas de 350"\n- avista: true somente se o texto diz "à vista" ou "a vista"; nesse caso, entrada = valor total citado\n- EMPREENDIMENTOS ESPECIAIS (Mararu Ville, Mararu Ville 2, Bela Vista do Mararu): entrada = R$ 600 por lote (some 600 por cada lote da venda); valorTotal fica 0 (em branco) mesmo que dê pra calcular; numeroParcelas só se estiver no texto (os planos deles são 36, 120 ou 180)\n- lotesExtras: outros lotes da MESMA quadra (ex: ["11","12"]); gruposQuadras: lotes de OUTRAS quadras (ex: [{"quadra":"13","lotes":["5"]}])\n- vendedor: só preencha quando o texto citar o vendedor`;

    const raw = await geminiText(prompt);
    res.json(safeParseJson(raw.replace(/```json|```/g, "").trim()));
  } catch (err: any) {
    // A causa real (inclusive status da API externa, ex.: chave inválida)
    // fica SÓ no log do servidor. Ao cliente vai 502 com mensagem clara —
    // nunca o status cru da IA, para não ser confundido com o 401 de login.
    console.error("Gemini smart-paste error:", err?.message || err);
    res.status(502).json({ error: "O serviço de leitura (IA) está indisponível no momento. Tente novamente em instantes." });
  }
});

app.post("/api/gemini/extract-files", isAuthenticated, async (req, res) => {
  try {
    const { files } = req.body;
    if (!files || files.length === 0) {
      return res.status(400).json({ error: "Nenhum arquivo enviado" });
    }
    const parts: any[] = files.map((f: any) => ({ inlineData: { mimeType: f.mimeType, data: f.base64 } }));
    parts.push({ text: `Extraia os dados dos documentos e responda SOMENTE em JSON puro, sem markdown, sem explicações, no formato: {"nomeComprador":"","cpf":"","rg":"","orgaoEmissor":"","nascimento":"YYYY-MM-DD ou vazio","estadoCivil":"","profissao":"","nacionalidade":"","endereco":"","numero":"","bairro":"","cidade":"","estado":"","cep":"","telefone1":"","telefone2":"","numeroLote":"","quadra":"","empreendimento":"","lotesExtras":[],"gruposQuadras":[],"valorLote":null,"valorEntrada":null,"quantidadeParcelas":null,"valorParcela":null,"avista":false,"dataVencimento":"YYYY-MM-DD ou vazio","vendedor":""}.\n\nREGRAS DE NEGÓCIO (obrigatórias):\n- LEIA SOMENTE O QUE ESTIVER LEGÍVEL no documento: trecho ilegível, cortado ou ambíguo retorna "" ou null — NUNCA estime nem complete dígitos de CPF, RG, telefone ou CEP, e nunca presuma estado civil, dia de vencimento ou valores.\n- FÓRMULA DO TOTAL: valorLote = valorEntrada + quantidadeParcelas × valorParcela. Se o documento traz entrada, nº de parcelas e valor da parcela mas NÃO traz o total, calcule e preencha valorLote pela fórmula. Se traz um total diferente da fórmula, mantenha o total do documento.\n- ABREVIAÇÕES: "500 e 100x300" = entrada 500 e 100 parcelas de 300; "NxVALOR" = N parcelas de VALOR.\n- À VISTA: se o documento diz "à vista" ou "a vista", retorne avista=true e valorEntrada igual ao valor total citado.\n- EMPREENDIMENTOS ESPECIAIS (Mararu Ville, Mararu Ville 2, Bela Vista do Mararu): a entrada é R$ 600 por lote (some 600 por cada lote da venda); NÃO preencha valorLote (deixe null) mesmo que dê pra calcular — nesses empreendimentos o valor total fica em branco; quantidadeParcelas só se estiver no documento (os planos deles são 36, 120 ou 180).\n- LOTES: numeroLote é o lote principal; outros lotes da MESMA quadra vão em lotesExtras (ex: ["11","12"]); lotes de OUTRAS quadras vão em gruposQuadras (ex: [{"quadra":"13","lotes":["5"]}]).\n- VENDEDOR: só preencha quando o documento citar o vendedor.\n\nIMPORTANTE: nascimento e dataVencimento devem estar no formato YYYY-MM-DD (ex: 1990-05-20). Campos não encontrados: "" ou null.` });
    const raw = await geminiMultipart(parts);
    res.json(safeParseJson(raw.replace(/```json|```/g, "").trim()));
  } catch (err: any) {
    // A causa real (inclusive status da API externa, ex.: chave inválida)
    // fica SÓ no log do servidor. Ao cliente vai 502 com mensagem clara —
    // nunca o status cru da IA, para não ser confundido com o 401 de login.
    console.error("Gemini extract-files error:", err?.message || err);
    res.status(502).json({ error: "O serviço de leitura (IA) está indisponível no momento. Tente novamente em instantes." });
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

app.post("/api/gemini/analyze-map", isAuthenticated, async (req, res) => {
  try {
    const { base64Data, mimeType } = req.body;
    const parts = [
      { inlineData: { mimeType, data: base64Data } },
      { text: "Analise este mapa de loteamento e extraia as informações de lotes, quadras e ruas disponíveis. Retorne APENAS JSON puro (sem markdown), no formato: {\"lotes\":[{\"quadra\":\"A\",\"lote\":\"01\",\"rua\":\"Nome da Rua\"}],\"totalLotes\":0,\"ruasEncontradas\":[\"Rua 1\"]}" },
    ];
    const raw = await geminiMultipart(parts);
    res.json(safeParseJson(raw.replace(/```json|```/g, "").trim()));
  } catch (err: any) {
    // A causa real (inclusive status da API externa, ex.: chave inválida)
    // fica SÓ no log do servidor. Ao cliente vai 502 com mensagem clara —
    // nunca o status cru da IA, para não ser confundido com o 401 de login.
    console.error("Gemini analyze-map error:", err?.message || err);
    res.status(502).json({ error: "O serviço de leitura (IA) está indisponível no momento. Tente novamente em instantes." });
  }
});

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

// --- Contrato Parcelado Padrão ---
app.post("/api/contrato/parcelado-padrao", isAuthenticated, async (req: any, res) => {
  try {
    const { vendedor, cliente, empreendimento, venda } = req.body;
    if (!vendedor || !cliente || !empreendimento || !venda) {
      return res.status(400).json({ error: "Dados incompletos para gerar o contrato." });
    }
    const userRow = await localUsersService.findById(getRequestUser(req)?.id || "");
    const corretor = { nome: userRow?.profile?.nome, creci: userRow?.profile?.creci, telefone: userRow?.profile?.telefone };
    const buffer = await gerarContratoParceladoPadrao({ corretor, vendedor, cliente, empreendimento, venda });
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
    console.error("Contrato generation error:", err?.message || err);
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- Contrato À Vista Padrão ---
app.post("/api/contrato/avista-padrao", isAuthenticated, async (req: any, res) => {
  try {
    const { vendedor, cliente, empreendimento, venda } = req.body;
    if (!vendedor || !cliente || !empreendimento || !venda) {
      return res.status(400).json({ error: "Dados incompletos para gerar o recibo à vista." });
    }
    const userRow = await localUsersService.findById(getRequestUser(req)?.id || "");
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
    console.error("Recibo avista generation error:", err?.message || err);
    res.status(500).json({ error: String(err?.message || err) });
  }
});

// --- Preload Supabase Data into Memory Cache ---
async function preloadSupabaseData() {
  loadLocalFilesData();
  if (!supabase) return;
  try {
    const { data: emps, error: errEmps } = await supabase.from("empreendimentos").select("id, data");
    if (errEmps) {
      supabaseStatus = {
        ok: false,
        lastChecked: Date.now(),
        error: errEmps.message || "Quota de egress excedida ou restrição no Supabase",
      };
      console.warn("[Supabase] Aviso ao carregar empreendimentos:", errEmps.message);
    } else if (emps && emps.length > 0) {
      supabaseStatus = { ok: true, lastChecked: Date.now(), error: null };
      for (const r of emps) {
        const item = { ...(r.data || {}), id: r.id || r.data?.id };
        if (item.id) {
          const existing = inMemoryEmpreendimentos.get(item.id);
          if (existing) {
            // Preserva mapaPontos se o registro local tiver pontos e o remoto estiver vazio
            const existingPts = Array.isArray(existing.mapaPontos) ? existing.mapaPontos : [];
            const itemPts = Array.isArray(item.mapaPontos) ? item.mapaPontos : [];
            if (existingPts.length > 0 && itemPts.length === 0) {
              item.mapaPontos = existingPts;
            }
            if (existing.mapaPdfUrl && !item.mapaPdfUrl) item.mapaPdfUrl = existing.mapaPdfUrl;
            if (existing.mapaImagemUrl && !item.mapaImagemUrl) item.mapaImagemUrl = existing.mapaImagemUrl;
            if (existing.mapaPdfOriginalBase64 && !item.mapaPdfOriginalBase64) item.mapaPdfOriginalBase64 = existing.mapaPdfOriginalBase64;
            if (existing.mapaImagemLeveBase64 && !item.mapaImagemLeveBase64) item.mapaImagemLeveBase64 = existing.mapaImagemLeveBase64;
            if (existing.mapaImagemMedResBase64 && !item.mapaImagemMedResBase64) item.mapaImagemMedResBase64 = existing.mapaImagemMedResBase64;
            if (existing.mapaImagemHighResBase64 && !item.mapaImagemHighResBase64) item.mapaImagemHighResBase64 = existing.mapaImagemHighResBase64;
            if (existing.mapaPdfOriginalName && !item.mapaPdfOriginalName) item.mapaPdfOriginalName = existing.mapaPdfOriginalName;
            if (existing.mapaPdfPagina && !item.mapaPdfPagina) item.mapaPdfPagina = existing.mapaPdfPagina;
            if (existing.lotesInfo && (!item.lotesInfo || Object.keys(item.lotesInfo).length === 0)) item.lotesInfo = existing.lotesInfo;
          }
          inMemoryEmpreendimentos.set(item.id, item);
        }
      }
      saveEmpreendimentosToFile();
      console.log(`[Supabase] Carregados ${inMemoryEmpreendimentos.size} empreendimentos no cache.`);
    }

    const { data: cls, error: errCls } = await supabase.from("clientes").select("id, data");
    if (errCls) {
      supabaseStatus = {
        ok: false,
        lastChecked: Date.now(),
        error: errCls.message || "Quota de egress excedida ou restrição no Supabase",
      };
      console.warn("[Supabase] Aviso ao carregar clientes:", errCls.message);
    } else if (cls && cls.length > 0) {
      for (const r of cls) {
        const item = { ...(r.data || {}), id: r.id || r.data?.id };
        if (item.id) inMemoryClientes.set(item.id, item);
      }
      saveClientesToFile();
      console.log(`[Supabase] Carregados ${inMemoryClientes.size} clientes no cache.`);
    }

    const { data: vds, error: errVds } = await supabase.from("vendas").select("id, data");
    if (errVds) {
      supabaseStatus = {
        ok: false,
        lastChecked: Date.now(),
        error: errVds.message || "Quota de egress excedida ou restrição no Supabase",
      };
      console.warn("[Supabase] Aviso ao carregar vendas:", errVds.message);
    } else if (vds && vds.length > 0) {
      for (const r of vds) {
        const item = { ...(r.data || {}), id: r.id || r.data?.id };
        if (item.id) inMemoryVendas.set(item.id, item);
      }
      saveVendasToFile();
      console.log(`[Supabase] Carregadas ${inMemoryVendas.size} vendas no cache.`);
    }

    const cfgDados = await lerConfigCompartilhadaSupabase();
    if (cfgDados) {
      inMemoryConfig = cfgDados;
      saveConfigFile();
      console.log(`[Supabase] Configuração carregada com sucesso.`);
    }
  } catch (e: any) {
    supabaseStatus = { ok: false, lastChecked: Date.now(), error: e?.message || "Erro de conexão com Supabase" };
    console.warn("[Supabase] Falha ao pré-carregar dados:", e?.message);
  }
}

// Endpoint para verificar status do banco de dados e dados locais
app.get("/api/db-status", async (_req, res) => {
  res.json({
    supabase: {
      configured: !!supabase,
      ok: supabaseStatus.ok,
      error: supabaseStatus.error,
      isQuotaExceeded: (supabaseStatus.error || "").includes("exceed_egress_quota"),
    },
    counts: {
      empreendimentos: inMemoryEmpreendimentos.size,
      vendas: inMemoryVendas.size,
      clientes: inMemoryClientes.size,
    },
  });
});

// --- Setup / Admin seed ---
async function seedAdminIfNeeded() {
  try {
    await localUsersService.ensureDefaultAdmin();
  } catch (e: any) {
    console.error("[Setup] Falha ao criar admin:", e?.message);
  }
}

// GET /api/auth/setup — check if setup is needed
app.get("/api/auth/setup", async (_req, res) => {
  try {
    const count = await localUsersService.count();
    res.json({ needsSetup: count === 0 });
  } catch (e: any) {
    res.status(500).json({ error: e?.message });
  }
});

// POST /api/auth/setup — create first admin
app.post("/api/auth/setup", async (req: any, res) => {
  try {
    const count = await localUsersService.count();
    if (count > 0) {
      return res.status(403).json({ error: "Setup já realizado. Use o painel de administração." });
    }
    const { email, password } = req.body;
    if (!email || !password || password.length < 6) {
      return res.status(400).json({ error: "E-mail e senha (mínimo 6 caracteres) são obrigatórios." });
    }
    await localUsersService.create({ id: `lu-admin-${Date.now()}`, email, password, isAdmin: true });
    res.json({ ok: true, message: "Administrador criado com sucesso." });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Erro ao criar administrador." });
  }
});

async function startServer() {
  await initDatabaseTables();
  await setupAuth(app);

  // --- Dev: Vite middleware; Prod: static ---
  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(process.cwd(), "dist/public");
    const fallbackDistPath = path.resolve(process.cwd(), "dist");
    const finalDist = fs.existsSync(distPath) ? distPath : fallbackDistPath;
    app.use(express.static(finalDist));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(finalDist, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === "true" ? false : undefined,
      },
      appType: "custom",
    });
    app.use(vite.middlewares);

    app.use("*", async (req, res, next) => {
      const url = req.originalUrl;
      try {
        const indexPath = path.resolve(process.cwd(), "index.html");
        let template = fs.readFileSync(indexPath, "utf-8");
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({
          "Content-Type": "text/html",
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          "Pragma": "no-cache",
          "Expires": "0"
        }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace?.(e);
        next(e);
      }
    });
  }

  const PORT = 3000;
  httpServer.listen(PORT, "0.0.0.0", async () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    await preloadSupabaseData();
    await seedAdminIfNeeded();
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
});

export default app;
