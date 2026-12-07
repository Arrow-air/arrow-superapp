-- Arrow's binding votes, here instead of Snapshot (Thomas, Dec 3 2026: "our
-- Snapshot is entirely broken and I'd like to move that layer of our main
-- governance to this app ... then run an AIP for it and ratify it on the new
-- platform"). Snapshot's sequencer refuses proposals from free spaces whose
-- strategies use a network outside its premium list ("space is using a
-- non-premium network"), and two of arrowair.eth's three strategies are on
-- Optimism, so the DAO has had no way to vote since September.
--
-- Same rules as Snapshot ran under the Jan 2024 bylaws vote, only the venue
-- changes: 15,000 ARROW to propose, voting opens a day after a proposal is
-- made and runs 7 days, a 2,000,000 quorum counted across every choice
-- (Abstain too), and the same voting power: ARROW on Ethereum
-- (0x7366…6241) and on Optimism (0x78b3…256f), plus vested-but-unclaimed
-- ARROW in the Optimism vesting escrows (the arrow-vesting strategy: factory
-- 0xB934…411a, each escrow's unclaimed() when its start_time has passed).
--
-- One rule is new (Thomas, Dec 6 2026: "still the biggest voice, never the
-- only one"): no account counts for more than a third of the weight counted,
-- and an account above that counts as exactly a third (sa_cap_level). The
-- quorum counts that capped weight (sa_proposal_tally says why).
--
-- The chain is read here, by the database, through the http extension and
-- public JSON-RPC endpoints (sa_chain_rpc), once, when a proposal is made:
-- the latest Ethereum block, the Optimism block at the same moment, and every
-- linked wallet's ARROW at those blocks (sa_proposal_weights). An account's
-- vote counts the wallets it had linked at that moment. The blocks and every
-- wallet's numbers are public, so anyone can check a tally against the chain.
--
-- Anyone a proposal pays, or whose company it pays, sits out: their vote is
-- refused and never counted (Thomas, Dec 3).
--
-- Before the first proposal, fill the vesting escrow cache from psql (it
-- reads about 2,600 escrows once; a request through the API would time out):
--   select public.sa_vesting_sync(5000);

create extension if not exists http with schema extensions;

-- Where the chains are read. Not readable through the API: a URL can carry a key.
create table if not exists public.sa_chain_rpc (network text primary key, url text not null);
insert into public.sa_chain_rpc (network, url) values
  ('1', 'https://ethereum-rpc.publicnode.com'),
  ('10', 'https://optimism-rpc.publicnode.com')
  on conflict (network) do nothing;
alter table public.sa_chain_rpc enable row level security;
revoke all on public.sa_chain_rpc from anon, authenticated;

-- One JSON-RPC batch to a chain, in chunks of 200; results in call order.
create or replace function public.sa_rpc(p_network text, p_calls jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  u text; n int := jsonb_array_length(p_calls); i int := 0; chunk jsonb; res extensions.http_response;
  body jsonb; out jsonb := '[]'::jsonb; err text;
begin
  select r.url into u from public.sa_chain_rpc r where r.network = p_network;
  if u is null then raise exception 'No RPC endpoint for network %', p_network; end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '20');
  while i < n loop
    select jsonb_agg(jsonb_build_object('jsonrpc', '2.0', 'id', o - 1, 'method', c->>'method', 'params', c->'params') order by o)
      into chunk from jsonb_array_elements(p_calls) with ordinality t(c, o) where o > i and o <= i + 200;
    res := extensions.http_post(u, chunk::text, 'application/json');
    if res.status <> 200 then raise exception 'The network % node answered %', p_network, res.status; end if;
    body := res.content::jsonb;
    if jsonb_typeof(body) <> 'array' then body := jsonb_build_array(body); end if;
    select x->'error'->>'message' into err from jsonb_array_elements(body) x where x ? 'error' limit 1;
    if err is not null then raise exception 'The network % node refused a call: %', p_network, err; end if;
    out := out || (select jsonb_agg(x->'result' order by (x->>'id')::int) from jsonb_array_elements(body) x);
    i := i + 200;
  end loop;
  return out;
end $$;
revoke execute on function public.sa_rpc(text, jsonb) from public, anon, authenticated;

-- A hex quantity (uint256 or a block number) as a number.
create or replace function public.sa_hex(h text) returns numeric language plpgsql immutable set search_path = public, pg_temp as $$
declare s text := lower(regexp_replace(coalesce(h, ''), '^0x', '')); n numeric := 0;
begin
  for i in 1..length(s) loop n := n * 16 + (position(substr(s, i, 1) in '0123456789abcdef') - 1); end loop;
  return n;
end $$;
-- An address as a 32-byte call argument.
create or replace function public.sa_word(addr text) returns text language sql immutable set search_path = public, pg_temp as $$
  select lpad(lower(regexp_replace(addr, '^0x', '')), 64, '0')
$$;
create or replace function public.sa_call(p_to text, p_data text, p_block bigint) returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('method', 'eth_call', 'params', jsonb_build_array(jsonb_build_object('to', p_to, 'data', p_data), '0x' || to_hex(p_block)))
$$;

-- Where a vote's weights are read: the latest Ethereum block and the
-- Optimism block at the same moment (Optimism makes a block every 2 seconds).
create or replace function public.sa_chain_now(out l1_block bigint, out op_block bigint, out at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; l1_ts numeric; op_latest numeric; op_ts numeric; t numeric;
begin
  r := public.sa_rpc('1', '[{"method":"eth_getBlockByNumber","params":["latest",false]}]');
  l1_block := public.sa_hex(r->0->>'number'); l1_ts := public.sa_hex(r->0->>'timestamp');
  r := public.sa_rpc('10', '[{"method":"eth_getBlockByNumber","params":["latest",false]}]');
  op_latest := public.sa_hex(r->0->>'number'); op_ts := public.sa_hex(r->0->>'timestamp');
  op_block := op_latest - ceil(greatest(op_ts - l1_ts, 0) / 2);
  r := public.sa_rpc('10', jsonb_build_array(jsonb_build_object('method', 'eth_getBlockByNumber', 'params', jsonb_build_array('0x' || to_hex(op_block), false))));
  t := public.sa_hex(r->0->>'timestamp');
  if t > l1_ts then op_block := op_block - ceil((t - l1_ts) / 2); end if;
  at := to_timestamp(l1_ts::double precision);
end $$;
revoke execute on function public.sa_chain_now() from public, anon, authenticated;

-- The Optimism vesting escrows (arrow-vesting): who each one pays and from
-- when. Both are fixed when an escrow is made, so they're read once.
create table if not exists public.sa_vesting_escrows (
  idx int primary key,
  escrow text not null,
  recipient text not null,
  start_time bigint not null
);
create index if not exists sa_vesting_escrows_recipient on public.sa_vesting_escrows (recipient);
alter table public.sa_vesting_escrows enable row level security;
drop policy if exists "sa public read" on public.sa_vesting_escrows;
create policy "sa public read" on public.sa_vesting_escrows for select to anon, authenticated using (true);
revoke insert, update, delete on public.sa_vesting_escrows from anon, authenticated;
grant select on public.sa_vesting_escrows to anon, authenticated;

-- Reads up to p_max new escrows; returns how many are still unread.
create or replace function public.sa_vesting_sync(p_max int default 200) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  factory constant text := '0xb93427b83573c8f27a08a909045c3e809610411a';
  total int; have int; upto int; latest bigint; r jsonb; addrs jsonb; info jsonb; i int;
begin
  r := public.sa_rpc('10', jsonb_build_array(
    jsonb_build_object('method', 'eth_blockNumber', 'params', '[]'::jsonb),
    jsonb_build_object('method', 'eth_call', 'params', jsonb_build_array(jsonb_build_object('to', factory, 'data', '0xadf8e963'), 'latest'))));
  latest := public.sa_hex(r->>0);
  total := public.sa_hex(r->>1);
  select coalesce(max(idx) + 1, 0) into have from public.sa_vesting_escrows;
  upto := least(total, have + greatest(p_max, 0));
  if upto <= have then return total - have; end if;
  select jsonb_agg(public.sa_call(factory, '0x012f52ee' || lpad(to_hex(k), 64, '0'), latest) order by k) into r
    from generate_series(have, upto - 1) k;
  addrs := public.sa_rpc('10', r);
  select jsonb_agg(c order by o) into r from (
    select o * 2 + 0 as o, public.sa_call('0x' || right(a #>> '{}', 40), '0x66d003ac', latest) as c from jsonb_array_elements(addrs) with ordinality e(a, o)
    union all
    select o * 2 + 1, public.sa_call('0x' || right(a #>> '{}', 40), '0x834ee417', latest) from jsonb_array_elements(addrs) with ordinality e(a, o)
  ) s;
  info := public.sa_rpc('10', r);
  for i in 0 .. jsonb_array_length(addrs) - 1 loop
    insert into public.sa_vesting_escrows (idx, escrow, recipient, start_time)
    values (have + i, lower('0x' || right(addrs->>i, 40)), lower('0x' || right(info->>(i * 2), 40)), public.sa_hex(info->>(i * 2 + 1)))
    on conflict (idx) do nothing;
  end loop;
  return total - upto;
end $$;
revoke execute on function public.sa_vesting_sync(int) from public, anon, authenticated;

-- Wallets' ARROW at a pair of blocks, as the arrowair.eth strategies count it.
create or replace function public.sa_weights_read(p_addresses text[], p_l1 bigint, p_op bigint, p_at bigint)
returns table (address text, l1 numeric, op numeric, vesting numeric)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l1_token constant text := '0x736609d310b5f925531b5ad895925cb0586f6241';
  op_token constant text := '0x78b3c724a2f663d11373c4a1978689271895256f';
  addrs text[] := array(select distinct lower(a) from unnest(p_addresses) a order by 1);
  r1 jsonb; r2 jsonb; esc text[]; rec text[]; r3 jsonb;
begin
  if coalesce(array_length(addrs, 1), 0) = 0 then return; end if;
  select jsonb_agg(public.sa_call(l1_token, '0x70a08231' || public.sa_word(a), p_l1) order by o) into r1 from unnest(addrs) with ordinality u(a, o);
  select jsonb_agg(public.sa_call(op_token, '0x70a08231' || public.sa_word(a), p_op) order by o) into r2 from unnest(addrs) with ordinality u(a, o);
  r1 := public.sa_rpc('1', r1);
  r2 := public.sa_rpc('10', r2);
  select array_agg(e.escrow order by e.idx), array_agg(e.recipient order by e.idx) into esc, rec
    from public.sa_vesting_escrows e where e.recipient = any(addrs) and e.start_time < p_at;
  if coalesce(array_length(esc, 1), 0) > 0 then
    select jsonb_agg(public.sa_call(x, '0x669416b8', p_op) order by o) into r3 from unnest(esc) with ordinality u(x, o);
    r3 := public.sa_rpc('10', r3);
  end if;
  return query
    select a,
      public.sa_hex(r1->>(o::int - 1)) / 1e18,
      public.sa_hex(r2->>(o::int - 1)) / 1e18,
      coalesce((select sum(public.sa_hex(r3->>(k::int - 1))) from unnest(rec) with ordinality v(rr, k) where rr = a), 0) / 1e18
    from unnest(addrs) with ordinality u(a, o);
end $$;
revoke execute on function public.sa_weights_read(text[], bigint, bigint, bigint) from public, anon, authenticated;

-- Proposals, their weights and votes -------------------------------------------------------
insert into public.sa_counters (name, value) values ('proposal', 0) on conflict (name) do nothing;
create table if not exists public.sa_proposals (
  id text primary key,
  title text not null,
  body text not null default '',
  kind text not null check (kind in ('governance', 'funding', 'engineering')),
  choices jsonb not null,
  author_id uuid references auth.users (id) on delete set null,
  discussion text,
  payees uuid[] not null default '{}',
  payee_orgs text[] not null default '{}',
  created_at timestamptz not null default now(),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  l1_block bigint not null,
  op_block bigint not null,
  snapshot_at timestamptz not null,
  quorum numeric not null,
  rules jsonb not null,
  cancelled_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  cancel_reason text,
  client_key text
);
create table if not exists public.sa_proposal_weights (
  proposal_id text not null references public.sa_proposals (id) on delete cascade,
  address text not null,
  user_id uuid references auth.users (id) on delete set null,
  l1 numeric not null,
  op numeric not null,
  vesting numeric not null,
  primary key (proposal_id, address)
);
create table if not exists public.sa_proposal_votes (
  proposal_id text not null references public.sa_proposals (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  choice int not null,
  reason text,
  voted_at timestamptz not null default now(),
  primary key (proposal_id, user_id)
);
-- Who works for or owns which company, so a vote that pays a company knows who sits out.
create table if not exists public.sa_affiliations (
  user_id uuid not null references auth.users (id) on delete cascade,
  org text not null check (length(org) between 1 and 40),
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (user_id, org)
);
do $$
declare t text;
begin
  foreach t in array array['sa_proposals', 'sa_proposal_weights', 'sa_proposal_votes', 'sa_affiliations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "sa public read" on public.%I', t);
    execute format('create policy "sa public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated', t);
  end loop;
end $$;

-- What a proposal counts by: kept with it, so its tally can be reproduced.
create or replace function public.sa_governance_rules() returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'venue', 'app.arrowair.com (Snapshot refuses the space since September 2026)',
    'propose_min', 15000, 'quorum', 2000000, 'delay', '1 day', 'period', '7 days',
    'strategies', jsonb_build_array(
      jsonb_build_object('name', 'erc20-balance-of', 'network', '1', 'address', '0x736609d310b5f925531b5ad895925cb0586f6241'),
      jsonb_build_object('name', 'erc20-balance-of', 'network', '10', 'address', '0x78b3c724a2f663d11373c4a1978689271895256f'),
      jsonb_build_object('name', 'arrow-vesting', 'network', '10', 'factory', '0xb93427b83573c8f27a08a909045c3e809610411a', 'counts', 'unclaimed() of escrows whose start_time has passed')),
    'weight', 'the wallets an account had linked when the proposal was made, at its two blocks',
    'quorum_counts', 'every choice, Abstain too, by capped weight',
    'passes', 'For beats Against, with quorum (For/Against/Abstain); otherwise the choice with the most weight, with quorum',
    'recusal', 'anyone the proposal pays, or whose company it pays, sits out',
    'cap', 3,
    'cap_rule', 'No account counts for more than 1/cap of the weight counted; an account above that counts as exactly 1/cap. '
      || 'Over the counted ballots, sort the accounts'' weights W1 >= W2 >= ... >= Wn. For k = 0 .. cap-1, with S = W(k+1) + ... + Wn (0 when k >= n), '
      || 'k is valid when (k = 0 or Wk*(cap-k) >= S) and (k >= n or W(k+1)*(cap-k) <= S). The first valid k wins. '
      || 'k = 0: nobody is capped. Otherwise c = S/(cap-k), rounded to 18 decimals, and every account counts least(its weight, c) (sa_cap_level). '
      || 'Scores, the total and the quorum use the capped weights. Fewer than cap accounts with weight: everything counts 0.')
$$;

-- The one-account cap (Thomas, Dec 6 2026): no account counts for more than
-- 1/p_cap of the weight counted (a third: p_cap = 3), and an account above
-- that counts as exactly 1/p_cap. Given the counted accounts' weights, in
-- any order, returns the level c that every account is capped at, or null
-- when nobody is over it; each account then counts least(weight, c).
--
-- Sort the weights W1 >= W2 >= ... >= Wn. For k = 0 .. p_cap-1 (k accounts
-- capped), with S = W(k+1) + ... + Wn (0 when k >= n), k is valid when
--   (k = 0 or Wk*(p_cap-k) >= S) and (k >= n or W(k+1)*(p_cap-k) <= S).
-- The first valid k wins; one always exists, since k = p_cap-1 passes the
-- second test and a failed second test at k passes the first at k+1. With
-- k = 0 nobody is capped. Otherwise c = S/(p_cap-k): the k capped accounts
-- count c each and hold k*c + S = p_cap*c in all, so each holds exactly a
-- 1/p_cap share, and every other account (at most c) counts in full.
-- Comparisons multiply instead of dividing, so a tie is exact, and c is
-- rounded half up to 18 decimals exactly (numeric multiplication keeps every
-- digit and div() truncates).
--
-- What follows from it: with fewer than p_cap accounts with weight, c = 0 and
-- nothing counts (a third can't hold with two); p_cap equal accounts count
-- in full; splitting the uncapped accounts' weight across more accounts
-- doesn't move c. src/modules/governance/cap.ts is the same rule for the
-- browser, and e2e/cap-cases.json checks both.
create or replace function public.sa_cap_level(p_weights numeric[], p_cap int) returns numeric
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  w numeric[] := array(select x from unnest(p_weights) x where x is not null order by x desc);
  n int := coalesce(array_length(w, 1), 0);
  s numeric;
  m int;
  q numeric;
begin
  if p_cap is null or p_cap < 1 then return null; end if;
  select coalesce(sum(x), 0) into s from unnest(w) x;  -- S for k = 0: everything
  for k in 0 .. p_cap - 1 loop
    if k between 1 and n then s := s - w[k]; end if;  -- S = W(k+1) + ... + Wn, exactly
    if (k = 0 or w[k] * (p_cap - k) >= s) and (k >= n or w[k + 1] * (p_cap - k) <= s) then
      if k = 0 then return null; end if;
      m := p_cap - k;
      q := div(s * 1e18, m);
      if (s * 1e18 - q * m) * 2 >= m then q := q + 1; end if;
      return q * 1e-18;
    end if;
  end loop;
  return null;  -- not reached
end $$;
revoke execute on function public.sa_cap_level(numeric[], int) from public, anon, authenticated;

create or replace function public.sa_proposal_create(p_title text, p_body text, p_kind text, p_choices jsonb default null,
  p_discussion text default null, p_payees uuid[] default '{}', p_payee_orgs text[] default '{}', p_key text default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := public.sa_uid(); existing text; pid text; ch jsonb; left_ int; snap record; mine numeric; rules jsonb := public.sa_governance_rules();
begin
  if not exists (select 1 from public.sa_members where user_id = uid) then raise exception 'Join the workspace first'; end if;
  if p_key is not null then
    select id into existing from public.sa_proposals where author_id = uid and client_key = p_key;
    if existing is not null then return existing; end if;
  end if;
  -- A proposer must hold a wallet before the database spends effort reading the
  -- chains for them: the 15,000-ARROW check needs those reads, so reject the
  -- walletless (necessarily 0-ARROW) case cheaply first.
  if not exists (select 1 from public.sa_wallet_links where user_id = uid and unlinked_at is null) then
    raise exception 'Link a wallet that holds ARROW before proposing';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then raise exception 'A proposal needs a title'; end if;
  if length(p_title) > 200 then raise exception 'Keep the title under 200 characters'; end if;
  if coalesce(p_kind, '') not in ('governance', 'funding', 'engineering') then raise exception 'Pick what kind of proposal it is'; end if;
  ch := coalesce(p_choices, '["For","Against","Abstain"]'::jsonb);
  if jsonb_typeof(ch) <> 'array' or jsonb_array_length(ch) not between 2 and 20
     or exists (select 1 from jsonb_array_elements_text(ch) c where length(trim(c)) = 0 or length(c) > 80) then
    raise exception 'Give 2 to 20 choices, each a few words';
  end if;
  -- Recusal names real beneficiaries: only a lead may recuse anyone other than
  -- the author and the author's own companies, so a proposer can't silence
  -- specific holders by naming them as payees.
  if public.sa_role() <> 'lead' then
    if exists (select 1 from unnest(coalesce(p_payees, '{}')) x where x <> uid) then
      raise exception 'Only a lead can name another member as a payee';
    end if;
    if exists (select 1 from unnest(coalesce(p_payee_orgs, '{}')) o where length(trim(o)) > 0
        and not exists (select 1 from public.sa_affiliations a where a.user_id = uid and a.org = trim(o))) then
      raise exception 'Only a lead can name a company you are not part of as a payee';
    end if;
  end if;
  left_ := public.sa_vesting_sync(100);
  if left_ > 0 then raise exception 'The vesting escrows are still being read (% left); try again shortly', left_; end if;
  select * into snap from public.sa_chain_now();
  -- A failed check below rolls all of this back, the number included.
  pid := 'P-' || public.sa_next('proposal');
  insert into public.sa_proposals (id, title, body, kind, choices, author_id, discussion, payees, payee_orgs, starts_at, ends_at, l1_block, op_block, snapshot_at, quorum, rules, client_key)
  values (pid, trim(p_title), coalesce(p_body, ''), p_kind, ch, uid, nullif(trim(coalesce(p_discussion, '')), ''), coalesce(p_payees, '{}'),
    array(select distinct trim(o) from unnest(coalesce(p_payee_orgs, '{}')) o where length(trim(o)) > 0),
    now() + interval '1 day', now() + interval '8 days', snap.l1_block, snap.op_block, snap.at, (rules->>'quorum')::numeric, rules, p_key);
  -- Every wallet linked now, at the two blocks: what each account votes with.
  insert into public.sa_proposal_weights (proposal_id, address, user_id, l1, op, vesting)
    select pid, w.address, l.user_id, w.l1, w.op, w.vesting
    from public.sa_weights_read(array(select address from public.sa_wallet_links where unlinked_at is null), snap.l1_block, snap.op_block, extract(epoch from snap.at)::bigint) w
    join public.sa_wallet_links l on l.address = w.address and l.unlinked_at is null;
  select coalesce(sum(w.l1 + w.op + w.vesting), 0) into mine from public.sa_proposal_weights w where w.proposal_id = pid and w.user_id = uid;
  if mine < (rules->>'propose_min')::numeric then
    raise exception 'Proposing takes 15,000 ARROW in your linked wallets; they held % at Ethereum block %', round(mine, 2), snap.l1_block;
  end if;
  return pid;
end $$;
revoke execute on function public.sa_proposal_create(text, text, text, jsonb, text, uuid[], text[], text) from public, anon, authenticated;
grant execute on function public.sa_proposal_create(text, text, text, jsonb, text, uuid[], text[], text) to authenticated;

-- Whether a proposal pays this account, or a company it's affiliated with.
create or replace function public.sa_proposal_pays(p public.sa_proposals, uid uuid) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when uid = any(p.payees) then 'you'
    -- Affiliated now, or removed only after the proposal was created: a member
    -- can't dodge recusal by un-declaring a company the proposal already names.
    else (select a.org from public.sa_affiliations a
          where a.user_id = uid and a.org = any(p.payee_orgs)
            and (a.removed_at is null or a.removed_at > p.created_at) limit 1)
  end
$$;
revoke execute on function public.sa_proposal_pays(public.sa_proposals, uuid) from public, anon, authenticated;

create or replace function public.sa_proposal_vote(p_id text, p_choice int, p_reason text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid(); p public.sa_proposals; w numeric; pays text;
begin
  select * into p from public.sa_proposals where id = p_id;
  if not found then raise exception 'No such proposal'; end if;
  if p.cancelled_at is not null then raise exception '% was withdrawn', p_id; end if;
  if now() < p.starts_at then raise exception 'Voting on % opens %', p_id, to_char(p.starts_at at time zone 'UTC', 'Mon DD HH24:MI "UTC"'); end if;
  if now() >= p.ends_at then raise exception 'Voting on % has closed', p_id; end if;
  if p_choice is null or p_choice < 1 or p_choice > jsonb_array_length(p.choices) then raise exception 'Pick one of the choices'; end if;
  select coalesce(sum(l1 + op + vesting), 0) into w from public.sa_proposal_weights where proposal_id = p_id and user_id = uid;
  if w <= 0 then raise exception 'Your linked wallets held no ARROW when % was made, so you have no vote on it', p_id; end if;
  pays := public.sa_proposal_pays(p, uid);
  if pays is not null then
    raise exception '% pays %, so you sit out this one', p_id, case when pays = 'you' then 'you' else pays end using hint = 'recused';
  end if;
  insert into public.sa_proposal_votes (proposal_id, user_id, choice, reason)
  values (p_id, uid, p_choice, nullif(trim(coalesce(p_reason, '')), ''))
  on conflict (proposal_id, user_id) do update set choice = excluded.choice, reason = excluded.reason, voted_at = now();
end $$;
revoke execute on function public.sa_proposal_vote(text, int, text) from public, anon, authenticated;
grant execute on function public.sa_proposal_vote(text, int, text) to authenticated;

-- The author withdraws one before voting opens; a lead, any time before it closes, saying why.
create or replace function public.sa_proposal_cancel(p_id text, p_reason text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid(); p public.sa_proposals;
begin
  select * into p from public.sa_proposals where id = p_id for update;
  if not found then raise exception 'No such proposal'; end if;
  if p.cancelled_at is not null then return; end if;
  if now() >= p.ends_at then raise exception 'Voting on % has closed', p_id; end if;
  if not ((p.author_id = uid and now() < p.starts_at) or public.sa_role() = 'lead') then
    raise exception 'Only its author, before voting opens, or a lead can withdraw %', p_id;
  end if;
  if public.sa_role() = 'lead' and p.author_id is distinct from uid and length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Say why you''re withdrawing it';
  end if;
  update public.sa_proposals set cancelled_at = now(), cancelled_by = uid, cancel_reason = nullif(trim(coalesce(p_reason, '')), '') where id = p_id;
end $$;
revoke execute on function public.sa_proposal_cancel(text, text) from public, anon, authenticated;
grant execute on function public.sa_proposal_cancel(text, text) to authenticated;

-- The count: each choice's weight, the total for quorum, and the outcome.
--
-- With a cap in the proposal's rules (every proposal made since Dec 6 2026),
-- each counted account counts least(its weight, cap_at), cap_at from
-- sa_cap_level over the counted ballots (recused accounts sit out first).
-- The scores and the total are those capped weights, and the quorum is
-- checked against the capped total, not the raw ARROW. With quorum on raw
-- weight, one big holder's turnout would let two 100-ARROW accounts outvote
-- 12M ARROW: the 12M counts as 100 against their 200, and the raw total still
-- clears 2M. With the capped total, once one holder is capped the others need
-- about 1.33M ARROW of their own (the capped holder adds half of theirs).
-- A proposal whose rules.cap is null keeps the old count: raw weights.
--
-- The fields: scores, total, quorum_met, winner and outcome as before, now on
-- capped weights; cap (the rule's 3, or null), cap_at (the level, or null
-- when nobody is over it; 0 with fewer than three accounts), capped (each
-- account over it: user_id, weight, counted), uncapped_total (the counted
-- ballots' raw weight).
create or replace function public.sa_proposal_tally(p_id text) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  p public.sa_proposals; scores numeric[]; total numeric; n int; win int; outcome text; voters int;
  d int; c numeric; who uuid[]; picks int[]; ws numeric[]; raw numeric; capped jsonb;
begin
  select * into p from public.sa_proposals where id = p_id;
  if not found then raise exception 'No such proposal'; end if;
  n := jsonb_array_length(p.choices);
  d := (p.rules->>'cap')::int;
  -- Each counted ballot: its account's weight on this proposal, its choice.
  select coalesce(array_agg(b.user_id order by b.user_id), '{}'), coalesce(array_agg(b.choice order by b.user_id), '{}'),
         coalesce(array_agg(b.w order by b.user_id), '{}')
    into who, picks, ws
    from (
      select v.user_id, v.choice, sum(w.l1 + w.op + w.vesting) as w
      from public.sa_proposal_votes v
      join public.sa_proposal_weights w on w.proposal_id = v.proposal_id and w.user_id = v.user_id
      where v.proposal_id = p_id and v.choice between 1 and n and public.sa_proposal_pays(p, v.user_id) is null
      group by v.user_id, v.choice
    ) b;
  c := case when d is not null then public.sa_cap_level(ws, d) end;
  select array_agg(coalesce(s.w, 0) order by k), coalesce(sum(s.w), 0) into scores, total
    from generate_series(1, n) k
    left join (
      select x.choice, sum(case when c is null then x.w else least(x.w, c) end) as w
      from unnest(picks, ws) x(choice, w)
      group by x.choice
    ) s on s.choice = k;
  select coalesce(sum(x), 0) into raw from unnest(ws) x;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.u, 'weight', x.w, 'counted', c) order by x.w desc, x.u), '[]'::jsonb) into capped
    from unnest(who, ws) x(u, w) where c is not null and x.w > c;
  select count(*) into voters from public.sa_proposal_votes v where v.proposal_id = p_id and public.sa_proposal_pays(p, v.user_id) is null;
  if p.choices = '["For","Against","Abstain"]'::jsonb then
    win := case when scores[1] > scores[2] then 1 when scores[2] > scores[1] then 2 else null end;
  else
    select k into win from generate_series(1, n) k where scores[k] > 0 order by scores[k] desc, k limit 1;
    if win is not null and (select count(*) from generate_series(1, n) k where scores[k] = scores[win]) > 1 then win := null; end if;
  end if;
  outcome := case
    when p.cancelled_at is not null then 'withdrawn'
    when now() < p.starts_at then 'pending'
    when now() < p.ends_at then 'active'
    when total < p.quorum then 'no quorum'
    when p.choices = '["For","Against","Abstain"]'::jsonb then case when win = 1 then 'passed' else 'rejected' end
    when win is null then 'tied'
    else 'decided' end;
  return jsonb_build_object('id', p_id, 'scores', to_jsonb(scores), 'total', total, 'quorum', p.quorum, 'quorum_met', total >= p.quorum,
    'winner', win, 'outcome', outcome, 'voters', voters,
    'cap', d, 'cap_at', c, 'capped', capped, 'uncapped_total', raw);
end $$;
revoke execute on function public.sa_proposal_tally(text) from public, anon, authenticated;
grant execute on function public.sa_proposal_tally(text) to anon, authenticated;

-- Affiliations: a member says which companies they're part of; a lead can add or remove anyone's.
create or replace function public.sa_affiliation_set(p_org text, p_on boolean, p_user uuid default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := public.sa_uid(); who uuid := coalesce(p_user, uid); v_org text := trim(coalesce(p_org, ''));
begin
  if who <> uid and public.sa_role() <> 'lead' then raise exception 'Only a lead can change someone else''s companies'; end if;
  if length(v_org) not between 1 and 40 then raise exception 'Name the company in a few words'; end if;
  if p_on then
    insert into public.sa_affiliations (user_id, org, added_by) values (who, v_org, uid)
      on conflict (user_id, org) do update set removed_at = null, added_by = excluded.added_by,
        added_at = case when public.sa_affiliations.removed_at is not null then now() else public.sa_affiliations.added_at end;
  else
    -- Soft delete: keep the record so recusal on a proposal that already names
    -- this company can't be dodged by un-declaring it.
    update public.sa_affiliations set removed_at = now() where user_id = who and org = v_org and removed_at is null;
  end if;
end $$;
revoke execute on function public.sa_affiliation_set(text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.sa_affiliation_set(text, boolean, uuid) to authenticated;
