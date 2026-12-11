-- Growth and Ops' Work log (Gavin, Dec 11 2026). Trusted team members log
-- what they're taking on to solve a real problem (a one-off task, an ongoing
-- task, or a small project, each more than an hour or two): as an intention,
-- while it's under way, or once it's done, and keep it updated. Each week the
-- Senate review goes through what's new and pays for it (retroactive
-- compensation), or asks to talk it over and refine it.
--
-- Who sees it: the trusted circle (core and leads) for now. A lead opens it
-- to everyone once the process settles (sa_growth_work_set_public); that only
-- widens who reads it: logging stays with the trusted circle.
-- Who reviews: a lead, until the Senate has its own role in the workspace.
--
-- Two tables, both written only through the functions below:
--   sa_growth_work          an entry: what, kind, stage, ask, where it is with the review
--   sa_growth_work_updates  its history: the owner's notes and stage moves, the review's notes and payments
-- Limits: 200 characters a title, 10,000 a description or note; 20 entries a day per account.

create table if not exists public.sa_growth_settings (
  id boolean primary key default true check (id),
  public boolean not null default false,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null
);
insert into public.sa_growth_settings (id) values (true) on conflict (id) do nothing;
alter table public.sa_growth_settings enable row level security;
drop policy if exists "sa public read" on public.sa_growth_settings;
create policy "sa public read" on public.sa_growth_settings for select to anon, authenticated using (true);
revoke all on public.sa_growth_settings from anon, authenticated;
grant select on public.sa_growth_settings to anon, authenticated;

