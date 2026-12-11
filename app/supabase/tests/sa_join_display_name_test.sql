-- Exercises where sa_join takes a member's display name from (20261211000000_sa_join_proven_names.sql)
-- on a real database without leaving a trace: run it after any not-yet-applied migrations in the
-- same transaction, which this file rolls back.
--   (echo 'begin;'; cat <pending migrations> supabase/tests/sa_join_display_name_test.sql) \
--     | ssh <box> 'docker exec -i openship-supabase-db psql -U postgres -X -A -t -v ON_ERROR_STOP=1'
-- On its own it opens the transaction itself. Every check prints "ok ..." or "FAIL ..."; the run ends with ROLLBACK.
begin;

create function pg_temp.check(label text, cond boolean) returns text language sql as $$
  select case when cond then 'ok   ' else 'FAIL ' end || label
$$;
create function pg_temp.join_as(uid uuid) returns public.sa_members language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  return public.sa_join();
end $$;
create function pg_temp.user(n int, email text, meta jsonb, provider text default 'email') returns uuid language plpgsql as $$
declare uid uuid := ('00000000-0000-4000-8000-0000000d' || lpad(n::text, 4, '0'))::uuid;
begin
  insert into auth.users (id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
    values (uid, 'authenticated', 'authenticated', email, meta, jsonb_build_object('provider', provider), now(), now());
  return uid;
end $$;
create function pg_temp.github(uid uuid, gh_id text, login text, full_name text default null) returns void language sql as $$
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gh_id, uid, jsonb_strip_nulls(jsonb_build_object('sub', gh_id, 'user_name', login, 'full_name', full_name)), 'github', now(), now(), now())
$$;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000d' || lpad(n::text, 4, '0'))::uuid
$$;

