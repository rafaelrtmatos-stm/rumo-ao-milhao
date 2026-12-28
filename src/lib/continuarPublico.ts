// Lógica pura da tela pública do link "Continuar a venda" (item 6 do
// pacote de 27/12/2026, desenho aprovado pelo Rafael na prévia):
// quem abre o link SEM sessão vê só a mensagem de encerramento e a
// portinha da área do corretor; a senha errada algumas vezes trava
// por uns minutos. Sem DOM aqui — o armazenamento é injetado pra
// poder testar.

/** A tela pública aparece quando o link trouxe um código de
 *  continuar E não há sessão aberta neste aparelho. Com sessão, o
 *  comportamento é o de sempre: o App consome o código e abre a
 *  continuação da venda direto. */
export function deveMostrarTelaPublica(temCodigo: boolean, temSessao: boolean): boolean {
  return temCodigo && !temSessao;
}

// ── Trava da senha da área do corretor ──────────────────────────────
export const MAX_FALHAS_SENHA = 3;
export const BLOQUEIO_SENHA_MS = 5 * 60 * 1000; // 5 minutos
const CHAVE_BLOQUEIO = "continuar-bloqueio-senha";

export interface ArmazenamentoMinimo {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
  removeItem(chave: string): void;
}

export interface EstadoBloqueioSenha {
  falhas: number;
  /** Epoch (ms) até quando a senha está travada; 0 = sem trava. */
  bloqueadoAte: number;
}

export function lerBloqueioSenha(armazenamento: ArmazenamentoMinimo, agora: number): EstadoBloqueioSenha {
  try {
    const bruto = armazenamento.getItem(CHAVE_BLOQUEIO);
    if (!bruto) return { falhas: 0, bloqueadoAte: 0 };
    const dados = JSON.parse(bruto);
    const ate = Number(dados?.bloqueadoAte) || 0;
    if (ate && agora >= ate) return { falhas: 0, bloqueadoAte: 0 }; // trava vencida zera tudo
    return { falhas: Number(dados?.falhas) || 0, bloqueadoAte: ate };
  } catch {
    return { falhas: 0, bloqueadoAte: 0 };
  }
}

/** Registra uma senha errada; ao atingir o limite, trava por
 *  BLOQUEIO_SENHA_MS. Devolve o estado novo. */
export function registrarFalhaSenha(armazenamento: ArmazenamentoMinimo, agora: number): EstadoBloqueioSenha {
  const atual = lerBloqueioSenha(armazenamento, agora);
  const falhas = atual.falhas + 1;
  const novo: EstadoBloqueioSenha = {
    falhas,
    bloqueadoAte: falhas >= MAX_FALHAS_SENHA ? agora + BLOQUEIO_SENHA_MS : 0,
  };
  try { armazenamento.setItem(CHAVE_BLOQUEIO, JSON.stringify(novo)); } catch { /* sem armazenamento */ }
  return novo;
}

/** Senha certa: limpa falhas e trava. */
export function limparBloqueioSenha(armazenamento: ArmazenamentoMinimo): void {
  try { armazenamento.removeItem(CHAVE_BLOQUEIO); } catch { /* sem armazenamento */ }
}

/** Minutos (arredondados pra cima) que faltam pra destravar; 0 = livre. */
export function minutosRestantesBloqueio(estado: EstadoBloqueioSenha, agora: number): number {
  if (!estado.bloqueadoAte || agora >= estado.bloqueadoAte) return 0;
  return Math.ceil((estado.bloqueadoAte - agora) / 60000);
}
