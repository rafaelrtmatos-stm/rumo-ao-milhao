// Última tela do Monitoramento guardada no aparelho (27/12/2026): abre na
// hora e atualiza por trás. É de um usuário só e some ao sair da conta.
const CHAVE = "monitoramento-ultima-tela-v1";
const VALE = 3 * 86_400_000;

export function usuarioDoToken(token: string | null): string {
  try {
    return String(JSON.parse(atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).id || "");
  } catch { return ""; }
}
/** Devolve a cópia e a tira do aparelho: se ela estiver estragada e travar a
 *  tela, a próxima abertura vem limpa. Quem abriu bem guarda de novo. */
export function pegarCopia<T extends { agora: string }>(usuario: string, agora = Date.now()): T | null {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return null;
    localStorage.removeItem(CHAVE);
    const { u, d } = JSON.parse(bruto);
    const idade = agora - +new Date(d?.agora);
    return usuario && u === usuario && idade < VALE && Array.isArray(d.lotes) && Array.isArray(d.horarios) ? d : null;
  } catch { return null; }
}
export function guardarCopia(usuario: string, d: unknown): void {
  if (!usuario) return;
  try { localStorage.setItem(CHAVE, JSON.stringify({ u: usuario, d })); } catch { /* sem espaço: carrega como antes */ }
}
export function apagarCopia(): void {
  try { localStorage.removeItem(CHAVE); } catch { /* nada guardado */ }
}
