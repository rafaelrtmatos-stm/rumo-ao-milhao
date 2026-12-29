/**
 * dbService.ts — online-first com fallback offline
 *
 * Correção 413: mapaImagemBase64 é enviado em rota separada
 * PUT /api/empreendimentos/:id       → dados sem a imagem base64
 * PUT /api/empreendimentos/:id/mapa  → apenas { mapaImagemBase64 }
 */

import { lerLocalizacao } from "./lib/localizacao";
import { Empreendimento, Cliente, Venda, AppConfig } from './types';
import { authFetch } from './lib/authFetch';
import { preservarImagensLocais } from './lib/camposPesados';
import {
  ConflitoDeltaError,
  corpoAlteradosLotes,
  divergenciasLotes,
  divergenciasPontos,
  mesclarLotesInfo,
  mesclarPontos,
  salvarComReconciliacao,
  type AlteracaoLote,
  type AlteracaoPonto,
} from './lib/pontosDelta';
import { db } from './offlineDb';
import { enqueue, processSyncQueue, pullFromServer } from './syncService';

export function setCurrentUser(_id: string) {}

// ── Salvamento honesto offline (regra do Rafael, 21/12/2026) ─────────────────
// Sem internet, salvar NÃO escreve no aparelho nem enfileira como se
// tivesse salvado: a operação é recusada e a OfflineStatusBar avisa que
// salvar precisa de internet. Ler (cache local) segue liberado offline.
export class OfflineSaveError extends Error {
  constructor() {
    super('Sem internet: conecte-se para salvar. Nada foi salvo.');
    this.name = 'OfflineSaveError';
  }
}

function assertOnlineParaSalvar() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    try {
      window.dispatchEvent(new CustomEvent('rumo:salvar-offline-bloqueado'));
    } catch {}
    throw new OfflineSaveError();
  }
}


// ── Etapa 1 — trava de versão dos empreendimentos ─────────────────────────────
// Cada cadastro carrega `_versao`; toda gravação declara a versão em
// que se baseou e o servidor recusa (409) se outra tela gravou antes.
// Contra o AUTOCONFLITO (a mesma tela gravando em sequência —
// persistDev + pontos + mapa), duas regras aqui:
//   1. fila de gravações POR empreendimento: upsert, pontos e mapa
//      rodam um de cada vez, nunca em paralelo;
//   2. a versão ENVIADA é sempre a dos dados que a tela leu. Só há uma
//      exceção: gravações desta tela que já estavam na fila quando a
//      anterior terminou partem da versão que ela devolveu. Uma cópia
//      antiga (formulário, mapa aberto) nunca herda versão mais nova,
//      nem depois do Recarregar.
//   3. gravou, a tela recebe só o carimbo novo (EVENTO_VERSAO_GRAVADA).
export const EVENTO_CONFLITO_VERSAO = 'rumo:conflito-versao';
export const EVENTO_VERSAO_GRAVADA = 'rumo:versao-gravada';

export class ErroConflitoVersao extends Error {
  empreendimentoId?: string;
  versaoAtual?: number | null;
  constructor(empreendimentoId?: string, versaoAtual?: number | null) {
    super('Este cadastro foi atualizado em outra tela. A sua alteração NÃO foi salva.');
    this.name = 'ErroConflitoVersao';
    this.empreendimentoId = empreendimentoId;
    this.versaoAtual = versaoAtual;
  }
}

// Sessão expirada (401): o token de login venceu (vale 7 dias) e o
// servidor recusou a gravação. Erro PRÓPRIO, com mensagem clara —
// antes o 401 caía no erro genérico e a tela mostrava só "Erro 401",
// sem dizer o que fazer. Quem chama decide o aviso; a recuperação
// (ir pro login) é do evento EVENTO_SESSAO_EXPIRADA do authFetch.
export class ErroSessaoExpirada extends Error {
  constructor() {
    super('Sua sessão expirou. Faça login novamente para salvar.');
    this.name = 'ErroSessaoExpirada';
  }
}

export function dispararAvisoConflitoVersao(empreendimentoId?: string, versaoAtual?: number | null) {
  try {
    window.dispatchEvent(
      new CustomEvent(EVENTO_CONFLITO_VERSAO, {
        detail: { empreendimentoId, versaoAtual },
      })
    );
  } catch {}
}

// Gravações desta tela que deram certo, por cadastro: de qual versão
// partiram e qual o servidor devolveu.
const gravadas = new Map<string, Array<{ de: number; para: number }>>();
const filasGravacaoDev = new Map<string, Promise<unknown>>();

function versaoValida(v: unknown): number | null {
  return Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null;
}
const versaoDaTela = (v: unknown): number => versaoValida(v) ?? 0;

function registrarGravacao(id: string, de: number, para: number) {
  if (para === de) return;
  gravadas.set(id, [...(gravadas.get(id) || []), { de, para }]);
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_VERSAO_GRAVADA, { detail: { empreendimentoId: id, de, para } }));
  } catch {}
}

// A fila offline (syncService) avisa quando consegue gravar um cadastro.
try {
  window.addEventListener('rumo:versao-adotada', (e: Event) => {
    const d = (e as CustomEvent).detail || {};
    const para = versaoValida(d.versao);
    if (d.empreendimentoId && para !== null) registrarGravacao(d.empreendimentoId, versaoDaTela(d.de), para);
  });
} catch {}

/** Quem entra na fila guarda quantas gravações já tinham terminado: só
 *  as que terminarem DEPOIS disso podem adiantar a versão enviada. */
function marcaDaFila(id: string): number {
  return (gravadas.get(id) || []).length;
}
function versaoParaEnviar(id: string, daTela: unknown, marca: number): number {
  let v = versaoDaTela(daTela);
  for (const g of (gravadas.get(id) || []).slice(marca)) if (g.de === v) v = g.para;
  return v;
}

/**
 * Serializa as gravações de UM empreendimento: a tarefa só roda
 * quando a anterior daquele cadastro terminou (com sucesso ou não).
 * A tarefa recebe a versão a declarar, a partir da que a tela leu.
 */
export function enfileirarGravacaoDev<T>(
  id: string,
  daTela: unknown,
  tarefa: (versaoEsperada: number) => Promise<T>
): Promise<T> {
  const marca = marcaDaFila(id);
  const anterior = filasGravacaoDev.get(id) ?? Promise.resolve();
  const resultado = anterior
    .catch(() => {})
    .then(() => tarefa(versaoParaEnviar(id, daTela, marca)));
  filasGravacaoDev.set(id, resultado.catch(() => {}));
  return resultado;
}

