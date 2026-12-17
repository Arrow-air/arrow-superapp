-- Exercises Shared CAD account drafts (20261216120000_sa_cad_drafts.sql) on a real database without
-- leaving a trace: run it after the migration in the same transaction, which this file rolls back.
--   (echo 'begin;'; cat supabase/migrations/20261216120000_sa_cad_drafts.sql supabase/tests/sa_cad_drafts_test.sql) \
--     | ssh <box> 'docker exec -i openship-supabase-db psql -U postgres -X -A -t -v ON_ERROR_STOP=1'
-- Locally, on a plain Postgres 15: load supabase/tests/local_auth_stub.sql, then the same pipe.
-- On its own it opens the transaction itself. Every check prints "ok ..." or "FAIL ..."; the run ends with ROLLBACK.
begin;

create function pg_temp.check(label text, cond boolean) returns text language sql as $$
  select case when cond then 'ok   ' else 'FAIL ' end || label
$$;
-- Who the API sees, as PostgREST sets it: an account's JWT claims, or signed out (null).
create function pg_temp.act_as(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', (case when uid is null then json_build_object('role', 'anon')
    else json_build_object('sub', uid, 'role', 'authenticated') end)::text, true)
$$;
-- Runs a statement as the current role: its SQLSTATE, or 'none' when it succeeds (its effects then stay).
create function pg_temp.sqlstate_of(statement text) returns text language plpgsql as $$
begin
  execute statement;
  return 'none';
exception when others then
  return sqlstate;
