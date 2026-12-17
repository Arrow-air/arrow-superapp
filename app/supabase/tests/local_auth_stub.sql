-- The few pieces of Supabase that sa_cad_drafts_test.sql needs, for a throwaway local Postgres 15
-- (never the shared database): the API roles, auth.users, auth.uid() reading the JWT claims as
-- PostgREST sets them, and Supabase's default privileges, which hand anon and authenticated
-- everything on each new public table and function (the migration must take that back).
--   docker run -d --name cad-drafts-pg -e POSTGRES_PASSWORD=local -p 127.0.0.1:54329:5432 postgres:15-alpine
--   psql postgresql://postgres:local@127.0.0.1:54329/postgres -X -q -v ON_ERROR_STOP=1 -f supabase/tests/local_auth_stub.sql
--   (echo 'begin;'; cat supabase/migrations/20261216120000_sa_cad_drafts.sql supabase/tests/sa_cad_drafts_test.sql) \
--     | psql postgresql://postgres:local@127.0.0.1:54329/postgres -X -A -t -v ON_ERROR_STOP=1
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key,
  aud varchar(255),
  role varchar(255),
  email varchar(255) unique,
  raw_user_meta_data jsonb,
  raw_app_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz
);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