/** Idem pra gravação que toca vários cadastros de uma vez (POST da
 *  lista): espera as filas de todos e se registra em todas. */
function enfileirarGravacaoDevs<T>(
  itens: any[],
  tarefa: (versao: (item: any) => number) => Promise<T>
): Promise<T> {
  const marcas = new Map(itens.map((i) => [i.id, marcaDaFila(i.id)]));
  const anteriores = itens.map((i) => filasGravacaoDev.get(i.id) ?? Promise.resolve());
  const resultado = Promise.all(anteriores.map((p) => p.catch(() => {}))).then(() =>
    tarefa((i) => versaoParaEnviar(i.id, i._versao, marcas.get(i.id) ?? 0))
  );
  const registrada = resultado.catch(() => {});
  for (const i of itens) filasGravacaoDev.set(i.id, registrada);
  return resultado;
}

/** Adota a versão devolvida e grava no cache local (Dexie) sem
 *  avisar assinantes — a tela já tem o conteúdo; só o carimbo muda. */
async function adotarVersaoNoCache(id: string, de: number, versao: unknown, dados?: any) {
  if (versaoValida(versao) !== null) registrarGravacao(id, de, versao as number);
  const v = versaoValida(versao);
  if (v === null) return;
  try {
    const existente = await db.empreendimentos.get(id);
    if (existente) {
      await db.empreendimentos.put({
        id,
        data: { ...(existente.data as any), ...(dados || {}), _versao: v },
        syncStatus: 'synced',
        updatedAt: Date.now(),
      });
    }
  } catch {}
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Leitor único: src/lib/localizacao.ts
export const extrairCoordenadasDoLink = (url?: string) => lerLocalizacao(url);

function injectCoordenadas(dev: Empreendimento): Empreendimento {
  const link = (dev as any).googleMapsUrl || (dev as any).linkGoogleMaps || (dev as any).mapaLocalizacaoUrl;
  
  if (link && (!dev.lat || !dev.lng || dev.lat === 0)) {
    const coords = extrairCoordenadasDoLink(link);
    if (coords) {
      return { ...dev, lat: coords.lat, lng: coords.lng };
    }
  }
  return dev;
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await authFetch(path);
  if (!res.ok) {
    if (res.status === 401) throw new ErroSessaoExpirada();
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any)?.error || `Erro ${res.status}`);
  }
  return res.json();
}

// Detecção central do conflito de versão: apiPut/apiPost leem o
// `codigo` da resposta 409, disparam o aviso (ConflitoVersaoAviso no
// App) e lançam ErroConflitoVersao — quem chama NÃO enfileira pra
// retentar com a versão velha.
async function erroDaResposta(res: Response): Promise<Error> {
  // 401 = sessão expirada: erro próprio e claro (a resposta do
  // servidor traz `message`, não `error` — era daí que saía o
  // "Erro 401" seco da tela).
  if (res.status === 401) return new ErroSessaoExpirada();
  const err: any = await res.json().catch(() => ({}));
  if (res.status === 409 && err?.codigo === 'conflito-versao') {
    dispararAvisoConflitoVersao(err.empreendimentoId, err.versaoAtual);
    return new ErroConflitoVersao(err.empreendimentoId, err.versaoAtual);
  }
  return new Error(err?.error || `Erro ${res.status}`);
}

