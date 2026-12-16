-- Shared CAD drafts kept on the person's Arrow account (d-70466, Dec 16): private to their
-- owner, one per section, on any device. A draft holds only the SolidCraft design JSON; imported
-- geometry stays referenced by its SHA-256 (blobs/<sha>.step), never embedded. GitHub stays the
-- design history: a draft is not a revision, and nothing here is public until its owner opens a
-- pull request from it. Signed-out drafts stay in the browser (app/src/modules/cad/GitDraft.ts).
--
-- Hardening (Dec 13 breach): default privileges grant anon and authenticated everything on a new
-- public table, so this revokes all of it, then grants authenticated only the four commands the
-- owner-only policies allow. anon gets nothing. No views.
-- Test, rolled back: supabase/tests/sa_cad_drafts_test.sql.

create table if not exists public.sa_cad_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project text not null constraint sa_cad_drafts_project check (project in ('caribou', 'quiver', 'longshot')),
  -- The section's slug, as in pt1.5/cad/solidcraft/<name>.json.
  name text not null constraint sa_cad_drafts_name check (char_length(name) <= 80 and name ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  repo text not null,
  -- The commit on main the draft started from.
  base_sha text not null constraint sa_cad_drafts_base_sha check (base_sha ~ '^[0-9a-f]{40}$'),
  -- The design at base_sha (null for a new design) and the edited design: SolidCraft JSON text.
  before text constraint sa_cad_drafts_before_size check (octet_length(before) <= 2097152),
  document text not null constraint sa_cad_drafts_document_size check (octet_length(document) <= 2097152),
  title text not null default '' constraint sa_cad_drafts_title check (char_length(title) <= 160),
  body text not null default '' constraint sa_cad_drafts_body check (char_length(body) <= 20000),
  -- Whether the pull request description gets the engineering change summary.
  summary boolean not null default true,
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sa_cad_drafts_repo check (repo = 'Arrow-air/project-' || project),
  constraint sa_cad_drafts_one_per_section unique (user_id, project, name)
);

-- The server keeps the revision and the times. An insert starts at revision 1, and an account
-- holds at most 20 drafts. An update must name the revision it read, plus one: a tab or device
-- holding an older copy fails instead of overwriting newer work, and an update that names no
-- revision fails too. A draft keeps its owner and its section.
create or replace function public.sa_cad_drafts_stamp() returns trigger
language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    -- Counted under a lock per owner, so two inserts at once can't both take the 20th place.
    perform pg_advisory_xact_lock(hashtextextended('sa_cad_drafts:' || new.user_id::text, 0));
    if (select count(*) from public.sa_cad_drafts where user_id = new.user_id) >= 20 then
      raise exception 'Your account already keeps 20 drafts. Discard one to save another there.'
        using errcode = '54000', hint = 'sa_cad_drafts_limit';
    end if;
    new.revision := 1;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;
  if new.revision is distinct from old.revision + 1 then
    raise exception 'This draft changed since it was read. Reload it before saving.'
      using errcode = '40001', hint = 'sa_cad_drafts_stale';
  end if;
  if new.id <> old.id or new.user_id <> old.user_id or new.project <> old.project or new.name <> old.name then
    raise exception 'A draft keeps its owner and section.' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.sa_cad_drafts_stamp() from public, anon, authenticated;

drop trigger if exists sa_cad_drafts_stamp on public.sa_cad_drafts;
create trigger sa_cad_drafts_stamp before insert or update on public.sa_cad_drafts
  for each row execute function public.sa_cad_drafts_stamp();

alter table public.sa_cad_drafts enable row level security;
revoke all on table public.sa_cad_drafts from public, anon, authenticated;
grant select, insert, update, delete on table public.sa_cad_drafts to authenticated;

drop policy if exists "sa cad drafts owner reads" on public.sa_cad_drafts;
create policy "sa cad drafts owner reads" on public.sa_cad_drafts for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "sa cad drafts owner adds" on public.sa_cad_drafts;
create policy "sa cad drafts owner adds" on public.sa_cad_drafts for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists "sa cad drafts owner saves" on public.sa_cad_drafts;
create policy "sa cad drafts owner saves" on public.sa_cad_drafts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "sa cad drafts owner discards" on public.sa_cad_drafts;
create policy "sa cad drafts owner discards" on public.sa_cad_drafts for delete to authenticated
  using (user_id = (select auth.uid()));
