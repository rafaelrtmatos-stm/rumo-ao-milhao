// Trabalho que não precisa segurar a tela (31/12/2026). Na Vercel a função
// congela quando responde; o waitUntil da própria plataforma avisa que ainda
// há serviço. Sem ele, devolve false e quem chamou espera, como antes.
export function depoisDaResposta(fazer: () => Promise<unknown>): boolean {
  const ctx = (globalThis as any)[Symbol.for("@vercel/request-context")]?.get?.();
  if (typeof ctx?.waitUntil === "function") { ctx.waitUntil(fazer().catch(() => {})); return true; }
  if (!process.env.VERCEL) { void fazer().catch(() => {}); return true; }
  return false;
}
