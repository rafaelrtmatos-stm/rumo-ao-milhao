// ─────────────────────────────────────────────────────────────────────────────
// Teste da ETAPA 1 — REVISÃO (25/12/2026) — ROTAS REAIS de
// api/index.ts (o arquivo que a PRODUÇÃO roda na Vercel):
//
// Sobe o app Express de api/index.ts de verdade e chama as
// rotas por HTTP, com a camada de banco (drizzle) trocada por
// um dublê em memória pela costura __definirDbParaTeste —
// NADA toca o banco real e os dados são 100% sintéticos.
//
// Cenários pedidos na revisão:
//   1. uma tela trocando 3 lotes SEGUIDOS (três gravações em
//      sequência, adotando a versão devolvida — tudo passa,
//      sem autoconflito);
//   2. duas telas (a antiga é recusada com 409 e NÃO apaga o
//      que a nova gravou);
//   3. venda (gravação do registro inteiro, como o app faz ao
//      registrar uma venda — PUT /:id com pontos + ficha);
//   4. lista INCOMPLETA no POST (ids faltando NÃO são
//      apagados — salvar nunca apaga);
//   5. lista VAZIA no POST (nada é apagado).
// Extras: sem versão = 400; /mapa com a trava; DELETE segue
// sendo a única via de exclusão.
//
// Rodar: ./node_modules/.bin/tsx server/apiEmpreendimentosRotas.test.ts
// ─────────────────────────────────────────────────────────────────────────────

// Ambiente limpo ANTES de importar o app: sem DATABASE_URL
// (db real não conecta; as rotas de empreendimento usam o
// dublê) e com um segredo de sessão conhecido pro JWT de teste.
delete process.env.DATABASE_URL;
delete process.env.VITE_SUPABASE_URL;
delete process.env.VITE_SUPABASE_ANON_KEY;
delete process.env.SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
process.env.SESSION_SECRET = "segredo-sintetico-de-teste";

import { PgDialect } from "drizzle-orm/pg-core";
import jwt from "jsonwebtoken";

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
const clone = (v: any) => JSON.parse(JSON.stringify(v));

// ── Dublê drizzle em memória ────────────────────────────────
// Implementa a superfície que as rotas de empreendimento usam
// (select/insert/update/delete/transaction) guardando as
// linhas num Map. As condições (eq/and/sql do drizzle) são
// avaliadas renderizando o SQL pela PgDialect e interpretando
// os átomos que as rotas geram — o comportamento observável
// (inclusive a condição data->>'versaoRegistro' do CAS) é o
// mesmo do Postgres.

const dialect = new PgDialect();

function dividirAtomos(sqlTxt: string): string[] {
  const partes: string[] = [];
  let prof = 0;
  let emAspas = false;
  let atual = "";
  for (let i = 0; i < sqlTxt.length; i++) {
    const c = sqlTxt[i];
    if (c === "'") emAspas = !emAspas;
    if (!emAspas) {
      if (c === "(") prof++;
      if (c === ")") prof--;
      if (prof === 0 && sqlTxt.slice(i, i + 5).toLowerCase() === " and ") {
        partes.push(atual);
        atual = "";
        i += 4;
        continue;
      }
    }
    atual += c;
  }
  if (atual.trim()) partes.push(atual);
  return partes.map((p) => p.trim().replace(/^\(+|\)+$/g, "").trim());
}

function avaliarCondicao(cond: any, linha: any): boolean {
  if (!cond) return true;
  const q: any = dialect.sqlToQuery(cond);
  const atomos = dividirAtomos(q.sql);
  return atomos.every((atomo) => {
    let m = atomo.match(/"empreendimentos"\."(id|user_id)"\s*=\s*\$(\d+)/);
    if (m) {
      const valor = m[1] === "id" ? linha.id : linha.userId;
      return valor === q.params[Number(m[2]) - 1];
    }
    m = atomo.match(/"empreendimentos"\."id"\s+in\s*\(([^)]*)\)/i);
    if (m) {
      const idxs = m[1].split(",").map((s) => Number(s.trim().replace("$", "")) - 1);
      return idxs.some((ix) => linha.id === q.params[ix]);
    }
    m = atomo.match(/"empreendimentos"\."data"\s*->>\s*'versaoRegistro'\s*=\s*\$(\d+)/);
    if (m) {
      const atual = linha.data?.versaoRegistro;
      if (atual === undefined || atual === null) return false;
      return String(atual) === String(q.params[Number(m[1]) - 1]);
    }
    if (/"empreendimentos"\."data"\s*->>\s*'versaoRegistro'\s+is\s+null/i.test(atomo)) {
      return linha.data?.versaoRegistro === undefined || linha.data?.versaoRegistro === null;
    }
    throw new Error("Átomo de condição não suportado pelo dublê: " + atomo);
  });
}

