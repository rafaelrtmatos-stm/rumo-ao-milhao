/**
 * dbService.ts — online-first com fallback offline
 *
 * Correção 413: mapaImagemBase64 é enviado em rota separada
 * PUT /api/empreendimentos/:id       → dados sem a imagem base64
 * PUT /api/empreendimentos/:id/mapa  → apenas { mapaImagemBase64 }
 */

import { Empreendimento, Cliente, Venda, AppConfig } from './types';
import { authFetch } from './lib/authFetch';
import { preservarImagensLocais } from './lib/camposPesados';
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

// ── Conflito de versão (Etapa 1 da auditoria — revisão, 25/12/2026) ─────────
// O servidor recusa gravação com a versão velha (409
// conflito_versao) ou sem versão (400 sem_versao). Isso NÃO é
// erro de rede: retentar com a mesma versão nunca passa, então
// conflito NÃO entra na fila offline — ele vira um AVISO com
// botão Recarregar (componente ConflitoVersaoAviso, que ouve o
// evento 'rumo:conflito-versao' disparado daqui).
export class ErroConflitoVersao extends Error {
  codigo: 'conflito_versao' | 'sem_versao';
  versaoAtual: number | null;
  constructor(codigo: 'conflito_versao' | 'sem_versao', versaoAtual: number | null, mensagem: string) {
    super(mensagem);
    this.name = 'ErroConflitoVersao';
    this.codigo = codigo;
    this.versaoAtual = versaoAtual;
  }
}

export function ehErroConflitoVersao(e: unknown): e is ErroConflitoVersao {
  return e instanceof ErroConflitoVersao;
}

function erroDaResposta(errBody: any, status: number): Error {
  const codigo = (errBody as any)?.codigo;
  if (codigo === 'conflito_versao' || codigo === 'sem_versao') {
    return new ErroConflitoVersao(
      codigo,
      typeof (errBody as any)?.versaoAtual === 'number' ? (errBody as any).versaoAtual : null,
      (errBody as any)?.error || `Erro ${status}`,
    );
  }
  return new Error((errBody as any)?.error || `Erro ${status}`);
}

/** Avisa a interface sobre um conflito de versão (o aviso com
 *  Recarregar é do componente ConflitoVersaoAviso). */
export function notificarConflitoVersao(id: string | null, erro: ErroConflitoVersao) {
  try {
    window.dispatchEvent(
      new CustomEvent('rumo:conflito-versao', {
        detail: { id, codigo: erro.codigo, versaoAtual: erro.versaoAtual, mensagem: erro.message },
      }),
    );
  } catch {}
}

// ── Fila de gravações POR EMPREENDIMENTO (item 3 da revisão) ───────────────
// Gravações da MESMA tela pro MESMO empreendimento rodam UMA
// DE CADA VEZ, em ordem: cada uma parte da versão que a
// anterior acabou de adotar. Sem isto, a tela brigava consigo
// mesma — ex.: alterarStatusPonto gravava os pontos (versão
// subia), a resposta era ignorada e o persistDev seguinte
// gravava com a versão VELHA → 409 contra a própria tela.
const filaGravacaoPorDev = new Map<string, Promise<unknown>>();

export function enfileirarGravacaoDev<T>(id: string, tarefa: () => Promise<T>): Promise<T> {
  const anterior = filaGravacaoPorDev.get(id) || Promise.resolve();
  const execucao = anterior.then(tarefa, tarefa);
  // A cadeia nunca trava: um erro não pode bloquear as próximas.
  filaGravacaoPorDev.set(id, execucao.catch(() => {}));
  return execucao;
}

/** Versão mais fresca que ESTE aparelho conhece do registro:
 *  a do cache local (Dexie), que toda gravação bem-sucedida
 *  mantém atualizada com a versão devolvida pelo servidor. */
