// ─────────────────────────────────────────────────────────────────────────────
// Correção do "Erro 401" seco ao salvar a situação dos lotes
// (28/12/2026): o token de login (JWT, 7 dias) vencia com o app
// aberto e TODA gravação voltava 401 — a tela só mostrava "Erro 401".
//
// Este teste prova o comportamento novo no cliente, com um servidor
// de mentira e dados sintéticos:
//  1. o authFetch avisa a sessão expirada (evento) UMA vez por token
//     quando uma chamada /api/* volta 401 feita COM token;
//  2. sem token guardado, ou no 401 do próprio login, NÃO avisa;
//  3. o salvar pontos com 401 lança ErroSessaoExpirada (mensagem
//     clara) e NÃO retenta com o token morto;
//  4. o salvar pontos autenticado passa, com o cabeçalho certo;
//  5. a fiação da recuperação está no lugar (main.tsx escuta o
//     evento e adota o token renovado; o login mostra o aviso).
//
// Rodar: npx tsx src/sessaoExpirada401.test.ts
// ─────────────────────────────────────────────────────────────────────────────
import "fake-indexeddb/auto";
import { readFileSync } from "fs";
import { join } from "path";

const g: any = globalThis;
g.window = Object.assign(new EventTarget(), { location: { origin: "http://x", search: "" } });
const store = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => { store.set(k, String(v)); },
  removeItem: (k: string) => { store.delete(k); },
};
try { Object.defineProperty(g, "navigator", { value: { onLine: true }, configurable: true }); } catch {}

let falhas = 0;
let total = 0;
const t = (nome: string, cond: boolean) => {
  total++;
  console.info((cond ? "ok   " : "FALHA ") + nome);
  if (!cond) falhas++;
};

const R = (b: any, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
let chamadas: { url: string; init: any }[] = [];
let responder: (url: string, init: any) => Response = () => R({ ok: true });
g.fetch = async (u: any, o: any = {}) => {
  chamadas.push({ url: String(u), init: o });
  return responder(String(u), o);
};

(async () => {
  const { authFetch, EVENTO_SESSAO_EXPIRADA } = await import("./lib/authFetch");
  const { dbService, ErroSessaoExpirada } = await import("./dbService");

  let avisos = 0;
  g.window.addEventListener(EVENTO_SESSAO_EXPIRADA, () => { avisos++; });

  // ── 1) 401 com token guardado → avisa UMA vez por token ──────
  store.set("rumo_auth_token", "token-A");
  responder = () => R({ message: "Unauthorized" }, 401);
  await authFetch("/api/empreendimentos/X/pontos", { method: "PUT", body: "{}" });
  t("401 com token dispara o aviso de sessão expirada", avisos === 1);
  await authFetch("/api/empreendimentos/X/pontos", { method: "PUT", body: "{}" });
  t("segundo 401 com o MESMO token não repete o aviso", avisos === 1);
  store.set("rumo_auth_token", "token-B");
  await authFetch("/api/empreendimentos/X/pontos", { method: "PUT", body: "{}" });
  t("token novo expirando avisa de novo", avisos === 2);

  // ── 2) Sem token / login recusado → NÃO avisa ────────────────
  store.delete("rumo_auth_token"); store.delete("token");
  await authFetch("/api/empreendimentos/X/pontos", { method: "PUT", body: "{}" });
  t("401 sem token guardado não avisa (fluxo público intacto)", avisos === 2);
  store.set("rumo_auth_token", "token-C");
  await authFetch("/api/auth/login", { method: "POST", body: "{}" });
  t("401 do próprio login (senha errada) não avisa", avisos === 2);

  // ── 3) Salvar pontos com 401 → ErroSessaoExpirada, sem retry ─
  store.set("rumo_auth_token", "token-D");
  responder = () => R({ message: "Unauthorized" }, 401);
  chamadas = [];
  const erro401: any = await dbService
    .salvarPontosEmpreendimento("DEV1", [{ quadra: "8", lote: "12", status: "reservado" }], 3)
    .then(() => null)
    .catch((e: any) => e);
  t("salvar pontos com 401 lança ErroSessaoExpirada", erro401 instanceof ErroSessaoExpirada);
  t("a mensagem diz o que fazer (sessão expirou/faça login)", /sessão expirou/i.test(erro401?.message || "") && /login/i.test(erro401?.message || ""));
  const puts401 = chamadas.filter((c) => c.init?.method === "PUT");
  t("401 NÃO é retentado com o token morto (1 chamada só)", puts401.length === 1);

  // ── 4) Salvar pontos autenticado passa, com o cabeçalho ──────
  store.set("rumo_auth_token", "token-valido");
  responder = (_url, init) => {
    const h = new Headers(init?.headers);
    return h.get("Authorization") === "Bearer token-valido"
      ? R({ ok: true, _versao: 4 })
      : R({ message: "Unauthorized" }, 401);
  };
  chamadas = [];
  const versao = await dbService.salvarPontosEmpreendimento("DEV1", [{ quadra: "8", lote: "12", status: "reservado" }], 3);
  t("salvar pontos autenticado grava e devolve a versão nova", versao === 4);
  const putOk = chamadas.find((c) => c.init?.method === "PUT");
  t("a gravação foi pro endpoint dos pontos", !!putOk && putOk.url.includes("/api/empreendimentos/DEV1/pontos"));
  t("o cabeçalho Authorization foi junto", new Headers(putOk?.init?.headers).get("Authorization") === "Bearer token-valido");

  // ── 5) Fiação da recuperação (estrutura) ──────────────────────
  const raiz = process.cwd();
  const main = readFileSync(join(raiz, "src/main.tsx"), "utf-8");
  const auth = readFileSync(join(raiz, "src/auth.tsx"), "utf-8");
  t("main.tsx escuta o evento de sessão expirada", main.includes("EVENTO_SESSAO_EXPIRADA") && main.includes("addEventListener(EVENTO_SESSAO_EXPIRADA"));
  t("main.tsx limpa o token e mostra o aviso ao expirar", main.includes("setAvisoSessao(true)") && main.includes("avisoSessao={avisoSessao}"));
  t("main.tsx adota o token renovado da revalidação", main.includes("user?.token") && main.includes("setAuthToken(user.token)"));
  t("a tela de login mostra o aviso de sessão expirada", auth.includes("avisoSessao") && auth.includes("Sua sessão expirou"));

  console.info(`\n${total - falhas}/${total} verificações passaram`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
