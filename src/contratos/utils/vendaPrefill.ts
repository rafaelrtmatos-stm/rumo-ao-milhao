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
import { limparCargoDoNome } from "../../lib/cadastroTexto";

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
      // Lista de lados equivalente aos 4 campos acima — o formulário abre
      // com ela e o usuário pode adicionar/remover lados antes de salvar.
      lados: [
        { rotulo: "Frente", medida: venda.medidaFrente || snapExtra?.medidaFrente || "" },
        { rotulo: "Lateral Direita", medida: venda.medidaLateralDir || snapExtra?.medidaLateralDir || "" },
        { rotulo: "Lateral Esquerda", medida: venda.medidaLateralEsq || snapExtra?.medidaLateralEsq || "" },
        { rotulo: "Fundos", medida: venda.medidaFundos || snapExtra?.medidaFundos || "" },
      ],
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

// Casamento de empreendimento por nome com a lista CADASTRADA
// (refino do Rafael, 21/12/2026): o nome colado no cadastro
// resolve o empreendimento pré-cadastrado correspondente —
// nunca fica como texto livre solto quando há casamento, e a
// prévia sinaliza quando NÃO há. A comparação é insensível a
// acento/caixa/pontuação ("VITORIA REGIA" casa com "Vitória
// Régia"; "Mararu Ville 1ª Etapa" NÃO casa com a 2ª Etapa,
// porque o token da etapa difere). Exportada pra prévia do
// modal mostrar o mesmo resultado do builder.
function normalizarNomeEmp(s: any): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ª/g, "a")
    .replace(/º/g, "o")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchEmpreendimentoPorNome(
  nome: any,
  developments: Empreendimento[] = []
): Empreendimento | null {
  const alvo = normalizarNomeEmp(nome);
  if (!alvo) return null;
  const comNorm = developments.map((d) => ({ d, n: normalizarNomeEmp(d.nome) }));
  // 1) igualdade normalizada
  const igual = comNorm.find((x) => x.n === alvo);
  if (igual) return igual.d;
  // 2) um contém o outro (regra do Cadastro por Conversa)
  const contem = comNorm.find((x) => x.n.includes(alvo) || alvo.includes(x.n));
  if (contem) return contem.d;
  // 3) todos os tokens relevantes de um estão no outro
  //    (tolera palavras extras como "loteamento"/"residencial")
  const tokens = (s: string) => s.split(" ").filter((t) => t.length >= 3 || /\d/.test(t));
  const tAlvo = tokens(alvo);
  if (tAlvo.length) {
    const porTokens = comNorm.find((x) => {
      const tDev = tokens(x.n);
      if (!tDev.length) return false;
      return (
        tAlvo.every((t) => tDev.includes(t)) || tDev.every((t) => tAlvo.includes(t))
      );
    });
    if (porTokens) return porTokens.d;
  }
  return null;
}

