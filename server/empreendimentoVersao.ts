// ============================================================
// ETAPA 1 DA AUDITORIA DO MONITORAMENTO (25/12/2026) — TRAVA DE
// VERSÃO NAS GRAVAÇÕES DE EMPREENDIMENTO.
//
// O defeito (item 1 da auditoria, o mais grave): o app gravava
// o empreendimento INTEIRO a partir da cópia local de quem
// salvou, e o servidor fazia upsert sem conferir versão — uma
// cópia antiga aberta no aparelho sobrescrevia o registro novo
// (foi assim que o Paes 2ª Etapa "voltou" duas vezes em
// 24/12/2026: 54 lotes + Q40 L9 sumiram da primeira; na segunda,
// o cadastro inteiro regrediu pra 344 vendidos/0 reservados).
//
// A trava, válida pra TODOS os empreendimentos/mapas/grupos
// (os caminhos são genéricos, nada é específico do Paes):
//
//  · Cada registro carrega `versaoRegistro` DENTRO do próprio
//    `data` (inteiro, começa em 1 na criação; registro antigo
//    sem o campo = versão 0). Toda gravação bem-sucedida
//    incrementa de 1 em 1.
//  · Quem grava declara a versão que usou de BASE (a versão da
//    cópia que a tela/serviço carregou). O servidor lê o estado
//    FRESCO do banco, confere base × atual e SÓ grava se
//    baterem — aplicando o patch (só os lotes/campos alterados)
//    sobre o estado fresco, nunca o objeto velho inteiro.
//  · Pedido SEM versão pra registro EXISTENTE = recusado
//    (codigo "sem_versao"). Versão divergente = recusado
//    (codigo "conflito_versao", HTTP 409). Criação de registro
//    NOVO (id que não existe no banco) não exige base: nasce
//    na versão 1.
//  · A resposta de sucesso SÓ sai depois da gravação
//    confirmada, e devolve a nova `versaoRegistro` — o cliente
//    atualiza a cópia local com ela e a próxima gravação já
//    parte da versão certa.
//  · Leituras (GET) não mudam: registro sem o campo segue
//    legível (versão 0) por qualquer cliente.
//
// Este módulo concentra as primitivas puras (versão, conferência,
// patches por lote/campo) e a gravação condicional (CAS) — usada
// pelas ROTAS de gravação (quando o Supabase é a fonte principal)
// e pelos fluxos de servidor (descida automática e leitura de
// mapas), pra regra ser UMA só — e testável sem banco.
//
// ATOMICIDADE (complemento da Etapa 1, 25/12/2026): conferir a
// versão e gravar em dois passos deixava uma janela — duas
// gravações simultâneas com a mesma base passavam juntas na
// conferência. Por isso a gravação leva a versão esperada NA
// CONDIÇÃO da escrita (gravarComTravaVersao): se nenhuma linha
// casa com a versão esperada, nada foi gravado e quem chamou
// responde conflito_versao (HTTP 409). Ver o teste
// server/travaVersaoConcorrencia.test.ts.
// ============================================================

import { and, eq, sql } from "drizzle-orm";
import { acharPonto, statusNormalizado } from "./cadastroMapaPontos.js";

/** Nome do campo de versão dentro de `data`. */
export const CAMPO_VERSAO = "versaoRegistro";

