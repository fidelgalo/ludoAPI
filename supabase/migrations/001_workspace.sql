-- Execute uma vez no SQL Editor do projeto Supabase. Somente o servidor acessa estes dados.
create table if not exists public.ludo_workspace (
  id integer primary key check (id = 1),
  revision bigint not null default 0,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.ludo_workspace(id) values (1) on conflict do nothing;
alter table public.ludo_workspace enable row level security;
revoke all on public.ludo_workspace from anon, authenticated;

create table if not exists public.ludo_login_limits (
  key text primary key,
  attempts integer not null,
  window_start timestamptz not null
);
alter table public.ludo_login_limits enable row level security;
revoke all on public.ludo_login_limits from anon, authenticated;
grant select, update on public.ludo_workspace to service_role;
grant select, insert, update, delete on public.ludo_login_limits to service_role;

create or replace function public.ludo_read() returns jsonb
language sql security invoker set search_path = ''
as $$ select jsonb_build_object('revision',revision,'state',state) from public.ludo_workspace where id=1 $$;

create or replace function public.ludo_compare_swap(expected_revision bigint, new_state jsonb) returns boolean
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.ludo_workspace set state=new_state,revision=revision+1,updated_at=now()
  where id=1 and revision=expected_revision;
  return found;
end;
$$;

create or replace function public.ludo_login_attempt(attempt_key text) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare n integer;
begin
  insert into public.ludo_login_limits(key,attempts,window_start) values(attempt_key,1,now())
  on conflict(key) do update set
    attempts=case when ludo_login_limits.window_start < now()-interval '15 minutes' then 1 else ludo_login_limits.attempts+1 end,
    window_start=case when ludo_login_limits.window_start < now()-interval '15 minutes' then now() else ludo_login_limits.window_start end
  returning attempts into n;
  delete from public.ludo_login_limits where window_start < now()-interval '1 day';
  return n <= 20;
end;
$$;

revoke all on function public.ludo_read() from public,anon,authenticated;
revoke all on function public.ludo_compare_swap(bigint,jsonb) from public,anon,authenticated;
revoke all on function public.ludo_login_attempt(text) from public,anon,authenticated;
grant execute on function public.ludo_read() to service_role;
grant execute on function public.ludo_compare_swap(bigint,jsonb) to service_role;
grant execute on function public.ludo_login_attempt(text) to service_role;
