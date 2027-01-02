-- ATUALIZAÇÃO DOS MAPAS EM HORÁRIOS (01/01/2027)
-- O banco olha o relógio a cada 5 minutos e só chama o servidor quando
-- chega o horário que o Rafael escolheu para um mapa. Fora disso, nenhuma
-- chamada à Vercel. A chave fica em painel_vm (id 'agenda-mapas'), que só
-- o servidor lê; o endereço do sistema, em dados->>'url'.
create extension if not exists pg_net;

insert into public.painel_vm (id, token, dados)
values ('agenda-mapas', encode(extensions.gen_random_bytes(24), 'hex'), '{}'::jsonb)
on conflict (id) do nothing;

create or replace function public.disparar_agenda_mapas()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := now() at time zone 'America/Santarem';
  v_url text; v_token text; v_mapas jsonb; v_emp text; v_c jsonb; v_n integer := 0;
begin
  select dados->>'url', token into v_url, v_token from public.painel_vm where id = 'agenda-mapas';
  if coalesce(v_url, '') = '' then return 0; end if;
  select data->'monitorAtualizacaoMapas' into v_mapas from public.app_config where user_id = 'shared';
  if jsonb_typeof(v_mapas) is distinct from 'object' then return 0; end if;
  for v_emp, v_c in select key, value from jsonb_each(v_mapas) loop
    if v_c->>'modo' = 'horas'
      and (v_c->'dias') @> to_jsonb(extract(isodow from v_local)::int - 1)
      and exists (
        select 1 from jsonb_array_elements_text(v_c->'horas') h
        where v_local::date + h::time > v_local - interval '5 minutes' and v_local::date + h::time <= v_local
      )
    then
      perform net.http_post(
        url := v_url || '/api/monitoramento/mapa/agendado',
        headers := jsonb_build_object('content-type', 'application/json', 'x-agenda-mapas', v_token),
        body := jsonb_build_object('emp', v_emp),
        timeout_milliseconds := 30000
      );
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.disparar_agenda_mapas() from public, anon, authenticated;

select cron.schedule('agenda_mapas', '*/5 * * * *', 'select public.disparar_agenda_mapas()');
