// ─────────────────────────────────────────────────────────────────────────────
// Correção do "Erro 401" ao salvar a situação dos lotes (28/12/2026)
// — o outro lado, nas ROTAS REAIS do api/index.ts (produção), com
// dublê em memória no lugar do banco e dados 100% sintéticos:
//
//  1. PUT /api/empreendimentos/:id/pontos SEM token → 401 (a
//     autenticação NÃO foi enfraquecida);
//  2. com token EXPIRADO → 401; com token lixo → 401;
//  3. com token válido, o salvamento da situação passa (200) e fica;
//  4. GET /api/auth/user autenticado devolve um token RENOVADO
//     (renovação deslizante) — e o token renovado salva de verdade;
//  5. GET /api/auth/user sem token → 401 (renovação não cria acesso).
//
// Nenhuma credencial real: o segredo de sessão é inventado aqui e as
// variáveis de banco são removidas antes do import.
//
// Rodar: ./node_modules/.bin/tsx server/sessaoPontos401.test.ts
// ─────────────────────────────────────────────────────────────────────────────

for (const chave of [
  "DATABASE_URL",
  "SUPABASE_URL",
  "VITE_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "VITE_SUPABASE_ANON_KEY",
  "SUPABASE_ANON_KEY",
  "SUPABASE_KEY",
]) {
  delete process.env[chave];
}
process.env.SESSION_SECRET = "<redacted>";

import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import jwt from "jsonwebtoken";

// Importar o api/index.ts semeia data/local_users.json (efeito
// colateral antigo do localUsersService): guarda o conteúdo pra
// restaurar no fim e o teste não sujar a árvore.
const arquivoUsuarios = join(process.cwd(), "data", "local_users.json");
const usuariosAntes = existsSync(arquivoUsuarios)
  ? readFileSync(arquivoUsuarios, "utf-8")
  : null;
import type { ExecutorEmpreendimentos } from "./empreendimentoVersao.js";

