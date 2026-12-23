-- Coins, levels, missions, seasons, friends and tournaments. All of it is decided here and in the match function:
-- the app can look, but every change goes through functions only the server can call.

alter table public.profiles
  add column coins bigint not null default 10000 check (coins >= 0),
  add column xp int not null default 0,
  add column imported boolean not null default false,
  add column streak int not null default 0,
  add column daily_on date,
  add column counters_on date,
  add column counters jsonb not null default '{}',
  add column claimed text[] not null default '{}',
  add column season text not null default to_char(now() at time zone 'utc', 'YYYY-MM'),
  add column last_season jsonb,
  add column tournament uuid,
  add column last_seen timestamptz not null default now(),
  add column friend_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

-- Balances and friend codes are private, so only these columns can be read directly.
revoke select on public.profiles from authenticated;
grant select (id, name, card_back, deck, tabletop, numbers, flame, avatar, elo, ranked_wins, ranked_losses, xp, season) on public.profiles to authenticated;

alter table public.matches drop constraint matches_mode_check;
alter table public.matches
  add constraint matches_mode_check check (mode in ('private', 'ranked', 'house', 'tournament')),
  add column bet bigint not null default 0,
  add column level text,
  add column bot jsonb,
  add column tournament uuid,
  add column spot text,
  add column rematch uuid[] not null default '{}',
  add column next uuid,
  add column invited uuid references public.profiles (id) on delete set null;
create unique index matches_spot on public.matches (tournament, spot) where tournament is not null;
create index matches_invited on public.matches (invited) where status = 'waiting';
alter table public.match_views
  add column bet bigint not null default 0,
  add column rematch boolean not null default false,
  add column emote jsonb,
  add column result jsonb;

-- History is now written by the server when a match ends.
revoke insert on public.match_history from authenticated;
drop policy "add own history" on public.match_history;
alter table public.match_history drop constraint match_history_mode_check;
alter table public.match_history add constraint match_history_mode_check check (mode in ('ai', 'private', 'ranked', 'tournament'));

create table public.friends (
  a uuid not null references public.profiles (id) on delete cascade, -- who asked
  b uuid not null references public.profiles (id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a <> b)
);
create index friends_b on public.friends (b);

create table public.tournaments (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'filling' check (status in ('filling', 'playing', 'done')),
  entry bigint not null,
  seats jsonb not null default '[]',
  bracket jsonb,
  version int not null default 0,
  created_at timestamptz not null default now()
);
create index tournaments_filling on public.tournaments (created_at) where status = 'filling';
alter table public.friends enable row level security; -- no policies: server only
alter table public.tournaments enable row level security;
revoke all on public.friends, public.tournaments from anon, authenticated;
grant all on public.friends, public.tournaments to service_role;

-- ---- Money and experience ---------------------------------------------------

-- The same formula as levelAt() in engine/progress.ts.
create function public.level_at(p_xp int) returns int
language sql immutable set search_path = '' as $$ select 1 + floor((sqrt(5625 + 100 * p_xp::float8) - 75) / 50)::int $$;

-- Takes the same amount from everyone listed, or from nobody if one of them is short.
create function public.mp_charge(p_uids uuid[], p_bet bigint) returns boolean
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.profiles where id = any (p_uids) order by id for update;
  if exists (select 1 from public.profiles where id = any (p_uids) and coins < p_bet) then return false; end if;
  update public.profiles set coins = coins - p_bet where id = any (p_uids);
  return true;
end $$;

-- Adds coins and experience. Every new level pays 500 coins times the level.
create function public.mp_give(p_uid uuid, p_coins bigint, p_xp int) returns jsonb
language plpgsql set search_path = '' as $$
declare
  before int; after int; bonus bigint;
begin
  select public.level_at(xp), public.level_at(xp + p_xp) into before, after from public.profiles where id = p_uid for update;
  select coalesce(sum(500 * n), 0) into bonus from generate_series(before + 1, after) n;
  update public.profiles set coins = coins + p_coins + bonus, xp = xp + p_xp where id = p_uid;
  return jsonb_build_object('xp', p_xp, 'coins', p_coins, 'level', after, 'levelUp', after > before, 'bonus', bonus);
end $$;

-- Starts a new season for this player if the month has changed: pays the reward and moves the rating halfway back to 1000.
create function public.roll_season(p_uid uuid) returns void
language plpgsql set search_path = '' as $$
declare
  p public.profiles;
  now_season text := to_char(now() at time zone 'utc', 'YYYY-MM');
  prize bigint;