async function apiPut(path: string, body: unknown): Promise<any> {
  let attempts = 0;
  while (attempts < 2) {
    try {
      const res = await authFetch(path, { method: 'PUT', body: JSON.stringify(body) });
      if (!res.ok) throw await erroDaResposta(res);
      return await res.json().catch(() => ({}));
    } catch (err: any) {
      // Conflito não se retenta: a versão declarada já era velha.
      // Sessão expirada também não: repetir com o mesmo token morto
      // só devolveria outro 401.
      if (err instanceof ErroConflitoVersao) throw err;
      if (err instanceof ErroSessaoExpirada) throw err;
      attempts++;
      if (attempts >= 2) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

async function apiPost(path: string, body: unknown): Promise<any> {
  const res = await authFetch(path, { method: 'POST', body: JSON.stringify(body) });
  if (!res.ok) throw await erroDaResposta(res);
  return res.json().catch(() => ({}));
}

async function apiDelete(path: string): Promise<void> {
  const res = await authFetch(path, { method: 'DELETE' });
  if (!res.ok) {
    if (res.status === 401) throw new ErroSessaoExpirada();
    const err = await res.json().catch(() => ({}));
    throw new Error((err as any)?.error || `Erro ${res.status}`);
  }
}

// ── Empreendimentos ───────────────────────────────────────────────────────────

async function getEmpreendimentos(): Promise<Empreendimento[]> {
  // 1. Ler dados salvos localmente (Dexie e localStorage) para prevenir perda de visibilidade
  let localItems: Empreendimento[] = [];
  let temPendentesDevs = false;
  try {
    const records = await db.empreendimentos.filter(r => r.syncStatus !== 'deleted').toArray();
    temPendentesDevs = records.some(r => r.syncStatus === 'pending');
    localItems = records.map(r => injectCoordenadas(r.data));
  } catch (e) {
    console.warn('[db] Erro ao ler Dexie:', e);
  }
  if (localItems.length === 0) {
    try {
      const raw = localStorage.getItem('lotes_empreendimentos');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localItems = parsed.map((r: any) => injectCoordenadas(r));
        }
      }
    } catch {}
  }

  // ABERTURA RÁPIDA (stale-while-revalidate): com cache local válido e sem
  // edições pendentes de sincronizar, devolve o cache NA HORA e atualiza
  // pela API em segundo plano (os assinantes recebem os dados novos).
  // Sem cache, ou com pendências, mantém o comportamento de sempre.
  if (localItems.length > 0 && !temPendentesDevs) {
    if (navigator.onLine) void atualizarEmpreendimentosEmSegundoPlano(localItems);
    return localItems;
  }

  if (navigator.onLine) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      const res = await authFetch('/api/empreendimentos', {
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items: Empreendimento[] = await res.json();

      if (Array.isArray(items) && items.length > 0) {
        // Lista leve: mantém as imagens que o aparelho já baixou sob demanda
        const itemsMesclados = preservarImagensLocais(items, localItems);
        // Salva no IndexedDB em segundo plano com bulkPut sem travar a inicialização do app
        (async () => {
          try {
            const now = Date.now();
            const bulkItems = itemsMesclados.map(item => ({
              id: item.id,
              data: item,
              syncStatus: 'synced' as const,
              updatedAt: now,
            }));
            await db.empreendimentos.bulkPut(bulkItems);
          } catch (cacheErr) {
            console.warn('[db] Falha ao persistir cache local de empreendimentos:', cacheErr);
          }
        })();
        return itemsMesclados.map(r => injectCoordenadas(r));
      } else if (localItems.length > 0) {
        // Se o servidor estiver vazio (ex: reinício enquanto Supabase estava inacessível),
        // preserva os dados que o usuário já tinha e os envia ao servidor para persistir em disco!
        console.warn('[db] Servidor com 0 empreendimentos; restaurando cache local salvo...');
        saveEmpreendimentos(localItems).catch(console.warn);
        return localItems;
      }
    } catch (err) {
      console.warn('[db] getEmpreendimentos API falhou, usando cache:', err);
    }
  }

  return localItems;
}

// Atualização em segundo plano: Corte 3 do egress (23/12/2026) — NÃO
// baixa mais a lista inteira. Quem atualiza o cache local é o pull
// delta do syncService (checagem leve de versões + baixa só do que
// mudou; com fallback pra baixa completa). Aqui só relê o cache
// atualizado e avisa os assinantes. Falha em silêncio — a tela já
// abriu com o cache e nada pode travar por causa desta atualização.
async function atualizarEmpreendimentosEmSegundoPlano(localItems: Empreendimento[]): Promise<void> {
  try {
    await pullFromServer();
    const records = await db.empreendimentos.filter(r => r.syncStatus !== 'deleted').toArray();
    if (records.length > 0) {
      notificarDevs(records.map(r => injectCoordenadas(r.data)));
    } else if (localItems.length > 0) {
      // Servidor vazio: mesmo resgate do caminho principal.
      saveEmpreendimentos(localItems).catch(() => {});
    }
  } catch {}
}

async function saveEmpreendimentos(items: Empreendimento[]): Promise<void> {
  assertOnlineParaSalvar();
  if (navigator.onLine) {
    // POST da lista serializado com as gravações individuais dos
    // mesmos cadastros; cada item declara a versão adotada no cache.
    const enviadas = new Map<string, number>();
    const resposta = await enfileirarGravacaoDevs(
      items,
      async (versao) => {
        const itemsSemImagem = items.map((item) => {
          enviadas.set(item.id, versao(item));
          return { ...stripBase64(item), _versao: versao(item) };
        });
        return apiPost('/api/empreendimentos', itemsSemImagem);
      }
    );
    const versoes: Record<string, number> = resposta?.versoes || {};
    const now = Date.now();
    for (const item of items) {
      const versaoFinal = versoes[item.id] ?? (item as any)._versao;
      if (versoes[item.id] !== undefined) registrarGravacao(item.id, enviadas.get(item.id) ?? 0, versoes[item.id]);
      await db.empreendimentos.put({
        id: item.id,
        data: { ...item, _versao: versaoFinal },
        syncStatus: 'synced',
        updatedAt: now,
      });
    }
    // Imagem base64 vai pela rota /mapa, na mesma fila do cadastro.
    for (const item of items) {
      if ((item as any).mapaImagemBase64) {
        await salvarMapaEmpreendimento(item.id, {
          mapaImagemBase64: (item as any).mapaImagemBase64,
          _versao: versoes[item.id] ?? (item as any)._versao,
        }).catch((e) => {
          if (e instanceof ErroConflitoVersao) throw e;
          console.warn('[db] upload mapa imagem falhou:', e);
        });
      }
    }
    return;
  }
  const now = Date.now();
  for (const item of items) {
    const comVersao = { ...item, _versao: versaoDaTela((item as any)._versao) };
    await db.empreendimentos.put({ id: item.id, data: comVersao, syncStatus: 'pending', updatedAt: now });
    await enqueue('empreendimento', 'upsert', item.id, comVersao);
  }
}

async function upsertEmpreendimento(item: Empreendimento): Promise<number> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(item.id);
  return enfileirarGravacaoDev(item.id, (item as any)._versao, async (esperada) => {
    const itemComVersao = { ...item, _versao: esperada };
    await db.empreendimentos.put({ id: item.id, data: itemComVersao, syncStatus: 'pending', updatedAt: Date.now() });

    if (navigator.onLine) {
      try {
        // 1. Dados limpos de campos pesados e imagens data: URLs gigantes
        const payload = { ...stripHeavy(itemComVersao), _versao: esperada };
        console.log('[db] upsertEmpreendimento payload size:', JSON.stringify(payload).length, 'bytes');
        const resposta = await apiPut(`/api/empreendimentos/${encId}`, payload);
        let versaoFinal = versaoValida(resposta?._versao) ?? esperada;
        await adotarVersaoNoCache(item.id, esperada, versaoFinal, itemComVersao);

        // 2. Se houver nova imagem base64 temporária sendo substituída por url permanente
        const hasUrl = !!(item as any).mapaImagemUrl && !(item as any).mapaImagemUrl.startsWith('data:');
        const base64Val = (item as any).mapaImagemBase64 || '';
        if (hasUrl && base64Val) {
          const respMapa = await apiPut(`/api/empreendimentos/${encId}/mapa`, {
            mapaImagemBase64: null,
            _versao: versaoFinal,
          }).catch((e) => {
            if (e instanceof ErroConflitoVersao) throw e;
            return null;
          });
          if (respMapa) {
            const antes = versaoFinal;
            versaoFinal = versaoValida(respMapa._versao) ?? versaoFinal;
            await adotarVersaoNoCache(item.id, antes, versaoFinal);
          }
        }
        return versaoFinal;
      } catch (err) {
        // Conflito de versão NÃO vai pra fila offline: retentar com a
        // versão velha só repetiria a recusa (o aviso já foi disparado).
        if (err instanceof ErroConflitoVersao) throw err;
        console.warn('[db] upsertEmpreendimento falhou online, enfileirando para sincronização offline:', err);
      }
    }
    await enqueue('empreendimento', 'upsert', item.id, itemComVersao);
    processSyncQueue();
    return esperada;
  });
}

// Pontos (bolinhas) pela fila do cadastro: parte da versão adotada,
// adota a devolvida. Conflito lança ErroConflitoVersao (aviso já
// disparado no centro) pra tela reverter pro estado do servidor.
async function salvarPontosEmpreendimento(id: string, mapaPontos: any[], versaoBase?: number): Promise<number> {
  assertOnlineParaSalvar();
  return enfileirarGravacaoDev(id, versaoBase, async (esperada) => {
    const resposta = await apiPut(`/api/empreendimentos/${encodeURIComponent(id)}/pontos`, {
      mapaPontos,
      _versao: esperada,
    });
    const versaoFinal = versaoValida(resposta?._versao) ?? esperada;
    await adotarVersaoNoCache(id, esperada, versaoFinal, { mapaPontos });
    return versaoFinal;
  });
}