function projetar(sel: any, linha: any): any {
  if (!sel) return clone(linha);
  const saida: any = {};
  for (const chave of Object.keys(sel)) {
    if (chave === "id") saida.id = linha.id;
    else if (chave === "userId") saida.userId = linha.userId;
    else if (chave === "data") saida.data = clone(linha.data);
    else saida[chave] = clone(linha[chave]);
  }
  return saida;
}

class FakeDb {
  linhas = new Map<string, any>();
  semear(id: string, userId: string, data: any) {
    this.linhas.set(id, { id, userId, data: clone(data) });
  }
  ler(id: string) {
    const l = this.linhas.get(id);
    return l ? clone(l) : null;
  }
  select(sel?: any) {
    const self = this;
    let cond: any = null;
    const b: any = {
      from(_t: any) { return b; },
      where(c: any) { cond = c; return b; },
      then(res: any, rej: any) {
        try {
          const linhas = [...self.linhas.values()].filter((l) => avaliarCondicao(cond, l));
          res(linhas.map((l) => projetar(sel, l)));
        } catch (e) { rej(e); }
      },
    };
    return b;
  }
  insert(_t: any) {
    const self = this;
    let valores: any = null;
    let modo: "upsert" | "nada" | "simples" = "simples";
    let setUpsert: any = null;
    let querReturning = false;
    const executar = () => {
      const id = String(valores.id);
      const existente = self.linhas.get(id);
      if (existente && modo === "nada") return [];
      if (existente && modo === "upsert") {
        existente.data = clone(setUpsert?.data ?? valores.data);
        return [projetar({ id: true }, existente)];
      }
      if (existente && modo === "simples") {
        throw new Error("duplicate key");
      }
      const nova = { id, userId: valores.userId, data: clone(valores.data) };
      self.linhas.set(id, nova);
      return [projetar({ id: true }, nova)];
    };
    const b: any = {
      values(v: any) { valores = v; return b; },
      onConflictDoUpdate(cfg: any) { modo = "upsert"; setUpsert = cfg?.set; return b; },
      onConflictDoNothing(_cfg: any) { modo = "nada"; return b; },
      returning(_sel: any) { querReturning = true; return b; },
      then(res: any, rej: any) {
        try { res(executar()); } catch (e) { rej(e); }
      },
    };
    return b;
  }
  update(_t: any) {
    const self = this;
    let setObj: any = null;
    let cond: any = null;
    const b: any = {
      set(s: any) { setObj = s; return b; },
      where(c: any) { cond = c; return b; },
      returning(_sel: any) { return b; },
      then(res: any, rej: any) {
        try {
          const afetadas: any[] = [];
          for (const linha of self.linhas.values()) {
            if (avaliarCondicao(cond, linha)) {
              if (setObj?.data !== undefined) linha.data = clone(setObj.data);
              afetadas.push(projetar({ id: true }, linha));
            }
          }
          res(afetadas);
        } catch (e) { rej(e); }
      },
    };
    return b;
  }
  delete(_t: any) {
    const self = this;
    let cond: any = null;
    const b: any = {
      where(c: any) { cond = c; return b; },
      then(res: any, rej: any) {
        try {
          for (const linha of [...self.linhas.values()]) {
            if (avaliarCondicao(cond, linha)) self.linhas.delete(linha.id);
          }
          res(undefined);
        } catch (e) { rej(e); }
      },
    };
    return b;
  }
  async transaction(fn: (tx: any) => Promise<any>) {
    const snapshot = new Map([...this.linhas.entries()].map(([k, v]) => [k, clone(v)]));
    try {
      return await fn(this);
    } catch (e) {
      this.linhas = snapshot;
      throw e;
    }
  }
}

