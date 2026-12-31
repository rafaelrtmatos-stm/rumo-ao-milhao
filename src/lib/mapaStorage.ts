/**
 * mapaStorage.ts
 * Upload binário de mapas para Supabase Storage.
 */
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { authFetch } from './authFetch';

const BUCKET = 'mapas';

let supabaseClient: SupabaseClient | null = null;

function getSupabase(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return null;
  }
  if (!supabaseClient) {
    try {
      supabaseClient = createClient(url, key);
    } catch (e) {
      console.warn('[mapaStorage] Falha ao inicializar Supabase:', e);
      return null;
    }
  }
  return supabaseClient;
}

/** Comprime imagem para WEBP e faz upload binário. Retorna URL pública. */
export async function uploadMapaImagem(
  file: File,
  empreendimentoId: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  onProgress?.(10);

  // 1. Converter para WEBP comprimido de alta resolução (máx 2800px, 85% qualidade)
  const webpBlob = await comprimirParaWebP(file, 0.85);
  onProgress?.(40);

  return uploadMapaBlob(webpBlob, empreendimentoId, onProgress, 'webp', 'image/webp');
}

const paraDataUrl = (b: Blob) => new Promise<string>((ok, erro) => {
  const r = new FileReader();
  r.onload = () => ok(r.result as string);
  r.onerror = () => erro(new Error('Falha ao ler a imagem'));
  r.readAsDataURL(b);
});

/** A requisição passa por um limite de 4,5 MB (o texto cresce 1/3): imagem
 *  maior que isso é regravada em JPEG, sem mudar o tamanho em pontos. */
const LIMITE = 3_000_000;
async function caberNoEnvio(blob: Blob): Promise<Blob> {
  if (blob.size <= LIMITE || !blob.type.startsWith('image/')) return blob;
  const url = URL.createObjectURL(blob);
  try {
    const i = new Image();
    await new Promise((ok, erro) => { i.onload = ok; i.onerror = () => erro(new Error('Falha ao abrir a imagem')); i.src = url; });
    const cv = document.createElement('canvas');
    cv.width = i.naturalWidth; cv.height = i.naturalHeight;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(i, 0, 0);
    for (const q of [0.92, 0.85, 0.75, 0.62]) {
      const b = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/jpeg', q));
      if (b && b.size <= LIMITE) return b;
    }
    return blob;
  } finally { URL.revokeObjectURL(url); }
}

/** Caminho do sistema publicado: o servidor guarda e devolve a URL. */
async function enviarPeloServidor(blob: Blob, empreendimentoId: string): Promise<string | null> {
  try {
    const b = await caberNoEnvio(blob);
    if (b.size > LIMITE) return null;
    const r = await authFetch(`/api/empreendimentos/${encodeURIComponent(empreendimentoId)}/imagem-mapa`, { method: 'POST', body: JSON.stringify({ imagem: await paraDataUrl(b) }) });
    const j = r.ok ? await r.json() : null;
    return typeof j?.url === 'string' && j.url.startsWith('http') ? j.url : null;
  } catch (e) {
    console.warn('[mapaStorage] envio pelo servidor falhou:', e);
    return null;
  }
}

async function uploadToServer(blob: Blob | File, filename: string): Promise<string | null> {
  try {
    const res = await fetch('/api/upload-mapa', {
      method: 'POST',
      headers: {
        'x-filename': encodeURIComponent(filename),
        'Content-Type': blob.type || 'application/octet-stream',
      },
      body: blob,
    });
    if (res.ok) {
      const data = await res.json();
      if (data.url) return data.url;
    }
  } catch (err) {
    console.warn('[mapaStorage] Upload local falhou, tentando fallback:', err);
  }
  return null;
}

