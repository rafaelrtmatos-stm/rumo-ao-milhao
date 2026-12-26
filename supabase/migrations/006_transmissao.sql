-- Aba Transmissão do WhatsApp (26/12/2026): situação, resumo e assunto de
-- cada conversa individual. Só o servidor lê e grava.
create table if not exists public.transmissao_contatos (
  jid text primary key,
  tipo text not null check (tipo in ('interesse','duvida','comprou','fora','nao_quer')),
  precisa_resposta boolean not null default false,
  nome text not null default '',
  resumo text not null default '',
  frase text not null default '',
  lida_ate timestamptz,
  audios_faltando integer not null default 0,
  manual text check (manual in ('interesse','comprou','fora','nao_quer')),
  atualizado_em timestamptz not null default now()
);
alter table public.transmissao_contatos enable row level security;
revoke all on public.transmissao_contatos from anon, authenticated;
grant all on public.transmissao_contatos to service_role;

create or replace function public.transmissao_conversas(p_dono text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select distinct on (m.grupo_jid) m.grupo_jid as jid, m.recebida_em as em,
      coalesce(m.resultado->>'deMim','false') = 'true' as minha
    from public.mon_mensagens m
    where m.user_id::text = p_dono and m.grupo_jid like '%@s.whatsapp.net'
      and coalesce(m.tipo_midia,'texto') not in ('reacao','apagada')
    order by m.grupo_jid, m.recebida_em desc
  ) x;
$$;
revoke all on function public.transmissao_conversas(text) from public, anon, authenticated;
grant execute on function public.transmissao_conversas(text) to service_role;