-- The core team, as sa_join and leads left them: a lead named 'Zq Leader'
-- (GitHub zq-lead-gh, registry name 'Zq Leader Registry') and two core
-- members, 'zqcore' and 'zqcore-2'.
select pg_temp.user(1, 'zq-lead@example.invalid', '{}', 'github');
select pg_temp.github(pg_temp.uid(1), '998000001', 'zq-lead-gh', 'Zq Leader');
insert into public.sa_members (user_id, display_name, github, role) values (pg_temp.uid(1), 'Zq Leader', 'zq-lead-gh', 'lead');
insert into public.sa_people (user_id, display_name, source, claimed_at) values (pg_temp.uid(1), 'Zq Leader Registry', 'test', now());
select pg_temp.user(2, 'zq-core@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(2), 'zqcore', 'core');
select pg_temp.user(3, 'zq-core2@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(3), 'zqcore-2', 'core');

-- New accounts.
--   10 the Dec 4 impostor's shape: an email sign-up whose metadata copies the lead's GitHub record
--   11 an email address whose local part is the lead's name with punctuation
--   12 an email address whose local part is a core member's name, its -2 taken too
--   13 a GitHub user whose GitHub full name is the lead's name
--   14 a GitHub user whose login is the lead's name in another case and spacing
--   15 a GitHub user whose login is the lead's GitHub login with dots
--   16 an email account with a registry name of its own
--   17 an email account whose registry name is the lead's registry name
--   19 an email account whose local part is all punctuation
select pg_temp.user(10, 'zq-imp@example.invalid', '{"user_name": "zq-lead-gh", "preferred_username": "zq-lead-gh", "full_name": "Zq Leader", "name": "Zq Leader", "avatar_url": "https://example.invalid/lead.png"}');
select pg_temp.user(11, 'zq.leader@example.invalid', '{"full_name": "Someone Else"}');
select pg_temp.user(12, 'ZQCORE@example.invalid', '{}');
select pg_temp.user(13, 'zq-gh13@example.invalid', '{"full_name": "Zq Leader"}', 'github');
select pg_temp.github(pg_temp.uid(13), '998000013', 'zq-gh13', 'Zq Leader');
select pg_temp.user(14, 'zq-gh14@example.invalid', '{}', 'github');
select pg_temp.github(pg_temp.uid(14), '998000014', 'ZqLeader');
select pg_temp.user(15, 'zq-gh15@example.invalid', '{}', 'github');
select pg_temp.github(pg_temp.uid(15), '998000015', 'zq.lead.gh');
select pg_temp.user(16, 'zq-reg16@example.invalid', '{"full_name": "Zq Leader"}');
insert into public.sa_people (user_id, display_name, source, claimed_at) values (pg_temp.uid(16), 'Ruth Registry', 'test', now());
select pg_temp.user(17, 'zq-reg17@example.invalid', '{}');
insert into public.sa_people (user_id, display_name, source, claimed_at) values (pg_temp.uid(17), 'zq leader registry', 'test', now());
select pg_temp.user(19, '...@example.invalid', '{}');

-- Through the API's role.
set local role authenticated;
select pg_temp.check('the impostor shape joins under its email local part, no name, login or avatar from metadata',
  display_name = 'zq-imp' and github is null and avatar_url is null and role = 'member') from pg_temp.join_as(pg_temp.uid(10));
reset role;
update auth.users set raw_user_meta_data = '{"full_name": "Zq Leader", "user_name": "zq-lead-gh"}' where id = pg_temp.uid(10);
set local role authenticated;
select pg_temp.check('rewriting the metadata after joining changes nothing',
  display_name = 'zq-imp' and github is null) from pg_temp.join_as(pg_temp.uid(10));
select pg_temp.check('a local part that is the lead''s name with punctuation gets a suffix',
  display_name = 'zq.leader-2') from pg_temp.join_as(pg_temp.uid(11));
select pg_temp.check('a core member''s name, its -2 taken by another core member, gets -3',
  display_name = 'ZQCORE-3') from pg_temp.join_as(pg_temp.uid(12));
select pg_temp.check('a GitHub user goes by the login, not the GitHub full name',
  display_name = 'zq-gh13' and github = 'zq-gh13') from pg_temp.join_as(pg_temp.uid(13));
select pg_temp.check('a GitHub login that is the lead''s name in another case gets a suffix; the login itself stays',
  display_name = 'ZqLeader-2' and github = 'ZqLeader') from pg_temp.join_as(pg_temp.uid(14));
select pg_temp.check('a GitHub login that is the lead''s login with dots gets a suffix',
  display_name = 'zq.lead.gh-2') from pg_temp.join_as(pg_temp.uid(15));
select pg_temp.check('a registry name comes before the email, and metadata is never used',
  display_name = 'Ruth Registry') from pg_temp.join_as(pg_temp.uid(16));
select pg_temp.check('a registry name that is the lead''s registry name gets a suffix',
  display_name = 'zq leader registry-2') from pg_temp.join_as(pg_temp.uid(17));
select pg_temp.check('a name that is all punctuation reserves nothing and is kept',
  display_name = '...') from pg_temp.join_as(pg_temp.uid(19));
reset role;

-- Rejoining.
--   20 an email member who wrote a registry name after joining: the email default moves to it
--   21 a member who got a suffixed email default, then a registry name: moves to it
--   22 an email member with a custom name and no collision: kept, even with a registry name
--   23 a member from before, named after the lead by the old rules: renamed to its proven name
--   24 a GitHub member from before, named by GitHub's full name: kept
--   25 an email member, its default name, who then links GitHub: moves to the login
select pg_temp.user(20, 'zq-r20@example.invalid', '{}');
select pg_temp.check('joins under the email default first', display_name = 'zq-r20') from pg_temp.join_as(pg_temp.uid(20));
insert into public.sa_people (user_id, display_name, source, claimed_at) values (pg_temp.uid(20), 'Rosa Twenty', 'test', now());
select pg_temp.check('the email default moves to the registry name on the next sign-in', display_name = 'Rosa Twenty') from pg_temp.join_as(pg_temp.uid(20));
update public.sa_people set display_name = 'Zq Leader' where user_id = pg_temp.uid(20);
select pg_temp.check('a registry name changed later to the lead''s doesn''t follow', display_name = 'Rosa Twenty') from pg_temp.join_as(pg_temp.uid(20));
select pg_temp.user(21, 'zqcore@example.org', '{}');
select pg_temp.check('a core member''s name as an email default is suffixed', display_name = 'zqcore-3') from pg_temp.join_as(pg_temp.uid(21));
insert into public.sa_people (user_id, display_name, source, claimed_at) values (pg_temp.uid(21), 'Sam Twentyone', 'test', now());
select pg_temp.check('a suffixed email default moves to the registry name', display_name = 'Sam Twentyone') from pg_temp.join_as(pg_temp.uid(21));
select pg_temp.user(22, 'zq-r22@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(22), 'Custom Name', 'member');
insert into public.sa_people (user_id, display_name, source, claimed_at) values (pg_temp.uid(22), 'Registry Name', 'test', now());
select pg_temp.check('an existing member''s own name is kept', display_name = 'Custom Name') from pg_temp.join_as(pg_temp.uid(22));
select pg_temp.user(23, 'zq-r23@example.invalid', '{"full_name": "Zq Leader"}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(23), 'Zq Leader', 'member');
select pg_temp.check('an old member holding the lead''s name gets its proven name instead', display_name = 'zq-r23') from pg_temp.join_as(pg_temp.uid(23));
select pg_temp.user(24, 'zq-r24@example.invalid', '{}', 'github');
select pg_temp.github(pg_temp.uid(24), '998000024', 'zq-r24-gh', 'Real Person');
insert into public.sa_members (user_id, display_name, github, role) values (pg_temp.uid(24), 'Real Person', 'zq-r24-gh', 'member');
select pg_temp.check('an old GitHub member''s full name is kept', display_name = 'Real Person' and github = 'zq-r24-gh') from pg_temp.join_as(pg_temp.uid(24));
select pg_temp.user(25, 'zq-r25@example.invalid', '{}');
select pg_temp.check('an email member joins under the default', display_name = 'zq-r25' and github is null) from pg_temp.join_as(pg_temp.uid(25));
select pg_temp.github(pg_temp.uid(25), '998000025', 'zq-r25-gh');
select pg_temp.check('...then links GitHub and moves to the login', display_name = 'zq-r25-gh' and github = 'zq-r25-gh') from pg_temp.join_as(pg_temp.uid(25));

-- The core team signing in again keeps its names, its own name never reserved against itself.
select pg_temp.check('the lead keeps their name', display_name = 'Zq Leader' and role = 'lead') from pg_temp.join_as(pg_temp.uid(1));
select pg_temp.check('core members keep theirs', (select display_name from pg_temp.join_as(pg_temp.uid(2))) = 'zqcore'
  and (select display_name from pg_temp.join_as(pg_temp.uid(3))) = 'zqcore-2');

-- A member made core later: a member already holding that name is renamed at their next sign-in.
select pg_temp.user(26, 'zq-r26@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(26), 'Promoted Pat', 'member');
select pg_temp.user(27, 'zq-r27@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(27), 'promoted-pat', 'member');
update public.sa_members set role = 'core' where user_id = pg_temp.uid(26);
select pg_temp.check('a member who holds a newly promoted core name is renamed on sign-in', display_name = 'zq-r27') from pg_temp.join_as(pg_temp.uid(27));

-- Length: the suffix survives the 80-character cut.
select pg_temp.user(28, 'zq-r28@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(28), repeat('z', 80), 'core');
select pg_temp.check('an 80-character reserved name keeps 80 characters with its suffix',
  public.sa_member_name(pg_temp.uid(29), repeat('z', 80)) = repeat('z', 78) || '-2');

-- The backfill: the migration's update, run again over members from before.
--   30 an email member named after the lead; 31 a GitHub member named after a core member;
--   32 a member with a name of its own; the lead and core keep theirs.
select pg_temp.user(30, 'zq-b30@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(30), 'zq leader', 'member');
select pg_temp.user(31, 'zq-b31@example.invalid', '{}', 'github');
select pg_temp.github(pg_temp.uid(31), '998000031', 'ZqCore');
insert into public.sa_members (user_id, display_name, github, role) values (pg_temp.uid(31), 'zqcore', 'ZqCore', 'member');
select pg_temp.user(32, 'zq-b32@example.invalid', '{}');
insert into public.sa_members (user_id, display_name, role) values (pg_temp.uid(32), 'Quiet Quinn', 'member');
update public.sa_members m
set display_name = public.sa_member_name(m.user_id, (select p.name from public.sa_proven_name(m.user_id) p))
where m.role not in ('core', 'lead')
  and public.sa_name_reserved(m.user_id, m.display_name);
select pg_temp.check('backfill: a member named after the lead gets its email name',
  display_name = 'zq-b30') from public.sa_members where user_id = pg_temp.uid(30);
select pg_temp.check('backfill: a member named after a core member, proven login the same, gets a free suffix',
  display_name = 'ZqCore-3') from public.sa_members where user_id = pg_temp.uid(31);
select pg_temp.check('backfill: everyone else keeps their name',
  (select display_name from public.sa_members where user_id = pg_temp.uid(32)) = 'Quiet Quinn'
  and (select display_name from public.sa_members where user_id = pg_temp.uid(1)) = 'Zq Leader'
  and (select display_name from public.sa_members where user_id = pg_temp.uid(2)) = 'zqcore');
select pg_temp.check('after the migration nobody but the core team holds a core or lead name',
  not exists (select 1 from public.sa_members m where m.role not in ('core', 'lead') and public.sa_name_reserved(m.user_id, m.display_name)));

-- Who may call what.
select pg_temp.check('the API roles can''t call the name helpers',
  not has_function_privilege('authenticated', 'public.sa_name_reserved(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.sa_member_name(uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.sa_proven_name(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.sa_is_email_default(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.sa_name_reserved(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.sa_proven_name(uuid)', 'execute'));
select pg_temp.check('...and can still join', has_function_privilege('authenticated', 'public.sa_join()', 'execute'));

rollback;
