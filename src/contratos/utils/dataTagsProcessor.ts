/**
 * Sistema de substituição de tags de dados em templates DOCX
 * Lê dados do contrato e substitui {{PLACEHOLDERS}} no arquivo
 */

import { ContractData } from '../types/contract';
import { getContractExclusividadeTags, getContractLocacaoTags, linhasMetragensTemplate } from './contractGenerators';
import { numeroPorExtensoReais } from './numberToWords';
import { getTratamento } from './tratamento';
import { PlaceholdersNaoPreenchidosError } from './placeholderGuard';
import JSZip from 'jszip';

interface TagMapping {
  [key: string]: string;
}

/**
 * Reconhece se o documento informado é CPF (11 dígitos) ou CNPJ (14 dígitos)
 * e devolve o rótulo correto para exibir no contrato - evita a duplicidade
 * "CPF(MF) ou CNPJ(MF)" quando já se sabe qual dos dois é.
 * Default "CPF Nº" quando o campo ainda não foi preenchido/está fora do padrão.
 */
function getDocLabel(doc: string): string {
  const clean = (doc || '').replace(/\D/g, '');
  if (clean.length === 14) return 'CNPJ Nº';
  return 'CPF Nº';
}

/**
 * Gera mapa de tags baseado nos dados do contrato
 */
