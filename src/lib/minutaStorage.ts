/**
 * minutaStorage.ts
 * Envio da minuta (PDF) do empreendimento pro sistema.
 *
 * Mesmo caminho da imagem do mapa (mapaStorage): o envio direto do
 * aparelho ao Storage é recusado (o login do Rumo não é o do
 * Supabase), então o PDF vai pela rota do servidor
 * POST /api/empreendimentos/:id/minuta, que guarda o arquivo no
 * Storage e devolve a referência. Quem chama grava a referência no
 * cadastro ao salvar o formulário — o arquivo nunca entra em base64
 * no JSON do empreendimento, só nesta chamada de envio.
 */
import { authFetch } from './authFetch';

export interface MinutaRef {
  url: string;
  path: string;
  nome: string;
  tamanho?: number;
  atualizadaEm: string;
}

function arquivoParaDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve(String(leitor.result || ''));
    leitor.onerror = () => reject(new Error('Não consegui ler o arquivo.'));
    leitor.readAsDataURL(file);
  });
}

/** Envia o PDF da minuta e devolve a referência pra guardar no cadastro. */
export async function enviarMinuta(empreendimentoId: string, file: File): Promise<MinutaRef> {
  const dataUrl = await arquivoParaDataUrl(file);
  const r = await authFetch(`/api/empreendimentos/${encodeURIComponent(empreendimentoId)}/minuta`, {
    method: 'POST',
    body: JSON.stringify({ arquivo: dataUrl, nome: file.name }),
  });
  const j: any = await r.json().catch(() => null);
  if (!r.ok || !j?.url) {
    throw new Error(j?.error || 'A minuta não foi guardada. Tente de novo.');
  }
  return {
    url: j.url,
    path: j.path,
    nome: j.nome || file.name,
    tamanho: j.tamanho,
    atualizadaEm: j.atualizadaEm,
  };
}