// ── Salvamento DELTA de situação/reserva (pacote essencial de
// velocidade, 28/12/2026) ─────────────────────────────────────────
// Trocar a situação de um lote NÃO sobe mais o cadastro inteiro:
// viajam só os pontos/lotes alterados (poucos KB), o servidor mescla
// sobre o que tem, e um conflito de `_versao` causado por OUTROS
// lotes é reconciliado (busca o registro atual, confere se os lotes
// deste salvamento seguem na base que a tela viu e retenta com a
// versão atual, pela trava). Divergência nos MESMOS lotes continua
// conflito de verdade: aviso + ErroConflitoVersao, como sempre.

interface DesfechoPutDelta {
  ok: boolean;
  json?: any;
  conflito?: boolean;
  versaoAtual?: number | null;
  erro?: Error;
}

/** PUT que NÃO dispara o aviso de conflito: quem decide entre
 *  reconciliar e avisar é a camada delta. Erro comum tem UMA nova
 *  tentativa curta, igual ao apiPut. */
async function putDelta(path: string, body: unknown): Promise<DesfechoPutDelta> {
  let ultimoErro: Error | null = null;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const res = await authFetch(path, { method: 'PUT', body: JSON.stringify(body) });
      if (res.ok) return { ok: true, json: await res.json().catch(() => ({})) };
      // 401 = sessão expirada: o erro próprio e claro do PR #31.
      if (res.status === 401) return { ok: false, conflito: false, erro: new ErroSessaoExpirada() };
      const err: any = await res.json().catch(() => ({}));
      if (res.status === 409 && err?.codigo === 'conflito-versao') {
        return { ok: false, conflito: true, versaoAtual: versaoValida(err.versaoAtual) };
      }
      return { ok: false, conflito: false, erro: new Error(err?.error || `Erro ${res.status}`) };
    } catch (e) {
      ultimoErro = e instanceof Error ? e : new Error(String(e));
      if (tentativa === 0) await new Promise((r) => setTimeout(r, 400));
    }
  }
  return { ok: false, conflito: false, erro: ultimoErro || new Error('Falha de rede.') };
}

/** Leitura silenciosa do registro atual (pra reconciliação): sem
 *  mexer no cache nem avisar assinantes — quem grava o desfecho no
 *  cache é o adotarVersaoNoCache do salvamento vencedor. A lista
 *  leve traz mapaPontos e lotesInfo (só as imagens ficam de fora). */
async function buscarRegistroAtualSilencioso(id: string): Promise<Record<string, any> | null> {
  const items = await apiGet<any[]>(`/api/empreendimentos?ids=${encodeURIComponent(id)}`);
  const achado = Array.isArray(items) ? items.find((i) => i.id === id) : null;
  return achado ?? null;
}

/** Salva SÓ as bolinhas alteradas (delta da rota /pontos), com
 *  reconciliação de conflito. `pontosCompletos` é a lista inteira
 *  como a tela a tem — serve só pro cache local no caminho feliz
 *  (sem reconciliação); com reconciliação, o cache recebe a lista do
 *  servidor com os alterados aplicados. */
async function salvarPontosAlteradosEmpreendimento(
  id: string,
  alteracoes: AlteracaoPonto[],
  versaoBase?: number,
  pontosCompletos?: any[]
): Promise<number> {
  assertOnlineParaSalvar();
  const alterados = (alteracoes || []).map((a) => a.ponto);
  return enfileirarGravacaoDev(id, versaoBase, async (esperada) => {
    const encId = encodeURIComponent(id);
    try {
      const r = await salvarComReconciliacao({
        versaoEsperada: esperada,
        tentar: async (v) => {
          const resp = await putDelta(`/api/empreendimentos/${encId}/pontos`, { alterados, _versao: v });
          if (resp.ok) return versaoValida(resp.json?._versao) ?? v;
          if (resp.conflito) throw new ConflitoDeltaError(resp.versaoAtual);
          throw resp.erro || new Error('Falha ao salvar os pontos.');
        },
        buscarRegistroAtual: () => buscarRegistroAtualSilencioso(id),
        divergenciasNoAtual: (reg) => divergenciasPontos((reg as any).mapaPontos || [], alteracoes),
      });
      const pontosCache = r.registroAtual
        ? mesclarPontos((r.registroAtual as any).mapaPontos || [], alterados)
        : pontosCompletos;
      await adotarVersaoNoCache(id, r.versaoBaseUsada, r.versao, pontosCache ? { mapaPontos: pontosCache } : undefined);
      return r.versao;
    } catch (e) {
      if (e instanceof ConflitoDeltaError) {
        dispararAvisoConflitoVersao(id, e.versaoAtual);
        throw new ErroConflitoVersao(id, e.versaoAtual);
      }
      throw e;
    }
  });
}

/** Salva SÓ as entradas de lotesInfo alteradas (delta da rota
 *  /lotes), com a mesma reconciliação. */
async function salvarLotesAlteradosEmpreendimento(
  id: string,
  alteracoes: AlteracaoLote[],
  versaoBase?: number,
  lotesCompletos?: Record<string, any>
): Promise<number> {
  assertOnlineParaSalvar();
  const alterados = corpoAlteradosLotes(alteracoes || []);
  return enfileirarGravacaoDev(id, versaoBase, async (esperada) => {
    const encId = encodeURIComponent(id);
    try {
      const r = await salvarComReconciliacao({
        versaoEsperada: esperada,
        tentar: async (v) => {
          const resp = await putDelta(`/api/empreendimentos/${encId}/lotes`, { alterados, _versao: v });
          if (resp.ok) return versaoValida(resp.json?._versao) ?? v;
          if (resp.conflito) throw new ConflitoDeltaError(resp.versaoAtual);
          throw resp.erro || new Error('Falha ao salvar os lotes.');
        },
        buscarRegistroAtual: () => buscarRegistroAtualSilencioso(id),
        divergenciasNoAtual: (reg) => divergenciasLotes((reg as any).lotesInfo || {}, alteracoes),
      });
      const lotesCache = r.registroAtual
        ? mesclarLotesInfo((r.registroAtual as any).lotesInfo || {}, alterados)
        : lotesCompletos;
      await adotarVersaoNoCache(id, r.versaoBaseUsada, r.versao, lotesCache ? { lotesInfo: lotesCache } : undefined);
      return r.versao;
    } catch (e) {
      if (e instanceof ConflitoDeltaError) {
        dispararAvisoConflitoVersao(id, e.versaoAtual);
        throw new ErroConflitoVersao(id, e.versaoAtual);
      }
      throw e;
    }
  });
}

