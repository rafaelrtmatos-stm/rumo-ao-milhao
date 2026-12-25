// ─────────────────────────────────────────────────────────────────────────────
// SALVAR NUNCA APAGA (clientes e vendas) — correção pedida pelo Rafael.
//
// O POST da lista (POST /api/clientes, POST /api/vendas) grava/atualiza
// SOMENTE os itens que vieram no pedido. Quem ficou fora da lista — lista
// incompleta, lista vazia, aparelho com cache velho — NÃO é apagado.
// Excluir um registro é só pela rota DELETE individual.
//
// Antes, o POST comparava a lista recebida com o banco e apagava todo
// registro ausente: um salvamento com lista incompleta (ou vazia) apagava
// clientes/vendas de verdade. O mesmo conserto já tinha sido feito para
// empreendimentos (455416f); aqui ele vale para clientes e vendas, nos
// dois servidores (api/index.ts usa este módulo; server/server.ts removeu
// o mesmo laço de exclusão dos blocos de sincronização).
//
// A loja (deps) de propósito NÃO recebe função de excluir: este caminho
// não tem como apagar ninguém, nem por engano.
// ─────────────────────────────────────────────────────────────────────────────

export interface RegistroLista {
  id: string;
  data: any;
}

export interface LojaLista {
  /** Registros atuais no banco (para preservar campos pesados/fotos). */
  listarExistentes: () => Promise<RegistroLista[]>;
  /** Grava/atualiza UM registro (upsert). Nunca exclui. */
  gravar: (id: string, data: any) => Promise<void>;
}

/**
 * Salva a lista de clientes sem apagar quem ficou fora.
 * `preparar` monta o dado final de cada item a partir do item recebido e
 * do registro atual no banco (preservar fotos/campos pesados).
 */
export async function salvarListaClientes(
  items: any[],
  loja: LojaLista,
  preparar: (item: any, existente: any) => any,
): Promise<void> {
  const existentes = await loja.listarExistentes();
  const dadosExistentes = new Map(existentes.map((e) => [e.id, e.data]));
  for (const item of items) {
    const dataFinal = preparar(item, dadosExistentes.get(item.id));
    await loja.gravar(item.id, dataFinal);
  }
}

/** Salva a lista de vendas sem apagar quem ficou fora. */
export async function salvarListaVendas(
  items: any[],
  loja: LojaLista,
): Promise<void> {
  for (const item of items) {
    await loja.gravar(item.id, item);
  }
}
