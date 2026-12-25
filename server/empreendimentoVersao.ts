/**
 * empreendimentoVersao.ts — Etapa 1: trava de versão dos
 * empreendimentos (concorrência otimista / CAS).
 *
 * O problema: duas telas abertas no mesmo cadastro gravavam uma por
 * cima da outra sem ninguém perceber (a última a salvar vencia e a
 * alteração da outra sumia). Agora cada registro carrega `_versao`
 * dentro do próprio `data` (jsonb) e TODA gravação pelas rotas de
 * empreendimento precisa dizer em qual versão ela se baseou:
 *
 *   - pedido sem versão            → 400 { codigo: "versao-ausente" }
 *   - versão diferente da do banco → 409 { codigo: "conflito-versao" }
 *     (o UPDATE leva a versão na condição; 0 linhas afetadas = outra
 *     tela gravou antes — nada é sobrescrito)
 *   - versão igual                 → grava com `_versao + 1` e devolve
 *     a nova versão; o cliente adota a devolvida (autoconflito não
 *     existe: a próxima gravação da MESMA tela parte da nova).
 *
 * Registro legado (gravado antes da trava, sem `_versao`) vale como
 * versão 0 — a primeira gravação com a trava o promove pra 1.
 * Registro novo nasce com o pedido declarando versão 0 e é gravado
 * como versão 1.
 *
 * Este módulo é o ÚNICO lugar da regra: api/index.ts (produção,
 * drizzle) e server/server.ts (Supabase REST + memória local) usam
 * as mesmas funções, cada um com seu executor (a primitiva CAS
 * adaptada à stack). O monitoramento (descida) também grava o
 * cadastro por aqui, pra versão subir junto com a bolinha.
 */
import { and, eq, sql } from "drizzle-orm";

export const CAMPO_VERSAO = "_versao";
export const CODIGO_CONFLITO_VERSAO = "conflito-versao";
export const CODIGO_VERSAO_AUSENTE = "versao-ausente";