begin
  select * into p from public.profiles where id = p_uid for update;
  if p.season = now_season then return; end if;
  if p.ranked_wins + p.ranked_losses > 0 then
    prize := case when p.elo >= 1400 then 50000 when p.elo >= 1250 then 25000 when p.elo >= 1150 then 10000 when p.elo >= 1050 then 5000 else 2000 end;
    update public.profiles set coins = coins + prize, elo = 1000 + round((elo - 1000) / 2.0), ranked_wins = 0, ranked_losses = 0,
      last_season = jsonb_build_object('season', p.season, 'elo', p.elo, 'coins', prize) where id = p_uid;
  end if;
  update public.profiles set season = now_season where id = p_uid;
end $$;

-- Everything the menu shows about this player. Also hands out the top-up when they can't afford any match.
create function public.mp_sync(p_uid uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  p public.profiles;
  day date := (now() at time zone 'utc')::date;
begin
  perform public.roll_season(p_uid);
  update public.profiles set last_seen = now(),
    counters = case when counters_on = day then counters else '{}' end,
    claimed = case when counters_on = day then claimed else '{}' end,
    counters_on = day,
    coins = case when coins < 500 and not exists (select 1 from public.matches where status = 'active' and p_uid in (p0, p1)) then 2000 else coins end
  where id = p_uid returning * into p;
  return jsonb_build_object(
    'coins', p.coins, 'xp', p.xp, 'elo', p.elo, 'wins', p.ranked_wins, 'losses', p.ranked_losses, 'season', p.season, 'lastSeason', p.last_season,
    'friendCode', p.friend_code, 'imported', p.imported, 'tournament', p.tournament,
    'streak', case when p.daily_on >= day - 1 then p.streak else 0 end, 'dailyReady', p.daily_on is distinct from day,
    'counters', p.counters, 'claimed', to_jsonb(p.claimed), 'social', public.mp_social(p_uid));
end $$;

-- Coins earned before balances lived on the server. Once per account, and capped because the device could claim anything.
create function public.mp_import(p_uid uuid, p_coins bigint) returns void
language sql set search_path = '' as $$
  update public.profiles set coins = greatest(coins, least(p_coins, 100000)), imported = true where id = p_uid and not imported;
$$;

create function public.mp_daily(p_uid uuid, p_rewards int[]) returns jsonb
language plpgsql set search_path = '' as $$
declare
  p public.profiles;
  day date := (now() at time zone 'utc')::date;
  n int;
begin
  select * into p from public.profiles where id = p_uid for update;
  if p.daily_on = day then return null; end if;
  n := case when p.daily_on = day - 1 then p.streak + 1 else 1 end;
  update public.profiles set streak = n, daily_on = day where id = p_uid;
  return public.mp_give(p_uid, p_rewards[(n - 1) % array_length(p_rewards, 1) + 1], 0);
end $$;

create function public.mp_claim(p_uid uuid, p_mission text, p_counter text, p_goal int, p_coins bigint, p_xp int) returns jsonb
language plpgsql set search_path = '' as $$
begin
  update public.profiles set claimed = claimed || p_mission
  where id = p_uid and counters_on = (now() at time zone 'utc')::date and not p_mission = any (claimed) and coalesce((counters ->> p_counter)::int, 0) >= p_goal;
  if not found then return null; end if;
  return public.mp_give(p_uid, p_coins, p_xp);
end $$;

-- ---- Matches ----------------------------------------------------------------

create function public.mp_views(m public.matches, p_views jsonb) returns void
language sql set search_path = '' as $$
  insert into public.match_views (match_id, user_id, mode, venue, bet, deck, tabletop, numbers, view, opponent, deadline, version)
  select m.id, me.id, m.mode, m.venue, m.bet, coalesce(host.deck, 'classic'),
    case when m.mode in ('private', 'ranked') then m.venue else coalesce(host.tabletop, 'crimson') end,
    coalesce(host.numbers, 'match'), p_views -> me.seat,
    coalesce(m.bot, jsonb_build_object('name', o.name, 'elo', o.elo, 'cardBack', coalesce(o.card_back, 'match'), 'avatar', coalesce(o.avatar, 'helm'), 'flame', o.flame)),
    m.deadline, m.version
  from (values (0, m.p0, m.p1), (1, m.p1, m.p0)) as me (seat, id, opp)
    join public.profiles host on host.id = m.p0
    left join public.profiles o on o.id = me.opp
  where me.id is not null;
$$;

-- Opens a match that starts at once: against the House, in a tournament, or a rematch. Null if someone can't pay.
create function public.mp_open(p_match jsonb, p_state jsonb, p_views jsonb, p_deadline timestamptz) returns uuid
language plpgsql set search_path = '' as $$
declare
  m public.matches := jsonb_populate_record(null::public.matches, p_match);
begin
  if m.bet > 0 and not public.mp_charge(array_remove(array[m.p0, m.p1], null), m.bet) then return null; end if;
  insert into public.matches (mode, status, p0, p1, venue, bet, level, bot, tournament, spot, state, version, deadline)
  values (m.mode, 'active', m.p0, m.p1, coalesce(m.venue, 'crimson'), coalesce(m.bet, 0), m.level, m.bot, m.tournament, m.spot, p_state, 1, p_deadline)
  on conflict do nothing returning * into m;
  if m.id is null then return null; end if;
  perform public.mp_views(m, p_views);
  return m.id;
end $$;

drop function public.mp_start(uuid, uuid, jsonb, jsonb, timestamptz);
create function public.mp_start(p_id uuid, p_uid uuid, p_state jsonb, p_views jsonb, p_deadline timestamptz, p_bet bigint) returns text
language plpgsql set search_path = '' as $$
declare
  m public.matches;
begin
  perform pg_advisory_xact_lock(7311);
  select * into m from public.matches where id = p_id for update;
  if m.id is null or m.status <> 'waiting' or m.p0 = p_uid then return 'gone'; end if;
  if m.mode = 'ranked' and exists (
    select 1 from public.matches where mode = 'ranked' and status = 'active' and (p_uid in (p0, p1) or m.p0 in (p0, p1))
  ) then return 'gone'; end if;
  if (select coins from public.profiles where id = m.p0) < p_bet then
    update public.matches set status = 'cancelled' where id = p_id;
    return 'host short';
  end if;
  if not public.mp_charge(array[m.p0, p_uid], p_bet) then return 'short'; end if;
  update public.matches set status = 'cancelled' where p0 = p_uid and status = 'waiting';
  update public.matches
  set status = 'active', p1 = p_uid, state = p_state, version = 1, deadline = p_deadline, bet = p_bet, updated_at = now()
  where id = p_id returning * into m;
  perform public.mp_views(m, p_views);
  return 'ok';
end $$;

create function public.mp_active(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(id), '[]') from public.matches where status = 'active' and p_uid in (p0, p1);
$$;

drop function public.mp_commit(uuid, int, jsonb, jsonb, timestamptz, int);
-- Compare-and-set on version, so two simultaneous requests cannot both apply. `p_results` has one entry per seat when the match is over.
create function public.mp_commit(
  p_id uuid, p_version int, p_state jsonb, p_views jsonb, p_deadline timestamptz, p_winner int, p_results jsonb default null
) returns boolean
language plpgsql set search_path = '' as $$
declare
  m public.matches;
  e0 int; e1 int; delta int;
  seat int; uid uuid; r jsonb; got jsonb; won boolean;
  day date := (now() at time zone 'utc')::date;
begin
  update public.matches
  set state = p_state, version = version + 1, updated_at = now(),
      deadline = case when p_winner is null then p_deadline end,
      status = case when p_winner is null then 'active' else 'finished' end, winner = p_winner
  where id = p_id and version = p_version and status = 'active'
  returning * into m;
  if not found then return false; end if;

  update public.match_views v
  set view = p_views -> (case when v.user_id = m.p0 then 0 else 1 end), deadline = m.deadline, version = m.version
  where v.match_id = p_id and p_winner is null;
  if p_winner is null then return true; end if;

  -- Lock in a fixed order to avoid deadlocks between matches.
  perform 1 from public.profiles where id in (m.p0, m.p1) order by id for update;
  if m.mode = 'ranked' then
    perform public.roll_season(id) from public.profiles where id in (m.p0, m.p1);
    select elo into e0 from public.profiles where id = m.p0;
    select elo into e1 from public.profiles where id = m.p1;
    delta := round(32 * ((case when p_winner = 0 then 1 else 0 end) - 1 / (1 + power(10::numeric, (e1 - e0) / 400.0))));
    update public.profiles set elo = elo + delta,
      ranked_wins = ranked_wins + (p_winner = 0)::int, ranked_losses = ranked_losses + (p_winner = 1)::int where id = m.p0;
    update public.profiles set elo = elo - delta,
      ranked_wins = ranked_wins + (p_winner = 1)::int, ranked_losses = ranked_losses + (p_winner = 0)::int where id = m.p1;
  end if;

  for seat in 0..1 loop
    uid := case seat when 0 then m.p0 else m.p1 end;
    continue when uid is null;
    r := p_results -> seat;
    won := p_winner = seat;
    got := public.mp_give(uid, case when won then m.bet * 2 else 0 end, coalesce((r ->> 'xp')::int, 0));
    if m.mode = 'ranked' then got := got || jsonb_build_object('elo', case seat when 0 then delta else -delta end); end if;
    update public.profiles set
      counters = (select coalesce(jsonb_object_agg(k, coalesce((case when counters_on = day then counters end ->> k)::int, 0) + coalesce((r -> 'counters' ->> k)::int, 0)), '{}')
        from (select jsonb_object_keys(counters) k union select jsonb_object_keys(coalesce(r -> 'counters', '{}'))) keys),
      claimed = case when counters_on = day then claimed else '{}' end,
      counters_on = day
    where id = uid;
    insert into public.match_history (user_id, id, mode, opponent, won, my_score, their_score, midpoints, played_at)
    values (uid, m.id, case m.mode when 'house' then 'ai' else m.mode end,
      left(coalesce(m.bot ->> 'name', (select name from public.profiles where id = case seat when 0 then m.p1 else m.p0 end), 'Player'), 40),
      won, coalesce((r ->> 'mine')::int, 0), coalesce((r ->> 'theirs')::int, 0), coalesce((r ->> 'midpoints')::int, 0), now())
    on conflict do nothing;
    update public.match_views set view = p_views -> seat, deadline = null, version = m.version, result = got where match_id = p_id and user_id = uid;
  end loop;
  return true;
end $$;

-- Marks that a player wants to go again. Returns the match both should go to once both do.
create function public.mp_rematch(p_id uuid, p_uid uuid, p_state jsonb, p_views jsonb, p_deadline timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare
  m public.matches; fresh uuid;
begin
  select * into m from public.matches where id = p_id for update;
  if m.id is null or m.status <> 'finished' or m.mode <> 'private' or p_uid not in (m.p0, m.p1) then return jsonb_build_object('gone', true); end if;
  if m.next is not null then return jsonb_build_object('matchId', m.next); end if;
  if m.updated_at < now() - interval '3 minutes' then return jsonb_build_object('gone', true); end if;
  if not p_uid = any (m.rematch) then
    update public.matches set rematch = rematch || p_uid where id = p_id returning * into m;
    update public.match_views set rematch = true where match_id = p_id and user_id <> p_uid;
  end if;
  if cardinality(m.rematch) < 2 then return '{}'; end if;
  fresh := public.mp_open(jsonb_build_object('mode', 'private', 'p0', m.p0, 'p1', m.p1, 'venue', m.venue, 'bet', m.bet), p_state, p_views, p_deadline);
  if fresh is null then return jsonb_build_object('short', true); end if;
  update public.matches set next = fresh where id = p_id;
  return jsonb_build_object('matchId', fresh);
end $$;

-- One emote every two seconds at most.
create function public.mp_emote(p_id uuid, p_uid uuid, p_emote int) returns void
language sql set search_path = '' as $$
  update public.match_views set emote = jsonb_build_object('id', p_emote, 'at', now())
  where match_id = p_id and user_id <> p_uid and exists (select 1 from public.match_views where match_id = p_id and user_id = p_uid)
    and coalesce((emote ->> 'at')::timestamptz, 'epoch') < now() - interval '2 seconds';
$$;

-- ---- Friends ----------------------------------------------------------------

create function public.mp_social(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'avatar', coalesce(o.avatar, 'helm'), 'elo', o.elo, 'xp', o.xp,
        'online', o.last_seen > now() - interval '40 seconds', 'state', case when f.accepted then 'friend' when f.a = p_uid then 'asked' else 'asks' end)
        order by f.accepted, o.last_seen desc)
      from public.friends f join public.profiles o on o.id = case when f.a = p_uid then f.b else f.a end where p_uid in (f.a, f.b)), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'venue', m.venue, 'from', o.name))
      from public.matches m join public.profiles o on o.id = m.p0
      where m.invited = p_uid and m.status = 'waiting' and m.created_at > now() - interval '5 minutes'), '[]'));
