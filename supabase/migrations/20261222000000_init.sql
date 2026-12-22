-- Midpoint schema. All match logic runs in the `match` Edge Function with the
-- service role; clients can only read their own view of a match (both hands, never the deck).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  -- How the player looks to others. Null until they first choose; the app ignores ids it doesn't know.
  card_back text check (char_length(card_back) <= 20),
  deck text check (char_length(deck) <= 20),
  tabletop text check (char_length(tabletop) <= 20),
  numbers text check (char_length(numbers) <= 20),
  flame text check (flame ~ '^#[0-9a-f]{6}$'),
  avatar text check (char_length(avatar) <= 20),
  elo int not null default 1000,
  ranked_wins int not null default 0,
  ranked_losses int not null default 0,
  created_at timestamptz not null default now()
);
create index profiles_leaderboard on public.profiles (elo desc) where ranked_wins + ranked_losses > 0;

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  wanted text := left(btrim(coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name', '')), 20);
begin
  insert into public.profiles (id, name)
  values (new.id, case when wanted = '' then 'Player ' || left(new.id::text, 4) else wanted end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Personal history shown on the profile. Reported by the client, so it never affects ELO.
create table public.match_history (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  id uuid not null,
  mode text not null check (mode in ('ai', 'private', 'ranked')),
  opponent text not null check (char_length(opponent) <= 40),
  won boolean not null,
  my_score int not null,
  their_score int not null,
  midpoints int not null,
  played_at timestamptz not null,
  primary key (user_id, id)
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('private', 'ranked')),
  status text not null default 'waiting' check (status in ('waiting', 'active', 'finished', 'cancelled')),
  code text,
  p0 uuid not null references public.profiles (id) on delete cascade,
  p1 uuid references public.profiles (id) on delete cascade,
  state jsonb, -- full engine state, including the deck order
  version int not null default 0,
  deadline timestamptz,
  winner smallint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index matches_open_code on public.matches (code) where status = 'waiting' and code is not null;
create index matches_queue on public.matches (updated_at) where status = 'waiting' and mode = 'ranked';
create index matches_p0 on public.matches (p0, status);
create index matches_p1 on public.matches (p1, status);

create table public.match_views (
  match_id uuid not null references public.matches (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  mode text not null,
  -- The host's cards, table and numbers, copied when the match starts.
  deck text not null,
  tabletop text not null,
  numbers text not null,
  view jsonb not null,
  opponent jsonb not null,
  deadline timestamptz,
  version int not null,
  primary key (match_id, user_id)
);

alter table public.profiles enable row level security;
alter table public.match_history enable row level security;
alter table public.matches enable row level security; -- no policies: server only
alter table public.match_views enable row level security;

revoke all on public.profiles, public.match_history, public.matches, public.match_views from anon, authenticated;
grant select on public.profiles, public.match_views to authenticated;
grant update (name, card_back, deck, tabletop, numbers, flame, avatar) on public.profiles to authenticated;
grant select, insert on public.match_history to authenticated;
grant all on public.profiles, public.match_history, public.matches, public.match_views to service_role;

create policy "profiles are visible to players" on public.profiles for select to authenticated using (true);
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy "read own history" on public.match_history for select to authenticated using (user_id = auth.uid());
create policy "add own history" on public.match_history for insert to authenticated with check (user_id = auth.uid());
create policy "read own match views" on public.match_views for select to authenticated using (user_id = auth.uid());

alter publication supabase_realtime add table public.match_views;

-- ---------------------------------------------------------------------------
-- Functions called by the Edge Function (service role only)
-- ---------------------------------------------------------------------------

create function public.mp_create_room(p_uid uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
  v_code text;
begin
  update public.matches set status = 'cancelled'
  where status = 'waiting' and mode = 'private' and (p0 = p_uid or created_at < now() - interval '30 minutes');
  for i in 1..50 loop
    v_code := lpad(floor(random() * 10000)::int::text, 4, '0');
    begin
      insert into public.matches (mode, code, p0) values ('private', v_code, p_uid) returning id into v_id;
      return jsonb_build_object('id', v_id, 'code', v_code);
    exception when unique_violation then null; -- code in use, try another
    end;
  end loop;
  raise exception 'no free room codes';
end $$;

create function public.mp_find_room(p_code text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', id, 'p0', p0) from public.matches
  where code = p_code and status = 'waiting' and created_at > now() - interval '30 minutes';
$$;

-- Refreshes this player's queue ticket and suggests the closest-rated waiting opponent.
-- Clients poll, so a ticket that stops being refreshed drops out by itself.
create function public.mp_queue(p_uid uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_active uuid;
  v_candidate jsonb;
begin
  perform pg_advisory_xact_lock(7311);
  select id into v_active from public.matches
  where mode = 'ranked' and status = 'active' and p_uid in (p0, p1) limit 1;
  if v_active is not null then return jsonb_build_object('active', v_active); end if;

  update public.matches set updated_at = now() where p0 = p_uid and mode = 'ranked' and status = 'waiting';
  if not found then insert into public.matches (mode, p0) values ('ranked', p_uid); end if;

  select jsonb_build_object('id', m.id, 'p0', m.p0) into v_candidate
  from public.matches m join public.profiles o on o.id = m.p0
  where m.mode = 'ranked' and m.status = 'waiting' and m.p0 <> p_uid and m.updated_at > now() - interval '12 seconds'
  order by abs(o.elo - (select elo from public.profiles where id = p_uid)), m.created_at limit 1;
  return jsonb_build_object('candidate', v_candidate);
end $$;

create function public.mp_cancel(p_uid uuid) returns void
language sql set search_path = '' as $$
  update public.matches set status = 'cancelled' where p0 = p_uid and status = 'waiting';
$$;

create function public.mp_start(p_id uuid, p_uid uuid, p_state jsonb, p_views jsonb, p_deadline timestamptz) returns boolean
language plpgsql set search_path = '' as $$
declare
  m public.matches;
begin
  perform pg_advisory_xact_lock(7311);
  select * into m from public.matches where id = p_id for update;
  if m.id is null or m.status <> 'waiting' or m.p0 = p_uid then return false; end if;
  if m.mode = 'ranked' and exists (
    select 1 from public.matches where mode = 'ranked' and status = 'active' and (p_uid in (p0, p1) or m.p0 in (p0, p1))
  ) then return false; end if;
  update public.matches set status = 'cancelled' where p0 = p_uid and status = 'waiting';
  update public.matches
  set status = 'active', p1 = p_uid, state = p_state, version = 1, deadline = p_deadline, updated_at = now()
  where id = p_id;
  insert into public.match_views (match_id, user_id, mode, deck, tabletop, numbers, view, opponent, deadline, version)
  select p_id, me.id, m.mode, coalesce(host.deck, 'classic'), coalesce(host.tabletop, 'crimson'), coalesce(host.numbers, 'match'), p_views -> me.seat,
    jsonb_build_object('name', o.name, 'elo', o.elo, 'cardBack', coalesce(o.card_back, 'match'), 'avatar', coalesce(o.avatar, 'helm'), 'flame', o.flame), p_deadline, 1
  from (values (0, m.p0, p_uid), (1, p_uid, m.p0)) as me (seat, id, opp) join public.profiles o on o.id = me.opp
    join public.profiles host on host.id = m.p0;
  return true;
end $$;

create function public.mp_load(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(m) from public.matches m where id = p_id;
$$;

-- Compare-and-set on version, so two simultaneous requests cannot both apply.
create function public.mp_commit(
  p_id uuid, p_version int, p_state jsonb, p_views jsonb, p_deadline timestamptz, p_winner int
) returns boolean
language plpgsql set search_path = '' as $$
declare
  m public.matches;
  e0 int; e1 int; delta int;
begin
  update public.matches
  set state = p_state, version = version + 1, updated_at = now(),
      deadline = case when p_winner is null then p_deadline end,
      status = case when p_winner is null then 'active' else 'finished' end, winner = p_winner
  where id = p_id and version = p_version and status = 'active'
  returning * into m;
  if not found then return false; end if;

  if p_winner is not null and m.mode = 'ranked' then
    -- Lock in a fixed order to avoid deadlocks between matches.
    perform 1 from public.profiles where id in (m.p0, m.p1) order by id for update;
    select elo into e0 from public.profiles where id = m.p0;
    select elo into e1 from public.profiles where id = m.p1;
    delta := round(32 * ((case when p_winner = 0 then 1 else 0 end) - 1 / (1 + power(10::numeric, (e1 - e0) / 400.0))));
    update public.profiles set elo = elo + delta,
      ranked_wins = ranked_wins + (p_winner = 0)::int, ranked_losses = ranked_losses + (p_winner = 1)::int where id = m.p0;
    update public.profiles set elo = elo - delta,
      ranked_wins = ranked_wins + (p_winner = 1)::int, ranked_losses = ranked_losses + (p_winner = 0)::int where id = m.p1;
  end if;

  update public.match_views v
  set view = p_views -> (case when v.user_id = m.p0 then 0 else 1 end), deadline = m.deadline, version = m.version
  where v.match_id = p_id;
  return true;
end $$;

revoke execute on function
  public.mp_create_room(uuid), public.mp_find_room(text), public.mp_queue(uuid), public.mp_cancel(uuid),
  public.mp_start(uuid, uuid, jsonb, jsonb, timestamptz), public.mp_load(uuid),
  public.mp_commit(uuid, int, jsonb, jsonb, timestamptz, int), public.handle_new_user()
from public, anon, authenticated;
grant execute on function
  public.mp_create_room(uuid), public.mp_find_room(text), public.mp_queue(uuid), public.mp_cancel(uuid),
  public.mp_start(uuid, uuid, jsonb, jsonb, timestamptz), public.mp_load(uuid),
  public.mp_commit(uuid, int, jsonb, jsonb, timestamptz, int)
to service_role;