// Campos do mapa (imagem/recorte/backup) pela mesma fila.
async function salvarMapaEmpreendimento(id: string, campos: Record<string, any>): Promise<number> {
  assertOnlineParaSalvar();
  return enfileirarGravacaoDev(id, campos?._versao, async (esperada) => {
    const resposta = await apiPut(`/api/empreendimentos/${encodeURIComponent(id)}/mapa`, {
      ...campos,
      _versao: esperada,
    });
    const versaoFinal = versaoValida(resposta?._versao) ?? esperada;
    await adotarVersaoNoCache(id, esperada, versaoFinal, campos);
    return versaoFinal;
  });
}

// Botão "Recarregar" do aviso de conflito: busca o cadastro como
// está no servidor, adota a versão dele, atualiza o cache e avisa a
// tela (assinantes). Devolve o registro do servidor (com as imagens
// locais preservadas) pra quem precisa reverter a tela na hora.
async function recarregarEmpreendimentoDoServidor(id: string): Promise<Empreendimento | null> {
  const items = await apiGet<Empreendimento[]>(
    `/api/empreendimentos?ids=${encodeURIComponent(id)}`
  );
  const doServidor = Array.isArray(items) ? items.find((i) => i.id === id) : null;
  if (!doServidor) return null;
  let local: any = null;
  try {
    local = (await db.empreendimentos.get(id))?.data ?? null;
  } catch {}
  const mesclado = preservarImagensLocais([doServidor], local ? [local] : [])[0];
  try {
    await db.empreendimentos.put({
      id,
      data: mesclado,
      syncStatus: 'synced',
      updatedAt: Date.now(),
    });
    const records = await db.empreendimentos.filter(r => r.syncStatus !== 'deleted').toArray();
    if (records.length > 0) notificarDevs(records.map(r => injectCoordenadas(r.data)));
  } catch {}
  return injectCoordenadas(mesclado);
}

async function deleteEmpreendimento(id: string): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(id);
  await db.empreendimentos.delete(id);
  if (navigator.onLine) {
    try {
      await apiDelete(`/api/empreendimentos/${encId}`);
      return;
    } catch (err) {
      console.warn('[db] deleteEmpreendimento API falhou, enfileirando:', err);
    }
  }
  await enqueue('empreendimento', 'delete', id);
  processSyncQueue();
}

// ── Mapa sob demanda ──────────────────────────────────────────────────────────
// A lista de empreendimentos não carrega mais as imagens de mapa em
// base64 (ver server/listasLeves). Quando o mapa de um empreendimento
// marcado com `temMapaImagem` é aberto, a seção chama esta função: ela
// busca só os campos de imagem daquele empreendimento, mescla no
// registro do cache local (Dexie) e avisa os assinantes — o App recebe a
// lista atualizada pelo mesmo caminho das atualizações em segundo plano
// e o mapa aparece. Nas próximas aberturas a imagem já está no aparelho.
async function carregarMapaEmpreendimento(devAtual: Empreendimento): Promise<Empreendimento | null> {
  try {
    const campos = await apiGet<Record<string, unknown>>(
      `/api/empreendimentos/${encodeURIComponent(devAtual.id)}/mapa`,
    );
    if (!campos || Object.keys(campos).length === 0) return null;
    const mesclado = { ...devAtual, ...campos } as Empreendimento;
    try {
      const existente = await db.empreendimentos.get(devAtual.id);
      await db.empreendimentos.put({
        id: devAtual.id,
        data: mesclado,
        syncStatus: existente?.syncStatus ?? 'synced',
        updatedAt: Date.now(),
      });
      const records = await db.empreendimentos.filter(r => r.syncStatus !== 'deleted').toArray();
      if (records.length > 0) notificarDevs(records.map(r => injectCoordenadas(r.data)));
    } catch (e) {
      console.warn('[db] carregarMapaEmpreendimento: falha ao mesclar no cache local:', e);
    }
    return mesclado;
  } catch (e) {
    console.warn('[db] carregarMapaEmpreendimento falhou:', e);
    return null;
  }
}

function stripBase64(item: Empreendimento): Empreendimento {
  const {
    mapaImagemBase64,
    mapaImagemLeveBase64,
    mapaImagemMedResBase64,
    mapaImagemHighResBase64,
    mapaPdfOriginalBase64,
    ...rest
  } = item as any;
  return rest as Empreendimento;
}

// Remove tudo pesado — imagens base64 e data: URLs gigantes (mantém pontos e lotesInfo leves)
function stripHeavy(item: Empreendimento): Empreendimento {
  const {
    mapaImagemBase64,
    mapaImagemLeveBase64,
    mapaImagemMedResBase64,
    mapaImagemHighResBase64,
    mapaPdfOriginalBase64,
    ...rest
  } = item as any;

  const cleanRest = { ...rest };
  // Se mapaImagemUrl ou mapaPdfUrl forem data: URLs grandes, remove do payload para não sobrecarregar a requisição
  if (typeof cleanRest.mapaImagemUrl === 'string' && cleanRest.mapaImagemUrl.startsWith('data:')) {
    delete cleanRest.mapaImagemUrl;
  }
  if (typeof cleanRest.mapaPdfUrl === 'string' && cleanRest.mapaPdfUrl.startsWith('data:')) {
    delete cleanRest.mapaPdfUrl;
  }

  if ((item as any).mapaRecortado) {
    return {
      ...cleanRest,
      mapaRecortado: true,
      mapaCrop: (item as any).mapaCrop,
    } as any;
  }
  return cleanRest as Empreendimento;
}

// ── Clientes ──────────────────────────────────────────────────────────────────

