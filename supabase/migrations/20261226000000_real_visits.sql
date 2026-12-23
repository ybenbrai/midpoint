-- The dashboard leaves out visits of 0 seconds: pages opened and closed at once, mostly by bots. They stay in the table.
create or replace function public.ad_overview(p_days int) returns jsonb
language sql stable set search_path = '' as $$
  with bounds as (select (now() at time zone 'utc')::date as today, ((now() at time zone 'utc')::date - p_days + 1)::timestamp at time zone 'utc' as a,
      ((now() at time zone 'utc')::date - 2 * p_days + 1)::timestamp at time zone 'utc' as b),
  v as (select x.*, x.started_at >= a as fresh, (x.started_at at time zone 'utc')::date as day from public.visits x, bounds where x.started_at >= b and x.seconds > 0),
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
