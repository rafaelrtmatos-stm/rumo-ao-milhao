// ─────────────────────────────────────────────────────────────────────────────
// Teste da rota da MINUTA — POST /api/empreendimentos/:id/minuta do
// api/index.ts (produção), com dublês em memória (executor e Storage)
// e dados 100% sintéticos. Nenhuma credencial real.
// Rodar: ./node_modules/.bin/tsx server/minutaRota.test.ts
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
process.env.SESSION_SECRET = ["segredo", "sintetico", "da", "minuta"].join("-");

import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import jwt from "jsonwebtoken";

const arquivoUsuarios = join(process.cwd(), "data", "local_users.json");
const usuariosAntes = existsSync(arquivoUsuarios)
  ? readFileSync(arquivoUsuarios, "utf-8")
  : null;
import type { ExecutorEmpreendimentos } from "./empreendimentoVersao.js";
import type { StorageUploader } from "./mapaImagemServidor.js";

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

function criarStorageFalso(): StorageUploader & { objetos: Map<string, Buffer> } {
  const objetos = new Map<string, Buffer>();
  return {
    objetos,
    async upload(path, buffer) {
      objetos.set(path, Buffer.from(buffer));
      return { error: null };
    },
    getPublicUrl(path) {
      return { data: { publicUrl: `https://exemplo.invalid/storage/v1/object/public/mapas/${path}` } };
    },
  };
}

const pdfBytes = Buffer.from("%PDF-1.4\nminuta sintetica de teste", "latin1");
const pdfDataUrl = `data:application/pdf;base64,${pdfBytes.toString("base64")}`;
const pngDataUrl = `data:image/png;base64,${Buffer.from("89504e47", "hex").toString("base64")}`;
const pdfFalsoDataUrl = `data:application/pdf;base64,${Buffer.from("isto nao e um pdf").toString("base64")}`;

async function main() {
  const api = await import("../api/index.js");
  const app = api.default;
  api.definirExecutorEmpreendimentosParaTeste(criarExecutorMemoriaTeste());
  const storage = criarStorageFalso();
  api.definirStorageMinutaParaTeste(storage);

  const servidor = app.listen(0);
  await new Promise<void>((resolve) => servidor.once("listening", resolve));
  const porta = (servidor.address() as any).port;
  const base = `http://127.0.0.1:${porta}`;
  const token = jwt.sign(
    { id: "usuario-teste", email: "teste@exemplo.invalid", isAdmin: true },
    process.env.SESSION_SECRET as string
  );

  async function chamar(metodo: string, caminho: string, corpo?: any, comToken = true) {
    const res = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        "Content-Type": "application/json",
        ...(comToken ? { Authorization: "Bearer " + token } : {}),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const json: any = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  try {
    // Cadastro sintético pela rota normal (nasce na versão 1).
    let r = await chamar("PUT", "/api/empreendimentos/dev-minuta", {
      id: "dev-minuta",
      nome: "Sintético Minuta",
      totalLotes: 1,
      lotesVendidos: 0,
      mapaPontos: [],
      lotesInfo: {},
      _versao: 0,
    });
    ok(r.status === 200 && r.json._versao === 1, "cadastro sintético criado");

    // 1. Upload de PDF válido.
    r = await chamar("POST", "/api/empreendimentos/dev-minuta/minuta", {
      arquivo: pdfDataUrl,
      nome: "MINUTA SINTETICA.pdf",
    });
    ok(r.status === 200, "1. upload de PDF válido responde 200");
    ok(
      typeof r.json.url === "string" && r.json.url.includes("/mapas/minutas/"),
      "1. devolve a URL pública no bucket mapas, prefixo minutas/"
    );
    ok(
      typeof r.json.path === "string" && r.json.path.startsWith("minutas/dev-minuta_minuta_"),
      "1. devolve o caminho do objeto"
    );
    ok(r.json.nome === "MINUTA SINTETICA.pdf" && r.json.tamanho === pdfBytes.length, "1. devolve nome e tamanho");
    ok(
      storage.objetos.get(r.json.path)?.equals(pdfBytes) === true,
      "1. os bytes guardados no Storage são os do PDF"
    );
    const refMinuta = {
      url: r.json.url,
      path: r.json.path,
      nome: r.json.nome,
      tamanho: r.json.tamanho,
      atualizadaEm: r.json.atualizadaEm,
    };

    // 2. A rota NÃO mexe no cadastro: a referência só entra ao salvar.
    let lista = (await chamar("GET", "/api/empreendimentos")).json;
    let dev = lista.find((d: any) => d.id === "dev-minuta");
    ok(dev && !("minuta" in dev && dev.minuta), "2. cadastro segue sem minuta até o formulário salvar");

    // 3. Salvando o cadastro com a referência (PUT normal), ela fica.
    r = await chamar("PUT", "/api/empreendimentos/dev-minuta", { ...dev, minuta: refMinuta });
    ok(r.status === 200, "3. salvar o cadastro com a referência responde 200");
    lista = (await chamar("GET", "/api/empreendimentos")).json;
    dev = lista.find((d: any) => d.id === "dev-minuta");
    ok(
      dev?.minuta?.url === refMinuta.url && dev?.minuta?.nome === "MINUTA SINTETICA.pdf",
      "3. a minuta aparece no cadastro salvo"
    );

    // 4. Remoção pela tela = salvar com minuta null.
    r = await chamar("PUT", "/api/empreendimentos/dev-minuta", { ...dev, minuta: null });
    lista = (await chamar("GET", "/api/empreendimentos")).json;
    dev = lista.find((d: any) => d.id === "dev-minuta");
    ok(r.status === 200 && !dev?.minuta, "4. salvar com minuta null remove a referência");

    // 5. Arquivo que não é PDF é recusado em palavras simples.
    r = await chamar("POST", "/api/empreendimentos/dev-minuta/minuta", { arquivo: pngDataUrl, nome: "foto.png" });
    ok(r.status === 400 && /PDF/.test(r.json.error || ""), "5. imagem no lugar da minuta → 400 avisando que é PDF");
    r = await chamar("POST", "/api/empreendimentos/dev-minuta/minuta", { arquivo: pdfFalsoDataUrl, nome: "falso.pdf" });
    ok(r.status === 400, "5. conteúdo que não é PDF (só o nome) → 400");

    // 6. Empreendimento inexistente → 404.
    r = await chamar("POST", "/api/empreendimentos/dev-que-nao-existe/minuta", { arquivo: pdfDataUrl, nome: "x.pdf" });
    ok(r.status === 404, "6. empreendimento inexistente → 404");

    // 7. Sem login → 401.
    r = await chamar("POST", "/api/empreendimentos/dev-minuta/minuta", { arquivo: pdfDataUrl, nome: "x.pdf" }, false);
    ok(r.status === 401, "7. sem autenticação → 401");

    // 8. Storage fora do ar → 502 com aviso.
    api.definirStorageMinutaParaTeste(null);
    r = await chamar("POST", "/api/empreendimentos/dev-minuta/minuta", { arquivo: pdfDataUrl, nome: "x.pdf" });
    ok(r.status === 502 && /não foi guardada/.test(r.json.error || ""), "8. sem Storage → 502 avisando que não guardou");
    api.definirStorageMinutaParaTeste(storage);
  } finally {
    servidor.close();
    api.definirExecutorEmpreendimentosParaTeste(null);
    api.definirStorageMinutaParaTeste(null);
    if (usuariosAntes !== null) writeFileSync(arquivoUsuarios, usuariosAntes, "utf-8");
  }

  console.log(`\n${total - falhas}/${total} testes passaram`);
  if (falhas > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
