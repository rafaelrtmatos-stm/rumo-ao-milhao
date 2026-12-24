-- ============================================================
-- MIGRATION 003 — BACKFILL DO MONITORAMENTO (23/12/2026)
--
-- Popula mon_marcacoes, mon_alertas, mon_mapas_versoes e
-- mon_historico a partir do `resultado` que JÁ EXISTE em
-- mon_mensagens — sem reprocessar mensagem nenhuma e sem tocar
-- no `resultado`.
--
-- É o gêmeo em SQL da rotina scripts/backfill-monitoramento.ts
-- (que usa a ponte server/monitoramentoPersistencia.ts): os
-- dois produzem as MESMAS linhas, com ids determinísticos.
-- TODOS os INSERTs são ON CONFLICT (id) DO NOTHING: rodar de
-- novo não duplica nada nem sobrescreve estado já decidido.
--
-- EXPANSÃO POR LOTE (reconciliação 23/12/2026): uma mensagem
-- pode marcar VÁRIOS lotes ("Lote 56, 55, 54, 53") e o
-- resultado só guarda o primeiro. A derivação TS
-- (expandirItensDaMarcacao, no motor) cria uma linha por lote
-- — a primeira com o id da mensagem, as demais com "id:chave".
-- SQL puro NÃO reexecuta os extratores de texto com
-- fidelidade, então ESTA migration cobre o lote principal de
-- cada mensagem; rodar scripts/backfill-monitoramento.ts
-- depois dela completa as linhas por lote, sem duplicar.
--
-- Critérios (os mesmos da derivação ao vivo):
--   · resultado tipo venda/marcacao → mon_marcacoes
--     (estado aguardando_confirmacao; reserva ganha expira_em
--     com o relógio único de 24h — as históricas já nascem com o
--     prazo contado da hora da marcação);
--   · etiqueta com itens → uma marcação por lote (origem
--     etiqueta);
--   · revisão com marcacaoAnterior (mensagem apagada) → a
--     marcação entra como CANCELADA (a linha fica);
--   · resultado tipo revisao → mon_alertas tipo 'revisao';
--   · mesmo lote marcado por corretores diferentes →
--     mon_alertas tipo 'duplicidade' (resumo corretor ×
--     corretor, SEM nome de cliente);
--   · resultado tipo documento_mapa → mon_mapas_versoes
--     (status da fila: substituido → substituida; o resto →
--     aguardando_aprovacao; "processado" vai na leitura);
--   · uma linha de mon_historico por linha derivada
--     (ator 'backfill');
--   · mensagem importada (resultado.origem = 'importado') NÃO
--     deriva nada — é histórico de leitura;
--   · divergência com o mapa oficial NÃO é derivada aqui: ela
--     depende do cadastro NA ÉPOCA da marcação.
-- ============================================================

-- ── 1) Marcações (venda/reserva) ────────────────────────────
INSERT INTO mon_marcacoes (
  id, user_id, mensagem_id, grupo_id, empreendimento_id,
  corretor_nome, corretor_jid, cliente_nome, quadra, lote, chave,
  tipo, confianca, estado, texto_original, ocorrida_em, expira_em,
  confirmada_em, tem_cadastro, data
)
SELECT
  m.id, m.user_id, m.id, NULL,
  m.resultado->>'empreendimento',
  m.remetente_nome, m.remetente_jid,
  m.resultado->>'clienteNome',
  split_part(m.resultado->>'chave', '-', 1),
  split_part(m.resultado->>'chave', '-', 2),
  m.resultado->>'chave',
  m.resultado->>'tipo',
  COALESCE(m.resultado->>'confianca', 'media'),
  'aguardando_confirmacao',
  m.texto_original, m.recebida_em,
  CASE WHEN m.resultado->>'tipo' = 'marcacao'
       THEN m.recebida_em + interval '24 hours' END,
  NULL, false,
  jsonb_build_object(
    'grupoJid', m.grupo_jid,
    'origem', COALESCE(m.resultado->>'origem', 'grupo')
  )
