// PUXAR PARA ATUALIZAR (pedido do Rafael, 25/12/2026): regras do gesto e da
// checagem de versão, separadas da tela para poderem ser testadas.

/** Telas onde arrastar tem outro uso ou onde se está preenchendo dados. */
const TELAS_SEM_PUXAR = ['vendas', 'whatsapp', 'calculadora'];
export const telaAceitaPuxar = (section: string) => !TELAS_SEM_PUXAR.includes(section);

/** Aviso às telas que têm dados próprios (Monitoramento, Contratos). */
export const EVENTO_ATUALIZAR = 'ra1m-atualizar';
export type DetalheAtualizar = { esperar: (p: Promise<unknown>) => void };

/** Quanto o indicador desce, com resistência, e a partir de onde dispara. */
export const LIMITE_PUXAR = 60;
export const descidaDoPuxar = (dy: number) => Math.max(0, Math.min(96, dy * 0.5));

const RE_CAMPO_DE_BUSCA = /busc|pesquis|filtr|procur/i;
/** Campos de texto de verdade na tela (busca e filtro não contam). */
export function camposDeTexto(raiz: ParentNode): (HTMLInputElement | HTMLTextAreaElement)[] {
  return Array.from(
    raiz.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      'textarea, input:not([type]), input[type="text"], input[type="tel"], input[type="email"], input[type="number"], input[type="password"]'
    )
  ).filter((c) => c.getClientRects().length > 0 && !RE_CAMPO_DE_BUSCA.test(c.placeholder || ''));
}

/** Arquivo principal citado na página ("index-AbC123.js"). */
export const arquivoDaVersao = (html: string): string | null =>
  html.match(/\/assets\/(index-[\w-]+\.js)/)?.[1] || null;

/** Há versão nova publicada? Na dúvida (sem rede, erro), não. */
export async function haVersaoNova(): Promise<boolean> {
  try {
    const atual = arquivoDaVersao(document.documentElement.innerHTML);
    if (!atual) return false;
    // O "/api/" no endereço faz o service worker buscar na rede em vez de
    // devolver (e acumular) a página guardada no aparelho.
    const r = await fetch(`/index.html?versao=/api/${Date.now()}`, { cache: 'no-store' });
    const nova = r.ok ? arquivoDaVersao(await r.text()) : null;
    return !!nova && nova !== atual;
  } catch {
    return false;
  }
}
