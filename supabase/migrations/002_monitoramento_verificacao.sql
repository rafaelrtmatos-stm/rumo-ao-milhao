-- ============================================================
-- MIGRATION 002 — MONITORAMENTO: CONFERÊNCIA PÓS-APLICAÇÃO
--
-- Rodar DEPOIS de aplicar 002_monitoramento.sql, no mesmo lugar:
-- Supabase Dashboard → SQL Editor → New Query.
-- São só SELECTs (nada é alterado): servem para conferir que as
-- tabelas, o RLS, as policies, os índices e os UNIQUEs do
-- monitoramento nasceram certos.
--
-- Resultado esperado de cada consulta está no comentário dela.
-- Se algo vier diferente, NÃO seguir para a ligação da Evolution:
-- anotar o que divergiu e corrigir a migration primeiro.
-- ============================================================

-- 1) As 7 tabelas existem?
-- Esperado: 7 linhas (mon_alertas, mon_config, mon_grupos,
-- mon_historico, mon_mapas_versoes, mon_marcacoes, mon_mensagens).
SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename LIKE 'mon\_%'
ORDER BY tablename;

-- 2) RLS ligado em todas?
-- Esperado: as 7 tabelas com rowsecurity = true.
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename LIKE 'mon\_%'
ORDER BY tablename;

-- 3) Policies criadas (uma por tabela, "Users manage own ...")?
-- Esperado: 7 linhas, uma por tabela mon_*.
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename LIKE 'mon\_%'
ORDER BY tablename;

-- 4) UNIQUEs que protegem o motor:
-- Esperado (entre outros):
--  - mon_grupos: (user_id, grupo_jid) — um grupo por usuário;
--  - mon_mensagens: (grupo_id, mensagem_id) — a mesma mensagem
--    NUNCA é processada duas vezes.
SELECT tc.table_name, tc.constraint_name, string_agg(kcu.column_name, ', ' ORDER BY kcu.ordinal_position) AS colunas
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.table_schema = kcu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.table_name LIKE 'mon\_%'
  AND tc.constraint_type = 'UNIQUE'
GROUP BY tc.table_name, tc.constraint_name
ORDER BY tc.table_name;

-- 5) Índices de apoio (pendentes, lote, estado de alerta)?
-- Esperado: idx_mon_mensagens_pendentes, idx_mon_marcacoes_lote,
-- idx_mon_alertas_estado (além das PKs).
SELECT tablename, indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename LIKE 'mon\_%'
ORDER BY tablename, indexname;

-- 6) Contagem inicial (tudo zerado antes da ligação)?
-- Esperado: 0 em todas, até os grupos serem cadastrados.
SELECT 'mon_grupos' AS tabela, count(*) AS linhas FROM mon_grupos
UNION ALL SELECT 'mon_mensagens', count(*) FROM mon_mensagens
UNION ALL SELECT 'mon_marcacoes', count(*) FROM mon_marcacoes
UNION ALL SELECT 'mon_alertas', count(*) FROM mon_alertas
UNION ALL SELECT 'mon_mapas_versoes', count(*) FROM mon_mapas_versoes
UNION ALL SELECT 'mon_config', count(*) FROM mon_config
UNION ALL SELECT 'mon_historico', count(*) FROM mon_historico;

-- 7) A config padrão nasce certa quando o primeiro usuário grava?
-- (Só confere a DEFINIÇÃO da coluna — o default do mon_config.data
-- precisa trazer reservaValidade 48h e prazoConfirmacaoHoras 4.)
-- Esperado: o column_default contém "prazoConfirmacaoHoras": 4.
SELECT column_name, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'mon_config'
  AND column_name = 'data';
