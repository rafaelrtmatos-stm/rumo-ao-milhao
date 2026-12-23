// ============================================================
// TRAVA DE CAMPOS OBRIGATÓRIOS NA GERAÇÃO (correção 22/12/2026 —
// auditoria item 8). A trava de placeholders (placeholderGuard)
// só caça tags {...} sem preencher; um campo OBRIGATÓRIO vazio
// escapava: no DOCX a tag conhecida saía em branco em silêncio e
// no texto embutido virava marcador tipo "[CPF]" impresso no
// documento. Esta trava roda nos canais de ENTREGA (prévia/PDF/
// Word, pelos dois motores) e bloqueia nomeando cada campo
// faltante — o conjunto de obrigatórios espelha o que o
// ContractForm já valida ao emitir (getMissingFields).
//
// A regra do Rafael continua valendo: campo OPCIONAL conhecido
// com valor vazio NÃO bloqueia (órgão emissor, matrícula,
// inscrição na prefeitura etc. ficam fora desta lista de
// propósito — quem exige esses no salvamento é o formulário,
// não a geração).
// ============================================================

import type { ContractData, PartyDetailedInfo } from '../types/contract';

/** Erro lançado quando a geração é bloqueada por campo obrigatório vazio. */
export class CamposObrigatoriosFaltantesError extends Error {
  faltantes: string[];

  constructor(faltantes: string[]) {
    const lista = faltantes.map((nome) => `• ${nome}`).join('\n');
    super(
      `Contrato NÃO gerado: ${faltantes.length} campo(s) obrigatório(s) sem preencher:\n${lista}\n\n` +
        'Preencha os dados faltantes no cadastro do contrato e tente gerar de novo. Nenhum arquivo foi criado.'
    );
    this.name = 'CamposObrigatoriosFaltantesError';
    this.faltantes = faltantes;
  }
}

/** Reconhece o erro da trava mesmo atravessando fronteiras de módulo. */
export function ehErroDeCamposObrigatorios(err: unknown): boolean {
  return (
    err instanceof CamposObrigatoriosFaltantesError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: string }).name === 'CamposObrigatoriosFaltantesError')
  );
}

const vazio = (v: unknown): boolean =>
  v === undefined || v === null || (typeof v === 'string' && !v.trim());

function cobrarParte(
  parte: PartyDetailedInfo | undefined,
  rotulo: string,
  faltantes: string[],
  comCreci = false
) {
  const p = parte as PartyDetailedInfo | undefined;
  const req = (val: unknown, nome: string) => {
    if (vazio(val)) faltantes.push(`${rotulo}: ${nome}`);
  };
  req(p?.nome, 'Nome');
  req(p?.genero, 'Gênero');
  req(p?.cpfCnpj, 'CPF');
  if (comCreci) req((p as any)?.creci, 'CRECI');
  req(p?.nacionalidade, 'Nacionalidade');
  req(p?.estadoCivil, 'Estado Civil');
  req(p?.rg, 'RG');
  req(p?.telefone, 'Telefone');
  req(p?.endereco, 'Endereço');
  req(p?.numero, 'Número');
  req(p?.bairro, 'Bairro');
  req(p?.cep, 'CEP');
  req(p?.cidade, 'Cidade');
  req(p?.uf, 'UF');
}

const ehDataISO = (v: unknown): boolean =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !isNaN(new Date(v).getTime());

/**
 * Lista os campos obrigatórios vazios de um contrato, com os
 * MESMOS rótulos que o ContractForm usa. Lista vazia = pode gerar.
 */
