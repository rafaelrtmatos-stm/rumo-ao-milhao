-- Painel de consumo (26/12/2026). Já aplicada.
create table if not exists public.painel_vm (
  id text primary key default 'vm', token text not null, dados jsonb, em timestamptz);
alter table public.painel_vm enable row level security;
revoke all on public.painel_vm from anon, authenticated;
create or replace function public.painel_consumo() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'banco', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'arquivos', coalesce((select jsonb_object_agg(b.bucket_id, b.t) from (
      select o.bucket_id, sum(coalesce((o.metadata->>'size')::bigint, 0)) t from storage.objects o where o.bucket_id is not null group by 1) b), '{}'::jsonb)) $$;
revoke all on function public.painel_consumo() from public, anon, authenticated;
grant execute on function public.painel_consumo() to service_role;
