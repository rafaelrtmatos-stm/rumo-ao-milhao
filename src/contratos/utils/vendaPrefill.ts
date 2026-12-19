// ============================================================
// JUNÇÃO CONTRATOS → RUMO AO MILHÃO (fase 2) — ponte "Gerar contrato"
//
// Converte uma venda do Rumo (Venda + Cliente + Empreendimento) em
// um ContractData PRÉ-PREENCHIDO para o formulário do Contratos
// abrir já com cliente, empreendimento, quadra, lote, valor,
// entrada e parcelas.
//
// IMPORTANTE: isto é só pré-preenchimento. NENHUM contrato é criado
// ou salvo por esta função — o contrato só nasce quando o usuário
// confere e clica em salvar dentro do Contratos (o formulário gera
// id e número novos; o objeto daqui vai com id '' de propósito).
// ============================================================

import type { Cliente, Empreendimento, Proprietario, Venda } from "../../types";
import type { ContractData, PartyDetailedInfo } from "../types/contract";

const emptyParty: PartyDetailedInfo = {
  nome: "",
  nacionalidade: "",
  estadoCivil: "",
  rg: "",
  rgOrgao: "",
  cpfCnpj: "",
  endereco: "",
  numero: "",
  bairro: "",
  cep: "",
  cidade: "",
  uf: "",
  telefone: "",
  email: "",
};

function partyFromCliente(cliente: Cliente | null | undefined, fallbackNome?: string): PartyDetailedInfo {
  if (!cliente) {
    return { ...emptyParty, nome: fallbackNome || "" };
  }
  const c = cliente as any;
  return {
    nome: cliente.nome || fallbackNome || "",
    genero: cliente.genero || undefined,
    nacionalidade: c.nacionalidade || "Brasileira",
    estadoCivil: cliente.estadoCivil || "",
    rg: cliente.rg || "",
    rgOrgao: c.orgaoEmissor || c.rgOrgao || "",
    cpfCnpj: cliente.cpf || "",
    endereco: cliente.endereco || "",
    numero: cliente.numero || "",
    bairro: cliente.bairro || "",
    cep: cliente.cep || "",
    cidade: cliente.cidade || "",
    uf: cliente.estado || "",
    telefone: cliente.telefone1 || "",
    telefone2: cliente.telefone2 || undefined,
    email: c.email || "",
    conjuge: c.conjugeNome
      ? { nome: c.conjugeNome, cpf: c.conjugeCpf || "", rg: c.conjugeRg || "" }
      : undefined,
  };
}

function partyFromSnapshotVendedor(venda: Venda): PartyDetailedInfo | null {
  const snap = venda.contratoSnapshot?.vendedor;
  if (!snap?.nome) return null;
  return {
    nome: snap.nome || "",
    nacionalidade: snap.nacionalidade || "",
    estadoCivil: snap.estadoCivil || "",
    rg: snap.rg || "",
    rgOrgao: "",
    cpfCnpj: snap.cpf || "",
    endereco: snap.endereco || "",
    numero: snap.numero || "",
    bairro: snap.bairro || "",
    cep: snap.cep || "",
    cidade: snap.cidade || "",
    uf: snap.estado || "",
    telefone: "",
    email: "",
  };
}

function partyFromProprietario(p: Proprietario): PartyDetailedInfo {
  const x = p as any;
  return {
    nome: p.nome || "",
    genero: p.genero,
    nacionalidade: x.nacionalidade || "Brasileira",
    estadoCivil: p.estadoCivil || "",
    rg: x.rg || "",
    rgOrgao: x.orgaoEmissor || x.rgOrgao || "",
    cpfCnpj: p.cpf || "",
    endereco: x.endereco || "",
    numero: x.numero || "",
    bairro: x.bairro || "",
    cep: x.cep || "",
    cidade: x.cidade || "",
    uf: x.estado || "",
    telefone: x.telefone || "",
    email: x.email || "",
  };
}