FROM mon_mensagens m
WHERE m.resultado->>'tipo' IN ('venda', 'marcacao')
  AND m.resultado->>'chave' LIKE '%-%'
  AND COALESCE(m.resultado->>'origem', '') <> 'importado'
ON CONFLICT (id) DO NOTHING;

-- ── 1b) Marcações da etiqueta (uma por lote) ────────────────
INSERT INTO mon_marcacoes (
  id, user_id, mensagem_id, grupo_id, empreendimento_id,
  corretor_nome, corretor_jid, cliente_nome, quadra, lote, chave,
  tipo, confianca, estado, texto_original, ocorrida_em, expira_em,
  confirmada_em, tem_cadastro, data
)
SELECT
  m.id || ':etq:' || (item->>'quadra') || '-' || (item->>'lote'),
  m.user_id, m.id, NULL,
  COALESCE(m.resultado->'etiqueta'->>'empreendimento', m.resultado->>'empreendimento'),
  m.remetente_nome, m.remetente_jid, NULL,
  item->>'quadra', item->>'lote',
  (item->>'quadra') || '-' || (item->>'lote'),
  'marcacao', 'alta', 'aguardando_confirmacao',
  m.texto_original, m.recebida_em,
  m.recebida_em + interval '24 hours',
  NULL, false,
  jsonb_build_object('grupoJid', m.grupo_jid, 'origem', 'etiqueta')
FROM mon_mensagens m,
     jsonb_array_elements(COALESCE(m.resultado->'etiqueta'->'itens', '[]'::jsonb)) AS item
WHERE COALESCE(m.resultado->>'origem', '') <> 'importado'
  AND COALESCE(item->>'quadra', '') <> ''
  AND COALESCE(item->>'lote', '') <> ''
ON CONFLICT (id) DO NOTHING;

-- ── 1c) Marcação desfeita por mensagem apagada (cancelada) ──
INSERT INTO mon_marcacoes (
  id, user_id, mensagem_id, grupo_id, empreendimento_id,
  corretor_nome, corretor_jid, cliente_nome, quadra, lote, chave,
  tipo, confianca, estado, texto_original, ocorrida_em, expira_em,
  confirmada_em, tem_cadastro, data
)
SELECT
  m.id, m.user_id, m.id, NULL,
  COALESCE(m.resultado->'marcacaoAnterior'->>'empreendimento', m.resultado->>'empreendimento'),
  m.remetente_nome, m.remetente_jid, NULL,
  split_part(COALESCE(m.resultado->'marcacaoAnterior'->>'chave', m.resultado->>'chave'), '-', 1),
  split_part(COALESCE(m.resultado->'marcacaoAnterior'->>'chave', m.resultado->>'chave'), '-', 2),
  COALESCE(m.resultado->'marcacaoAnterior'->>'chave', m.resultado->>'chave'),
  CASE WHEN m.resultado->'marcacaoAnterior'->>'tipo' = 'venda' THEN 'venda' ELSE 'marcacao' END,
  COALESCE(m.resultado->'marcacaoAnterior'->>'confianca', 'media'),
  'cancelada',
  m.texto_original, m.recebida_em, NULL, NULL, false,
  jsonb_build_object('grupoJid', m.grupo_jid, 'origem', 'mensagem_apagada')
FROM mon_mensagens m
WHERE m.resultado->>'tipo' = 'revisao'
  AND m.resultado ? 'marcacaoAnterior'
  AND COALESCE(m.resultado->'marcacaoAnterior'->>'chave', m.resultado->>'chave') LIKE '%-%'
  AND COALESCE(m.resultado->>'origem', '') <> 'importado'
ON CONFLICT (id) DO NOTHING;

