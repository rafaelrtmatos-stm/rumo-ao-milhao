/**
 * mapaImagemServidor.ts — Corte 1 do egress (23/12/2026): a imagem do
 * mapa NUNCA mais entra em base64 no JSON do empreendimento.
 *
 * A migração dos dados já tinha tirado as imagens embutidas do cadastro
 * (medição de 23/12/2026: zero campos de imagem em base64 nas 51 linhas,
 * tudo virado URL do bucket `mapas`). Faltava fechar a porta de entrada:
 * o PUT /api/empreendimentos/:id/mapa gravava o `mapaImagemBase64` que o
 * cliente mandava — e o cliente manda base64 quando o upload direto pro
 * Storage falha no aparelho (fallback do mapaStorage). Agora o servidor
 * converte: decodifica, sobe pro bucket `mapas` com nome determinístico
 * (id + md5 do conteúdo — reenvio do mesmo mapa cai no mesmo objeto) e
 * grava só a URL pública em `mapaImagemUrl`, com o base64 anulado.
 *
 * Se a conversão falhar (Storage fora do ar, cliente não configurado),
 * quem chama mantém o comportamento antigo — perder o mapa do usuário
 * seria pior que guardar base64 até a próxima tentativa.
 */
import { createHash } from "crypto";

export interface BytesDeDataUrl {
  buffer: Buffer;
  mime: string;
  ext: string;
}

const EXT_POR_MIME: Record<string, string> = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

/** Decodifica um data URL ("data:<mime>;base64,...."). Qualquer outra
 *  coisa (URL http, vazio, lixo) devolve null. */
export function dataUrlParaBytes(valor: unknown): BytesDeDataUrl | null {
  if (typeof valor !== "string") return null;
  const m = valor.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!m || !m[2]) return null;
  const mime = (m[1] || "application/octet-stream").toLowerCase();
  try {
    const buffer = Buffer.from(m[3], "base64");
    if (buffer.length === 0) return null;
    return { buffer, mime, ext: EXT_POR_MIME[mime] || "bin" };
  } catch {
    return null;
  }
}

/** Nome determinístico do objeto no bucket: mesmo empreendimento + mesmo
 *  conteúdo = mesmo nome (upsert não duplica objeto a cada salvamento). */
export function nomeObjetoMapa(empreendimentoId: string, bytes: BytesDeDataUrl): string {
  const hash = createHash("md5").update(bytes.buffer).digest("hex").slice(0, 12);
  const idLimpo = String(empreendimentoId).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${idLimpo}_storage_${hash}.${bytes.ext}`;
}

/** Interface mínima do cliente de Storage (o do supabase-js satisfaz). */
export interface StorageUploader {
  upload(
    path: string,
    buffer: Buffer,
    opts: { contentType: string; upsert: boolean; cacheControl?: string },
  ): Promise<{ error: { message: string } | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
}

/**
 * Sobe os bytes pro bucket `mapas` e devolve a URL pública.
 * Devolve null em qualquer falha — quem chama decide o fallback.
 */
export async function subirMapaParaStorage(
  storage: StorageUploader | null,
  empreendimentoId: string,
  bytes: BytesDeDataUrl,
): Promise<string | null> {
  if (!storage) return null;
  const nome = nomeObjetoMapa(empreendimentoId, bytes);
  try {
    const { error } = await storage.upload(nome, bytes.buffer, {
      contentType: bytes.mime,
      upsert: true,
      cacheControl: "31536000",
    });
    if (error) {
      console.warn("[mapaStorageServidor] upload falhou:", error.message);
      return null;
    }
    const { data } = storage.getPublicUrl(nome);
    return data?.publicUrl || null;
  } catch (e: any) {
    console.warn("[mapaStorageServidor] erro no upload:", e?.message || e);
    return null;
  }
}

/**
 * Aplica a conversão nos campos de imagem de um payload de mapa:
 * - `mapaImagemBase64` em data URL → vira `mapaImagemUrl` (Storage) e o
 *   base64 é anulado (só quando o payload não trouxe uma URL http própria
 *   pra esse campo — URL explícita do cliente manda).
 * - `mapaPdfOriginalBase64` em data URL → idem pra `mapaPdfUrl`.
 * Campos que não são data URL passam intactos. Retorna o objeto novo e
 * quais campos foram convertidos (pra log/teste).
 */
export async function converterCamposImagemParaStorage(
  storage: StorageUploader | null,
  empreendimentoId: string,
  campos: Record<string, any>,
): Promise<{ campos: Record<string, any>; convertidos: string[] }> {
  const saida = { ...campos };
  const convertidos: string[] = [];

  const pares: Array<{ base64: string; url: string }> = [
    { base64: "mapaImagemBase64", url: "mapaImagemUrl" },
    { base64: "mapaPdfOriginalBase64", url: "mapaPdfUrl" },
  ];
  for (const par of pares) {
    const bytes = dataUrlParaBytes(saida[par.base64]);
    if (!bytes) continue;
    const url = await subirMapaParaStorage(storage, empreendimentoId, bytes);
    if (!url) continue; // fallback: mantém o base64 como veio
    saida[par.base64] = null;
    const urlDoCliente = saida[par.url];
    if (typeof urlDoCliente !== "string" || !urlDoCliente.startsWith("http")) {
      saida[par.url] = url;
    }
    convertidos.push(par.base64);
  }
  return { campos: saida, convertidos };
}
