import { ContractData } from '../types/contract';

/**
 * Normaliza uma string para o padrão de nomenclatura de arquivos:
 * - Remove acentuação (NFD)
 * - Converte para MAIÚSCULAS
 * - Remove caracteres especiais exceto hífen
 * - Substitui espaços múltiplos por um único underline (_)
 */
export function normalizeFileSlug(str?: string | null): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

/**
 * Limpa e padroniza o identificador de lote:
 * Ex: "1" -> "L1", "01" -> "L01", "Lote 1" -> "L1", "L1" -> "L1"
 */
export function cleanLoteIdentifier(rawLote?: string | null): string {
  if (!rawLote) return '';
  const trimmed = rawLote.trim();
  if (!trimmed) return '';
  const semPrefixo = trimmed
    .replace(/^lote\s*[:#-]?\s*/i, '')
    .replace(/^l\s*[:#-]?\s*/i, '')
    .trim();
  const slug = normalizeFileSlug(semPrefixo || trimmed);
  return slug ? `L${slug}` : '';
}

/**
 * Limpa e padroniza o identificador de quadra:
 * Ex: "1" -> "Q1", "01" -> "Q01", "Quadra 1" -> "Q1", "Q1" -> "Q1"
 */
export function cleanQuadraIdentifier(rawQuadra?: string | null): string {
  if (!rawQuadra) return '';
  const trimmed = rawQuadra.trim();
  if (!trimmed) return '';
  const semPrefixo = trimmed
    .replace(/^quadra\s*[:#-]?\s*/i, '')
    .replace(/^q\s*[:#-]?\s*/i, '')
    .trim();
  const slug = normalizeFileSlug(semPrefixo || trimmed);
  return slug ? `Q${slug}` : '';
}

/**
 * Gera o nome de arquivo padrão para qualquer download de contrato (PDF, DOCX, DOC):
 * - Venda parcelada / à vista: padrão do Rafael (21/12/2026), ver montarNomeContratoPadrao.
 * - Demais tipos: L{lote}_Q{quadra}_-_{NOME_COMPRADOR}_{DATA: DD-MM-AAAA}_{HORA: HH'H'MM}.{ext}
 *   Exemplo: L1_Q1_-_ALACID_LISBOA_LOPES_25-08-2026_19H15.pdf
 */
export function buildContractFileName(
  contractOrName: ContractData | string | undefined | null,
  extension: 'pdf' | 'docx' | 'doc' = 'pdf'
): string {
  const agora = new Date();
  
  // Data em formato DD-MM-YYYY (timezone de Brasília)
  const dataFormatada = agora
    .toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    .replace(/\//g, '-');
  
  // Hora em formato HH'H'MM (ex: 19H15)
  const horaFormatada = agora
    .toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/Sao_Paulo',
    })
    .replace(/:/g, 'H');

  const cleanExt = extension.replace(/^\./, '').toLowerCase();

  // Caso nulo/vazio
  if (!contractOrName) {
    return `CONTRATO_${dataFormatada}_${horaFormatada}.${cleanExt}`;
  }

  // Caso seja passado apenas uma string (ex: nome do cliente)
  if (typeof contractOrName === 'string') {
    const slug = normalizeFileSlug(contractOrName) || 'CONTRATO';
    return `${slug}_${dataFormatada}_${horaFormatada}.${cleanExt}`;
  }

  const contract = contractOrName as ContractData;

  // 1. Extração e padronização de Lote e Quadra (imóveis em geral, vendas à vista/parceladas)
  const lotePart = cleanLoteIdentifier(contract.imovel?.numeroLote);
  const quadraPart = cleanQuadraIdentifier(contract.imovel?.numeroQuadra);

  // 2. Extração do Nome do Cliente
  // Na exclusividade: Vendedor/Contratante é o cliente principal
  // Na venda à vista / parcelada: Comprador é o cliente principal
  const isExcl = contract.tipo === 'exclusividade';
  const nomeClienteRaw = (isExcl ? contract.vendedor?.nome : contract.comprador?.nome) ||
    contract.comprador?.nome ||
    contract.vendedor?.nome ||
    contract.imovel?.nomeEmpreendimento ||
    'CONTRATO';

  const nomeSlug = normalizeFileSlug(nomeClienteRaw) || 'CONTRATO';

  // 2b. Padrão do Rafael (21/12/2026) para venda à vista e parcelada
  if (contract.tipo === 'venda_parcelada' || contract.tipo === 'venda_vista') {
    return montarNomeContratoPadrao(
      {
        parcelado: contract.tipo === 'venda_parcelada',
        quantidadeParcelas:
          contract.vendaParcelada?.numeroParcelas ??
          contract.vendaParcelada?.parcelas?.length ??
          null,
        lote: contract.imovel?.numeroLote,
        quadra: contract.imovel?.numeroQuadra,
        nomeCliente: nomeClienteRaw,
        data: resolverDataContrato(contract),
      },
      cleanExt
    );
  }

  // 3. Composição do identificador de lote/quadra
  const localizacaoParts = [lotePart, quadraPart].filter(Boolean);

  if (localizacaoParts.length > 0) {
    const localizacaoPrefix = localizacaoParts.join('_');
    return `${localizacaoPrefix}_-_${nomeSlug}_${dataFormatada}_${horaFormatada}.${cleanExt}`;
  }

  // Se não houver lote/quadra mas houver nome do empreendimento (imóvel geral/apartamento)
  if (contract.imovel?.nomeEmpreendimento) {
    const empSlug = normalizeFileSlug(contract.imovel.nomeEmpreendimento);
    if (empSlug) {
      return `${empSlug}_-_${nomeSlug}_${dataFormatada}_${horaFormatada}.${cleanExt}`;
    }
  }

  // Se for categoria de outros bens móveis/veículos
  if (contract.subcategoria === 'outros_bens' && contract.bemOutros?.descricao) {
    const bemSlug = normalizeFileSlug(contract.bemOutros.marca || contract.bemOutros.tipoBem || 'BEM');
    if (bemSlug) {
      return `${bemSlug}_-_${nomeSlug}_${dataFormatada}_${horaFormatada}.${cleanExt}`;
    }
  }

  // Fallback padrão com nome do cliente em maiúsculas
  return `${nomeSlug}_${dataFormatada}_${horaFormatada}.${cleanExt}`;
}

/* ==========================================================================
 * PADRÃO DE NOME DO RAFAEL (21/12/2026) — venda à vista e venda parcelada
 * Parcelado: C_<qtdParcelas>_L<lote>_Q<quadra>_<DOIS_PRIMEIROS_NOMES>_<DDMESAAAA>.ext
 *   Ex.: C_14_L5_QRUA_DO_CAJUEIRO_MARIA_OLIVEIRA_21SET2025.docx
 * À vista:   R__L<lote>_Q<quadra>_<DOIS_PRIMEIROS_NOMES>_<DDMESAA>.ext
 *   Ex.: R__L_Q_MARIA_APARECIDA_21SET25.docx (sem parcelas, o campo fica vazio)
 * ========================================================================== */

export const MESES_ABREV_PT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];

const MESES_EXTENSO_PT = [
  'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** Dois primeiros nomes do cliente, já no slug padrão. Ex.: "Maria Aparecida da Silva" -> "MARIA_APARECIDA" */
export function primeirosNomesSlug(nomeRaw?: string | null, quantidade = 2): string {
  const slug = normalizeFileSlug(nomeRaw);
  if (!slug) return '';
  return slug.split('_').filter(Boolean).slice(0, quantidade).join('_');
}

/** Slug de lote/quadra SEM o prefixo L/Q (o prefixo é montado por quem chama). */
function slugLoteQuadraSemPrefixo(raw: string | null | undefined, rotulo: 'lote' | 'quadra'): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const semPrefixo = trimmed
    .replace(rotulo === 'lote' ? /^lote\s*[:#-]?\s*/i : /^quadra\s*[:#-]?\s*/i, '')
    .replace(rotulo === 'lote' ? /^l\s*[:#-]?\s*/i : /^q\s*[:#-]?\s*/i, '')
    .trim();
  return normalizeFileSlug(semPrefixo || trimmed);
}

export interface PartesDataContrato {
  dia: number;
  mes: number; // 1-12
  ano: number;
}

/** Partes da data de "hoje" no fuso usado pelo app (America/Sao_Paulo). */
export function partesDataDeHoje(referencia: Date = new Date()): PartesDataContrato {
  const partes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).formatToParts(referencia);
  const get = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value || NaN);
  return { dia: get('day'), mes: get('month'), ano: get('year') };
}

/**
 * Data do contrato para o nome do arquivo: usa os campos de assinatura do
 * contrato (diaAssinatura/mesExtensoAssinatura/anoAssinatura — os mesmos que o
 * documento imprime), com cada parte caindo pra "hoje" quando ausente/inválida.
 */
export function resolverDataContrato(contract: ContractData): PartesDataContrato {
  const hoje = partesDataDeHoje();
  const diaNum = parseInt(String(contract.diaAssinatura ?? ''), 10);
  const dia = Number.isFinite(diaNum) && diaNum >= 1 && diaNum <= 31 ? diaNum : hoje.dia;

  let mes = hoje.mes;
  const mesRaw = String(contract.mesExtensoAssinatura ?? '').trim();
  if (mesRaw) {
    const mesNum = parseInt(mesRaw, 10);
    if (/^\d{1,2}$/.test(mesRaw) && mesNum >= 1 && mesNum <= 12) {
      mes = mesNum;
    } else {
      const mesNorm = mesRaw
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const idxExtenso = MESES_EXTENSO_PT.indexOf(mesNorm);
      const idxAbrev = MESES_ABREV_PT.findIndex((a) => a.toLowerCase() === mesNorm);
      if (idxExtenso >= 0) mes = idxExtenso + 1;
      else if (idxAbrev >= 0) mes = idxAbrev + 1;
    }
  }

  const anoNum = parseInt(String(contract.anoAssinatura ?? ''), 10);
  const ano = Number.isFinite(anoNum) && anoNum >= 1000 ? anoNum : hoje.ano;

  return { dia, mes, ano };
}

export interface NomeContratoPadraoParams {
  parcelado: boolean;
  quantidadeParcelas?: number | null;
  lote?: string | null;
  quadra?: string | null;
  nomeCliente?: string | null;
  data: PartesDataContrato;
}

/** Monta o nome no padrão do Rafael a partir das partes já resolvidas. */
export function montarNomeContratoPadrao(p: NomeContratoPadraoParams, extension: string): string {
  const cleanExt = extension.replace(/^\./, '').toLowerCase();
  const dd = String(p.data.dia).padStart(2, '0');
  const mesAbrev = MESES_ABREV_PT[p.data.mes - 1] || '';
  const anoStr = p.parcelado ? String(p.data.ano) : String(p.data.ano).slice(-2);
  const dataStr = `${dd}${mesAbrev}${anoStr}`;
  const nomeSlug = primeirosNomesSlug(p.nomeCliente) || 'CONTRATO';
  const lotePart = `L${slugLoteQuadraSemPrefixo(p.lote, 'lote')}`;
  const quadraPart = `Q${slugLoteQuadraSemPrefixo(p.quadra, 'quadra')}`;
  if (p.parcelado) {
    const qtd = p.quantidadeParcelas != null && Number.isFinite(Number(p.quantidadeParcelas))
      ? String(Number(p.quantidadeParcelas))
      : '';
    return `C_${qtd}_${lotePart}_${quadraPart}_${nomeSlug}_${dataStr}.${cleanExt}`;
  }
  return `R__${lotePart}_${quadraPart}_${nomeSlug}_${dataStr}.${cleanExt}`;
}

/**
 * Atalho reutilizável fora do módulo de Contratos (ex.: fluxo "gerar contrato"
 * a partir de uma venda no App principal), usando a data de geração (hoje).
 */
export function buildNomeArquivoContratoPadrao(
  opts: Omit<NomeContratoPadraoParams, 'data'> & { data?: Date },
  extension: 'pdf' | 'docx' | 'doc' = 'docx'
): string {
  return montarNomeContratoPadrao(
    { ...opts, data: partesDataDeHoje(opts.data ?? new Date()) },
    extension
  );
}

/**
 * Atalhos tipados para cada extensão suportada
 */
export function buildPdfFileName(contractOrName: ContractData | string | undefined | null): string {
  return buildContractFileName(contractOrName, 'pdf');
}

export function buildDocxFileName(contractOrName: ContractData | string | undefined | null): string {
  return buildContractFileName(contractOrName, 'docx');
}

export function buildDocFileName(contractOrName: ContractData | string | undefined | null): string {
  return buildContractFileName(contractOrName, 'doc');
}
