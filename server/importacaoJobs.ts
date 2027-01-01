// ─────────────────────────────────────────────────────────────
// IMPORTAÇÕES EM SEGUNDO PLANO (01/01/2027) — a correção de
// fundo do bug que ele pegou no uso real no mesmo dia: as duas
// importações rodavam INTEIRAS numa requisição só e as duas
// morreram sem resposta —
//   · o MAPA nem chegou ao servidor: o PDF do Paes tem ~5 MB e
//     ia em base64 dentro do corpo JSON (~7 MB), acima do
//     limite de corpo da plataforma (4,5 MB): a requisição era
//     recusada antes de qualquer código rodar, sem deixar
//     arquivo, linha nem versão — só o "A importação falhou.";
//   · a CONVERSA processava as centenas de mensagens novas uma
//     a uma (gravar + derivar + descer, várias idas ao banco por
//     mensagem) e a função morria no limite de duração no meio
//     do caminho: 221 mensagens entraram (138 no grupo errado da
//     primeira tentativa, 83 no certo), 1 completou o funil e a
//     resposta nunca voltou pra folha.
//
// O desenho novo (pedido dele): ele sobe o arquivo e aperta o
// botão → o servidor ACEITA E GUARDA o arquivo na hora (upload
// direto pro Storage por URL assinada, fora do limite de corpo
// da API) e devolve o recibo (o job). O processamento anda em
// FATIAs retomáveis: cada chamada de "processar" faz um lote
// bounded e devolve o andamento; a folha pode fechar e o
// progresso aparece no Mapa por corretor (barrinha +
// numerozinho). Retomar/repetir NUNCA duplica — quem segura é
// a mesma dedupe/idempotência de sempre (a conversa pula o que
// já existe; o mapa entra na fila com a regra do mapa mais
// novo). Falha de verdade aparece COM O MOTIVO em palavras
// simples — nunca mais o "A importação falhou." seco.
//
// Este módulo guarda as peças puras (progresso, motivos,
// orçamento da fatia, serialização dos itens da conversa) —
// as rotas e o funil moram em monitoramentoWebhook.ts.
// ─────────────────────────────────────────────────────────────

/** Orçamento de UMA fatia de processamento: a função tem 30s
 *  (vercel.json); a fatia mira ~22s de trabalho e para de pegar
 *  item novo — o orçamento é conferido ENTRE itens, então o
 *  estouro máximo é um item (~2s no funil), o que mantém a
 *  fatia bem abaixo dos 30s. O que ficou continua na próxima
 *  chamada. (22s desde 01/01/2027: com 18s, cada fatia fazia
 *  poucas dezenas de itens e a importação andava devagar
 *  demais no ritmo de abrir-e-fechar do aparelho.) */
export const ORCAMENTO_FATIA_MS = 22_000;
/** Teto de itens por fatia (a conversa processa ~4 mensagens
 *  por segundo no funil completo; quem manda na prática é o
 *  orçamento de tempo acima). */
export const MAX_ITENS_FATIA = 60;
/** Mensagens classificadas por fatia na fase de preparo da
 *  conversa (a classificação grava as apagadas — é mais leve
 *  que o funil, mas tem escrita no banco). */
export const MAX_CLASSIFICACAO_FATIA = 120;
/** Uma fatia em andamento trava o job por este tempo; passou
 *  disso, outra chamada pode assumir (a anterior morreu). */
export const TRAVA_JOB_MS = 45_000;

export type TipoJobImportacao = "conversa" | "mapa";
export type StatusJobImportacao =
  | "aguardando_upload"
  | "processando"
  | "concluida"
  | "falhou";

export interface ContadoresImportacao {
  lidas: number;
  jaExistiam: number;
  novas: number;
  marcacoes: number;
  mapasEnfileirados: number;
  apagadasRevertidas: number;
  apagadasAmbiguas: number;
  praRevisao: number;
  falhas: number;
}

