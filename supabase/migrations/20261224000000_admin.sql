-- Visits, events and everything behind the admin page. Admin functions start with ad_ and only the admin function can call them.

create table public.admins (user_id uuid primary key references public.profiles (id) on delete cascade);

-- One row each time the game is opened. The id lives in memory only, so nothing is stored on the visitor's device,
-- and visitors who never play for coins stay anonymous.
create table public.visits (
  id uuid primary key,
  user_id uuid references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  seconds int not null default 0, -- while the game was on screen
  platform text not null check (platform in ('web', 'ios', 'android')),
  device text not null check (device in ('phone', 'tablet', 'desktop')),
  language text not null check (char_length(language) <= 5),
  version text not null check (char_length(version) <= 12)
);
create index visits_started on public.visits (started_at);
create index visits_last on public.visits (last_at);
create index visits_user on public.visits (user_id, started_at);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 60),
  message text not null default '' check (char_length(message) <= 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  xp numeric not null default 1 check (xp between 1 and 5),        -- experience is multiplied by this
  coins int not null default 0 check (coins between 0 and 200),    -- extra percent on House and ranked wins
  cup numeric not null default 1 check (cup between 1 and 10),     -- tournament prizes are multiplied by this
  gift bigint not null default 0 check (gift between 0 and 1000000), -- coins, once per player
  created_at timestamptz not null default now()
);
create index events_ends on public.events (ends_at);
create table public.event_gifts (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (event_id, user_id)
);
create index event_gifts_user on public.event_gifts (user_id);

create table public.admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin uuid references public.profiles (id) on delete set null,
  action text not null,
  target text not null default ''
);
alter table public.profiles add column banned_at timestamptz;
alter table public.reports add column handled_at timestamptz;
create index matches_finished on public.matches (updated_at) where status = 'finished';

alter table public.admins enable row level security;
alter table public.visits enable row level security;
alter table public.events enable row level security;
alter table public.event_gifts enable row level security;
alter table public.admin_log enable row level security;
revoke all on public.admins, public.visits, public.events, public.event_gifts, public.admin_log from anon, authenticated;
grant all on public.admins, public.visits, public.events, public.event_gifts, public.admin_log to service_role;

-- Called every 30 seconds while the game is open. Time only counts if the game was on screen since the last call.
create function public.track_visit(p_id uuid, p_visible boolean, p_platform text, p_device text, p_language text, p_version text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.visits set last_at = now(), user_id = coalesce(user_id, auth.uid()),
    seconds = seconds + case when p_visible then least(45, extract(epoch from now() - last_at))::int else 0 end
  where id = p_id and (user_id is null or user_id = auth.uid());
  if found or exists (select 1 from public.visits where id = p_id) then return; end if;
  -- Anyone can call this, so a flood of made-up visits is cut off.
  if (select count(*) from public.visits where started_at > now() - interval '1 minute') >= 300 then return; end if;
  insert into public.visits (id, user_id, platform, device, language, version)
  values (p_id, auth.uid(), p_platform, p_device, left(lower(p_language), 2), left(p_version, 12)) on conflict do nothing;
end $$;
revoke execute on function public.track_visit(uuid, boolean, text, text, text, text) from public;
grant execute on function public.track_visit(uuid, boolean, text, text, text, text) to anon, authenticated, service_role;

-- ---- Events -----------------------------------------------------------------

-- The strongest of each bonus running right now.
create function public.event_boost() returns table (xp numeric, coins int, cup numeric)
language sql stable set search_path = '' as $$
  select coalesce(max(e.xp), 1), coalesce(max(e.coins), 0), coalesce(max(e.cup), 1) from public.events e where now() between e.starts_at and e.ends_at;
$$;

create function public.mp_events(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'message', e.message, 'starts', e.starts_at, 'ends', e.ends_at,
    'live', e.starts_at <= now(), 'xp', e.xp, 'coins', e.coins, 'cup', e.cup, 'gift', e.gift,
    'collected', exists (select 1 from public.event_gifts g where g.event_id = e.id and g.user_id = p_uid)) order by e.starts_at), '[]')
  from public.events e where e.ends_at > now() and e.starts_at < now() + interval '3 days';
$$;

