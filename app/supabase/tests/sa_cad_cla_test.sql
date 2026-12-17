-- Exercises in-app CLA acceptance (20261217003000_sa_cad_cla.sql) on a real database without
-- leaving a trace: run it after the not-yet-applied migration in the same transaction, which
-- this file rolls back.
--   (echo 'begin;'; cat supabase/migrations/20261217003000_sa_cad_cla.sql supabase/tests/sa_cad_cla_test.sql) \
--     | ssh <box> 'docker exec -i openship-supabase-db psql -U postgres -X -A -t -v ON_ERROR_STOP=1'
-- On its own it opens the transaction itself. Every check prints "ok ..." or "FAIL ..."; the run ends with ROLLBACK.
begin;

create function pg_temp.check(label text, cond boolean) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' else 'FAIL ' end || label
$$;
-- The SQLSTATE of a statement, or null when it succeeds.
create function pg_temp.error_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return null;
exception when others then
  return sqlstate;
end $$;
create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000c' || lpad(n::text, 4, '0'))::uuid
$$;
-- Who may do what on the table and the function, from the catalog (as the migration left it).
create function pg_temp.table_privileges(role_name text) returns text[] language sql as $$
  select coalesce(array_agg(p order by p), '{}') from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
  where has_table_privilege(role_name, 'public.sa_cad_cla_acceptances', p)
$$;
create function pg_temp.public_can_execute() returns boolean language sql as $$
  select exists (
    select 1 from pg_proc f, aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
    where f.oid = 'public.sa_cad_accept_cla(text, text, text)'::regprocedure and a.grantee = 0 and a.privilege_type = 'EXECUTE')
$$;

-- The pinned agreement text (cla.json "sha256").
create function pg_temp.current_sha() returns text language sql immutable as $$
  select '301c134bbc45ceb60c870ff83367b1a84922193e2b753eae96ccf54adb64f31f'::text
$$;

insert into auth.users (id, aud, role, email, created_at, updated_at) values
  (pg_temp.uid(1), 'authenticated', 'authenticated', 'cla-one@example.invalid', now(), now()),
  (pg_temp.uid(2), 'authenticated', 'authenticated', 'cla-two@example.invalid', now(), now());

-- The table and function as created.
select pg_temp.check('row level security is on',
  relrowsecurity) from pg_class where oid = 'public.sa_cad_cla_acceptances'::regclass;
select pg_temp.check('anon has no table privileges',
  pg_temp.table_privileges('anon') = '{}');
select pg_temp.check('authenticated may only select (writes go through the function)',
  pg_temp.table_privileges('authenticated') = '{SELECT}');
select pg_temp.check('anon cannot run sa_cad_accept_cla',
  not has_function_privilege('anon', 'public.sa_cad_accept_cla(text, text, text)', 'EXECUTE'));
select pg_temp.check('PUBLIC cannot run sa_cad_accept_cla',
  not pg_temp.public_can_execute());
select pg_temp.check('authenticated can run sa_cad_accept_cla',
  has_function_privilege('authenticated', 'public.sa_cad_accept_cla(text, text, text)', 'EXECUTE'));
select pg_temp.check('sa_cad_accept_cla is security definer with a fixed search_path',
  prosecdef and proconfig @> array['search_path=public, pg_temp'])
  from pg_proc where oid = 'public.sa_cad_accept_cla(text, text, text)'::regprocedure;
select pg_temp.check('the only policy is the owner''s select',
  count(*) = 1 and bool_and(cmd = 'SELECT' and roles = '{authenticated}'))
  from pg_policies where schemaname = 'public' and tablename = 'sa_cad_cla_acceptances';
select pg_temp.check('no view reads the acceptances',
  not exists (select 1 from pg_views where definition ilike '%sa_cad_cla_acceptances%'));
select pg_temp.check('the function accepts exactly the pinned text',
  pg_get_functiondef('public.sa_cad_accept_cla(text, text, text)'::regprocedure) like '%' || pg_temp.current_sha() || '%');