// ============================================================
// CONTRATO POR CADASTRO COLADO (21/12/2026) — contrato AVULSO,
// sem venda. Converte a saída do parseFicha (src/lib/
// cadastroTexto.ts — o MESMO parser do Cadastro por Conversa
// da Nova Venda, alimentado por texto colado, foto/Gemini ou
// áudio transcrito) em um ContractData pré-preenchido,
// reaproveitando buildContratoPrefillFromVenda com uma venda/
// cliente sintéticos que NUNCA são persistidos: nada de venda
// registrada, nada de lote marcado no mapa, nenhum contador
// tocado. O contrato só nasce se o usuário salvar no
// formulário, como em qualquer outro caminho.
// ============================================================
export function buildContratoPrefillFromCadastro(
  parsed: Record<string, any>,
  developments: Empreendimento[] = [],
  proprietarios: Proprietario[] = []
): ContractData {
  const hoje = new Date().toISOString().split("T")[0];

  // Empreendimento: mesmo casamento por nome do Cadastro por
  // Conversa (o nome cadastrado contém o nome colado, ou o
  // contrário). Sem casamento, o nome colado vai como texto e o
  // usuário confere no formulário.
  const dev = matchEmpreendimentoPorNome(parsed.empreendimento, developments);

  // Vendedor: nome SEM o cargo do sistema (limparCargoDoNome).
  // Se casar com um proprietário cadastrado, usa o nome exato
  // dele — assim o resolveVendedor do builder da venda
  // aproveita os dados completos do proprietário.
  const vendedorLimpo = limparCargoDoNome(String(parsed.vendedor || ""));
  let vendedorNome = vendedorLimpo;
  if (vendedorLimpo) {
    const alvo = vendedorLimpo.toLowerCase();
    const match =
      proprietarios.find((p) => (p.nome || "").trim().toLowerCase() === alvo) ||
      proprietarios.find((p) => {
        const pn = (p.nome || "").trim().toLowerCase();
        return !!pn && (pn.includes(alvo) || alvo.includes(pn));
      });
    if (match) vendedorNome = match.nome || vendedorLimpo;
  }

  const numeroParcelas = Number(parsed.numeroParcelas) || 0;
  const valorTotal = Number(parsed.valorTotal) || 0;
  const valorEntrada = Number(parsed.entrada) || 0;
  let valorParcela = Number(parsed.valorParcela) || 0;
  if (numeroParcelas > 0 && !valorParcela && valorTotal > valorEntrada) {
    valorParcela =
      Math.round(((valorTotal - valorEntrada) / numeroParcelas) * 100) / 100;
  }

  const cliente: Cliente = {
    id: "",
    nome: parsed.nome || "",
    cpf: parsed.cpf || "",
    rg: parsed.rg || "",
    estadoCivil: parsed.estadoCivil || "",
    profissao: parsed.profissao || "",
    dataNascimento: parsed.nascimento || "",
    endereco: parsed.endereco || "",
    numero: parsed.numero ? String(parsed.numero) : "",
    bairro: parsed.bairro || "",
    cidade: parsed.cidade || "",
    estado: parsed.estado || "",
    cep: parsed.cep || "",
    telefone1: parsed.telefone1 || "",
    telefone2: parsed.telefone2 || "",
    nacionalidade: parsed.nacionalidade || "Brasileira",
  };

  const venda: Venda = {
    id: "",
    clienteId: "",
    empreendimentoId: dev?.id || "",
    numeroLote: parsed.lote ? String(parsed.lote) : "",
    quadra: parsed.quadra ? String(parsed.quadra) : "",
    valorLote: valorTotal,
    valorEntrada,
    quantidadeParcelas: numeroParcelas,
    valorParcela,
    dataVencimento: "",
    dataVenda: hoje,
    vendedor: vendedorNome,
    status: "rascunho",
    clienteNome: parsed.nome || "",
    empreendimentoNome: dev?.nome || parsed.empreendimento || "",
  };

  const prefill = buildContratoPrefillFromVenda(
    venda,
    cliente,
    dev,
    proprietarios
  ) as ContractData & Record<string, any>;

  // Vendedor citado na ficha, mas sem proprietário casado:
  // garante pelo menos o nome (limpo) no formulário.
  if (vendedorLimpo && !prefill.vendedor?.nome) {
    prefill.vendedor = { ...emptyParty, nome: vendedorLimpo };
  }

  // O vencimento da ficha manda no 1º vencimento (o builder da
  // venda usaria venda + 1 mês): vale a data completa colada,
  // ou o DIA do mês na próxima ocorrência (mesma regra do
  // applyDataToState da Nova Venda).
  if (prefill.vendaParcelada && numeroParcelas > 0) {
    let primeiro: string | null = null;
    if (parsed.dataVencimento) {
      primeiro = String(parsed.dataVencimento);
    } else if (parsed.diaVencimento) {
      const dia = parseInt(String(parsed.diaVencimento).replace(/\D/g, ""), 10);
      if (dia >= 1 && dia <= 31) {
        const now = new Date();
        let year = now.getFullYear();
        let month = now.getMonth() + 1;
        if (dia <= now.getDate()) {
          month += 1;
          if (month > 12) { month = 1; year += 1; }
        }
        const ultimoDia = new Date(year, month, 0).getDate();
        primeiro = `${year}-${String(month).padStart(2, "0")}-${String(Math.min(dia, ultimoDia)).padStart(2, "0")}`;
      }
    }
    if (primeiro) {
      prefill.vendaParcelada.dataPrimeiroVencimento = primeiro;
      prefill.vendaParcelada.parcelas = Array.from(
        { length: numeroParcelas },
        (_, i) => ({
          numero: i + 1,
          valor: valorParcela,
          dataVencimento: addMonthsISO(primeiro as string, i),
        })
      );
    }
  }

  return prefill;
}
