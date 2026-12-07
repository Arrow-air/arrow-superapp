-- ARROW wallets: a one-time signed link between an Ethereum wallet and an
-- Arrow account, so votes can count the ARROW the wallet holds without anyone
-- signing with the wallet again (Thomas, Dec 3 2026: "a one-time signed
-- attestation that links the wallet's ARROW to the account, so nobody needs a
-- wallet at hand all the time").
--
-- GoTrue checks the signature (Sign in with Ethereum, EIP-4361; it needs
-- GOTRUE_EXTERNAL_WEB3_ETHEREUM_ENABLED=true on the auth service):
--   1. Signed in as account A, the app asks sa_wallet_link_start() for a
--      one-time code, good for 10 minutes.
--   2. The wallet signs a Sign in with Ethereum message whose statement names
--      the account and carries the code. A second, throwaway client in the
--      same page sends it to GoTrue (signInWithWeb3 with the message and the
--      signature). GoTrue checks the signature, the domain and the time, and
--      signs that client in as the wallet's own account W, which it makes for
--      a wallet it hasn't seen.
--   3. As W, the app calls sa_wallet_link_finish(code, message, signature).
--      GoTrue's identity for W (provider web3, written after its check) names
--      the address and the statement it verified; the code names A. The
--      identity moves to A, so Sign in with Ethereum opens A from then on; W,
--      made only for this signature, is deleted; the link is recorded with the
--      signed message as evidence anyone can check.
-- A wallet signs once. Its weight in a vote is its ARROW when the vote opens,
-- read from the chains the way the arrowair.eth Snapshot space counts it
-- (ARROW on Ethereum and on Optimism, plus the arrow-vesting strategy), so
-- tokens moved to another wallet count there, never twice. Links keep their
-- history (unlinked_at) for that.
--
-- sa_hook_before_user_created is GoTrue's before-user-created hook
-- (GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true,
-- GOTRUE_HOOK_BEFORE_USER_CREATED_URI=pg-functions://postgres/public/sa_hook_before_user_created).
-- With it on, GoTrue makes a wallet account only for a signature that carries
-- a live link code: a wallet nobody linked can't make an account, and wallet
-- sign-in opens only accounts that also have GitHub or email. Email and
-- GitHub sign-ups pass untouched. Without it, sa_join refuses wallet-only
-- accounts and sa_wallet_discard() lets the app remove the one it just made.
--
-- Safe smart-contract wallets (EIP-1271) can't link yet: GoTrue checks
-- ordinary (EOA) signatures only.

-- Links, open and closed. Public: who holds which wallet is what makes a
-- token vote checkable, and Snapshot votes are public by address already.
create table if not exists public.sa_wallet_links (
  id bigint generated always as identity primary key,
  address text not null check (address ~ '^0x[0-9a-f]{40}$'),   -- lower case
  user_id uuid not null references auth.users (id) on delete cascade,
  message text not null,      -- the Sign in with Ethereum message the wallet signed
  signature text not null check (signature ~ '^0x[0-9a-f]{130}$'),
  linked_at timestamptz not null default now(),
  unlinked_at timestamptz,
  unlinked_by uuid references auth.users (id) on delete set null
);
create unique index if not exists sa_wallet_links_open on public.sa_wallet_links (address) where unlinked_at is null;
create index if not exists sa_wallet_links_user on public.sa_wallet_links (user_id);
alter table public.sa_wallet_links enable row level security;
revoke insert, update, delete on public.sa_wallet_links from anon, authenticated;
-- The message and signature a wallet produces to link are the SAME credential
-- GoTrue accepts for Sign in with Ethereum, and GoTrue keeps no record of
-- consumed SIWE nonces, so a freshly-published signature can be replayed to
-- sign in as the account for as long as GoTrue considers the message fresh
-- (~10 minutes). The base table is therefore not public: reads go through the
-- view below, which reveals the signature only once the link is closed or old
-- enough that GoTrue would reject the message. Address, account and the signed
-- message stay public immediately, so a link is still checkable after the fact.
drop policy if exists "sa public read" on public.sa_wallet_links;
revoke select on public.sa_wallet_links from anon, authenticated;
create or replace view public.sa_wallet_links_public with (security_invoker = false) as
  select id, address, user_id, linked_at, unlinked_at, unlinked_by, message,
    case when unlinked_at is not null or linked_at <= now() - interval '15 minutes'
      then signature end as signature
  from public.sa_wallet_links;
alter view public.sa_wallet_links_public owner to postgres;
grant select on public.sa_wallet_links_public to anon, authenticated;

-- One-time codes. Nobody reads these through the API.
create table if not exists public.sa_wallet_link_codes (
  code text primary key check (code ~ '^arrow-link-[0-9a-f]{24}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  address text
);
alter table public.sa_wallet_link_codes enable row level security;
revoke all on public.sa_wallet_link_codes from anon, authenticated;

-- GoTrue's list of an account's sign-in methods (app_metadata.providers), kept
-- in step when a wallet identity moves, as its own identity linking does.
create or replace function public.sa_wallet_providers(uid uuid) returns void language sql security definer set search_path = public, pg_temp as $$
  update auth.users set raw_app_meta_data = jsonb_set(coalesce(raw_app_meta_data, '{}'::jsonb), '{providers}',
    coalesce((select jsonb_agg(p order by p) from (select distinct i.provider as p from auth.identities i where i.user_id = uid) s), '[]'::jsonb))
  where id = uid;
$$;
revoke execute on function public.sa_wallet_providers(uuid) from public, anon, authenticated;

-- 1. A code for linking a wallet to the signed-in member's account.
create or replace function public.sa_wallet_link_start() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid(); c text;
begin
  if not exists (select 1 from public.sa_members where user_id = uid) then raise exception 'Join the workspace first'; end if;
  delete from public.sa_wallet_link_codes where user_id = uid and used_at is null;   -- one live code at a time
  c := 'arrow-link-' || encode(extensions.gen_random_bytes(12), 'hex');
  insert into public.sa_wallet_link_codes (code, user_id) values (c, uid);
  return c;
end $$;
revoke execute on function public.sa_wallet_link_start() from public, anon, authenticated;
grant execute on function public.sa_wallet_link_start() to authenticated;

-- 3. Called with the wallet's own session, right after GoTrue checked the signature.
create or replace function public.sa_wallet_link_finish(p_code text, p_message text, p_signature text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  caller uuid := public.sa_uid();
  c public.sa_wallet_link_codes;
  addr text;
  ident auth.identities;
  signed text;
  temp boolean;
begin
  select * into c from public.sa_wallet_link_codes where code = p_code for update;
  if not found or c.used_at is not null or c.created_at < now() - interval '10 minutes' then
    raise exception 'This link code has expired. Start again from Your Arrow.';
  end if;
  -- The address the message was signed for: its second line (EIP-4361).
  addr := lower(substring(coalesce(p_message, '') from E'\n(0x[0-9a-fA-F]{40})\n'));
  if addr is null then raise exception 'That isn''t a Sign in with Ethereum message'; end if;
  if coalesce(p_signature, '') !~ '^0x[0-9a-fA-F]{130}$' then raise exception 'A signature is 0x and 130 hex digits'; end if;
  -- GoTrue's record of the signature it checked: this session's identity for
  -- that address, whose statement GoTrue rewrites at every wallet sign-in,
  -- after checking the signature (it leaves last_sign_in_at alone on a repeat
  -- sign-in). A statement that carries this random code was signed after the
  -- code was made, by that wallet.
  select i.* into ident from auth.identities i
    where i.user_id = caller and i.provider = 'web3' and lower(i.provider_id) = 'web3:ethereum:' || addr;
  if not found then raise exception 'Sign the message with the wallet first'; end if;
  signed := coalesce(ident.identity_data->>'statement', ident.identity_data #>> '{custom_claims,statement}', '');
  if position(p_code in signed) = 0 then raise exception 'The wallet signed a different message'; end if;
  if position(signed in p_message) = 0 then raise exception 'That isn''t the message the wallet signed'; end if;

  if caller = c.user_id then
    -- Already this account's wallet: record the link if it isn't, move nothing.
    if not exists (select 1 from public.sa_wallet_links where address = addr and unlinked_at is null and user_id = caller) then
      update public.sa_wallet_links set unlinked_at = now(), unlinked_by = caller where address = addr and unlinked_at is null;
      insert into public.sa_wallet_links (address, user_id, message, signature) values (addr, caller, p_message, lower(p_signature));
    end if;
    update public.sa_wallet_link_codes set used_at = now(), address = addr where code = p_code;
    return jsonb_build_object('address', addr, 'user_id', caller);
  end if;

  -- The account GoTrue made for this signature: only this wallet's identity,
  -- made after the code, not a member. It goes once the identity has moved.
  temp := (select u.created_at >= c.created_at from auth.users u where u.id = caller)
    and not exists (select 1 from auth.identities i where i.user_id = caller and i.id <> ident.id)
    and not exists (select 1 from public.sa_members m where m.user_id = caller);
  if not temp and not exists (select 1 from auth.identities i where i.user_id = caller and i.id <> ident.id) then
    raise exception 'This wallet is the only way into its own Arrow account, so it can''t move';
  end if;

  -- A wallet linked elsewhere moves only by its own signature, which this is.
  update public.sa_wallet_links set unlinked_at = now(), unlinked_by = c.user_id where address = addr and unlinked_at is null;
  insert into public.sa_wallet_links (address, user_id, message, signature) values (addr, c.user_id, p_message, lower(p_signature));
  update auth.identities set user_id = c.user_id, updated_at = now() where id = ident.id;
  update public.sa_wallet_link_codes set used_at = now(), address = addr where code = p_code;
  perform public.sa_wallet_providers(c.user_id);
  if temp then
    delete from auth.users where id = caller;
  else
    perform public.sa_wallet_providers(caller);
  end if;
  return jsonb_build_object('address', addr, 'user_id', c.user_id);
end $$;
revoke execute on function public.sa_wallet_link_finish(text, text, text) from public, anon, authenticated;
grant execute on function public.sa_wallet_link_finish(text, text, text) to authenticated;

-- Unlinking: the link closes (history stays) and Sign in with Ethereum stops
-- opening the account. An account always keeps another way in.
create or replace function public.sa_wallet_unlink(p_address text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid(); addr text := lower(coalesce(p_address, ''));
begin
  if not exists (select 1 from public.sa_wallet_links where address = addr and user_id = uid and unlinked_at is null) then
    raise exception 'That wallet isn''t linked to your account';
  end if;
  if not exists (select 1 from auth.identities i where i.user_id = uid and not (i.provider = 'web3' and lower(i.provider_id) = 'web3:ethereum:' || addr)) then
    raise exception 'This wallet is your only way to sign in. Add GitHub or email first.';
  end if;
  update public.sa_wallet_links set unlinked_at = now(), unlinked_by = uid where address = addr and user_id = uid and unlinked_at is null;
  delete from auth.identities where user_id = uid and provider = 'web3' and lower(provider_id) = 'web3:ethereum:' || addr;
  perform public.sa_wallet_providers(uid);
end $$;
revoke execute on function public.sa_wallet_unlink(text) from public, anon, authenticated;
grant execute on function public.sa_wallet_unlink(text) to authenticated;

-- Without the hook: the app removes the account GoTrue just made for a wallet
-- nobody linked (only a wallet identity, never joined).
create or replace function public.sa_wallet_discard() returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid();
begin
  if exists (select 1 from auth.identities where user_id = uid and provider <> 'web3')
     or not exists (select 1 from auth.identities where user_id = uid and provider = 'web3')
     or exists (select 1 from public.sa_members where user_id = uid) then
    raise exception 'Only an account made by an unlinked wallet can be discarded';
  end if;
  delete from auth.users where id = uid;
end $$;
revoke execute on function public.sa_wallet_discard() from public, anon, authenticated;
grant execute on function public.sa_wallet_discard() to authenticated;

-- GoTrue's before-user-created hook: a wallet account only for a signature
-- that carries a live link code. Everything else passes.
create or replace function public.sa_hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_code text;
begin
  if coalesce(event #>> '{user,app_metadata,provider}', '') <> 'web3' then
    return '{}'::jsonb;
  end if;
  v_code := substring(event::text from 'arrow-link-[0-9a-f]{24}');
  if v_code is not null and exists (
    select 1 from public.sa_wallet_link_codes c
    where c.code = v_code and c.used_at is null and c.created_at > now() - interval '10 minutes'
  ) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
    'message', 'No Arrow account has this wallet. Sign in with GitHub or email, then link it from Your Arrow.'));
end $$;
revoke execute on function public.sa_hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.sa_hook_before_user_created(jsonb) to supabase_auth_admin;

-- Joining refuses an account whose only way in is a wallet: a wallet opens
-- an Arrow account it's linked to, never one of its own. Otherwise as before
-- (20261024000000_sa_join_github_identity.sql).
create or replace function public.sa_join() returns public.sa_members language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  gh record;
  meta jsonb;
  mail text;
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
  select u.raw_user_meta_data, u.email into meta, mail from auth.users u where u.id = uid;
  if gh.github_id is not null and not exists (select 1 from public.sa_members where user_id = uid) then
    select g.github, g.role into grant_login, granted from public.sa_role_grants g
      where g.github_id = gh.github_id or (g.github_id is null and lower(g.github) = lower(gh.login))
      order by g.github_id is null
      limit 1;
  end if;
  insert into public.sa_members (user_id, display_name, avatar_url, github, role)
  values (
    uid,
    coalesce(gh.name, nullif(meta->>'full_name', ''), nullif(meta->>'name', ''), gh.login, split_part(mail, '@', 1)),
    gh.avatar,
    gh.login,
    coalesce(granted, 'member')
  )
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