-- Through the API's roles.
set local role anon;
select pg_temp.check('anon cannot read acceptances',
  pg_temp.error_of('select * from public.sa_cad_cla_acceptances') = '42501');
select pg_temp.check('anon cannot accept',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L)', pg_temp.current_sha(), 'Anon Ymous')) = '42501');
reset role;

set local role authenticated;
select pg_temp.check('without a signed-in user, accepting is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L)', pg_temp.current_sha(), 'No One')) = '42501');
select pg_temp.act_as(pg_temp.uid(1));
select pg_temp.check('another agreement text is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L)', repeat('0', 64), 'Ada One')) = '22023');
select pg_temp.check('a null agreement hash is refused',
  pg_temp.error_of('select public.sa_cad_accept_cla(null, ''Ada One'')') = '22023');
select pg_temp.check('a blank name is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L)', pg_temp.current_sha(), '   ')) = '22023');
select pg_temp.check('a missing name is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, null)', pg_temp.current_sha())) = '22023');
select pg_temp.check('a name over 200 characters is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L)', pg_temp.current_sha(), repeat('a', 201))) = '22023');
select pg_temp.check('a name with a control character is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L)', pg_temp.current_sha(), 'Ada' || chr(10) || 'One')) = '22023');
select pg_temp.check('an entity over 200 characters is refused',
  pg_temp.error_of(format('select public.sa_cad_accept_cla(%L, %L, %L)', pg_temp.current_sha(), 'Ada One', repeat('e', 201))) = '22023');
select pg_temp.check('nothing was recorded by the refused attempts',
  not exists (select 1 from public.sa_cad_cla_acceptances));
select pg_temp.check('a direct insert is refused',
  pg_temp.error_of(format('insert into public.sa_cad_cla_acceptances (user_id, cla_sha256, full_name) values (%L, %L, %L)',
    pg_temp.uid(1), pg_temp.current_sha(), 'Ada One')) = '42501');

select pg_temp.check('accepting records the trimmed name, no entity, the pinned hash and the time',
  a.user_id = pg_temp.uid(1) and a.cla_sha256 = pg_temp.current_sha() and a.full_name = 'Ada One'
    and a.entity is null and a.accepted_at = now())
  from public.sa_cad_accept_cla(pg_temp.current_sha(), '  Ada One ', '   ') a;
select pg_temp.check('accepting again keeps the first record',
  a.full_name = 'Ada One' and a.entity is null)
  from public.sa_cad_accept_cla(pg_temp.current_sha(), 'Ada Changed', 'Other Corp, CEO') a;
select pg_temp.check('the person reads their own acceptance',
  count(*) = 1) from public.sa_cad_cla_acceptances where user_id = pg_temp.uid(1);
select pg_temp.check('the person cannot change their acceptance directly',
  pg_temp.error_of(format('update public.sa_cad_cla_acceptances set full_name = %L', 'Someone Else')) = '42501');
select pg_temp.check('the person cannot delete their acceptance directly',
  pg_temp.error_of('delete from public.sa_cad_cla_acceptances') = '42501');

select pg_temp.act_as(pg_temp.uid(2));
select pg_temp.check('someone else sees none of it',
  not exists (select 1 from public.sa_cad_cla_acceptances));
select pg_temp.check('signing for an entity records the entity and title',
  a.user_id = pg_temp.uid(2) and a.full_name = 'Bo Two' and a.entity = 'Example Aero LLC, CTO')
  from public.sa_cad_accept_cla(pg_temp.current_sha(), 'Bo Two', 'Example Aero LLC, CTO') a;
select pg_temp.check('each person sees only their own',
  count(*) = 1 and bool_and(user_id = pg_temp.uid(2))) from public.sa_cad_cla_acceptances;
reset role;

delete from auth.users where id = pg_temp.uid(1);
select pg_temp.check('deleting the account deletes its acceptance',
  not exists (select 1 from public.sa_cad_cla_acceptances where user_id = pg_temp.uid(1))
  and exists (select 1 from public.sa_cad_cla_acceptances where user_id = pg_temp.uid(2)));

rollback;
