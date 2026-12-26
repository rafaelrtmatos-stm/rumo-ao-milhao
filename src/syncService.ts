/**
 * syncService.ts — usa authFetch em TODAS as chamadas de API
 */

import { db } from './offlineDb';
import { Empreendimento, Cliente, Venda, AppConfig } from './types';
import { authFetch } from './lib/authFetch';
import { preservarImagensLocais } from './lib/camposPesados';
import {
  lerImpressoes,
  gravarImpressoes,
  diferencaColecao,
  IDADE_MAX_IMPRESSOES_MS,
  type ImpressoesSync,
  type MapaVersoes,
} from './lib/syncDelta';

// ── Fila de sync ─────────────────────────────────────────────────────────────

export async function enqueue(
  entity: 'empreendimento' | 'cliente' | 'venda' | 'config',
  operation: 'upsert' | 'delete',
  entityId: string,
  payload?: unknown
) {
  // Remove entrada anterior do mesmo item (só mantém a mais recente)
  await db.syncQueue
    .where('entityId').equals(entityId)
    .and(item => item.entity === entity)
    .delete();

  await db.syncQueue.add({
    entity,
    operation,
    entityId,
    payload,
    createdAt: Date.now(),
    attempts: 0,
  });
}

// ── Processa fila → envia para API com authFetch ──────────────────────────────

let isSyncing = false;

export async function processSyncQueue(): Promise<{ synced: number; errors: number }> {
  if (isSyncing || !navigator.onLine) return { synced: 0, errors: 0 };
  // Timeout de segurança — se o sync travar por mais de 30s, libera
  const syncTimeout = setTimeout(() => { isSyncing = false; }, 30000);

  isSyncing = true;
  let synced = 0;
  let errors = 0;

  try {
    const allItems = await db.syncQueue.orderBy('createdAt').toArray();
    // Ignorar itens com muitas tentativas (evita loop infinito de falhas)
    const MAX_ATTEMPTS = 5;
    const items = allItems.filter(item => item.attempts < MAX_ATTEMPTS);
    if (allItems.length > items.length) {
      console.warn(`[sync] ${allItems.length - items.length} item(s) ignorados por exceder ${MAX_ATTEMPTS} tentativas`);
    }

    for (const item of items) {
      try {
        let res: Response;

        if (item.entity === 'config') {
          res = await authFetch('/api/config', {
            method: 'POST',
            body: JSON.stringify(item.payload),
          });
        } else {
          const endpoint = entityEndpoint(item.entity);
          const encEntityId = encodeURIComponent(item.entityId);
          if (item.operation === 'delete') {
            res = await authFetch(`${endpoint}/${encEntityId}`, { method: 'DELETE' });
          } else {
            // Remove Base64 e data: URLs gigantes
            const { mapaImagemBase64, mapaImagemLeveBase64,
              mapaImagemMedResBase64, mapaImagemHighResBase64,
              mapaPdfOriginalBase64, ...cleanPayload } = item.payload as any;

            if (typeof cleanPayload.mapaImagemUrl === 'string' && cleanPayload.mapaImagemUrl.startsWith('data:')) {
              delete cleanPayload.mapaImagemUrl;
            }
            if (typeof cleanPayload.mapaPdfUrl === 'string' && cleanPayload.mapaPdfUrl.startsWith('data:')) {
              delete cleanPayload.mapaPdfUrl;
            }

            res = await authFetch(`${endpoint}/${encEntityId}`, {
              method: 'PUT', body: JSON.stringify(cleanPayload),
            });
          }
        }

        if (res.status === 401) {
          // Token inválido — para o sync, não apaga dados locais
          console.warn('[sync] 401 — token expirado, sync pausado');
          errors++;
          break;
        }

        if (res.ok) {
          await db.syncQueue.delete(item.id!);
          await markSynced(item.entity, item.entityId);
          // Trava de versão: adota o _versao devolvido no cache, pra
          // próxima gravação partir dele (sem autoconflito).
          if (item.entity === 'empreendimento' && item.operation === 'upsert') {
            const corpo: any = await res.json().catch(() => null);
            if (Number.isInteger(corpo?._versao)) {
              const rec = await db.empreendimentos.get(item.entityId).catch(() => null);
              try {
                window.dispatchEvent(
                  new CustomEvent('rumo:versao-adotada', {
                    detail: { empreendimentoId: item.entityId, de: (item.payload as any)?._versao, versao: corpo._versao },
                  })
                );
              } catch {}
              if (rec) {
                await db.empreendimentos.put({
                  ...rec,
                  data: { ...(rec.data as any), _versao: corpo._versao },
                  syncStatus: 'synced',
                  updatedAt: Date.now(),
                });
              }
            }
          }
          synced++;
        } else if (res.status === 409) {
          // Conflito de versão: outra tela gravou antes. O item SAI
          // da fila (retentar com a versão velha nunca vai passar) e
          // o aviso de conflito aparece pra pessoa recarregar.
          const corpo: any = await res.json().catch(() => ({}));
          if (corpo?.codigo === 'conflito-versao') {
            await db.syncQueue.delete(item.id!);
            try {
              window.dispatchEvent(
                new CustomEvent('rumo:conflito-versao', {
                  detail: {
                    empreendimentoId: corpo.empreendimentoId || item.entityId,
                    versaoAtual: corpo.versaoAtual,
                  },
                })
              );
            } catch {}
          } else {
            await db.syncQueue.update(item.id!, { attempts: item.attempts + 1 });
          }
          errors++;
        } else {
          await db.syncQueue.update(item.id!, { attempts: item.attempts + 1 });
          errors++;
        }
      } catch {
        await db.syncQueue.update(item.id!, { attempts: item.attempts + 1 });
        errors++;
      }
    }
  } finally {
    clearTimeout(syncTimeout);
    isSyncing = false;
  }

  return { synced, errors };
}

