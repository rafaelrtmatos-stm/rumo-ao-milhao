// ─────────────────────────────────────────────────────────────────────────────
// PRÉ-CARREGAMENTO FORTE DA ABA WHATSAPP (23/12/2026)
//
// Queixa do Rafael: "não fica salvo — eu abro a parte do WhatsApp e
// ainda fica carregando as mensagens, não fica a mensagem
// pré-carregada". O cache anterior (Frente 6) morava em localStorage
// e guardava só os METADADOS das 10 conversas recentes — mídia NÃO
// era guardada ("mídia não mora aqui"), então foto/PDF/áudio eram
// buscados a cada abertura; e o iOS apaga localStorage de web app
// com facilidade (pouco espaço, limpeza do Safari, troca de porta
// de entrada). Resultado: a sensação de "nunca fica salvo".
//
// Correção: o pré-carregamento mora em IndexedDB (persistência de
// verdade do navegador, a mesma base que o WhatsApp Web usa):
// - lista de conversas + as 15 conversas mais recentes (metadados);
// - os BYTES das mídias dessas conversas (foto, documento/PDF,
//   áudio) como blobs, com teto total e expulsão LRU.
// Abrir a aba/conversa renderiza NA HORA do IndexedDB (object URL
// pras mídias) e a rede atualiza por trás, regravando o store.
// A separação por usuário usa o mesmo id do token de login do
// cache anterior — quem manda no que pode ver continua sendo o
// servidor, a cada atualização.
//
// Tetos (declarados, enxutos de propósito — aparelho dele):
// - 15 conversas pré-carregadas;
// - mídia: no máximo 40 MB no total, 12 MB por arquivo (o mapa em
//   PDF de 9 MB do Realiza cabe; vídeo grande fica de fora).
// Sem IndexedDB (navegador antigo/modo restrito), tudo aqui vira
// no-op e a aba segue com o comportamento anterior (localStorage).
// ─────────────────────────────────────────────────────────────────────────────

export const PRELOAD_MAX_CONVERSAS = 15;
export const PRELOAD_TETO_MIDIA_BYTES = 40 * 1024 * 1024;
export const PRELOAD_MAX_MIDIA_BYTES = 12 * 1024 * 1024;

const DB_NOME = "rumo-wa-preload-v1";
const LOJA_KV = "kv";
const LOJA_MIDIA = "midia";

// ── Lógica pura (testável sem IndexedDB) ───────────────────────

export interface ItemMidiaMeta {
  chave: string;
  tamanho: number;
  /** Último acesso (epoch ms) — a expulsão tira os mais antigos. */
  acessoEm: number;
}

/**
 * Decide a expulsão LRU ao guardar um blob novo: devolve as chaves
 * a apagar (mais antigos primeiro) pra soma restante + novo caber
 * no teto. Arquivo maior que o teto (ou que o máximo por arquivo)
 * não é guardado — `guardar: false` e nada é expulso por ele.
 */
export function selecionarEviccao(
  itens: ItemMidiaMeta[],
  tetoBytes: number,
  novoTamanho: number,
  maxPorArquivo: number = PRELOAD_MAX_MIDIA_BYTES
): { guardar: boolean; remover: string[] } {
  if (novoTamanho > tetoBytes || novoTamanho > maxPorArquivo) {
    return { guardar: false, remover: [] };
  }
  const ordenados = [...itens].sort((a, b) => a.acessoEm - b.acessoEm);
  let soma = ordenados.reduce((s, i) => s + i.tamanho, 0);
  const remover: string[] = [];
  for (const item of ordenados) {
    if (soma + novoTamanho <= tetoBytes) break;
    remover.push(item.chave);
    soma -= item.tamanho;
  }
  return { guardar: true, remover };
}

/** Poda o mapa de conversas pras `max` mais recentes (por salvaEm). */
export function podarMapaConversas<T extends { salvaEm: string }>(
  mapa: Record<string, T>,
  max: number = PRELOAD_MAX_CONVERSAS
): Record<string, T> {
  const ordenadas = Object.entries(mapa).sort((a, b) =>
    String(b[1].salvaEm).localeCompare(String(a[1].salvaEm))
  );
  const saida: Record<string, T> = {};
  for (const [jid, item] of ordenadas.slice(0, max)) saida[jid] = item;
  return saida;
}

// ── IndexedDB (fail-soft: qualquer erro = no-op/leitura vazia) ─

let dbPromise: Promise<IDBDatabase | null> | null = null;
let dbQuebrado = false;

function abrirIdb(): Promise<IDBDatabase | null> {
  if (dbQuebrado) return Promise.resolve(null);
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NOME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(LOJA_KV)) {
            db.createObjectStore(LOJA_KV, { keyPath: "chave" });
          }
          if (!db.objectStoreNames.contains(LOJA_MIDIA)) {
            db.createObjectStore(LOJA_MIDIA, { keyPath: "chave" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbQuebrado = true;
          resolve(null);
        };
        req.onblocked = () => resolve(null);
      } catch {
        dbQuebrado = true;
        resolve(null);
      }
    });
  }
  return dbPromise;
}

function idbPedir<T>(
  loja: string,
  modo: IDBTransactionMode,
  faz: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return abrirIdb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) return resolve(null);
        try {
          const tx = db.transaction(loja, modo);
          const req = faz(tx.objectStore(loja));
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => resolve(null);
          tx.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      })
  );
}