/** Versão guardada num registro (legado sem campo = 0). */
export function versaoDoRegistro(data: any): number {
  const v = data?.[CAMPO_VERSAO];
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

/**
 * Versão declarada no pedido (`_versao` no corpo; `versao` também é
 * aceito). Null = pedido sem versão válida → recusar com 400.
 */
export function versaoDoPedido(corpo: any): number | null {
  if (!corpo || typeof corpo !== "object") return null;
  const v = corpo[CAMPO_VERSAO] ?? corpo.versao;
  return Number.isInteger(v) && v >= 0 ? v : null;
}

/** Cópia dos dados já carimbada com a próxima versão. */
export function comNovaVersao<T extends Record<string, any>>(
  dados: T,
  versaoEsperada: number
): T {
  return { ...dados, [CAMPO_VERSAO]: versaoEsperada + 1 };
}

/**
 * JSON canônico (chaves ordenadas, undefined fora) pra comparar
 * conteúdo sem depender da ordem das chaves — é o diff do POST da
 * lista: item igual ao banco não regrava nem sobe a versão.
 */
export function canonico(valor: any): string {
  if (valor === null || typeof valor !== "object") {
    return JSON.stringify(valor) ?? "null";
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((v) => canonico(v)).join(",")}]`;
  }
  const chaves = Object.keys(valor)
    .filter((k) => valor[k] !== undefined)
    .sort();
  return `{${chaves
    .map((k) => `${JSON.stringify(k)}:${canonico(valor[k])}`)
    .join(",")}}`;
}

/** Conteúdo igual ignorando o carimbo de versão. */
export function mesmoConteudo(a: any, b: any): boolean {
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const semVersao = (o: any) => {
    const { [CAMPO_VERSAO]: _v, ...resto } = o;
    return resto;
  };
  return canonico(semVersao(a)) === canonico(semVersao(b));
}

export type ResultadoGravacao =
  | {
      ok: true;
      versao: number;
      dados: Record<string, any>;
      motivo?: never;
      versaoAtual?: never;
    }
  | {
      ok: false;
      motivo: "conflito" | "nao-encontrado";
      versaoAtual: number | null;
    };

/**
 * Executor: a primitiva CAS de cada stack. `atualizarSeVersao` é o
 * coração da trava — o UPDATE só atinge a linha se a versão guardada
 * ainda for a esperada; devolve quantas linhas foram afetadas.
 */
export interface ExecutorEmpreendimentos {
  ler(id: string, userId: string): Promise<Record<string, any> | null>;
  listar(userId: string): Promise<Array<{ id: string; data: any }>>;
  atualizarSeVersao(
    id: string,
    userId: string,
    versaoEsperada: number,
    dados: Record<string, any>
  ): Promise<number>;
  /** false = já existia (corrida na criação). */
  inserir(
    id: string,
    userId: string,
    dados: Record<string, any>
  ): Promise<boolean>;
  excluir(id: string, userId: string): Promise<number>;
  transacao<T>(
    fn: (ex: ExecutorEmpreendimentos) => Promise<T>
  ): Promise<T>;
}

/**
 * Grava com a trava: UPDATE condicionado à versão esperada. 0 linhas
 * = ou o registro não existe (cria, se permitido e a versão declarada
 * é 0) ou outra tela gravou antes (conflito — nada é tocado).
 */
export async function gravarComTrava(
  executor: ExecutorEmpreendimentos,
  params: {
    id: string;
    userId: string;
    dados: Record<string, any>;
    versaoEsperada: number;
    permitirCriar?: boolean;
  }
): Promise<ResultadoGravacao> {
  const { id, userId, versaoEsperada } = params;
  const dados = comNovaVersao(params.dados, versaoEsperada);
  const afetadas = await executor.atualizarSeVersao(
    id,
    userId,
    versaoEsperada,
    dados
  );
  if (afetadas > 0) return { ok: true, versao: versaoEsperada + 1, dados };

  const atual = await executor.ler(id, userId);
  if (!atual) {
    if (params.permitirCriar && versaoEsperada === 0) {
      const criou = await executor.inserir(id, userId, dados);
      if (criou) return { ok: true, versao: 1, dados };
      const depois = await executor.ler(id, userId);
      return {
        ok: false,
        motivo: "conflito",
        versaoAtual: depois ? versaoDoRegistro(depois) : null,
      };
    }
    return { ok: false, motivo: "nao-encontrado", versaoAtual: null };
  }
  return {
    ok: false,
    motivo: "conflito",
    versaoAtual: versaoDoRegistro(atual),
  };
}

/** Corpo padrão do 409 — o cliente lê o `codigo`, não o texto. */
export function corpoConflito(id: string, versaoAtual: number | null) {
  return {
    ok: false,
    codigo: CODIGO_CONFLITO_VERSAO,
    error:
      "Este cadastro foi atualizado em outra tela. A sua alteração NÃO foi salva.",
    empreendimentoId: id,
    versaoAtual,
  };
}

/** Corpo padrão do 400 (pedido sem versão). */
export function corpoSemVersao(id?: string) {
  return {
    ok: false,
    codigo: CODIGO_VERSAO_AUSENTE,
    error:
      "Gravação recusada: o pedido não declarou a versão do cadastro (_versao). Recarregue a tela e tente de novo.",
    ...(id ? { empreendimentoId: id } : {}),
  };
}

/** Erro lançado dentro da transação do POST da lista pra abortar tudo. */
export class ErroTravaVersao extends Error {
  status: number;
  corpo: Record<string, any>;
  constructor(status: number, corpo: Record<string, any>) {
    super(String(corpo.error || "Trava de versão"));
    this.name = "ErroTravaVersao";
    this.status = status;
    this.corpo = corpo;
  }
}

// ── Executor drizzle (api/index.ts — produção; também o banco local
//    do server/server.ts) ──────────────────────────────────────────
export function criarExecutorDrizzle(
  db: any,
  tabela: any
): ExecutorEmpreendimentos {
  const executor: ExecutorEmpreendimentos = {
    async ler(id, userId) {
      const [row] = await db
        .select()
        .from(tabela)
        .where(and(eq(tabela.id, id), eq(tabela.userId, userId)));
      return row ? (row.data as Record<string, any>) : null;
    },
    async listar(userId) {
      const rows = await db
        .select()
        .from(tabela)
        .where(eq(tabela.userId, userId));
      return rows.map((r: any) => ({ id: r.id, data: r.data }));
    },
    async atualizarSeVersao(id, userId, versaoEsperada, dados) {
      // A versão vai NA CONDIÇÃO do UPDATE: coalesce cobre o registro
      // legado sem _versao (vale 0). 0 linhas = conflito.
      const rows = await db
        .update(tabela)
        .set({ data: dados })
        .where(
          and(
            eq(tabela.id, id),
            eq(tabela.userId, userId),
            sql`coalesce((${tabela.data}->>'_versao')::bigint, 0) = ${versaoEsperada}`
          )
        )
        .returning({ id: tabela.id });
      return Array.isArray(rows) ? rows.length : 0;
    },
    async inserir(id, userId, dados) {
      const rows = await db
        .insert(tabela)
        .values({ id, userId, data: dados })
        .onConflictDoNothing({ target: tabela.id })
        .returning({ id: tabela.id });
      return Array.isArray(rows) && rows.length > 0;
    },
    async excluir(id, userId) {
      const rows = await db
        .delete(tabela)
        .where(and(eq(tabela.id, id), eq(tabela.userId, userId)))
        .returning({ id: tabela.id });
      return Array.isArray(rows) ? rows.length : 0;
    },
    async transacao(fn) {
      return db.transaction((tx: any) =>
        fn(criarExecutorDrizzle(tx, tabela))
      );
    },
  };
  return executor;
}

// ── Executor Supabase REST (server/server.ts e monitoramento) ─────
// O id é a chave primária; a leitura/escrita não filtra user_id
// (registros legados podem ter user_id diverso do compartilhado e o
// update só mexe no `data`, preservando o user_id que já está lá).
export function criarExecutorSupabase(supabase: any): ExecutorEmpreendimentos {
  const executor: ExecutorEmpreendimentos = {
    async ler(id) {
      const { data, error } = await supabase
        .from("empreendimentos")
        .select("id, data")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message || "Erro ao ler empreendimento");
      return data?.data ?? null;
    },
    async listar() {
      const { data, error } = await supabase
        .from("empreendimentos")
        .select("id, data");
      if (error) throw new Error(error.message || "Erro ao listar empreendimentos");
      return Array.isArray(data) ? data : [];
    },
    async atualizarSeVersao(id, _userId, versaoEsperada, dados) {
      // CAS via PostgREST: data->>_versao = esperada. Registro legado
      // sem _versao: o filtro eq '0' não casa (é null), então tenta o
      // filtro "is null" em seguida — os dois são condicionais, sem
      // janela pra sobrescrever outra tela.
      const tentar = async (filtro: (q: any) => any): Promise<number> => {
        const { data, error } = await filtro(
          supabase.from("empreendimentos").update({ data: dados }).eq("id", id)
        ).select("id");
        if (error) throw new Error(error.message || "Erro ao gravar empreendimento");
        // update().select() devolve as linhas afetadas; data null sem
        // erro só aparece em dublê antigo — trata como 1 linha.
        return Array.isArray(data) ? data.length : 1;
      };
      const afetadas = await tentar((q) =>
        q.eq("data->>_versao", String(versaoEsperada))
      );
      if (afetadas > 0 || versaoEsperada !== 0) return afetadas;
      return tentar((q) => q.is("data->_versao", null));
    },
    async inserir(id, userId, dados) {
      const { data, error } = await supabase
        .from("empreendimentos")
        .insert({ id, user_id: userId, data: dados })
        .select("id");
      if (error) {
        // 23505 = chave duplicada: outra tela criou antes.
        if (error.code === "23505" || /duplicate|already exists/i.test(error.message || "")) {
          return false;
        }
        throw new Error(error.message || "Erro ao criar empreendimento");
      }
      return Array.isArray(data) ? data.length > 0 : true;
    },
    async excluir(id) {
      const { data, error } = await supabase
        .from("empreendimentos")
        .delete()
        .eq("id", id)
        .select("id");
      if (error) throw new Error(error.message || "Erro ao excluir empreendimento");
      return Array.isArray(data) ? data.length : 1;
    },
    // Supabase REST não tem transação multi-registro: quem chama faz
    // a pré-conferência de todos os itens antes da primeira escrita.
    async transacao(fn) {
      return fn(executor);
    },
  };
  return executor;
}

// ── Executor em memória (server/server.ts sem Supabase/banco: o
//    arquivo local é a fonte) ───────────────────────────────────────
export function criarExecutorMemoria(
  mapa: Map<string, any>
): ExecutorEmpreendimentos {
  const executor: ExecutorEmpreendimentos = {
    async ler(id) {
      return mapa.get(id) ?? null;
    },
    async listar() {
      return Array.from(mapa.entries()).map(([id, data]) => ({ id, data }));
    },
    async atualizarSeVersao(id, _userId, versaoEsperada, dados) {
      const atual = mapa.get(id);
      if (!atual || versaoDoRegistro(atual) !== versaoEsperada) return 0;
      mapa.set(id, dados);
      return 1;
    },
    async inserir(id, _userId, dados) {
      if (mapa.has(id)) return false;
      mapa.set(id, dados);
      return true;
    },
    async excluir(id) {
      return mapa.delete(id) ? 1 : 0;
    },
    async transacao(fn) {
      return fn(executor);
    },
  };
  return executor;
}
