import { createHash, randomBytes } from "crypto";

// GEO CORRETOR DENTRO DO RUMO (pedido do Rafael, 25/12/2026): abre o
// próprio Geo Corretor, já logado, sem senha. O passe vale 1 minuto e uma
// vez só; no banco fica apenas o hash dele (mesma tabela e mesmo formato
// dos links do Geo Corretor, com tipo "rumo", que só serve para entrar).
export const GEO_CORRETOR_URL = "https://www.imobiliariageoflorestal.com.br/";
export const VALIDADE_PASSE_MS = 60_000;

export function novoPasse(agora = Date.now()) {
  const passe = randomBytes(32).toString("hex");
  return {
    passe,
    hash: createHash("sha256").update(passe).digest("hex"),
    expiraEm: new Date(agora + VALIDADE_PASSE_MS).toISOString(),
  };
}
