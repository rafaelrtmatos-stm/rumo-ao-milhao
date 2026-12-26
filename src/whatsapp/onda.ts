// Áudio da conversa (26/12/2026): desenho do som e o que já foi ouvido.
export const BARRAS = 34;

/** Altura de cada barra (0 a 1) a partir das amostras do áudio. */
export function barrasDoSom(amostras: Float32Array, n = BARRAS): number[] {
  const bloco = Math.max(1, Math.floor(amostras.length / n));
  const alturas = Array.from({ length: n }, (_, i) => {
    let soma = 0, q = 0;
    for (let k = i * bloco; k < Math.min(amostras.length, (i + 1) * bloco); k += 4) { soma += amostras[k] * amostras[k]; q++; }
    return q ? Math.sqrt(soma / q) : 0;
  });
  const topo = Math.max(...alturas);
  return alturas.map((a) => (topo > 0 ? Math.max(0.12, a / topo) : 0.12));
}

const feitas = new Map<string, number[]>();
let fila: Promise<unknown> = Promise.resolve();
export const ondaPronta = (id: string) => feitas.get(id);
/** Um áudio por vez, para não pesar no celular. null = o aparelho não abriu. */
export function desenharOnda(id: string, bytes: Blob): Promise<number[] | null> {
  const p = fila.then(async () => {
    if (feitas.has(id)) return feitas.get(id)!;
    const Ctx = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
    const som = await new Ctx(1, 1, 16000).decodeAudioData(await bytes.arrayBuffer());
    const b = barrasDoSom(som.getChannelData(0));
    feitas.set(id, b);
    return b;
  }).catch(() => null);
  fila = p;
  return p;
}

const CHAVE = "waAudiosOuvidos";
interface Ouvidos { desde: string; ids: string[] }
function ler(): Ouvidos {
  try {
    const o = JSON.parse(localStorage.getItem(CHAVE) || "null");
    if (o?.desde && Array.isArray(o.ids)) return o;
  } catch { /* começa do zero */ }
  const novo = { desde: new Date().toISOString(), ids: [] };
  try { localStorage.setItem(CHAVE, JSON.stringify(novo)); } catch { /* sem espaço */ }
  return novo;
}
/** Os áudios de antes de o sistema começar a contar entram como ouvidos. */
export function jaOuviu(id: string, em: string): boolean {
  const o = ler();
  return new Date(em).toISOString() < o.desde || o.ids.includes(id);
}
export function marcarOuvido(id: string) {
  const o = ler();
  if (o.ids.includes(id)) return;
  try { localStorage.setItem(CHAVE, JSON.stringify({ ...o, ids: [...o.ids, id].slice(-3000) })); } catch { /* sem espaço */ }
}