// ── App real + dublê ────────────────────────────────────────

const fake = new FakeDb();
const DEV_A = "dev-teste-a";
const DEV_B = "dev-teste-b";
fake.semear(DEV_A, "shared", {
  id: DEV_A,
  nome: "Empreendimento Sintético A",
  versaoRegistro: 1,
  mapaPontos: [
    { id: "p1", quadra: "1", lote: "1", status: "disponivel" },
    { id: "p2", quadra: "1", lote: "2", status: "disponivel" },
    { id: "p3", quadra: "1", lote: "3", status: "disponivel" },
  ],
  lotesInfo: { "1-1": { status: "disponivel" }, "1-2": { status: "disponivel" }, "1-3": { status: "disponivel" } },
});
fake.semear(DEV_B, "shared", {
  id: DEV_B,
  nome: "Empreendimento Sintético B",
  versaoRegistro: 1,
  mapaPontos: [],
  lotesInfo: {},
});

const apiModule: any = await import("../api/index.js");
const app = apiModule.default;
apiModule.__definirDbParaTeste(fake);

const token = jwt.sign({ id: "usuario-teste", email: "teste@sintetico", isAdmin: true }, process.env.SESSION_SECRET!);
const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

async function chamar(metodo: string, caminho: string, corpo?: any) {
  const res = await fetch(baseUrl + caminho, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

try {
  // Sem token = 401 (a rota é a real, com a autenticação real)
  const semToken = await fetch(baseUrl + "/api/empreendimentos");
  ok(semToken.status === 401, "sem token, a rota real responde 401");

  // ── Cenário 1: uma tela trocando 3 lotes seguidos ─────────
  let versao = 1;
  for (let i = 1; i <= 3; i++) {
    const atual = fake.ler(DEV_A)!.data;
    const pontos = atual.mapaPontos.map((p: any) =>
      p.lote === String(i) ? { ...p, status: "reservado" } : p
    );
    const r = await chamar("PUT", `/api/empreendimentos/${DEV_A}/pontos`, {
      mapaPontos: pontos,
      versaoRegistro: versao,
    });
    ok(r.status === 200 && r.json?.versaoRegistro === versao + 1, `troca ${i}/3 do lote ${i}: 200 e versão adotada (${versao}→${versao + 1})`);
    versao = r.json.versaoRegistro;
  }
  const depoisDas3 = fake.ler(DEV_A)!.data;
  ok(
    depoisDas3.versaoRegistro === 4 &&
      depoisDas3.mapaPontos.every((p: any) => p.status === "reservado"),
    "após as 3 trocas seguidas: versão 4 e os 3 lotes reservados (sem autoconflito)"
  );

  // ── Cenário 2: duas telas ─────────────────────────────────
  const fichaNova = { "1-1": { status: "vendido", clienteNome: "Cliente Sintético" }, "1-2": { status: "reservado" }, "1-3": { status: "reservado" } };
  const rNova = await chamar("PUT", `/api/empreendimentos/${DEV_A}/lotes`, {
    lotesInfo: fichaNova,
    versaoRegistro: 4,
  });
  ok(rNova.status === 200 && rNova.json?.versaoRegistro === 5, "tela nova grava a ficha (v4→v5)");
  const rAntiga = await chamar("PUT", `/api/empreendimentos/${DEV_A}/lotes`, {
    lotesInfo: { "1-1": { status: "disponivel" } },
    versaoRegistro: 4,
  });
  ok(
    rAntiga.status === 409 && rAntiga.json?.codigo === "conflito_versao",
    "tela antiga (base v4) é recusada com 409 conflito_versao"
  );
  const depoisDuasTelas = fake.ler(DEV_A)!.data;
  ok(
    depoisDuasTelas.versaoRegistro === 5 &&
      depoisDuasTelas.lotesInfo["1-1"]?.status === "vendido" &&
      depoisDuasTelas.lotesInfo["1-1"]?.clienteNome === "Cliente Sintético",
    "a gravação da tela nova continua intacta depois da recusa"
  );
  const rSemVersao = await chamar("PUT", `/api/empreendimentos/${DEV_A}/pontos`, {
    mapaPontos: depoisDuasTelas.mapaPontos,
  });
  ok(
    rSemVersao.status === 400 && rSemVersao.json?.codigo === "sem_versao",
    "pedido sem versão é recusado com 400 sem_versao"
  );

  // ── Cenário 3: venda (registro inteiro via PUT /:id) ──────
  const registroVenda = {
    ...depoisDuasTelas,
    mapaPontos: depoisDuasTelas.mapaPontos.map((p: any) =>
      p.lote === "1" ? { ...p, status: "vendido", vendaId: "venda-sintetica-1" } : p
    ),
    lotesInfo: fichaNova,
    versaoRegistro: 5,
  };
  const rVenda = await chamar("PUT", `/api/empreendimentos/${DEV_A}`, registroVenda);
  ok(rVenda.status === 200 && rVenda.json?.versaoRegistro === 6, "venda: PUT do registro inteiro grava (v5→v6)");
  const depoisVenda = fake.ler(DEV_A)!.data;
  ok(
    depoisVenda.mapaPontos.find((p: any) => p.lote === "1")?.status === "vendido" &&
      depoisVenda.mapaPontos.find((p: any) => p.lote === "1")?.vendaId === "venda-sintetica-1",
    "venda: o lote 1 consta vendido com o vínculo da venda"
  );

  // ── Cenário 4: POST com lista INCOMPLETA não apaga ────────
  const itemA = { ...depoisVenda, nome: "Empreendimento Sintético A (renomeado)", versaoRegistro: 6 };
  const rPost = await chamar("POST", "/api/empreendimentos", [itemA]);
  ok(rPost.status === 200 && rPost.json?.versoes?.[DEV_A] === 7, "POST incompleto: item alterado grava e sobe a versão (v6→v7)");
  ok(fake.ler(DEV_B) !== null, "POST incompleto: o empreendimento FORA da lista continua no banco");
  ok(fake.ler(DEV_A)!.data.nome.includes("renomeado"), "POST incompleto: a alteração do item enviado foi gravada");

  // POST de novo, sem mudar nada: não sobe a versão de ninguém
  const rPost2 = await chamar("POST", "/api/empreendimentos", [{ ...itemA, versaoRegistro: 7 }]);
  ok(
    rPost2.status === 200 && rPost2.json?.versoes?.[DEV_A] === 7 && fake.ler(DEV_A)!.data.versaoRegistro === 7,
    "POST sem mudança de conteúdo: NÃO regrava e NÃO sobe a versão"
  );

  // POST com versão velha num item ALTERADO: recusado, nada muda
  const rPostVelho = await chamar("POST", "/api/empreendimentos", [
    { ...itemA, nome: "Nome Intruso Sintético", versaoRegistro: 3 },
  ]);
  ok(
    rPostVelho.status === 409 && fake.ler(DEV_A)!.data.nome.includes("renomeado"),
    "POST com versão velha em item alterado: 409 e nada é gravado"
  );

  // ── Cenário 5: POST com lista VAZIA não apaga nada ────────
  const rVazio = await chamar("POST", "/api/empreendimentos", []);
  ok(rVazio.status === 200, "POST vazio: responde ok");
  ok(fake.ler(DEV_A) !== null && fake.ler(DEV_B) !== null, "POST vazio: NENHUM empreendimento foi apagado");

  // ── Extra: /mapa com a trava ──────────────────────────────
  const rMapa = await chamar("PUT", `/api/empreendimentos/${DEV_A}/mapa`, {
    mapaOrientacao: "landscape",
    versaoRegistro: 7,
  });
  ok(rMapa.status === 200 && rMapa.json?.versaoRegistro === 8, "PUT /mapa com versão: grava (v7→v8)");
  const rMapaVelho = await chamar("PUT", `/api/empreendimentos/${DEV_A}/mapa`, {
    mapaOrientacao: "portrait",
    versaoRegistro: 7,
  });
  ok(rMapaVelho.status === 409, "PUT /mapa com versão velha: 409");

  // ── Extra: excluir é só pelo DELETE ───────────────────────
  const rDel = await chamar("DELETE", `/api/empreendimentos/${DEV_B}`);
  ok(rDel.status === 200 && fake.ler(DEV_B) === null, "DELETE /:id exclui (a única via de exclusão)");
} finally {
  server.close();
}

console.log(`\n${total - falhas}/${total} verificações passaram`);
if (falhas > 0) process.exit(1);