function resolveVendedor(
  venda: Venda,
  proprietarios: Proprietario[]
): PartyDetailedInfo {
  const doSnapshot = partyFromSnapshotVendedor(venda);
  if (doSnapshot) return doSnapshot;

  const nomeVenda = (venda.vendedor || "").trim().toLowerCase();
  const match = nomeVenda
    ? proprietarios.find((p) => (p.nome || "").trim().toLowerCase() === nomeVenda)
    : undefined;
  if (match) return partyFromProprietario(match);

  if (proprietarios.length === 1) return partyFromProprietario(proprietarios[0]);

  // Sem fonte confiável: deixa em branco para o usuário escolher um
  // contato salvo no formulário — nunca inventa dados do vendedor.
  return { ...emptyParty };
}

// O formulário de à vista só aceita um conjunto fechado de formas de
// pagamento; o que não se encaixa vai como "Mesclado" com o texto
// original nos detalhes (o formulário lê esses campos achatados de
// initialData).
function mapFormaPagamentoVista(venda: Venda): { forma: string; detalhes?: string } {
  const bruto = (venda.formaPagamento || venda.modoAvista || "").toString();
  const t = bruto.toLowerCase();
  if (!t) return { forma: "PIX" };
  if (t.includes("pix")) return { forma: "PIX" };
  if (t.includes("dinheiro") || t.includes("espécie") || t.includes("especie")) return { forma: "Dinheiro" };
  if (t.includes("cheque")) return { forma: "Cheque" };
  if (t.includes("cart")) return { forma: "Cartão" };
  if (t.includes("ted") || t.includes("doc") || t.includes("transfer")) return { forma: "TED/DOC" };
  return { forma: "Mesclado", detalhes: bruto };
}

function addMonthsISO(baseISO: string, months: number): string {
  const d = baseISO ? new Date(baseISO) : new Date();
  if (isNaN(d.getTime())) return "";
  const out = new Date(d.getTime());
  out.setMonth(out.getMonth() + months);
  return out.toISOString().split("T")[0];
}

