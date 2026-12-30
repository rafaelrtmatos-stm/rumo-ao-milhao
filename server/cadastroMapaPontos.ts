// ============================================================
// CADASTRO-MÃE — ACESSO COMPARTILHADO AOS mapaPontos (servidor).
//
// Rodada do mecanismo do Monitoramento (23/12/2026): a descida
// automática das marcações e a leitura de mapas no servidor
// precisam achar o MESMO empreendimento e a MESMA bolinha que o
// resto do sistema lê — sem cada módulo reinventar a busca.
//
// Regras que moram aqui:
//  · UMA LISTA SÓ manda na situação do lote: `data.mapaPontos`
//    (decisão do Rafael, 23/12/2026 22:58). O `lotesInfo` guarda
//    os campos extras da ficha (preço, cliente, data da venda) —
//    o status dele NÃO é autoridade em nenhum fluxo novo.
//  · O empreendimento é achado pelo nome NORMALIZADO igual ao
//    nome que a classificação gravou; se não houver o nome exato,
//    vale o registro "filho" ÚNICO (o nome dele começa com o nome
//    da marcação + espaço — o caso PAES DE CARVALHO → PAES DE
//    CARVALHO 2ª ETAPA, reconciliação de 23/12/2026). Ambíguo ou
//    ausente → null (quem chama NÃO aplica nada).
//  · Quadra/lote comparam sem zero à esquerda e sem caixa
//    ("06" = "6", "a" = "A") — o mesmo critério que o cliente e
//    o webhook já usavam (chaveLoteComparavel).
// ============================================================

import { normalizarTexto } from "../src/monitoramento/motor.js";

/** Linha da tabela empreendimentos (id + data são o que importa). */
export interface LinhaEmpreendimento {
  id: string;
  data: any;
}

/** Parte comparável de quadra/lote: número sem zero à esquerda,
 *  texto em maiúsculas. */
export function parteLoteComparavel(v: unknown): string {
  const t = String(v ?? "").trim().toUpperCase();
  return /^\d+$/.test(t) ? String(parseInt(t, 10)) : t;
}

/** Chave comparável "QUADRA|LOTE" de um par quadra/lote. */
export function chaveLoteComparavel(quadra: unknown, lote: unknown): string {
  return `${parteLoteComparavel(quadra)}|${parteLoteComparavel(lote)}`;
}

/**
 * Acha o registro do empreendimento pelo nome da classificação:
 * primeiro o nome exato (normalizado); sem ele, o "filho" único
 * (nome do registro começa com o nome buscado + espaço). Mais de
 * um filho, ou nenhum candidato → null (não aplicar nada).
 */
