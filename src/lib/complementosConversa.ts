// ============================================================
// AJUSTES DA CONVERSA DE CADASTRO (pedido do Rafael, 25/12/2026,
// prints das 23:28): valor sozinho junto das parcelas é a entrada,
// "30 mil" é dinheiro, o total sai da conta (e é conferido), linha
// não entendida é dita, e quadra que não existe no mapa é avisada.
// Só regras puras aqui — a tela fica na conversa.
// ============================================================
import type { OpcaoConversa } from './numerosConversa';

const RE_DINHEIRO = '(?:\\d{1,3}(?:\\.\\d{3})+|\\d{1,7})(?:,\\d{1,2})?';
const numero = (s: string) => parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0;
export const emReais = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const round2 = (v: number) => Math.round(v * 100) / 100;

const simples = (v: any) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "30 mil" → "30.000,00"; "30 mil e 500" → "30.500,00"; "100×300" → "100x300". */
export function prepararTexto(texto: string): string {
  return String(texto || '')
    .replace(/(\d)\s*×\s*(?=\d)/g, '$1x')
    .replace(
      /(?<![\d.,])(\d{1,4}(?:[.,]\d{1,2})?)\s*mil\b(?:\s+e\s+(\d{1,3})\b(?!\s*[x\d.,]))?/gi,
      (_, base, resto) =>
        (parseFloat(base.replace(',', '.')) * 1000 + (Number(resto) || 0)).toLocaleString('pt-BR', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }),
    );
}

/** "500 / 100x300", "500,00 100x300,00", "entrada solta" ao lado do plano. */
export function entradaJuntoDoPlano(texto: string): number | null {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const soValor = new RegExp(`^(?:R\\$\\s*)?(${RE_DINHEIRO})$`, 'i');
  for (let i = 0; i < linhas.length; i++) {
    const m = linhas[i].match(/(\d+)\s*[xX]\s*(?:de\s*)?(?:R\$\s*)?([\d.,]+)/);
    if (!m || m.index === undefined) continue;
    const antes = linhas[i].slice(0, m.index).replace(/(?:\s*(?:\+|,|;|\be\b|\bmais\b))?\s*$/i, '').trim();
    const financiado = parseInt(m[1], 10) * numero(m[2]);
    const candidatos = antes ? [antes] : [linhas[i - 1], linhas[i + 1]];
    for (const c of candidatos) {
      const v = c?.replace(/[,;.]+$/, '').match(soValor);
      if (!v) continue;
      // Número logo depois de CEP ou rua é o nº da casa, não dinheiro.
      const anterior = antes ? '' : linhas[i - 2] || '';
      if (c === linhas[i - 1] && /^\d{1,4}$/.test(c) && /^\d{2}\.?\d{3}-?\d{3}$|^(?:av|rua|tv|trav|al|rod)/i.test(anterior)) continue;
      const valor = numero(v[1]);
      if (valor > 0 && valor < financiado) return valor;
    }
  }
  return null;
}

/** Linha "Joana darc, 536, Maracanã" (sem "Av"/"Rua"). */
export function enderecoCompletoDaLinha(linha: string): { endereco: string; numero: string; bairro: string } | null {
  const m = linha.trim().match(/^([A-Za-zÀ-ú][A-Za-zÀ-ú0-9 .'ºª-]{2,60}?)\s*,\s*(?:n[º°o.]?\s*)?(\d{1,6}|s\/n)\s*,\s*([A-Za-zÀ-ú][A-Za-zÀ-ú .'-]{2,40}?)[.;,]?$/i);
  if (!m) return null;
  const chave = /\b(quadra|lote|entrada|parcelas?|vencimento|telefone|contato|cpf|rg|cep|valor|total|nome|casad[oa]|solteir[oa]|empreendimento)\b/i;
  if (chave.test(m[1]) || chave.test(m[3])) return null;
  return { endereco: m[1].trim(), numero: m[2], bairro: m[3].trim() };
}