end $$;
-- How many rows a statement changed (an update or delete, through the row policies).
create function pg_temp.rows_of(statement text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute statement;
  get diagnostics n = row_count;
  return n;
end $$;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000cd' || lpad(n::text, 3, '0'))::uuid
$$;
-- An insert of one Caribou section draft as the app sends it, with one column overridden.
create function pg_temp.add(name text, col text default null, val text default null) returns text language sql as $$
  select format('insert into public.sa_cad_drafts (project, name, repo, base_sha, before, document, title, body, summary%s) '
    'values (%L, %L, %L, %L, %L, %L, %L, %L, %L%s)',
    coalesce(', ' || col, ''), 'caribou', name, 'Arrow-air/project-caribou', repeat('a', 40),
    '{"format":"solidcraft/93","features":[]}', '{"format":"solidcraft/93","features":[{"id":2}]}',
    'Update ' || name, '', true, coalesce(', ' || val, ''))
$$;

-- Three accounts: 1 owns the frame draft, 2 is someone else, 3 fills up its 20 places.
insert into auth.users (id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
select pg_temp.uid(n), 'authenticated', 'authenticated', 'cad-drafts-test-' || n || '@example.invalid', '{}',
  '{"provider": "email"}', now(), now()
from generate_series(1, 3) n;

-- The owner, through the API's role.
set local role authenticated;
select pg_temp.act_as(pg_temp.uid(1));
with d as (
  insert into public.sa_cad_drafts (project, name, repo, base_sha, before, document, title, revision)
  values ('caribou', 'frame', 'Arrow-air/project-caribou', repeat('a', 40), '{"format":"solidcraft/93"}',
    '{"format":"solidcraft/93","features":[{"id":2}]}', 'Update Frame', 7)
  returning *
)
select pg_temp.check('the owner saves a draft: theirs, at revision 1 whatever the client sends',
  user_id = pg_temp.uid(1) and revision = 1 and summary and body = '') from d;
select pg_temp.check('the owner reads it back', count(*) = 1) from public.sa_cad_drafts where name = 'frame';
with u as (
  update public.sa_cad_drafts set title = 'Wider frame', revision = 2, created_at = '2000-01-01'
  where project = 'caribou' and name = 'frame' and revision = 1
  returning *
)
select pg_temp.check('an update naming the revision it read, plus one, saves and keeps the creation time',
  revision = 2 and title = 'Wider frame' and created_at > '2001-01-01') from u;
select pg_temp.check('an update from a stale copy (read revision 1, now 2) fails',
  pg_temp.sqlstate_of($$update public.sa_cad_drafts set title = 'Stale', revision = 2 where name = 'frame'$$) = '40001');
select pg_temp.check('an update that names no revision fails',
  pg_temp.sqlstate_of($$update public.sa_cad_drafts set title = 'Blind' where name = 'frame'$$) = '40001');
select pg_temp.check('...and neither overwrote the saved draft', title = 'Wider frame' and revision = 2)
from public.sa_cad_drafts where name = 'frame';
select pg_temp.check('a draft can''t be handed to another account',
  pg_temp.sqlstate_of(format('update public.sa_cad_drafts set user_id = %L, revision = 3 where name = %L', pg_temp.uid(2), 'frame')) = '42501');
select pg_temp.check('a draft can''t move to another section',
  pg_temp.sqlstate_of($$update public.sa_cad_drafts set name = 'mounts-and-guides', revision = 3 where name = 'frame'$$) = '42501');
select pg_temp.check('one draft per section: a second frame draft is refused',
  pg_temp.sqlstate_of(pg_temp.add('frame')) = '23505');
select pg_temp.check('a second section is a second draft',
  pg_temp.sqlstate_of(pg_temp.add('mounts-and-guides')) = 'none');

-- What a draft may hold.
select pg_temp.check('a section name must be a slug of at most 80 characters',
  pg_temp.sqlstate_of(pg_temp.add('Frame')) = '23514' and pg_temp.sqlstate_of(pg_temp.add('frame/../x')) = '23514'
  and pg_temp.sqlstate_of(pg_temp.add(repeat('a', 81))) = '23514' and pg_temp.sqlstate_of(pg_temp.add(repeat('a', 80))) = 'none');
select pg_temp.check('the project is Caribou, Quiver or Longshot, and the repository is that project''s',
  pg_temp.sqlstate_of(replace(pg_temp.add('p1'), '''caribou''', '''other''')) = '23514'
  and pg_temp.sqlstate_of(replace(pg_temp.add('p3'), 'Arrow-air/project-caribou', 'someone/project-caribou')) = '23514'
  and pg_temp.sqlstate_of(replace(replace(pg_temp.add('p4'), '''caribou''', '''quiver'''), 'project-caribou', 'project-quiver')) = 'none');
select pg_temp.check('the base is a full lowercase commit SHA',
  pg_temp.sqlstate_of(replace(pg_temp.add('s1'), repeat('a', 40), repeat('A', 40))) = '23514'
  and pg_temp.sqlstate_of(replace(pg_temp.add('s2'), repeat('a', 40), repeat('a', 39))) = '23514');
select pg_temp.check('a title holds at most 160 characters and a description 20,000',
  pg_temp.sqlstate_of(replace(pg_temp.add('t1'), '''Update t1''', quote_literal(repeat('t', 161)))) = '23514'
  and pg_temp.sqlstate_of(replace(pg_temp.add('t2'), '''Update t2''', quote_literal(repeat('t', 160)))) = 'none'
  and pg_temp.sqlstate_of(format('update public.sa_cad_drafts set body = %L, revision = revision + 1 where name = %L', repeat('b', 20001), 't2')) = '23514'
  and pg_temp.sqlstate_of(format('update public.sa_cad_drafts set body = %L, revision = revision + 1 where name = %L', repeat('b', 20000), 't2')) = 'none');
select pg_temp.check('the design and its base hold at most 2 MiB each, counted in bytes',
  pg_temp.sqlstate_of(format('update public.sa_cad_drafts set document = %L, revision = revision + 1 where name = %L', repeat('x', 2097152), 'p4')) = 'none'
  and pg_temp.sqlstate_of(format('update public.sa_cad_drafts set document = %L, revision = revision + 1 where name = %L', repeat('x', 2097153), 'p4')) = '23514'
  and pg_temp.sqlstate_of(format('update public.sa_cad_drafts set document = %L, revision = revision + 1 where name = %L', repeat('é', 1048577), 'p4')) = '23514'
  and pg_temp.sqlstate_of(format('update public.sa_cad_drafts set before = %L, revision = revision + 1 where name = %L', repeat('x', 2097153), 'p4')) = '23514'
  and pg_temp.sqlstate_of(format('update public.sa_cad_drafts set before = null, revision = revision + 1 where name = %L', 'p4')) = 'none');

-- Someone else, signed in.
select pg_temp.act_as(pg_temp.uid(2));
select pg_temp.check('another account sees none of them', count(*) = 0) from public.sa_cad_drafts;
select pg_temp.check('...can''t change one',
  pg_temp.rows_of($$update public.sa_cad_drafts set title = 'Mine now', revision = revision + 1 where name = 'frame'$$) = 0);
select pg_temp.check('...can''t discard one',
  pg_temp.rows_of($$delete from public.sa_cad_drafts where name = 'frame'$$) = 0);
select pg_temp.check('...and can''t save one onto the owner''s account',
  pg_temp.sqlstate_of(pg_temp.add('landing-gear', 'user_id', quote_literal(pg_temp.uid(1)))) = '42501');
select pg_temp.check('the same section name on their own account is their own draft',
  pg_temp.sqlstate_of(pg_temp.add('frame')) = 'none');

-- Signed out.
reset role;
set local role anon;
select pg_temp.act_as(null);
select pg_temp.check('signed out, nothing is readable',
  pg_temp.sqlstate_of('select count(*) from public.sa_cad_drafts') = '42501');
select pg_temp.check('...or writable',
  pg_temp.sqlstate_of(pg_temp.add('frame', 'user_id', quote_literal(pg_temp.uid(1)))) = '42501'
  and pg_temp.sqlstate_of($$delete from public.sa_cad_drafts$$) = '42501'
  and pg_temp.sqlstate_of($$update public.sa_cad_drafts set title = 'x'$$) = '42501');

-- The owner again: untouched, then discarded.
reset role;
set local role authenticated;
select pg_temp.act_as(pg_temp.uid(1));
select pg_temp.check('the owner''s draft is untouched by the others', title = 'Wider frame' and revision = 2)
from public.sa_cad_drafts where name = 'frame';
select pg_temp.check('the owner discards it',
  pg_temp.rows_of($$delete from public.sa_cad_drafts where project = 'caribou' and name = 'frame' and revision = 2$$) = 1);

-- At most 20 drafts per account, counted per account.
select pg_temp.act_as(pg_temp.uid(3));
select pg_temp.check('an account keeps up to 20 drafts',
  pg_temp.rows_of($$insert into public.sa_cad_drafts (project, name, repo, base_sha, document)
    select 'longshot', 'section-' || n, 'Arrow-air/project-longshot', repeat('c', 40), '{}' from generate_series(1, 20) n$$) = 20);
select pg_temp.check('...the 21st is refused',
  pg_temp.sqlstate_of(replace(replace(pg_temp.add('section-21'), '''caribou''', '''longshot'''), 'project-caribou', 'project-longshot')) = '54000');
select pg_temp.check('...also when one statement would cross the limit',
  pg_temp.rows_of($$delete from public.sa_cad_drafts where name in ('section-19', 'section-20')$$) = 2
  and pg_temp.sqlstate_of($$insert into public.sa_cad_drafts (project, name, repo, base_sha, document)
    select 'longshot', 'batch-' || n, 'Arrow-air/project-longshot', repeat('c', 40), '{}' from generate_series(1, 3) n$$) = '54000');
-- (Its own statement: a query doesn't see what functions it called changed.)
select pg_temp.check('...where none of that statement''s rows are saved', count(*) = 18) from public.sa_cad_drafts;
select pg_temp.check('...and the places free again after discarding are usable',
  pg_temp.rows_of($$insert into public.sa_cad_drafts (project, name, repo, base_sha, document)
    select 'longshot', 'batch-' || n, 'Arrow-air/project-longshot', repeat('c', 40), '{}' from generate_series(1, 2) n$$) = 2
  and pg_temp.rows_of($$delete from public.sa_cad_drafts where name = 'section-1'$$) = 1
  and pg_temp.sqlstate_of(replace(replace(pg_temp.add('section-21'), '''caribou''', '''longshot'''), 'project-caribou', 'project-longshot')) = 'none');
select pg_temp.act_as(pg_temp.uid(1));
select pg_temp.check('another account''s full list doesn''t count against this one',
  pg_temp.sqlstate_of(pg_temp.add('landing-gear')) = 'none');

-- Deleting an account deletes its drafts.
reset role;
select pg_temp.check('account 3 holds 20 drafts', count(*) = 20) from public.sa_cad_drafts where user_id = pg_temp.uid(3);
delete from auth.users where id = pg_temp.uid(3);
select pg_temp.check('deleting the account deletes its drafts', count(*) = 0) from public.sa_cad_drafts where user_id = pg_temp.uid(3);
select pg_temp.check('...and no one else''s', count(*) > 0) from public.sa_cad_drafts where user_id = pg_temp.uid(1);

-- Who may do what.
select pg_temp.check('row security is on', relrowsecurity) from pg_class where oid = 'public.sa_cad_drafts'::regclass;
select pg_temp.check('signed out (anon) and PUBLIC hold no privilege on the table',
  not exists (select 1 from unnest(array['anon', 'public']) r, unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
    where has_table_privilege(r, 'public.sa_cad_drafts', p)));
select pg_temp.check('signed in (authenticated) holds exactly select, insert, update and delete',
  has_table_privilege('authenticated', 'public.sa_cad_drafts', 'select') and has_table_privilege('authenticated', 'public.sa_cad_drafts', 'insert')
  and has_table_privilege('authenticated', 'public.sa_cad_drafts', 'update') and has_table_privilege('authenticated', 'public.sa_cad_drafts', 'delete')
  and not has_table_privilege('authenticated', 'public.sa_cad_drafts', 'truncate')
  and not has_table_privilege('authenticated', 'public.sa_cad_drafts', 'references')
  and not has_table_privilege('authenticated', 'public.sa_cad_drafts', 'trigger'));
select pg_temp.check('four policies, one per command, all for authenticated and all on the owner',
  count(*) = 4 and count(distinct cmd) = 4 and bool_and(roles = '{authenticated}')
  and bool_and(coalesce(qual, '') || coalesce(with_check, '') like '%user_id = ( SELECT auth.uid()%')
  and bool_and(cmd <> 'UPDATE' or (qual like '%auth.uid()%' and with_check like '%auth.uid()%')))
from pg_policies where schemaname = 'public' and tablename = 'sa_cad_drafts';
select pg_temp.check('the trigger function isn''t callable by the API roles or PUBLIC, runs as the caller, with a fixed search path',
  not has_function_privilege('anon', 'public.sa_cad_drafts_stamp()', 'execute')
  and not has_function_privilege('authenticated', 'public.sa_cad_drafts_stamp()', 'execute')
  and not has_function_privilege('public', 'public.sa_cad_drafts_stamp()', 'execute')
  and not p.prosecdef and p.proconfig = '{"search_path=pg_catalog, pg_temp"}')
from pg_proc p where p.oid = 'public.sa_cad_drafts_stamp()'::regprocedure;
select pg_temp.check('no view reads the table',
  not exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
    where d.classid = 'pg_rewrite'::regclass and d.refobjid = 'public.sa_cad_drafts'::regclass and r.ev_class <> 'public.sa_cad_drafts'::regclass));

rollback;