/** Faz upload direto de um Blob (WEBP/PNG) para o Storage local ou Supabase. Retorna URL pública. */
export async function uploadMapaBlob(
  blob: Blob,
  empreendimentoId: string,
  onProgress?: (pct: number) => void,
  ext: string = 'webp',
  contentType: string = 'image/webp'
): Promise<string> {
  onProgress?.(30);
  const guardada = await enviarPeloServidor(blob, empreendimentoId);
  if (guardada) { onProgress?.(100); return guardada; }
  const nome = `${empreendimentoId}_${Date.now()}.${ext}`;

  // 1. Tentar upload direto no servidor local (100% livre de limite de cota)
  const localUrl = await uploadToServer(blob, nome);
  if (localUrl) {
    onProgress?.(100);
    return localUrl;
  }

  const file = new File([blob], `mapa.${ext}`, { type: contentType });
  const supabase = getSupabase();
  if (supabase) {
    try {
      // 3. Tentar upload direto com cache longo de 1 ano (31536000 segundos)
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(nome, file, {
          contentType,
          upsert: true,
          cacheControl: '31536000',
          duplex: 'half',
        } as any);

      if (!error) {
        onProgress?.(90);
        const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(nome);
        onProgress?.(100);
        return urlData.publicUrl;
      }

      console.warn('[storage] Upload direto falhou:', error.message, '— tentando com path alternativo');

      // 4. Fallback: tentar com userId no path
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || 'shared';
      const nomeAlt = `${userId}/${nome}`;

      const { error: error2 } = await supabase.storage
        .from(BUCKET)
        .upload(nomeAlt, file, {
          contentType,
          upsert: true,
          cacheControl: '31536000',
        });

      if (!error2) {
        onProgress?.(90);
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(nomeAlt);
        onProgress?.(100);
        return data.publicUrl;
      }
      console.warn('[storage] Upload blob falhou:', error2.message);
    } catch (err: any) {
      console.warn('[storage] Erro na comunicação com Supabase (blob):', err?.message || err);
    }
  }

  // 5. Último fallback: base64 (funciona sem storage configurado)
  onProgress?.(70);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      onProgress?.(100);
      resolve(reader.result as string);
    };
    reader.onerror = () => reject(new Error('Falha ao ler blob'));
    reader.readAsDataURL(blob);
  });
}

/** Comprime File para WEBP via Canvas. Limita resolução a max 4000px para permitir leitura perfeita de medições de lotes mantendo baixo peso (~900KB a 1.2MB). */
async function comprimirParaWebP(file: File, quality = 0.85): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      const MAX = 4000;
      let { width, height } = img;
      if (width > MAX || height > MAX) {
        const ratio = Math.min(MAX / width, MAX / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('Canvas toBlob falhou')),
        'image/webp',
        quality
      );
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Falha ao carregar imagem')); };
    img.src = url;
  });
}

/** Upload de imagem a partir de DataURL ou Blob — salva no Supabase Storage e retorna URL pública */
export async function uploadDataUrlOuBlobAsWebP(
  dataUrlOrBlob: string | Blob,
  empreendimentoId: string,
  fileNamePrefix = 'preview'
): Promise<string> {
  const supabase = getSupabase();
  let webpFile: File;
  if (typeof dataUrlOrBlob === 'string') {
    const res = await fetch(dataUrlOrBlob);
    const blob = await res.blob();
    webpFile = new File([blob], `${empreendimentoId}_${fileNamePrefix}.webp`, { type: 'image/webp' });
  } else {
    webpFile = new File([dataUrlOrBlob], `${empreendimentoId}_${fileNamePrefix}.webp`, { type: 'image/webp' });
  }

  const nome = `${empreendimentoId}_${Date.now()}_${fileNamePrefix}.webp`;
  if (supabase) {
    try {
      const { error } = await supabase.storage.from(BUCKET).upload(nome, webpFile, {
        contentType: 'image/webp',
        upsert: true,
        cacheControl: '31536000',
      });
      if (!error) {
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(nome);
        return data.publicUrl;
      }
    } catch (e) {
      console.warn('[storage] Upload preview falhou:', e);
    }
  }
  return typeof dataUrlOrBlob === 'string' ? dataUrlOrBlob : URL.createObjectURL(dataUrlOrBlob);
}

/** Upload de PDF — armazena no servidor local ou Supabase, ou retorna base64. */
export async function uploadMapaPDF(
  file: File,
  empreendimentoId: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  onProgress?.(10);
  const guardado = await enviarPeloServidor(file, empreendimentoId);
  if (guardado) { onProgress?.(100); return guardado; }
  const nome = `${empreendimentoId}_${Date.now()}.pdf`;

  // 1. Tentar upload local no servidor
  const localUrl = await uploadToServer(file, nome);
  if (localUrl) {
    onProgress?.(100);
    return localUrl;
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(nome, file, { contentType: 'application/pdf', upsert: true, cacheControl: '31536000' });

      if (!error) {
        onProgress?.(90);
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(nome);
        onProgress?.(100);
        return data.publicUrl;
      }

      // Fallback com userId
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || 'shared';
      const nomeAlt = `${userId}/${nome}`;
      const { error: error2 } = await supabase.storage
        .from(BUCKET)
        .upload(nomeAlt, file, { contentType: 'application/pdf', upsert: true, cacheControl: '31536000' });

      if (!error2) {
        onProgress?.(90);
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(nomeAlt);
        onProgress?.(100);
        return data.publicUrl;
      }
      console.warn('[storage] Upload PDF falhou:', error2.message);
    } catch (err: any) {
      console.warn('[storage] Erro na comunicação com Supabase (PDF):', err?.message || err);
    }
  }

  // Último fallback: base64
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Falha ao ler PDF'));
    reader.readAsDataURL(file);
  });
}

/** Pré-cacheia a URL no Service Worker para acesso offline imediato. */
export function precacheMapaUrl(url: string) {
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'PRECACHE_URL', url });
  }
}