/** Versão de um registro: inteiro >= 0; ausente/inválido = 0. */
export function versaoDoRegistro(data: any): number {
  const v = Number(data?.[CAMPO_VERSAO]);
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

/**
 * A versão-base declarada num pedido de gravação. Nas rotas de
 * item inteiro (POST, PUT /:id) ela é o `versaoRegistro` do
 * próprio item enviado; nas rotas parciais (/pontos, /lotes,
 * /mapa) é o campo `versaoRegistro` do corpo. Sem número válido
 * → null (pedido sem versão).
 */
export function versaoBaseDoPedido(corpo: any): number | null {
  if (!corpo || typeof corpo !== "object") return null;
  const v = corpo[CAMPO_VERSAO];
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
  return Math.floor(v);
}

export type CodigoErroVersao = "sem_versao" | "conflito_versao";

/** Erro de trava de versão — as rotas traduzem pra HTTP
 *  (sem_versao → 400; conflito_versao → 409). */
export class ErroVersaoEmpreendimento extends Error {
  codigo: CodigoErroVersao;
  versaoAtual: number | null;
  constructor(codigo: CodigoErroVersao, versaoAtual: number | null, mensagem: string) {
    super(mensagem);
    this.name = "ErroVersaoEmpreendimento";
    this.codigo = codigo;
    this.versaoAtual = versaoAtual;
  }
}

/**
 * Confere a versão-base contra a versão ATUAL (fresca) do
 * registro. `atual === null` = registro ainda não existe no
 * banco (criação): aceita qualquer base (inclusive ausente) e
 * a gravação nasce na versão 1. Registro existente: base
 * ausente → sem_versao; base ≠ atual → conflito_versao.
 * Devolve a versão-base efetiva (0 na criação).
 */
export function conferirVersaoBase(atual: any | null, base: number | null): number {
  if (atual === null || atual === undefined) return 0;
  const versaoAtual = versaoDoRegistro(atual);
  if (base === null) {
    throw new ErroVersaoEmpreendimento(
      "sem_versao",
      versaoAtual,
      "Gravação recusada: o pedido não traz a versão do registro (versaoRegistro). Recarregue o empreendimento e tente de novo — nada foi gravado."
    );
  }
  if (base !== versaoAtual) {
    throw new ErroVersaoEmpreendimento(
      "conflito_versao",
      versaoAtual,
      `Gravação recusada: este registro foi alterado em outra tela (versão atual ${versaoAtual}; sua cópia está na ${base}). Recarregue o empreendimento e tente de novo — nada foi gravado.`
    );
  }
  return base;
}

/** O registro com a versão incrementada (base + 1). */
export function comNovaVersao<T extends Record<string, any>>(data: T, base: number): T {
  return { ...data, [CAMPO_VERSAO]: base + 1 };
}

/**
 * PATCH de pontos (rota /pontos): o objeto gravado nasce do
 * estado FRESCO e só o campo `mapaPontos` vem do pedido — todo
 * o resto (lotesInfo, preços, mapa, o que outra gravação tiver
 * atualizado) é o do banco, não o da cópia de quem salvou. A
 * versão conferida antes garante que a cópia de quem salvou
 * parte do mesmo estado fresco pros pontos: se outra tela
 * gravou no meio, a versão diverge e o pedido é RECUSADO —
 * nunca "mesclado" por cima.
 */
export function aplicarPatchPontos(atual: any, pontosDoPedido: any[]): any {
  return { ...atual, mapaPontos: Array.isArray(pontosDoPedido) ? pontosDoPedido : [] };
}

/**
 * PATCH de lotesInfo (rota /lotes): idem — sobre o estado
 * fresco, só o campo `lotesInfo` vem do pedido.
 */
export function aplicarPatchLotesInfo(atual: any, lotesInfoDoPedido: any): any {
  return {
    ...atual,
    lotesInfo:
      lotesInfoDoPedido && typeof lotesInfoDoPedido === "object" ? lotesInfoDoPedido : {},
  };
}

/**
 * Comparação de conteúdo IGNORANDO o campo de versão (nos dois
 * lados). Usada pelo POST da lista: item cujo conteúdo é igual
 * ao que já está no banco NÃO é regravado — não sobe a versão
 * dos registros que ninguém mexeu (antes, salvar a lista
 * inteira subia a versão de todos a cada salvamento). A
 * comparação é canônica (chaves ordenadas recursivamente)
 * porque a ordem das chaves do JSON que volta do banco não é a
 * mesma do objeto que o cliente montou.
 */
function canonicoSemVersao(v: any): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(canonicoSemVersao).join(",") + "]";
  const chaves = Object.keys(v)
    .filter((k) => k !== CAMPO_VERSAO)
    .sort();
  return (
    "{" +
    chaves.map((k) => JSON.stringify(k) + ":" + canonicoSemVersao(v[k])).join(",") +
    "}"
  );
}

