// Foto e vídeo da Transmissão (26/12/2026): cabe no limite do WhatsApp
// oficial (foto 5 MB; vídeo 16 MB em MP4) e diminui no próprio aparelho.
// Nada sobe para o servidor aqui.
export const MB = 1024 * 1024;
export const LIMITE_FOTO = 5 * MB, LIMITE_VIDEO = 16 * MB, MAX_SEGUNDOS = 60;
export interface Anexo { arquivo: Blob; url: string; video: boolean; antes: number; semSom?: boolean }
export const emMB = (b: number) => `${Math.max(0.1, b / MB).toFixed(1).replace(".", ",")} MB`;
class Recusado extends Error {}

/** Quanto o vídeo pode gastar por segundo para caber, com folga. */
export function taxaDeVideo(segundos: number, temSom: boolean): number {
  const total = (LIMITE_VIDEO * 8 * 0.9) / Math.max(1, segundos);
  return Math.round(Math.max(300_000, Math.min(2_500_000, total - (temSom ? 200_000 : 0))));
}
/** Até 1280 no lado maior, sem aumentar, em número par. */
export function tamanhoDeVideo(l: number, a: number, maior = 1280): { width: number; height: number } {
  const k = Math.min(1, maior / Math.max(l, a)), par = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  return { width: par(l), height: par(a) };
}

async function prepararFoto(f: File): Promise<Blob> {
  if (/^image\/(jpeg|png)$/.test(f.type) && f.size <= LIMITE_FOTO) return f;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Recusado("Não consegui abrir essa foto. Use uma foto JPG ou PNG."); });
    for (const [lado, q] of [[2560, 0.88], [2048, 0.82], [1600, 0.78]]) {
      const k = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext("2d")!;
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", q));
      if (b && b.size <= LIMITE_FOTO) return b;
    }
    throw new Recusado("Essa foto ficou grande mesmo depois de diminuir. Escolha outra.");
  } finally { URL.revokeObjectURL(url); }
}

async function prepararVideo(f: File, aoAndar: (n: number) => void, sinal: AbortSignal): Promise<{ arquivo: Blob; semSom: boolean }> {
  const m = await import("mediabunny");
  const entrada = new m.Input({ source: new m.BlobSource(f), formats: m.ALL_FORMATS });
  try {
    const video = await entrada.getPrimaryVideoTrack().catch(() => null);
    if (!video) throw new Recusado("Esse vídeo não abriu. Escolha outro.");
    const som = await entrada.getPrimaryAudioTrack();
    const segundos = await entrada.computeDuration();
    if (segundos > MAX_SEGUNDOS + 0.9) throw new Recusado(`Esse vídeo tem ${Math.floor(segundos / 60)} min ${Math.round(segundos % 60)} s. Use um vídeo de até 1 minuto.`);
    const codigo = await video.getCodec(), codigoSom = som ? await som.getCodec() : null;
    const serve = codigo === "avc" && (!som || codigoSom === "aac");
    if (serve && f.type === "video/mp4" && f.size <= LIMITE_VIDEO) return { arquivo: f, semSom: false };
    const soTrocarCaixa = serve && f.size <= LIMITE_VIDEO * 0.98;
    const { width, height } = tamanhoDeVideo(await video.getDisplayWidth(), await video.getDisplayHeight());
    for (const folga of [1, 0.7]) {
      const saida = new m.Output({ format: new m.Mp4OutputFormat({ fastStart: "in-memory" }), target: new m.BufferTarget() });
      const c = await m.Conversion.init({
        input: entrada, output: saida, tracks: "primary",
        video: soTrocarCaixa ? {} : { codec: "avc", width, height, fit: "fill", bitrate: Math.round(taxaDeVideo(segundos, !!som) * folga), forceTranscode: true, allowRotationMetadata: false },
        audio: codigoSom === "aac" ? {} : { codec: "aac", bitrate: 128_000 },
      });
      if (!c.isValid || !c.utilizedTracks.some((t) => t.type === "video")) throw new Recusado("Este aparelho não consegue diminuir esse vídeo. Escolha um vídeo menor, em MP4.");
      const parar = () => { void c.cancel(); };
      if (sinal.aborted) throw new Recusado("");
      sinal.addEventListener("abort", parar);
      c.onProgress = (n) => aoAndar(n);
      try { await c.execute(); } finally { sinal.removeEventListener("abort", parar); }
      const b = saida.target.buffer;
      if (b && b.byteLength <= LIMITE_VIDEO) return { arquivo: new Blob([b], { type: "video/mp4" }), semSom: !!som && !c.utilizedTracks.some((t) => t.type === "audio") };
    }
    throw new Recusado("O vídeo ficou grande mesmo depois de diminuir. Escolha um mais curto.");
  } finally { entrada.dispose(); }
}

/** Devolve o anexo pronto, ou lança a frase que aparece para ele. */
export async function prepararAnexo(f: File, aoAndar: (n: number) => void, sinal: AbortSignal): Promise<Anexo> {
  const video = f.type.startsWith("video/") || /\.(mp4|mov|3gp|m4v)$/i.test(f.name);
  if (!video && !f.type.startsWith("image/") && !/\.(jpe?g|png|heic|heif)$/i.test(f.name)) throw new Error("Esse arquivo não serve. Escolha uma foto ou um vídeo.");
  try {
    const r = video ? await prepararVideo(f, aoAndar, sinal) : { arquivo: await prepararFoto(f), semSom: false };
    return { arquivo: r.arquivo, url: URL.createObjectURL(r.arquivo), video, antes: f.size, semSom: r.semSom };
  } catch (e) {
    if (e instanceof Recusado) throw e;
    console.warn("[transmissao] anexo:", e);
    throw new Error(video ? "Não consegui diminuir esse vídeo neste aparelho. Tente um vídeo menor." : "Não consegui abrir essa foto. Tente outra.");
  }
}