create function public.mp_gift(p_uid uuid, p_event uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare
  amount bigint;
begin
  select gift into amount from public.events where id = p_event and gift > 0 and now() between starts_at and ends_at;
  if amount is null then return null; end if;
  insert into public.event_gifts values (p_event, p_uid) on conflict do nothing;
  if not found then return null; end if;
  return public.mp_give(p_uid, amount, 0);
end $$;

create function public.mp_banned(p_uid uuid) returns boolean
language sql stable set search_path = '' as $$ select exists (select 1 from public.profiles where id = p_uid and banned_at is not null) $$;

-- The same as before, with events and blocked players.
create or replace function public.mp_sync(p_uid uuid) returns jsonb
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
    'banned', p.banned_at is not null, 'events', public.mp_events(p_uid), 'counters', p.counters, 'claimed', to_jsonb(p.claimed), 'social', public.mp_social(p_uid));
end $$;

create or replace function public.mp_commit(
  p_id uuid, p_version int, p_state jsonb, p_views jsonb, p_deadline timestamptz, p_winner int, p_results jsonb default null
) returns boolean
language plpgsql set search_path = '' as $$
declare
  m public.matches;
  e0 int; e1 int; delta int;
  seat int; uid uuid; r jsonb; got jsonb; won boolean;
  boost record;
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

  select * into boost from public.event_boost();
  for seat in 0..1 loop
    uid := case seat when 0 then m.p0 else m.p1 end;
    continue when uid is null;
    r := p_results -> seat;
    won := p_winner = seat;
    got := public.mp_give(uid, case when won then m.bet * 2 + case when m.mode in ('house', 'ranked') then m.bet * boost.coins / 100 else 0 end else 0 end,
      round(coalesce((r ->> 'xp')::int, 0) * boost.xp)::int);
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

create or replace function public.mp_tour_save(p_id uuid, p_version int, p_status text, p_seats jsonb, p_bracket jsonb, p_prizes jsonb) returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.tournaments set version = version + 1, status = p_status, seats = p_seats, bracket = p_bracket where id = p_id and version = p_version and status <> 'done';
  if not found then return false; end if;
  perform public.mp_give((x ->> 'id')::uuid, ((x ->> 'coins')::bigint * (select cup from public.event_boost()))::bigint, 0) from jsonb_array_elements(p_prizes) x;
  return true;
end $$;

-- ---- Admin ------------------------------------------------------------------

create function public.ad_is_admin(p_uid uuid) returns boolean
language sql stable set search_path = '' as $$ select exists (select 1 from public.admins where user_id = p_uid) $$;

create function public.ad_note(p_admin uuid, p_action text, p_target text) returns void
language sql set search_path = '' as $$ insert into public.admin_log (admin, action, target) values (p_admin, p_action, p_target) $$;

-- Totals for the last p_days days (today included) and for the same number of days before that, plus one row per day. Days are UTC.
create function public.ad_overview(p_days int) returns jsonb
language sql stable set search_path = '' as $$
  with bounds as (select (now() at time zone 'utc')::date as today, ((now() at time zone 'utc')::date - p_days + 1)::timestamp at time zone 'utc' as a,
      ((now() at time zone 'utc')::date - 2 * p_days + 1)::timestamp at time zone 'utc' as b),
  v as (select x.*, x.started_at >= a as fresh, (x.started_at at time zone 'utc')::date as day from public.visits x, bounds where x.started_at >= b),
  m as (select x.*, x.updated_at >= a as fresh, (x.updated_at at time zone 'utc')::date as day from public.matches x, bounds where x.status = 'finished' and x.updated_at >= b),
  p as (select x.*, x.created_at >= a as fresh, (x.created_at at time zone 'utc')::date as day from public.profiles x, bounds where x.created_at >= b),
  totals as (select f.fresh, jsonb_build_object(
      'visits', (select count(*) from v where v.fresh = f.fresh), 'active', (select count(distinct user_id) from v where v.fresh = f.fresh),
      'seconds', (select coalesce(sum(seconds), 0) from v where v.fresh = f.fresh), 'new', (select count(*) from p where p.fresh = f.fresh),
      'matches', (select count(*) from m where m.fresh = f.fresh)) as t from (values (true), (false)) f (fresh))
  select jsonb_build_object(
    'now', (select count(*) from public.visits where last_at > now() - interval '75 seconds'),
    'playing', (select count(*) from public.matches where status = 'active' and updated_at > now() - interval '3 minutes'),
    'players', (select count(*) from public.profiles), 'coins', (select coalesce(sum(coins), 0) from public.profiles),
    'reports', (select count(*) from public.reports where handled_at is null),
    'current', (select t from totals where fresh), 'previous', (select t from totals where not fresh),
    -- Of the players who joined in this period and could have come back by now, how many did on a later day.
    'joined', (select count(*) from p, bounds where p.fresh and p.day < today),
    'returned', (select count(*) from p, bounds where p.fresh and p.day < today and exists (select 1 from public.visits x where x.user_id = p.id and (x.started_at at time zone 'utc')::date > p.day)),
    'days', (select jsonb_agg(jsonb_build_object('day', d::date,
        'visits', (select count(*) from v where day = d::date), 'active', (select count(distinct user_id) from v where day = d::date),
        'seconds', (select coalesce(sum(seconds), 0) from v where day = d::date), 'new', (select count(*) from p where day = d::date),
        'house', (select count(*) from m where day = d::date and mode = 'house'), 'private', (select count(*) from m where day = d::date and mode = 'private'),
        'ranked', (select count(*) from m where day = d::date and mode = 'ranked'), 'tournament', (select count(*) from m where day = d::date and mode = 'tournament')) order by d)
      from bounds, generate_series(today - p_days + 1, today, interval '1 day') d),
    'hours', (select jsonb_agg((select count(*) from v where v.fresh and extract(hour from started_at at time zone 'utc') = h) order by h) from generate_series(0, 23) h),
    'platforms', (select coalesce(jsonb_object_agg(platform, n), '{}') from (select platform, count(*) n from v where fresh group by 1) x),
    'devices', (select coalesce(jsonb_object_agg(device, n), '{}') from (select device, count(*) n from v where fresh group by 1) x),
    'languages', (select coalesce(jsonb_object_agg(language, n), '{}') from (select language, count(*) n from v where fresh group by 1 order by 2 desc limit 8) x));
