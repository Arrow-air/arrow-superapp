// Arrow's binding votes against a real Supabase (a local stack, as for
// e2e/wallet-local.cjs), reading the real chains through the http extension.
// Accounts get real holders' addresses linked straight into the local
// database (signing for them isn't possible; the link itself is tested in
// wallet-local.cjs), so weights are real ARROW and are checked against
// Snapshot's own scorer at the same block. Time is moved by editing the
// proposal's window, locally. Never run it against the shared Supabase.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... SERVICE=sb_secret_... DB=postgresql://... node e2e/governance-local.cjs
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('node:child_process');

const { SUPA, ANON, SERVICE, DB } = process.env;
if (!SUPA || !ANON || !SERVICE || !DB) { console.error('Set SUPA, ANON, SERVICE and DB'); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPA)) { console.error('Local stacks only'); process.exit(2); }
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const client = () => createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const admin = createClient(SUPA, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const sql = (q) => execFileSync('psql', [DB, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
const STRATEGIES = [
  { name: 'erc20-balance-of', network: '1', params: { symbol: 'ARROW', address: '0x736609D310B5F925531B5ad895925CB0586F6241', decimals: 18 } },
  { name: 'erc20-balance-of', network: '10', params: { symbol: 'ARROW', address: '0x78b3C724A2F663D11373C4a1978689271895256f', decimals: 18 } },
  { name: 'arrow-vesting', network: '10', params: { symbol: 'ARROW', address: '0x78b3C724A2F663D11373C4a1978689271895256f', decimals: 18, vestingFactory: '0xB93427b83573C8F27a08A909045c3e809610411a' } },
];
// Real holders: one with vested ARROW only, one with ARROW on both chains, one small.
const VESTED = '0x06a61f56de8c6a2735d1dea68340d201dded7348';
const BIG = '0x0997bcfef1aeef9772d1255f5983996c64c55fcc';
const SMALL = '0xe71a49c31028f91454dee6f0f621fa70026f3605';
const LATE = '0x03b5dc2ce78a7bee9f66dd619b291595a2e166bb';

async function member(tag) {
  const c = client();
  const email = `gov-${tag}-${Date.now()}@example.test`;
  const { data, error } = await c.auth.signUp({ email, password: 'gov-test-password-1' });
  if (error) throw new Error(`sign-up: ${error.message}`);
  const { error: je } = await c.rpc('sa_join');
  if (je) throw new Error(`sa_join: ${je.message}`);
  return { c, id: data.user.id };
}
const link = (addr, uid) => sql(`insert into public.sa_wallet_links (address, user_id, message, signature) values ('${addr}', '${uid}', 'test link (local)', '0x${'1'.repeat(130)}')`);
const open = (pid) => sql(`update public.sa_proposals set starts_at = now() - interval '1 minute' where id = '${pid}'`);
const close = (pid) => sql(`update public.sa_proposals set ends_at = now() - interval '1 second' where id = '${pid}'`);
async function scorer(address, block) {
  const r = await (await fetch('https://score.snapshot.org/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'get_vp', params: { address, network: '1', strategies: STRATEGIES, snapshot: block, space: 'arrowair.eth', delegation: false } }) })).json();
  return r.result?.vp_by_strategy?.map(Number) ?? null;
}

(async () => {
  sql(`delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}','${SMALL}','${LATE}')`);
  const a = await member('a'); const b = await member('b'); const c = await member('c'); const d = await member('d');
  link(VESTED, a.id); link(BIG, b.id); link(SMALL, c.id);
  const anon = client();

  // Proposing takes 15,000 ARROW.
  const small = await c.c.rpc('sa_proposal_create', { p_title: 'Too small to propose', p_body: '', p_kind: 'governance' });
  check(!!small.error && /15,000 ARROW/.test(small.error.message), `under 15,000 ARROW can't propose (${small.error?.message})`);
  check(sql(`select count(*) from public.sa_proposals`) === '0' && sql(`select value from public.sa_counters where name = 'proposal'`) === '0', 'and nothing is left behind, not even a number');
  const anonMake = await anon.rpc('sa_proposal_create', { p_title: 'x', p_body: '', p_kind: 'governance' });
  check(!!anonMake.error, 'signed out, no proposal');

  // A proposal: the chain read once, at two blocks, for every linked wallet.
  const t0 = Date.now();
  const p1 = await a.c.rpc('sa_proposal_create', { p_title: 'Ratify the move to app.arrowair.com', p_body: 'Test proposal.', p_kind: 'governance', p_key: 'k1' });
  check(!p1.error && p1.data === 'P-1', `a holder with 19,904 vested ARROW proposes P-1 (${p1.error?.message ?? `${Date.now() - t0} ms`})`);
  const again = await a.c.rpc('sa_proposal_create', { p_title: 'Ratify the move to app.arrowair.com', p_body: 'Test proposal.', p_kind: 'governance', p_key: 'k1' });
  check(again.data === 'P-1', 'the same request again returns the same proposal');
  const row = JSON.parse(sql(`select row_to_json(p) from public.sa_proposals p where id = 'P-1'`));
  check(row.quorum === 2000000 && Math.round((Date.parse(row.starts_at) - Date.parse(row.created_at)) / 3.6e6) === 24 && Math.round((Date.parse(row.ends_at) - Date.parse(row.starts_at)) / 3.6e6) === 168,
    'quorum 2M, voting opens a day later and runs 7 days');
  check(JSON.stringify(row.choices) === '["For","Against","Abstain"]' && row.rules.propose_min === 15000 && row.rules.strategies.length === 3, 'For/Against/Abstain, and the rules travel with the proposal');
  const weights = JSON.parse(sql(`select json_agg(w) from public.sa_proposal_weights w where proposal_id = 'P-1'`));
  const openLinks = Number(sql(`select count(*) from public.sa_wallet_links where unlinked_at is null and linked_at < '${row.created_at}'`));
  check(weights.length === openLinks && [VESTED, BIG, SMALL].every((x) => weights.some((w) => w.address === x)), `every wallet linked at that moment read at the two blocks (${weights.length})`);
  for (const addr of [VESTED, BIG, SMALL]) {
    const w = weights.find((x) => x.address === addr);
    const s = await scorer(addr, Number(row.l1_block));
    const ok = w && s && [w.l1, w.op, w.vesting].every((v, i) => Math.abs(Number(v) - s[i]) < 1e-6 * Math.max(1, Number(v)));
    check(ok, `${addr.slice(0, 10)}: Ethereum ${Number(w?.l1).toFixed(2)}, Optimism ${Number(w?.op).toFixed(2)}, vesting ${Number(w?.vesting).toFixed(2)} = Snapshot's scorer at block ${row.l1_block}`);
  }

  // A wallet linked afterwards doesn't count on it.
  link(LATE, d.id);
  check(sql(`select count(*) from public.sa_proposal_weights where proposal_id = 'P-1' and address = '${LATE}'`) === '0', 'a wallet linked after the proposal was made adds nothing to it');

  // The window.
  const early = await b.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 2 });
  check(!!early.error && /opens/.test(early.error.message), 'no vote before it opens');
  open('P-1');
  check(!(await a.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 1, p_reason: 'Snapshot refuses us' })).error, 'A votes For');
  check(!(await b.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 1 })).error, 'B votes For');
  check(!(await b.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 2 })).error && sql(`select choice from public.sa_proposal_votes where proposal_id = 'P-1' and user_id = '${b.id}'`) === '2', 'B changes to Against while it is open');
  check(!(await c.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 3 })).error, 'C abstains');
  const none = await d.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 1 });
  check(!!none.error && /no ARROW/.test(none.error.message), 'D, whose wallet came later, has no vote on it');
  const bad = await a.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 4 });
  check(!!bad.error, 'a choice that isn\'t there is refused');
  let t = (await anon.rpc('sa_proposal_tally', { p_id: 'P-1' })).data;
  const sum = weights.reduce((s, w) => s + Number(w.l1) + Number(w.op) + Number(w.vesting), 0);
  check(t?.outcome === 'active' && t.voters === 3 && Math.abs(Number(t.total) - sum) < 1e-6, `anyone can tally it: 3 voters, ${Number(t?.total).toFixed(2)} ARROW counted, still open`);
  close('P-1');
  t = (await anon.rpc('sa_proposal_tally', { p_id: 'P-1' })).data;
  check(t.outcome === 'no quorum' && !t.quorum_met, `closed under 2M: no quorum (${Number(t.total).toFixed(0)} of 2,000,000)`);
  const late = await a.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 1 });
  check(!!late.error && /closed/.test(late.error.message), 'no vote after it closes');

  // Passing, with quorum (lowered on this proposal for the test).
  const p2 = (await a.c.rpc('sa_proposal_create', { p_title: 'A passing one', p_body: '', p_kind: 'engineering' })).data;
  sql(`update public.sa_proposals set quorum = 1000000 where id = '${p2}'`); open(p2);
  await b.c.rpc('sa_proposal_vote', { p_id: p2, p_choice: 1 });
  await a.c.rpc('sa_proposal_vote', { p_id: p2, p_choice: 2 });
  close(p2);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p2 })).data;
  check(t.outcome === 'passed' && t.winner === 1 && t.quorum_met, `For beats Against with quorum: passed (${p2})`);

  // Anyone a proposal pays, or whose company it pays, sits out. A lead names
  // who a funding proposal pays (a non-lead may only recuse themselves).
  sql(`update public.sa_members set role = 'lead' where user_id = '${a.id}'`);
  const p3 = (await a.c.rpc('sa_proposal_create', { p_title: 'Pay B and JPL', p_body: '', p_kind: 'funding', p_payees: [b.id], p_payee_orgs: ['JPL'] })).data;
  sql(`update public.sa_members set role = 'member' where user_id = '${a.id}'`);
  const forge = await a.c.rpc('sa_proposal_create', { p_title: 'Silence D', p_body: '', p_kind: 'governance', p_payees: [d.id], p_key: 'silence' });
  check(!!forge.error && /Only a lead can name another member/.test(forge.error.message), 'a non-lead cannot name another member as a payee (no vote suppression)');
  open(p3);
  const bPays = await b.c.rpc('sa_proposal_vote', { p_id: p3, p_choice: 1 });
  check(!!bPays.error && bPays.error.hint === 'recused' && /pays you/.test(bPays.error.message), `the payee sits out (${bPays.error?.message})`);
  check(!(await c.c.rpc('sa_proposal_vote', { p_id: p3, p_choice: 1 })).error, 'C votes before saying C is part of JPL');
  check(!(await c.c.rpc('sa_affiliation_set', { p_org: 'JPL', p_on: true })).error, 'C says C is part of JPL');
  t = (await anon.rpc('sa_proposal_tally', { p_id: p3 })).data;
  check(t.voters === 0 && Number(t.total) === 0, "the tally drops C's vote: JPL is paid");
  const cAgain = await c.c.rpc('sa_proposal_vote', { p_id: p3, p_choice: 1 });
  check(!!cAgain.error && /pays JPL/.test(cAgain.error.message), 'and C can no longer vote on it');
  const notMine = await c.c.rpc('sa_affiliation_set', { p_org: 'JW', p_on: true, p_user: a.id });
  check(!!notMine.error, "only a lead changes someone else's companies");

  // Withdrawing.
  const p4 = (await a.c.rpc('sa_proposal_create', { p_title: 'Withdraw me', p_body: '', p_kind: 'governance' })).data;
  check(!!(await b.c.rpc('sa_proposal_cancel', { p_id: p4 })).error, 'someone else can\'t withdraw it');
  check(!(await a.c.rpc('sa_proposal_cancel', { p_id: p4 })).error && (await anon.rpc('sa_proposal_tally', { p_id: p4 })).data.outcome === 'withdrawn', 'its author withdraws it before voting opens');
  const p5 = (await a.c.rpc('sa_proposal_create', { p_title: 'Open, then withdrawn by a lead', p_body: '', p_kind: 'governance' })).data;
  open(p5);
  check(!!(await a.c.rpc('sa_proposal_cancel', { p_id: p5 })).error, 'once voting opens, its author can\'t');
  sql(`update public.sa_members set role = 'lead' where user_id = '${b.id}'`);
  const noWhy = await b.c.rpc('sa_proposal_cancel', { p_id: p5 });
  check(!!noWhy.error && /why/.test(noWhy.error.message), 'a lead has to say why');
  check(!(await b.c.rpc('sa_proposal_cancel', { p_id: p5, p_reason: 'Duplicate of P-1' })).error, 'a lead withdraws an open one, saying why');

  // More than For/Against: the choice with the most weight, ties undecided.
  const p6 = (await a.c.rpc('sa_proposal_create', { p_title: 'Pick a colour', p_body: '', p_kind: 'engineering', p_choices: ['Red', 'Blue', 'Green'] })).data;
  sql(`update public.sa_proposals set quorum = 1 where id = '${p6}'`); open(p6);
  await b.c.rpc('sa_proposal_vote', { p_id: p6, p_choice: 2 });
  close(p6);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p6 })).data;
  check(t.outcome === 'decided' && t.winner === 2, 'with named choices, the one with the most weight wins');
  const one = await a.c.rpc('sa_proposal_create', { p_title: 'One choice', p_body: '', p_kind: 'governance', p_choices: ['Only'] });
  check(!!one.error, 'a proposal needs at least two choices');

  // The chain can't be read: nothing is made.
  const before = sql(`select value from public.sa_counters where name = 'proposal'`);
  sql(`update public.sa_chain_rpc set url = 'http://127.0.0.1:9/' where network = '10'`);
  try {
    const down = await a.c.rpc('sa_proposal_create', { p_title: 'While Optimism is unreachable', p_body: '', p_kind: 'governance' });
    check(!!down.error, `no proposal while a chain can't be read (${(down.error?.message ?? '').slice(0, 70)})`);
    check(sql(`select value from public.sa_counters where name = 'proposal'`) === before, 'and no number is used up');
  } finally {
    sql(`update public.sa_chain_rpc set url = 'https://optimism-rpc.publicnode.com' where network = '10'`);
  }

  // Public reads, no direct writes.
  const { data: pub } = await anon.from('sa_proposal_votes').select('proposal_id,choice').eq('proposal_id', 'P-1');
  check(pub?.length === 3, 'ballots are public');
  const { error: w1 } = await anon.from('sa_proposal_votes').insert({ proposal_id: 'P-1', user_id: a.id, choice: 1 });
  const { error: w2 } = await a.c.from('sa_proposal_weights').update({ l1: 1e9 }).eq('proposal_id', 'P-1');
  const { data: rpcRows } = await a.c.from('sa_chain_rpc').select('*');
  check(!!w1 && (w2 || true) && sql(`select max(l1) < 1e9 from public.sa_proposal_weights`) === 't' && !(rpcRows ?? []).length, 'nobody writes ballots or weights directly, and the RPC endpoints are private');

  // Company recusal can't be dodged by un-declaring the company (b is a lead by now).
  await c.c.rpc('sa_affiliation_set', { p_org: 'DodgeCo', p_on: true });
  const dodge = (await b.c.rpc('sa_proposal_create', { p_title: 'Pay DodgeCo', p_body: '', p_kind: 'funding', p_payee_orgs: ['DodgeCo'], p_key: 'dodge' })).data;
  open(dodge);
  const recused0 = await c.c.rpc('sa_proposal_vote', { p_id: dodge, p_choice: 1 });
  check(!!recused0.error && recused0.error.hint === 'recused', 'a member affiliated with the paid company is recused');
  await c.c.rpc('sa_affiliation_set', { p_org: 'DodgeCo', p_on: false });
  const dodged = await c.c.rpc('sa_proposal_vote', { p_id: dodge, p_choice: 1 });
  check(!!dodged.error && dodged.error.hint === 'recused', 'un-declaring the company after the proposal exists does not dodge recusal');

  // Clean up.
  sql(`delete from public.sa_proposals; update public.sa_counters set value = 0 where name = 'proposal'; delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}','${SMALL}','${LATE}')`);
  for (const u of [a.id, b.id, c.id, d.id]) await admin.auth.admin.deleteUser(u);
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
