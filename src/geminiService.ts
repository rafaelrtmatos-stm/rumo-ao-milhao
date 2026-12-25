import { authFetch } from "./lib/authFetch";

async function apiFetch(path: string, body: object): Promise<any> {
  // IMPORTANTE: usar authFetch (e não fetch puro). As rotas /api/gemini/* e
  // /api/transcrever-audio exigem o JWT do login (Authorization: Bearer) —
  // na Vercel não há sessão Express entre instâncias, então sem o header o
  // servidor responde 401 "Unauthorized" mesmo com o usuário logado (era o
  // "Erro 401" ao enviar foto no Cadastro por Conversa).
  const res = await authFetch(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (res.status === 413) {
    // A Vercel recusa o corpo antes de a função rodar (limite de 4,5 MB) e
    // a resposta nem é o JSON do app — sem este ramo, o usuário via um
    // genérico "Erro 413". Mensagem própria: é tamanho, não "indisponível".
    throw new Error('O arquivo ficou muito grande pra enviar. Tente uma foto mais leve.');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || err?.message || `Erro ${res.status}`);
  }
  const data = await res.json();
  if (data?.error) throw new Error(data.error);
  return data;
}

function parseValue(s: string | undefined | null): number | null {
  if (!s) return null;
  const clean = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(clean);
  return isNaN(n) ? null : n;
}