export function generateContractTags(contract: ContractData): TagMapping {
  const tags: TagMapping = {
    // VENDEDOR/PROPRIETÁRIO
    VENDEDOR_NOME: contract.vendedor.nome || '',
    VENDEDOR_GENERO: contract.vendedor.genero || '',
    VENDEDOR_CPF: contract.vendedor.cpfCnpj || '',
    VENDEDOR_RG: contract.vendedor.rg || '',
    VENDEDOR_RG_ORGAO: contract.vendedor.rgOrgao || '',
    VENDEDOR_NACIONALIDADE: contract.vendedor.nacionalidade || '',
    VENDEDOR_ESTADO_CIVIL: contract.vendedor.estadoCivil || '',
    VENDEDOR_TELEFONE: contract.vendedor.telefone || '',
    VENDEDOR_EMAIL: contract.vendedor.email || '',
    VENDEDOR_ENDERECO: contract.vendedor.endereco || '',
    VENDEDOR_NUMERO: contract.vendedor.numero || '',
    VENDEDOR_BAIRRO: contract.vendedor.bairro || '',
    VENDEDOR_CEP: contract.vendedor.cep || '',
    VENDEDOR_CIDADE: contract.vendedor.cidade || '',
    VENDEDOR_ESTADO: contract.vendedor.uf || '',
    VENDEDOR_UF: contract.vendedor.uf || '',

    // COMPRADOR/CONTRATANTE
    COMPRADOR_NOME: contract.comprador.nome || '',
    COMPRADOR_GENERO: contract.comprador.genero || '',
    COMPRADOR_CPF: contract.comprador.cpfCnpj || '',
    COMPRADOR_RG: contract.comprador.rg || '',
    COMPRADOR_RG_ORGAO: contract.comprador.rgOrgao || '',
    COMPRADOR_NACIONALIDADE: contract.comprador.nacionalidade || '',
    COMPRADOR_ESTADO_CIVIL: contract.comprador.estadoCivil || '',
    COMPRADOR_TELEFONE: contract.comprador.telefone || '',
    COMPRADOR_TELEFONE2: contract.comprador.telefone2 || '',
    COMPRADOR_EMAIL: contract.comprador.email || '',
    COMPRADOR_ENDERECO: contract.comprador.endereco || '',
    COMPRADOR_NUMERO: contract.comprador.numero || '',
    COMPRADOR_BAIRRO: contract.comprador.bairro || '',
    COMPRADOR_CEP: contract.comprador.cep || '',
    COMPRADOR_CIDADE: contract.comprador.cidade || '',
    COMPRADOR_ESTADO: contract.comprador.uf || '',
    COMPRADOR_UF: contract.comprador.uf || '',

    // IMÓVEL
    EMPREENDIMENTO: contract.imovel?.nomeEmpreendimento || '',
    LOTE: contract.imovel?.numeroLote || '',
    QUADRA: contract.imovel?.numeroQuadra || '',
    LOCALIZACAO_IMOVEL: contract.imovel?.localizacaoImovel || '',
    AREA_TOTAL: contract.imovel?.areaTotalM2 || '',
    AREA_TOTAL_M2: contract.imovel?.areaTotalM2 || '',
    CIDADE_IMOVEL: contract.imovel?.cidadeImovel || '',
    UF_IMOVEL: contract.imovel?.ufImovel || '',

    // FINANCEIRO
    VALOR_TOTAL: contract.valorTotal?.toString() || '',
    // Extenso SEMPRE automático: usa o texto salvo só se existir; sem ele,
    // o sistema lê o valor numérico e gera o extenso na hora.
    VALOR_TOTAL_EXTENSO: contract.valorTotalExtenso?.trim() || (contract.valorTotal ? numeroPorExtensoReais(contract.valorTotal) : ''),
    VALOR_ENTRADA: contract.vendaParcelada?.valorEntrada?.toString() || '',
    VALOR_PARCELA: contract.vendaParcelada?.valorParcela?.toString() || '',
    QUANTIDADE_PARCELAS: contract.vendaParcelada?.numeroParcelas?.toString() || '',
    DATA_PRIMEIRA_PARCELA: contract.vendaParcelada?.dataPrimeiroVencimento || '',

    // DATA/LOCAL
    DATA: contract.dataCriacao || new Date().toLocaleDateString('pt-BR'),
    DATA_ASSINATURA: `${contract.diaAssinatura || new Date().getDate()} de ${contract.mesExtensoAssinatura || getMesExtensoPT(new Date().getMonth())} de ${contract.anoAssinatura || new Date().getFullYear()}`,
    data_assinatura: `${contract.diaAssinatura || new Date().getDate()} de ${contract.mesExtensoAssinatura || getMesExtensoPT(new Date().getMonth())} de ${contract.anoAssinatura || new Date().getFullYear()}`,
    DIA: contract.diaAssinatura || new Date().getDate().toString(),
    dia: contract.diaAssinatura || new Date().getDate().toString(),
    dia_assinatura: contract.diaAssinatura || new Date().getDate().toString(),
    MES_EXTENSO: contract.mesExtensoAssinatura || getMesExtensoPT(new Date().getMonth()),
    mes_extenso: contract.mesExtensoAssinatura || getMesExtensoPT(new Date().getMonth()),
    mes_assinatura: contract.mesExtensoAssinatura || getMesExtensoPT(new Date().getMonth()),
    ANO: contract.anoAssinatura || new Date().getFullYear().toString(),
    ano: contract.anoAssinatura || new Date().getFullYear().toString(),
    ano_assinatura: contract.anoAssinatura || new Date().getFullYear().toString(),
    CIDADE: contract.cidadeAssinatura || contract.cidadeForo || contract.comprador.cidade || contract.vendedor.cidade || 'Santarém',
    cidade: contract.cidadeAssinatura || contract.cidadeForo || contract.comprador.cidade || contract.vendedor.cidade || 'Santarém',
    ESTADO: contract.ufAssinatura || contract.ufForo || contract.comprador.uf || contract.vendedor.uf || 'PA',
    estado: contract.ufAssinatura || contract.ufForo || contract.comprador.uf || contract.vendedor.uf || 'PA',
    UF: contract.ufAssinatura || contract.ufForo || contract.comprador.uf || contract.vendedor.uf || 'PA',
    uf: contract.ufAssinatura || contract.ufForo || contract.comprador.uf || contract.vendedor.uf || 'PA',
    CIDADE_ASSINATURA: contract.cidadeAssinatura || contract.cidadeForo || 'Santarém',
    cidade_assinatura: contract.cidadeAssinatura || contract.cidadeForo || 'Santarém',
    ESTADO_ASSINATURA: contract.ufAssinatura || contract.ufForo || 'PA',
    estado_assinatura: contract.ufAssinatura || contract.ufForo || 'PA',
    UF_ASSINATURA: contract.ufAssinatura || contract.ufForo || 'PA',
    uf_assinatura: contract.ufAssinatura || contract.ufForo || 'PA',
    CIDADE_FORO: contract.cidadeForo || 'Santarém',
    cidade_foro: contract.cidadeForo || 'Santarém',
    ESTADO_FORO: contract.ufForo || 'PA',
    estado_foro: contract.ufForo || 'PA',
    UF_FORO: contract.ufForo || 'PA',
    uf_foro: contract.ufForo || 'PA',
    FORO_COMARCA: `${contract.cidadeForo || 'Santarém'}/${contract.ufForo || 'PA'}`,
    foro_comarca: `${contract.cidadeForo || 'Santarém'}/${contract.ufForo || 'PA'}`,

    // CONTRATO
    NUMERO_CONTRATO: contract.numeroContrato || '',
    numero_contrato: contract.numeroContrato || '',
    TIPO_CONTRATO: getTipoContratoExtensoPT(contract.tipo),
    tipo_contrato: getTipoContratoExtensoPT(contract.tipo),
    OBJETO_DESCRICAO: contract.objetoDescricao || '',
    objeto_descricao: contract.objetoDescricao || '',
  };

  // TAGS DO CONTRATO DE EXCLUSIVIDADE (templates usam {tag} em minúsculo, chave única)
  // Reaproveita os cálculos já existentes de getContractExclusividadeTags
  // (contratante = vendedor/proprietário, contratado = comprador/corretor)
  if (contract.tipo === 'exclusividade') {
    const ex = getContractExclusividadeTags(contract);
    const cidAss = ex.CIDADE_ASSINATURA || contract.cidadeAssinatura || contract.cidadeForo || 'Santarém';
    const estAss = ex.ESTADO_ASSINATURA || contract.ufAssinatura || contract.ufForo || 'PA';

    Object.assign(tags, {
      // Concordância gramatical (pronome/artigo/tratamento) da
      // exclusividade: o ramo não tinha nenhuma tag gramatical — modelos
      // com {pronome_contratante}, {artigo_contratado} etc. não
      // resolviam. Fontes de gênero = as mesmas que o ramo já usa pros
      // nomes/rótulos: contratante é o vendedor (proprietário) e
      // contratado é o comprador (corretor).
      ...getGrammarTagsComoPapel(contract.vendedor.genero, 'vendedor', 'contratante'),
      ...getGrammarTagsComoPapel(contract.comprador.genero, 'comprador', 'contratado'),
      NOME_PAPEL_CONTRATANTE: getTratamento('contratante', contract.vendedor.genero),
      contratante: ex.CONTRATANTE_NOME,
      estado_civil_contratante: ex.CONTRATANTE_ESTADO_CIVIL,
      cpf_contratante: ex.CONTRATANTE_CPF,
      doc_label_contratante: getDocLabel(ex.CONTRATANTE_CPF),
      rg_contratante: ex.CONTRATANTE_RG,
      endereco_contratante: ex.CONTRATANTE_ENDERECO,

      contratado: ex.VENDEDOR_NOME,
      cpf_contratado: ex.VENDEDOR_CPF,
      doc_label_contratado: getDocLabel(ex.VENDEDOR_CPF),
      creci_contratado: ex.VENDEDOR_CRECI,
      endereco_contratado: ex.VENDEDOR_ENDERECO,
      telefone_contratado: ex.VENDEDOR_TELEFONE,
      NOME_PAPEL_CONTRATADO: getTratamento('contratado', contract.comprador.genero),

      tipo_imovel: ex.TIPO_IMOVEL,
      localizacao_imovel: ex.LOCALIZACAO_IMOVEL,
      documento_propriedade: ex.DOCUMENTO_PROPRIEDADE,
      matricula: ex.MATRICULA,
      inscricao_prefeitura: ex.INSCRICAO_PREFEITURA,
      outros_dados_imovel: ex.OUTROS_DADOS_IMOVEL,

      valor_total: ex.VALOR_TOTAL,
      valor_total_extenso: ex.VALOR_TOTAL_EXTENSO,
      condicoes_pagamento: ex.CONDICOES_PAGAMENTO,

      percentual_corretagem: ex.PERCENTUAL_CORRETAGEM,
      percentual_corretagem_extenso: ex.PERCENTUAL_CORRETAGEM_EXTENSO,

      prazo_exclusividade_dias: ex.PRAZO_EXCLUSIVIDADE_DIAS,
      data_termino_exclusividade: ex.DATA_TERMINO_EXCLUSIVIDADE,

      finalidade_exclusividade: ex.FINALIDADE_EXCLUSIVIDADE,
      FINALIDADE_EXCLUSIVIDADE: ex.FINALIDADE_EXCLUSIVIDADE,
      valor_locacao_sugerido: ex.VALOR_LOCACAO_SUGERIDO,
      VALOR_LOCACAO_SUGERIDO: ex.VALOR_LOCACAO_SUGERIDO,
      valor_locacao_sugerido_extenso: ex.VALOR_LOCACAO_SUGERIDO_EXTENSO,
      VALOR_LOCACAO_SUGERIDO_EXTENSO: ex.VALOR_LOCACAO_SUGERIDO_EXTENSO,
      comissao_locacao: ex.COMISSAO_LOCACAO,
      COMISSAO_LOCACAO: ex.COMISSAO_LOCACAO,
      taxa_administracao_locacao: ex.TAXA_ADMINISTRACAO_LOCACAO,
      TAXA_ADMINISTRACAO_LOCACAO: ex.TAXA_ADMINISTRACAO_LOCACAO,
      garantias_aceitas_locacao: ex.GARANTIAS_ACEITAS_LOCACAO,
      GARANTIAS_ACEITAS_LOCACAO: ex.GARANTIAS_ACEITAS_LOCACAO,
      autorizacao_prospeccao: ex.AUTORIZACAO_PROSPECCAO,
      AUTORIZACAO_PROSPECCAO: ex.AUTORIZACAO_PROSPECCAO,

      cidade: cidAss,
      estado: estAss,
      uf: estAss,
      cidade_assinatura: cidAss,
      estado_assinatura: estAss,
      uf_assinatura: estAss,
      CIDADE_ASSINATURA: cidAss,
      ESTADO_ASSINATURA: estAss,
      UF_ASSINATURA: estAss,
      cidade_foro: contract.cidadeForo || 'Santarém',
      estado_foro: contract.ufForo || 'PA',
      uf_foro: contract.ufForo || 'PA',
      dia: ex.DIA,
      mes_extenso: ex.MES_EXTENSO,
      ano: ex.ANO,
    });
  }

  // TAGS DE VENDA À VISTA E VENDA PARCELADA (templates usam {tag} em minúsculo,
  // snake_case e ordem "campo_papel" - ex: {cpf_comprador}, {artigo_vendedor}).
  if (contract.tipo === 'venda_vista' || contract.tipo === 'venda_parcelada') {
    const v = contract.vendedor;
    const c = contract.comprador;
    const im = contract.imovel;

    const dia = contract.diaAssinatura || new Date().getDate().toString();
    const mesExtenso = contract.mesExtensoAssinatura || getMesExtensoPT(new Date().getMonth());
    const ano = contract.anoAssinatura || new Date().getFullYear().toString();
    const cidadeAssinatura = contract.cidadeAssinatura || contract.cidadeForo || 'Santarém';
    const estadoAssinatura = contract.ufAssinatura || contract.ufForo || 'PA';

    const formatBRL = (n: number) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
    const valorExtenso = contract.valorTotalExtenso?.trim() || (contract.valorTotal ? numeroPorExtensoReais(contract.valorTotal) : '');
    const valorTotalStr = `${formatBRL(contract.valorTotal || 0)}${valorExtenso ? ` (${valorExtenso})` : ''}`;

    Object.assign(tags, {
      vendedor: v.nome || '',
      comprador: c.nome || '',
      VENDEDOR: v.nome || '',
      COMPRADOR: c.nome || '',
      NOME_PAPEL_VENDEDOR: getTratamento('vendedor', v.genero),
      NOME_PAPEL_COMPRADOR: getTratamento('comprador', c.genero),

      nacionalidade_vendedor: v.nacionalidade || 'brasileiro(a)',
      nacionalidade_comprador: c.nacionalidade || 'brasileiro(a)',
      estado_civil_vendedor: v.estadoCivil || '',
      estado_civil_comprador: c.estadoCivil || '',
      cpf_vendedor: v.cpfCnpj || '',
      cpf_comprador: c.cpfCnpj || '',
      rg_vendedor: v.rg || '',
      rg_comprador: c.rg || '',
      emissao_rg_vendedor: v.rgOrgao || '',
      emissao_rg_comprador: c.rgOrgao || '',
      endereco_vendedor: v.endereco || '',
      endereco_comprador: c.endereco || '',
      numero_vendedor: v.numero || 'S/N',
      numero_comprador: c.numero || 'S/N',
      bairro_vendedor: v.bairro || '',
      bairro_comprador: c.bairro || '',
      cep_vendedor: v.cep || '',
      cep_comprador: c.cep || '',
      cidade_vendedor: v.cidade || '',
      cidade_comprador: c.cidade || '',
      estado_vendedor: v.uf || '',
      estado_comprador: c.uf || '',
      telefone_vendedor: v.telefone || '',
      telefone_comprador: c.telefone || '',

      empreendimento: im?.nomeEmpreendimento || '',
      lote: im?.numeroLote || '',
      quadra: im?.numeroQuadra || '',
      // O mestre venda_parcelada_master.docx usa {artigo_pessoa} em dois
      // pontos SEMPRE sobre o vendedor ("domiciliad{artigo_pessoa}" na
      // qualificação e "pel{artigo_pessoa} {VENDEDOR}" na cláusula LGPD) e
      // essa tag não existia no dicionário — vazava crua "{artigo_pessoa}"
      // em todo contrato parcelado gerado. É o artigo minúsculo do
      // vendedor (o/a conforme o gênero), distinto de {artigo_vendedor}
      // (O/A, usado no início das frases de qualificação).
      artigo_pessoa: v.genero === 'F' ? 'a' : 'o',
      localizacao_imovel: im?.localizacaoImovel || '',
      cidade_imovel: im?.cidadeImovel || '',
      estado_imovel: im?.ufImovel || '',
      rua_do_lote: im?.enderecoLote || '',
      quantidade_terreno: '01 (um) lote de terreno',
      frente: im?.metragemFrente ? `${im.metragemFrente} metros` : '',
      fundos: im?.metragemFundos ? `${im.metragemFundos} metros` : '',
      lateral_direita: im?.metragemLateralDireita ? `${im.metragemLateralDireita} metros` : '',
      lateral_esquerda: im?.metragemLateralEsquerda ? `${im.metragemLateralEsquerda} metros` : '',
      metragens_lista: linhasMetragensTemplate(im, true),
      area_total: im?.areaTotalM2 ? `${im.areaTotalM2} m²` : '',

      valor_total: valorTotalStr,
      valor_total_extenso: valorExtenso,
      dia,
      mes_extenso: mesExtenso,
      ano,
      cidade_assinatura: cidadeAssinatura,
      estado_assinatura: estadoAssinatura,
      uf_assinatura: estadoAssinatura,
      CIDADE_ASSINATURA: cidadeAssinatura,
      ESTADO_ASSINATURA: estadoAssinatura,
      UF_ASSINATURA: estadoAssinatura,
      cidade: cidadeAssinatura,
      estado: estadoAssinatura,
      uf: estadoAssinatura,
      cidade_foro: contract.cidadeForo || 'Santarém',
      estado_foro: contract.ufForo || 'PA',
      uf_foro: contract.ufForo || 'PA',
      CIDADE_FORO: contract.cidadeForo || 'Santarém',
      ESTADO_FORO: contract.ufForo || 'PA',
      UF_FORO: contract.ufForo || 'PA',

      ...getGrammarTags(v.genero, 'vendedor'),
      ...getGrammarTags(c.genero, 'comprador'),
    });

    if (contract.tipo === 'venda_parcelada') {
      const vp = contract.vendaParcelada;
      const valorTotalNum = contract.valorTotal || 0;
      const valorEntradaNum = vp?.valorEntrada || 0;
      const saldoRestanteNum = Math.max(0, valorTotalNum - valorEntradaNum);
      const numParcelas = vp?.numeroParcelas || 1;
      const valorParcelaNum = vp?.valorParcela || (numParcelas > 0 ? saldoRestanteNum / numParcelas : 0);

      Object.assign(tags, {
        entrada: formatBRL(valorEntradaNum),
        entrada_extenso: numeroPorExtensoReais(valorEntradaNum),
        ENTRADA_EXTENSO: numeroPorExtensoReais(valorEntradaNum),
        restante: formatBRL(saldoRestanteNum),
        restante_extenso: numeroPorExtensoReais(saldoRestanteNum),
        RESTANTE_EXTENSO: numeroPorExtensoReais(saldoRestanteNum),
        quantidade_parcelas: `${numParcelas}`,
        modo_pagamento: vp?.formaPagamentoParcelas || 'Boleto Bancário',
        valor_parcela: formatBRL(valorParcelaNum),
        valor_parcela_extenso: numeroPorExtensoReais(valorParcelaNum),
        VALOR_PARCELA_EXTENSO: numeroPorExtensoReais(valorParcelaNum),
        data_vencimento: vp?.dataPrimeiroVencimento || '',
        data_primeira_parcela: vp?.dataPrimeiroVencimento || '',
      });
    }
  }

  // TAGS DO CONTRATO DE LOCAÇÃO (Casas, Galpões, Prédios, etc.)
  if (contract.tipo === 'locacao') {
    const locTags = getContractLocacaoTags(contract);
    const cidAss = locTags.cidade_assinatura || contract.cidadeAssinatura || contract.cidadeForo || 'Santarém';
    const estAss = locTags.uf_assinatura || contract.ufAssinatura || contract.ufForo || 'PA';

    Object.assign(tags, {
      ...locTags,
      // Concordância gramatical (pronome/artigo/tratamento) da locação:
      // os modelos de locação chamam as partes de locador/locatario e o
      // ramo da locação NÃO tinha nenhuma tag gramatical — {pronome_...},
      // {artigo_...} etc. não resolviam. Entram as formas com sufixo
      // vendedor/comprador (sinônimos usados nos aliases abaixo) e as
      // formas locador/locatario, todas do campo Gênero do cadastro.
      ...getGrammarTags(contract.vendedor.genero, 'vendedor'),
      ...getGrammarTags(contract.comprador.genero, 'comprador'),
      ...getGrammarTagsComoPapel(contract.vendedor.genero, 'vendedor', 'locador'),
      ...getGrammarTagsComoPapel(contract.comprador.genero, 'comprador', 'locatario'),
      // Mapeamento cruzado para manter compatibilidade com templates que usam maiúsculo
      LOCADOR_NOME: locTags.locador,
      LOCADOR_CPF: locTags.cpf_locador,
      LOCADOR_RG: locTags.rg_locador,
      LOCADOR_ENDERECO: locTags.endereco_locador,
      LOCATARIO_NOME: locTags.locatario,
      LOCATARIO_CPF: locTags.cpf_locatario,
      LOCATARIO_RG: locTags.rg_locatario,
      LOCATARIO_ENDERECO: locTags.endereco_locatario,
      VALOR_ALUGUEL: locTags.valor_aluguel,
      VALOR_ALUGUEL_EXTENSO: locTags.valor_aluguel_extenso,
      DIA_VENCIMENTO: locTags.dia_vencimento,
      PRAZO_LOCACAO_MESES: locTags.prazo_locacao_meses,
      DATA_INICIO_LOCACAO: locTags.data_inicio_locacao,
      DATA_TERMINO_LOCACAO: locTags.data_termino_locacao,
      TIPO_IMOVEL_LOCADO: locTags.tipo_imovel_locado,
      DESTINACAO_LOCACAO: locTags.destinacao_locacao,
      GARANTIA_LOCATICIA_TIPO: locTags.garantia_locaticia_tipo,
      GARANTIA_LOCATICIA_DESCRICAO: locTags.garantia_locaticia_descricao,

      // Aliases para compatibilidade total de tags
      vendedor: locTags.locador,
      vendedor_nome: locTags.locador,
      cpf_vendedor: locTags.cpf_locador,
      vendedor_cpf_cnpj: locTags.cpf_locador,
      rg_vendedor: locTags.rg_locador,
      endereco_vendedor: locTags.endereco_locador,
      vendedor_termo: 'LOCADOR(A)',

      comprador: locTags.locatario,
      comprador_nome: locTags.locatario,
      cpf_comprador: locTags.cpf_locatario,
      comprador_cpf: locTags.cpf_locatario,
      rg_comprador: locTags.rg_locatario,
      endereco_comprador: locTags.endereco_locatario,
      comprador_termo: 'LOCATÁRIO(A)',

      cidade: cidAss,
      estado: estAss,
      uf: estAss,
      cidade_assinatura: cidAss,
      estado_assinatura: estAss,
      uf_assinatura: estAss,
      CIDADE_ASSINATURA: cidAss,
      ESTADO_ASSINATURA: estAss,
      UF_ASSINATURA: estAss,
      cidade_foro: locTags.cidade_foro,
      estado_foro: locTags.uf_foro,
      uf_foro: locTags.uf_foro,
      dia: locTags.dia,
      mes_extenso: locTags.mes_extenso,
      ano: locTags.ano,
    });
  }

  return tags;
}

