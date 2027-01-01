-- ─────────────────────────────────────────────────────────────
-- IMPORTAÇÕES EM SEGUNDO PLANO (01/01/2027, correção do bug das
-- importações que falhavam no uso real: a importação inteira
-- rodava numa requisição só e morria no limite da função — o
-- mapa nem chegava, porque o PDF de ~5 MB em base64 passava do
-- limite de corpo da plataforma).
--
-- mon_importacoes: um JOB por importação manual (mapa ou
-- conversa). O servidor aceita e guarda o arquivo na hora
-- (upload direto pro Storage, fora do limite de corpo), e o
-- processamento anda em FATIAS retomáveis dirigidas pelo
-- próprio sistema aberto — a folha pode fechar, o andamento
-- aparece no Mapa por corretor (barrinha + numerozinho) e o
-- resumo final fica no job. Retomar nunca duplica: a dedupe
-- de sempre é a trava.
--
-- mon_importacao_itens: as mensagens novas de uma importação
-- de conversa, já classificadas pelo motor na fase de preparo,
-- esperando a sua vez de descer (uma linha por mensagem).
-- ─────────────────────────────────────────────────────────────

create table if not exists public.mon_importacoes (
  id text primary key,
  user_id uuid not null,
  tipo text not null,               -- 'conversa' | 'mapa'
  status text not null default 'aguardando_upload',
  -- aguardando_upload | processando | concluida | falhou
  fase text,                        -- conversa: classificar|processar ; mapa: enfileirar|lendo
  grupo_jid text,                   -- conversa
  empreendimento_id text,           -- mapa
  empreendimento_nome text,         -- mapa
  nome_arquivo text not null,
  storage_path text not null,
  bucket text not null,
  horario_mapa timestamptz,         -- mapa: horário em que o mapa foi salvo
  linha_id text,                    -- mapa: a linha da fila (mon_mensagens)
  cursor int not null default 0,    -- conversa: mensagens já classificadas
  total_lidas int not null default 0,
  total_itens int not null default 0,
  itens_feitos int not null default 0,
  contadores jsonb not null default '{}'::jsonb,
  resumo jsonb,
  erro text,
  travado_em timestamptz,
  vista boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mon_importacao_itens (
  id text primary key,
  job_id text not null references public.mon_importacoes(id) on delete cascade,
  user_id uuid not null,
  indice int not null,
  data jsonb not null,
  n_marcacoes int not null default 0,
  revisao boolean not null default false,
  desfecho text,                    -- 'ok' | 'falha' (com o feito)
  feito boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists mon_importacao_itens_job_idx
  on public.mon_importacao_itens (job_id, feito, indice);
create index if not exists mon_importacoes_user_status_idx
  on public.mon_importacoes (user_id, status, created_at desc);