function entityEndpoint(entity: string): string {
  if (entity === 'empreendimento') return '/api/empreendimentos';
  if (entity === 'cliente') return '/api/clientes';
  if (entity === 'venda') return '/api/vendas';
  return '/api/config';
}

async function markSynced(entity: string, id: string) {
  const now = Date.now();
  if (entity === 'empreendimento') {
    await db.empreendimentos.where('id').equals(id).modify({ syncStatus: 'synced', updatedAt: now });
  } else if (entity === 'cliente') {
    await db.clientes.where('id').equals(id).modify({ syncStatus: 'synced', updatedAt: now });
  } else if (entity === 'venda') {
    await db.vendas.where('id').equals(id).modify({ syncStatus: 'synced', updatedAt: now });
  }
}

// ── Pull do servidor → IndexedDB (com authFetch) ─────────────────────────────
//
// Corte 3 do egress (23/12/2026): o pull NÃO baixa mais as coleções
// inteiras. Primeiro ele pede as IMPRESSÕES (GET /api/sync/versoes —
// id + md5 de cada registro, poucos KB) e baixa, via ?ids=, só os
// registros novos/alterados; removidos somem do aparelho. Se a
// checagem falhar por qualquer motivo, cai pra baixa completa de
// sempre (pullFromServerCompleto) — dado velho além de segundos, não.
// E uma vez por dia, mesmo com as impressões batendo, força a baixa
// completa (proteção contra divergência silenciosa).

let pullEmAndamento: Promise<void> | null = null;

// Hora do último pull que REALMENTE falou com o servidor e terminou. O pull
// engole os próprios erros; o "puxar para atualizar" precisa saber se deu
// certo para não dizer "Atualizado" à toa.
let ultimoPullOk = 0;
export const horaUltimoPullOk = () => ultimoPullOk;

export function pullFromServer(): Promise<void> {
  if (pullEmAndamento) return pullEmAndamento;
  pullEmAndamento = pullFromServerInterno().finally(() => {
    pullEmAndamento = null;
  });
  return pullEmAndamento;
}

async function pullFromServerInterno(): Promise<void> {
  if (!navigator.onLine) return;
  const fp = lerImpressoes();
  const expirado = fp.em > 0 && Date.now() - fp.em > IDADE_MAX_IMPRESSOES_MS;
  if (!expirado && (await pullDelta(fp))) return;
  await pullFromServerCompleto();
  await semearImpressoes();
}

/** Depois de uma baixa completa, guarda as impressões atuais do
 *  servidor — as próximas aberturas voltam a ser delta. */
async function semearImpressoes(): Promise<void> {
  try {
    const res = await authFetch('/api/sync/versoes');
    if (!res.ok) return;
    const corpo = await res.json().catch(() => null);
    if (!corpo?.versoes) return;
    gravarImpressoes({
      empreendimentos: corpo.versoes.empreendimentos?.itens || {},
      clientes: corpo.versoes.clientes?.itens || {},
      vendas: corpo.versoes.vendas?.itens || {},
      configHash: corpo.configHash ?? null,
      em: Date.now(),
    });
  } catch {}
}

