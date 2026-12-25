// ============================================================
// EMPREENDIMENTOS ESPECIAIS DO CADASTRO (lacuna 1 do plugin
// de cadastro do Rafael, incorporada em 24/12/2026 — regras
// dele, BUSINESS_RULES §3 do plugin):
//
//   Mararu Ville (1ª e 2ª etapa) e Bela Vista do Mararu:
//   - entrada FIXA de R$ 600,00 POR LOTE (2 lotes = 1.200);
//   - valor total SEMPRE EM BRANCO — não é calculado, não é
//     derivado do plano e não é exigido de quem cadastra;
//   - planos SOMENTE 36, 120 ou 180 parcelas, com pergunta
//     obrigatória — nº fora do conjunto nunca é assumido.
//
// A regra é por NOME (a do plugin), com o mesmo casamento
// tolerante das tabelas de planos (getTabelaPlanosEmpreen-
// dimento): "mararu" + "ville" ou "bela vista" no nome
// normalizado. Nome parecido de OUTRO empreendimento não
// entra sem os dois marcadores. À vista fica FORA da regra:
// pagamento à vista é decisão dele na hora, não plano.
// ============================================================

import { normalizarNomeEmpreendimento } from "../../lib/cadastroTexto";

export const ENTRADA_ESPECIAL_POR_LOTE = 600;
export const PLANOS_ESPECIAIS: number[] = [36, 120, 180];

export function ehEmpreendimentoEspecial(nome?: string | null): boolean {
  const n = normalizarNomeEmpreendimento(nome || "");
  if (!n) return false;
  if (n.includes("bela vista")) return true;
  if (n.includes("mararu") && (n.includes("ville") || n.includes("vile"))) return true;
  return false;
}

// Quantos lotes a venda tem até agora: o principal (quando
// já citado) + extras da mesma quadra + os de outras
// quadras. Sem lote nenhum, 0 — a entrada especial só nasce
// quando existe lote pra contar.
export function contarLotesDoCadastro(d: Record<string, any>): number {
  let n = 0;
  if (String(d?.lote ?? "").trim()) n += 1;
  if (Array.isArray(d?.lotesExtras)) n += d.lotesExtras.length;
  if (Array.isArray(d?.gruposQuadras)) {
    for (const g of d.gruposQuadras) {
      if (Array.isArray(g?.lotes)) n += g.lotes.length;
    }
  }
  return n;
}

export interface ResultadoRegraEspecial {
  dados: Record<string, any>;
  /** Nota pronta pra mostrar na conversa — null quando a
   * regra não mudou nada nesta passada (ela é idempotente:
   * aplicada sobre dados já conformes, não gera nota). */
  nota: string | null;
}

const fmt600 = (v: number) =>
  new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(v || 0);

// Aplica a regra especial sobre o acumulado da conversa.
// NÃO especial (ou à vista): devolve os dados intactos.
export function aplicarRegraEspecial(
  d: Record<string, any>,
  nomeEmpreendimento?: string | null
): ResultadoRegraEspecial {
  if (!d || d.avista || !ehEmpreendimentoEspecial(nomeEmpreendimento)) {
    return { dados: d, nota: null };
  }
  const out = { ...d };
  const mudancas: string[] = [];

  // TOTAL EM BRANCO: some o total digitado E o derivado do
  // plano (com os marcadores da derivação) — nesse
  // empreendimento o total não mora na ficha.
  if (Number(out.valorTotal) > 0) {
    delete out.valorTotal;
    mudancas.push("o **valor total fica em branco** nesse empreendimento (é a regra dele)");
  }
  if (out.__planoCadastrado || out.__parcelaDoPlano) {
    delete out.__planoCadastrado;
    delete out.__parcelaDoPlano;
    // A parcela que veio DO PLANO (derivada do total) cai
    // junto; a parcela vinda da ficha fica (é dado dele).
    if (d.__parcelaDoPlano) delete out.valorParcela;
  }

  // PLANO FECHADO: nº fora de 36/120/180 não é assumido —
  // sai dos dados (a conversa pergunta de novo, com a lista).
  const n = Number(out.numeroParcelas) || 0;
  if (n > 0 && !PLANOS_ESPECIAIS.includes(n)) {
    delete out.numeroParcelas;
    mudancas.push(
      `o plano de ${n} parcelas não vale aqui — os planos são **36, 120 ou 180**; me diz qual deles`
    );
  }

  // ENTRADA FIXA POR LOTE: nº de lotes conhecido → a entrada
  // é 600 × lotes, substituindo a digitada/derivada.
  const lotes = contarLotesDoCadastro(out);
  if (lotes >= 1) {
    const esperada = ENTRADA_ESPECIAL_POR_LOTE * lotes;
    if (Number(out.entrada) !== esperada) {
      const tinha = Number(out.entrada) || 0;
      out.entrada = esperada;
      mudancas.push(
        tinha > 0
          ? `a entrada é **${fmt600(esperada)}** (R$ 600 por lote × ${lotes} ${lotes === 1 ? "lote" : "lotes"})`
          : `entrada de **${fmt600(esperada)}** anotada (R$ 600 por lote × ${lotes} ${lotes === 1 ? "lote" : "lotes"})`
      );
    }
  }

  return {
    dados: out,
    nota: mudancas.length
      ? `Pela regra do **${nomeEmpreendimento}**: ${mudancas.join("; ")}.`
      : null,
  };
}