export const contadoresZerados = (): ContadoresImportacao => ({
  lidas: 0,
  jaExistiam: 0,
  novas: 0,
  marcacoes: 0,
  mapasEnfileirados: 0,
  apagadasRevertidas: 0,
  apagadasAmbiguas: 0,
  praRevisao: 0,
  falhas: 0,
});

export interface JobImportacao {
  id: string;
  user_id: string;
  tipo: TipoJobImportacao;
  status: StatusJobImportacao;
  fase: string | null;
  grupo_jid: string | null;
  empreendimento_id: string | null;
  empreendimento_nome: string | null;
  nome_arquivo: string;
  storage_path: string;
  bucket: string;
  horario_mapa: string | null;
  linha_id: string | null;
  cursor: number;
  total_lidas: number;
  total_itens: number;
  itens_feitos: number;
  contadores: Partial<ContadoresImportacao>;
  resumo: Record<string, unknown> | null;
  erro: string | null;
  travado_em: string | null;
  vista: boolean;
  created_at: string;
  updated_at: string;
}

/** O andamento como a barrinha mostra: fase legível, quantas
 *  unidades já foram e o percentual (null enquanto o total
 *  ainda não é conhecido — a barrinha anda sem número). */
export function progressoDoJob(job: JobImportacao): {
  rotulo: string;
  feitas: number;
  total: number;
  percentual: number | null;
} {
  if (job.tipo === "mapa") {
    if (job.status === "concluida") return { rotulo: "Mapa importado", feitas: 1, total: 1, percentual: 100 };
    if (job.fase === "lendo") return { rotulo: "Lendo o mapa…", feitas: 0, total: 1, percentual: null };
    return { rotulo: "Guardando o mapa…", feitas: 0, total: 1, percentual: null };
  }
  if (job.fase === "classificar") {
    const total = job.total_lidas || 0;
    const feitas = Math.min(job.cursor || 0, total);
    return {
      rotulo: "Conferindo a conversa…",
      feitas,
      total,
      percentual: total > 0 ? Math.floor((feitas / total) * 100) : null,
    };
  }
  const total = job.total_itens || 0;
  const feitas = Math.min(job.itens_feitos || 0, total);
  return {
    rotulo: "Importando a conversa…",
    feitas,
    total,
    percentual: total > 0 ? Math.floor((feitas / total) * 100) : null,
  };
}

/** O motivo da falha em palavras simples — o que a barrinha e
 *  a folha mostram. NUNCA o erro técnico cru. */
export function mensagemSimplesDeErro(erro: unknown): string {
  const bruto = String((erro as any)?.message || erro || "");
  if (/arquivo_invalido|Não achei a conversa/i.test(bruto))
    return "Não achei a conversa nesse arquivo. Exporta pelo WhatsApp (abrir a conversa → Exportar conversa) e tenta de novo.";
  if (/conversa_vazia/i.test(bruto))
    return "O arquivo não tem mensagens no formato da exportação do WhatsApp.";
  if (/conversa_muito_grande/i.test(bruto))
    return "A conversa passou de 20 mil mensagens — exporta um período menor.";
  if (/arquivo_muito_grande/i.test(bruto))
    return "O arquivo passou de 30 MB — exporta um período menor da conversa.";
  if (/grupo_nao_monitorado/i.test(bruto))
    return "Esse grupo não está entre os que o Monitoramento acompanha.";
  if (/PDF válido|validarBytesPdf/i.test(bruto))
    return "O arquivo não é um PDF válido — envia o PDF do mapa, o mesmo que vai pro grupo.";
  if (/não encontrado no cadastro/i.test(bruto))
    return "Não achei esse empreendimento no cadastro.";
  if (/storage|upload|download/i.test(bruto))
    return "Não consegui guardar o arquivo. Confere a conexão e tenta de novo.";
  return "Algo deu errado no meio da importação. Tenta de novo — o que já entrou não duplica.";
}

