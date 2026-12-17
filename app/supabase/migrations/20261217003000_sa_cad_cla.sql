-- Arrow's Contributor License Agreement, accepted in the app.
--
-- Decision d-90416 (Thomas, Dec 16): "Submit through Arrow" (the Arrow Shared CAD
-- bot opens the pull request, no GitHub account needed) is open to signed-in Arrow
-- members who have accepted Arrow's CLA in the app. The acceptance is recorded on
-- their account, and the app server checks it before it opens a pull request.
--
-- The agreement text is pinned in the app: app/src/modules/cad/cla/arrow-cla.md,
-- with its source and SHA-256 in cla.json next to it. An acceptance names the exact
-- text by that hash. A later change to the text is a new migration that replaces
-- the accepted hash below; earlier acceptances stay as they were signed.
--
-- Hardening (Dec 13 breach): default privileges give anon and authenticated every
-- privilege on a new public table, so this revokes them all and grants back only a
-- select for authenticated, limited by RLS to the person's own rows. Writes happen
-- only through sa_cad_accept_cla (security definer). No views.

create table public.sa_cad_cla_acceptances (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- SHA-256 of the agreement text the person was shown (arrow-cla.md).
  cla_sha256 text not null check (cla_sha256 ~ '^[0-9a-f]{64}$'),
  -- The signature block: their full name, and an entity and title when they
  -- sign on behalf of one.
  full_name text not null check (char_length(full_name) between 1 and 200),
  entity text check (entity is null or char_length(entity) between 1 and 200),
  accepted_at timestamptz not null default now(),
  unique (user_id, cla_sha256)
);

comment on table public.sa_cad_cla_acceptances is
  'Acceptances of Arrow''s CLA in the app (Shared CAD, decision d-90416). Owner-only reads; writes only through sa_cad_accept_cla.';

alter table public.sa_cad_cla_acceptances enable row level security;
revoke all on table public.sa_cad_cla_acceptances from public, anon, authenticated;
grant select on table public.sa_cad_cla_acceptances to authenticated;

create policy "own acceptances" on public.sa_cad_cla_acceptances
  for select to authenticated
  using (user_id = auth.uid());

-- Records that the signed-in person accepts the agreement text with this SHA-256,
-- signing with their full name (and an entity and title, if any). Accepting the
-- same text again keeps the first record. Returns the record.
create or replace function public.sa_cad_accept_cla(p_sha256 text, p_full_name text, p_entity text default null)
returns public.sa_cad_cla_acceptances
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- The agreement text the app shows today (cla.json "sha256").
  current_sha256 constant text := '301c134bbc45ceb60c870ff83367b1a84922193e2b753eae96ccf54adb64f31f';
  uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_full_name, ''));
  v_entity text := nullif(btrim(coalesce(p_entity, '')), '');
  accepted public.sa_cad_cla_acceptances;
begin
  if uid is null then
    raise exception 'Sign in to Arrow to accept the agreement.' using errcode = '42501';
  end if;
  if p_sha256 is distinct from current_sha256 then
    raise exception 'This agreement text is out of date. Reload the page and read the current one.' using errcode = '22023';
  end if;
  if v_name = '' or char_length(v_name) > 200 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Enter your full name (up to 200 characters).' using errcode = '22023';
  end if;
  if v_entity is not null and (char_length(v_entity) > 200 or v_entity ~ '[[:cntrl:]]') then
    raise exception 'Shorten the entity name and title to 200 characters.' using errcode = '22023';
  end if;

  insert into public.sa_cad_cla_acceptances (user_id, cla_sha256, full_name, entity)
  values (uid, current_sha256, v_name, v_entity)
  on conflict (user_id, cla_sha256) do nothing
  returning * into accepted;

  if accepted.user_id is null then
    select * into accepted
    from public.sa_cad_cla_acceptances
    where user_id = uid and cla_sha256 = current_sha256;
  end if;
  return accepted;
end
$$;

revoke execute on function public.sa_cad_accept_cla(text, text, text) from public, anon;
grant execute on function public.sa_cad_accept_cla(text, text, text) to authenticated;
