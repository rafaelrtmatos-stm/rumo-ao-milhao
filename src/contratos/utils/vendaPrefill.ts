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
import type {
  ContractData,
  PartyDetailedInfo,
  VehicleOrGoodsDetails,
} from "../types/contract";
import {
  limparCargoDoNome,
  sugerirEmpreendimentoPorNome,
  type SugestaoEmpreendimento,
  type ViaCasamentoEmpreendimento,
} from "../../lib/cadastroTexto";
import { derivarVarianteExclusividade } from "./civilStatus";
import {
  planoPorNumeroParcelas,
  planoPorValorParcela,
  resolverPlanosEmpreendimento,
  temPlanosMultiplosComTotaisDistintos,
} from "./planosEmpreendimento";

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

  // 1º vencimento (correção 22/12/2026 — auditoria item 7): a data
  // de vencimento DIGITADA na venda manda. Antes o builder ignorava
  // venda.dataVencimento e usava sempre venda + 1 mês (20/03/2027
  // digitado virava hoje+1 mês no contrato). Sem data digitada,
  // mantém a regra antiga (1ª parcela um mês após a venda).
  const vencimentoDigitado = /^\d{4}-\d{2}-\d{2}/.test(venda.dataVencimento || "")
    ? (venda.dataVencimento as string).split("T")[0]
    : "";
  const primeiroVencimento = vencimentoDigitado || addMonthsISO(venda.dataVenda, 1);

  // Parcelas geradas a partir do 1º vencimento (o digitado, quando
  // existe); o usuário confere/ajusta no formulário.
  const parcelas = parcelado
    ? Array.from({ length: venda.quantidadeParcelas }, (_, i) => ({
        numero: i + 1,
        valor: venda.valorParcela || 0,
        dataVencimento: addMonthsISO(primeiroVencimento, i),
      }))
    : undefined;

  // Forma da entrada: a palavra "Parcelado" (o TIPO da venda) não é
  // forma de pagamento — quando é só isso que a venda carrega, o
  // campo nasce VAZIO pro usuário preencher a forma real no
  // formulário (auditoria: o prefill unificado nascia com a forma
  // da entrada = "Parcelado").
  const formaEntradaBruta = (venda.formaPagamento || "").trim();
  const formaPagamentoEntrada =
    formaEntradaBruta && !/^parcelado$/i.test(formaEntradaBruta)
      ? formaEntradaBruta
      : "";

  const formaVista = mapFormaPagamentoVista(venda);

  const prefill: ContractData & Record<string, any> = {
    // id '' de propósito: o ContractForm gera um UUID novo e o
    // número de contrato novo. Nada é persistido até o usuário
    // salvar dentro do Contratos.
    id: "",
    // UNIFICAÇÃO (22/12/2026): o contrato nasce sabendo de qual
    // venda veio — ao salvar, o módulo avisa o Rumo, que grava
    // o outro lado do vínculo na venda (contratoId).
    vendaId: venda.id || undefined,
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
      empreendimentoId: dev?.id || venda.empreendimentoId || undefined,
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
          formaPagamentoEntrada,
          dataEntrada: venda.dataVenda || "",
          numeroParcelas: venda.quantidadeParcelas || 0,
          valorParcela: venda.valorParcela || 0,
          periodicidade: "Mensal",
          dataPrimeiroVencimento: primeiroVencimento,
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
// Números por extenso (e algarismos romanos) viram dígito na
// normalização — dos DOIS lados da comparação. Sem isso, o
// cadastro colado "5 irmãos" nunca casava com o empreendimento
// cadastrado "Cinco Irmãos" (achado no teste do Rafael em
// 21/12/2026 com o cadastro do Domingos). Vale também pra
// "Nove de Julho" × "9 de Julho" e "Tapajós I" × "Tapajós 1".
//
// O motor do casamento (normalização + níveis exato/contem/
// tokens + camada FUZZY com fonética pt-BR) mora em
// src/lib/cadastroTexto.ts — fonte ÚNICA, compartilhada com a
// Nova Venda por Conversa e com a busca de Empreendimentos.
// A camada fuzzy (pedido do Rafael, 21/12/2026: "deve ter uma
// margem de erro pra achar, tipo 'paes', 'pais'") NUNCA é
// silenciosa: a prévia mostra "Empreendimento identificado
// como: X" quando o casamento é por semelhança, e mostra os
// DOIS candidatos quando há empate (via "ambiguo") — aqui,
// matchEmpreendimentoPorNome devolve null no empate, pra
// ninguém decidir sozinho pelo usuário.
export type { ViaCasamentoEmpreendimento };
export type SugestaoEmpreendimentoDev = SugestaoEmpreendimento<Empreendimento>;

export function sugerirEmpreendimentoDetalhado(
  nome: any,
  developments: Empreendimento[] = []
): SugestaoEmpreendimentoDev {
  return sugerirEmpreendimentoPorNome(nome, developments);
}

export function matchEmpreendimentoPorNome(
  nome: any,
  developments: Empreendimento[] = []
): Empreendimento | null {
  return sugerirEmpreendimentoPorNome(nome, developments).match;
}

// Divergência de parcelas da ficha (teste do Rafael, 21/12/2026,
// cadastro do Domingos): a ficha pode trazer a parcela arredondada
// — ex.: total 15.000, entrada 9.500, "18x305,60" soma 5.500,80,
// mas total − entrada = 5.500,00 (diferença de R$ 0,80). A regra
// do Rafael é: total = entrada + soma das parcelas, com a ÚLTIMA
// parcela absorvendo a diferença. Nada é sobrescrito em silêncio:
// o builder ajusta só a última parcela da lista e a PRÉVIA do
// modal mostra a divergência com os números pra ele decidir.
export interface DivergenciaParcelas {
  numeroParcelas: number;
  valorParcela: number;
  valorEntrada: number;
  valorTotal: number;
  /** entrada + nº × parcela da ficha (o que a ficha soma). */
  somaFicha: number;
  /** somaFicha − valorTotal (positivo = ficha soma a mais). */
  diferenca: number;
  /** Última parcela pela regra: restante − (nº−1) × parcela. */
  ultimaParcelaAjustada: number;
}

export function analisarDivergenciaParcelas(
  parsed: Record<string, any>
): DivergenciaParcelas | null {
  const numeroParcelas = Number(parsed?.numeroParcelas) || 0;
  const valorParcela = Number(parsed?.valorParcela) || 0;
  const valorTotal = Number(parsed?.valorTotal) || 0;
  const valorEntrada = Number(parsed?.entrada) || 0;
  if (numeroParcelas <= 0 || valorParcela <= 0 || valorTotal <= 0) return null;
  const restanteCents = Math.round((valorTotal - valorEntrada) * 100);
  if (restanteCents <= 0) return null;
  const somaCents = Math.round(numeroParcelas * valorParcela * 100);
  const diferencaCents = somaCents - restanteCents;
  if (Math.abs(diferencaCents) < 1) return null; // fecha no centavo
  const ultimaCents =
    restanteCents - Math.round((numeroParcelas - 1) * valorParcela * 100);
  if (ultimaCents <= 0) return null;
  return {
    numeroParcelas,
    valorParcela,
    valorEntrada,
    valorTotal,
    somaFicha: valorEntrada + somaCents / 100,
    diferenca: diferencaCents / 100,
    ultimaParcelaAjustada: ultimaCents / 100,
  };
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

  let numeroParcelas = Number(parsed.numeroParcelas) || 0;
  // REAJUSTE PELO PLANO (22/12/2026): mesmo gargalo do Cadastro
  // por Conversa — empreendimento com vários planos cadastrados
  // de totais diferentes NÃO exige valor total na ficha: o nº de
  // parcelas identifica o plano e o total/parcela vêm dele.
  // Dispara pelo formato dos dados, nunca por nome.
  // SEGUNDA VIA (refino 22/12/2026 13:43): sem o nº, o VALOR da
  // parcela também identifica o plano (tolerância de centavos);
  // valor ambíguo (em 2+ planos) NÃO chuta — o formulário abre
  // sem nº/total pra conferência manual.
  let valorTotal = Number(parsed.valorTotal) || 0;
  const valorEntrada = Number(parsed.entrada) || 0;
  let valorParcela = Number(parsed.valorParcela) || 0;
  if (dev && !(valorTotal > 0) && (numeroParcelas > 0 || valorParcela > 0)) {
    const planos = resolverPlanosEmpreendimento(dev);
    if (temPlanosMultiplosComTotaisDistintos(planos)) {
      let plano = numeroParcelas > 0 ? planoPorNumeroParcelas(planos, numeroParcelas) : null;
      if (!plano && numeroParcelas <= 0 && valorParcela > 0) {
        const porValor = planoPorValorParcela(planos, valorParcela);
        if (porValor.plano) {
          plano = porValor.plano;
          numeroParcelas = plano.parcelas;
        }
      }
      if (plano) {
        valorTotal = plano.total;
        if (!(valorParcela > 0) && plano.valorParcela > 0) {
          valorParcela = plano.valorParcela;
        }
      }
    }
  }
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

  // Divergência da ficha (parcela arredondada): a ÚLTIMA parcela
  // da lista absorve a diferença pra soma fechar no valor total
  // (regra do Rafael: total = entrada + soma das parcelas). O
  // valorParcela "cheio" da ficha NÃO muda — e a prévia do modal
  // avisa da divergência com os números (analisarDivergenciaParcelas).
  const divergencia = analisarDivergenciaParcelas(parsed);
  if (divergencia && prefill.vendaParcelada?.parcelas?.length) {
    const lista = prefill.vendaParcelada.parcelas;
    lista[lista.length - 1] = {
      ...lista[lista.length - 1],
      valor: divergencia.ultimaParcelaAjustada,
    };
  }

  return prefill;
}

// ============================================================
// UNIFICAÇÃO VENDA × CONTRATO (Etapas 2 e 4 — desenho aprovado
// pelo Rafael em 21/12/2026): o MESMO cartão da Nova Venda, no
// modo "contrato", monta o prefill do módulo de Contratos a
// partir dos dados digitados — SEM registrar venda nenhuma e
// SEM tocar no status do lote (o lote fica 100% livre; o único
// rastro é a linha "Contrato gerado" no histórico do lote,
// gravada pelo App quando o contrato é salvo no módulo).
//
// Tipos do seletor da etapa Negociação e Pagamento:
//   terreno_vista / terreno_parcelado → venda_vista/parcelada (imovel)
//   objeto_vista / objeto_parcelado   → venda_vista/parcelada (outros_bens)
//   exclusividade                     → exclusividade (papéis INVERTIDOS:
//                                       Cartão 1 = Contratante/proprietário,
//                                       Outra parte = Contratado/corretor)
//   locacao                           → locacao (Cartão 1 = Locatário,
//                                       Outra parte = Locador)
//
// Terreno e Objeto reaproveitam buildContratoPrefillFromVenda
// com venda/cliente SINTÉTICOS nunca persistidos (mesmo
// precedente do Cadastro Colado). Exclusividade e Locação são
// montados aqui, nos moldes que o ContractForm lê de
// initialData (sub-objetos exclusividade/locacao + campos
// achatados). NADA é salvo por esta função — o contrato só
// nasce quando o usuário confere e salva dentro do Contratos.
// ============================================================

export type TipoUnificadoContrato =
  | "terreno_vista"
  | "terreno_parcelado"
  | "objeto_vista"
  | "objeto_parcelado"
  | "exclusividade"
  | "locacao";

export interface OrigemLoteContrato {
  empreendimentoId: string;
  quadra: string;
  numeroLote: string;
}

export interface ExclusividadeUnificadoInput {
  finalidade: "venda" | "locacao" | "ambos";
  prazoValor: number;
  unidadePrazo: "dias" | "meses";
  percentualComissao: number;
  condicoesPagamento: string;
  valorLocacaoSugerido: number;
  comissaoLocacao: number;
}

export interface LocacaoUnificadoInput {
  tipoImovel: "casa" | "apartamento" | "galpao" | "sala_comercial" | "predio" | "terreno" | "outro";
  finalidade: "residencial" | "comercial" | "industrial_galpao" | "temporada";
  valorAluguel: number;
  diaVencimento: number;
  formaPagamento: string;
  prazoMeses: number;
  dataInicio: string;
  garantiaTipo: "caucao" | "fiador" | "seguro_fianca" | "sem_garantia";
  numeroMesesCaucao: number;
  indiceReajuste: string;
}

export interface UnificadoInput {
  tipo: TipoUnificadoContrato;
  /** Cliente sintético montado do Cartão 1 — NUNCA persistido. */
  cliente: Cliente;
  /** 2º comprador (só compra e venda terreno/objeto), se houver. */
  comprador2?: Record<string, any> | null;
  dev?: Empreendimento | null;
  proprietarios?: Proprietario[];
  /** Nome da "outra parte" (vendedor / locador / contratado). */
  outraParteNome: string;
  /**
   * Parte SALVA escolhida no seletor de vendedores do cartão
   * (correção 22/12/2026 — item 1): quando presente, os dados
   * completos dela preenchem a "outra parte" do contrato
   * (vendedor no terreno/objeto e na locação; contratado na
   * exclusividade), em vez de só o nome casado com proprietário.
   */
  outraParteSalva?: PartyDetailedInfo | null;
  /**
   * Lista de lados do terreno editada no cartão em modo contrato
   * (correção 22/12/2026 — item 2): a MESMA lista editável do
   * ContractForm (adicionar/remover/renomear/editar medida —
   * terreno triangular é só a lista com 3 lados). Quando
   * presente, substitui os 4 lados derivados das medidas e
   * sincroniza os campos legados de metragem.
   */
  lados?: { rotulo: string; medida: string }[];
  foroCidade?: string;
  foroUf?: string;
  quadra?: string;
  numeroLote?: string;
  rua?: string;
  // Financeiro terreno/objeto (espelha o saleData do cartão)
  valorTotal: number;
  valorEntrada: number;
  quantidadeParcelas: number;
  valorParcela: number;
  dataVencimento: string;
  modoAvista?: string;
  descricaoAvista?: string;
  medidaFrente?: string;
  medidaFundos?: string;
  medidaLateralDir?: string;
  medidaLateralEsq?: string;
  areaTotal?: string;
  // Objeto
  bem?: VehicleOrGoodsDetails | null;
  // Exclusividade / Locação: imóvel avulso (fora de empreendimento)
  imovelAvulso?: {
    endereco: string;
    cidade: string;
    uf: string;
    areaTotalM2: number;
  } | null;
  exclusividade?: ExclusividadeUnificadoInput | null;
  locacao?: LocacaoUnificadoInput | null;
}

/** Deriva os 4 campos legados de metragem da lista de lados —
 *  mesma regra do ContractForm (legadoDosLados): casa pelo rótulo
 *  normalizado (Frente / Lateral Direita / Lateral Esquerda /
 *  Fundos|Fundo); lados com outro nome vivem só na lista. */
function legadoDosLadosUnificado(lados: { rotulo: string; medida: string }[]) {
  const norm = (s: string) => (s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const legado = {
    metragemFrente: "",
    metragemLateralDireita: "",
    metragemLateralEsquerda: "",
    metragemFundos: "",
  };
  for (const lado of lados) {
    const r = norm(lado.rotulo);
    if (r === "frente" && !legado.metragemFrente) legado.metragemFrente = lado.medida;
    else if (r === "lateral direita" && !legado.metragemLateralDireita) legado.metragemLateralDireita = lado.medida;
    else if (r === "lateral esquerda" && !legado.metragemLateralEsquerda) legado.metragemLateralEsquerda = lado.medida;
    else if ((r === "fundos" || r === "fundo") && !legado.metragemFundos) legado.metragemFundos = lado.medida;
  }
  return legado;
}

/** Resolve uma parte pelo NOME contra os proprietários cadastrados
 *  (mesma regra do resolveVendedor: casa por nome; sem casamento,
 *  devolve só o nome — nunca inventa dado). */
function resolvePartePorNome(
  nome: string,
  proprietarios: Proprietario[]
): PartyDetailedInfo {
  const alvo = (nome || "").trim().toLowerCase();
  if (alvo) {
    const match = proprietarios.find(
      (p) => (p.nome || "").trim().toLowerCase() === alvo
    );
    if (match) return partyFromProprietario(match);
  }
  return { ...emptyParty, nome: (nome || "").trim() };
}

function aplicarForo(
  prefill: ContractData & Record<string, any>,
  foroCidade?: string,
  foroUf?: string
) {
  const cidade = (foroCidade || "").trim();
  const uf = (foroUf || "").trim().toUpperCase();
  if (cidade) {
    prefill.cidadeForo = cidade;
    prefill.cidadeAssinatura = cidade;
  }
  if (uf) {
    prefill.ufForo = uf;
    prefill.ufAssinatura = uf;
  }
}

export function buildContratoPrefillUnificado(
  input: UnificadoInput
): ContractData {
  const proprietarios = input.proprietarios || [];
  const hojeISO = new Date().toISOString();
  const hoje = hojeISO.split("T")[0];
  const dev = input.dev || undefined;

  // ── Terreno / Objeto: delega ao builder da venda com uma
  // venda sintética (nunca salva). O tipo (vista × parcelado)
  // sai da quantidade de parcelas, como no builder original.
  if (
    input.tipo === "terreno_vista" ||
    input.tipo === "terreno_parcelado" ||
    input.tipo === "objeto_vista" ||
    input.tipo === "objeto_parcelado"
  ) {
    const parcelado = input.tipo.endsWith("parcelado");
    const objeto = input.tipo.startsWith("objeto");
    const vendaSintetica = {
      id: "",
      clienteId: input.cliente.id || "",
      clienteNome: input.cliente.nome || "",
      empreendimentoId: objeto ? "" : dev?.id || "",
      empreendimentoNome: objeto ? "" : dev?.nome || "",
      quadra: objeto ? "" : input.quadra || "",
      numeroLote: objeto ? "" : input.numeroLote || "",
      rua: input.rua || "",
      valorLote: input.valorTotal || 0,
      valorEntrada: parcelado ? input.valorEntrada || 0 : 0,
      quantidadeParcelas: parcelado ? input.quantidadeParcelas || 0 : 0,
      valorParcela: parcelado ? input.valorParcela || 0 : 0,
      dataVencimento: parcelado ? input.dataVencimento || "" : "",
      dataVenda: hojeISO,
      vendedor: input.outraParteNome || "",
      vendedorId: "",
      corretores: input.outraParteNome ? [input.outraParteNome] : [],
      status: "pendente",
      numeroContrato: "",
      formaPagamento: parcelado ? "Parcelado" : input.modoAvista || "",
      modoAvista: input.modoAvista || "",
      descricaoAvista: input.descricaoAvista || "",
      medidaFrente: input.medidaFrente || "",
      medidaFundos: input.medidaFundos || "",
      medidaLateralDir: input.medidaLateralDir || "",
      medidaLateralEsq: input.medidaLateralEsq || "",
      areaTotal: input.areaTotal || "",
      comprador2: input.comprador2 || undefined,
    } as unknown as Venda;

    const prefill = buildContratoPrefillFromVenda(
      vendaSintetica,
      input.cliente,
      objeto ? undefined : dev,
      proprietarios
    ) as ContractData & Record<string, any>;

    // Outra parte digitada sem proprietário casado: garante o nome.
    if ((input.outraParteNome || "").trim() && !prefill.vendedor?.nome) {
      prefill.vendedor = {
        ...emptyParty,
        nome: (input.outraParteNome || "").trim(),
      };
    }

    // Vendedor escolhido no SELETOR de partes salvas (item 1):
    // os dados completos da parte escolhida mandam no vendedor
    // do contrato — acima do casamento por nome e do logado.
    if (input.outraParteSalva?.nome) {
      prefill.vendedor = { ...input.outraParteSalva };
    }

    // Lados do terreno editados no cartão (item 2): a lista
    // editável substitui os 4 lados derivados das medidas e os
    // campos legados são sincronizados a partir dela.
    if (!objeto && input.lados && input.lados.length > 0 && prefill.imovel) {
      const ladosLimpos = input.lados
        .map((l) => ({ rotulo: (l.rotulo || "").trim(), medida: (l.medida || "").trim() }))
        .filter((l) => l.rotulo || l.medida);
      if (ladosLimpos.length > 0) {
        const legado = legadoDosLadosUnificado(ladosLimpos);
        prefill.imovel = {
          ...prefill.imovel,
          lados: ladosLimpos,
          metragemFrente: legado.metragemFrente,
          metragemLateralDireita: legado.metragemLateralDireita,
          metragemLateralEsquerda: legado.metragemLateralEsquerda,
          metragemFundos: legado.metragemFundos,
        };
      }
    }

    if (objeto && input.bem) {
      prefill.subcategoria = "outros_bens";
      prefill.bemOutros = { ...input.bem };
      prefill.imovel = undefined;
      const rotuloBem =
        input.bem.descricao ||
        [input.bem.marca, input.bem.modelo].filter(Boolean).join(" ") ||
        input.bem.tipoBem ||
        "Bem";
      prefill.titulo = `Contrato de Compra e Venda - ${rotuloBem}`;
    }

    aplicarForo(prefill, input.foroCidade, input.foroUf);
    return prefill;
  }

  const cidadeBase =
    (input.foroCidade || "").trim() ||
    dev?.cidade ||
    input.imovelAvulso?.cidade ||
    input.cliente.cidade ||
    "Santarém";
  const ufBase =
    (input.foroUf || "").trim().toUpperCase() ||
    dev?.estado ||
    input.imovelAvulso?.uf ||
    input.cliente.estado ||
    "PA";

  const imovelBase = {
    nomeEmpreendimento: dev?.nome || "",
    localizacaoImovel:
      input.imovelAvulso?.endereco || dev?.endereco || dev?.comunidade || "",
    cidadeImovel: input.imovelAvulso?.cidade || dev?.cidade || cidadeBase,
    ufImovel: input.imovelAvulso?.uf || dev?.estado || ufBase,
    numeroLote: input.numeroLote || "",
    numeroQuadra: input.quadra || "",
    enderecoLote: input.imovelAvulso?.endereco || "",
    metragemFrente: "",
    metragemLateralDireita: "",
    metragemLateralEsquerda: "",
    metragemFundos: "",
    lados: [
      { rotulo: "Frente", medida: "" },
      { rotulo: "Lateral Direita", medida: "" },
      { rotulo: "Lateral Esquerda", medida: "" },
      { rotulo: "Fundos", medida: "" },
    ],
    areaTotalM2: input.imovelAvulso?.areaTotalM2
      ? String(input.imovelAvulso.areaTotalM2)
      : "",
  };

  // ── Exclusividade: Cartão 1 = CONTRATANTE (proprietário);
  // Outra parte = CONTRATADO (corretor). No módulo, vendedor =
  // contratante e comprador = contratado (papéis invertidos).
  if (input.tipo === "exclusividade") {
    const ex = input.exclusividade;
    const finalidade = ex?.finalidade || "venda";
    const prazo = ex?.prazoValor || 0;
    const unidade = ex?.unidadePrazo || "meses";
    const pct = ex?.percentualComissao || 0;
    const contratante = partyFromCliente(input.cliente);
    const contratado = input.outraParteSalva?.nome
      ? { ...input.outraParteSalva }
      : resolvePartePorNome(input.outraParteNome, proprietarios);
    const tituloExcl =
      finalidade === "locacao"
        ? "Contrato de Exclusividade para Locação de Imóvel"
        : finalidade === "ambos"
          ? "Contrato de Exclusividade para Venda e Locação de Imóvel"
          : "Contrato de Prestação de Serviços de Corretagem com Exclusividade";
    const prefill: ContractData & Record<string, any> = {
      id: "",
      tipo: "exclusividade",
      subcategoria: "imovel",
      titulo: tituloExcl,
      numeroContrato: "",
      dataCriacao: hojeISO,
      status: "rascunho",
      assinaturas: [],
      cidadeForo: cidadeBase,
      ufForo: ufBase,
      cidadeAssinatura: cidadeBase,
      ufAssinatura: ufBase,
      vendedor: contratante,
      comprador: contratado,
      // Variante com/sem cônjuge (correção 22/12/2026 — item 6):
      // derivada do estado civil do CONTRATANTE. Antes o campo
      // nunca era preenchido e toda exclusividade saía no padrão
      // 'sem_conjuge', mesmo com contratante casado.
      varianteExclusividade: derivarVarianteExclusividade(contratante.estadoCivil),
      imovel: imovelBase,
      valorTotal: input.valorTotal || 0,
      exclusividade: {
        tipoExclusividade:
          finalidade === "locacao"
            ? "Locação de Imóvel"
            : finalidade === "ambos"
              ? "Venda e Locação"
              : "Venda de Imóvel",
        finalidade,
        dataInicio: hoje,
        dataTermino: addMonthsISO(
          hoje,
          unidade === "meses" ? prazo : 0
        ),
        prazoMesesOuDias: prazo,
        unidadePrazo: unidade,
        percentualComissao: finalidade !== "locacao" ? pct : 0,
        valorComissaoEstimado:
          finalidade !== "locacao"
            ? Math.round(((input.valorTotal || 0) * pct) / 100 * 100) / 100
            : 0,
        valorLocacaoSugerido:
          finalidade !== "venda" ? ex?.valorLocacaoSugerido || 0 : undefined,
        comissaoLocacao:
          finalidade !== "venda" && ex?.comissaoLocacao
            ? String(ex.comissaoLocacao)
            : undefined,
        multaRescisaoOuQuebra: 10,
        renovacaoAutomatica: false,
        autorizaDivulgacaoPlacasRedes: true,
        autorizaProspeccaoClientes: true,
        condicoesPagamento:
          finalidade !== "locacao"
            ? ex?.condicoesPagamento || "À vista ou parcelado"
            : "Locação mensal",
      },
      modalidadeAssinatura: "digital",
      // Achatados que o ContractForm lê pra inicializar os estados
      percentualComissao: finalidade !== "locacao" ? pct : 0,
      prazoMesesOuDias: prazo,
      unidadePrazo: unidade,
      dataInicioExcl: hoje,
    };
    return prefill;
  }

  // ── Locação (aluguel): Cartão 1 = LOCATÁRIO (comprador no
  // módulo); Outra parte = LOCADOR (vendedor no módulo).
  const loc = input.locacao;
  const valorAluguel = loc?.valorAluguel || 0;
  const prazoMeses = loc?.prazoMeses || 12;
  const dataInicio = loc?.dataInicio || hoje;
  const locatario = partyFromCliente(input.cliente);
  const locador = input.outraParteSalva?.nome
    ? { ...input.outraParteSalva }
    : resolvePartePorNome(input.outraParteNome, proprietarios);
  const prefillLoc: ContractData & Record<string, any> = {
    id: "",
    tipo: "locacao",
    subcategoria: "imovel",
    titulo: "Contrato de Locação de Imóvel",
    numeroContrato: "",
    dataCriacao: hojeISO,
    status: "rascunho",
    assinaturas: [],
    cidadeForo: cidadeBase,
    ufForo: ufBase,
    cidadeAssinatura: cidadeBase,
    ufAssinatura: ufBase,
    vendedor: locador,
    comprador: locatario,
    imovel: imovelBase,
    valorTotal: valorAluguel,
    locacao: {
      tipoImovel: loc?.tipoImovel || "casa",
      finalidadeLocacao: loc?.finalidade || "residencial",
      valorAluguel,
      diaVencimento: loc?.diaVencimento || 10,
      formaPagamento: loc?.formaPagamento || "PIX",
      indiceReajuste: loc?.indiceReajuste || "IGP-M",
      periodicidadeReajuste: "Anual",
      prazoMeses,
      dataInicio,
      dataTermino: addMonthsISO(dataInicio, prazoMeses),
      garantiaTipo: loc?.garantiaTipo || "caucao",
      valorCaucao:
        (loc?.garantiaTipo || "caucao") === "caucao"
          ? valorAluguel * (loc?.numeroMesesCaucao || 1)
          : undefined,
      numeroMesesCaucao:
        (loc?.garantiaTipo || "caucao") === "caucao"
          ? loc?.numeroMesesCaucao || 1
          : undefined,
      multaAtrasoPercentual: 10,
      jurosMoraMensalPercentual: 1,
      multaRescisao:
        "Equivalente a 3 (três) meses de aluguel, proporcional ao tempo restante do contrato.",
      despesasLocatario:
        "Água, energia elétrica, condomínio (se houver), IPTU proporcional e manutenção ordinária do imóvel.",
      vistoriaInicialRealizada: true,
      autorizaSublocacao: false,
    },
    modalidadeAssinatura: "digital",
  };
  return prefillLoc;
}
