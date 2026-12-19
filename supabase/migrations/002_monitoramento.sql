-- ============================================================
-- MIGRATION 002 — MONITORAMENTO (Rafa Code Agent)
--
-- Tabelas do motor de monitoramento de grupos de WhatsApp:
-- grupos monitorados, mensagens brutas, marcações extraídas,
-- alertas, versões de mapa e configuração.
--
-- ⚠️ NÃO APLICAR SEM APROVAÇÃO EXPRESSA DO RAFAEL.
-- Escrita em 19/12/2026 junto com a estrutura do monitoramento
-- (motor em src/monitoramento/, webhook em
-- server/monitoramentoWebhook.ts). Nenhuma tabela existente é
-- alterada: mapas e bolinhas continuam em empreendimentos.data
-- (mapaPontos). RLS ligado em todas, no mesmo padrão da 001
-- (cada usuário só enxerga o que é dele; o servidor usa a
-- service role e bypassa o RLS, como no restante do projeto).
--
-- Rodar em: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- ── Grupos monitorados ─────────────────────────────────────
-- Um grupo de WhatsApp ligado a UM empreendimento/mapa.
CREATE TABLE IF NOT EXISTS mon_grupos (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid(),
  grupo_jid TEXT NOT NULL,               -- ex.: 1203630...@g.us
  nome TEXT,
  empreendimento_id TEXT,                -- id de empreendimentos (TEXT)
  empreendimento_nome TEXT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, grupo_jid)
);
ALTER TABLE mon_grupos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_grupos" ON mon_grupos;
CREATE POLICY "Users manage own mon_grupos" ON mon_grupos
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ── Mensagens brutas ───────────────────────────────────────
-- A mensagem ORIGINAL, exatamente como chegou. O par
-- (grupo_id, mensagem_id) é ÚNICO: a mesma mensagem nunca é
-- processada duas vezes, mesmo se a Evolution reenviar o evento.
CREATE TABLE IF NOT EXISTS mon_mensagens (
  id TEXT PRIMARY KEY,                   -- grupo_jid || ':' || mensagem_id
  user_id UUID NOT NULL DEFAULT auth.uid(),
  grupo_id TEXT REFERENCES mon_grupos(id) ON DELETE SET NULL,
  grupo_jid TEXT NOT NULL,
  mensagem_id TEXT NOT NULL,
  remetente_jid TEXT,
  remetente_nome TEXT,
  texto_original TEXT,
  tipo_midia TEXT,                       -- texto | documento | imagem | audio | outro
  documento JSONB,                       -- metadados quando a mensagem traz arquivo (mapa)
  recebida_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processada BOOLEAN NOT NULL DEFAULT false,
  resultado JSONB,                       -- classificação do motor (tipo, confiança, evidências)
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (grupo_id, mensagem_id)
);
ALTER TABLE mon_mensagens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_mensagens" ON mon_mensagens;
CREATE POLICY "Users manage own mon_mensagens" ON mon_mensagens
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE INDEX IF NOT EXISTS idx_mon_mensagens_pendentes
  ON mon_mensagens (processada, recebida_em);