export function encontrarEmpreendimento(
  linhas: LinhaEmpreendimento[] | null | undefined,
  nome: string,
  /** Texto da mensagem: "1ª etapa" escrito nela manda. */
  texto = "",
  /** Lotes da mensagem: com duas etapas à venda, a quadra e o lote dizem
   *  qual é (30/12/2026: a 3ª do Paes entrou com a 2ª ainda aberta). */
  lotes: ReadonlyArray<{ quadra: unknown; lote: unknown }> = []
): LinhaEmpreendimento | null {
  const alvo = normalizarTexto(nome || "");
  if (!alvo || !Array.isArray(linhas)) return null;
  // ETAPAS (25/12/2026): "PAES DE CARVALHO" é o nome exato da 1ª etapa,
  // toda vendida, e quem marca não escreve a etapa. Etapa toda vendida
  // sai da disputa; sobrando uma, é ela; sobrando mais de uma, ninguém
  // (não dá pra saber).
  const etapas = linhas.filter((l) => {
    const n = normalizarTexto(l?.data?.nome || "");
    return n === alvo || (n.startsWith(`${alvo} `) && /ETAPA/.test(n.slice(alvo.length)));
  });
  if (etapas.length > 1) {
    if (/\b(1|I|PRIMEIRA)\s*[\u00AA\u00BA\u00B0A]?\s*ETAPA/.test(normalizarTexto(texto))) {
      return etapas.find((l) => normalizarTexto(l.data.nome) === alvo) || null;
    }
    const numero = (l: LinhaEmpreendimento) =>
      Number(normalizarTexto(l.data.nome).slice(alvo.length).match(/\d+/)?.[0] || 1);
    // "3ª etapa" escrito na mensagem: é ela, se existir no cadastro.
    const dita = normalizarTexto(texto).match(/\b([2-9])\s*[\u00AA\u00BA\u00B0A]?\s*ETAPA/);
    const escrita = dita && etapas.filter((l) => numero(l) === Number(dita[1]));
    if (escrita && escrita.length === 1) return escrita[0];
    // Etapa cujos lotes estão TODOS dentro de outra também sai: a 1ª do
    // Paes está inteira na 2ª. Só "toda vendida" não bastava: em
    // 26/12/2026 dois lotes da 1ª viraram reservado, a dúvida voltou e o
    // grupo parou de descer para o mapa.
    const lotesDe = (l: LinhaEmpreendimento) =>
      new Set<string>(
        (Array.isArray(l.data.mapaPontos) ? l.data.mapaPontos : []).map(
          (p: any) => `${normalizarTexto(p?.quadra)}-${normalizarTexto(p?.lote)}`
        )
      );
    const conjuntos = etapas.map((l) => ({ l, k: lotesDe(l) }));
    const completas = conjuntos
      .filter(({ l, k }) =>
        !conjuntos.some(
          (o) => o.l !== l && k.size > 0 && o.k.size > k.size && [...k].every((x) => o.k.has(x))
        )
      )
      .map(({ l }) => l);
    if (completas.length === 1 && completas[0].data.mapaPontos?.length) return completas[0];
    // Mais de uma etapa: a que tem os lotes da mensagem.
    if (lotes.length) {
      const chaves = [...new Set(lotes.map((x) => chaveLoteComparavel(x.quadra, x.lote)))];
      const tem = (l: LinhaEmpreendimento, k: string) =>
        (Array.isArray(l.data.mapaPontos) ? l.data.mapaPontos : []).some(
          (p: any) => chaveLoteComparavel(p?.quadra, p?.lote) === k
        );
      for (const ks of [chaves, chaves.slice(0, 1)]) {
        const donas = completas.filter((l) => ks.every((k) => tem(l, k)));
        if (donas.length === 1) return donas[0];
      }
    }
    const abertas = completas.filter((l) =>
      (Array.isArray(l.data.mapaPontos) ? l.data.mapaPontos : []).some(
        (p: any) => {
          const s = statusNormalizado(p?.status) || "disponivel";
          return s === "disponivel" || s === "reservado";
        }
      )
    );
    if (abertas.length === 1) return abertas[0];
    // Só etapas numeradas abertas (2ª e 3ª) e nada que diga qual: o nome
    // sem etapa continua sendo o da mais antiga, como o escritório usa no
    // PDF ("paes_de_carvalho_mapa_lotes" é a 2ª; a 3ª vem com o número).
    if (abertas.length > 1) {
      if (abertas.some((l) => normalizarTexto(l.data.nome) === alvo)) return null;
      const ordem = [...abertas].sort((a, b) => numero(a) - numero(b));
      return numero(ordem[0]) < numero(ordem[1]) ? ordem[0] : null;
    }
  }
  for (const l of linhas) {
    if (l?.data && normalizarTexto(l.data.nome || "") === alvo) return l;
  }
  const filhos = linhas.filter((l) => {
    if (!l?.data) return false;
    const n = normalizarTexto(l.data.nome || "");
    return n.startsWith(`${alvo} `);
  });
  return filhos.length === 1 ? filhos[0] : null;
}

/** A bolinha (referência viva dentro de data.mapaPontos) do lote. */
export function acharPonto(
  data: any,
  quadra: unknown,
  lote: unknown
): any | null {
  if (!data || !Array.isArray(data.mapaPontos)) return null;
  const alvo = chaveLoteComparavel(quadra, lote);
  return (
    data.mapaPontos.find(
      (p: any) => p && chaveLoteComparavel(p.quadra, p.lote) === alvo
    ) || null
  );
}

/** A entrada do lotesInfo do lote (campos extras da ficha). */
export function acharInfoLote(data: any, quadra: unknown, lote: unknown): any | null {
  if (!data || !data.lotesInfo || typeof data.lotesInfo !== "object") {
    return null;
  }
  const alvo = chaveLoteComparavel(quadra, lote);
  for (const [chave, valor] of Object.entries(data.lotesInfo)) {
    const corte = chave.indexOf("-");
    if (corte <= 0) continue;
    if (
      chaveLoteComparavel(chave.slice(0, corte), chave.slice(corte + 1)) ===
      alvo
    ) {
      return valor;
    }
  }
  return null;
}

/** Status de um status bruto, normalizado (minúsculo, sem espaços). */
export function statusNormalizado(status: unknown): string {
  return typeof status === "string" ? status.trim().toLowerCase() : "";
}

/**
 * Status AUTORITATIVO do lote: o da BOLINHA (mapaPontos). O
 * lotesInfo só entra quando NÃO existe bolinha pro lote (lote de
 * grade sem ponto desenhado) — e mesmo aí quem lê sabe que é
 * fallback, não autoridade compartilhada.
 */
export function statusDoLote(data: any, quadra: unknown, lote: unknown): string {
  const ponto = acharPonto(data, quadra, lote);
  if (ponto) return statusNormalizado(ponto.status) || "disponivel";
  const info = acharInfoLote(data, quadra, lote);
  return statusNormalizado(info?.status) || "";
}