let falhas = 0;
let total = 0;
function ok(cond: boolean, nome: string) {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome}`);
  }
}

function criarExecutorMemoriaTeste(): ExecutorEmpreendimentos {
  let linhas = new Map<string, { userId: string; data: any }>();
  const clone = (v: any) => JSON.parse(JSON.stringify(v));
  const executor: ExecutorEmpreendimentos = {
    async ler(id, userId) {
      const linha = linhas.get(id);
      return linha && linha.userId === userId ? clone(linha.data) : null;
    },
    async listar(userId) {
      return Array.from(linhas.entries())
        .filter(([, l]) => l.userId === userId)
        .map(([id, l]) => ({ id, data: clone(l.data) }));
    },
    async atualizarSeVersao(id, userId, versaoEsperada, dados) {
      const linha = linhas.get(id);
      if (!linha || linha.userId !== userId) return 0;
      const atual = Number.isInteger(linha.data?._versao) ? linha.data._versao : 0;
      if (atual !== versaoEsperada) return 0;
      linhas.set(id, { userId, data: clone(dados) });
      return 1;
    },
    async inserir(id, userId, dados) {
      if (linhas.has(id)) return false;
      linhas.set(id, { userId, data: clone(dados) });
      return true;
    },
    async excluir(id, userId) {
      const linha = linhas.get(id);
      if (!linha || linha.userId !== userId) return 0;
      linhas.delete(id);
      return 1;
    },
    async transacao(fn) {
      const snapshot = new Map(
        Array.from(linhas.entries()).map(([id, l]) => [
          id,
          { userId: l.userId, data: clone(l.data) },
        ])
      );
      try {
        return await fn(executor);
      } catch (e) {
        linhas = snapshot;
        throw e;
      }
    },
  };
  return executor;
}

async function main() {
  const api = await import("../api/index.js");
  const app = api.default;
  api.definirExecutorEmpreendimentosParaTeste(criarExecutorMemoriaTeste());

  const servidor = app.listen(0);
  await new Promise<void>((resolve) => servidor.once("listening", resolve));
  const porta = (servidor.address() as any).port;
  const base = `http://127.0.0.1:${porta}`;
  const segredo = process.env.SESSION_SECRET as string;
  const tokenValido = jwt.sign(
    { id: "usuario-teste", email: "teste@exemplo.invalid", isAdmin: true },
    segredo,
    { expiresIn: "7d" }
  );
  const tokenExpirado = jwt.sign(
    { id: "usuario-teste", email: "teste@exemplo.invalid", isAdmin: true },
    segredo,
    { expiresIn: "-1h" }
  );

  async function chamar(metodo: string, caminho: string, corpo?: any, token?: string | null) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const json: any = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  const ponto = (lote: string, status = "disponivel") => ({
    id: `pt-q8-l${lote}`,
    quadra: "8",
    lote,
    status,
    xPercent: 10,
    yPercent: 10,
    historico: [],
  });
  const devSintetico = {
    id: "dev-401",
    nome: "Sintético 401",
    totalLotes: 1,
    lotesVendidos: 0,
    mapaPontos: [ponto("12", "indisponivel")],
    lotesInfo: {},
    _versao: 0,
  };

  try {
    // Cadastro criado COM autenticação (base dos salvamentos).
    let r = await chamar("PUT", "/api/empreendimentos/dev-401", devSintetico, tokenValido);
    ok(r.status === 200 && r.json._versao === 1, "base: cadastro sintético criado com token válido");

    // 1. Sem token → 401.
    r = await chamar("PUT", "/api/empreendimentos/dev-401/pontos", { mapaPontos: [ponto("12", "reservado")], _versao: 1 }, null);
    ok(r.status === 401, "1. salvar situação SEM token continua barrado (401)");

    // 2. Token expirado e token lixo → 401.
    r = await chamar("PUT", "/api/empreendimentos/dev-401/pontos", { mapaPontos: [ponto("12", "reservado")], _versao: 1 }, tokenExpirado);
    ok(r.status === 401, "2. salvar situação com token EXPIRADO é barrado (401) — era este o erro do print");
    r = await chamar("PUT", "/api/empreendimentos/dev-401/pontos", { mapaPontos: [ponto("12", "reservado")], _versao: 1 }, "token.lixo.qualquer");
    ok(r.status === 401, "2. salvar situação com token inválido é barrado (401)");

    // Nada mudou com as tentativas barradas.
    const lista = (await chamar("GET", "/api/empreendimentos", undefined, tokenValido)).json;
    const dev = (lista as any[]).find((d: any) => d.id === "dev-401");
    ok(dev?.mapaPontos?.[0]?.status === "indisponivel" && dev?._versao === 1,
      "2. as tentativas barradas não alteraram nada (bolinha segue vendida, versão 1)");

    // 3. Token válido → o salvamento da situação passa e fica.
    r = await chamar("PUT", "/api/empreendimentos/dev-401/pontos", { mapaPontos: [ponto("12", "reservado")], _versao: 1 }, tokenValido);
    ok(r.status === 200 && r.json._versao === 2, "3. salvar situação AUTENTICADO passa (200, versão 2)");
    const lista2 = (await chamar("GET", "/api/empreendimentos", undefined, tokenValido)).json;
    const dev2 = (lista2 as any[]).find((d: any) => d.id === "dev-401");
    ok(dev2?.mapaPontos?.[0]?.status === "reservado", "3. o lote Q8 L12 ficou como reservado no servidor");

    // 4. Renovação deslizante: /api/auth/user devolve token novo,
    //    e o token novo salva de verdade.
    r = await chamar("GET", "/api/auth/user", undefined, tokenValido);
    ok(r.status === 200 && typeof r.json.token === "string" && r.json.token.length > 0,
      "4. /api/auth/user autenticado devolve o token renovado");
    const renovado = r.json.token as string;
    let decodificado: any = null;
    try { decodificado = jwt.verify(renovado, segredo); } catch {}
    ok(!!decodificado?.id && decodificado.id === "usuario-teste", "4. o token renovado é válido e do mesmo usuário");
    r = await chamar("PUT", "/api/empreendimentos/dev-401/pontos", { mapaPontos: [ponto("12", "disponivel")], _versao: 2 }, renovado);
    ok(r.status === 200 && r.json._versao === 3, "4. salvar com o token RENOVADO passa (200, versão 3)");

    // 5. Sem token, /api/auth/user segue 401: renovação não cria acesso.
    r = await chamar("GET", "/api/auth/user", undefined, null);
    ok(r.status === 401 && !r.json.token, "5. /api/auth/user sem token continua 401, sem token novo");
    r = await chamar("GET", "/api/auth/user", undefined, tokenExpirado);
    ok(r.status === 401 && !r.json.token, "5. /api/auth/user com token expirado continua 401, sem renovação");
  } finally {
    servidor.close();
    api.definirExecutorEmpreendimentosParaTeste(null);
    if (usuariosAntes !== null) writeFileSync(arquivoUsuarios, usuariosAntes, "utf-8");
  }

  console.log(`\n${total - falhas}/${total} testes passaram`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
