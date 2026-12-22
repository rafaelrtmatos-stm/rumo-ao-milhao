-- ============================================================
-- MIGRATION 003 — BUCKET DOS PDFs DO MONITORAMENTO
--
-- ⚠️ NÃO APLICAR SEM APROVAÇÃO EXPRESSA DO RAFAEL.
-- Escrita em 22/12/2026 junto com a fila de PDFs dos grupos
-- (webhook em server/monitoramentoWebhook.ts): os PDFs que
-- chegam nos grupos monitorados são baixados pela Evolution e
-- guardados NESTE bucket (privado — o painel gera link assinado
-- de 1h sob demanda, igual ao padrão de contract-documents).
-- Nenhuma tabela existente é alterada: os metadados da fila
-- moram na coluna `documento` de mon_mensagens (migration 002).
--
-- Rodar em: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('monitoramento-pdfs', 'monitoramento-pdfs', false)
ON CONFLICT (id) DO NOTHING;