$$;

-- Reads auth.users for email addresses, which is why these two run with their owner's rights.
create function public.ad_players(p_search text, p_sort text, p_offset int) returns jsonb
language sql stable security definer set search_path = '' as $$
  with list as (
    select p.id, p.name, u.email, u.is_anonymous as guest, coalesce(p.avatar, 'helm') as avatar, p.coins, p.xp, p.elo, p.created_at, p.last_seen, p.banned_at is not null as banned,
      (select count(*) from public.visits v where v.user_id = p.id) as visits,
      (select coalesce(sum(v.seconds), 0) from public.visits v where v.user_id = p.id) as seconds,
      (select count(*) from public.match_history h where h.user_id = p.id) as matches,
      (select count(*) from public.match_history h where h.user_id = p.id and h.won) as wins
    from public.profiles p join auth.users u on u.id = p.id
    where p_search = '' or strpos(lower(p.name), lower(p_search)) > 0 or strpos(lower(coalesce(u.email, '')), lower(p_search)) > 0 or p.friend_code = upper(p_search))
  select jsonb_build_object('total', (select count(*) from list), 'rows', coalesce((select jsonb_agg(to_jsonb(x)) from (
    select * from list order by case p_sort when 'time' then seconds when 'coins' then coins when 'matches' then matches when 'level' then xp when 'rating' then elo
      when 'new' then extract(epoch from created_at) else extract(epoch from last_seen) end desc, id limit 50 offset p_offset) x), '[]'));
$$;

create function public.ad_player(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email, 'guest', u.is_anonymous, 'avatar', coalesce(p.avatar, 'helm'), 'coins', p.coins, 'xp', p.xp, 'elo', p.elo,
    'rankedWins', p.ranked_wins, 'rankedLosses', p.ranked_losses, 'streak', p.streak, 'friendCode', p.friend_code, 'created', p.created_at, 'seen', p.last_seen, 'banned', p.banned_at,
    'friends', (select count(*) from public.friends where accepted and p.id in (a, b)),
    'reports', (select count(*) from public.reports where reported = p.id),
    'seconds', (select coalesce(sum(seconds), 0) from public.visits where user_id = p.id),
    'visitCount', (select count(*) from public.visits where user_id = p.id),
    'matchSeconds', (select coalesce(sum(least(3600, extract(epoch from updated_at - created_at))), 0)::int from public.matches where status = 'finished' and p.id in (p0, p1)),
    'modes', (select coalesce(jsonb_object_agg(mode, jsonb_build_object('played', n, 'won', w)), '{}') from (select mode, count(*) n, count(*) filter (where won) w from public.match_history where user_id = p.id group by 1) x),
    'days', (select jsonb_agg(jsonb_build_object('day', d::date, 'seconds', (select coalesce(sum(seconds), 0) from public.visits where user_id = p.id and (started_at at time zone 'utc')::date = d::date)) order by d)
      from generate_series((now() at time zone 'utc')::date - 29, (now() at time zone 'utc')::date, interval '1 day') d),
    'visits', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select started_at, seconds, platform, device, language, version from public.visits where user_id = p.id order by started_at desc limit 50) x),
    'matches', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select h.id, h.mode, h.opponent, h.won, h.my_score, h.their_score, h.midpoints, h.played_at, m.bet,
        extract(epoch from m.updated_at - m.created_at)::int as seconds from public.match_history h left join public.matches m on m.id = h.id where h.user_id = p.id order by h.played_at desc limit 50) x))
  from public.profiles p join auth.users u on u.id = p.id where p.id = p_id;