export function dadosEquivalentesSemVersao(a: any, b: any): boolean {
  return canonicoSemVersao(a) === canonicoSemVersao(b);
}

// ── Gravação condicional (CAS) via DRIZZLE (api/index.ts) ───
// MESMA regra/semântica da primitiva do Supabase abaixo — a
// produção (Vercel) roda api/index.ts com db/drizzle, e a trava
// tem que valer lá com o mesmo comportamento: a versão
// esperada vai NA CONDIÇÃO do UPDATE; nenhuma linha alterada =
// outra gravação passou no meio (quem chamou responde 409).
// `tabela` é a tabela drizzle de empreendimentos (id/userId/
// data) — tipada como any pra o módulo servir aos dois
// servidores sem acoplar no schema.

/** Condição "a versão gravada ainda é a base esperada"
 *  (registro legado sem o campo = versão 0 = campo ausente). */
function condicaoVersaoDrizzle(tabela: any, baseEsperada: number) {
  // O nome do campo vai literal no SQL (é a constante
  // CAMPO_VERSAO = "versaoRegistro", nunca entrada de usuário).
  return baseEsperada > 0
    ? sql`${tabela.data}->>'versaoRegistro' = ${String(baseEsperada)}`
    : sql`${tabela.data}->>'versaoRegistro' IS NULL`;
}

/**
 * UPDATE condicional via drizzle: grava `novoData` carimbado
 * com base+1 SÓ se a linha (id + userId) ainda estiver na
 * versão `baseEsperada`. Devolve true se gravou (1 linha).
 */
export async function gravarComTravaVersaoDrizzle(
  db: any,
  tabela: any,
  id: string,
  userId: string,
  baseEsperada: number,
  novoData: any
): Promise<boolean> {
  const dados = comNovaVersao({ ...novoData, id }, baseEsperada);
  const afetados = await db
    .update(tabela)
    .set({ data: dados })
    .where(
      and(
        eq(tabela.id, id),
        eq(tabela.userId, userId),
        condicaoVersaoDrizzle(tabela, baseEsperada)
      )
    )
    .returning({ id: tabela.id });
  return Array.isArray(afetados) && afetados.length === 1;
}

/**
 * INSERT de criação via drizzle (registro NOVO, nasce na
 * versão 1): se o id já existir (outro processo criou no meio
 * do caminho), nada é inserido e devolve false — quem chamou
 * trata como conflito, não como sobrescrita.
 */
export async function inserirComTravaVersaoDrizzle(
  db: any,
  tabela: any,
  id: string,
  userId: string,
  novoData: any
): Promise<boolean> {
  const dados = comNovaVersao({ ...novoData, id }, 0);
  const inseridos = await db
    .insert(tabela)
    .values({ id, userId, data: dados })
    .onConflictDoNothing({ target: tabela.id })
    .returning({ id: tabela.id });
  return Array.isArray(inseridos) && inseridos.length === 1;
}

// ── Gravação condicional (CAS) pros fluxos de servidor ──────

type Supa = any;

/** Um ponto alterado por um fluxo de servidor: o status em que
 *  o fluxo o encontrou (base) e o objeto já mutado. */
export interface PontoAlterado {
  quadra: unknown;
  lote: unknown;
  statusBase: string;
  ponto: any;
}

/**
 * Grava UM empreendimento com trava de versão via Supabase:
 * update condicional — só grava se a `versaoRegistro` gravada
 * no banco ainda for a base esperada (ou se o registro legado
 * ainda não tiver o campo). Devolve true se gravou.
 */