-- ── 2) Alertas de revisão ───────────────────────────────────
INSERT INTO mon_alertas (
  id, user_id, tipo, empreendimento_id, quadra, lote, chave,
  resumo, evidencias, estado, created_at
)
SELECT
  'rev:' || m.id, m.user_id, 'revisao',
  m.resultado->>'empreendimento',
  CASE WHEN m.resultado->>'chave' LIKE '%-%' THEN split_part(m.resultado->>'chave', '-', 1) END,
  CASE WHEN m.resultado->>'chave' LIKE '%-%' THEN split_part(m.resultado->>'chave', '-', 2) END,
  m.resultado->>'chave',
  CASE m.resultado->>'motivo'
    WHEN 'sem_empreendimento_identificado' THEN 'Mensagem com lote em grupo de vários empreendimentos, mas o empreendimento não foi identificado no texto. Nada foi marcado — aguarda classificação manual.'
    WHEN 'empreendimento_ambiguo' THEN 'Mensagem com lote casando com mais de um empreendimento. Nada foi marcado — aguarda classificação manual.'
    WHEN 'quadra_ambigua' THEN 'Mensagem citou o lote sem a quadra e ele existe em mais de uma quadra do empreendimento. Nada foi marcado — aguarda classificação manual.'
    WHEN 'mensagem_apagada' THEN 'A mensagem que tinha gerado a marcação foi apagada no grupo. A marcação foi desfeita e o caso aguarda conferência.'
    ELSE 'Mensagem separada pra Revisão pelo motor do Monitoramento. Nada foi marcado — aguarda classificação manual.'
  END,
  jsonb_build_object(
      'mensagemId', m.mensagem_id,
      'grupoJid', m.grupo_jid,
      'motivo', m.resultado->>'motivo',
      'texto', COALESCE(m.texto_original, '')
    )
    || CASE WHEN m.resultado ? 'candidatos'
            THEN jsonb_build_object('candidatos', m.resultado->'candidatos')
            ELSE '{}'::jsonb END
    || CASE WHEN m.resultado ? 'marcacaoAnterior'
            THEN jsonb_build_object('marcacaoAnterior', m.resultado->'marcacaoAnterior')
            ELSE '{}'::jsonb END,
  'pendente', m.recebida_em
FROM mon_mensagens m
WHERE m.resultado->>'tipo' = 'revisao'
  AND COALESCE(m.resultado->>'origem', '') <> 'importado'
ON CONFLICT (id) DO NOTHING;

-- ── 3) Alertas de duplicidade (mesmo lote, corretores
--        diferentes — um alerta por lote) ───────────────────
INSERT INTO mon_alertas (
  id, user_id, tipo, empreendimento_id, quadra, lote, chave,
  resumo, evidencias, estado, created_at
)
SELECT
  'dup:' || upper(translate(
      COALESCE(g.empreendimento, ''),
      'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
      'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc'
    )) || ':' || g.chave,
  g.user_id, 'duplicidade', g.empreendimento,
  split_part(g.chave, '-', 1), split_part(g.chave, '-', 2), g.chave,
  'O mesmo lote (Quadra ' || split_part(g.chave, '-', 1) ||
    ', Lote ' || split_part(g.chave, '-', 2) ||
    ') foi marcado por corretores diferentes. Só alerta — a bolinha não muda por causa da duplicidade e a decisão é do Rafael.',
  jsonb_build_object(
    'mensagemIds', g.mensagem_ids,
    'grupoJid', g.grupo_jid,
    'corretores', g.corretores
  ),
  'pendente', g.primeira_em
FROM (
  SELECT
    m.user_id,
    m.resultado->>'empreendimento' AS empreendimento,
    m.resultado->>'chave' AS chave,
    min(m.recebida_em) AS primeira_em,
    (array_agg(m.grupo_jid ORDER BY m.recebida_em))[1] AS grupo_jid,
    jsonb_agg(m.mensagem_id ORDER BY m.recebida_em) AS mensagem_ids,
    jsonb_agg(DISTINCT m.remetente_nome) AS corretores
  FROM mon_mensagens m
  WHERE m.resultado->>'tipo' IN ('venda', 'marcacao')
    AND m.resultado->>'chave' LIKE '%-%'
    AND COALESCE(m.resultado->>'origem', '') <> 'importado'
  GROUP BY m.user_id, m.resultado->>'empreendimento', m.resultado->>'chave'
  HAVING count(DISTINCT lower(m.remetente_nome)) > 1
) g
ON CONFLICT (id) DO NOTHING;

