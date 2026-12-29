const TOKEN_KEY = "rumo_auth_token";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) || localStorage.getItem("token");
  } catch {
    return null;
  }
}

// ── Sessão expirada (correção do "Erro 401" seco, 28/12/2026) ──────
// O token de login vale 7 dias e o app pode ficar aberto além disso:
// a revalidação da abertura não roda de novo e TODA gravação passava
// a voltar 401 sem o app perceber — a tela só mostrava "Erro 401".
// Agora o 401 de uma chamada /api/* feita COM token (ou seja: o app
// acreditava estar logado) dispara este evento uma vez por token, e
// a raiz do app (main.tsx) reage: limpa o token morto e leva pra
// tela de login com o aviso de sessão expirada. A resposta em si
// continua voltando pra quem chamou tratar o erro como já tratava.
// O 401 do PRÓPRIO login (senha errada) NÃO dispara: lá não é
// sessão expirada, é credencial recusada.
export const EVENTO_SESSAO_EXPIRADA = "rumo:sessao-expirada";
let tokenExpiradoAvisado: string | null = null;

function urlDaChamada(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return (input as Request)?.url || "";
}

function avisarSessaoExpiradaSe401(res: Response, input: RequestInfo | URL, token: string | null) {
  if (res.status !== 401 || !token) return;
  const url = urlDaChamada(input);
  if (!url.includes("/api/")) return;
  if (url.includes("/api/auth/login")) return;
  if (tokenExpiradoAvisado === token) return;
  tokenExpiradoAvisado = token;
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_SESSAO_EXPIRADA));
  } catch {}
}

export async function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers ?? {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!headers.has("Content-Type") && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  // Evitar cache em todas as chamadas autenticadas
  const res = await fetch(input, { ...init, headers, credentials: "include", cache: "no-store" });
  avisarSessaoExpiradaSe401(res, input, token);
  return res;
}
