// ─────────────────────────────────────────────────────────────────────────────
// Teste da ORDEM DOS BLOCOS do Monitoramento (pedido do Rafael,
// 29/12/2026) sobre server/monitoramentoWebhook.ts.
// Rodar com:  npx tsx server/ordemBlocosMonitoramento.test.ts
//
// A ordem é DE CADA usuário, salva no servidor: este teste faz o
// caminho inteiro nas rotas reais —
//   POST /monitoramento/central/config { ordemBlocos }
//   GET  /monitoramento/central → devolve a ordem de quem pediu
// e prova: salva e "reabre" igual; um usuário não vê a ordem do
// outro; salvar a própria ordem não exige admin (as demais
// configs da rota seguem só do admin); id desconhecido é
// filtrado na normalização; sem login, 401.
// Supabase/Evolution simulados por HTTP, em memória.
// ─────────────────────────────────────────────────────────────────────────────

import fs from "fs";
import http from "http";
import os from "os";
import path from "path";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else { falhas++; console.log(`FAIL  ${nome} ${detalhe}`); }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ordem-blocos-"));
process.chdir(tmp);
process.env.MONITORAMENTO_USER_ID = "11111111-2222-3333-4444-555555555555"; // dono, direto pelo UUID
delete process.env.VITE_SUPABASE_URL;

// ── Supabase simulado (REST mínimo: GET com filtros, POST upsert, PATCH) ──
const db: Record<string, any[]> = {
  app_config: [{ user_id: "shared", data: {} }],
  local_users: [],
  empreendimentos: [],
  mon_marcacoes: [],
  vendas: [],
  mon_mensagens: [],
  mapas_reserva: [],
  mon_grupos: [],
  mon_historico: [],
};

function aplicarFiltros(linhas: any[], params: URLSearchParams): any[] {
  let saida = [...linhas];
  for (const [chave, valor] of params.entries()) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(chave)) continue;
    if (valor.startsWith("eq.")) {
      const alvo = valor.slice(3);
      saida = saida.filter((l) => String(l[chave] ?? "") === alvo);
    } else if (valor.startsWith("gte.")) {
      const alvo = valor.slice(4);
      saida = saida.filter((l) => String(l[chave] ?? "") >= alvo);
    } else if (valor.startsWith("in.(") && valor.endsWith(")")) {
      const alvos = valor.slice(4, -1).split(",");
      saida = saida.filter((l) => alvos.includes(String(l[chave] ?? "")));
    }
  }
  const ordem = params.get("order");
  if (ordem) {
    const [campo, dir] = ordem.split(".");
    saida.sort((a, b) => dir === "desc"
      ? String(b[campo] ?? "").localeCompare(String(a[campo] ?? ""))
      : String(a[campo] ?? "").localeCompare(String(b[campo] ?? "")));
  }
  const limite = Number(params.get("limit"));
  if (limite > 0) saida = saida.slice(0, limite);
  return saida;
}

const stubSupabase = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://x");
  const json = (obj: any, code = 200) => {
    res.writeHead(code, { "content-type": "application/json" });
    res.end(typeof obj === "string" ? obj : JSON.stringify(obj));
  };
  const lerCorpoBruto = () => new Promise<Buffer>((resolve) => {
    const partes: Buffer[] = [];
    req.on("data", (c) => partes.push(c as Buffer));
    req.on("end", () => resolve(Buffer.concat(partes)));
  });
  (async () => {
    if (url.pathname === "/auth/v1/admin/users") return json({ users: [] });
    const m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!m) return json({ erro: "rota desconhecida" }, 404);
    const tabela = m[1];
    if (!db[tabela]) return json({ erro: "tabela desconhecida" }, 404);
    if (req.method === "GET") {
      const linhas = aplicarFiltros(db[tabela], url.searchParams);
      const accept = String(req.headers.accept || "");
      if (accept.includes("vnd.pgrst.object")) {
        if (!linhas.length) return json({ code: "PGRST116", details: "0 rows", message: "JSON object requested, no rows" }, 406);
        return json(linhas[0]);
      }
      return json(linhas);
    }
    if (req.method === "POST") {
      const corpo = JSON.parse((await lerCorpoBruto()).toString() || "{}");
      const itens = Array.isArray(corpo) ? corpo : [corpo];
      const onConflict = url.searchParams.get("on_conflict") || "id";
      const prefer = String(req.headers.prefer || "");
      const ignorar = prefer.includes("resolution=ignore-duplicates");
      for (const item of itens) {
        if (!item.id && tabela.startsWith("mon_")) item.id = `auto-${db[tabela].length + 1}-${Date.now()}`;
        const chavesConflito = onConflict.split(",");
        const idx = db[tabela].findIndex((l) => chavesConflito.every((k) => String(l[k] ?? "") === String(item[k] ?? "")));
        if (idx >= 0) { if (!ignorar) db[tabela][idx] = { ...db[tabela][idx], ...item }; }
        else db[tabela].push({ ...item });
      }
      if (prefer.includes("return=representation")) return json(itens, 201);
      res.writeHead(201);
      return res.end();
    }
    if (req.method === "PATCH") {
      const corpo = JSON.parse((await lerCorpoBruto()).toString() || "{}");
      for (const l of aplicarFiltros(db[tabela], url.searchParams)) Object.assign(l, corpo);
      res.writeHead(204);
      return res.end();
    }
    return json({ erro: "metodo" }, 405);
  })();
});
await new Promise<void>((r) => stubSupabase.listen(0, r));
const supaPorta = (stubSupabase.address() as any).port;
process.env.SUPABASE_URL = `http://127.0.0.1:${supaPorta}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-de-teste";

// Evolution fora do ar de propósito: nada da ordem depende dela.
const stubEvo = http.createServer((_req, res) => {
  res.writeHead(500, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "evolution fora do ar no teste" }));
});
await new Promise<void>((r) => stubEvo.listen(0, r));
process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(stubEvo.address() as any).port}`;
process.env.EVOLUTION_API_KEY = "chave-de-teste";
process.env.EVOLUTION_INSTANCE_NAME = "monitoramento";