async function versaoConhecidaDoDev(id: string): Promise<number> {
  try {
    const rec = await db.empreendimentos.get(id);
    const v = Number((rec?.data as any)?.versaoRegistro);
    return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

/** Adopta a versão devolvida pelo servidor no cache local. */
async function adotarVersaoDoDev(id: string, novaVersao: number) {
  try {
    const rec = await db.empreendimentos.get(id);
    if (rec?.data && (rec.data as any).versaoRegistro !== novaVersao) {
      await db.empreendimentos.put({
        ...rec,
        data: { ...rec.data, versaoRegistro: novaVersao } as Empreendimento,
        updatedAt: Date.now(),
      });
    }
  } catch {}
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function extrairCoordenadasDoLink(url?: string) {
  if (!url) return null;
  const s = url.trim();

  // 1. Padrão @lat,lng (link longo Google Maps)
  const m1 = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m1) return { lat: parseFloat(m1[1]), lng: parseFloat(m1[2]) };

  // 2. Coordenadas decimais diretas: -2.4474, -54.8058 ou -2.4474,-54.8058
  const m2 = s.match(/^\s*(-?\d{1,3}\.\d+)[,\s]+(-?\d{1,3}\.\d+)\s*$/);
  if (m2) return { lat: parseFloat(m2[1]), lng: parseFloat(m2[2]) };

  // 3. DMS: 2°26'50.2"S 54°48'18.1"W ou 2°26'50.2''S 54°48'18.1''W
  const dms = s.match(/(\d+)[°\s](\d+)['′\s](\d+(?:\.\d+)?)["″\s]?([NSns])[,\s]+(\d+)[°\s](\d+)['′\s](\d+(?:\.\d+)?)["″\s]?([EWew])/);
  if (dms) {
    const lat = (parseInt(dms[1]) + parseInt(dms[2])/60 + parseFloat(dms[3])/3600) * (/[Ss]/.test(dms[4]) ? -1 : 1);
    const lng = (parseInt(dms[5]) + parseInt(dms[6])/60 + parseFloat(dms[7])/3600) * (/[Ww]/.test(dms[8]) ? -1 : 1);
    return { lat, lng };
  }

  // 4. Google Maps com 3d= e 4d= (link com pin) 
  const m4 = s.match(/[?&!]3d(-?\d+\.\d+).*?[!&]4d(-?\d+\.\d+)/);
  if (m4) return { lat: parseFloat(m4[1]), lng: parseFloat(m4[2]) };

  // 5. q=lat,lng ou query=lat,lng
  const m5 = s.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m5) return { lat: parseFloat(m5[1]), lng: parseFloat(m5[2]) };

  // 6. ll=lat,lng
  const m6 = s.match(/[?&]ll=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (m6) return { lat: parseFloat(m6[1]), lng: parseFloat(m6[2]) };

  return null;
}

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
    const err = await res.json().catch(() => ({}));
    throw erroDaResposta(err, res.status);
  }
  return res.json();
}

async function apiPut(path: string, body: unknown): Promise<any> {
  let attempts = 0;
  while (attempts < 2) {
    try {
      const res = await authFetch(path, { method: 'PUT', body: JSON.stringify(body) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw erroDaResposta(err, res.status);
      }
      return await res.json().catch(() => ({}));
    } catch (err: any) {
      // Conflito de versão não é falha transitória: repetir com
      // a mesma versão velha só tomaria outro 409.
      if (ehErroConflitoVersao(err)) throw err;
      attempts++;
      if (attempts >= 2) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

async function apiPost(path: string, body: unknown): Promise<any> {
  const res = await authFetch(path, { method: 'POST', body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw erroDaResposta(err, res.status);
  }
  return await res.json().catch(() => ({}));
}

async function apiDelete(path: string): Promise<void> {
  const res = await authFetch(path, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw erroDaResposta(err, res.status);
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
    const itemsSemImagem = items.map(stripBase64);
    // ETAPA 1 DA AUDITORIA (25/12/2026): o POST confere a
    // versão de cada item (o versaoRegistro que a cópia local
    // carrega) e devolve as novas versões — a cópia local
    // adota a versão nova, senão a próxima gravação parte de
    // uma versão velha e é recusada.
    // REVISÃO: conflito de versão aqui vira o AVISO com
    // Recarregar (não é erro silencioso de console).
    let resp: any;
    try {
      resp = await apiPost('/api/empreendimentos', itemsSemImagem);
    } catch (e) {
      if (ehErroConflitoVersao(e)) notificarConflitoVersao(null, e);
      throw e;
    }
    const versoes: Record<string, number> = (resp as any)?.versoes || {};
    const now = Date.now();
    for (const item of items) {
      if (typeof versoes[item.id] === 'number') {
        (item as any).versaoRegistro = versoes[item.id];
      }
      if ((item as any).mapaImagemBase64) {
        const respMapa = await apiPut(`/api/empreendimentos/${item.id}/mapa`, {
          mapaImagemBase64: (item as any).mapaImagemBase64,
          versaoRegistro: (item as any).versaoRegistro ?? 0,
        }).catch(e => {
          if (ehErroConflitoVersao(e)) notificarConflitoVersao(item.id, e);
          console.warn('[db] upload mapa imagem falhou:', e);
          return null;
        });
        if (typeof (respMapa as any)?.versaoRegistro === 'number') {
          (item as any).versaoRegistro = (respMapa as any).versaoRegistro;
        }
      }
      await db.empreendimentos.put({ id: item.id, data: item, syncStatus: 'synced', updatedAt: now });
    }
    return;
  }
  const now = Date.now();
  for (const item of items) {
    await db.empreendimentos.put({ id: item.id, data: item, syncStatus: 'pending', updatedAt: now });
    await enqueue('empreendimento', 'upsert', item.id, item);
  }
}

async function upsertEmpreendimento(item: Empreendimento): Promise<void> {
  assertOnlineParaSalvar();
  const encId = encodeURIComponent(item.id);
  await db.empreendimentos.put({ id: item.id, data: item, syncStatus: 'pending', updatedAt: Date.now() });

  if (navigator.onLine) {
    try {
      // REVISÃO DA ETAPA 1 (item 3): a gravação roda na FILA
      // por empreendimento — uma de cada vez, na ordem, cada
      // uma partindo da versão que a anterior adotou. Sem a
      // fila, duas gravações da mesma tela (ex.: pontos e
      // depois o registro inteiro) brigavam entre si e a
      // segunda tomava 409 com a versão velha.
      await enfileirarGravacaoDev(item.id, async () => {
        // 1. Dados limpos de campos pesados e imagens data: URLs gigantes
        // ETAPA 1 DA AUDITORIA (25/12/2026): o payload carrega o
        // versaoRegistro da cópia local (a base da gravação) —
        // registro antigo sem o campo manda 0, que é a versão
        // dele no banco até a primeira gravação com a trava.
        const payload = {
          ...stripHeavy(item),
          versaoRegistro: (item as any).versaoRegistro ?? 0,
        };
        console.log('[db] upsertEmpreendimento payload size:', JSON.stringify(payload).length, 'bytes');
        const respPut = await apiPut(`/api/empreendimentos/${encId}`, payload);
        if (typeof (respPut as any)?.versaoRegistro === 'number') {
          (item as any).versaoRegistro = (respPut as any).versaoRegistro;
        }

        // 2. Se houver nova imagem base64 temporária sendo substituída por url permanente
        const hasUrl = !!(item as any).mapaImagemUrl && !(item as any).mapaImagemUrl.startsWith('data:');
        const base64Val = (item as any).mapaImagemBase64 || '';
        if (hasUrl && base64Val) {
          const respMapa = await apiPut(`/api/empreendimentos/${encId}/mapa`, {
            mapaImagemBase64: null,
            versaoRegistro: (item as any).versaoRegistro ?? 0,
          }).catch((e: any) => {
            if (ehErroConflitoVersao(e)) throw e;
            return null;
          });
          if (typeof (respMapa as any)?.versaoRegistro === 'number') {
            (item as any).versaoRegistro = (respMapa as any).versaoRegistro;
          }
        }
      });

      await db.empreendimentos.put({ id: item.id, data: item, syncStatus: 'synced', updatedAt: Date.now() });
      return;
    } catch (err) {
      // REVISÃO DA ETAPA 1 (item 6): conflito de versão NÃO
      // entra na fila offline (a retentativa usaria a mesma
      // versão velha e desistiria em silêncio depois de 5
      // tentativas, com o cache mostrando a edição como
      // salva). Vira o AVISO com botão Recarregar.
      if (ehErroConflitoVersao(err)) {
        notificarConflitoVersao(item.id, err);
        return;
      }
      console.warn('[db] upsertEmpreendimento falhou online, enfileirando para sincronização offline:', err);
    }
  }
  await enqueue('empreendimento', 'upsert', item.id, item);
  processSyncQueue();
}

// ── Gravações parciais serializadas (pontos e mapa) ─────────────────────────
// Usadas pelas telas de mapa (App.tsx): rodam na MESMA fila
// por empreendimento do upsertEmpreendimento, partem da
// versão mais fresca que o aparelho conhece (a do cache,
// mantida pelas adoções) e devolvem a versão nova. Conflito
// de verdade (outra tela gravou) → aviso com Recarregar e o
// erro sobe pra quem chamou reverter a tela.

async function salvarPontosEmpreendimento(id: string, pontos: any[]): Promise<number> {
  assertOnlineParaSalvar();
  return enfileirarGravacaoDev(id, async () => {
    const base = await versaoConhecidaDoDev(id);
    try {
      const resp = await apiPut(`/api/empreendimentos/${encodeURIComponent(id)}/pontos`, {
        mapaPontos: pontos,
        versaoRegistro: base,
      });
      const nova = typeof (resp as any)?.versaoRegistro === 'number' ? (resp as any).versaoRegistro : base + 1;
      await adotarVersaoDoDev(id, nova);
      return nova;
    } catch (e) {
      if (ehErroConflitoVersao(e)) notificarConflitoVersao(id, e);
      throw e;
    }
  });
}

async function salvarMapaEmpreendimento(id: string, campos: Record<string, unknown>): Promise<number> {
  assertOnlineParaSalvar();
  return enfileirarGravacaoDev(id, async () => {
    const base = await versaoConhecidaDoDev(id);
    try {
      const resp = await apiPut(`/api/empreendimentos/${encodeURIComponent(id)}/mapa`, {
        ...campos,
        versaoRegistro: base,
      });
      const nova = typeof (resp as any)?.versaoRegistro === 'number' ? (resp as any).versaoRegistro : base + 1;
      await adotarVersaoDoDev(id, nova);
      return nova;
    } catch (e) {
      if (ehErroConflitoVersao(e)) notificarConflitoVersao(id, e);
      throw e;
    }
  });
}

/** Botão RECARREGAR do aviso de conflito: busca o registro
 *  fresco do servidor, substitui o cache local (a edição
 *  recusada é descartada À VISTA, não em silêncio) e avisa os
 *  assinantes — a tela passa a mostrar o estado do servidor,
 *  já com a versão nova adotada. */
async function recarregarEmpreendimentoDoServidor(id: string): Promise<Empreendimento | null> {
  try {
    const items = await apiGet<Empreendimento[]>('/api/empreendimentos');
    const fresco = Array.isArray(items) ? items.find((i) => i.id === id) : null;
    if (!fresco) return null;
    let local: Empreendimento | null = null;
    try {
      const rec = await db.empreendimentos.get(id);
      local = (rec?.data as Empreendimento) || null;
    } catch {}
    // Lista leve não traz a imagem do mapa: mantém a do aparelho.
    const mesclado = local ? preservarImagensLocais([fresco], [local])[0] : fresco;
    await db.empreendimentos.put({ id, data: mesclado, syncStatus: 'synced', updatedAt: Date.now() });
    try {
      const records = await db.empreendimentos.filter((r) => r.syncStatus !== 'deleted').toArray();
      if (records.length > 0) notificarDevs(records.map((r) => injectCoordenadas(r.data)));
    } catch {}
    return injectCoordenadas(mesclado);
  } catch (e) {
    console.warn('[db] recarregarEmpreendimentoDoServidor falhou:', e);
    return null;
  }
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
  deleteEmpreendimento,
  salvarPontosEmpreendimento,
  salvarMapaEmpreendimento,
  recarregarEmpreendimentoDoServidor,
  carregarMapaEmpreendimento,
  getClientes,
  saveClientes,
  upsertCliente,
  getVendas,
  saveVendas,
  upsertVenda,
  deleteClienteById,
  deleteVendaById,
  getAppConfig,
  saveAppConfig,
  subscribeToEmpreendimentos,
  subscribeToClientes,
  subscribeToVendas,
  migrateFromLocalStorage,
  getDbStatus,
  forcSync,
};
