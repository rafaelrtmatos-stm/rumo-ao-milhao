import { supabase } from './supabaseClient';

const TEMPLATES_BUCKET = 'contract-templates';

/**
 * Upload de um template para Supabase Storage
 * @param arquivoNome Nome do arquivo (ex: venda_vista_assinatura_digital.docx)
 * @param arquivo Arquivo binário (Blob ou File)
 */
export async function uploadTemplate(
  arquivoNome: string,
  arquivo: File | Blob
): Promise<{ sucesso: boolean; url?: string; erro?: string }> {
  try {
    const { data, error } = await supabase.storage
      .from(TEMPLATES_BUCKET)
      .upload(arquivoNome, arquivo, {
        upsert: true, // Sobrescreve se já existe
        // Forçar o mimetype correto de .docx: sem isso, o Supabase usa o
        // `type` que o navegador atribuiu ao File/Blob de origem, que às
        // vezes vem errado (ex: text/plain) dependendo de como o arquivo
        // foi selecionado/gerado - foi o que corrompeu o mimetype de
        // venda_vista_assinatura_manual_2_testemunhas.docx no bucket.
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        // Sem isso, o Supabase (e o navegador) mantinham o Cache-Control
        // padrão de 1h no objeto - um corretor reenviava um template
        // corrigido (ex: bloco de testemunhas), via "sucesso!" na tela, mas
        // o PRÓXIMO download (mesmo depois de clearTemplateCache() limpar o
        // cache em memória do app) ainda vinha com os bytes ANTIGOS do
        // arquivo, porque o navegador servia a resposta HTTP cacheada em
        // vez de baixar de novo. cacheControl: '0' garante que toda
        // atualização de matriz fica visível imediatamente.
        cacheControl: '0',
      });

    if (error) {
      return { sucesso: false, erro: error.message };
    }

    // Gerar URL pública
    const { data: urlData } = supabase.storage
      .from(TEMPLATES_BUCKET)
      .getPublicUrl(arquivoNome);

    return { sucesso: true, url: urlData.publicUrl };
  } catch (err) {
    return { sucesso: false, erro: String(err) };
  }
}

/**
 * Mensagem amigável exibida quando o modelo .docx de um contrato não pode
 * ser carregado ou não é um arquivo válido. Nunca mostrar ao usuário o erro
 * técnico cru das bibliotecas de ZIP (ex: "Can't find end of central
 * directory : is this a zip file ?" do JSZip, em inglês).
 */
export function mensagemTemplateNaoEncontrado(arquivoNome: string): string {
  return `O modelo deste contrato (${arquivoNome}) não foi encontrado no servidor. Avise o administrador do sistema para verificar o modelo.`;
}

/**
 * Converte erros técnicos de carregamento/processamento de template
 * (JSZip, PizZip, mammoth, rede) numa mensagem clara em português.
 * Mensagens que já estão em português e são compreensíveis passam intactas.
 */
export function sanitizarErroDeTemplate(mensagem: string | undefined, arquivoNome?: string): string {
  if (!mensagem) return mensagemTemplateNaoEncontrado(arquivoNome || 'modelo do contrato');
  if (mensagem.startsWith('O modelo deste contrato')) return mensagem;
  const tecnico =
    /zip|central directory|can'?t find|is this a|end of|invalid|corromp|failed to fetch|networkerror|load failed/i.test(
      mensagem
    );
  return tecnico ? mensagemTemplateNaoEncontrado(arquivoNome || 'modelo do contrato') : mensagem;
}

/**
 * Um .docx é um arquivo ZIP: os dois primeiros bytes são sempre "PK".
 * Sem essa checagem, uma resposta HTTP 200 com HTML (ex: a SPA devolvendo
 * o index.html no lugar de um arquivo estático ausente) era aceita como se
 * fosse o template e estourava depois, dentro do JSZip, com o erro técnico
 * "Can't find end of central directory".
 */
async function blobPareceDocx(blob: Blob): Promise<boolean> {
  try {
    const inicio = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    return inicio.length === 2 && inicio[0] === 0x50 /* P */ && inicio[1] === 0x4b /* K */;
  } catch {
    return false;
  }
}

/**
 * Download de um template do Supabase Storage
 * @param arquivoNome Nome do arquivo a recuperar
 */