async function getClientes(): Promise<Cliente[]> {
  let localClientes: Cliente[] = [];
  let temPendentesClientes = false;
  try {
    const records = await db.clientes.filter(r => r.syncStatus !== 'deleted').toArray();
    temPendentesClientes = records.some(r => r.syncStatus === 'pending');
    localClientes = records.map(r => r.data);
  } catch (e) {
    console.warn('[db] Erro ao ler clientes do Dexie:', e);
  }
  if (localClientes.length === 0) {
    try {
      const raw = localStorage.getItem('lotes_clientes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) localClientes = parsed;
      }
    } catch {}
  }

  // ABERTURA RÁPIDA (stale-while-revalidate): idem getEmpreendimentos.
  if (localClientes.length > 0 && !temPendentesClientes) {
    if (navigator.onLine) void atualizarClientesEmSegundoPlano(localClientes);
    return localClientes;
  }

  if (navigator.onLine) {
    try {
      const controller2 = new AbortController();
      const timer2 = setTimeout(() => controller2.abort(), 25000);
      const res2 = await authFetch('/api/clientes', {
        signal: controller2.signal,
      }).finally(() => clearTimeout(timer2));
      if (!res2.ok) throw new Error(`HTTP ${res2.status}`);
      const items: Cliente[] = await res2.json();

      if (Array.isArray(items) && items.length > 0) {
        (async () => {
          try {
            const now = Date.now();
            const bulkItems = items.map(item => ({
              id: item.id,
              data: item,
              syncStatus: 'synced' as const,
              updatedAt: now,
            }));
            await db.clientes.bulkPut(bulkItems);
          } catch (cacheErr) {
            console.warn('[db] Falha ao persistir cache local de clientes:', cacheErr);
          }
        })();
        return items;
      } else if (localClientes.length > 0) {
        console.warn('[db] Servidor com 0 clientes; restaurando cache local salvo...');
        saveClientes(localClientes).catch(console.warn);
        return localClientes;
      }
    } catch (err) {
      console.warn('[db] getClientes API falhou, usando cache:', err);
    }
  }

  return localClientes;
}

// Atualização em segundo plano de clientes (ver getEmpreendimentos —
// Corte 3: pull delta do syncService + relê o cache local).
async function atualizarClientesEmSegundoPlano(localClientes: Cliente[]): Promise<void> {
  try {
    await pullFromServer();
    const records = await db.clientes.filter(r => r.syncStatus !== 'deleted').toArray();
    if (records.length > 0) {
      notificarClientes(records.map(r => r.data));
    } else if (localClientes.length > 0) {
      saveClientes(localClientes).catch(() => {});
    }
  } catch {}
}

async function saveClientes(items: Cliente[]): Promise<void> {
  assertOnlineParaSalvar();
  if (navigator.onLine) {
    await apiPost('/api/clientes', items);
    const now = Date.now();
    for (const item of items) {
      await db.clientes.put({ id: item.id, data: item, syncStatus: 'synced', updatedAt: now });
    }
    return;
  }
  const now = Date.now();
  for (const item of items) {
    await db.clientes.put({ id: item.id, data: item, syncStatus: 'pending', updatedAt: now });
    await enqueue('cliente', 'upsert', item.id, item);
  }
}

async function upsertCliente(item: Cliente): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(item.id);
  await db.clientes.put({ id: item.id, data: item, syncStatus: 'pending', updatedAt: Date.now() });
  if (navigator.onLine) {
    try {
      await apiPut(`/api/clientes/${encId}`, item);
      await db.clientes.update(item.id, { syncStatus: 'synced' });
      return;
    } catch (err) {
      console.warn('[db] upsertCliente API falhou, enfileirando:', err);
    }
  }
  await enqueue('cliente', 'upsert', item.id, item);
  processSyncQueue();
}

// ── Vendas ────────────────────────────────────────────────────────────────────

async function getVendas(): Promise<Venda[]> {
  let localVendas: Venda[] = [];
  let temPendentesVendas = false;
  try {
    const records = await db.vendas.filter(r => r.syncStatus !== 'deleted').toArray();
    temPendentesVendas = records.some(r => r.syncStatus === 'pending');
    localVendas = records.map(r => r.data);
  } catch (e) {
    console.warn('[db] Erro ao ler vendas do Dexie:', e);
  }
  if (localVendas.length === 0) {
    try {
      const raw = localStorage.getItem('lotes_vendas');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) localVendas = parsed;
      }
    } catch {}
  }

  // ABERTURA RÁPIDA (stale-while-revalidate): idem getEmpreendimentos.
  if (localVendas.length > 0 && !temPendentesVendas) {
    if (navigator.onLine) void atualizarVendasEmSegundoPlano(localVendas);
    return localVendas;
  }

  if (navigator.onLine) {
    try {
      const items = await apiGet<Venda[]>('/api/vendas');
      if (Array.isArray(items) && items.length > 0) {
        (async () => {
          try {
            const now = Date.now();
            const bulkItems = items.map(item => ({
              id: item.id,
              data: item,
              syncStatus: 'synced' as const,
              updatedAt: now,
            }));
            await db.vendas.bulkPut(bulkItems);
          } catch (cacheErr) {
            console.warn('[db] Falha ao persistir cache local de vendas:', cacheErr);
          }
        })();
        return items;
      } else if (localVendas.length > 0) {
        console.warn('[db] Servidor com 0 vendas; restaurando cache local salvo...');
        saveVendas(localVendas).catch(console.warn);
        return localVendas;
      }
    } catch (err) {
      console.warn('[db] getVendas API falhou, usando cache:', err);
    }
  }

  return localVendas;
}

// Atualização em segundo plano de vendas (ver getEmpreendimentos —
// Corte 3: pull delta do syncService + relê o cache local).
async function atualizarVendasEmSegundoPlano(localVendas: Venda[]): Promise<void> {
  try {
    await pullFromServer();
    const records = await db.vendas.filter(r => r.syncStatus !== 'deleted').toArray();
    if (records.length > 0) {
      notificarVendas(records.map(r => r.data));
    } else if (localVendas.length > 0) {
      saveVendas(localVendas).catch(() => {});
    }
  } catch {}
}

async function saveVendas(items: Venda[]): Promise<void> {
  assertOnlineParaSalvar();
  if (navigator.onLine) {
    await apiPost('/api/vendas', items);
    const now = Date.now();
    for (const item of items) {
      await db.vendas.put({ id: item.id, data: item, syncStatus: 'synced', updatedAt: now });
    }
    return;
  }
  const now = Date.now();
  for (const item of items) {
    await db.vendas.put({ id: item.id, data: item, syncStatus: 'pending', updatedAt: now });
    await enqueue('venda', 'upsert', item.id, item);
  }
}

