-- Ten ranks of three steps each, 30 rating points per step. Everyone starts at 1000, the bottom of Wood 3.
-- The same ladder is in _shared/engine/progress.ts, and a test keeps the two in step.

update public.profiles set elo = 1000 where elo < 1000;
alter table public.profiles add constraint profiles_elo_floor check (elo >= 1000);

-- 0 is Wood, 9 is Nightmare.
create function public.rank_at(p_elo int) returns int
language sql immutable set search_path = '' as $$ select least(9, greatest(0, (p_elo - 1000) / 90)) $$;

create function public.rank_prize(p_elo int) returns bigint
language sql immutable set search_path = '' as $$
  select (array[2000, 4000, 7000, 12000, 20000, 30000, 45000, 65000, 100000, 150000])[public.rank_at(p_elo) + 1]::bigint
$$;

-- What a loss costs: nothing in Wood, half in Bronze, everything from Silver up. Nobody drops below 1000.
create function public.rating_after_loss(p_elo int, p_points int) returns int
language sql immutable set search_path = '' as $$
  select greatest(1000, p_elo - case public.rank_at(p_elo) when 0 then 0 when 1 then p_points / 2 else p_points end)
$$;

create or replace function public.roll_season(p_uid uuid) returns void
language plpgsql set search_path = '' as $$
declare
  p public.profiles;
  now_season text := to_char(now() at time zone 'utc', 'YYYY-MM');
begin
  select * into p from public.profiles where id = p_uid for update;
  if p.season = now_season then return; end if;
  if p.ranked_wins + p.ranked_losses > 0 then
    update public.profiles set coins = coins + public.rank_prize(p.elo), elo = 1000 + round((elo - 1000) / 2.0), ranked_wins = 0, ranked_losses = 0,
      last_season = jsonb_build_object('season', p.season, 'elo', p.elo, 'coins', public.rank_prize(p.elo)) where id = p_uid;
  end if;
  update public.profiles set season = now_season where id = p_uid;
end $$;

-- The same as before, with the new ratings.
create or replace function public.mp_commit(
  p_id uuid, p_version int, p_state jsonb, p_views jsonb, p_deadline timestamptz, p_winner int, p_results jsonb default null
) returns boolean
language plpgsql set search_path = '' as $$
declare
  m public.matches;
  e0 int; e1 int; n0 int; n1 int; points int;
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
    -- What the winner gains: 16 against an equal, less against someone weaker.
    points := greatest(1, round(32 * (1 - 1 / (1 + power(10::numeric, (case p_winner when 0 then e1 - e0 else e0 - e1 end) / 400.0)))));
    n0 := case p_winner when 0 then e0 + points else public.rating_after_loss(e0, points) end;
    n1 := case p_winner when 1 then e1 + points else public.rating_after_loss(e1, points) end;
    update public.profiles set elo = n0, ranked_wins = ranked_wins + (p_winner = 0)::int, ranked_losses = ranked_losses + (p_winner = 1)::int where id = m.p0;
    update public.profiles set elo = n1, ranked_wins = ranked_wins + (p_winner = 1)::int, ranked_losses = ranked_losses + (p_winner = 0)::int where id = m.p1;
  end if;

  select * into boost from public.event_boost();
  for seat in 0..1 loop
    uid := case seat when 0 then m.p0 else m.p1 end;
    continue when uid is null;
    r := p_results -> seat;
    won := p_winner = seat;
    got := public.mp_give(uid, case when won then m.bet * 2 + case when m.mode in ('house', 'ranked') then m.bet * boost.coins / 100 else 0 end else 0 end,
      round(coalesce((r ->> 'xp')::int, 0) * boost.xp)::int);
    if m.mode = 'ranked' then got := got || jsonb_build_object('elo', case seat when 0 then n0 - e0 else n1 - e1 end, 'rating', case seat when 0 then n0 else n1 end); end if;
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

do $$
declare f regprocedure;
begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('rank_at', 'rank_prize', 'rating_after_loss', 'roll_season', 'mp_commit') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