/** A trava do job ainda vale? (outra fatia rodando agora) */
export function travaValida(job: JobImportacao, agoraMs: number): boolean {
  if (!job.travado_em) return false;
  const t = new Date(job.travado_em).getTime();
  return Number.isFinite(t) && agoraMs - t < TRAVA_JOB_MS;
}

/** O erro de leitura gravado no documento do mapa é VEREDITO
 *  FINAL pro job? Só quando quem escreveu foi o leitor VIGENTE.
 *  Erro de leitor ANTIGO (leitorVersao menor que a atual) NÃO
 *  encerra o job: a fila de mapas relee a linha com o leitor novo
 *  (é o desenho da varredura — leitorVersao < atual volta pra
 *  fila), e o job segue acompanhando até a releitura sair. Foi
 *  assim que o job do mapa da 3ª Etapa morreu em 01/01/2027: a
 *  fase "lendo" tratou o erro do leitor 5 como final minutos
 *  antes de o leitor 6 (casamento parcial) entrar no ar. */
export function erroDeLeituraEhFinal(doc: any, versaoLeitorAtual: number): boolean {
  if (!doc?.erroLeitura) return false;
  return Number(doc.leitorVersao || 0) >= versaoLeitorAtual;
}

// ── Itens da conversa (o trabalho fatiado) ──────────────────
// Na fase de preparo, a conversa inteira é classificada e o
// motor roda UMA vez sobre o histórico mesclado — exatamente
// como a rota síncrona fazia. O que muda: em vez de executar o
// funil de cada mensagem nova na mesma requisição, cada
// mensagem vira um ITEM guardado (com o resultado e a marcação
// já calculados), e as fatias executam o funil item a item.
// Datas viram ISO na ida e voltam a Date na volta.

export interface ItemImportacaoConversa {
  /** Id determinístico da mensagem importada (imp-conv-…). */
  entradaId: string;
  msg: {
    dataHora: string;
    remetenteNome: string;
    remetenteJid?: string;
    texto: string;
    tipoMidia: string;
    apagada: boolean;
    editada: boolean;
    nomeArquivo?: string;
  };
  /** O `resultado` pronto da linha (com o selo de origem). */
  resultado: Record<string, unknown>;
  /** A marcação do motor (serializada), quando a mensagem marcou. */
  marcacao: Record<string, unknown> | null;
  /** Quantas marcações o motor gerou pra esta mensagem. */
  nMarcacoes: number;
  /** Caiu pra Revisão? */
  ehRevisao: boolean;
  /** Marcações do mesmo lote (pré-calculadas pra derivação). */
  marcacoesDoLote: Array<{ mensagemId: string; clienteNome: string | null; corretorNome: string }> | null;
  /** Pedidos de liberação gerados por esta mensagem. */
  liberacoes: Array<{ origemMensagemId: string; chave: string; tipo: string }>;
  /** O documento da fila, quando a mensagem trouxe um PDF que subiu. */
  fila: Record<string, unknown> | null;
  /** A linha tem empreendimento de mapa pra regra do mais novo. */
  filaEmpreendimento: string | null;
}

const CAMPOS_DATA_MARCACAO = ["dataHora", "expiraEm", "confirmadaEm"] as const;

/** Marca do motor → item: datas viram ISO. */
export function serializarMarcacao(marcacao: any): Record<string, unknown> {
  const saida: Record<string, unknown> = { ...marcacao };
  for (const c of CAMPOS_DATA_MARCACAO) {
    const v = marcacao?.[c];
    saida[c] = v instanceof Date ? v.toISOString() : (v ?? null);
  }
  return saida;
}

/** Item → marcação do motor: datas voltam a Date. */
export function reviverMarcacao(dados: Record<string, unknown> | null): any {
  if (!dados) return null;
  const saida: Record<string, unknown> = { ...dados };
  for (const c of CAMPOS_DATA_MARCACAO) {
    const v = dados[c];
    saida[c] = typeof v === "string" ? new Date(v) : null;
  }
  return saida;
}
