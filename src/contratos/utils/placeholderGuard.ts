/**
 * TRAVA DE PLACEHOLDERS NÃO PREENCHIDOS (regra do Rafael, 21/12/2026):
 * nenhum contrato pode sair do sistema com um condicionado/placeholder
 * entre chaves ({...} ou {{...}}) sem preencher. Se faltar o dado de
 * algum campo do modelo, a geração é BLOQUEADA com um aviso que nomeia
 * cada campo faltante — nunca imprimir o {...} cru no documento final
 * e nunca apagar a tag em silêncio como se nada faltasse.
 *
 * Este módulo é a peça única dessa regra: os geradores (pipeline .docx
 * dos mestres, gerador de texto embutido e o caminho legado de modelo
 * personalizado) chamam estas funções antes de entregar qualquer
 * arquivo, e os botões de download reconhecem o erro pelo tipo
 * (ehErroDePlaceholders) para mostrar o aviso em vez de falhar calados.
 */

import JSZip from 'jszip';
import { describeTag } from './knownContractTags';

/**
 * Erro lançado quando a geração é bloqueada pela trava. Carrega a lista
 * de placeholders (nomes limpos, sem chaves) que ficaram sem preencher.
 */
export class PlaceholdersNaoPreenchidosError extends Error {
  placeholders: string[];

  constructor(placeholders: string[]) {
    const lista = placeholders
      .map((nome) => `• {${nome}} — ${rotuloLegivelPlaceholder(nome)}`)
      .join('\n');
    super(
      `Contrato NÃO gerado: ${placeholders.length} campo(s) do modelo ficaram sem preencher:\n${lista}\n\n` +
        'Preencha os dados faltantes no cadastro do contrato (ou corrija o modelo) e tente gerar de novo. Nenhum arquivo foi criado.'
    );
    this.name = 'PlaceholdersNaoPreenchidosError';
    this.placeholders = placeholders;
  }
}

/** Reconhece o erro da trava mesmo atravessando fronteiras de módulo. */
export function ehErroDePlaceholders(err: unknown): boolean {
  return (
    err instanceof PlaceholdersNaoPreenchidosError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: string }).name === 'PlaceholdersNaoPreenchidosError')
  );
}

/**
 * Normaliza o miolo bruto de um placeholder (pode vir fragmentado com
 * marcação XML de runs do Word e caracteres invisíveis) pro nome limpo
 * da tag — mesma normalização usada na substituição de tags.
 */
