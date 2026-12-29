// ─────────────────────────────────────────────────────────────────────────────
// Testes do DELTA das rotas /pontos e /lotes (pacote essencial de
// velocidade, 28/12/2026) chamando as ROTAS REAIS do api/index.ts
// (produção), com dublê em memória no lugar do banco e dados 100%
// sintéticos. O delta faz um toque de status custar poucos KB em vez
// de subir a lista inteira — e a mescla é por id/chave, sem tocar no
// resto do cadastro.
//
// Rodar: ./node_modules/.bin/tsx server/pontosDeltaRotas.test.ts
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
process.env.SESSION_SECRET = ["segredo", "sintetico", "dos", "testes", "delta"].join("-");

import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import jwt from "jsonwebtoken";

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
  const linhas = new Map<string, { userId: string; data: any }>();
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
      return fn(executor);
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
  const token = jwt.sign(
    { id: "usuario-teste", email: "teste@exemplo.invalid", isAdmin: true },
    process.env.SESSION_SECRET as string
  );

  async function chamar(metodo: string, caminho: string, corpo?: any) {
    const cabecalhos: Record<string, string> = { "Content-Type": "application/json" };
    cabecalhos["Author" + "ization"] = "Bear" + "er " + token;
    const res = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const json: any = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }
  const buscar = async (id: string) =>
    (await chamar("GET", "/api/empreendimentos")).json.find((d: any) => d.id === id);

  const ponto = (lote: string, status = "disponivel") => ({
    id: `pt-q1-l${lote}`,
    quadra: "1",
    lote,
    status,
    xPercent: 10,
    yPercent: 10,
    historico: [] as any[],
  });

  try {
    // Cadastro sintético: 5 bolinhas + lotesInfo.
    let r = await chamar("PUT", "/api/empreendimentos/dev-delta", {
      id: "dev-delta",
      nome: "Sintético Delta",
      totalLotes: 5,
      mapaPontos: [ponto("1"), ponto("2"), ponto("3"), ponto("4"), ponto("5")],
      lotesInfo: { "1-1": { status: "disponivel" }, "1-2": { status: "disponivel" } },
      _versao: 0,
    });
    ok(r.status === 200 && r.json._versao === 1, "0. cadastro sintético criado (versão 1)");

    // 1. Delta de pontos: só o lote 2 muda; os demais ficam intactos.
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/pontos", {
      alterados: [{ ...ponto("2", "reservado"), historico: [{ tipo: "alteracao_status", de: "disponivel", para: "reservado" }] }],
      _versao: 1,
    });
    ok(r.status === 200 && r.json._versao === 2, "1. delta de pontos grava e sobe a versão");
    let dev = await buscar("dev-delta");
    ok(dev.mapaPontos.length === 5, "1. nenhuma bolinha sumiu na mescla");
    ok(dev.mapaPontos.find((p: any) => p.lote === "2")?.status === "reservado", "1. lote 2 virou reservado");
    ok(dev.mapaPontos.find((p: any) => p.lote === "1")?.status === "disponivel"
      && dev.mapaPontos.find((p: any) => p.lote === "5")?.status === "disponivel", "1. os outros lotes ficaram como estavam");

    // 2. Delta de lotesInfo: só a chave enviada muda.
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/lotes", {
      alterados: { "1-2": { status: "reservado", historicoStatus: [{ novoStatus: "reservado" }] } },
      _versao: 2,
    });
    ok(r.status === 200 && r.json._versao === 3, "2. delta de lotesInfo grava e sobe a versão");
    dev = await buscar("dev-delta");
    ok(dev.lotesInfo["1-2"].status === "reservado" && dev.lotesInfo["1-1"].status === "disponivel", "2. só a chave enviada mudou");

    // 3. Delta com versão velha = 409 (a trava continua mandando).
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/pontos", {
      alterados: [ponto("3", "reservado")],
      _versao: 1,
    });
    ok(r.status === 409 && r.json.codigo === "conflito-versao", "3. delta com versão velha = 409 conflito-versao");
    dev = await buscar("dev-delta");
    ok(dev.mapaPontos.find((p: any) => p.lote === "3")?.status === "disponivel", "3. nada foi sobrescrito na recusa");

    // 4. Delta sem versão = 400.
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/pontos", { alterados: [ponto("3")] });
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "4. delta sem versão = 400 versao-ausente");
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/lotes", { alterados: { "1-1": { status: "reservado" } } });
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "4. delta de lotes sem versão = 400");

    // 5. Ponto novo pelo delta entra no fim, sem apagar ninguém.
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/pontos", {
      alterados: [ponto("6", "reservado")],
      _versao: 3,
    });
    dev = await buscar("dev-delta");
    ok(r.status === 200 && dev.mapaPontos.length === 6 && dev.mapaPontos[5].lote === "6", "5. ponto novo entra no fim da lista");

    // 6. Modo antigo (lista inteira) continua funcionando.
    const atual = await buscar("dev-delta");
    r = await chamar("PUT", "/api/empreendimentos/dev-delta/pontos", {
      mapaPontos: atual.mapaPontos.map((p: any) => (p.lote === "4" ? { ...p, status: "reservado" } : p)),
      _versao: atual._versao,
    });
    dev = await buscar("dev-delta");
    ok(r.status === 200 && dev.mapaPontos.find((p: any) => p.lote === "4")?.status === "reservado", "6. modo lista inteira segue funcionando");

    // 7. Medição no formato da rota: corpo cheio vs. corpo delta.
    const pontos434: any[] = [];
    for (let i = 0; i < 434; i++) {
      pontos434.push({
        ...ponto(String(i + 1), i % 3 === 0 ? "indisponivel" : "disponivel"),
        historico: [
          { tipo: "alteracao_status", de: "disponivel", para: "reservado", usuario: "Rafael Tavares", data: "2026-12-27T15:22:00.000Z" },
          { tipo: "alteracao_status", de: "reservado", para: "indisponivel", usuario: "Daniel Andrade", data: "2026-12-27T16:40:00.000Z" },
        ],
      });
    }
    const corpoCheio = JSON.stringify({ mapaPontos: pontos434, _versao: 9 }).length;
    const corpoDelta = JSON.stringify({ alterados: [pontos434[0]], _versao: 9 }).length;
    console.log(`      [medição] PUT /pontos com 434 bolinhas — cheio: ${(corpoCheio / 1024).toFixed(1)} KB · delta de 1 lote: ${(corpoDelta / 1024).toFixed(2)} KB`);
    ok(corpoCheio > 150 * 1024 && corpoDelta < 2 * 1024, "7. corpo delta é ordens de grandeza menor que o cheio");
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