create table if not exists public.sa_growth_work (
  id text primary key,
  author_id uuid references auth.users (id) on delete set null,
  title text not null,
  body text not null,
  kind text not null check (kind in ('one-off', 'ongoing', 'project')),
  stage text not null check (stage in ('planned', 'doing', 'done')),
  hours numeric check (hours is null or (hours > 0 and hours <= 10000)),
  ask_usd numeric check (ask_usd is null or (ask_usd > 0 and ask_usd <= 1000000)),
  review text not null default 'waiting' check (review in ('waiting', 'talk', 'paid')),
  paid_usd numeric not null default 0 check (paid_usd >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The form's retry key: a save whose answer was lost, sent again, isn't logged twice.
  client_key text
);
create index if not exists sa_growth_work_author on public.sa_growth_work (author_id, created_at);
create index if not exists sa_growth_work_review on public.sa_growth_work (review, updated_at);
create unique index if not exists sa_growth_work_client_key on public.sa_growth_work (author_id, client_key) where client_key is not null;

create table if not exists public.sa_growth_work_updates (
  id bigint generated always as identity primary key,
  work_id text not null references public.sa_growth_work (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  -- true for the review's notes and payments.
  senate boolean not null default false,
  body text not null default '',
  -- What the update did besides its note: the stage it moved to, or what it paid.
  stage text check (stage is null or stage in ('planned', 'doing', 'done')),
  paid_usd numeric check (paid_usd is null or paid_usd > 0),
  created_at timestamptz not null default now()
);
create index if not exists sa_growth_work_updates_work on public.sa_growth_work_updates (work_id, created_at);

-- Helpers (internal) -----------------------------------------------------
-- Whether the signed-in account may read the log: the trusted circle, or anyone once it's public.
create or replace function public.sa_growth_can_read() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.sa_registry_role(), '') in ('core', 'lead')
      or coalesce((select public from public.sa_growth_settings where id), false)
$$;
revoke execute on function public.sa_growth_can_read() from public, anon, authenticated;
grant execute on function public.sa_growth_can_read() to anon, authenticated;

-- Trimmed text, null when empty, with a readable error when too long.
create or replace function public.sa_growth_text(p text, what text, most int) returns text language plpgsql immutable set search_path = public, pg_temp as $$
declare t text := nullif(btrim(coalesce(p, ''), E' \t\r\n'), '');
begin
  if t is not null and length(t) > most then raise exception 'Keep % under % characters', what, to_char(most, 'FM999,999'); end if;
  return t;
end $$;
revoke execute on function public.sa_growth_text(text, text, int) from public, anon, authenticated;

alter table public.sa_growth_work enable row level security;
drop policy if exists "sa growth read" on public.sa_growth_work;
create policy "sa growth read" on public.sa_growth_work for select to anon, authenticated using (public.sa_growth_can_read());
revoke all on public.sa_growth_work from anon, authenticated;
grant select on public.sa_growth_work to anon, authenticated;

alter table public.sa_growth_work_updates enable row level security;
drop policy if exists "sa growth read" on public.sa_growth_work_updates;
create policy "sa growth read" on public.sa_growth_work_updates for select to anon, authenticated using (public.sa_growth_can_read());
revoke all on public.sa_growth_work_updates from anon, authenticated;
grant select on public.sa_growth_work_updates to anon, authenticated;
revoke all on sequence public.sa_growth_work_updates_id_seq from public, anon, authenticated;

insert into public.sa_counters (name, value) values ('growth_work', 0) on conflict (name) do nothing;

-- Writes -----------------------------------------------------------------
-- Logging something you're taking on. Returns its id (G-1, G-2, …).
create or replace function public.sa_growth_work_log(
  p_title text, p_body text, p_kind text, p_stage text, p_hours numeric default null, p_ask numeric default null, p_key text default null
) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_team();
  t text := public.sa_growth_text(p_title, 'a title', 200);
  b text := public.sa_growth_text(p_body, 'a description', 10000);
  wid text;
begin
  if p_key is not null then
    select id into wid from public.sa_growth_work where author_id = uid and client_key = p_key;
    if wid is not null then return wid; end if;
  end if;
  if t is null then raise exception 'Say what you''re taking on'; end if;
  if b is null then raise exception 'Say what the problem is and what you''re doing about it'; end if;
  if p_kind is null or p_kind not in ('one-off', 'ongoing', 'project') then raise exception 'Pick a kind: one-off task, ongoing task or small project'; end if;
  if p_stage is null or p_stage not in ('planned', 'doing', 'done') then raise exception 'Pick where it''s at: planned, in progress or done'; end if;
  if p_hours is not null and (p_hours <= 0 or p_hours > 10000) then raise exception 'Hours should be a number above zero'; end if;
  if p_ask is not null and (p_ask <= 0 or p_ask > 1000000) then raise exception 'What it''s worth should be an amount above zero'; end if;
  if (select count(*) from public.sa_growth_work where author_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s 20 entries today; log the rest tomorrow';
  end if;
  insert into public.sa_growth_work (id, author_id, title, body, kind, stage, hours, ask_usd, client_key)
  values ('G-' || public.sa_next('growth_work'), uid, t, b, p_kind, p_stage, p_hours, p_ask, p_key)
  on conflict (author_id, client_key) where client_key is not null do nothing
  returning id into wid;
  if wid is null then select id into wid from public.sa_growth_work where author_id = uid and client_key = p_key; end if;
  return wid;
end $$;
revoke execute on function public.sa_growth_work_log(text, text, text, text, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.sa_growth_work_log(text, text, text, text, numeric, numeric, text) to authenticated;

-- The owner's update: a note, a new stage, or both. Anything new goes back to the next review.
create or replace function public.sa_growth_work_update(p_id text, p_body text, p_stage text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_team();
  b text := public.sa_growth_text(p_body, 'an update', 10000);
  w public.sa_growth_work;
  moved boolean;
begin
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.author_id is distinct from uid then raise exception 'Only the person who logged it can update it' using errcode = '42501'; end if;
  if w.review = 'paid' then raise exception 'This one is paid; log what comes next as a new entry'; end if;
  if p_stage is null or p_stage not in ('planned', 'doing', 'done') then raise exception 'Pick where it''s at: planned, in progress or done'; end if;
  moved := p_stage <> w.stage;
  if b is null and not moved then raise exception 'Add a note or change where it''s at'; end if;
  insert into public.sa_growth_work_updates (work_id, author_id, body, stage) values (p_id, uid, coalesce(b, ''), case when moved then p_stage end);
  update public.sa_growth_work set stage = p_stage, review = 'waiting', updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_growth_work_update(text, text, text) from public, anon, authenticated;
grant execute on function public.sa_growth_work_update(text, text, text) to authenticated;

-- The review pays for it, with an optional note.
create or replace function public.sa_growth_work_pay(p_id text, p_usd numeric, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_lead();
  n text := public.sa_growth_text(p_note, 'a note', 10000);
  w public.sa_growth_work;
begin
  if p_usd is null or p_usd <= 0 or p_usd > 1000000 then raise exception 'Pay an amount above zero'; end if;
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.review = 'paid' then raise exception 'This one is already paid'; end if;
  insert into public.sa_growth_work_updates (work_id, author_id, senate, body, paid_usd)
  values (p_id, uid, true, coalesce(n, 'Paid $' || to_char(p_usd, 'FM999,999,990.##') || '.'), p_usd);
  update public.sa_growth_work set review = 'paid', paid_usd = paid_usd + p_usd, updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_growth_work_pay(text, numeric, text) from public, anon, authenticated;
grant execute on function public.sa_growth_work_pay(text, numeric, text) to authenticated;

-- The review asks to talk it over, saying what about.
create or replace function public.sa_growth_work_talk(p_id text, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_lead();
  n text := public.sa_growth_text(p_note, 'a note', 10000);
  w public.sa_growth_work;
begin
  if n is null then raise exception 'Say what to talk over'; end if;
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.review = 'paid' then raise exception 'This one is already paid'; end if;
  insert into public.sa_growth_work_updates (work_id, author_id, senate, body) values (p_id, uid, true, n);
  update public.sa_growth_work set review = 'talk', updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_growth_work_talk(text, text) from public, anon, authenticated;
grant execute on function public.sa_growth_work_talk(text, text) to authenticated;

-- A lead opens the log to everyone (or closes it to the trusted circle again).
create or replace function public.sa_growth_work_set_public(p_on boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_require_lead();
begin
  update public.sa_growth_settings set public = coalesce(p_on, false), changed_at = now(), changed_by = uid where id;
end $$;
revoke execute on function public.sa_growth_work_set_public(boolean) from public, anon, authenticated;
grant execute on function public.sa_growth_work_set_public(boolean) to authenticated;
