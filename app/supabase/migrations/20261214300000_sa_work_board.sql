-- The Work board (Gavin, Dec 14): Growth and Ops' Work log
-- (20261211200000_sa_growth_work.sql) becomes Arrow-wide. An entry belongs to
-- a project, or to 'arrow' for Arrow-wide upkeep; carries the level its author
-- suggests, their USDC/ARROW blend and any expenses; and the weekly Senate
-- review sets its AIP-004 level and pays hours × that level's rate, the ARROW
-- part ×1.5, expenses at cost. The review can also back an idea up front, or
-- say not for now ('declined'), which the author's next update sends back.
-- AIP-004: https://github.com/Arrow-air/dao-aips/blob/main/AIPs/AIP-004.md

alter table public.sa_growth_work
  add column if not exists project text not null default 'growth',
  add column if not exists suggest_level int,
  add column if not exists arrow_pct int not null default 10,
  add column if not exists expense_usd numeric,
  add column if not exists expense_note text,
  add column if not exists backed boolean not null default false,
  add column if not exists level int,
  add column if not exists paid_hours numeric,
  add column if not exists paid_arrow numeric not null default 0,
  add column if not exists paid_price numeric,
  add column if not exists paid_value_usd numeric,
  add column if not exists paid_expenses numeric not null default 0,
  -- Where it came from (Gavin, Dec 15: "link claims to entries"): the claimed
  -- thread, support message or pull request review it was logged from, so the
  -- claim shows the entry and nothing is logged twice.
  add column if not exists source_kind text,
  add column if not exists source_ref text,
  add column if not exists source_url text,
  add column if not exists source_label text;

alter table public.sa_growth_work drop constraint if exists sa_growth_work_kind_check;
alter table public.sa_growth_work add constraint sa_growth_work_kind_check check (kind in ('upkeep', 'one-off', 'ongoing', 'project'));
alter table public.sa_growth_work drop constraint if exists sa_growth_work_review_check;
alter table public.sa_growth_work add constraint sa_growth_work_review_check check (review in ('waiting', 'talk', 'declined', 'paid'));
alter table public.sa_growth_work drop constraint if exists sa_work_project_check;
alter table public.sa_growth_work add constraint sa_work_project_check check (project in ('arrow', 'quiver', 'spearhead', 'caribou', 'longshot', 'community', 'dao', 'growth'));
alter table public.sa_growth_work drop constraint if exists sa_work_levels_check;
alter table public.sa_growth_work add constraint sa_work_levels_check check ((suggest_level is null or suggest_level between 1 and 5) and (level is null or level between 1 and 5));
alter table public.sa_growth_work drop constraint if exists sa_work_blend_check;
alter table public.sa_growth_work add constraint sa_work_blend_check check (arrow_pct between 10 and 100 and arrow_pct % 5 = 0);
alter table public.sa_growth_work drop constraint if exists sa_work_expense_check;
alter table public.sa_growth_work add constraint sa_work_expense_check check (expense_usd is null or (expense_usd > 0 and expense_usd <= 100000));
create index if not exists sa_growth_work_project on public.sa_growth_work (project, updated_at);
alter table public.sa_growth_work drop constraint if exists sa_work_source_check;
alter table public.sa_growth_work add constraint sa_work_source_check check (
  (source_kind is null and source_ref is null and source_url is null and source_label is null)
  or (source_kind in ('thread', 'support', 'review') and source_ref is not null and length(source_ref) <= 200
      and (source_url is null or (source_url ~ '^https://' and length(source_url) <= 500)) and (source_label is null or length(source_label) <= 200)));
-- One entry per thing: a second log of the same review is refused, with the first's id.
create unique index if not exists sa_growth_work_source on public.sa_growth_work (source_kind, source_ref) where source_ref is not null;

-- AIP-004's hourly rate for a level.
create or replace function public.sa_work_rate(p_level int) returns numeric language sql immutable set search_path = public, pg_temp as $$
  select case p_level when 1 then 19 when 2 then 34 when 3 then 48 when 4 then 64 when 5 then 75 end::numeric
$$;
revoke execute on function public.sa_work_rate(int) from public, anon, authenticated;

-- Logging work. Returns its id (G-1, G-2, …).
-- Without the source (an earlier draft of this file), so a re-run leaves no overload behind.
drop function if exists public.sa_work_log(text, text, text, text, text, numeric, int, int, numeric, text, text);
create or replace function public.sa_work_log(
  p_title text, p_body text, p_project text, p_kind text, p_stage text, p_hours numeric default null,
  p_suggest int default null, p_arrow_pct int default 10, p_expense numeric default null, p_expense_note text default null, p_key text default null,
  p_source_kind text default null, p_source_ref text default null, p_source_url text default null, p_source_label text default null
) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  t text := public.sa_growth_text(p_title, 'a title', 200);
  b text := public.sa_growth_text(p_body, 'a description', 10000);
  en text := public.sa_growth_text(p_expense_note, 'what the expenses were for', 1000);
  wid text;