export function buildContratoPrefillFromVenda(
  venda: Venda,
  cliente: Cliente | null | undefined,
  dev: Empreendimento | null | undefined,
  proprietarios: Proprietario[] = []
): ContractData {
  const parcelado = (venda.quantidadeParcelas || 0) > 0;
  const snapExtra = venda.contratoSnapshot?.extra;
  const snapEmp = venda.contratoSnapshot?.empreendimento;

  const nomeEmpreendimento =
    dev?.nome || venda.empreendimentoNome || snapEmp?.nome || "";
  const cidade = dev?.cidade || snapEmp?.cidade || cliente?.cidade || "Santarém";
  const uf = dev?.estado || snapEmp?.estado || cliente?.estado || "PA";

  const comprador = partyFromCliente(cliente, venda.clienteNome);
  const vendedor = resolveVendedor(venda, proprietarios);

  const comprador2Raw = (venda as any).comprador2;
  const compradoresAdicionais: PartyDetailedInfo[] = [];
  if (comprador2Raw && (comprador2Raw.nome || comprador2Raw.name)) {
    compradoresAdicionais.push({
      ...emptyParty,
      nome: comprador2Raw.nome || comprador2Raw.name || "",
      nacionalidade: comprador2Raw.nacionalidade || "Brasileira",
      estadoCivil: comprador2Raw.estadoCivil || "",
      rg: comprador2Raw.rg || "",
      rgOrgao: comprador2Raw.orgaoEmissor || comprador2Raw.rgOrgao || "",
      cpfCnpj: comprador2Raw.cpf || comprador2Raw.cpfCnpj || "",
      endereco: comprador2Raw.endereco || "",
      numero: comprador2Raw.numero || "",
      bairro: comprador2Raw.bairro || "",
      cep: comprador2Raw.cep || "",
      cidade: comprador2Raw.cidade || "",
      uf: comprador2Raw.estado || comprador2Raw.uf || "",
      telefone: comprador2Raw.telefone || comprador2Raw.telefone1 || "",
      email: comprador2Raw.email || "",
    });
  }

  // Parcelas geradas a partir da venda (1ª um mês após a venda, como
  // no fluxo antigo do Rumo); o usuário confere/ajusta no formulário.
  const parcelas = parcelado
    ? Array.from({ length: venda.quantidadeParcelas }, (_, i) => ({
        numero: i + 1,
        valor: venda.valorParcela || 0,
        dataVencimento: addMonthsISO(venda.dataVenda, i + 1),
      }))
    : undefined;

  const formaVista = mapFormaPagamentoVista(venda);

  const prefill: ContractData & Record<string, any> = {
    // id '' de propósito: o ContractForm gera um UUID novo e o
    // número de contrato novo. Nada é persistido até o usuário
    // salvar dentro do Contratos.
    id: "",
    tipo: parcelado ? "venda_parcelada" : "venda_vista",
    subcategoria: "imovel",
    titulo: `Contrato de Compra e Venda - ${nomeEmpreendimento} - Quadra ${venda.quadra || ""} Lote ${venda.numeroLote || ""}`,
    numeroContrato: "",
    dataCriacao: new Date().toISOString(),
    status: "rascunho",
    assinaturas: [],

    cidadeForo: cidade,
    ufForo: uf,
    cidadeAssinatura: cidade,
    ufAssinatura: uf,

    vendedor,
    comprador,
    temMaisCompradores: compradoresAdicionais.length > 0,
    compradoresAdicionais: compradoresAdicionais.length
      ? compradoresAdicionais
      : undefined,

    imovel: {
      nomeEmpreendimento,
      localizacaoImovel: dev?.endereco || dev?.comunidade || snapEmp?.comunidade || "",
      cidadeImovel: cidade,
      ufImovel: uf,
      numeroLote: venda.numeroLote || "",
      numeroQuadra: venda.quadra || "",
      enderecoLote: venda.rua || snapExtra?.rua || "",
      metragemFrente: venda.medidaFrente || snapExtra?.medidaFrente || "",
      metragemLateralDireita: venda.medidaLateralDir || snapExtra?.medidaLateralDir || "",
      metragemLateralEsquerda: venda.medidaLateralEsq || snapExtra?.medidaLateralEsq || "",
      metragemFundos: venda.medidaFundos || snapExtra?.medidaFundos || "",
      areaTotalM2: venda.areaTotal || snapExtra?.areaTotal || "",
    },

    valorTotal: venda.valorLote || 0,

    vendaVista: !parcelado
      ? {
          formaPagamento: formaVista.forma,
          detalhesPagamento: formaVista.detalhes,
          dataQuitacao: venda.dataVenda || "",
          prazoEntregaPosse: "",
        }
      : undefined,

    vendaParcelada: parcelado
      ? {
          valorEntrada: venda.valorEntrada || 0,
          formaPagamentoEntrada: venda.formaPagamento || "",
          dataEntrada: venda.dataVenda || "",
          numeroParcelas: venda.quantidadeParcelas || 0,
          valorParcela: venda.valorParcela || 0,
          periodicidade: "Mensal",
          dataPrimeiroVencimento: addMonthsISO(venda.dataVenda, 1),
          formaPagamentoParcelas: "Boleto Bancário",
          multaAtrasoPercentual: 2,
          jurosMoraMensalPercentual: 1,
          clausulaReservaDominio: true,
          parcelas,
        }
      : undefined,

    modalidadeAssinatura: "digital",

    // Campos "achatados" que o ContractForm lê de initialData para
    // inicializar os estados financeiros do formulário.
    valorEntrada: venda.valorEntrada || 0,
    numeroParcelas: venda.quantidadeParcelas || 0,
    valorParcela: venda.valorParcela || 0,
    formaPagamentoVista: formaVista.forma,
    detalhesPagamentoMesclado: formaVista.detalhes || "",
    formaPagamentoParcelas: "Boleto Bancário",
    clausulaReservaDominio: true,
  };

  return prefill;
}