export function listarCamposObrigatoriosFaltantes(contract: ContractData): string[] {
  const faltantes: string[] = [];
  const tipo = contract.tipo;
  const vLabel = tipo === 'exclusividade' ? 'Contratante' : tipo === 'locacao' ? 'Locador' : 'Vendedor';
  const cLabel = tipo === 'exclusividade' ? 'Contratado' : tipo === 'locacao' ? 'Locatário' : 'Comprador';

  cobrarParte(contract.vendedor, vLabel, faltantes);
  cobrarParte(contract.comprador, cLabel, faltantes, tipo === 'exclusividade');

  const im = contract.imovel;
  if (tipo === 'locacao') {
    if (vazio(im?.enderecoLote) && vazio(im?.localizacaoImovel)) faltantes.push('Endereço do Imóvel Locado');
    if (vazio(im?.cidadeImovel)) faltantes.push('Cidade do Imóvel Locado');
    if (vazio(im?.ufImovel)) faltantes.push('UF do Imóvel Locado');
    const aluguel = contract.locacao?.valorAluguel || contract.valorTotal || 0;
    if (!(aluguel > 0)) faltantes.push('Valor Mensal do Aluguel');
    if (vazio(contract.locacao?.dataInicio)) faltantes.push('Data de Início da Locação');
  } else if (tipo === 'exclusividade') {
    if (vazio(im?.localizacaoImovel)) faltantes.push('Localização do Imóvel');
    if (vazio(im?.cidadeImovel)) faltantes.push('Cidade do Imóvel');
    if (vazio(im?.ufImovel)) faltantes.push('UF do Imóvel');
    if (!(contract.valorTotal > 0)) faltantes.push('Valor Total da Negociação');
  } else if (contract.subcategoria === 'outros_bens') {
    const bem = contract.bemOutros;
    const reqBem = (val: unknown, nome: string) => {
      if (vazio(val)) faltantes.push(nome);
    };
    reqBem(bem?.descricao, 'Descrição Principal do Bem');
    reqBem(bem?.marca, 'Marca / Fabricante');
    reqBem(bem?.modelo, 'Modelo / Versão');
    reqBem(bem?.anoFabricacao, 'Ano Fabricação');
    reqBem(bem?.anoModelo, 'Ano Modelo');
    reqBem(bem?.cor, 'Cor Predominante');
    reqBem(bem?.placa, 'Placa / Identificação');
    reqBem(bem?.renavam, 'RENAVAM');
    reqBem(bem?.chassi, 'Chassi');
    reqBem(bem?.numeroSerie, 'Número de Série / Motor');
    reqBem(bem?.quilometragemOuUso, 'Quilometragem / Horímetro / Uso');
    reqBem(bem?.estadoConservacao, 'Estado de Conservação');
    reqBem(bem?.acessoriosInclusos, 'Acessórios e Itens Inclusos');
    reqBem(bem?.documentacaoSituacao, 'Situação Documental');
    if (!(contract.valorTotal > 0)) faltantes.push('Valor Total da Negociação');
  } else {
    // Terreno (venda à vista/parcelada em empreendimento)
    if (vazio(im?.nomeEmpreendimento)) faltantes.push('Nome do Empreendimento / Loteamento');
    if (vazio(im?.localizacaoImovel)) faltantes.push('Localização do Imóvel');
    if (vazio(im?.cidadeImovel)) faltantes.push('Cidade do Imóvel');
    if (vazio(im?.ufImovel)) faltantes.push('UF do Imóvel');
    if (vazio(im?.numeroLote)) faltantes.push('Número do Lote');
    if (vazio(im?.numeroQuadra)) faltantes.push('Número da Quadra');
    if (vazio(im?.enderecoLote)) faltantes.push('Endereço Completo do Lote');
    const lados =
      im?.lados && im.lados.length
        ? im.lados
        : [
            { rotulo: 'Frente', medida: im?.metragemFrente },
            { rotulo: 'Lateral Direita', medida: im?.metragemLateralDireita },
            { rotulo: 'Lateral Esquerda', medida: im?.metragemLateralEsquerda },
            { rotulo: 'Fundos', medida: im?.metragemFundos },
          ];
    if (!lados.length) faltantes.push('Metragens do Terreno');
    lados.forEach((lado, i) => {
      if (vazio(lado?.rotulo)) faltantes.push(`Lado ${i + 1}: Nome do Lado`);
      if (vazio(lado?.medida)) faltantes.push(`Lado ${i + 1}: Medida`);
    });
    if (vazio(im?.areaTotalM2)) faltantes.push('Área Total (m²)');
    if (!(contract.valorTotal > 0)) faltantes.push('Valor Total da Negociação');
  }

  if (tipo === 'venda_vista') {
    if (vazio(contract.vendaVista?.formaPagamento)) faltantes.push('Forma de Pagamento');
  }

  if (tipo === 'venda_parcelada') {
    const vp = contract.vendaParcelada;
    // D7 (auditoria): parcelado NUNCA sai com entrada/parcelas
    // zeradas — e o gerador não inventa "1 parcela de R$ X".
    if (!(vp?.valorEntrada && vp.valorEntrada > 0)) faltantes.push('Valor da Entrada');
    if (vazio(vp?.formaPagamentoEntrada)) faltantes.push('Forma de Pagamento da Entrada');
    if (!(vp?.numeroParcelas && vp.numeroParcelas >= 1)) faltantes.push('Quantidade de Parcelas');
    if (!(vp?.valorParcela && vp.valorParcela > 0)) faltantes.push('Valor da Parcela');
    if (!ehDataISO(vp?.dataPrimeiroVencimento)) faltantes.push('Data do Primeiro Vencimento');
  }

  return faltantes;
}

// ============================================================
// GÊNERO NA GERAÇÃO (FRENTE 6, 22/12/2026): se o gênero de
// vendedor/comprador chegou VAZIO à geração, o sistema sugere
// pelo primeiro nome ANTES da trava — nome conhecido resolve
// os pronomes sem ele precisar voltar ao formulário. Nome
// ambíguo/desconhecido NÃO é chutado: fica vazio e a trava
// abaixo nomeia o campo, como sempre (regra atual mantida).
// Gênero já escolhido (M/F/O) nunca é tocado — a escolha dele
// manda. A mutação é no próprio objeto do contrato, que é o
// mesmo que os motores renderizam em seguida.
// ============================================================
import { sugerirGeneroPorNome } from './generoNome';

export function sugerirGenerosFaltantes(contract: ContractData): void {
  for (const parte of [contract?.vendedor, contract?.comprador]) {
    if (!parte) continue;
    const g = String((parte as any).genero || '').trim();
    if (g === 'M' || g === 'F' || g === 'O') continue;
    const sugestao = sugerirGeneroPorNome(String((parte as any).nome || ''));
    if (sugestao) (parte as any).genero = sugestao;
  }
}

/** Trava de geração: lança CamposObrigatoriosFaltantesError nomeando tudo que falta. */
export function garantirCamposObrigatorios(contract: ContractData): void {
  sugerirGenerosFaltantes(contract);
  const faltantes = listarCamposObrigatoriosFaltantes(contract);
  if (faltantes.length > 0) {
    throw new CamposObrigatoriosFaltantesError(faltantes);
  }
}