function extractLocallyFromText(rawText: string) {
  const text = rawText;
  const cpfMatch = text.match(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/);
  const cpf = cpfMatch ? cpfMatch[0].replace(/[^\d]/g, '') : null;
  const cepMatch = text.match(/\b\d{5}-?\d{3}\b/);
  const cep = cepMatch ? cepMatch[0].replace(/[^\d]/g, '') : null;
  const rgMatch = text.match(/\bRG[:\s#]*([0-9.\-\/]{5,15})/i);
  const rg = rgMatch ? rgMatch[1].trim() : null;
  const nascimentoMatch = text.match(/(?:nascimento|data\s*de\s*nasc\.?|aniversário|nasc\.?)[:\s]*(\d{2})[\/\-](\d{2})[\/\-](\d{2,4})/i);
  const nascimento = nascimentoMatch
    ? (() => {
        const [, d, m, y] = nascimentoMatch;
        const year = y.length === 2 ? `19${y}` : y;
        return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      })()
    : null;
  const nomeMatch = text.match(/(?:nome|comprador|cliente)[:\s]+([A-ZÀ-Ú][a-zà-úA-ZÀ-Ú ]+?)(?=\s*(?:cpf|rg|fone|tel|cep|rua|av\.|nascimento|estado|solteiro|casado|,|\n|$))/i);
  const nomeComprador = nomeMatch ? nomeMatch[1].trim() : null;
  const estadoCivilMatch = text.match(/\b(solteiro|solteira|casado|casada|divorciado|divorciada|vi[uú]vo|vi[uú]va|separado|separada|uni[aã]o est[aá]vel)\b/i);
  const estadoCivil = estadoCivilMatch ? estadoCivilMatch[1].toLowerCase()
    .replace(/solteira/, 'solteiro').replace(/casada/, 'casado')
    .replace(/divorciada/, 'divorciado').replace(/vi[uú]va/, 'viúvo')
    .replace(/vi[uú]vo/, 'viúvo').replace(/separada/, 'separado') : null;
  const allPhones = [...text.matchAll(/(?:\+55[\s-]?)?\(?\d{2}\)?[\s.-]?\d{4,5}[-\s.]?\d{4}/g)].filter(m => {
    const digits = m[0].replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 11;
  });
  const telefone1 = allPhones[0] ? allPhones[0][0].replace(/[^\d]/g, '') : null;
  const telefone2 = allPhones[1] ? allPhones[1][0].replace(/[^\d]/g, '') : null;
  const enderecoFullMatch = text.match(/\b(rua|r\.|av\.?|avenida|travessa|trav\.?|alameda|al\.?)\s+([^,\n\d]+?),?\s*n[º°.]?\s*(\d+)/i);
  let endereco: string | null = null;
  let numero: string | null = null;
  if (enderecoFullMatch) {
    endereco = (enderecoFullMatch[1] + ' ' + enderecoFullMatch[2]).trim().replace(/,$/, '');
    numero = enderecoFullMatch[3];
  } else {
    const endMatch = text.match(/\b(rua|r\.|av\.?|avenida|travessa|trav\.?)\s+([^,\n]+)/i);
    if (endMatch) endereco = (endMatch[1] + ' ' + endMatch[2]).trim();
  }
  const bairroCidadeMatch = text.match(/bairro[:\s]+([^,\n]+?)[,\s]+(?:cidade[:\s]+)?([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]+)*)/i);
  const bairroMatch = text.match(/bairro[:\s]+([^,\n\-–]+)/i);
  const cidadeMatch = text.match(/(?:cidade|munic[íi]pio)[:\s]+([^,\n\-–]+)/i);
  const bairro = bairroCidadeMatch ? bairroCidadeMatch[1].trim() : (bairroMatch ? bairroMatch[1].trim() : null);
  const cidade = bairroCidadeMatch ? bairroCidadeMatch[2].trim() : (cidadeMatch ? cidadeMatch[1].trim() : null);
  const estadoMatch = text.match(/\b([A-Z]{2})\b(?=[\s,\-]*(?:\d{5}|$))/m);
  const estado = estadoMatch ? estadoMatch[1] : null;
  const loteMatch = text.match(/\blote[:\s#]*(\w+)/i);
  const quadraMatch = text.match(/\bquadra[:\s#]*(\w+)/i);
  const numeroLote = loteMatch ? loteMatch[1].trim() : null;
  const quadra = quadraMatch ? quadraMatch[1].trim() : null;
  const empMatch = text.match(/(?:empreendimento|loteamento|terreno|residencial|fazenda|parque)[:\s]+([^\n,;]+)/i);
  const empreendimentoNome = empMatch ? empMatch[1].trim() : null;
  const pagamentoMatch = text.match(/entrada\s*R?\$?\s*([\d.,]+)\s+(\d+)\s*[xX]\s*R?\$?\s*([\d.,]+)/i);
  const parcelasMatch = text.match(/(\d+)\s*[xX]\s*(?:de\s*)?R?\$?\s*([\d.,]+)/i);
  const entradaMatch = text.match(/entrada\s*(?:[:\s]*)?R?\$?\s*([\d.,]+)/i);
  const valorTotalMatch = text.match(/(?:valor\s*(?:do\s*)?(?:lote|total|imóvel))\s*[:\s]*R?\$?\s*([\d.,]+)/i);
  let valorEntrada: number | null = null;
  let quantidadeParcelas: number | null = null;
  let valorParcela: number | null = null;
  let valorLote: number | null = null;
  if (pagamentoMatch) {
    valorEntrada = parseValue(pagamentoMatch[1]);
    quantidadeParcelas = parseInt(pagamentoMatch[2]);
    valorParcela = parseValue(pagamentoMatch[3]);
  } else {
    if (entradaMatch) valorEntrada = parseValue(entradaMatch[1]);
    if (parcelasMatch) { quantidadeParcelas = parseInt(parcelasMatch[1]); valorParcela = parseValue(parcelasMatch[2]); }
  }
  if (valorEntrada !== null && quantidadeParcelas !== null && valorParcela !== null) {
    valorLote = valorEntrada + quantidadeParcelas * valorParcela;
  } else if (valorTotalMatch) {
    valorLote = parseValue(valorTotalMatch[1]);
  }
  const vencimentoMatch = text.match(/vencimento[:\s]*(\d{1,2})/i);
  let dataVencimento: string | null = null;
  if (vencimentoMatch) {
    const dia = parseInt(vencimentoMatch[1]);
    const now = new Date();
    let year = now.getFullYear();
    let month = now.getMonth() + 1;
    if (dia <= now.getDate()) { month += 1; if (month > 12) { month = 1; year += 1; } }
    dataVencimento = `${year}-${String(month).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  }
  const vendedorMatch = text.match(/vendedor[:\s]+([A-ZÀ-Ú][a-zà-ú]+(?:\s+[A-ZÀ-Ú][a-zà-ú]+)*)/i);
  const vendedor = vendedorMatch ? vendedorMatch[1].trim() : null;
  const nacionalidadeMatch = text.match(/(?:nacionalidade|naturalidade)[:\s]+([a-zà-úA-ZÀ-Ú]+)/i);
  const nacionalidade = nacionalidadeMatch ? nacionalidadeMatch[1].trim() : null;
  const profissaoMatch = text.match(/(?:profiss[aã]o|ocupa[çc][aã]o)[:\s]+([^\n,;]+)/i);
  const profissao = profissaoMatch ? profissaoMatch[1].trim() : null;
  return { nomeComprador, cpf, rg, nascimento, cep, estadoCivil, telefone1, telefone2, endereco, numero, bairro, cidade, estado, numeroLote, quadra, empreendimentoNome, valorEntrada, valorParcela, quantidadeParcelas, valorLote, dataVencimento, vendedor, nacionalidade, profissao };
}

// Prepara o arquivo pra envio à leitura (IA). Foto de celular sai com
// 3–6 MB e o base64 infla ~33%: sem reduzir, o corpo passava do limite da
// Vercel (4,5 MB) e a leitura morria antes de chegar no servidor — e foto
// pesada também deixa a leitura lenta até estourar o tempo da função.
// MECANISMO (22/12/2026): TODA imagem de documento é encolhida no
// aparelho antes do envio — lado maior de no máximo 1600px e recompressão
// JPEG 0,8 (texto de documento segue legível; upload e leitura ficam
// muito mais rápidos). Imagem já pequena E leve (print nítido) vai como
// está. Se qualquer passo falhar (ou a redução não valer a pena), vai o
// arquivo original. Arquivo que não é imagem (ex.: PDF) vai como está.
// Vale pros dois caminhos de leitura: Cadastro por Conversa e Cadastro
// Colado — os dois chamam extractFromFiles, que passa por aqui.
async function arquivoParaBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  const lerComoBase64 = (blob: Blob, mimeType: string) =>
    new Promise<{ base64: string; mimeType: string }>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ base64: (reader.result as string).split(',')[1], mimeType });
      reader.readAsDataURL(blob);
    });
  if (!file.type.startsWith('image/')) return lerComoBase64(file, file.type);
  try {
    const bmp = await createImageBitmap(file);
    const maior = Math.max(bmp.width, bmp.height);
    if (maior <= 1600 && file.size <= 900 * 1024) {
      bmp.close?.();
      return lerComoBase64(file, file.type);
    }
    const escala = maior > 1600 ? 1600 / maior : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * escala);
    canvas.height = Math.round(bmp.height * escala);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bmp.close?.();
      return lerComoBase64(file, file.type);
    }
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob || blob.size >= file.size) return lerComoBase64(file, file.type);
    return lerComoBase64(blob, 'image/jpeg');
  } catch {
    return lerComoBase64(file, file.type);
  }
}

export const geminiService = {

  async analyzeMap(file: File) {
    const base64Data = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(',')[1]);
      reader.readAsDataURL(file);
    });
    try {
      const result = await apiFetch('/api/gemini/analyze-map', { base64Data, mimeType: file.type });
      // (24/12/2026) Sem log da resposta da IA: ela carrega dado pessoal (nome/CPF) — lacuna de privacidade do plugin.
      return result;
    } catch (err) {
      console.error('analyze-map error:', err);
      return { quadras: [], resumo: '' };
    }
  },

  async extractFromFiles(files: File[]) {
    const fileData = await Promise.all(files.map((file) => arquivoParaBase64(file)));
    const result = await apiFetch('/api/gemini/extract-files', { files: fileData });
    // (24/12/2026) Sem log da resposta da IA: dado pessoal (nome/CPF) não vai pro console.
    if (!result || Object.keys(result).length === 0) {
      throw new Error('A IA não retornou dados dos documentos. Verifique se os arquivos estão legíveis.');
    }
    return result;
  },

  // Áudio: transcrição com Groq/Whisper (NÃO é Gemini — é a mesma solução do
  // CRM Rafa Arts), via /api/transcrever-audio. Devolve SÓ o texto falado:
  // quem chama coloca o texto na conversa como se o usuário tivesse digitado,
  // e o fluxo normal da conversa extrai os campos a partir dele.
  // Se a rota/chave (GROQ_API_KEY) não estiver disponível, apiFetch lança
  // erro — quem chama deve mostrar o erro ao usuário (nunca fingir que ouviu).
  async transcribeAudio(audioBlob: Blob): Promise<string> {
    const base64 = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(',')[1]);
      reader.readAsDataURL(audioBlob);
    });
    const result = await apiFetch('/api/transcrever-audio', {
      base64,
      mimeType: audioBlob.type || 'audio/webm',
    });
    const text = String(result?.text || '').trim();
    if (!text) {
      throw new Error('Não foi possível identificar fala neste áudio.');
    }
    return text;
  },

  async extractSaleData(rawText: string) {
    try {
      const result = await apiFetch('/api/gemini/extract-sale', { rawText });
      // (24/12/2026) Sem log da resposta da IA: dado pessoal (nome/CPF) não vai pro console.
      return result;
    } catch (err) {
      console.error('extract-sale fallback local:', err);
      return extractLocallyFromText(rawText);
    }
  },

  async smartPaste(rawText: string): Promise<Record<string, any>> {
    const result = await apiFetch('/api/gemini/smart-paste', { rawText });
    // (24/12/2026) Sem log da resposta da IA: dado pessoal (nome/CPF) não vai pro console.
    if (!result || Object.keys(result).length === 0) {
      throw new Error('A IA não retornou dados. Verifique se o texto contém informações de cadastro.');
    }
    return result;
  },
};
