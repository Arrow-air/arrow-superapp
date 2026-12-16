-- "I'll take this" (Gavin, Dec 14): a member claims a piece of shared upkeep,
-- a thread nobody has answered, a support message, or a pull request waiting
-- for review, so everyone sees someone is on it and nobody doubles up. A claim
-- lapses after three days, so nothing sits behind a name that went quiet.
-- One claim per thing; members read them all; writes only through sa_claim
-- and sa_release.

create table if not exists public.sa_claims (
  kind text not null check (kind in ('thread', 'support', 'review')),
  ref text not null check (length(ref) between 1 and 120),
  user_id uuid not null references public.sa_members (user_id) on delete cascade,
  claimed_at timestamptz not null default now(),
  until timestamptz not null,
  primary key (kind, ref),
  check (until > claimed_at)
);
create index if not exists sa_claims_user on public.sa_claims (user_id);

alter table public.sa_claims enable row level security;
revoke all on public.sa_claims from anon, authenticated;
grant select on public.sa_claims to authenticated;
drop policy if exists "sa claims read" on public.sa_claims;
create policy "sa claims read" on public.sa_claims for select to authenticated
  using (exists (select 1 from public.sa_members m where m.user_id = auth.uid()));

-- Claims it for the caller for three days, or renews their own claim. Refused
-- while someone else's claim still holds; a lapsed one is taken over.
create or replace function public.sa_claim(p_kind text, p_ref text) returns public.sa_claims language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  cur public.sa_claims;
  row public.sa_claims;
begin
  if not exists (select 1 from public.sa_members where user_id = uid) then
    raise exception 'Join the workspace first' using errcode = '42501';
  end if;
  select * into cur from public.sa_claims where kind = p_kind and ref = p_ref for update;
  if found and cur.user_id <> uid and cur.until > now() then
    raise exception '% is already on it', coalesce((select display_name from public.sa_members where user_id = cur.user_id), 'Someone')
      using errcode = '23505';
  end if;
  insert into public.sa_claims (kind, ref, user_id, claimed_at, until)
  values (p_kind, p_ref, uid, now(), now() + interval '3 days')
  on conflict (kind, ref) do update set user_id = excluded.user_id, claimed_at = excluded.claimed_at, until = excluded.until
  returning * into row;
  return row;
end $$;

-- Lets it go: your own claim, or anyone's for a lead.
create or replace function public.sa_release(p_kind text, p_ref text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid();
begin
  delete from public.sa_claims
   where kind = p_kind and ref = p_ref and (user_id = uid or public.sa_role() = 'lead');
end $$;

revoke all on function public.sa_claim(text, text) from public, anon;
revoke all on function public.sa_release(text, text) from public, anon;
grant execute on function public.sa_claim(text, text) to authenticated;
grant execute on function public.sa_release(text, text) to authenticated;
