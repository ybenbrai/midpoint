-- The parts of a Supabase project that the migration depends on.
create role anon; create role authenticated; create role service_role;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (id uuid primary key, raw_user_meta_data jsonb, email text, is_anonymous boolean not null default false);
create function auth.uid() returns uuid language sql as $$ select current_setting('request.uid', true)::uuid $$;
create publication supabase_realtime;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