$$;

-- By friend code, or the opponent of a match. Asking someone who already asked you makes you friends.
create function public.mp_befriend(p_uid uuid, p_code text, p_match uuid) returns text
language plpgsql set search_path = '' as $$
declare
  o public.profiles;
begin
  if p_match is not null then
    select t.* into o from public.matches m join public.profiles t on t.id = case when m.p0 = p_uid then m.p1 else m.p0 end where m.id = p_match and p_uid in (m.p0, m.p1);
  else select * into o from public.profiles where friend_code = upper(btrim(p_code)); end if;
  if o.id is null or o.id = p_uid then return null; end if;
  if (select count(*) from public.friends where p_uid in (a, b)) >= 100 then return null; end if;
  update public.friends set accepted = true where a = o.id and b = p_uid;
  if not found then insert into public.friends (a, b) values (p_uid, o.id) on conflict do nothing; end if;
  return o.name;
end $$;

create function public.mp_answer(p_uid uuid, p_other uuid, p_yes boolean) returns void
language plpgsql set search_path = '' as $$
begin
  if p_yes then update public.friends set accepted = true where a = p_other and b = p_uid;
  else delete from public.friends where (a = p_other and b = p_uid) or (a = p_uid and b = p_other); end if;
end $$;

create function public.mp_invite(p_id uuid, p_uid uuid, p_friend uuid) returns void
language sql set search_path = '' as $$
  update public.matches set invited = p_friend where id = p_id and p0 = p_uid
    and exists (select 1 from public.friends where accepted and ((a = p_uid and b = p_friend) or (a = p_friend and b = p_uid)));