$$;

create function public.ad_matches(p_mode text, p_offset int) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (
    select m.id, m.mode, m.status, m.bet, m.venue, m.level, m.winner, m.created_at, m.p0, m.p1, a.name as name0, coalesce(b.name, m.bot ->> 'name') as name1,
      (m.state -> 'scores' ->> 0)::int as score0, (m.state -> 'scores' ->> 1)::int as score1, (m.state ->> 'seq')::int as moves,
      m.status = 'finished' and m.state -> 'last' = 'null'::jsonb as abandoned, extract(epoch from m.updated_at - m.created_at)::int as seconds
    from public.matches m join public.profiles a on a.id = m.p0 left join public.profiles b on b.id = m.p1
    where m.status in ('active', 'finished') and (p_mode = '' or m.mode = p_mode) order by m.created_at desc limit 50 offset p_offset) x;
$$;

create function public.ad_events() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select e.*, (select count(*) from public.event_gifts where event_id = e.id) as collected from public.events e order by starts_at desc limit 100) x;
$$;

create function public.ad_save_event(p_admin uuid, p_event jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  e public.events := jsonb_populate_record(null::public.events, p_event);
begin
  insert into public.events (id, title, message, starts_at, ends_at, xp, coins, cup, gift)
  values (coalesce(e.id, gen_random_uuid()), btrim(e.title), btrim(coalesce(e.message, '')), e.starts_at, e.ends_at, e.xp, e.coins, e.cup, e.gift)
  on conflict (id) do update set title = excluded.title, message = excluded.message, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
    xp = excluded.xp, coins = excluded.coins, cup = excluded.cup, gift = excluded.gift
  returning * into e;
  perform public.ad_note(p_admin, 'Saved event', e.title);
  return e.id;
end $$;

create function public.ad_delete_event(p_admin uuid, p_id uuid) returns void
language sql set search_path = '' as $$
  select public.ad_note(p_admin, 'Deleted event', title) from public.events where id = p_id;
  delete from public.events where id = p_id;
$$;

create function public.ad_change(p_admin uuid, p_id uuid, p_coins bigint, p_name text, p_banned boolean) returns void
language plpgsql set search_path = '' as $$
declare
  p public.profiles;
begin
  select * into p from public.profiles where id = p_id for update;
  if p.id is null then return; end if;
  if p_coins is not null then
    update public.profiles set coins = greatest(0, coins + p_coins) where id = p_id;
    perform public.ad_note(p_admin, case when p_coins < 0 then 'Took ' else 'Gave ' end || to_char(abs(p_coins), 'FM999,999,999,999') || ' coins', p.name);
  end if;
  if p_name is not null then
    update public.profiles set name = left(p_name, 20) where id = p_id;
    perform public.ad_note(p_admin, 'Renamed to ' || left(p_name, 20), p.name);
  end if;
  if p_banned is not null then
    update public.profiles set banned_at = case when p_banned then now() end where id = p_id;
    perform public.ad_note(p_admin, case when p_banned then 'Blocked' else 'Unblocked' end, p.name);
  end if;
end $$;

create function public.ad_reports() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select r.reported as id, r.name as reported_name, p.name, count(*) as reports, max(r.created_at) as last, bool_and(r.handled_at is not null) as handled
    from public.reports r join public.profiles p on p.id = r.reported group by 1, 2, 3 order by handled, last desc limit 100) x;
$$;
create function public.ad_handle_report(p_admin uuid, p_id uuid) returns void
language sql set search_path = '' as $$
  update public.reports set handled_at = now() where reported = p_id and handled_at is null;
  select public.ad_note(p_admin, 'Closed reports', name) from public.profiles where id = p_id;
$$;

create function public.ad_log() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select l.id, l.at, l.action, l.target, p.name as admin from public.admin_log l left join public.profiles p on p.id = l.admin order by l.id desc limit 200) x;
$$;

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'mp\_%' or proname like 'ad\_%' or proname = 'event_boost') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