interface ColecaoDelta {
  chave: 'empreendimentos' | 'clientes' | 'vendas';
  endpoint: string;
  mesclarComLocal?: (novo: any, localData: any) => any;
}

const COLECOES_DELTA: ColecaoDelta[] = [
  {
    chave: 'empreendimentos',
    endpoint: '/api/empreendimentos',
    // Lista leve não traz a imagem do mapa: mantém a que o aparelho
    // já baixou sob demanda (mesma regra do pull completo).
    mesclarComLocal: (novo: any, localData: any) =>
      preservarImagensLocais([novo], [localData])[0],
  },
  { chave: 'clientes', endpoint: '/api/clientes' },
  { chave: 'vendas', endpoint: '/api/vendas' },
];

/** Baixa em lotes os registros pedidos via ?ids=. Null = falha. */
async function baixarPorIds(endpoint: string, ids: string[]): Promise<any[] | null> {
  const itens: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const lote = ids.slice(i, i + 100);
    const qs = lote.map((id) => encodeURIComponent(id)).join(',');
    const res = await authFetch(`${endpoint}?ids=${qs}`);
    if (res.status === 401) return null;
    if (!res.ok) return null;
    const parte = await res.json().catch(() => null);
    if (!Array.isArray(parte)) return null;
    itens.push(...parte);
  }
  return itens;
}

/**
 * Aplica o delta de UMA coleção. Devolve false se algo falhar no meio
 * (quem chamou cai pra baixa completa). Registros com edição local
 * pendente NUNCA são tocados — e a impressão deles não avança, pra
 * diferença ser tentada de novo no próximo pull.
 */
async function aplicarDeltaColecao(
  col: ColecaoDelta,
  tabela: any,
  local: MapaVersoes,
  remoto: MapaVersoes,
  novas: ImpressoesSync,
): Promise<boolean> {
  const qtosLocais = await tabela.count();
  // Proteção: servidor devolvendo coleção VAZIA com aparelho cheio é
  // anomalia (servidor reiniciado/sem banco) — não apaga nada local.
  if (Object.keys(remoto).length === 0 && qtosLocais > 0) return true;

  const dif = diferencaColecao(local, remoto);
  const mapa = { ...local };

  if (dif.baixar.length > 0) {
    const itens = await baixarPorIds(col.endpoint, dif.baixar);
    if (!itens) return false;
    const now = Date.now();
    await db.transaction('rw', tabela, async () => {
      for (const item of itens) {
        if (!item?.id) continue; // sem código não há onde guardar
        const registro = await tabela.get(item.id);
        if (registro && registro.syncStatus === 'pending') continue; // não avança a impressão
        const data =
          registro && col.mesclarComLocal
            ? col.mesclarComLocal(item, registro.data)
            : item;
        await tabela.put({ id: item.id, data, syncStatus: 'synced', updatedAt: now });
        mapa[item.id] = remoto[item.id];
      }
    });
  }

  if (dif.remover.length > 0) {
    await db.transaction('rw', tabela, async () => {
      for (const id of dif.remover) {
        const registro = await tabela.get(id);
        if (registro && registro.syncStatus !== 'synced') continue;
        await tabela.delete(id);
        delete mapa[id];
      }
    });
  }

  novas[col.chave] = mapa;
  return true;
}

/** Pull delta completo. False = falhou, usar a baixa completa. */
async function pullDelta(fp: ImpressoesSync): Promise<boolean> {
  let res: Response;
  try {
    res = await authFetch('/api/sync/versoes');
  } catch {
    return false;
  }
  if (res.status === 401) {
    console.warn('[sync] 401 nas versões — token expirado');
    return true; // tratado: não cai pra baixa completa (daria 401 igual)
  }
  if (!res.ok) return false;
  const corpo = await res.json().catch(() => null);
  if (!corpo?.versoes) return false;

  const novas: ImpressoesSync = {
    empreendimentos: { ...fp.empreendimentos },
    clientes: { ...fp.clientes },
    vendas: { ...fp.vendas },
    configHash: fp.configHash,
    em: fp.em,
  };

  const tabelas: Record<string, any> = {
    empreendimentos: db.empreendimentos,
    clientes: db.clientes,
    vendas: db.vendas,
  };
  for (const col of COLECOES_DELTA) {
    const remotoItens: MapaVersoes = corpo.versoes[col.chave]?.itens || {};
    const ok = await aplicarDeltaColecao(
      col,
      tabelas[col.chave],
      fp[col.chave],
      remotoItens,
      novas,
    );
    if (!ok) return false;
  }

  // Config: objeto único e pequeno — só baixa se o hash mudou.
  const configHashRemoto: string | null = corpo.configHash ?? null;
  if (configHashRemoto !== fp.configHash) {
    try {
      const cfgRes = await authFetch('/api/config');
      if (cfgRes.ok) {
        const config: AppConfig = await cfgRes.json();
        await db.config.put({ id: 'main', data: config, syncStatus: 'synced', updatedAt: Date.now() });
        novas.configHash = configHashRemoto;
      }
    } catch {
      // config segue a local neste ciclo; o hash não avança
    }
  }

  novas.em = Date.now();
  ultimoPullOk = novas.em;
  gravarImpressoes(novas);
  return true;
}

