// Links dentro do texto da mensagem (26/12/2026): separa o texto em
// pedaços, dizendo o que vira link. Sem React, para poder testar.
export interface PedacoTexto { t: string; url?: string }
const RE = /(?:https?:\/\/|www\.)[^\s<>"]+|(?<![@\w.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|net|org|app|br|me|io|link|site|online|store|info|gl|ly|be)(?![\w-]|\.\w|@)(?:\/[^\s<>"]*)?/gi;

export function separarLinks(texto: string): PedacoTexto[] {
  const saida: PedacoTexto[] = [];
  let de = 0;
  for (const m of texto.matchAll(RE)) {
    let achado = m[0].replace(/[.,;:!?*_~'”’]+$/, "");
    // Parêntese que só fecha a frase não faz parte do endereço.
    while (achado.endsWith(")") && (achado.match(/\(/g) || []).length < (achado.match(/\)/g) || []).length) achado = achado.slice(0, -1).replace(/[.,;:!?]+$/, "");
    if (!achado) continue;
    if (m.index! > de) saida.push({ t: texto.slice(de, m.index) });
    saida.push({ t: achado, url: /^https?:\/\//i.test(achado) ? achado : `https://${achado}` });
    de = m.index! + achado.length;
  }
  if (de < texto.length) saida.push({ t: texto.slice(de) });
  return saida;
}
