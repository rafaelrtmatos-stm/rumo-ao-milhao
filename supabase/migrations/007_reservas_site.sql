-- Reserva feita pelo cliente no site (26/12/2026): guarda o cadastro para
-- a venda continuar no Rumo. Tem dado pessoal: só o servidor lê e grava.
create table if not exists public.reservas_site (
  codigo text primary key check (codigo ~ '^[a-z0-9]{24}$'),
  empreendimento_id text not null,
  lotes text[] not null,
  nome text not null default '',
  mensagem text not null default '',
  situacao text not null default 'aberta' check (situacao in ('aberta','vendida','trocada')),
  venda_id text,
  criada_em timestamptz not null default now(),
  resolvida_em timestamptz
);
create index if not exists reservas_site_emp on public.reservas_site (empreendimento_id, situacao);
alter table public.reservas_site enable row level security;
revoke all on public.reservas_site from anon, authenticated;
grant all on public.reservas_site to service_role;
