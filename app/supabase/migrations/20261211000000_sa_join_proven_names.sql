-- Display names from proof only.
--
-- sa_join took a new member's display name from the account's user metadata
-- (full_name, then name) when no GitHub identity supplied one. Email sign-up
-- is open on this shared project and every account writes its own metadata,
-- so on Dec 4 a throwaway email account signed up with
-- { user_name: 'thomasgarrison', full_name: 'thomasg' } and joined as a member
-- named 'thomasg', the same name as a lead (deleted Dec 7). The Oct 24 fix
-- (20261024000000_sa_join_github_identity.sql) had already kept its login,
-- avatar and role from metadata; this does the same for the name.
--
-- A new member's name now comes, in order, from:
--   1. the GitHub identity's login (user_name), which GoTrue writes from GitHub
--      at sign-in and the account can't edit;
--   2. the registry profile's name (sa_people.display_name on the account's
--      own row), which the person or the team wrote;
--   3. the email address's local part.
-- Never from user metadata.
--
-- A name that a core member or a lead already uses (their workspace name,
-- GitHub login or registry name, compared without case, spaces or
-- punctuation) gets a suffix: 'thomasg' becomes 'thomasg-2'.
--
-- Members who already joined keep their name when they sign in again, with
-- two exceptions: a name that collides with a core member's or a lead's they
-- don't own is replaced by their proven name (suffixed if needed), and a name
-- that is still the email default (local part, or local part-N) moves to their
-- GitHub login or registry name once they have one. Core members and leads
-- keep theirs. Logins, avatars and roles are as before.

-- A name's comparison key: lower case, letters and digits only, so
-- 'Thomas G', 'thomas.g' and 'THOMASG' are one name.
create or replace function public.sa_name_key(p_name text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select lower(regexp_replace(coalesce(p_name, ''), '[^[:alnum:]]+', '', 'g'))
$$;

-- Whether a name is one a core member or a lead (other than uid) goes by.
-- Internal: only sa_join and sa_member_name call it.
create or replace function public.sa_name_reserved(uid uuid, p_name text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.sa_name_key(p_name) <> '' and exists (
    select 1 from public.sa_members m
    left join public.sa_people p on p.user_id = m.user_id
    where m.role in ('core', 'lead')
      and m.user_id is distinct from uid
      and public.sa_name_key(p_name) in (
        public.sa_name_key(m.display_name), public.sa_name_key(m.github), public.sa_name_key(p.display_name)))
$$;
revoke execute on function public.sa_name_reserved(uuid, text) from public, anon, authenticated;

-- The name, or the name with the first free suffix (-2, -3, ...), kept within
-- 80 characters with the suffix intact.
create or replace function public.sa_member_name(uid uuid, p_name text) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  base text := left(coalesce(nullif(btrim(p_name), ''), 'Arrow member'), 80);
  cand text := base;
  n int := 1;
begin
  while public.sa_name_reserved(uid, cand) loop
    n := n + 1;
    cand := left(base, 80 - length('-' || n)) || '-' || n;
  end loop;
  return cand;
end $$;
revoke execute on function public.sa_member_name(uuid, text) from public, anon, authenticated;

-- The name an account can prove, and where it came from: 'github', 'registry'
-- or 'email'. Internal.
create or replace function public.sa_proven_name(uid uuid, out name text, out source text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  select g.login into name from public.sa_github(uid) g;
  if name is not null then source := 'github'; return; end if;
  select nullif(btrim(p.display_name), '') into name from public.sa_people p where p.user_id = uid;
  if name is not null then source := 'registry'; return; end if;
  select nullif(split_part(u.email, '@', 1), '') into name from auth.users u where u.id = uid;
  source := 'email';
  name := coalesce(name, 'Arrow member');
end $$;
revoke execute on function public.sa_proven_name(uuid) from public, anon, authenticated;

-- Whether a stored name is still the email default: the local part itself, or
-- the local part with a numeric suffix.
create or replace function public.sa_is_email_default(uid uuid, p_name text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select local <> '' and (p_name = local
      or (left(p_name, length(local) + 1) = local || '-' and substr(p_name, length(local) + 2) ~ '^[0-9]+$'))
    from (select split_part(u.email, '@', 1) as local from auth.users u where u.id = uid) x), false)
$$;
revoke execute on function public.sa_is_email_default(uuid, text) from public, anon, authenticated;

-- Joining. As in 20261203000000_sa_wallets.sql (wallet-only accounts refused,
-- GitHub identity and role grants from auth.identities), with the name rules
-- above.
create or replace function public.sa_join() returns public.sa_members language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  gh record;
  pn record;
  cur public.sa_members;
  v_name text;
  grant_login text;
  granted text;
  row public.sa_members;
begin
  if exists (select 1 from auth.identities where user_id = uid and provider = 'web3')
     and not exists (select 1 from auth.identities where user_id = uid and provider <> 'web3') then
    raise exception 'No Arrow account has this wallet yet. Sign in with GitHub or email, then link the wallet from Your Arrow.'
      using hint = 'wallet_not_linked';
  end if;
  select * into gh from public.sa_github(uid);
  select * into cur from public.sa_members where user_id = uid;
  if gh.github_id is not null and cur.user_id is null then
    select g.github, g.role into grant_login, granted from public.sa_role_grants g
      where g.github_id = gh.github_id or (g.github_id is null and lower(g.github) = lower(gh.login))
      order by g.github_id is null
      limit 1;
  end if;
  select * into pn from public.sa_proven_name(uid);
  if cur.user_id is null then
    v_name := public.sa_member_name(uid, pn.name);
  elsif cur.role in ('core', 'lead') then
    v_name := cur.display_name;
  elsif public.sa_name_reserved(uid, cur.display_name) then
    v_name := public.sa_member_name(uid, pn.name);
  elsif pn.source <> 'email' and public.sa_is_email_default(uid, cur.display_name) then
    v_name := public.sa_member_name(uid, pn.name);
  else
    v_name := cur.display_name;
  end if;
  insert into public.sa_members (user_id, display_name, avatar_url, github, role)
  values (uid, v_name, gh.avatar, gh.login, coalesce(granted, 'member'))
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    avatar_url = excluded.avatar_url,
    github = excluded.github
  returning * into row;
  if grant_login is not null then
    update public.sa_role_grants set github_id = gh.github_id where github = grant_login and github_id is null;
  end if;
  return row;
end $$;

-- Members already in the workspace whose name collides with a core member's
-- or a lead's they don't own: their proven name instead, suffixed if needed.
-- Everyone else keeps theirs.
update public.sa_members m
set display_name = public.sa_member_name(m.user_id, (select p.name from public.sa_proven_name(m.user_id) p))
where m.role not in ('core', 'lead')
  and public.sa_name_reserved(m.user_id, m.display_name);