export function normalizarNomePlaceholder(mioloBruto: string): string {
  return mioloBruto
    .replace(/<[^>]+>/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // caracteres de largura zero (invisíveis)
    .replace(/\u00A0/g, ' ') // espaço não separável -> espaço normal
    .replace(/\s+/g, ''); // remove qualquer espaço restante, inclusive no meio
}

/** Um nome só é tratado como placeholder se parecer um identificador de tag. */
function ehNomeDeTagPlausivel(nome: string): boolean {
  return nome.length > 0 && /^[A-Za-z0-9_À-ÿ]+$/.test(nome);
}

/**
 * Rótulo legível de um placeholder: usa o dicionário de tags conhecidas
 * (knownContractTags) quando existe; marcadores internos e selos de
 * assinatura ganham explicação própria; o resto é campo sem
 * correspondência no cadastro.
 */
export function rotuloLegivelPlaceholder(nome: string): string {
  const upper = nome.toUpperCase();
  if (upper === 'BLOCO_TESTEMUNHAS_INICIO' || upper === 'BLOCO_TESTEMUNHAS_FIM') {
    return 'marcador interno do bloco de testemunhas (não foi processado)';
  }
  if (
    upper === 'USUARIO_ASSINATURA' ||
    upper === 'COMPRADOR_ASSINATURA' ||
    upper === 'CONTRATANTE_ASSINATURA' ||
    upper.endsWith('_ASSINATURA_DIGITAL') ||
    upper.endsWith('_ASSINATURA_MANUAL')
  ) {
    return 'selo de assinatura (não foi processado)';
  }
  // Família gramatical (pronome/tratamento/concordância por gênero):
  // {pronome_comprador}, {artigo_locador}, {domiciliado_contratante} etc.
  const gramatical = nome
    .toLowerCase()
    .match(
      /^(artigo|pronome|tratamento|chamado|chamada|domiciliado|domiciliada|portador|portadora|possessivo|este|esta|de|ao)_(vendedor|comprador|locador|locatario|locatário|contratante|contratado)$/,
    );
  if (gramatical) {
    return `pronome/tratamento de ${gramatical[2]} (vem do campo Gênero do cadastro)`;
  }
  if (nome.toLowerCase() === 'artigo_pessoa') {
    return 'artigo (o/a) da pessoa citada (vem do campo Gênero do cadastro)';
  }
  const descricao = describeTag(nome);
  if (descricao && !descricao.startsWith('Tag não reconhecida')) {
    return descricao;
  }
  return 'sem campo correspondente no cadastro deste contrato';
}

/**
 * Varre um texto procurando qualquer ocorrência de {...} ou {{...}} e
 * devolve os nomes únicos (limpos, sem chaves) dos placeholders que
 * restaram sem preencher. Texto legítimo entre chaves que não pareça
 * nome de tag (ex.: "{ }", "{10,5}") é ignorado.
 */
export function extrairPlaceholdersNaoResolvidos(texto: string): string[] {
  const encontrados: string[] = [];
  const vistos = new Set<string>();

  const registrar = (mioloBruto: string) => {
    const nome = normalizarNomePlaceholder(mioloBruto);
    if (!ehNomeDeTagPlausivel(nome)) return;
    const chave = nome.toUpperCase();
    if (vistos.has(chave)) return;
    vistos.add(chave);
    encontrados.push(nome);
  };

  // Primeiro os de chave dupla {{...}}, depois os de chave simples {...}
  const semDuplas = texto.replace(/\{\{([^{}]*)\}\}/g, (_m, miolo: string) => {
    registrar(miolo);
    return ' ';
  });
  let m: RegExpExecArray | null;
  const regexSimples = /\{([^{}]*)\}/g;
  while ((m = regexSimples.exec(semDuplas)) !== null) {
    registrar(m[1]);
  }

  return encontrados;
}

/**
 * Trava para textos prontos (gerador embutido): lança
 * PlaceholdersNaoPreenchidosError se qualquer texto tiver {...} sobrando.
 */
export function garantirTextoSemPlaceholders(textos: string[]): void {
  const faltantes = extrairPlaceholdersNaoResolvidos(textos.join('\n'));
  if (faltantes.length > 0) {
    throw new PlaceholdersNaoPreenchidosError(faltantes);
  }
}

function desescaparXml(texto: string): string {
  return texto
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Extrai o texto visível de um .docx (conteúdo dos nós <w:t> das partes
 * de documento, cabeçalhos, rodapés, notas e comentários), na ordem em
 * que aparecem — é esse texto que o leitor vê no documento final.
 * Concatenar os <w:t> também remonta tags fragmentadas pelo Word em
 * vários runs ("{{VEN" + "DEDOR}}" volta a ser "{{VENDEDOR}}").
 */
export async function extrairTextoDoDocx(docxBuffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(docxBuffer);
  const partes = [
    'word/document.xml',
    'word/document2.xml',
    ...[1, 2, 3, 4, 5].map((i) => `word/header${i}.xml`),
    ...[1, 2, 3, 4, 5].map((i) => `word/footer${i}.xml`),
    'word/footnotes.xml',
    'word/endnotes.xml',
    'word/comments.xml',
  ];

  const textos: string[] = [];
  for (const parte of partes) {
    const xml = await zip.file(parte)?.async('string');
    if (!xml) continue;
    const pedacos = xml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
    const textoParte = pedacos
      .map((p) => desescaparXml(p.replace(/<[^>]+>/g, '')))
      .join('');
    if (textoParte) textos.push(textoParte);
  }
  return textos.join('\n');
}

/**
 * Trava final para o .docx montado: relê o texto do arquivo pronto e
 * lança PlaceholdersNaoPreenchidosError se sobrar qualquer {...} —
 * rede de segurança por cima da substituição de tags (pega selo de
 * assinatura não processado, tag em parte não substituída etc.).
 */
export async function garantirDocxSemPlaceholders(docxBuffer: ArrayBuffer): Promise<void> {
  const texto = await extrairTextoDoDocx(docxBuffer);
  const faltantes = extrairPlaceholdersNaoResolvidos(texto);
  if (faltantes.length > 0) {
    throw new PlaceholdersNaoPreenchidosError(faltantes);
  }
}