-- ── 4) Versões de mapa ──────────────────────────────────────
INSERT INTO mon_mapas_versoes (
  id, user_id, empreendimento_id, arquivo_nome, arquivo_url,
  hash, origem, status, leitura, created_at
)
SELECT
  m.id, m.user_id,
  COALESCE(m.documento->>'empreendimento', m.resultado->>'empreendimento'),
  m.documento->>'nomeArquivo',
  CASE WHEN m.documento->>'storagePath' IS NOT NULL
       THEN COALESCE(NULLIF(m.documento->>'bucket', ''), 'monitoramento-pdfs')
            || '/' || (m.documento->>'storagePath') END,
  NULL, 'grupo',
  CASE WHEN m.documento->>'status' = 'substituido'
       THEN 'substituida' ELSE 'aguardando_aprovacao' END,
  CASE WHEN jsonb_strip_nulls(jsonb_build_object(
         'identificadoPor', m.documento->'identificadoPor',
         'processadoEm', m.documento->'processadoEm',
         'substituidoEm', m.documento->'substituidoEm',
         'substituidoPor', m.documento->'substituidoPor',
         'mimeType', m.documento->'mimeType',
         'arquivoSalvo', m.documento->'arquivoSalvo',
         'erroDownload', m.documento->'erroDownload'
       )) = '{}'::jsonb
       THEN NULL
       ELSE jsonb_strip_nulls(jsonb_build_object(
         'identificadoPor', m.documento->'identificadoPor',
         'processadoEm', m.documento->'processadoEm',
         'substituidoEm', m.documento->'substituidoEm',
         'substituidoPor', m.documento->'substituidoPor',
         'mimeType', m.documento->'mimeType',
         'arquivoSalvo', m.documento->'arquivoSalvo',
         'erroDownload', m.documento->'erroDownload'
       )) END,
  m.recebida_em
FROM mon_mensagens m
WHERE m.resultado->>'tipo' = 'documento_mapa'
  AND COALESCE(m.resultado->>'origem', '') <> 'importado'
ON CONFLICT (id) DO NOTHING;

-- ── 5) Histórico (uma linha por linha derivada) ─────────────
INSERT INTO mon_historico (id, user_id, entidade, entidade_id, acao, detalhe, ator, created_at)
SELECT
  'hist:marcacao:' || mc.id, mc.user_id, 'marcacao', mc.id,
  CASE WHEN mc.estado = 'cancelada' THEN 'cancelada' ELSE 'registrada' END,
  jsonb_build_object(
    'mensagemId', mm.mensagem_id, 'grupoJid', mm.grupo_jid,
    'origem', 'backfill', 'tipo', mc.tipo, 'chave', mc.chave
  ),
  'backfill', mc.ocorrida_em
FROM mon_marcacoes mc
JOIN mon_mensagens mm ON mm.id = mc.mensagem_id
ON CONFLICT (id) DO NOTHING;

INSERT INTO mon_historico (id, user_id, entidade, entidade_id, acao, detalhe, ator, created_at)
SELECT
  'hist:alerta:' || a.id, a.user_id, 'alerta', a.id, 'aberto',
  jsonb_build_object(
    'mensagemId', COALESCE(a.evidencias->>'mensagemId', a.evidencias->'mensagemIds'->>0),
    'grupoJid', a.evidencias->>'grupoJid',
    'origem', 'backfill', 'tipo', a.tipo,
    'motivo', a.evidencias->>'motivo'
  ),
  'backfill', a.created_at
FROM mon_alertas a
ON CONFLICT (id) DO NOTHING;

INSERT INTO mon_historico (id, user_id, entidade, entidade_id, acao, detalhe, ator, created_at)
SELECT
  'hist:mapa_versao:' || mv.id, mv.user_id, 'mapa_versao', mv.id, 'recebida',
  jsonb_build_object(
    'mensagemId', mm.mensagem_id, 'grupoJid', mm.grupo_jid,
    'origem', 'backfill', 'arquivo', mv.arquivo_nome
  ),
  'backfill', mv.created_at
FROM mon_mapas_versoes mv
JOIN mon_mensagens mm ON mm.id = mv.id
ON CONFLICT (id) DO NOTHING;