export async function downloadTemplate(
  arquivoNome: string
): Promise<{ sucesso: boolean; blob?: Blob; erro?: string }> {
  // Busca pela URL pública com "cache buster" + cache: 'no-store': garante
  // que uma matriz reenviada (ex: correção do bloco de testemunhas) aparece
  // no PRÓXIMO download, mesmo que o navegador já tenha cacheado a resposta
  // HTTP de uma tentativa anterior no mesmo dia. O bucket é público (ver
  // UPLOAD_TEMPLATES_GUIDE.md), então dá pra usar a URL pública direto em
  // vez do método autenticado do SDK, que não expõe opção de bypass de cache.
  try {
    const { data: urlData } = supabase.storage.from(TEMPLATES_BUCKET).getPublicUrl(arquivoNome);
    const bustedUrl = `${urlData.publicUrl}?v=${Date.now()}`;
    const res = await fetch(bustedUrl, { cache: 'no-store' });
    if (res.ok) {
      const blob = await res.blob();
      if (await blobPareceDocx(blob)) {
        return { sucesso: true, blob };
      }
      console.warn(`URL pública de ${arquivoNome} respondeu, mas o conteúdo não é um .docx válido; tentando SDK...`);
    }
  } catch (err) {
    console.warn(`Download direto (cache-busted) de ${arquivoNome} falhou, tentando SDK...`, err);
  }

  try {
    const { data, error } = await supabase.storage
      .from(TEMPLATES_BUCKET)
      .download(arquivoNome);

    if (!error && data) {
      const blob = data as Blob;
      if (await blobPareceDocx(blob)) {
        return { sucesso: true, blob };
      }
      console.warn(`SDK devolveu ${arquivoNome}, mas o conteúdo não é um .docx válido; buscando localmente...`);
    }
  } catch (err) {
    console.warn(`Tentativa de carregar template ${arquivoNome} do Supabase falhou, buscando localmente...`, err);
  }

  // Fallback local: busca da pasta /templates/ servida estaticamente
  try {
    const localRes = await fetch(`/contratos/templates/${encodeURIComponent(arquivoNome)}`);
    if (localRes.ok) {
      const blob = await localRes.blob();
      if (await blobPareceDocx(blob)) {
        return { sucesso: true, blob };
      }
      console.warn(`Fallback local de ${arquivoNome} não é um .docx válido (provável HTML da SPA).`);
    }
  } catch (localErr) {
    console.error(`Erro ao carregar template local ${arquivoNome}:`, localErr);
  }

  return { sucesso: false, erro: mensagemTemplateNaoEncontrado(arquivoNome) };
}

/**
 * Listar todos os templates disponíveis no Supabase
 */
export async function listTemplates(): Promise<{
  sucesso: boolean;
  templates?: string[];
  erro?: string;
}> {
  try {
    const { data, error } = await supabase.storage
      .from(TEMPLATES_BUCKET)
      .list();

    if (error) {
      return { sucesso: false, erro: error.message };
    }

    const templates = data.map((file) => file.name);
    return { sucesso: true, templates };
  } catch (err) {
    return { sucesso: false, erro: String(err) };
  }
}

/**
 * Deletar um template do Supabase
 */
export async function deleteTemplate(
  arquivoNome: string
): Promise<{ sucesso: boolean; erro?: string }> {
  try {
    const { error } = await supabase.storage
      .from(TEMPLATES_BUCKET)
      .remove([arquivoNome]);

    if (error) {
      return { sucesso: false, erro: error.message };
    }

    return { sucesso: true };
  } catch (err) {
    return { sucesso: false, erro: String(err) };
  }
}

/**
 * Obter URL pública de um template
 */
export function getTemplateUrl(arquivoNome: string): string {
  const { data } = supabase.storage
    .from(TEMPLATES_BUCKET)
    .getPublicUrl(arquivoNome);
  return data.publicUrl;
}

/**
 * Cache local de templates para evitar múltiplos downloads
 * (usado em desenvolvimento/testing)
 */
const templateCache = new Map<string, Blob>();

/**
 * Download de template com cache
 */
export async function downloadTemplateWithCache(
  arquivoNome: string
): Promise<{ sucesso: boolean; blob?: Blob; erro?: string }> {
  // Verificar cache
  if (templateCache.has(arquivoNome)) {
    return { sucesso: true, blob: templateCache.get(arquivoNome) };
  }

  // Fazer download
  const result = await downloadTemplate(arquivoNome);

  if (result.sucesso && result.blob) {
    // Armazenar em cache
    templateCache.set(arquivoNome, result.blob);
  }

  return result;
}

/**
 * Limpar cache de templates
 */
export function clearTemplateCache(): void {
  templateCache.clear();
}