-- ── Marcações extraídas ────────────────────────────────────
-- O que o motor entendeu de cada mensagem. O histórico NUNCA é
-- apagado: cancelamento/correção mudam o `estado`, a linha fica.
CREATE TABLE IF NOT EXISTS mon_marcacoes (
  id TEXT PRIMARY KEY,                   -- = id da mensagem de origem
  user_id UUID NOT NULL DEFAULT auth.uid(),
  mensagem_id TEXT REFERENCES mon_mensagens(id) ON DELETE SET NULL,
  grupo_id TEXT REFERENCES mon_grupos(id) ON DELETE SET NULL,
  empreendimento_id TEXT,
  corretor_nome TEXT,
  corretor_jid TEXT,
  cliente_nome TEXT,
  quadra TEXT NOT NULL,
  lote TEXT NOT NULL,
  chave TEXT NOT NULL,                   -- "quadra-lote" normalizada (sem zero à esquerda)
  tipo TEXT NOT NULL,                    -- marcacao | venda
  confianca TEXT NOT NULL DEFAULT 'media', -- alta | media | baixa
  estado TEXT NOT NULL DEFAULT 'aguardando_confirmacao',
  -- aguardando_confirmacao | confirmada | cancelada | liberada |
  -- corrigida | vencida_a_confirmar | lote_livre (mapa novo chegou,
  -- o prazo passou e o lote não ficou vermelho: não se confirmou)
  texto_original TEXT,                   -- evidência: a mensagem que gerou a marcação
  ocorrida_em TIMESTAMPTZ NOT NULL,
  expira_em TIMESTAMPTZ,                 -- validade da reserva (configurável)
  confirmada_em TIMESTAMPTZ,             -- quando o mapa oficial confirmou
  tem_cadastro BOOLEAN NOT NULL DEFAULT false,
  corrige_id TEXT,                       -- marcação que esta correção substituiu
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE mon_marcacoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_marcacoes" ON mon_marcacoes;
CREATE POLICY "Users manage own mon_marcacoes" ON mon_marcacoes
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE INDEX IF NOT EXISTS idx_mon_marcacoes_lote
  ON mon_marcacoes (empreendimento_id, chave, estado);

-- ── Alertas ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS mon_alertas (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid(),
  tipo TEXT NOT NULL,
  -- duplicidade | lote_indisponivel_marcado | venda_sem_confirmacao_mapa |
  -- mapa_sem_marcacao | reserva_vencida | baixa_confianca | lote_livre
  empreendimento_id TEXT,
  quadra TEXT,
  lote TEXT,
  chave TEXT,
  resumo TEXT,                           -- resumo neutro em terceira pessoa
  evidencias JSONB NOT NULL DEFAULT '{}'::jsonb, -- mensagens originais, ids das marcações
  estado TEXT NOT NULL DEFAULT 'pendente',
  -- pendente | aguardando | remanejado | cancelado | nao-duplicidade | resolvido
  resolvido_por TEXT,
  resolvido_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE mon_alertas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_alertas" ON mon_alertas;
CREATE POLICY "Users manage own mon_alertas" ON mon_alertas
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE INDEX IF NOT EXISTS idx_mon_alertas_estado
  ON mon_alertas (estado, created_at);

-- ── Versões de mapa ────────────────────────────────────────
-- Cada PDF/imagem de mapa recebido vira uma versão com hash.
-- NENHUMA versão vira oficial sozinha: nasce
-- 'aguardando_aprovacao' e só o administrador aprova. O arquivo
-- original nunca é alterado nem sobrescrito.
CREATE TABLE IF NOT EXISTS mon_mapas_versoes (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid(),
  empreendimento_id TEXT,
  arquivo_nome TEXT,
  arquivo_url TEXT,
  hash TEXT,                             -- integridade do arquivo recebido
  origem TEXT NOT NULL DEFAULT 'grupo',  -- grupo | manual
  status TEXT NOT NULL DEFAULT 'aguardando_aprovacao',
  -- aguardando_aprovacao | oficial | substituida | rejeitada
  leitura JSONB,                         -- resultado do leitor de mapa (status + confiança por lote)
  aprovado_por TEXT,
  aprovado_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE mon_mapas_versoes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_mapas_versoes" ON mon_mapas_versoes;
CREATE POLICY "Users manage own mon_mapas_versoes" ON mon_mapas_versoes
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ── Configuração do monitoramento ──────────────────────────
-- Uma linha por usuário (mesmo padrão de app_config):
-- {
--   "reservaValidade": { "modo": "horas", "valor": 48 },
--        modo: horas | dias | fim_do_dia  (valor = horas, dias ou
--        dias extras no modo fim_do_dia)
--   "prazoConfirmacaoHoras": 4,          -- ranking + alerta de mapa
--   "legendaCores": [ { "status": "disponivel", "hex": "#2563eb" }, ... ],
--   "amareloPublico": false              -- amarelo só no painel interno
-- }
CREATE TABLE IF NOT EXISTS mon_config (
  user_id UUID PRIMARY KEY DEFAULT auth.uid(),
  data JSONB NOT NULL DEFAULT '{
    "reservaValidade": { "modo": "horas", "valor": 48 },
    "prazoConfirmacaoHoras": 4,
    "legendaCores": [
      { "status": "disponivel", "hex": "#2563eb" },
      { "status": "reservado", "hex": "#f59e0b" },
      { "status": "vendido", "hex": "#dc2626" },
      { "status": "indisponivel", "hex": "#dc2626" },
      { "status": "bloqueado", "hex": "#dc2626" }
    ],
    "amareloPublico": false
  }'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE mon_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_config" ON mon_config;
CREATE POLICY "Users manage own mon_config" ON mon_config
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ── Histórico / log de operações ───────────────────────────
-- Toda decisão administrativa fica registrada: quem resolveu
-- alerta, quem aprovou versão de mapa, mudança de configuração.
CREATE TABLE IF NOT EXISTS mon_historico (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL DEFAULT auth.uid(),
  entidade TEXT NOT NULL,                -- alerta | marcacao | mapa_versao | config | grupo
  entidade_id TEXT,
  acao TEXT NOT NULL,                    -- resolvido | reaberto | aprovado | rejeitado | ...
  detalhe JSONB NOT NULL DEFAULT '{}'::jsonb,
  ator TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE mon_historico ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own mon_historico" ON mon_historico;
CREATE POLICY "Users manage own mon_historico" ON mon_historico
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