async function upsertVenda(item: Venda): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(item.id);
  await db.vendas.put({ id: item.id, data: item, syncStatus: 'pending', updatedAt: Date.now() });
  if (navigator.onLine) {
    try {
      await apiPut(`/api/vendas/${encId}`, item);
      await db.vendas.update(item.id, { syncStatus: 'synced' });
      return;
    } catch (err) {
      console.warn('[db] upsertVenda API falhou, enfileirando:', err);
    }
  }
  await enqueue('venda', 'upsert', item.id, item);
  processSyncQueue();
}

// Registros que o SERVIDOR acabou de gravar (editar venda): entram no
// cache como sincronizados, sem enviar nada de volta.
async function guardarDoServidor(r: {
  venda?: Venda | null;
  cliente?: Cliente | null;
  empreendimento?: Empreendimento | null;
}): Promise<void> {
  const updatedAt = Date.now();
  if (r.venda) await db.vendas.put({ id: r.venda.id, data: r.venda, syncStatus: 'synced', updatedAt });
  if (r.cliente) {
    const local = await db.clientes.get(r.cliente.id);
    await db.clientes.put({ id: r.cliente.id, data: { ...(local?.data || {}), ...r.cliente }, syncStatus: 'synced', updatedAt });
  }
  if (r.empreendimento) {
    const local = await db.empreendimentos.get(r.empreendimento.id);
    await db.empreendimentos.put({ id: r.empreendimento.id, data: { ...(local?.data || {}), ...r.empreendimento }, syncStatus: 'synced', updatedAt });
  }
}

// ── Venda e lote juntos: o servidor confere o lote como está AGORA e
// grava os dois, ou nenhum. Sem fila offline: ou confirma, ou lança.
async function registrarVenda(
  venda: Venda,
  opts: { conhecidas?: string[]; situacaoVista?: string | null; origem?: 'venda' | 'restauracao' } = {}
): Promise<{ venda: Venda; empreendimento: Empreendimento | null }> {
  assertOnlineParaSalvar();
  const r = await apiPost('/api/vendas/registrar', { venda, ...opts });
  await guardarDoServidor(r).catch(() => {});
  return r;
}

async function excluirVendaConfirmada(id: string, liberarLote: boolean): Promise<{ empreendimento: Empreendimento | null; liberou: boolean }> {
  assertOnlineParaSalvar();
  const r = await apiPost(`/api/vendas/${encodeURIComponent(id)}/excluir`, { liberarLote });
  await guardarDoServidor(r).catch(() => {});
  await db.vendas.delete(id).catch(() => {});
  return r;
}

// ── Junção de duplicados: gravação/exclusão CONFIRMADAS ─────────────────────
// Diferente de upsertVenda/deleteClienteById (que enfileiram offline e
// resolvem mesmo sem confirmação), estas variantes só resolvem quando o
// servidor confirma — e lançam em falha, sem enfileirar. A junção de
// clientes duplicados depende disso: excluir o duplicado só depois que
// as vendas estiverem gravadas no cadastro principal.
async function upsertVendaConfirmada(item: Venda): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(item.id);
  await apiPut(`/api/vendas/${encId}`, item);
  await db.vendas.put({ id: item.id, data: item, syncStatus: 'synced', updatedAt: Date.now() });
}

async function deleteClienteConfirmado(id: string): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(id);
  await apiDelete(`/api/clientes/${encId}`);
  await db.clientes.delete(id);
}

async function deleteClienteById(id: string): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(id);
  await db.clientes.delete(id);
  if (navigator.onLine) {
    try {
      await apiDelete(`/api/clientes/${encId}`);
      return;
    } catch (err) {
      console.warn('[db] deleteClienteById API falhou, enfileirando:', err);
    }
  }
  await enqueue('cliente', 'delete', id);
  processSyncQueue();
}

async function deleteVendaById(id: string): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(id);
  await db.vendas.delete(id);
  if (navigator.onLine) {
    try {
      await apiDelete(`/api/vendas/${encId}`);
      return;
    } catch (err) {
      console.warn('[db] deleteVendaById API falhou, enfileirando:', err);
    }
  }
  await enqueue('venda', 'delete', id);
  processSyncQueue();
}

// ── Config ────────────────────────────────────────────────────────────────────

// Normalização PIX: versões antigas do app salvaram os dados do Pix com
// nomes de campo legados (pixChave, bancoAgencia, ...). A chave canônica é
// a dos campos atuais (chavePix, nomeFantasia, banco, ...). Esta função
// preenche os campos canônicos a partir dos legados quando eles faltam,
// sem apagar os legados (leitores antigos continuam funcionando) — assim a
// config é UMA só, venha de onde vier (API, IndexedDB ou localStorage).
const PIX_ALIASES: Record<string, string[]> = {
  chavePix: ['pixChave'],
  nomeBeneficiario: ['pixNome'],
  cidadeBeneficiario: ['pixCidade'],
  nomeFantasia: ['bancoNomeFantasia'],
  cnpj: ['bancoCnpj'],
  agencia: ['bancoAgencia'],
  contaBancaria: ['bancoContaCorrente'],
  razaoSocial: ['bancoTitular'],
  tipoChavePix: ['pixTipo'],
};

export function normalizarConfigPix<T extends Record<string, any>>(cfg: T): T {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const out: Record<string, any> = { ...cfg };
  for (const [canonico, aliases] of Object.entries(PIX_ALIASES)) {
    if (!out[canonico]) {
      for (const alias of aliases) {
        if (out[alias]) { out[canonico] = out[alias]; break; }
      }
    }
  }
  return out as T;
}

async function getAppConfig(): Promise<AppConfig> {
  let localCfg: AppConfig | null = null;
  try {
    const record = await db.config.get('main');
    if (record?.data) localCfg = record.data;
  } catch {}
  if (!localCfg) {
    try {
      const raw = localStorage.getItem('lotes_config');
      if (raw) localCfg = JSON.parse(raw);
    } catch {}
  }

  if (navigator.onLine) {
    try {
      const config = await apiGet<AppConfig>('/api/config');
      if (config && (config.vendedores?.length || config.proprietarios?.length || config.theme || (config as any).chavePix || (config as any).pixChave)) {
        const normalizada = normalizarConfigPix(config);
        await db.config.put({ id: 'main', data: normalizada, syncStatus: 'synced', updatedAt: Date.now() });
        return normalizada;
      } else if (localCfg) {
        saveAppConfig(localCfg).catch(console.warn);
        return normalizarConfigPix(localCfg);
      }
    } catch (err) {
      console.warn('[db] getAppConfig API falhou, usando cache:', err);
    }
  }
  return localCfg ? normalizarConfigPix(localCfg) : ({} as AppConfig);
}