/**
 * Tags de concordância gramatical (gênero) para um papel contratual
 * (vendedor/comprador), com base no campo genero ('M' | 'F') salvo no
 * cadastro da parte. Sem gênero definido, cai no masculino (comportamento
 * anterior/neutro).
 */
function getGrammarTags(genero: string | undefined, papel: 'vendedor' | 'comprador'): TagMapping {
  const isF = genero === 'F';
  return {
    [`artigo_${papel}`]: isF ? 'A' : 'O',
    [`tratamento_${papel}`]: isF ? 'Sra.' : 'Sr.',
    [`chamado_${papel}`]: isF ? 'chamada' : 'chamado',
    [`domiciliado_${papel}`]: isF ? 'domiciliada' : 'domiciliado',
    [`portador_${papel}`]: isF ? 'portadora' : 'portador',
    [`possessivo_${papel}`]: isF ? 'sua' : 'seu',
    [`pronome_${papel}`]: isF ? 'ela' : 'ele',
    [`este_${papel}`]: isF ? 'esta' : 'este',
    [`de_${papel}`]: isF ? 'da' : 'do',
    [`ao_${papel}`]: isF ? 'à' : 'ao',
  };
}

/**
 * As MESMAS tags gramaticais de getGrammarTags, mas com o sufixo do papel
 * trocado (ex.: pronome_vendedor -> pronome_locador). Usado nos contratos
 * cujos modelos chamam as partes por outro nome (locação:
 * locador/locatario; exclusividade: contratante/contratado) — sem isso,
 * {pronome_locador}, {artigo_contratante} etc. não tinham correspondência
 * no dicionário e o pronome não era lido nesses modelos (21/12/2026).
 */