/** Dois valores soltos com total e entrada faltando. */
export function doisValoresSoltos(texto: string, original: string): { dados?: Record<string, any>; opcoes?: OpcaoConversa[]; nota: string } | null {
  const m = texto.trim().match(new RegExp(`^(?:R\\$\\s*)?(${RE_DINHEIRO})(?:\\s+|\\s*[/+;]\\s*|\\s*,\\s+|\\s+e\\s+)(?:R\\$\\s*)?(${RE_DINHEIRO})$`, 'i'));
  if (!m) return null;
  const a = numero(m[1]);
  const b = numero(m[2]);
  const maior = Math.max(a, b);
  const menor = Math.min(a, b);
  if (menor <= 0 || maior < 1000 || maior === menor) return null;
  // "30 mil 400" tanto é 30.400 quanto 30.000 com 400 de entrada.
  if (/\bmil\b/i.test(original) && a > b && b < 1000) {
    return {
      nota: `**${original.trim()}** é o quê? Toque no certo.`,
      opcoes: [
        { rotulo: `Total ${emReais(a)} e entrada ${emReais(b)}`, dados: { valorTotal: a, entrada: b } },
        { rotulo: `Total ${emReais(a + b)}`, dados: { valorTotal: a + b } },
      ],
    };
  }
  return {
    dados: { valorTotal: maior, entrada: menor },
    nota: `Anotei **${emReais(maior)}** como valor total e **${emReais(menor)}** como entrada — se for diferente, me corrija.`,
  };
}

const PALAVRAS_SOLTAS =
  /^(oi|ola|bom dia|boa tarde|boa noite|obrigad[oa]|ok|sim|nao|segue|cadastro|dados|vendido|venda|comprador|cliente|por favor|a vista|avista)\b/;

/** Linhas da mensagem de onde nada foi aproveitado. */
export function linhasNaoEntendidas(texto: string, lido: Record<string, any>): string[] {
  const linhas = String(texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) return [];
  const valores: string[] = [];
  const juntar = (v: any) => {
    if (Array.isArray(v)) v.forEach(juntar);
    else if (v && typeof v === 'object') Object.values(v).forEach(juntar);
    else if (v !== undefined && v !== null && v !== '') valores.push(String(v));
  };
  for (const [k, v] of Object.entries(lido)) if (!k.startsWith('__') || k === '__cepOuRg') juntar(v);
  const digitosLidos = new Set<string>();
  const textosLidos: string[] = [];
  for (const v of valores) {
    const d = v.replace(/\D/g, '');
    if (d) digitosLidos.add(d);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) digitosLidos.add(v.slice(8) + v.slice(5, 7) + v.slice(0, 4));
    if (/[a-z]/i.test(v)) textosLidos.push(simples(v));
  }
  return linhas.filter((l) => {
    const s = simples(l);
    if (s.length < 2 || PALAVRAS_SOLTAS.test(s) || /^[^:]{1,30}:\s*$/.test(l)) return false;
    if (textosLidos.some((t) => t.length > 1 && (s.includes(t) || t.includes(s)))) return false;
    const numeros = prepararTexto(l).match(/\d[\d.,/\-\s]*\d|\d/g) || [];
    const lidoNum = (n: string) => {
      const d = n.replace(/\D/g, '');
      if (digitosLidos.has(d) || digitosLidos.has(d.replace(/00$/, ''))) return true;
      return ((n.match(/\d+(?:[.,]\d+)*/g) || []) as string[]).some((p) => {
        const x = p.replace(/\D/g, '');
        return digitosLidos.has(x) || digitosLidos.has(String(numero(p)));
      });
    };
    return !numeros.some(lidoNum);
  });
}

/** Entrada + parcelas sem total: o total é a conta. */
export function totalPelaConta(d: Record<string, any>): number | null {
  const n = Number(d.numeroParcelas) || 0;
  const vp = Number(d.valorParcela) || 0;
  if (d.avista || n <= 0 || vp <= 0 || Number(d.valorTotal) > 0) return null;
  if (d.entrada === undefined || d.entrada === null || d.entrada === '') return null;
  return round2(Number(d.entrada) + n * vp);
}

/** Total informado que não fecha com entrada + parcelas. Diferença
 *  que cabe na última parcela segue a regra de sempre (ajuste nela). */