async function saveAppConfig(config: AppConfig): Promise<void> {
  assertOnlineParaSalvar();
  config = normalizarConfigPix(config);
  await db.config.put({ id: 'main', data: config, syncStatus: 'pending', updatedAt: Date.now() });
  if (navigator.onLine) {
    try {
      await apiPost('/api/config', config);
      await db.config.update('main', { syncStatus: 'synced' });
      return;
    } catch (err) {
      console.warn('[db] saveAppConfig API falhou, enfileirando:', err);
    }
  }
  await enqueue('config', 'upsert', 'main', config);
  processSyncQueue();
}

// ── Subscriptions ─────────────────────────────────────────────────────────────
// Assinantes reais: usados pela atualização em segundo plano (SWR) dos
// getters — quando a API responde depois que a tela já abriu com o cache
// local, quem assinou recebe os dados novos e a tela se atualiza sozinha.

const subsDevs = new Set<(devs: Empreendimento[]) => void>();
const subsClientes = new Set<(clientes: Cliente[]) => void>();
const subsVendas = new Set<(vendas: Venda[]) => void>();

function notificarDevs(items: Empreendimento[]) {
  subsDevs.forEach((cb) => { try { cb(items); } catch {} });
}
function notificarClientes(items: Cliente[]) {
  subsClientes.forEach((cb) => { try { cb(items); } catch {} });
}
function notificarVendas(items: Venda[]) {
  subsVendas.forEach((cb) => { try { cb(items); } catch {} });
}

function subscribeToEmpreendimentos(cb: (devs: Empreendimento[]) => void) {
  subsDevs.add(cb);
  return { unsubscribe: () => { subsDevs.delete(cb); } };
}
function subscribeToClientes(cb: (clientes: Cliente[]) => void) {
  subsClientes.add(cb);
  return { unsubscribe: () => { subsClientes.delete(cb); } };
}
function subscribeToVendas(cb: (vendas: Venda[]) => void) {
  subsVendas.add(cb);
  return { unsubscribe: () => { subsVendas.delete(cb); } };
}

// ── Migração de localStorage ───────────────────────────────────────────────────

async function migrateFromLocalStorage(): Promise<{ ok: boolean; msg: string }> {
  try {
    const rawDevs = localStorage.getItem('lotes_empreendimentos');
    const rawClientes = localStorage.getItem('lotes_clientes');
    const rawVendas = localStorage.getItem('lotes_vendas');

    const devs: Empreendimento[] = rawDevs ? JSON.parse(rawDevs) : [];
    const cls: Cliente[] = rawClientes ? JSON.parse(rawClientes) : [];
    const vds: Venda[] = rawVendas ? JSON.parse(rawVendas) : [];

    if (!devs.length && !cls.length && !vds.length) {
      return { ok: false, msg: 'Nenhum dado encontrado no localStorage para migrar.' };
    }

    if (devs.length) await saveEmpreendimentos(devs);
    if (cls.length) await saveClientes(cls);
    if (vds.length) await saveVendas(vds);

    localStorage.removeItem('lotes_empreendimentos');
    localStorage.removeItem('lotes_clientes');
    localStorage.removeItem('lotes_vendas');
    localStorage.removeItem('lotes_config');

    return {
      ok: true,
      msg: `Migração concluída! ${devs.length} empreendimento(s), ${cls.length} cliente(s) e ${vds.length} venda(s) migrados.`,
    };
  } catch (err) {
    console.error('migrateFromLocalStorage:', err);
    return { ok: false, msg: 'Erro durante a migração. Verifique o console.' };
  }
}

export async function forcSync(): Promise<{ synced: number; errors: number }> {
  const { pullFromServer } = await import('./syncService');
  await pullFromServer();
  return processSyncQueue();
}

/**
 * Puxar para atualizar (25/12/2026): busca as novidades no servidor, relê o
 * aparelho e avisa a tela. Só LÊ — não grava nada no servidor. Lança erro se
 * o servidor não respondeu, para a tela nunca dizer "Atualizado" à toa.
 */
async function atualizarAgora(): Promise<AppConfig | null> {
  const { pullFromServer, horaUltimoPullOk } = await import('./syncService');
  const antes = horaUltimoPullOk();
  await pullFromServer();
  if (horaUltimoPullOk() <= antes) throw new Error('Não consegui atualizar agora. Tente de novo.');
  const ler = async (t: any) =>
    (await t.filter((r: any) => r.syncStatus !== 'deleted').toArray()).map((r: any) => r.data);
  const [devs, clientes, vendas] = await Promise.all([ler(db.empreendimentos), ler(db.clientes), ler(db.vendas)]);
  if (devs.length) notificarDevs(devs);
  if (clientes.length) notificarClientes(clientes);
  if (vendas.length) notificarVendas(vendas);
  const cfg = (await db.config.get('main'))?.data;
  return cfg ? normalizarConfigPix(cfg) : null;
}

export async function getDbStatus(): Promise<{
  supabase?: { configured: boolean; ok: boolean; error: string | null; isQuotaExceeded: boolean };
  counts?: { empreendimentos: number; vendas: number; clientes: number };
}> {
  try {
    const res = await authFetch('/api/db-status');
    if (res.ok) return await res.json();
  } catch {}
  return {
    supabase: { configured: false, ok: false, error: null, isQuotaExceeded: false },
    counts: { empreendimentos: 0, vendas: 0, clientes: 0 },
  };
}

export const supabase = null;

export const dbService = {
  getEmpreendimentos,
  saveEmpreendimentos,
  upsertEmpreendimento,
  salvarPontosEmpreendimento,
  salvarPontosAlteradosEmpreendimento,
  salvarLotesAlteradosEmpreendimento,
  salvarMapaEmpreendimento,
  recarregarEmpreendimentoDoServidor,
  deleteEmpreendimento,
  carregarMapaEmpreendimento,
  getClientes,
  saveClientes,
  upsertCliente,
  getVendas,
  saveVendas,
  upsertVenda,
  deleteClienteById,
  deleteVendaById,
  upsertVendaConfirmada,
  registrarVenda,
  atualizarDoServidor: () => atualizarEmpreendimentosEmSegundoPlano([]),
  excluirVendaConfirmada,
  deleteClienteConfirmado,
  guardarDoServidor,
  getAppConfig,
  saveAppConfig,
  subscribeToEmpreendimentos,
  subscribeToClientes,
  subscribeToVendas,
  migrateFromLocalStorage,
  getDbStatus,
  forcSync,
  atualizarAgora,
};
