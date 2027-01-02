// ─────────────────────────────────────────────────────────────
// Cliente dos JOBS de importação (01/01/2027) — as importações
// manuais (mapa e conversa) viraram trabalho em segundo plano:
// iniciar guarda o arquivo DIRETO no Storage (URL assinada,
// fora do limite de corpo da API que matou o mapa de ~5 MB),
// processar anda uma fatia retomável por chamada, e o andamento
// vive no servidor — a folha pode fechar e a barrinha
// (IndicadorImportacao) mostra o numerozinho até o fim.
// ─────────────────────────────────────────────────────────────
import { authFetch } from "../lib/authFetch";

/** Uma importação começou: a barrinha busca a lista uma vez. */
export const EVENTO_IMPORTACAO = "rumo-importacao-comecou";

export interface ProgressoJob {
  pct: number | null;
  feitos: number;
  total: number;
  rotulo: string;
}

export interface JobImportacaoCliente {
  id: string;
  tipo: "conversa" | "mapa";
  status: "aguardando_upload" | "processando" | "concluida" | "falhou";
  fase: string | null;
  nomeArquivo: string;
  grupoJid: string | null;
  empreendimentoId: string | null;
  empreendimentoNome: string | null;
  progresso: ProgressoJob;
  contadores: Record<string, number>;
  resumo: any | null;
  erro: string | null;
  criadaEm: string;
}

async function lerJson(r: Response): Promise<any> {
  return r.json().catch(() => ({}));
}

// ── Detecção do grupo pelo nome do arquivo (01/01/2027) ─────
// A exportação do WhatsApp com o nome original TRAZ o grupo no
// nome do arquivo: "Conversa do WhatsApp com Realiza Alenquer"
// (pt) ou "WhatsApp Chat - Realiza Alenquer" (en). Lendo esse
// nome, a folha PRÉ-seleciona o grupo e ele só CONFIRMA.
// Arquivo renomeado (ex.: "Top1.zip") não declara grupo nenhum
// — dentro das mensagens também não há nome de grupo — e aí a
// folha nasce com o seletor VAZIO: nada de cair no primeiro
// grupo da lista (foi o padrão antigo que jogou 138 linhas da
// conversa do Realiza Alenquer no Base geo).
export function nomeGrupoNoNomeDoArquivo(nomeArquivo: string): string | null {
  const semExt = String(nomeArquivo || "").replace(/\.(zip|txt)$/i, "").trim();
  const m = semExt.match(/^(?:conversa do whatsapp com|whatsapp chat(?:\s*[-–—]\s*|\s+with\s+))/i);
  if (!m) return null;
  const nome = semExt.slice(m[0].length).trim();
  return nome || null;
}

const normalizarNomeGrupo = (s: string): string =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** O jid do grupo detectado pelo nome do arquivo — só devolve
 *  quando casa com EXATAMENTE um grupo monitorado (nome igual,
 *  sem ligar pra caixa/acentos). Sem nome no arquivo, ou nome
 *  que não casa (ou casa com mais de um), devolve null e a
 *  folha fica sem grupo até ele escolher. */
export function detectarGrupoPeloArquivo(
  nomeArquivo: string,
  grupos: { jid: string; nome: string }[]
): string | null {
  const bruto = nomeGrupoNoNomeDoArquivo(nomeArquivo);
  if (!bruto) return null;
  const alvo = normalizarNomeGrupo(bruto);
  const achados = grupos.filter((g) => normalizarNomeGrupo(g.nome) === alvo);
  return achados.length === 1 ? achados[0].jid : null;
}

