-- Tracinhos, ligações e avisos com o sistema fechado (26/12/2026). Já aplicada.
create table if not exists public.mon_recibos (
  mensagem_id text not null, quem text not null default '',
  entregue_em timestamptz, lida_em timestamptz, primary key (mensagem_id, quem));
create table if not exists public.mon_ligacoes (
  id text primary key, jid text, nome text, video boolean not null default false,
  status text not null default 'tocando', em timestamptz not null default now(), fim_em timestamptz);
create index if not exists mon_ligacoes_em on public.mon_ligacoes (em desc);
create table if not exists public.mon_push (
  chave text primary key, user_id text, dados jsonb not null, criado_em timestamptz not null default now());
alter table public.mon_recibos enable row level security;
alter table public.mon_ligacoes enable row level security;
alter table public.mon_push enable row level security;
revoke all on public.mon_recibos, public.mon_ligacoes, public.mon_push from anon, authenticated;
create or replace function public.mon_resumo_recibos(p_ids text[])
returns table (mensagem_id text, entregues bigint, lidos bigint) language sql stable set search_path = '' as $$
  select r.mensagem_id, count(*), count(r.lida_em) from public.mon_recibos r where r.mensagem_id = any(p_ids) group by 1 $$;
revoke all on function public.mon_resumo_recibos(text[]) from public, anon, authenticated;
grant execute on function public.mon_resumo_recibos(text[]) to service_role;
