// ─────────────────────────────────────────────────────────────────
// ÚLTIMO MAPA DO MAPA POR CORRETOR (pedido do Rafael, 31/12/2026):
// o seletor do Mapa por corretor abria SEMPRE no primeiro mapa da
// lista (o de mais lotes na Central) — ele quer que abra no ÚLTIMO
// empreendimento que ele olhou, inclusive fechando e reabrindo o
// app.
//
// Mesmo padrão da cópia da última tela (lib/copiaMonitoramento):
// localStorage do aparelho — é onde já moram o token de login e a
// última tela, então sobrevive a fechar/reabrir do mesmo jeito —
// amarrado ao usuário do token: outro usuário no mesmo aparelho
// não herda a escolha, e sair da conta apaga (o clearAuthToken do
// main.tsx chama apagarUltimoMapa junto do apagarCopia).
//
// Se o empreendimento lembrado não existir mais (ou não tiver
// mapa), quem chama nem percebe: o MapaCorretor resolve o atual
// com o `find(...) || devs[0]` de sempre e cai no primeiro da
// lista, sem quebrar.
// ─────────────────────────────────────────────────────────────────

const CHAVE = "monitoramento-ultimo-mapa-v1";

/** O último mapa escolhido por ESTE usuário ("" se nunca escolheu,
 *  se é outro usuário no aparelho ou se o guardado está ilegível). */
export function pegarUltimoMapa(usuario: string): string {
  try {
    if (!usuario) return "";
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return "";
    const { u, id } = JSON.parse(bruto);
    return u === usuario && typeof id === "string" ? id : "";
  } catch { return ""; }
}

/** Lembra o mapa que ele acabou de escolher no seletor. */
export function gravarUltimoMapa(usuario: string, id: string): void {
  if (!usuario || !id) return;
  try { localStorage.setItem(CHAVE, JSON.stringify({ u: usuario, id })); } catch { /* sem espaço: abre no primeiro, como antes */ }
}

/** Sair da conta apaga a escolha (igual à cópia da última tela). */
export function apagarUltimoMapa(): void {
  try { localStorage.removeItem(CHAVE); } catch { /* nada guardado */ }
}
