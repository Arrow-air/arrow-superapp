-- The discussion under each proposal (Thomas, Dec 7 2026: "Can we add markdown
-- formatting to the DAO governance proposals? And also some comments or
-- discussion under each proposal"). Comments are Markdown, like proposal
-- bodies; the database keeps the text as written and the app renders both the
-- same safe way (src/lib/markdown.ts).
--
-- Any member comments, or replies under a comment. The author edits or
-- deletes their own; a lead removes anyone's, saying why (the reason shows in
-- its place). As with the workspace's threads (sa_delete_comment,
-- sa_edit_comment): a deleted comment keeps its place for the replies under it
-- but loses its words and its author; the original goes to
-- sa_proposal_deleted_comments, and every earlier version of an edited comment
-- to sa_proposal_comment_edits. Nothing reads those two through the API.
--
-- Comments never touch the vote: sa_proposals, its weights, ballots and tally
-- are unchanged, and so are the copies in Arrow-air/dao-votes.
--
-- Writes go through the three functions below. Limits: 10,000 characters a
-- comment, 20 comments in any ten minutes per account.

create table if not exists public.sa_proposal_comments (
  id text primary key,
  proposal_id text not null references public.sa_proposals (id) on delete cascade,
  parent_id text references public.sa_proposal_comments (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  body text not null default '',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  -- true when a lead removed someone else's comment; remove_reason is what they said.
  removed boolean not null default false,
  remove_reason text,
  -- The draft's retry key: a save whose answer was lost, sent again, isn't posted twice.
  client_key text
);
create index if not exists sa_proposal_comments_proposal on public.sa_proposal_comments (proposal_id, created_at);
create index if not exists sa_proposal_comments_parent on public.sa_proposal_comments (parent_id);
create index if not exists sa_proposal_comments_author on public.sa_proposal_comments (author_id, created_at);
create unique index if not exists sa_proposal_comments_client_key on public.sa_proposal_comments (author_id, client_key) where client_key is not null;
alter table public.sa_proposal_comments enable row level security;
drop policy if exists "sa public read" on public.sa_proposal_comments;
create policy "sa public read" on public.sa_proposal_comments for select to anon, authenticated using (true);
revoke all on public.sa_proposal_comments from anon, authenticated;
grant select on public.sa_proposal_comments to anon, authenticated;

create table if not exists public.sa_proposal_comment_edits (
  id bigint generated always as identity primary key,
  comment_id text not null references public.sa_proposal_comments (id) on delete cascade,
  proposal_id text not null,
  body text not null,
  written_at timestamptz not null,
  replaced_at timestamptz not null default now(),
  replaced_by uuid references auth.users (id) on delete set null
);
create index if not exists sa_proposal_comment_edits_comment on public.sa_proposal_comment_edits (comment_id);
alter table public.sa_proposal_comment_edits enable row level security;
revoke all on public.sa_proposal_comment_edits from anon, authenticated;

create table if not exists public.sa_proposal_deleted_comments (
  id text primary key references public.sa_proposal_comments (id) on delete cascade,
  proposal_id text not null,
  body text not null,
  author_id uuid,
  deleted_at timestamptz not null default now(),
  deleted_by uuid references auth.users (id) on delete set null,
  reason text
);
alter table public.sa_proposal_deleted_comments enable row level security;
revoke all on public.sa_proposal_deleted_comments from anon, authenticated;

-- A comment as kept: as written, less blank lines at the start and whitespace
-- at the end (spaces at the start of a line can be Markdown).
create or replace function public.sa_comment_text(p text) returns text language sql immutable set search_path = public, pg_temp as $$
  select regexp_replace(regexp_replace(coalesce(p, ''), '^([ \t]*\r?\n)+', ''), '\s+$', '')
$$;
revoke execute on function public.sa_comment_text(text) from public, anon, authenticated;

-- A new comment on a proposal, or a reply under one of its comments.
create or replace function public.sa_proposal_comment(p_id text, p_body text, p_parent text default null, p_key text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  b text := public.sa_comment_text(p_body);
  cid text;
begin
  if p_key is not null then
    select id into cid from public.sa_proposal_comments where author_id = uid and client_key = p_key;
    if cid is not null then return cid; end if;
  end if;
  if not exists (select 1 from public.sa_members where user_id = uid) then raise exception 'Join the workspace first'; end if;
  if length(btrim(b, E' \t\r\n')) = 0 then raise exception 'Say something first'; end if;
  if length(b) > 10000 then raise exception 'Keep a comment under 10,000 characters'; end if;
  if not exists (select 1 from public.sa_proposals where id = p_id) then raise exception 'No such proposal'; end if;
  if p_parent is not null and not exists (
    select 1 from public.sa_proposal_comments where id = p_parent and proposal_id = p_id and deleted_at is null) then
    raise exception 'That comment isn''t on % (or was deleted)', p_id;
  end if;
  if (select count(*) from public.sa_proposal_comments where author_id = uid and created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'That''s 20 comments in ten minutes; give it a few minutes';
  end if;
  insert into public.sa_proposal_comments (id, proposal_id, parent_id, author_id, body, client_key)
  values ('pc' || replace(gen_random_uuid()::text, '-', ''), p_id, p_parent, uid, b, p_key)
  on conflict (author_id, client_key) where client_key is not null do nothing
  returning id into cid;
  -- The same key sent twice at once: the first one's comment.
  if cid is null then select id into cid from public.sa_proposal_comments where author_id = uid and client_key = p_key; end if;
  return cid;
end $$;
revoke execute on function public.sa_proposal_comment(text, text, text, text) from public, anon, authenticated;
grant execute on function public.sa_proposal_comment(text, text, text, text) to authenticated;

-- Editing your own comment. It shows as edited; the earlier text is kept, privately.
create or replace function public.sa_proposal_comment_edit(p_comment text, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  b text := public.sa_comment_text(p_body);
  c public.sa_proposal_comments;
begin
  if length(btrim(b, E' \t\r\n')) = 0 then raise exception 'Say something first'; end if;
  if length(b) > 10000 then raise exception 'Keep a comment under 10,000 characters'; end if;
  select * into c from public.sa_proposal_comments where id = p_comment and deleted_at is null for update;
  if c.id is null then raise exception 'No such comment'; end if;
  if c.author_id is distinct from uid then raise exception 'You can only edit your own comments' using errcode = '42501'; end if;
  if b = c.body then return; end if;
  insert into public.sa_proposal_comment_edits (comment_id, proposal_id, body, written_at, replaced_by)
  values (c.id, c.proposal_id, c.body, coalesce(c.edited_at, c.created_at), uid);
  update public.sa_proposal_comments set body = b, edited_at = now() where id = p_comment;
end $$;
revoke execute on function public.sa_proposal_comment_edit(text, text) from public, anon, authenticated;
grant execute on function public.sa_proposal_comment_edit(text, text) to authenticated;

-- Deleting your own comment, or (a lead) removing anyone's, saying why.
create or replace function public.sa_proposal_comment_delete(p_comment text, p_reason text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid();
  c public.sa_proposal_comments;
  own boolean;
  why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into c from public.sa_proposal_comments where id = p_comment and deleted_at is null for update;
  if c.id is null then raise exception 'No such comment'; end if;
  own := c.author_id is not distinct from uid;
  if not own and public.sa_role() <> 'lead' then raise exception 'You can only delete your own comments' using errcode = '42501'; end if;
  if not own and why is null then raise exception 'Say why you''re removing it'; end if;
  if length(coalesce(why, '')) > 200 then raise exception 'Keep the reason under 200 characters'; end if;
  insert into public.sa_proposal_deleted_comments (id, proposal_id, body, author_id, deleted_by, reason)
  values (c.id, c.proposal_id, c.body, c.author_id, uid, why);
  update public.sa_proposal_comments
  set deleted_at = now(), removed = not own, remove_reason = case when own then null else why end,
      body = '', author_id = null, edited_at = null, client_key = null
  where id = p_comment;
end $$;
revoke execute on function public.sa_proposal_comment_delete(text, text) from public, anon, authenticated;
grant execute on function public.sa_proposal_comment_delete(text, text) to authenticated;
