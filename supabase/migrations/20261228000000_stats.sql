-- Totals over every match a player finished. The app itself only loads the latest ones.
create function public.mp_stats(p_uid uuid) returns jsonb
language sql stable set search_path = '' as $$
  with h as (select won, my_score, midpoints, row_number() over (order by played_at, id) - row_number() over (partition by won order by played_at, id) as run
    from public.match_history where user_id = p_uid)
  select jsonb_build_object('wins', count(*) filter (where won), 'losses', count(*) filter (where not won), 'midpoints', coalesce(sum(midpoints), 0),
    'best', coalesce(max(my_score), 0), 'streak', coalesce((select max(n) from (select count(*) n from h where won group by run) x), 0)) from h;
$$;
revoke execute on function public.mp_stats(uuid) from public, anon, authenticated;
grant execute on function public.mp_stats(uuid) to service_role;
