// Recibo com MAIS DE UMA forma de pagamento (pedido do Rafael, 25/12/2026):
// ex.: R$ 700 no Pix + R$ 300 em espécie, no mesmo recibo.
export interface FormaPagaRecibo { forma: string; valor: number }

export const OPCOES_FORMA_RECIBO = ['Pix', 'Dinheiro', 'Transferência', 'Boleto', 'Cartão de crédito', 'Cartão de débito'];

const cent = (v: number) => Math.round((Number(v) || 0) * 100);

/** Lista limpa salva na venda; menos de 2 formas = recibo de forma única. */
export function lerFormasRecibo(bruto: unknown): FormaPagaRecibo[] {
  if (!Array.isArray(bruto)) return [];
  const l = bruto
    .filter((f: any) => f && f.forma)
    .map((f: any) => ({ forma: String(f.forma), valor: Math.max(0, cent(f.valor) / 100) }));
  return l.length >= 2 ? l : [];
}

/** Quanto falta (+) ou passa (−) para fechar o total do recibo. */
export function diferencaFormasRecibo(formas: FormaPagaRecibo[], total: number): number {
  return (cent(total) - formas.reduce((s, f) => s + cent(f.valor), 0)) / 100;
}

/** Pode gerar? Forma única sempre pode; dividido só com tudo preenchido e a soma fechada. */
export function formasReciboFecham(formas: FormaPagaRecibo[], total: number): boolean {
  return formas.length < 2 || (formas.every((f) => cent(f.valor) > 0) && diferencaFormasRecibo(formas, total) === 0);
}

/** Muda o valor de uma linha. Com DUAS formas, a outra se ajusta sozinha com o que falta. */
export function mudarValorForma(formas: FormaPagaRecibo[], i: number, valor: number, total: number): FormaPagaRecibo[] {
  const novas = formas.map((f, k) => (k === i ? { ...f, valor: cent(valor) / 100 } : f));
  if (novas.length === 2) {
    const resto = cent(total) - cent(valor);
    if (resto >= 0) novas[1 - i] = { ...novas[1 - i], valor: resto / 100 };
  }
  return novas;
}

/** Acrescenta uma forma com o que ainda falta (nunca negativo). */
export function adicionarForma(formas: FormaPagaRecibo[], formaAtual: string, total: number): FormaPagaRecibo[] {
  const base = formas.length ? formas : [{ forma: formaAtual, valor: cent(total) / 100 }];
  const livre = OPCOES_FORMA_RECIBO.find((o) => !base.some((f) => f.forma === o)) || 'Dinheiro';
  return [...base, { forma: livre, valor: Math.max(0, diferencaFormasRecibo(base, total)) }];
}

/** "700", "1.500" e "700,50" do jeito que se digita no Brasil. */
export function valorDigitado(t: string): number {
  const s = String(t || '').replace(/[^\d.,]/g, '');
  const n = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  return parseFloat(n) || 0;
}

// ── "Preencher por conversa": "700 no Pix e 300 em espécie" ──
const RE_FORMAS: [RegExp, string][] = [
  [/^cart[ãa]o\s+de\s+cr[ée]dito/i, 'Cartão de crédito'],
  [/^cart[ãa]o\s+de\s+d[ée]bito/i, 'Cartão de débito'],
  [/^transfer/i, 'Transferência'],
  [/^pix/i, 'Pix'],
  [/^(?:dinheiro|esp[ée]cie)/i, 'Dinheiro'],
  [/^boleto/i, 'Boleto'],
];
const F = '(cart[ãa]o\\s+de\\s+cr[ée]dito|cart[ãa]o\\s+de\\s+d[ée]bito|transfer[êe]ncia|pix|dinheiro(?:\\s+(?:em\\s+)?(?:esp[ée]cie|vivo))?|esp[ée]cie|boleto)(?![A-Za-zÀ-ú])';
const V = '(?:R\\$\\s*)?(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?)(?!\\d)(\\s*mil(?![A-Za-zÀ-ú]))?(?:\\s*(?:reais|real))?';
const VALOR_FORMA = new RegExp(`(^|[^\\d.,/-])${V}\\s*(?:(?:foi|foram|pagos?|paga)\\s+)?(?:(?:no|na|em|via|pelo|pela|por|com|de)\\s+)?(?:o\\s+)?${F}`, 'gi');
const FORMA_VALOR = new RegExp(`${F}\\s*(?::|=|-|–|\\(|de|foi|foram)?\\s*${V}`, 'gi');

/**
 * Formas citadas COM valor. Só vale com duas ou mais (uma só é o recibo de
 * sempre). `resto` = o texto sem esses trechos, para achar um total à parte.
 */
export function formasDoTexto(texto: string): { formas: FormaPagaRecibo[]; resto: string } {
  const t = String(texto || '');
  const nada = { formas: [] as FormaPagaRecibo[], resto: t };
  type Achado = { ini: number; fim: number; forma: string; valor: number };
  const achar = (re: RegExp, valorAntes: boolean): Achado[] =>
    [...t.matchAll(re)].map((m) => {
      const [v, mil, f] = valorAntes ? [m[2], m[3], m[4]] : [m[2], m[3], m[1]];
      return {
        ini: m.index! + (valorAntes ? m[1].length : 0), fim: m.index! + m[0].length,
        forma: RE_FORMAS.find(([r]) => r.test(f))![1],
        valor: valorDigitado(v) * (mil ? 1000 : 1),
      };
    });
  const a = achar(VALOR_FORMA, true), b = achar(FORMA_VALOR, false);
  // Quem aparece primeiro no texto dita a ordem ("700 no pix" × "pix 700");
  // a outra ordem só completa o que não se sobrepõe.
  const [p, s] = (b[0]?.ini ?? Infinity) < (a[0]?.ini ?? Infinity) ? [b, a] : [a, b];
  const todos = [...p, ...s.filter((x) => !p.some((y) => x.ini < y.fim && y.ini < x.fim))]
    .filter((x) => x.valor > 0)
    .sort((x, y) => x.ini - y.ini);
  if (todos.length < 2) return nada;
  let resto = '', pos = 0;
  for (const x of todos) { resto += t.slice(pos, x.ini) + ' '; pos = x.fim; }
  return { formas: todos.map(({ forma, valor }) => ({ forma, valor })), resto: resto + t.slice(pos) };
}
