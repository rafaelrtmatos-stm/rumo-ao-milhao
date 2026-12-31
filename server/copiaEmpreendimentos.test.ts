// npx tsx server/copiaEmpreendimentos.test.ts — a cópia nunca mostra lote velho.
import assert from "node:assert/strict";
import { esquecerCopia, lerEmpreendimentosCopia as ler } from "./copiaEmpreendimentos.js";
const banco = new Map<string, any>([["a", { nome: "A", _versao: 3, mapaPontos: [{ status: "livre" }] }], ["b", { nome: "B", mapaPontos: [] }], ["c", { nome: "C", _versao: 1 }]]);
let bytes = 0, pedidos: string[] = [], falha = false;
const sb = { from: () => ({ select: (c: string) => {
  const monta = (ids?: string[]) => {
    if (falha) return { data: null, error: { message: "fora" } };
    const l = [...banco].filter(([id]) => !ids || ids.includes(id)).map(([id, d]) => (c.includes("v:") ? { id, v: d._versao === undefined ? null : String(d._versao) } : { id, data: structuredClone(d) }));
    bytes += JSON.stringify(l).length; pedidos.push(c + (ids ? ":" + ids : "")); return { data: l, error: null };
  };
  return { then: (ok: any, er: any) => Promise.resolve(monta()).then(ok, er), in: async (_: string, ids: string[]) => monta(ids) };
} }) } as any;
const igual = async () => assert.deepEqual(Object.fromEntries((await ler(sb)).data!.map((l) => [l.id, l.data])), Object.fromEntries(banco));
esquecerCopia(); await igual(); pedidos = []; await igual();
assert.deepEqual(pedidos, ["id, v:data->>_versao"]); console.log("ok sem mudança: só pergunta a versão");
banco.set("a", { ...banco.get("a"), _versao: 4, mapaPontos: [{ status: "vendido" }] }); pedidos = []; await igual();
assert.deepEqual(pedidos[1], "id, data:a"); console.log("ok mudou um: busca só ele e já mostra vendido");
banco.set("b", { ...banco.get("b"), _versao: 1, nome: "B2" }); await igual(); console.log("ok empreendimento antigo sem versão também é percebido");
banco.set("d", { nome: "D", _versao: 1 }); await igual(); banco.delete("c"); await igual(); console.log("ok entrou e saiu empreendimento");
const m = (await ler(sb, true)).data!; m[0].data.nome = "mexi"; await igual(); console.log("ok quem altera recebe cópia própria");
falha = true; assert.ok((await ler(sb)).error); falha = false; await igual(); console.log("ok banco fora: devolve erro, não situação velha");