function getGrammarTagsComoPapel(
  genero: string | undefined,
  papelBase: 'vendedor' | 'comprador',
  papelNovo: string,
): TagMapping {
  const base = getGrammarTags(genero, papelBase);
  const out: TagMapping = {};
  for (const [chave, valor] of Object.entries(base)) {
    out[chave.replace(`_${papelBase}`, `_${papelNovo}`)] = valor;
  }
  return out;
}

/**
 * Escapa valor para inserção segura em texto XML (preserva formatação dos runs ao redor)
 */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Verifica se a tag é exclusivamente um selo criptográfico de assinatura digital ou linha física
 * gerada pelo signatureTagProcessor (ex: {{USUARIO_ASSINATURA_DIGITAL}}, {{COMPRADOR_ASSINATURA_MANUAL}}).
 * Tags de dados como {cidade_assinatura}, {estado_assinatura}, {data_assinatura} NÃO são selos.
 */
function isSignatureStampTag(cleanTag: string): boolean {
  const upper = cleanTag.toUpperCase();
  return (
    upper === 'USUARIO_ASSINATURA_DIGITAL' ||
    upper === 'USUARIO_ASSINATURA_MANUAL' ||
    upper === 'COMPRADOR_ASSINATURA_DIGITAL' ||
    upper === 'COMPRADOR_ASSINATURA_MANUAL' ||
    upper === 'CONTRATANTE_ASSINATURA_DIGITAL' ||
    upper === 'CONTRATANTE_ASSINATURA_MANUAL' ||
    upper === 'TESTEMUNHA1_ASSINATURA_DIGITAL' ||
    upper === 'TESTEMUNHA1_ASSINATURA_MANUAL' ||
    upper === 'TESTEMUNHA2_ASSINATURA_DIGITAL' ||
    upper === 'TESTEMUNHA2_ASSINATURA_MANUAL' ||
    upper.endsWith('_ASSINATURA_DIGITAL') ||
    upper.endsWith('_ASSINATURA_MANUAL')
  );
}

