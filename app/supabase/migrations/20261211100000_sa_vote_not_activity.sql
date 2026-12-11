-- A vote on a thread changes its score, not its activity. Touching active_at
-- moved the thread to the top of every list sorted by activity, from under
-- the voter's cursor. Same as 20261001700000, without sa_touch.
create or replace function public.sa_vote_thread(p_thread text, p_value smallint) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid(); cur smallint; t public.sa_threads;
begin
  if p_value not in (-1, 1) then raise exception 'A vote is up or down'; end if;
  select * into t from public.sa_threads where id = p_thread and deleted_at is null;
  if t.id is null then raise exception 'No such thread'; end if;
  if t.settled is not null or t.declined is not null then raise exception 'This thread is closed'; end if;
  select value into cur from public.sa_thread_votes where thread_id = p_thread and user_id = uid;
  if cur = p_value then
    delete from public.sa_thread_votes where thread_id = p_thread and user_id = uid;
  else
    insert into public.sa_thread_votes (thread_id, user_id, value) values (p_thread, uid, p_value)
    on conflict (thread_id, user_id) do update set value = excluded.value, cast_at = now();
  end if;
end $$;
