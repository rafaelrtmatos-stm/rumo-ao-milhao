/**
 * fotosCliente.ts — Corte 2 do egress (23/12/2026): os documentos do
 * cadastro do cliente moram no Storage PRIVADO, não em base64 no JSON.
 *
 * A cliente Ingrid Aline tinha 2,0 MB de documentos (RG frente/verso em
 * PNG base64) dentro do campo `fotos` — 98% da tabela `clientes`. A
 * migração de 23/12/2026 moveu os arquivos pro bucket privado
 * `documentos` (o mesmo que a policy "Upload documentos clientes" já
 * previa) e o campo passou a guardar REFERÊNCIAS no formato:
 *
 *     "storage:documentos/clientes/<clienteId>/rg-frente.png"
 *
 * Regras de privacidade (inegociáveis):
 * - O bucket `documentos` é PRIVADO (public=false) e NÃO tem policy de
 *   leitura pra anon/authenticated: sem a service role, o objeto não é
 *   legível por nenhuma URL pública nem pela API com a chave anon.
 * - Referência NUNCA vira URL pública. Quem serve a foto é o servidor,
 *   gerando URL ASSINADA de curta duração (1h) — e só dentro de rotas
 *   autenticadas do app (GET /api/clientes/:id tem isAuthenticated).
 * - Se a assinatura falhar, devolve a referência crua (que não abre
 *   nada sozinha) — nunca inventa URL pública.
 *
 * E a porta de regressão fica fechada: se um aparelho com cache antigo
 * (que ainda guarda o base64) salvar o cadastro, a referência do
 * Storage vence o data URL — o base64 não volta pro banco.
 */

export const PREFIXO_REF_STORAGE = "storage:";

export interface RefStorage {
  bucket: string;
  path: string;
}

/** "storage:documentos/clientes/X/rg.png" → { bucket, path }. */
export function parseRefStorage(valor: unknown): RefStorage | null {
  if (typeof valor !== "string" || !valor.startsWith(PREFIXO_REF_STORAGE)) return null;
  const resto = valor.slice(PREFIXO_REF_STORAGE.length);
  const barra = resto.indexOf("/");
  if (barra <= 0 || barra === resto.length - 1) return null;
  return { bucket: resto.slice(0, barra), path: resto.slice(barra + 1) };
}

export function ehRefStorage(valor: unknown): boolean {
  return parseRefStorage(valor) !== null;
}

export function ehDataUrl(valor: unknown): boolean {
  return typeof valor === "string" && valor.startsWith("data:");
}

/**
 * Mescla o campo `fotos` novo (vindo de um salvamento) com o atual do
 * banco, chave a chave:
 * - chave ausente no novo → mantém a atual (salvamento de lista leve
 *   nunca apaga documento);
 * - atual é referência de Storage e o novo é data URL → mantém a
 *   referência (o aparelho estava com cache velho; o base64 NÃO volta);
 * - qualquer outro caso → vale o novo.
 * Devolve undefined quando nenhum dos dois tem fotos.
 */
export function mesclarFotosCliente(
  novo: Record<string, any> | null | undefined,
  atual: Record<string, any> | null | undefined,
): Record<string, any> | undefined {
  const temNovo = novo && typeof novo === "object";
  const temAtual = atual && typeof atual === "object";
  if (!temNovo && !temAtual) return undefined;
  if (!temAtual) return novo as Record<string, any>;
  if (!temNovo) return atual as Record<string, any>;
  const saida: Record<string, any> = { ...(atual as Record<string, any>) };
  for (const [chave, valor] of Object.entries(novo as Record<string, any>)) {
    const valorAtual = saida[chave];
    if (ehRefStorage(valorAtual) && ehDataUrl(valor)) continue; // ref vence base64 velho
    if (valor === undefined) continue;
    saida[chave] = valor;
  }
  return saida;
}

/** Interface mínima do cliente de Storage pra gerar URL assinada. */
export interface StorageSigner {
  createSignedUrl(
    path: string,
    expiresIn: number,
  ): Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
}

/**
 * Troca as referências de Storage do campo `fotos` por URLs assinadas
 * (padrão: 1 hora), usando um signer POR BUCKET (o chamador resolve o
 * cliente de cada bucket). Referência de bucket sem signer, ou com
 * assinatura falhando, fica como referência crua. Valores que não são
 * referência (data URL legado, null) passam intactos.
 */
export async function assinarFotosCliente(
  fotos: Record<string, any> | null | undefined,
  signerPorBucket: (bucket: string) => StorageSigner | null,
  expiresInSegundos = 3600,
): Promise<Record<string, any> | undefined> {
  if (!fotos || typeof fotos !== "object") return undefined;
  const saida: Record<string, any> = { ...fotos };
  for (const [chave, valor] of Object.entries(saida)) {
    const ref = parseRefStorage(valor);
    if (!ref) continue;
    const signer = signerPorBucket(ref.bucket);
    if (!signer) continue;
    try {
      const { data, error } = await signer.createSignedUrl(ref.path, expiresInSegundos);
      if (!error && data?.signedUrl) saida[chave] = data.signedUrl;
    } catch {
      // mantém a referência crua — nunca uma URL pública
    }
  }
  return saida;
}

/** O registro do cliente tem alguma foto como referência de Storage? */
export function temFotoStorage(fotos: unknown): boolean {
  if (!fotos || typeof fotos !== "object") return false;
  return Object.values(fotos as Record<string, unknown>).some(ehRefStorage);
}