begin
  if p_key is not null then
    select id into wid from public.sa_growth_work where author_id = uid and client_key = p_key;
    if wid is not null then return wid; end if;
  end if;
  if t is null then raise exception 'Say what you did or are doing'; end if;
  if b is null then raise exception 'Say what the problem is and what you did about it'; end if;
  if p_project is null or p_project not in ('arrow', 'quiver', 'spearhead', 'caribou', 'longshot', 'community', 'dao', 'growth') then raise exception 'Pick a project, or Arrow-wide'; end if;
  if p_kind is null or p_kind not in ('upkeep', 'one-off', 'ongoing', 'project') then raise exception 'Pick a kind: upkeep, one-off task, ongoing task or micro project'; end if;
  if p_stage is null or p_stage not in ('planned', 'doing', 'done') then raise exception 'Pick where it''s at: idea, in progress or done'; end if;
  if p_hours is not null and (p_hours <= 0 or p_hours > 10000) then raise exception 'Hours should be a number above zero'; end if;
  if p_suggest is not null and p_suggest not between 1 and 5 then raise exception 'A level is 1 to 5'; end if;
  if p_arrow_pct is null or p_arrow_pct not between 10 and 100 or p_arrow_pct % 5 <> 0 then raise exception 'The ARROW share is 10%% to 100%%, in steps of 5'; end if;
  if p_expense is not null and (p_expense <= 0 or p_expense > 100000) then raise exception 'Expenses should be an amount above zero'; end if;
  if p_expense is not null and en is null then raise exception 'Say what the expenses were for'; end if;
  if (p_source_kind is null) <> (p_source_ref is null) then raise exception 'A source needs both its kind and what it is'; end if;
  if p_source_kind is not null and p_source_kind not in ('thread', 'support', 'review') then raise exception 'A source is a thread, a support message or a review'; end if;
  if p_source_url is not null and p_source_url !~ '^https://' then raise exception 'A source link starts with https://'; end if;
  if p_source_ref is not null then
    select id into wid from public.sa_growth_work where source_kind = p_source_kind and source_ref = p_source_ref;
    if wid is not null then raise exception 'Already logged as %', wid; end if;
  end if;
  if (select count(*) from public.sa_growth_work where author_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'That''s 20 entries today; log the rest tomorrow';
  end if;
  insert into public.sa_growth_work (id, author_id, title, body, project, kind, stage, hours, suggest_level, arrow_pct, expense_usd, expense_note, client_key,
    source_kind, source_ref, source_url, source_label)
  values ('G-' || public.sa_next('growth_work'), uid, t, b, p_project, p_kind, p_stage, p_hours, p_suggest, p_arrow_pct, p_expense, en, p_key,
    p_source_kind, left(p_source_ref, 200), p_source_url, left(nullif(btrim(p_source_label), ''), 200))
  on conflict (author_id, client_key) where client_key is not null do nothing
  returning id into wid;
  if wid is null then select id into wid from public.sa_growth_work where author_id = uid and client_key = p_key; end if;
  return wid;
end $$;
revoke execute on function public.sa_work_log(text, text, text, text, text, numeric, int, int, numeric, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.sa_work_log(text, text, text, text, text, numeric, int, int, numeric, text, text, text, text, text, text) to authenticated;

-- The author's update: a note, a new stage, new hours, or any of them. Anything new goes back to the next review.
create or replace function public.sa_work_update(p_id text, p_body text, p_stage text, p_hours numeric default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  b text := public.sa_growth_text(p_body, 'an update', 10000);
  w public.sa_growth_work;
  moved boolean;
begin
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.author_id is distinct from uid then raise exception 'Only the person who logged it can update it' using errcode = '42501'; end if;
  if w.review = 'paid' then raise exception 'This one is paid; log what comes next as a new entry'; end if;
  if p_stage is null or p_stage not in ('planned', 'doing', 'done') then raise exception 'Pick where it''s at: idea, in progress or done'; end if;
  if p_hours is not null and (p_hours <= 0 or p_hours > 10000) then raise exception 'Hours should be a number above zero'; end if;
  moved := p_stage <> w.stage;
  if b is null and not moved and p_hours is not distinct from w.hours then raise exception 'Add a note, or change where it''s at or the hours'; end if;
  insert into public.sa_growth_work_updates (work_id, author_id, body, stage) values (p_id, uid, coalesce(b, ''), case when moved then p_stage end);
  update public.sa_growth_work set stage = p_stage, hours = coalesce(p_hours, hours), review = 'waiting', updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_work_update(text, text, text, numeric) from public, anon, authenticated;
grant execute on function public.sa_work_update(text, text, text, numeric) to authenticated;

-- The review pays: the level, the hours it counts, the ARROW price used, and whether to repay expenses.
create or replace function public.sa_work_pay(p_id text, p_level int, p_hours numeric, p_price numeric, p_expenses boolean default true, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_lead();
  n text := public.sa_growth_text(p_note, 'a note', 10000);
  w public.sa_growth_work;
  v numeric; usdc numeric; arw numeric; ex numeric;
begin
  if p_level is null or p_level not between 1 and 5 then raise exception 'Pick a level, 1 to 5'; end if;
  if p_hours is null or p_hours <= 0 or p_hours > 10000 then raise exception 'Hours should be a number above zero'; end if;
  if p_price is null or p_price <= 0 or p_price > 1000 then raise exception 'The ARROW price should be above zero'; end if;
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.review = 'paid' then raise exception 'This one is already paid'; end if;
  v := p_hours * public.sa_work_rate(p_level);
  usdc := round(v * (100 - w.arrow_pct) / 100, 2);
  arw := round(v * w.arrow_pct / 100 / p_price * 1.5, 2);
  ex := case when coalesce(p_expenses, true) then coalesce(w.expense_usd, 0) else 0 end;
  insert into public.sa_growth_work_updates (work_id, author_id, senate, body, paid_usd)
  values (p_id, uid, true,
    'Level ' || p_level || ', ' || to_char(p_hours, 'FM99990.##') || ' h: $' || to_char(usdc, 'FM999,999,990.00') || ' USDC and ' || to_char(arw, 'FM999,999,990') || ' ARROW'
      || case when ex > 0 then ', plus $' || to_char(ex, 'FM999,990.00') || ' expenses' else '' end || '.' || coalesce(' ' || n, ''),
    nullif(usdc + ex, 0));
  update public.sa_growth_work set review = 'paid', level = p_level, paid_hours = p_hours, paid_price = p_price, paid_value_usd = v,
    paid_usd = usdc, paid_arrow = arw, paid_expenses = ex, updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_work_pay(text, int, numeric, numeric, boolean, text) from public, anon, authenticated;
grant execute on function public.sa_work_pay(text, int, numeric, numeric, boolean, text) to authenticated;

-- Not for now, saying why.
create or replace function public.sa_work_decline(p_id text, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_lead();
  n text := public.sa_growth_text(p_note, 'a note', 10000);
  w public.sa_growth_work;
begin
  if n is null then raise exception 'Say why not for now'; end if;
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.review = 'paid' then raise exception 'This one is already paid'; end if;
  insert into public.sa_growth_work_updates (work_id, author_id, senate, body) values (p_id, uid, true, 'Not for now: ' || n);
  update public.sa_growth_work set review = 'declined', updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_work_decline(text, text) from public, anon, authenticated;
grant execute on function public.sa_work_decline(text, text) to authenticated;

-- Back an idea up front: go ahead, the Senate expects to fund it once it's done.
create or replace function public.sa_work_back(p_id text, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_require_lead();
  n text := public.sa_growth_text(p_note, 'a note', 10000);
  w public.sa_growth_work;
begin
  select * into w from public.sa_growth_work where id = p_id for update;
  if w.id is null then raise exception 'No such entry'; end if;
  if w.review = 'paid' then raise exception 'This one is already paid'; end if;
  if w.backed then raise exception 'This one is already backed'; end if;
  insert into public.sa_growth_work_updates (work_id, author_id, senate, body) values (p_id, uid, true, 'Backed: ' || coalesce(n, 'go ahead.'));
  update public.sa_growth_work set backed = true, updated_at = now() where id = p_id;
end $$;
revoke execute on function public.sa_work_back(text, text) from public, anon, authenticated;
grant execute on function public.sa_work_back(text, text) to authenticated;

-- Open to every member (Gavin, Dec 17): any signed-in account reads the board
-- and logs work (sa_work_log and sa_work_update above take any account, not
-- just the team). Nothing pays out from the board itself: the Senate reviews
-- each entry by hand every week. sa_growth_settings.public no longer gates it.
create or replace function public.sa_growth_can_read() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
$$;
revoke execute on function public.sa_growth_can_read() from public, anon, authenticated;
grant execute on function public.sa_growth_can_read() to anon, authenticated;