export async function gravarComTravaVersao(
  supabase: Supa,
  id: string,
  baseEsperada: number,
  novoData: any
): Promise<boolean> {
  const dados = comNovaVersao(novoData, baseEsperada);
  let consulta = supabase
    .from("empreendimentos")
    .update({ data: dados }, { count: "exact" })
    .eq("id", id);
  consulta =
    baseEsperada > 0
      ? consulta.eq(`data->>${CAMPO_VERSAO}`, String(baseEsperada))
      : consulta.is(`data->>${CAMPO_VERSAO}`, null);
  const resultado = await consulta;
  if (resultado?.error) {
    throw new Error(resultado.error.message || String(resultado.error));
  }
  if (typeof resultado?.count === "number") return resultado.count === 1;
  // Sem count (cliente/fake sem suporte): confere relendo — a
  // versão gravada tem que ser exatamente base+1.
  const { data } = await supabase
    .from("empreendimentos")
    .select("data")
    .eq("id", id)
    .maybeSingle();
  return versaoDoRegistro(data?.data) === baseEsperada + 1;
}

/**
 * Gravação dos fluxos de servidor (descida automática, leitura
 * de mapas): eles leram o cadastro no começo do processamento e
 * mutaram pontos específicos. Na hora de gravar:
 *   1. relê o registro FRESCO do banco;
 *   2. se a versão é a mesma da leitura, grava o objeto
 *      trabalhado (ninguém mexeu no meio);
 *   3. se a versão mudou, aplica SÓ os pontos alterados sobre
 *      o fresco — e só se cada ponto ainda estiver no status
 *      em que o fluxo o encontrou (se outra gravação tocou no
 *      MESMO lote, é conflito de verdade: não grava nada);
 *   4. a gravação em si é condicional (CAS) na versão fresca.
 * Devolve { gravou } ou { gravou:false, conflito } — quem chama
 * decide (descida registra no resumo; leitura de mapa falha a
 * rodada e o mapa fica pendente pra tentar de novo).
 */
export async function gravarCadastroComVersao(
  supabase: Supa,
  cadastroLido: { id: string; data: any },
  alterados: PontoAlterado[]
): Promise<{ gravou: boolean; conflito?: string }> {
  const { data: linhaFresca } = await supabase
    .from("empreendimentos")
    .select("id, data")
    .eq("id", cadastroLido.id)
    .maybeSingle();
  if (!linhaFresca?.data) {
    return { gravou: false, conflito: "o registro sumiu do cadastro antes da gravação" };
  }
  const versaoFresca = versaoDoRegistro(linhaFresca.data);
  let candidato: any;
  if (versaoFresca === versaoDoRegistro(cadastroLido.data)) {
    candidato = cadastroLido.data;
  } else {
    candidato = linhaFresca.data;
    for (const alt of alterados) {
      const pontoFresco = acharPonto(candidato, alt.quadra, alt.lote);
      if (!pontoFresco) {
        return {
          gravou: false,
          conflito: `o lote ${String(alt.quadra)}-${String(alt.lote)} não existe mais no cadastro`,
        };
      }
      if (statusNormalizado(pontoFresco.status) !== alt.statusBase) {
        return {
          gravou: false,
          conflito: `o lote ${String(alt.quadra)}-${String(alt.lote)} foi alterado por outra gravação`,
        };
      }
      const pontos = Array.isArray(candidato.mapaPontos) ? candidato.mapaPontos : [];
      const i = pontos.indexOf(pontoFresco);
      if (i >= 0) pontos[i] = alt.ponto;
    }
  }
  const gravou = await gravarComTravaVersao(supabase, cadastroLido.id, versaoFresca, candidato);
  return gravou
    ? { gravou: true }
    : { gravou: false, conflito: "a versão mudou durante a gravação" };
}
