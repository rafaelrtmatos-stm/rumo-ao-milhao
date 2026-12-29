// ─────────────────────────────────────────────────────────────────
// MEMÓRIA DE ORIGEM DO VOLTAR (pedido do Rafael, 28/12/2026):
// abrindo uma mensagem/conversa A PARTIR da área de reservas do
// Monitoramento (cartão "Horários das reservas" e suas abas — e,
// pelo mesmo mecanismo, das outras listas do painel: Vencendo,
// Precisa de você e Grupos), apertar VOLTAR na conversa tem que
// trazer de volta pra ESSA área, na mesma aba e na mesma posição
// de rolagem — não pra tela padrão.
//
// Como funciona:
//  · no toque que abre a conversa, o painel grava a origem em
//    sessionStorage (chave CHAVE_ORIGEM_VOLTA): área, aba do
//    cartão, rolagem da página e o jid aberto;
//  · a aba WhatsApp, ao consumir o deep link ("rumo_wa_abrir"),
//    espia a origem (sem consumir): se o jid bate, o botão Voltar
//    da conversa volta pra seção Monitoramento em vez de só fechar
//    a conversa pra lista;
//  · o painel, ao remontar, CONSOME a origem (uma vez só) e
//    restaura a aba do cartão e a rolagem salvas.
// Conversa aberta por outro caminho (lista da aba WhatsApp,
// aviso de ligação etc.) NÃO grava origem: o voltar segue como
// sempre foi. A regra do "abrir onde parou" da conversa
// (posicaoLeitura) não é tocada — a origem manda só no destino
// do voltar.
// ─────────────────────────────────────────────────────────────────

export interface OrigemVolta {
  /** Área do painel de onde a conversa foi aberta:
   *  "horarios" | "vencendo" | "precisa" | "grupos". */
  area: string;
  /** Aba do cartão Horários quando a área é "horarios"
   *  ("contando" | "historico" | "vencidas"). */
  aba?: string;
  /** Jid da conversa aberta — o voltar só volta pra origem
   *  enquanto é ESSA conversa que está aberta. */
  jid: string;
  /** Rolagem vertical da página (window.scrollY) no toque. */
  rolagem: number;
  /** Quando a origem foi gravada (ms desde a época). */
  em: number;
}

export const CHAVE_ORIGEM_VOLTA = "rumo_mon_origem";

/** Origem velha demais não é "voltar" — é outro momento do dia.
 *  Meia hora cobre folgado o ir-ler-e-voltar. */
export const VALIDADE_ORIGEM_MS = 30 * 60_000;

const AREAS_CONHECIDAS = ["horarios", "vencendo", "precisa", "grupos"];

/** Valida um valor qualquer como OrigemVolta fresca. */
export function origemValida(valor: any, agora: number): valor is OrigemVolta {
  if (!valor || typeof valor !== "object") return false;
  if (!AREAS_CONHECIDAS.includes(String(valor.area))) return false;
  if (!valor.jid || typeof valor.jid !== "string") return false;
  if (typeof valor.em !== "number" || !Number.isFinite(valor.em)) return false;
  if (agora - valor.em < 0 || agora - valor.em > VALIDADE_ORIGEM_MS) return false;
  return true;
}

/** Texto guardado → origem (ou null, se ilegível/vencida). */
export function lerOrigemTexto(bruto: string | null, agora: number): OrigemVolta | null {
  if (!bruto) return null;
  try {
    const valor = JSON.parse(bruto);
    if (!origemValida(valor, agora)) return null;
    return {
      area: String(valor.area),
      ...(valor.aba ? { aba: String(valor.aba) } : {}),
      jid: String(valor.jid),
      rolagem: Math.max(0, Number(valor.rolagem) || 0),
      em: valor.em,
    };
  } catch {
    return null;
  }
}

/** O voltar desta conversa vai pra origem? Só quando a origem é
 *  fresca e a conversa aberta é a que a origem abriu. */
export function voltarVaiParaOrigem(
  origem: OrigemVolta | null,
  jidAberto: string | null
): boolean {
  return !!origem && !!jidAberto && origem.jid === jidAberto;
}

// ── sessionStorage (o DOM fica só nestas três funções) ──────────

export function gravarOrigemVolta(origem: OrigemVolta): void {
  try {
    sessionStorage.setItem(CHAVE_ORIGEM_VOLTA, JSON.stringify(origem));
  } catch {
    /* sem storage: o voltar cai no comportamento de sempre */
  }
}

/** Lê a origem SEM consumir (a aba WhatsApp espia pra decidir o
 *  botão Voltar; quem consome é o painel, ao remontar). */
export function espiarOrigemVolta(agora: number = Date.now()): OrigemVolta | null {
  try {
    return lerOrigemTexto(sessionStorage.getItem(CHAVE_ORIGEM_VOLTA), agora);
  } catch {
    return null;
  }
}

/** Lê e APAGA a origem (uso único: o painel consome ao voltar). */
export function consumirOrigemVolta(agora: number = Date.now()): OrigemVolta | null {
  try {
    const origem = lerOrigemTexto(sessionStorage.getItem(CHAVE_ORIGEM_VOLTA), agora);
    sessionStorage.removeItem(CHAVE_ORIGEM_VOLTA);
    return origem;
  } catch {
    return null;
  }
}
