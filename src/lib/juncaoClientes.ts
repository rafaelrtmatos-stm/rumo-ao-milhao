// ─────────────────────────────────────────────────────────────────────────────
// JUNÇÃO DE CLIENTES DUPLICADOS — ordem segura (pedido do Rafael).
//
// Antes, a junção removia os duplicados salvando a lista de clientes sem
// eles (o POST da lista apagava quem ficou fora). Com o conserto "salvar
// nunca apaga", esse caminho não remove mais ninguém — e nem deve: salvar
// lista incompleta não pode apagar.
//
// Agora a junção é explícita e nesta ordem:
//   1. transfere as vendas dos duplicados para o cadastro principal e
//      CONFIRMA cada gravação no servidor;
//   2. SÓ DEPOIS exclui cada duplicado individualmente (rota DELETE).
// Se qualquer transferência falhar, NENHUM duplicado é excluído — as
// vendas continuam apontando para cadastros que ainda existem.
// ─────────────────────────────────────────────────────────────────────────────

export interface ResultadoJuncao {
  /** Ids dos duplicados excluídos individualmente. */
  excluidos: string[];
  /** Ids cuja exclusão individual falhou (continuam existindo). */
  falhasExclusao: string[];
}

export async function juntarClientesDuplicados<V extends { id: string }>(opts: {
  /** Vendas já reescritas para o cadastro principal. */
  vendasTransferidas: V[];
  duplicateIds: string[];
  /** Grava UMA venda transferida; deve lançar se o servidor não confirmar. */
  gravarVendaTransferida: (venda: V) => Promise<void>;
  /** Exclui UM cliente duplicado (DELETE individual); lança em falha. */
  excluirCliente: (id: string) => Promise<void>;
}): Promise<ResultadoJuncao> {
  // 1) Transferência primeiro, uma a uma, com confirmação. Se falhar,
  //    a exceção sobe e nenhuma exclusão acontece.
  for (const venda of opts.vendasTransferidas) {
    await opts.gravarVendaTransferida(venda);
  }
  // 2) Só com todas as vendas no cadastro principal: exclusão individual.
  const excluidos: string[] = [];
  const falhasExclusao: string[] = [];
  for (const id of opts.duplicateIds) {
    try {
      await opts.excluirCliente(id);
      excluidos.push(id);
    } catch {
      falhasExclusao.push(id);
    }
  }
  return { excluidos, falhasExclusao };
}
