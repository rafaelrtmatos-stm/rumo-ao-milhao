// ─────────────────────────────────────────────────────────────────────────────
// Teste: SALVAR NUNCA APAGA (clientes e vendas) + junção de duplicados.
//
// Pedido do Rafael: salvar uma lista incompleta não pode apagar ninguém.
// A junção de clientes duplicados trocou o salvamento em lista por
// exclusão individual, só depois que as vendas passarem para o cadastro
// principal.
//
// Rodar com:  npx tsx server/clientesVendasNuncaApaga.test.ts
// (dublê em memória, dados sintéticos — nenhum banco real é tocado)
// ─────────────────────────────────────────────────────────────────────────────

import { salvarListaClientes, salvarListaVendas } from "./salvarLista";
import { juntarClientesDuplicados } from "../src/lib/juncaoClientes";

let falhas = 0;
let total = 0;
function teste(nome: string, cond: boolean, detalhe = "") {
  total++;
  if (cond) console.log(`PASS  ${nome}`);
  else {
    falhas++;
    console.log(`FAIL  ${nome} ${detalhe}`);
  }
}

// Dublê em memória da loja: só listar + gravar (upsert). Não existe
// excluir neste caminho — é exatamente o desenho da correção.
function lojaFake(iniciais: { id: string; data: any }[]) {
  const registros = new Map(iniciais.map((r) => [r.id, r.data]));
  return {
    registros,
    listarExistentes: async () =>
      [...registros.entries()].map(([id, data]) => ({ id, data })),
    gravar: async (id: string, data: any) => {
      registros.set(id, data);
    },
  };
}

const prepararSimples = (item: any, _existente: any) => item;

async function main() {
  // 1) Clientes: lista vazia não apaga ninguém.
  {
    const loja = lojaFake([
      { id: "cli-a", data: { id: "cli-a", nome: "Sintético A" } },
      { id: "cli-b", data: { id: "cli-b", nome: "Sintético B" } },
    ]);
    await salvarListaClientes([], loja, prepararSimples);
    teste("clientes: lista vazia não apaga ninguém", loja.registros.size === 2);
  }

  // 2) Clientes: lista incompleta grava quem veio e mantém quem ficou fora.
  {
    const loja = lojaFake([
      { id: "cli-a", data: { id: "cli-a", nome: "Sintético A" } },
      { id: "cli-b", data: { id: "cli-b", nome: "Sintético B" } },
    ]);
    await salvarListaClientes(
      [{ id: "cli-a", nome: "Sintético A atualizado" }],
      loja,
      prepararSimples,
    );
    teste(
      "clientes: lista incompleta mantém quem ficou fora",
      loja.registros.has("cli-b") && loja.registros.size === 2,
    );
    teste(
      "clientes: item enviado é gravado",
      loja.registros.get("cli-a")?.nome === "Sintético A atualizado",
    );
  }

  // 3) Clientes: preparar recebe o registro existente (preservar fotos).
  {
    const loja = lojaFake([
      { id: "cli-a", data: { id: "cli-a", nome: "A", fotos: ["ref-storage"] } },
    ]);
    await salvarListaClientes([{ id: "cli-a", nome: "A2" }], loja, (item, existente) => ({
      ...item,
      fotos: item.fotos ?? existente?.fotos,
    }));
    teste(
      "clientes: fotos existentes são preservadas no salvamento em lista",
      JSON.stringify(loja.registros.get("cli-a")?.fotos) === '["ref-storage"]',
    );
  }

  // 4) Vendas: lista vazia não apaga ninguém.
  {
    const loja = lojaFake([
      { id: "venda-1", data: { id: "venda-1", clienteId: "cli-a" } },
      { id: "venda-2", data: { id: "venda-2", clienteId: "cli-b" } },
    ]);
    await salvarListaVendas([], loja);
    teste("vendas: lista vazia não apaga ninguém", loja.registros.size === 2);
  }

  // 5) Vendas: lista incompleta grava quem veio e mantém quem ficou fora.
  {
    const loja = lojaFake([
      { id: "venda-1", data: { id: "venda-1", clienteId: "cli-a" } },
      { id: "venda-2", data: { id: "venda-2", clienteId: "cli-b" } },
    ]);
    await salvarListaVendas([{ id: "venda-1", clienteId: "cli-a", status: "pago" }], loja);
    teste(
      "vendas: lista incompleta mantém quem ficou fora",
      loja.registros.has("venda-2") && loja.registros.size === 2,
    );
    teste(
      "vendas: item enviado é gravado",
      loja.registros.get("venda-1")?.status === "pago",
    );
  }

  // 6) Junção: vendas transferidas ANTES da exclusão individual.
  {
    const ordem: string[] = [];
    const r = await juntarClientesDuplicados({
      vendasTransferidas: [{ id: "venda-1" }, { id: "venda-2" }],
      duplicateIds: ["cli-dup-1", "cli-dup-2"],
      gravarVendaTransferida: async (v) => {
        ordem.push(`gravar:${v.id}`);
      },
      excluirCliente: async (id) => {
        ordem.push(`excluir:${id}`);
      },
    });
    teste(
      "junção: todas as vendas gravadas antes de qualquer exclusão",
      ordem.join(",") ===
        "gravar:venda-1,gravar:venda-2,excluir:cli-dup-1,excluir:cli-dup-2",
      ordem.join(","),
    );
    teste(
      "junção: duplicados excluídos individualmente",
      r.excluidos.length === 2 && r.falhasExclusao.length === 0,
    );
  }

  // 7) Junção: falha na transferência NÃO exclui ninguém.
  {
    const excluidos: string[] = [];
    let lancou = false;
    try {
      await juntarClientesDuplicados({
        vendasTransferidas: [{ id: "venda-1" }, { id: "venda-2" }],
        duplicateIds: ["cli-dup-1"],
        gravarVendaTransferida: async (v) => {
          if (v.id === "venda-2") throw new Error("servidor recusou (sintético)");
        },
        excluirCliente: async (id) => {
          excluidos.push(id);
        },
      });
    } catch {
      lancou = true;
    }
    teste("junção: falha na transferência lança erro", lancou);
    teste("junção: falha na transferência não exclui ninguém", excluidos.length === 0);
  }

  // 8) Junção sem vendas: exclui os duplicados individualmente mesmo assim.
  {
    const excluidos: string[] = [];
    const r = await juntarClientesDuplicados({
      vendasTransferidas: [],
      duplicateIds: ["cli-dup-1"],
      gravarVendaTransferida: async () => {},
      excluirCliente: async (id) => {
        excluidos.push(id);
      },
    });
    teste(
      "junção sem vendas: duplicado excluído individualmente",
      excluidos.join(",") === "cli-dup-1" && r.excluidos.length === 1,
    );
  }

  // 9) Junção: falha numa exclusão não desfaz as outras nem some com o erro.
  {
    const r = await juntarClientesDuplicados({
      vendasTransferidas: [{ id: "venda-1" }],
      duplicateIds: ["cli-dup-1", "cli-dup-2"],
      gravarVendaTransferida: async () => {},
      excluirCliente: async (id) => {
        if (id === "cli-dup-2") throw new Error("DELETE falhou (sintético)");
      },
    });
    teste(
      "junção: falha de exclusão é reportada, outra exclusão vale",
      r.excluidos.join(",") === "cli-dup-1" &&
        r.falhasExclusao.join(",") === "cli-dup-2",
    );
  }

  console.log(`\n${total - falhas}/${total} passaram`);
  process.exit(falhas > 0 ? 1 : 0);
}

main();