/**
 * Substitui tags {{TAG}} em uma string XML, mesmo quando o Word fragmenta a tag
 * em múltiplos nós <w:t> (ex: "{{VEN" + "DEDOR_NOME}}"). Não altera formatação:
 * apenas o conteúdo textual dentro dos nós <w:t> é trocado, os runs e estilos
 * ao redor permanecem intactos.
 */
function replaceTagsPreservingFormat(xml: string, tags: TagMapping, naoResolvidos?: Set<string>): string {
  // Normaliza uma tag "crua" (ainda com marcação XML de runs quebrados e
  // possíveis caracteres invisíveis) pro nome de tag limpo que deve bater
  // com as chaves do dicionário. Criado depois de um caso real: um modelo
  // .docx recém-enviado tinha {cidade_assinatura} visualmente idêntico ao
  // esperado, mas a tag nunca era substituída - o Word, ao editar o
  // documento, às vezes insere espaços/caracteres de largura zero entre
  // fragmentos de texto que não aparecem na tela, mas quebram a comparação
  // exata. Removendo esses caracteres invisíveis e qualquer espaço interno
  // antes de comparar, a tag passa a ser reconhecida normalmente.
  const normalizeTagName = (raw: string): string =>
    raw
      .replace(/<[^>]+>/g, '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '') // caracteres de largura zero (invisíveis)
      .replace(/\u00A0/g, ' ') // espaço não separável -> espaço normal
      .replace(/\s+/g, ''); // remove qualquer espaço restante, inclusive no meio

  // Casa {{ ... }} (duplo) mesmo com marcação XML de runs quebrados no meio (non-greedy)
  let result = xml.replace(/\{\{([\s\S]*?)\}\}/g, (fullMatch, innerRaw: string) => {
    const cleanTag = normalizeTagName(innerRaw);

    if (!cleanTag || !/^[A-Za-z0-9_À-ÿ]+$/.test(cleanTag)) {
      // Não parece ser uma tag válida (ex: chaves de código/fórmula) — não mexe
      return fullMatch;
    }

    // Nunca mexe em tags de SELO de assinatura ({{USUARIO_ASSINATURA_DIGITAL}},
    // {{CONTRATANTE_ASSINATURA_DIGITAL}} etc.) — essas são de responsabilidade
    // exclusiva do signatureTagProcessor, processado ANTES desta função.
    if (isSignatureStampTag(cleanTag)) {
      return fullMatch;
    }

    const upperTag = cleanTag.toUpperCase();
    // Usa a ÚLTIMA chave inserida que bate (case-insensitive), não a
    // primeira: quando o mesmo tag existe em mais de uma variação de
    // caixa (ex: VALOR_TOTAL cru no bloco genérico e valor_total
    // formatado certo no bloco específico de venda_vista/parcelada,
    // inserido depois), a versão mais recente/específica é a correta.
    const matchingKeys = Object.keys(tags).filter((k) => k.toUpperCase() === upperTag);
    const matchKey = matchingKeys.length > 0 ? matchingKeys[matchingKeys.length - 1] : undefined;

    if (matchKey === undefined) {
      // Tag desconhecida (sem campo correspondente neste contrato):
      // registra para a TRAVA de placeholders bloquear a geração nomeando
      // o campo — antes ela era removida em silêncio e o contrato saía
      // com o dado faltando sem ninguém perceber (regra do Rafael,
      // 21/12/2026: nenhum contrato sai com {...} sem preencher).
      naoResolvidos?.add(cleanTag);
      return '';
    }

    return escapeXml(tags[matchKey] || '');
  });

  // Casa { ... } (simples) - usado pelos templates de exclusividade (ex: {contratante}, {tipo_imovel})
  result = result.replace(/\{([\s\S]*?)\}/g, (fullMatch, innerRaw: string) => {
    const cleanTag = normalizeTagName(innerRaw);

    if (!cleanTag || !/^[A-Za-z0-9_À-ÿ]+$/.test(cleanTag)) {
      return fullMatch;
    }

    // Preserva tags de selo de assinatura não processadas (não deveria sobrar nenhuma aqui,
    // mas por segurança nunca apaga selos reais)
    if (isSignatureStampTag(cleanTag)) {
      return fullMatch;
    }

    const upperTag = cleanTag.toUpperCase();
    const matchingKeys = Object.keys(tags).filter((k) => k.toUpperCase() === upperTag);
    const matchKey = matchingKeys.length > 0 ? matchingKeys[matchingKeys.length - 1] : undefined;

    if (matchKey === undefined) {
      // Tag simples desconhecida: registra para a TRAVA de placeholders
      // bloquear a geração nomeando o campo — antes ela ficava crua no
      // documento final (foi assim que "{artigo_pessoa}" vazou no mestre
      // parcelado). O retorno segue sendo o fullMatch porque quem chama
      // (substituirTagsNoDocx) lança o erro da trava antes de entregar
      // qualquer arquivo; a renderização em si não muda.
      naoResolvidos?.add(cleanTag);
      return fullMatch;
    }

    return escapeXml(tags[matchKey] || '');
  });

  return result;
}

/**
 * Substitui tags em documento DOCX
 */
export async function substituirTagsNoDocx(
  docxBuffer: ArrayBuffer,
  tags: TagMapping
): Promise<ArrayBuffer> {
  const zip = new JSZip();
  await zip.loadAsync(docxBuffer);

  const partsToProcess = [
    'word/document.xml',
    'word/document2.xml',
    ...[1, 2, 3, 4, 5].map((i) => `word/header${i}.xml`),
    ...[1, 2, 3, 4, 5].map((i) => `word/footer${i}.xml`),
  ];

  // TRAVA DE PLACEHOLDERS (regra do Rafael, 21/12/2026): coleta toda tag
  // do modelo que não tem campo correspondente neste contrato. Se sobrar
  // qualquer uma, a geração é bloqueada aqui — nenhum chamador (prévia,
  // PDF, Word) recebe o documento com {...} sem preencher.
  const naoResolvidos = new Set<string>();

  for (const partName of partsToProcess) {
    const originalXml = await zip.file(partName)?.async('string');
    if (originalXml) {
      const processedXml = replaceTagsPreservingFormat(originalXml, tags, naoResolvidos);
      zip.file(partName, processedXml);
    }
  }

  if (naoResolvidos.size > 0) {
    throw new PlaceholdersNaoPreenchidosError(Array.from(naoResolvidos));
  }

  return await zip.generateAsync({ type: 'arraybuffer' });
}

/**
 * Mês em português extenso
 */
function getMesExtensoPT(mes: number): string {
  const meses = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
  ];
  return meses[mes] || '';
}

/**
 * Tipo de contrato em português extenso
 */
function getTipoContratoExtensoPT(tipo: string): string {
  const tipos: Record<string, string> = {
    venda_vista: 'Contrato de Compra e Venda à Vista',
    venda_parcelada: 'Contrato de Compra e Venda Parcelada',
    exclusividade: 'Contrato de Intermediação Imobiliária',
    locacao: 'Contrato de Locação de Imóvel',
  };
  return tipos[tipo] || tipo;
}