/** Baixa completa (comportamento anterior ao Corte 3) — fallback da
 *  checagem delta e renovação diária das impressões. */
export async function pullFromServerCompleto(): Promise<void> {
  if (!navigator.onLine) return;

  try {
    const [empsRes, clsRes, vendasRes, cfgRes] = await Promise.all([
      authFetch('/api/empreendimentos'),
      authFetch('/api/clientes'),
      authFetch('/api/vendas'),
      authFetch('/api/config'),
    ]);

    // 401 em qualquer rota = token inválido, não apaga nada
    if (empsRes.status === 401 || clsRes.status === 401 || vendasRes.status === 401) {
      console.warn('[sync] 401 no pull — token expirado');
      return;
    }

    const now = Date.now();

    if (empsRes.ok) {
      const emps: Empreendimento[] = await empsRes.json();
      await db.transaction('rw', db.empreendimentos, async () => {
        for (const emp of emps) {
          if (!emp?.id) continue;
          const local = await db.empreendimentos.get(emp.id);
          // Só sobrescreve se não tem alteração pendente local
          if (!local || local.syncStatus === 'synced') {
            // Lista leve: preserva a imagem que o aparelho já baixou sob demanda
            const data = local ? preservarImagensLocais([emp], [local.data])[0] : emp;
            await db.empreendimentos.put({ id: emp.id, data, syncStatus: 'synced', updatedAt: now });
          }
        }
      });
    }

    if (clsRes.ok) {
      const cls: Cliente[] = await clsRes.json();
      await db.transaction('rw', db.clientes, async () => {
        for (const cl of cls) {
          if (!cl?.id) continue;
          const local = await db.clientes.get(cl.id);
          if (!local || local.syncStatus === 'synced') {
            await db.clientes.put({ id: cl.id, data: cl, syncStatus: 'synced', updatedAt: now });
          }
        }
      });
    }

    if (vendasRes.ok) {
      const vendas: Venda[] = await vendasRes.json();
      await db.transaction('rw', db.vendas, async () => {
        for (const venda of vendas) {
          if (!venda?.id) continue;
          const local = await db.vendas.get(venda.id);
          if (!local || local.syncStatus === 'synced') {
            await db.vendas.put({ id: venda.id, data: venda, syncStatus: 'synced', updatedAt: now });
          }
        }
      });
    }

    if (cfgRes.ok) {
      const config: AppConfig = await cfgRes.json();
      await db.config.put({ id: 'main', data: config, syncStatus: 'synced', updatedAt: now });
    }
    if (empsRes.ok && clsRes.ok && vendasRes.ok) ultimoPullOk = Date.now();
  } catch (err) {
    console.warn('[sync] pullFromServer erro de rede:', err);
  }
}

// ── Listeners de conectividade ────────────────────────────────────────────────

let syncListeners: Array<(online: boolean) => void> = [];

export function onSyncStatusChange(cb: (online: boolean) => void) {
  syncListeners.push(cb);
  return () => { syncListeners = syncListeners.filter(l => l !== cb); };
}

export function getPendingCount(): Promise<number> {
  return db.syncQueue.count();
}

export function initSyncListeners() {
  window.addEventListener('online', async () => {
    syncListeners.forEach(cb => cb(true));
    await pullFromServer();
    await processSyncQueue();
    syncListeners.forEach(cb => cb(true));
  });

  window.addEventListener('offline', () => {
    syncListeners.forEach(cb => cb(false));
  });

  // Sync periódico a cada 2 minutos quando online
  setInterval(async () => {
    if (navigator.onLine) await processSyncQueue();
  }, 2 * 60 * 1000);
}
