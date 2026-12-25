// ─────────────────────────────────────────────────────────────────────────────
// Testes da Etapa 1 — trava de versão chamando as ROTAS REAIS do
// api/index.ts (produção), com dublê em memória no lugar do banco e
// dados 100% sintéticos. Nenhuma credencial real: o segredo de sessão
// é inventado aqui e as variáveis de banco são removidas antes do
// import, pra nada encostar em banco/Supabase de verdade.
//
// Rodar: ./node_modules/.bin/tsx server/travaVersaoRotas.test.ts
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
process.env.SESSION_SECRET = "segredo-sintetico-so-do-teste";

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

// Dublê em memória do executor: mesma semântica CAS (a condição de
// versão é conferida aqui como o UPDATE condicionado faria no banco)
// e transação com rollback de verdade (snapshot).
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
  const token = jwt.sign(
    { id: "usuario-teste", email: "teste@exemplo.invalid", isAdmin: true },
    process.env.SESSION_SECRET as string
  );

  async function chamar(metodo: string, caminho: string, corpo?: any) {
    const res = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const json: any = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }
  const listar = async () => (await chamar("GET", "/api/empreendimentos")).json;
  const buscar = async (id: string) =>
    (await listar()).find((d: any) => d.id === id);

  const ponto = (lote: string, status = "disponivel") => ({
    id: `pt-q1-l${lote}`,
    quadra: "1",
    lote,
    status,
    xPercent: 10,
    yPercent: 10,
    historico: [],
  });
  const devSintetico = (id: string, nome: string) => ({
    id,
    nome,
    totalLotes: 3,
    lotesVendidos: 0,
    mapaPontos: [ponto("1"), ponto("2"), ponto("3")],
    lotesInfo: {},
    _versao: 0,
  });

  try {
    // 1. Criação declara versão 0 e nasce na 1.
    let r = await chamar("PUT", "/api/empreendimentos/dev-a", devSintetico("dev-a", "Sintético A"));
    ok(r.status === 200 && r.json._versao === 1, "1. criar com _versao 0 grava e devolve versão 1");
    r = await chamar("PUT", "/api/empreendimentos/dev-b", devSintetico("dev-b", "Sintético B"));
    ok(r.status === 200 && r.json._versao === 1, "1. segundo cadastro sintético criado");

    // 2. Três lotes seguidos na mesma tela, adotando a versão
    //    devolvida: sem autoconflito e a versão sobe a cada gravação.
    let versao = 1;
    const versoesVistas: number[] = [];
    for (const lote of ["1", "2", "3"]) {
      const atual = await buscar("dev-a");
      const pontos = atual.mapaPontos.map((p: any) =>
        p.lote === lote ? { ...p, status: "reservado" } : p
      );
      r = await chamar("PUT", "/api/empreendimentos/dev-a/pontos", {
        mapaPontos: pontos,
        _versao: versao,
      });
      versao = r.json._versao;
      versoesVistas.push(versao);
      ok(r.status === 200, `2. lote ${lote} reservado sem autoconflito`);
    }
    ok(
      JSON.stringify(versoesVistas) === JSON.stringify([2, 3, 4]),
      "2. versão subiu a cada gravação (2, 3, 4)"
    );

    // 3. Duas telas: a antiga é recusada (409) e a nova fica intacta.
    const telaNova = await buscar("dev-a");
    const telaAntiga = { ...telaNova, nome: "Nome da tela antiga" };
    r = await chamar("PUT", "/api/empreendimentos/dev-a", {
      ...telaNova,
      nome: "Nome da tela nova",
    });
    ok(r.status === 200 && r.json._versao === 5, "3. tela nova grava (versão 5)");
    r = await chamar("PUT", "/api/empreendimentos/dev-a", telaAntiga);
    ok(
      r.status === 409 && r.json.codigo === "conflito-versao",
      "3. tela antiga recusada com 409 conflito-versao"
    );
    const depois = await buscar("dev-a");
    ok(
      depois.nome === "Nome da tela nova" && depois._versao === 5,
      "3. cadastro da tela nova intacto depois da recusa"
    );

    // 4. Venda via PUT inteiro (lote vendido + lotesInfo).
    const antesVenda = await buscar("dev-a");
    r = await chamar("PUT", "/api/empreendimentos/dev-a", {
      ...antesVenda,
      lotesVendidos: 1,
      mapaPontos: antesVenda.mapaPontos.map((p: any) =>
        p.lote === "1" ? { ...p, status: "vendido", clienteNome: "Comprador Sintético" } : p
      ),
      lotesInfo: { "1-1": { status: "vendido" } },
    });
    ok(r.status === 200 && r.json._versao === 6, "4. venda via PUT inteiro grava (versão 6)");

    // 5. Lista incompleta e lista vazia NÃO apagam quem ficou fora.
    const itemB = await buscar("dev-b");
    r = await chamar("POST", "/api/empreendimentos", [itemB]);
    ok(r.status === 200, "5. POST com lista incompleta responde ok");
    ok(
      r.json.versoes?.["dev-b"] === itemB._versao,
      "5. item igual ao banco não regrava nem sobe a versão (diff canônico)"
    );
    ok(!!(await buscar("dev-a")), "5. quem ficou fora da lista continua no banco");
    r = await chamar("POST", "/api/empreendimentos", []);
    ok(r.status === 200 && !!(await buscar("dev-a")) && !!(await buscar("dev-b")), "5. lista vazia não apaga nada");

    // 6. Sem versão no pedido = 400 versao-ausente (todas as rotas).
    const semVersao: any = { ...(await buscar("dev-a")) };
    delete semVersao._versao;
    r = await chamar("PUT", "/api/empreendimentos/dev-a", semVersao);
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "6. PUT inteiro sem versão = 400");
    r = await chamar("PUT", "/api/empreendimentos/dev-a/pontos", { mapaPontos: [] });
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "6. /pontos sem versão = 400");
    r = await chamar("PUT", "/api/empreendimentos/dev-a/lotes", { lotesInfo: {} });
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "6. /lotes sem versão = 400");
    r = await chamar("POST", "/api/empreendimentos", [semVersao]);
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "6. POST da lista sem versão = 400");

    // 7. /mapa com trava + proteção de imagem preservada.
    const atualA = await buscar("dev-a");
    r = await chamar("PUT", "/api/empreendimentos/dev-a/mapa", {
      mapaImagemUrl: "https://exemplo.invalid/mapa-a.webp",
    });
    ok(r.status === 400 && r.json.codigo === "versao-ausente", "7. /mapa sem versão = 400");
    r = await chamar("PUT", "/api/empreendimentos/dev-a/mapa", {
      mapaImagemUrl: "https://exemplo.invalid/mapa-velho.webp",
      _versao: atualA._versao - 1,
    });
    ok(r.status === 409 && r.json.codigo === "conflito-versao", "7. /mapa com versão velha = 409");
    r = await chamar("PUT", "/api/empreendimentos/dev-a/mapa", {
      mapaImagemUrl: "https://exemplo.invalid/mapa-a.webp",
      _versao: atualA._versao,
    });
    ok(r.status === 200 && r.json._versao === atualA._versao + 1, "7. /mapa com a versão certa grava e sobe");
    const comMapa = await buscar("dev-a");
    const { mapaImagemUrl: _omitida, ...semImagem } = comMapa;
    r = await chamar("PUT", "/api/empreendimentos/dev-a", {
      ...semImagem,
      descricao: "editado sem mandar a imagem",
    });
    const aposEdicao = await buscar("dev-a");
    ok(
      r.status === 200 && aposEdicao.mapaImagemUrl === "https://exemplo.invalid/mapa-a.webp",
      "7. PUT inteiro sem imagem preserva a imagem salva"
    );

    // 8. POST da lista em transação: um conflito aborta TODOS.
    const a8 = await buscar("dev-a");
    const b8 = await buscar("dev-b");
    r = await chamar("POST", "/api/empreendimentos", [
      { ...b8, descricao: "não pode gravar" },
      { ...a8, nome: "conflito proposital", _versao: a8._versao - 1 },
    ]);
    ok(r.status === 409 && r.json.codigo === "conflito-versao", "8. lista com um item em conflito = 409");
    const bDepois = await buscar("dev-b");
    ok(
      bDepois.descricao !== "não pode gravar" && bDepois._versao === b8._versao,
      "8. transação desfez o item bom também (tudo ou nada)"
    );

    // 9. DELETE é a única exclusão.
    r = await chamar("DELETE", "/api/empreendimentos/dev-b");
    ok(r.status === 200 && r.json.excluidos === 1, "9. DELETE exclui o cadastro");
    ok(!(await buscar("dev-b")) && !!(await buscar("dev-a")), "9. só o excluído sumiu");
    r = await chamar("DELETE", "/api/empreendimentos/dev-b");
    ok(r.status === 200 && r.json.excluidos === 0, "9. DELETE repetido é idempotente");
    // 10. desfazerDescidaDaMensagem: cadastro recusado pela trava
    //     deixa a marcação intacta; confirmado, carimba depois.
    const { desfazerDescidaDaMensagem } = await import("./monitoramentoDescida.js");
    const cenarioDesfazer = (cadastroGrava: boolean) => {
      const chamadas: string[] = [];
      const tabelas: Record<string, any[]> = {
        mon_mensagens: [
          { id: "msg-1", mensagem_id: "W-SINTETICO", grupo_jid: "g@sintetico", texto_original: "sintético", recebida_em: "2026-12-25T10:00:00Z", resultado: {} },
        ],
        mon_marcacoes: [
          {
            id: "msg-1",
            user_id: "user-teste",
            mensagem_id: "msg-1",
            empreendimento_id: "Sintético A",
            chave: "1-1",
            estado: "cancelada",
            corretor_nome: "Corretor Sintético",
            data: { descida: { aplicada: true, statusAnterior: "disponivel" } },
          },
        ],
        empreendimentos: [
          {
            id: "dev-a",
            data: {
              id: "dev-a",
              nome: "Sintético A",
              _versao: 7,
              mapaPontos: [
                {
                  quadra: "1",
                  lote: "1",
                  status: "reservado",
                  historico: [
                    { origem: "monitoramento", mensagemId: "W-SINTETICO", chave: "1-1", para: "reservado" },
                  ],
                },
              ],
            },
          },
        ],
      };
      const consulta = (tabela: string) => {
        const filtros: Array<(r: any) => boolean> = [];
        let modo = "select";
        let payload: any = null;
        const executar = () => {
          if (modo === "update") {
            chamadas.push(`update:${tabela}`);
            if (tabela === "empreendimentos" && !cadastroGrava) {
              return { data: [], error: null }; // CAS: 0 linhas = conflito
            }
            const afetadas = tabelas[tabela].filter((r) => filtros.every((f) => f(r)));
            for (const r of afetadas) Object.assign(r, payload);
            return { data: afetadas.map((r) => ({ id: r.id })), error: null };
          }
          return { data: tabelas[tabela].filter((r) => filtros.every((f) => f(r))), error: null };
        };
        const builder: any = {
          select: () => builder,
          update: (p: any) => { modo = "update"; payload = p; return builder; },
          eq: (c: string, v: any) => {
            if (c === "data->>_versao") filtros.push((r) => String(r.data?._versao ?? 0) === String(v));
            else filtros.push((r) => r[c] === v);
            return builder;
          },
          is: (c: string, v: any) => {
            if (c === "data->_versao") filtros.push((r) => (r.data?._versao ?? null) === v);
            else filtros.push((r) => (r[c] ?? null) === v);
            return builder;
          },
          neq: (c: string, v: any) => { filtros.push((r) => r[c] !== v); return builder; },
          in: (c: string, vs: any[]) => { filtros.push((r) => vs.includes(r[c])); return builder; },
          maybeSingle: async () => ({ data: executar().data[0] ?? null, error: null }),
          then: (res: any, rej: any) => Promise.resolve(executar()).then(res, rej),
        };
        return builder;
      };
      return { supa: { from: consulta }, chamadas, tabelas };
    };

    const recusado = cenarioDesfazer(false);
    // Simula outra tela gravando entre a leitura e a escrita: o
    // _versao do banco já não é o lido quando o CAS roda.
    const supaRecusado = {
      from: (t: string) => {
        const q = recusado.supa.from(t);
        if (t === "empreendimentos") {
          const updateOriginal = q.update.bind(q);
          q.update = (p: any) => {
            recusado.tabelas.empreendimentos[0].data._versao = 8;
            return updateOriginal(p);
          };
        }
        return q;
      },
    };
    let resumo = await desfazerDescidaDaMensagem(supaRecusado, "user-teste", "msg-1");
    ok(resumo.desfeitas.length === 0 && resumo.erros.length === 1, "10. cadastro recusado: nada desfeito, erro registrado");
    ok(
      !recusado.chamadas.includes("update:mon_marcacoes") &&
        !recusado.tabelas.mon_marcacoes[0].data.descida.desfeitaEm,
      "10. marcação intacta quando o cadastro é recusado"
    );

    const confirmado = cenarioDesfazer(true);
    resumo = await desfazerDescidaDaMensagem(confirmado.supa, "user-teste", "msg-1");
    ok(
      resumo.desfeitas.length === 1 &&
        confirmado.chamadas.indexOf("update:empreendimentos") <
          confirmado.chamadas.indexOf("update:mon_marcacoes"),
      "10. cadastro confirmado primeiro, marcação carimbada depois"
    );
    ok(
      confirmado.tabelas.empreendimentos[0].data._versao === 8 &&
        confirmado.tabelas.empreendimentos[0].data.mapaPontos[0].status === "disponivel",
      "10. bolinha voltou e a versão subiu junto"
    );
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