/** Abre o job no servidor e devolve pra onde subir o arquivo. */
export async function iniciarImportacao(args: {
  tipo: "conversa" | "mapa";
  nomeArquivo: string;
  grupoJid?: string;
  empreendimentoId?: string;
  horario?: string;
}): Promise<{ jobId: string; upload: { bucket: string; path: string; token: string; signedUrl: string }; horarioAjustado?: boolean }> {
  const r = await authFetch("/api/monitoramento/importacoes/iniciar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const j = await lerJson(r);
  if (!r.ok || !j?.jobId || !j?.upload?.signedUrl) {
    throw new Error(j?.mensagem || "Não consegui abrir a importação. Tenta de novo.");
  }
  return j;
}

/** Sobe o arquivo DIRETO pro Storage pela URL assinada (o
 *  mesmo caminho do envio de mídia do WhatsApp): o arquivo
 *  nunca passa pelo corpo da API. */
export async function subirArquivoImportacao(upload: { signedUrl: string }, arquivo: Blob): Promise<void> {
  const subida = await fetch(upload.signedUrl, {
    method: "PUT",
    headers: { "Content-Type": arquivo.type || "application/octet-stream", "x-upsert": "true" },
    body: arquivo,
  });
  if (!subida.ok) {
    throw new Error(`Não consegui subir o arquivo (HTTP ${subida.status}). Tenta de novo.`);
  }
  window.dispatchEvent(new Event(EVENTO_IMPORTACAO));
}

/** Anda UMA fatia do job e devolve o estado fresco. */
export async function processarImportacao(jobId: string): Promise<JobImportacaoCliente> {
  const r = await authFetch(`/api/monitoramento/importacoes/${encodeURIComponent(jobId)}/processar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const j = await lerJson(r);
  if (!r.ok || !j?.job) {
    throw new Error(j?.mensagem || "Não consegui falar com a importação agora.");
  }
  return j.job as JobImportacaoCliente;
}

/** As importações não vistas (rodando, prontas ou falhadas) —
 *  é daqui que a barrinha do sistema vive. */
export async function importacoesAtivas(): Promise<JobImportacaoCliente[]> {
  const r = await authFetch("/api/monitoramento/importacoes/ativas");
  const j = await lerJson(r);
  if (!r.ok) return [];
  return (j?.jobs || []) as JobImportacaoCliente[];
}

export async function marcarImportacaoVista(jobId: string): Promise<void> {
  await authFetch(`/api/monitoramento/importacoes/${encodeURIComponent(jobId)}/vista`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }).catch(() => {});
}

/** Dirige um job até o fim chamando as fatias em sequência
 *  (a folha aberta e a barrinha fazem isso; fechar tudo NÃO
 *  perde o job — ele retoma na próxima chamada). */
export async function dirigirImportacao(
  jobId: string,
  aoAndar?: (job: JobImportacaoCliente) => void,
  parar?: () => boolean
): Promise<JobImportacaoCliente | null> {
  let ultimo: JobImportacaoCliente | null = null;
  for (let i = 0; i < 600; i++) {
    if (parar?.()) return ultimo;
    try {
      ultimo = await processarImportacao(jobId);
    } catch {
      // Rede caiu no meio: o job segue guardado no servidor.
      return ultimo;
    }
    aoAndar?.(ultimo);
    if (ultimo.status === "concluida" || ultimo.status === "falhou") return ultimo;
    await new Promise((res) => setTimeout(res, 350));
  }
  return ultimo;
}

// ── Linhas do resumo (as MESMAS palavras da folha antiga) ────
export function linhasResumoMapa(resumo: any): string[] {
  if (!resumo) return [];
  if (resumo.motivo === "mapa_mais_novo") {
    return ["Este mapa NÃO entrou por cima: já existe um mapa mais novo deste empreendimento. O arquivo ficou guardado na fila, marcado como substituído."];
  }
  const r = resumo.resumo;
  if (!resumo.aplicado || !r) return [];
  const linhas: string[] = ["Mapa aplicado.", `${r.lidos || 0} bolinhas lidas.`];
  if ((r.foraDoEmpreendimento || 0) > 0) linhas.push(`${r.foraDoEmpreendimento} bolinhas do PDF ficaram de fora por serem de outra etapa.`);
  if ((r.novosVendidos || 0) > 0) linhas.push(`${r.novosVendidos} lotes viraram vendido.`);
  if ((r.confirmados || 0) > 0) linhas.push(`${r.confirmados} vendas confirmadas.`);
  if ((r.reservasCaidas?.length || 0) > 0) linhas.push(`${r.reservasCaidas.length} reservas caíram (o lote saiu vendido no mapa).`);
  if ((r.liberados || 0) > 0) linhas.push(`${r.liberados} reservas liberadas.`);
  if ((r.revertidos || 0) > 0) linhas.push(`${r.revertidos} vendidos voltaram a disponível.`);
  if ((r.protegidos || 0) > 0) linhas.push(`${r.protegidos} com selo de divergência.`);
  if ((r.incertos || 0) > 0) linhas.push(`${r.incertos} lotes ficaram pra Revisão.`);
  return linhas;
}

export function linhasResumoConversa(resumo: any): string[] {
  if (!resumo) return [];
  const linhas: string[] = [
    "Conversa importada.",
    `${resumo.lidas || 0} mensagens lidas no arquivo.`,
  ];
  if ((resumo.jaExistiam || 0) > 0) linhas.push(`${resumo.jaExistiam} já existiam e foram puladas.`);
  linhas.push(`${resumo.novas || 0} novas entraram.`);
  if ((resumo.marcacoes || 0) > 0) linhas.push(`${resumo.marcacoes} marcações criadas.`);
  if ((resumo.mapasEnfileirados || 0) > 0) linhas.push(`${resumo.mapasEnfileirados} mapas entraram na fila.`);
  if ((resumo.apagadasRevertidas || 0) > 0) linhas.push(`${resumo.apagadasRevertidas} marcações desfeitas (mensagem apagada).`);
  if ((resumo.praRevisao || 0) > 0) linhas.push(`${resumo.praRevisao} foram pra Revisão.`);
  if ((resumo.falhas || 0) > 0) linhas.push(`${resumo.falhas} falharam no caminho.`);
  return linhas;
}
