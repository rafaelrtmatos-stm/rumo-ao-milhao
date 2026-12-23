// ─────────────────────────────────────────────────────────────────
// POSIÇÃO DE LEITURA DA CONVERSA (23/12/2026) — a lógica pura por
// trás do "abrir onde parou" da aba WhatsApp:
//  - a posição salva é o `em` (ISO) da última mensagem já vista
//    pelo usuário naquela conversa (a mesma marca que alimenta o
//    selo de não-lidas da lista, localStorage wa-vistos:<userId>);
//  - ao abrir, se há mensagens DEPOIS da posição, a rolagem para
//    na última vista e a setinha pra baixo aparece com o contador
//    das que ficaram abaixo;
//  - sem posição (primeira abertura) ou com a posição no fim,
//    abre no fim, como sempre foi.
// O DOM (rolar, achar a bolha) fica no componente; aqui só contas.
// ─────────────────────────────────────────────────────────────────

export interface MsgPosicao {
  id: string;
  em: string;
}

/** Índice da última mensagem já vista (em <= posição). -1 quando
 *  não há posição salva ou nenhuma mensagem é anterior a ela. */
export function indiceUltimaVista(
  mensagens: MsgPosicao[],
  posicaoEm?: string | null
): number {
  if (!posicaoEm) return -1;
  let idx = -1;
  for (let i = 0; i < mensagens.length; i++) {
    if (mensagens[i].em && mensagens[i].em <= posicaoEm) idx = i;
    else if (mensagens[i].em && mensagens[i].em > posicaoEm) break;
  }
  return idx;
}

/** Quantas mensagens existem DEPOIS da posição salva (as que o
 *  usuário ainda não viu — o número do selo da setinha). */
export function contarAposPosicao(
  mensagens: MsgPosicao[],
  posicaoEm?: string | null
): number {
  if (!posicaoEm) return 0;
  let n = 0;
  for (const m of mensagens) {
    if (m.em && m.em > posicaoEm) n++;
  }
  return n;
}

/** A abertura para no meio (posição salva com mensagens depois)
 *  ou vai direto pro fim? Devolve o índice da mensagem-alvo da
 *  parada, ou -1 pra abrir no fim. Posição ANTERIOR a tudo que
 *  carregou (janela das últimas mensagens): a parada é a primeira
 *  da janela — o ponto mais perto de onde ele parou. */
export function alvoDaAbertura(
  mensagens: MsgPosicao[],
  posicaoEm?: string | null
): number {
  if (!posicaoEm || mensagens.length === 0) return -1;
  const idx = indiceUltimaVista(mensagens, posicaoEm);
  if (idx >= mensagens.length - 1) return -1;
  return Math.max(idx, 0);
}