export function contaNaoFecha(d: Record<string, any>): { nota: string; opcoes: OpcaoConversa[] } | null {
  const n = Number(d.numeroParcelas) || 0;
  const vp = Number(d.valorParcela) || 0;
  const total = Number(d.valorTotal) || 0;
  const entrada = Number(d.entrada) || 0;
  if (d.avista || d.__planoCadastrado || n <= 0 || vp <= 0 || total <= 0) return null;
  const soma = round2(entrada + n * vp);
  if (Math.abs(soma - total) < vp) return null;
  const opcoes: OpcaoConversa[] = [{ rotulo: `Total ${emReais(soma)}`, dados: { valorTotal: soma } }];
  if (total > entrada) {
    const nova = round2((total - entrada) / n);
    opcoes.push({ rotulo: `Total ${emReais(total)}, com ${n}x de ${emReais(nova)}`, dados: { valorParcela: nova } });
  }
  return {
    nota:
      `⚠️ **A conta não fecha.** Entrada de ${emReais(entrada)} + ${n}x de ${emReais(vp)} dá **${emReais(soma)}**, ` +
      `mas o valor total está **${emReais(total)}**. Qual vale?`,
    opcoes,
  };
}

const semZero = (v: any) => String(v ?? '').trim().toUpperCase().replace(/^0+(?=\d)/, '');

/** O lote existe no mapa? null = o empreendimento não tem mapa para conferir. */
export function loteExisteNoMapa(dev: any, quadra: any, lote: any): boolean | null {
  const pontos: any[] = Array.isArray(dev?.mapaPontos) ? dev.mapaPontos : [];
  if (pontos.length < 10 || !semZero(quadra)) return null;
  const daQuadra = pontos.filter((p) => semZero(p?.quadra) === semZero(quadra));
  if (!daQuadra.length) return false;
  return !semZero(lote) || daQuadra.some((p) => semZero(p?.lote) === semZero(lote));
}

export function avisoLoteInexistente(dev: any, d: Record<string, any>): string | null {
  if (!dev || !d.quadra) return null;
  if (loteExisteNoMapa(dev, d.quadra, d.lote) !== false) return null;
  const quadraExiste = loteExisteNoMapa(dev, d.quadra, '') === true;
  if (quadraExiste) return `⚠️ O **lote ${d.lote}** não existe na quadra ${d.quadra} do mapa de **${dev.nome}**. Confere?`;
  const quadras = [...new Set((dev.mapaPontos as any[]).map((p) => semZero(p?.quadra)).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt', { numeric: true }),
  );
  return `⚠️ A **quadra ${d.quadra}** não existe no mapa de **${dev.nome}** (tem ${quadras.join(', ')}). Confere?`;
}

/** Empreendimento com outra ETAPA cadastrada ("Paes de Carvalho" e
 *  "Paes de Carvalho 2ª etapa"): o lote decide; se der nas duas, pergunta. */
export function resolverEtapa<T extends { id: string; nome: string }>(
  match: T | null,
  developments: T[],
  escrito: any,
  quadra: any,
  lote: any,
): { dev: T } | { perguntar: T[] } | null {
  if (!match || /etapa/i.test(String(escrito ?? ''))) return null;
  const base = simples(match.nome).replace(/\s*\d+\s*[ao]?\s*etapa.*$/, '').trim();
  const familia = developments.filter((d) => {
    const n = simples(d.nome);
    return n === base || (n.startsWith(`${base} `) && /etapa/.test(n));
  });
  if (familia.length < 2) return null;
  if (semZero(quadra) && semZero(lote)) {
    const com = familia.filter((d) => loteExisteNoMapa(d, quadra, lote) === true);
    if (com.length === 1) return { dev: com[0] };
    if (com.length > 1) return { perguntar: com };
  }
  return { perguntar: familia };
}

/** Empreendimento escrito numa linha só dele, no meio da mensagem. */
export function empreendimentoNaLinha<T extends { nome: string }>(texto: string, developments: T[]): string | null {
  const linhas = String(texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length < 2) return null;
  for (const l of linhas) {
    const s = simples(l);
    if (s.length < 4 || l.includes(':')) continue;
    if (developments.some((d) => simples(d.nome) === s || (s.includes(' ') && simples(d.nome).startsWith(`${s} `)))) return l;
  }
  return null;
}
