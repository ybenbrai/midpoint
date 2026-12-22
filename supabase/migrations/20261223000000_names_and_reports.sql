-- Names are the only thing players write that others can see, so they are checked here, where the app can't skip it.

-- Words matched on their own, and stems matched anywhere in the name.
create function public.name_is_allowed(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  with plain as (
    -- Undo common letter swaps, so "sh1t" is read as "shit".
    select translate(lower(p_name), '013457@$!', 'oieastasi') as t
  )
  select t !~ '(fuck|shit|cunt|nigg|faggot|bitch|whore|hitler|nazi|rapist|pedo(phile|$)|kkk)'
    and t !~ '(^|[^a-z])(fag|rape|dick|cock|pussy|slut|penis|vagina|porn|kike|spic|tranny|retard|admin|administrator|moderator|the house)([^a-z]|$)'
    and regexp_replace(t, '[^a-z]', '', 'g') !~ '(fuck|cunt|nigg|faggot)'
  from plain;
$$;

create function public.clean_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := btrim(regexp_replace(new.name, '[[:cntrl:]\u200b-\u200f\u202a-\u202e\u2066-\u2069]', '', 'g'));
  if new.name = '' or not public.name_is_allowed(new.name) then new.name := 'Player ' || left(new.id::text, 4); end if;
  return new;
end $$;
create trigger clean_name before insert or update of name on public.profiles
  for each row execute function public.clean_name();

-- One report per player per match. Read them in the dashboard's table editor.
create table public.reports (
  match_id uuid not null,
  reporter uuid not null references public.profiles (id) on delete cascade,
  reported uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  primary key (match_id, reporter)
);
create index reports_reported on public.reports (reported);
create index reports_reporter on public.reports (reporter);
alter table public.reports enable row level security; -- no policies: server only
revoke all on public.reports from anon, authenticated;
grant all on public.reports to service_role;

create function public.report_opponent(p_match uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.reports (match_id, reporter, reported, name)
  select m.id, auth.uid(), o.id, o.name
  from public.matches m join public.profiles o on o.id = case when m.p0 = auth.uid() then m.p1 else m.p0 end
  where m.id = p_match and auth.uid() in (m.p0, m.p1)
  on conflict do nothing;
$$;

revoke execute on function public.name_is_allowed(text), public.clean_name(), public.report_opponent(uuid) from public, anon, authenticated;
grant execute on function public.name_is_allowed(text) to authenticated, service_role;
grant execute on function public.report_opponent(uuid) to authenticated;
