-- Every online match is played in a venue with a fixed entry. Ids match supabase/functions/_shared/engine/venues.ts,
-- and are also the table design. Matches are only made between players in the same venue.
alter table public.matches add column venue text not null default 'crimson'
  check (venue in ('crimson', 'midnight', 'tidewater', 'lotus', 'brassworks', 'circuit', 'hive', 'dragonbone'));
alter table public.match_views add column venue text not null default 'crimson';

drop function public.mp_create_room(uuid);
create function public.mp_create_room(p_uid uuid, p_venue text default 'crimson') returns jsonb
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
      insert into public.matches (mode, code, p0, venue) values ('private', v_code, p_uid, p_venue) returning id into v_id;
      return jsonb_build_object('id', v_id, 'code', v_code);
    exception when unique_violation then null; -- code in use, try another
    end;
  end loop;
  raise exception 'no free room codes';
end $$;

create or replace function public.mp_find_room(p_code text) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'p0', m.p0, 'venue', m.venue, 'host', o.name)
  from public.matches m join public.profiles o on o.id = m.p0
  where m.code = p_code and m.status = 'waiting' and m.created_at > now() - interval '30 minutes';
$$;

drop function public.mp_queue(uuid);
create function public.mp_queue(p_uid uuid, p_venue text default 'crimson') returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_active uuid;
  v_candidate jsonb;
begin
  perform pg_advisory_xact_lock(7311);
  select id into v_active from public.matches
  where mode = 'ranked' and status = 'active' and p_uid in (p0, p1) limit 1;
  if v_active is not null then return jsonb_build_object('active', v_active); end if;

  update public.matches set updated_at = now(), venue = p_venue where p0 = p_uid and mode = 'ranked' and status = 'waiting';
  if not found then insert into public.matches (mode, p0, venue) values ('ranked', p_uid, p_venue); end if;

  select jsonb_build_object('id', m.id, 'p0', m.p0) into v_candidate
  from public.matches m join public.profiles o on o.id = m.p0
  where m.mode = 'ranked' and m.status = 'waiting' and m.venue = p_venue and m.p0 <> p_uid and m.updated_at > now() - interval '12 seconds'
  order by abs(o.elo - (select elo from public.profiles where id = p_uid)), m.created_at limit 1;
  return jsonb_build_object('candidate', v_candidate);
end $$;

-- As before, but the venue decides the table.
create or replace function public.mp_start(p_id uuid, p_uid uuid, p_state jsonb, p_views jsonb, p_deadline timestamptz) returns boolean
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
  insert into public.match_views (match_id, user_id, mode, venue, deck, tabletop, numbers, view, opponent, deadline, version)
  select p_id, me.id, m.mode, m.venue, coalesce(host.deck, 'classic'), m.venue, coalesce(host.numbers, 'match'), p_views -> me.seat,
    jsonb_build_object('name', o.name, 'elo', o.elo, 'cardBack', coalesce(o.card_back, 'match'), 'avatar', coalesce(o.avatar, 'helm'), 'flame', o.flame), p_deadline, 1
  from (values (0, m.p0, p_uid), (1, p_uid, m.p0)) as me (seat, id, opp) join public.profiles o on o.id = me.opp
    join public.profiles host on host.id = m.p0;
  return true;
end $$;

revoke execute on function public.mp_create_room(uuid, text), public.mp_queue(uuid, text) from public, anon, authenticated;
grant execute on function public.mp_create_room(uuid, text), public.mp_queue(uuid, text) to service_role;
