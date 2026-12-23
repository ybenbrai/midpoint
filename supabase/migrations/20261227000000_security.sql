-- New tables and functions start closed. Each migration then grants what players may use.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;
revoke all on all sequences in schema public from anon, authenticated;
do $$ begin
  -- Added by Supabase to switch on row level security for new tables. Nobody needs to call it.
  if to_regprocedure('public.rls_auto_enable()') is not null then revoke execute on function public.rls_auto_enable() from public, anon, authenticated; end if;
end $$;

-- How often each player called the server in the current minute.
create table public.limits (
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null,
  minute timestamptz not null,
  n int not null,
  primary key (user_id, kind)
);
alter table public.limits enable row level security;
revoke all on public.limits from anon, authenticated;
grant all on public.limits to service_role;

create function public.mp_gate(p_uid uuid, p_kind text, p_max int) returns boolean
language sql set search_path = '' as $$
  insert into public.limits as l (user_id, kind, minute, n)
  select id, p_kind, date_trunc('minute', now()), 1 from public.profiles where id = p_uid
  on conflict (user_id, kind) do update set minute = excluded.minute, n = case when l.minute = excluded.minute then l.n + 1 else 1 end
  returning n <= p_max;
$$;
revoke execute on function public.mp_gate(uuid, text, int) from public, anon, authenticated;
grant execute on function public.mp_gate(uuid, text, int) to service_role;

-- The same as before, with a daily limit too, so made-up visits can't fill the database.
create or replace function public.track_visit(p_id uuid, p_visible boolean, p_platform text, p_device text, p_language text, p_version text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.visits set last_at = now(), user_id = coalesce(user_id, auth.uid()),
    seconds = seconds + case when p_visible then least(45, extract(epoch from now() - last_at))::int else 0 end
  where id = p_id and (user_id is null or user_id = auth.uid());
  if found or exists (select 1 from public.visits where id = p_id) then return; end if;
  if (select count(*) from public.visits where started_at > now() - interval '1 minute') >= 300
    or (select count(*) from public.visits where started_at > now() - interval '1 day') >= 20000 then return; end if;
  insert into public.visits (id, user_id, platform, device, language, version)
  values (p_id, auth.uid(), p_platform, p_device, left(lower(p_language), 2), left(p_version, 12)) on conflict do nothing;
end $$;

-- Looked up once per query instead of once per row.
alter policy "edit own profile" on public.profiles using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter policy "read own match views" on public.match_views using (user_id = (select auth.uid()));
alter policy "read own history" on public.match_history using (user_id = (select auth.uid()));