$$;

-- ---- Tournaments ------------------------------------------------------------

create function public.mp_tour_join(p_uid uuid, p_entry bigint, p_seats int, p_seconds int) returns uuid
language plpgsql set search_path = '' as $$
declare
  t public.tournaments; me public.profiles;
begin
  perform pg_advisory_xact_lock(7312);
  delete from public.tournaments where created_at < now() - interval '1 day';
  select * into me from public.profiles where id = p_uid;
  select * into t from public.tournaments where id = me.tournament and status <> 'done';
  if t.id is not null then return t.id; end if;
  if not public.mp_charge(array[p_uid], p_entry) then return null; end if;
  select * into t from public.tournaments where status = 'filling' and entry = p_entry and jsonb_array_length(seats) < p_seats
    and created_at > now() - make_interval(secs => p_seconds - 2) order by created_at limit 1 for update;
  if t.id is null then insert into public.tournaments (entry) values (p_entry) returning * into t; end if;
  update public.tournaments set version = version + 1,
    seats = seats || jsonb_build_object('id', me.id, 'name', me.name, 'avatar', coalesce(me.avatar, 'helm')) where id = t.id;
  update public.profiles set tournament = t.id where id = p_uid;
  return t.id;
end $$;

-- Out while it is still filling, with the entry back. Once it has begun, leaving is losing.
create function public.mp_tour_leave(p_uid uuid) returns void
language plpgsql set search_path = '' as $$
declare
  t public.tournaments;