// ── App sob teste ────────────────────────────────────────────
const express = (await import("express")).default;
const { createMonitoramentoRouter } = await import("./monitoramentoWebhook.js");
const USUARIOS: Record<string, any> = {
  "u-admin": { id: "u-admin", email: "admin@teste.local", isAdmin: true },
  "u-comum": { id: "u-comum", email: "comum@teste.local", isAdmin: false },
};
const app = express();
app.use(express.json({ limit: "25mb" }));
app.use("/api", createMonitoramentoRouter((req: any) => USUARIOS[req.headers["x-user-id"] as string] ?? null));
const servidor = await new Promise<http.Server>((r) => { const s = app.listen(0, () => r(s)); });
const base = `http://127.0.0.1:${(servidor.address() as any).port}/api`;

async function chamar(metodo: string, caminho: string, opts: { usuario?: string; corpo?: any } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.usuario) headers["x-user-id"] = opts.usuario;
  const r = await fetch(`${base}${caminho}`, { method: metodo, headers, body: opts.corpo ? JSON.stringify(opts.corpo) : undefined });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}
const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── O caminho inteiro ────────────────────────────────────────
const semLogin = await chamar("GET", "/monitoramento/central");
teste("1. sem login, a Central responde 401", semLogin.status === 401, `veio ${semLogin.status}`);

const antes = await chamar("GET", "/monitoramento/central", { usuario: "u-admin" });
teste("2. sem ordem salva, o payload traz ordemBlocos vazia (vale a padrão)",
  antes.status === 200 && igual(antes.j?.ordemBlocos, []), `status=${antes.status} ordem=${JSON.stringify(antes.j?.ordemBlocos)}`);

const salvou = await chamar("POST", "/monitoramento/central/config", { usuario: "u-admin", corpo: { ordemBlocos: ["mapa", "horarios", "ranking"] } });
teste("3. o admin salva a ordem dele", salvou.status === 200 && salvou.j?.ok === true, `status=${salvou.status}`);

const reabriu = await chamar("GET", "/monitoramento/central", { usuario: "u-admin" });
teste("4. reabrindo, a ordem dele volta igual do servidor",
  reabriu.status === 200 && igual(reabriu.j?.ordemBlocos, ["mapa", "horarios", "ranking"]),
  `ordem=${JSON.stringify(reabriu.j?.ordemBlocos)}`);

const outro = await chamar("GET", "/monitoramento/central", { usuario: "u-comum" });
teste("5. outro usuário não vê a ordem do admin (a dele segue vazia)",
  outro.status === 200 && igual(outro.j?.ordemBlocos, []), `ordem=${JSON.stringify(outro.j?.ordemBlocos)}`);

const salvouComum = await chamar("POST", "/monitoramento/central/config", { usuario: "u-comum", corpo: { ordemBlocos: ["grupos", "mapa"] } });
teste("6. usuário comum salva a PRÓPRIA ordem (não precisa ser admin)",
  salvouComum.status === 200 && salvouComum.j?.ok === true, `status=${salvouComum.status}`);

const comumReabriu = await chamar("GET", "/monitoramento/central", { usuario: "u-comum" });
const adminReabriu = await chamar("GET", "/monitoramento/central", { usuario: "u-admin" });
teste("7. cada um fica com a sua: comum [grupos, mapa], admin intacto",
  igual(comumReabriu.j?.ordemBlocos, ["grupos", "mapa"]) && igual(adminReabriu.j?.ordemBlocos, ["mapa", "horarios", "ranking"]),
  `comum=${JSON.stringify(comumReabriu.j?.ordemBlocos)} admin=${JSON.stringify(adminReabriu.j?.ordemBlocos)}`);

const lixo = await chamar("POST", "/monitoramento/central/config", { usuario: "u-admin", corpo: { ordemBlocos: ["mapa", "xyz", "mapa", 7, null] } });
const depoisDoLixo = await chamar("GET", "/monitoramento/central", { usuario: "u-admin" });
teste("8. id desconhecido/repetido é filtrado ao salvar",
  lixo.status === 200 && igual(depoisDoLixo.j?.ordemBlocos, ["mapa"]), `ordem=${JSON.stringify(depoisDoLixo.j?.ordemBlocos)}`);

const ajustesComum = await chamar("POST", "/monitoramento/central/config", { usuario: "u-comum", corpo: { ajustes: { rankingPerde: false } } });
teste("9. as DEMAIS configs da rota seguem só do admin",
  ajustesComum.status === 403 || ajustesComum.status === 401, `status=${ajustesComum.status}`);

const gravado = (db.app_config[0].data as any)?.monitorOrdemBlocos;
teste("10. no banco, a ordem mora por usuário (mapa id → ordem)",
  igual(gravado?.["u-admin"], ["mapa"]) && igual(gravado?.["u-comum"], ["grupos", "mapa"]),
  JSON.stringify(gravado));

console.log(`\n${total - falhas}/${total} passaram`);
servidor.close();
stubSupabase.close();
stubEvo.close();
if (falhas) process.exit(1);
