// ============================================================
// ETIQUETA NOVA da aba WhatsApp (rodada Monitoramento completo,
// 23/12/2026) — funções puras da seleção de lotes da etiqueta:
//
// - DIGITAÇÃO com gramática: vírgula = lista ("5, 6, 7"),
//   tracinho = sequência ("1-10"), misturado vale ("1-5, 8, 12").
//   A quadra aceita a mesma gramática ("2, 3" = as duas quadras).
// - A seleção final é o PRODUTO CRUZADO quadras × lotes.
// - A PRÉVIA resume a seleção antes de enviar ("Você está
//   marcando: Quadras 2 e 3 · Lotes 1 ao 10 = 20 lotes").
//
// Nada aqui fala com rede nem com tela — é a parte testável
// (etiqueta.test.ts).
// ============================================================

export interface ItemEtiqueta {
  quadra: string;
  lote: string;
}

const LIMITE_EXPANSAO = 500;

function ehNumero(s: string): boolean {
  return /^\d+$/.test(s);
}

/**
 * Expande uma lista digitada: "1-5, 8, 12" → ["1","2","3","4","5","8","12"].
 * Tokens não numéricos (quadra "A", "B"...) passam como item único.
 * Sem duplicados, na ordem digitada. Sequência invertida ("10-5")
 * expande do menor pro maior. Teto de segurança por lista.
 */
export function expandirLista(texto: string): string[] {
  const saida: string[] = [];
  const vistos = new Set<string>();
  const push = (v: string) => {
    if (!v || vistos.has(v) || saida.length >= LIMITE_EXPANSAO) return;
    vistos.add(v);
    saida.push(v);
  };
  for (const parteBruta of String(texto || "").split(/[,;]/)) {
    const parte = parteBruta.trim();
    if (!parte) continue;
    const faixa = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(parte);
    if (faixa) {
      let a = parseInt(faixa[1], 10);
      let b = parseInt(faixa[2], 10);
      if (a > b) [a, b] = [b, a];
      // Sequência grande demais é quase certamente erro de
      // digitação — recusa a faixa inteira em vez de marcar
      // centenas de lotes sem querer.
      if (b - a > 200) continue;
      for (let n = a; n <= b && saida.length < LIMITE_EXPANSAO; n++) {
        push(String(n));
      }
    } else if (/^(?:\d+|[\p{L}]{1,2}\d{0,3})$/u.test(parte)) {
      // Item único válido: número ("12") ou rótulo curto de
      // quadra ("A", "B", "Q2"). Palavra solta ("abc") não entra.
      // Normaliza número com zero à esquerda ("06" → "6"), como o
      // resto do sistema compara lotes.
      push(ehNumero(parte) ? String(parseInt(parte, 10)) : parte.toUpperCase());
    }
  }
  return saida;
}

/** Produto cruzado quadras × lotes, sem duplicados. */
export function expandirSelecao(
  quadras: string[],
  lotes: string[]
): ItemEtiqueta[] {
  const saida: ItemEtiqueta[] = [];
  const vistos = new Set<string>();
  for (const quadra of quadras) {
    for (const lote of lotes) {
      const chave = `${quadra}|${lote}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      saida.push({ quadra, lote });
    }
  }
  return saida;
}

export function chaveItemEtiqueta(item: ItemEtiqueta): string {
  return `${item.quadra}|${item.lote}`;
}

/** Junta itens novos numa seleção existente, sem duplicar. */
export function mesclarItens(
  atual: ItemEtiqueta[],
  novos: ItemEtiqueta[]
): ItemEtiqueta[] {
  const saida = [...atual];
  const vistos = new Set(atual.map(chaveItemEtiqueta));
  for (const item of novos) {
    const chave = chaveItemEtiqueta(item);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(item);
  }
  return saida;
}

/**
 * Resume uma lista de valores pro texto da prévia:
 * - 1 valor: "5"
 * - 2 valores: "2 e 3"
 * - faixa numérica contínua (3+): "1 ao 10"
 * - demais casos: "1, 4, 9" (com teto de exibição)
 */
export function resumirValores(valores: string[]): string {
  if (valores.length === 0) return "";
  if (valores.length === 1) return valores[0];
  if (valores.length === 2) return `${valores[0]} e ${valores[1]}`;
  if (valores.every(ehNumero)) {
    const nums = valores.map((v) => parseInt(v, 10)).sort((a, b) => a - b);
    const continua = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
    if (continua) return `${nums[0]} ao ${nums[nums.length - 1]}`;
  }
  if (valores.length <= 5) return valores.join(", ");
  return `${valores.slice(0, 5).join(", ")}…`;
}

/**
 * A frase da PRÉVIA obrigatória antes de enviar:
 * "Você está marcando: Quadras 2 e 3 · Lotes 1 ao 10 = 20 lotes"
 */
export function rotuloPrevia(itens: ItemEtiqueta[]): string {
  if (itens.length === 0) return "";
  const quadras = [...new Set(itens.map((i) => i.quadra))];
  const lotes = [...new Set(itens.map((i) => i.lote))];
  // Quando a seleção é o produto cruzado completo, dá pra resumir
  // por quadras × lotes; senão, resume pelo total e pelas quadras.
  const cruzadoCompleto = quadras.length * lotes.length === itens.length;
  const parteQuadra =
    quadras.length === 1
      ? `Quadra ${quadras[0]}`
      : `Quadras ${resumirValores(quadras)}`;
  const total =
    itens.length === 1 ? "= 1 lote" : `= ${itens.length} lotes`;
  if (cruzadoCompleto) {
    const parteLote =
      lotes.length === 1 ? `Lote ${lotes[0]}` : `Lotes ${resumirValores(lotes)}`;
    return `Você está marcando: ${parteQuadra} · ${parteLote} ${total}`;
  }
  return `Você está marcando: ${parteQuadra} · ${total}`;
}