async function kvLer<T>(chave: string): Promise<T | null> {
  const reg = await idbPedir<any>(LOJA_KV, "readonly", (s) => s.get(chave));
  return (reg?.valor as T) ?? null;
}

async function kvGravar(chave: string, valor: unknown): Promise<void> {
  await idbPedir(LOJA_KV, "readwrite", (s) => s.put({ chave, valor }));
}

// Gravações no kv são serializadas: o mapa de conversas é lido e
// regravado inteiro, e duas conversas carregando ao mesmo tempo
// não podem se atropelar (a última a gravar apagaria a outra).
let filaKv: Promise<unknown> = Promise.resolve();
function serializarKv<T>(fn: () => Promise<T>): Promise<T> {
  const r = filaKv.then(fn, fn);
  filaKv = r.catch(() => {});
  return r;
}

// ── Lista e conversas ──────────────────────────────────────────

const chaveLista = (uid: string) => `lista:${uid}`;
const chaveConvs = (uid: string) => `convs:${uid}`;

export function lerListaPreload<T>(uid: string): Promise<T | null> {
  if (!uid) return Promise.resolve(null);
  return kvLer<T>(chaveLista(uid)).catch(() => null);
}

export function gravarListaPreload(uid: string, lista: unknown): Promise<void> {
  if (!uid) return Promise.resolve();
  return serializarKv(() => kvGravar(chaveLista(uid), lista)).then(
    () => {},
    () => {}
  );
}

export interface ConversaPreload<T> {
  salvaEm: string;
  conversa: T;
}

export async function lerConversaPreload<T>(
  uid: string,
  jid: string
): Promise<T | null> {
  if (!uid || !jid) return null;
  const mapa = await kvLer<Record<string, ConversaPreload<T>>>(
    chaveConvs(uid)
  ).catch(() => null);
  return mapa?.[jid]?.conversa ?? null;
}

export function gravarConversaPreload<T extends { jid: string }>(
  uid: string,
  conversa: T
): Promise<void> {
  if (!uid || !conversa?.jid) return Promise.resolve();
  return serializarKv(async () => {
    const mapa =
      (await kvLer<Record<string, ConversaPreload<T>>>(chaveConvs(uid))) ||
      {};
    mapa[conversa.jid] = { salvaEm: new Date().toISOString(), conversa };
    await kvGravar(chaveConvs(uid), podarMapaConversas(mapa));
  }).then(
    () => {},
    () => {}
  );
}

// ── Mídia (bytes) ──────────────────────────────────────────────

const chaveMidia = (uid: string, jid: string, mensagemId: string) =>
  `${uid}:${jid}:${mensagemId}`;

interface RegistroMidia {
  chave: string;
  blob: Blob;
  tamanho: number;
  acessoEm: number;
}

/**
 * Lê os bytes guardados de uma mídia. Acerto devolve o Blob (a
 * tela monta a object URL e mostra na hora, sem rede). O acesso
 * renova o carimbo LRU — no máximo 1x por hora por mídia, pra
 * leitura não virar escrita a cada render.
 */
export async function lerMidiaPreload(
  uid: string,
  jid: string,
  mensagemId: string
): Promise<Blob | null> {
  if (!uid || !jid || !mensagemId) return null;
  const chave = chaveMidia(uid, jid, mensagemId);
  const reg = await idbPedir<RegistroMidia>(LOJA_MIDIA, "readonly", (s) =>
    s.get(chave)
  ).catch(() => null);
  if (!reg?.blob) return null;
  const agora = Date.now();
  if (agora - (reg.acessoEm || 0) > 3600_000) {
    void idbPedir(LOJA_MIDIA, "readwrite", (s) =>
      s.put({ ...reg, acessoEm: agora })
    );
  }
  return reg.blob;
}

/**
 * Guarda os bytes de uma mídia respeitando os tetos: arquivo
 * grande demais não entra; estouro do teto total expulsa os menos
 * usados (LRU). Devolve true se guardou.
 */
export async function gravarMidiaPreload(
  uid: string,
  jid: string,
  mensagemId: string,
  blob: Blob
): Promise<boolean> {
  if (!uid || !jid || !mensagemId || !blob || blob.size === 0) return false;
  const chave = chaveMidia(uid, jid, mensagemId);
  try {
    const todos =
      (await idbPedir<RegistroMidia[]>(LOJA_MIDIA, "readonly", (s) =>
        s.getAll()
      )) || [];
    const metas: ItemMidiaMeta[] = todos
      .filter((r) => r.chave !== chave)
      .map((r) => ({
        chave: r.chave,
        tamanho: r.tamanho || 0,
        acessoEm: r.acessoEm || 0,
      }));
    const { guardar, remover } = selecionarEviccao(
      metas,
      PRELOAD_TETO_MIDIA_BYTES,
      blob.size
    );
    if (!guardar) return false;
    const db = await abrirIdb();
    if (!db) return false;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(LOJA_MIDIA, "readwrite");
        const store = tx.objectStore(LOJA_MIDIA);
        for (const k of remover) store.delete(k);
        store.put({
          chave,
          blob,
          tamanho: blob.size,
          acessoEm: Date.now(),
        } satisfies RegistroMidia);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
    return true;
  } catch {
    return false;
  }
}
