// ─────────────────────────────────────────────────────────────────────────────
// Preparação do corpo de envio da FILA de sincronização
// (syncService.ts). Módulo puro, sem dependências — testável
// isolado (syncService.test.ts).
//
// O QUE TRAVAVA A FILA (diagnóstico de 22/12/2026 à noite): os
// caminhos de reserva do dbService enfileiram o item CRU, com as
// imagens do mapa em base64 dentro do payload. Na tentativa de
// envio, esse corpo gigante estourava o limite de corpo da
// hospedagem (413) e o item falhava PARA SEMPRE — a fila nunca
// zerava e o banner "alterações aguardando sync" virava enfeite,
// mesmo com internet boa. O caminho direto (dbService) já sabia
// disso e manda o corpo LIMPO (stripHeavy) + a imagem pela rota
// /mapa; a fila, não. Esta função aplica a MESMA limpeza na hora
// de enviar o item da fila (o payload guardado não muda).
// ─────────────────────────────────────────────────────────────────────────────

export interface EnvioSyncPreparado {
  corpo: unknown;
  /** Imagem do mapa (base64) pra subir pela rota própria, DEPOIS
   *  do corpo principal — nunca dentro dele. */
  mapaBase64?: string;
}

export function prepararEnvioSync(item: {
  entity: string;
  operation: string;
  payload?: unknown;
}): EnvioSyncPreparado {
  if (item.entity !== 'empreendimento' || item.operation === 'delete') {
    return { corpo: item.payload };
  }
  const bruto: any = item.payload ?? {};
  const {
    mapaImagemBase64,
    mapaImagemLeveBase64,
    mapaImagemMedResBase64,
    mapaImagemHighResBase64,
    mapaPdfOriginalBase64,
    ...resto
  } = bruto;
  const corpo: any = { ...resto };
  if (typeof corpo.mapaImagemUrl === 'string' && corpo.mapaImagemUrl.startsWith('data:')) {
    delete corpo.mapaImagemUrl;
  }
  if (typeof corpo.mapaPdfUrl === 'string' && corpo.mapaPdfUrl.startsWith('data:')) {
    delete corpo.mapaPdfUrl;
  }
  const mapaBase64 =
    typeof mapaImagemBase64 === 'string' && mapaImagemBase64.length > 0
      ? mapaImagemBase64
      : undefined;
  return { corpo, ...(mapaBase64 ? { mapaBase64 } : {}) };
}
