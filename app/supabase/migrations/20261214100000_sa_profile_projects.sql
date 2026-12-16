-- The projects someone follows (Gavin, Dec 14): picked when they join or edit
-- their profile, so their dashboard shows a pane for each of those projects.
-- Their own words like the rest of sa_profiles, so only they write it, through
-- sa_set_projects; members see it with the profile.

alter table public.sa_profiles
  add column if not exists projects text[] not null default '{}'
    check (cardinality(projects) <= 7 and projects <@ array['quiver', 'spearhead', 'caribou', 'longshot', 'community', 'dao', 'growth']::text[]);

-- Sets the caller's own projects. Their profile must exist (sa_save_profile
-- makes it); unknown ids are refused by the check above.
create or replace function public.sa_set_projects(p_projects text[]) returns text[] language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_person uuid;
  v_out text[];
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select id into v_person from public.sa_people where user_id = auth.uid();
  if v_person is null then raise exception 'Save your profile first' using errcode = 'P0002'; end if;
  update public.sa_profiles
     set projects = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(coalesce(p_projects, '{}')) x),
         updated_at = now()
   where person_id = v_person
  returning projects into v_out;
  if not found then raise exception 'Save your profile first' using errcode = 'P0002'; end if;
  return v_out;
end $$;

revoke all on function public.sa_set_projects(text[]) from public, anon;
grant execute on function public.sa_set_projects(text[]) to authenticated;

-- The member view now carries projects (otherwise as in 20261112000000).
create or replace function public.sa_reg_member_view(p public.sa_people, pr public.sa_profiles) returns jsonb language sql stable set search_path = public, pg_temp as $$
  select public.sa_reg_card(p, pr) || jsonb_build_object(
    'has_account', p.user_id is not null,
    'profile', case when pr.person_id is not null then jsonb_build_object(
      'wants_to_build', pr.wants_to_build, 'lanes', pr.lanes, 'can', pr.can, 'learn', pr.learn,
      'experience', pr.experience, 'story', pr.story, 'tools', pr.tools, 'build', pr.build,
      'travel', pr.travel, 'hours', pr.hours, 'availability', pr.availability, 'wants', pr.wants,
      'links', pr.links, 'blurb', pr.blurb, 'map_disciplines', pr.map_disciplines,
      'discord_said', pr.discord_said, 'projects', pr.projects,
      'agent_drafted', pr.agent_drafted, 'updated_at', pr.updated_at, 'finished_at', pr.finished_at) end)
$$;
