// ─────────────────────────────────────────────────────────────────────────────
// Baixar arquivo de verdade no aparelho (28/12/2026).
//
// O jeito antigo era um <a href download>: no iPhone ele NÃO é
// confiável —
//   · link de OUTRA origem (ex.: a URL assinada do Supabase, da
//     Fila de PDFs): o iOS ignora o atributo download e NAVEGA
//     pro arquivo; num app instalado (PWA, sem botão de voltar)
//     a pessoa fica PRESA na tela do PDF do sistema, sem barrinha
//     de fechar nem de baixar (relato do Rafael, 28/12 21:20);
//   · mesmo na mesma origem, o Safari às vezes abre em vez de
//     baixar quando a resposta não vem como anexo.
//
// Aqui o caminho principal é buscar os BYTES (fetch) e salvar um
// blob com o nome certo — isso baixa de verdade no Safari/iOS e
// no Android, sem sair da tela. Se a busca falhar (sem rede, CORS),
// cai pro link com download (o servidor do Rumo responde com
// Content-Disposition: attachment quando recebe ?baixar=1).
// ─────────────────────────────────────────────────────────────────────────────

/** URL de download: blob: fica como está (o href já é o arquivo);
 *  nas demais, pede o anexo ao servidor com ?baixar=1. */
export function urlParaBaixar(url: string): string {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return url;
  if (/[?&]baixar=1(&|$)/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}baixar=1`;
}

/** Nome de arquivo seguro pra salvar no aparelho. */
export function nomeSeguroDownload(nome: string): string {
  const limpo = String(nome || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
  return limpo || "arquivo";
}

function clicarLinkTemporario(href: string, nome: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = nome;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Baixa o arquivo da `url` salvando com `nome`. Devolve true se o
 * download foi disparado. Nunca navega a aba pra fora do app no
 * caminho principal (bytes → blob); a navegação só aparece no
 * plano B de navegador muito antigo/sem fetch.
 */
export async function baixarArquivo(url: string, nome: string): Promise<boolean> {
  if (!url || typeof document === "undefined") return false;
  const nomeFinal = nomeSeguroDownload(nome);
  const alvo = urlParaBaixar(url);
  try {
    const resp = await fetch(alvo);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const blob = await resp.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      clicarLinkTemporario(objUrl, nomeFinal);
    } finally {
      // Revogar já é cedo demais em alguns Safaris (o download
      // lê o blob de forma assíncrona); espera um pouco.
      setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
    }
    return true;
  } catch {
    try {
      clicarLinkTemporario(alvo, nomeFinal);
      return true;
    } catch {
      return false;
    }
  }
}