begin
  perform pg_advisory_xact_lock(7312);
  select x.* into t from public.tournaments x join public.profiles p on p.tournament = x.id where p.id = p_uid for update of x;
  if t.status = 'filling' then
    update public.tournaments set version = version + 1,
      seats = (select coalesce(jsonb_agg(s), '[]') from jsonb_array_elements(seats) s where s ->> 'id' <> p_uid::text) where id = t.id;
    update public.profiles set coins = coins + t.entry where id = p_uid;
  end if;
  update public.profiles set tournament = null where id = p_uid;
end $$;

-- The seat of a player who deleted their account goes to a bot.
create function public.mp_tour_load(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(t) || jsonb_build_object('age', extract(epoch from now() - t.created_at),
    'seats', (select coalesce(jsonb_agg(case when s ->> 'id' is null or exists (select 1 from public.profiles where id = (s ->> 'id')::uuid) then s
      else jsonb_build_object('id', null, 'name', 'Empty seat', 'avatar', 'helm') end order by n), '[]') from jsonb_array_elements(t.seats) with ordinality x (s, n)),
    'matches',
    coalesce((select jsonb_object_agg(m.spot, jsonb_build_object('id', m.id, 'status', m.status, 'winner', m.winner, 'p0', m.p0, 'p1', m.p1)) from public.matches m where m.tournament = t.id), '{}'))
  from public.tournaments t where id = p_id;
$$;

create function public.mp_tour_save(p_id uuid, p_version int, p_status text, p_seats jsonb, p_bracket jsonb, p_prizes jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.tournaments set version = version + 1, status = p_status, seats = p_seats, bracket = p_bracket where id = p_id and version = p_version and status <> 'done';
  if not found then return false; end if;
  perform public.mp_give((x ->> 'id')::uuid, (x ->> 'coins')::bigint, 0) from jsonb_array_elements(p_prizes) x;
  return true;
end $$;

-- Only the match function may call any of these.
do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'mp\_%' or proname in ('roll_season', 'level_at')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
