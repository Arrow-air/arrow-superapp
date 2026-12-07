// Arrow's binding votes against a real Supabase (a local stack, as for
// e2e/wallet-local.cjs), reading the real chains through the http extension.
// Accounts get real holders' addresses linked straight into the local
// database (signing for them isn't possible; the link itself is tested in
// wallet-local.cjs), so weights are real ARROW and are checked against
// Snapshot's own scorer at the same block. Time is moved by editing the
// proposal's window, locally. Never run it against the shared Supabase.
// The one-account cap: public.sa_cap_level against e2e/cap-cases.json
// (exactly) and against src/modules/governance/cap.ts on random sets, then
// tallies where the cap, recusal and quorum on the capped total decide the
// outcome (weights set on the proposal, locally, for round numbers).
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... SERVICE=sb_secret_... DB=postgresql://... node e2e/governance-local.cjs
const { createClient } = require('@supabase/supabase-js');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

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
// cap.ts as the app builds it, to hold the database's count against.
const cap = (() => {
  const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '../src/modules/governance/cap.ts')], bundle: true, format: 'cjs', platform: 'node', write: false });
  const m = { exports: {} };
  new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports);
  return m.exports;
})();
const near = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y)) + 1e-12;
const numArr = (ws) => `array[${ws.map((w) => `${w}::numeric`).join(',')}]::numeric[]`;
// An account's weight on a proposal, set locally (every wallet row of it: the first gets it, the rest 0).
const setWeight = (pid, uid, arrow) => sql(`update public.sa_proposal_weights w set l1 = case when w.address = (select min(address) from public.sa_proposal_weights where proposal_id = '${pid}' and user_id = '${uid}') then ${arrow} else 0 end, op = 0, vesting = 0 where w.proposal_id = '${pid}' and w.user_id = '${uid}'`);

async function capHelper(anon) {
  // Every shared case, exactly: the database reads the strings digit for digit.
  const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, 'cap-cases.json'), 'utf8'));
  const rows = cases.map((c, i) => `(${i}, ${numArr(c.weights)}, ${c.d}, ${c.capAt === null ? 'null::numeric' : `${c.capAt}::numeric`})`).join(',');
  const got = sql(`select json_agg(json_build_object('i', i, 'ok', public.sa_cap_level(w, d) is not distinct from e, 'at', public.sa_cap_level(w, d)::text) order by i) from (values ${rows}) v(i, w, d, e)`);
  for (const r of JSON.parse(got)) check(r.ok, `sa_cap_level: ${cases[r.i].name} (${r.at ?? 'none'})`);
  // Random sets (seeded), against cap.ts: what each account counts as agrees to 1e-9.
  let seed = 6122026;
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const sets = Array.from({ length: 400 }, (_, i) => ({
    d: 2 + (i % 3),
    w: Array.from({ length: Math.floor(rnd() * 9) }, (_, j) => (i % 4 === 0 ? String(1 + Math.floor(rnd() * 6))
      : i % 4 === 1 ? (rnd() * 1e7).toFixed(6) : i % 4 === 2 ? String(j === 0 ? Math.floor(5e6 + rnd() * 1e7) : Math.floor(rnd() * 2e6)) : (rnd() < 0.2 ? 0 : rnd() * 1000).toFixed(18))),
  }));
  const levels = JSON.parse(sql(`select json_agg(public.sa_cap_level(w, d)::text order by i) from (values ${sets.map((s, i) => `(${i}, ${numArr(s.w)}, ${s.d})`).join(',')}) v(i, w, d)`));
  const off = sets.filter((s, i) => {
    const w = s.w.map(Number);
    const db = levels[i] === null ? null : Number(levels[i]);
    const ts = cap.capLevel(w, s.d);
    return !w.every((x) => near(cap.counted(x, db), cap.counted(x, ts)));
  });
  check(!off.length, `sa_cap_level and cap.ts agree on 400 random sets${off.length ? `: ${JSON.stringify(off.slice(0, 2))}` : ''}`);
  const { error } = await anon.rpc('sa_cap_level', { p_weights: [10, 1], p_cap: 3 });
  check(!!error, 'the helper isn\'t callable through the API (the tally is)');
}

(async () => {
  sql(`delete from public.sa_wallet_links where address in ('${VESTED}','${BIG}','${SMALL}','${LATE}')`);
  const a = await member('a'); const b = await member('b'); const c = await member('c'); const d = await member('d');
  link(VESTED, a.id); link(BIG, b.id); link(SMALL, c.id);
  const anon = client();
  await capHelper(anon);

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
  check(row.rules.cap === 3 && /more than 1\/cap of the weight counted/.test(row.rules.cap_rule) && row.rules.quorum_counts === 'every choice, Abstain too, by capped weight', 'the cap travels with it too: 3, the rule in words, quorum on capped weight');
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
  check(t?.outcome === 'active' && t.voters === 3 && Math.abs(Number(t.uncapped_total) - sum) < 1e-6, `anyone can tally it: 3 voters, ${Number(t?.uncapped_total).toFixed(2)} ARROW voted, still open`);
  // The three real holders, capped: the same as cap.ts on their weights.
  const own = (uid) => weights.filter((w) => w.user_id === uid).reduce((s, w) => s + Number(w.l1) + Number(w.op) + Number(w.vesting), 0);
  const at1 = cap.capLevel([own(a.id), own(b.id), own(c.id)], 3);
  const want1 = [own(a.id), own(b.id), own(c.id)].map((x) => cap.counted(x, at1));
  check(t.cap === 3 && at1 !== null && near(Number(t.cap_at), at1) && near(Number(t.total), want1.reduce((x, y) => x + y, 0))
    && [0, 1, 2].every((k) => near(Number(t.scores[k]), want1[k])) && t.capped.some((x) => x.user_id === b.id && near(Number(x.counted), at1)),
  `capped as cap.ts counts it: B's ${Math.round(own(b.id)).toLocaleString('en-US')} counts as ${Number(t.cap_at).toFixed(2)}, ${Number(t.total).toFixed(2)} counted`);
  close('P-1');
  t = (await anon.rpc('sa_proposal_tally', { p_id: 'P-1' })).data;
  check(t.outcome === 'no quorum' && !t.quorum_met, `closed under 2M: no quorum (${Number(t.total).toFixed(0)} of 2,000,000)`);
  const late = await a.c.rpc('sa_proposal_vote', { p_id: 'P-1', p_choice: 1 });
  check(!!late.error && /closed/.test(late.error.message), 'no vote after it closes');

  // Two accounts can't pass a vote (a third can't hold with two); the same
  // votes under the old rules (no cap) pass. Quorum lowered for the test.
  const p2 = (await a.c.rpc('sa_proposal_create', { p_title: 'A passing one', p_body: '', p_kind: 'engineering' })).data;
  sql(`update public.sa_proposals set quorum = 1000000 where id = '${p2}'`); open(p2);
  await b.c.rpc('sa_proposal_vote', { p_id: p2, p_choice: 1 });
  await a.c.rpc('sa_proposal_vote', { p_id: p2, p_choice: 2 });
  close(p2);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p2 })).data;
  check(t.outcome === 'no quorum' && Number(t.total) === 0 && Number(t.cap_at) === 0 && t.capped.length === 2 && t.capped.every((x) => Number(x.counted) === 0) && Number(t.uncapped_total) > 1e6,
    `two accounts voting: both count 0, no quorum (${Math.round(Number(t.uncapped_total)).toLocaleString('en-US')} ARROW voted)`);
  sql(`update public.sa_proposals set rules = jsonb_set(rules, '{cap}', 'null') where id = '${p2}'`);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p2 })).data;
  check(t.outcome === 'passed' && t.winner === 1 && t.quorum_met && t.cap === null && t.cap_at === null && !t.capped.length && near(Number(t.total), Number(t.uncapped_total)),
    `a proposal whose rules have no cap keeps the old count: For beats Against with quorum, passed (${p2})`);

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

  // More than For/Against: the choice with the most weight, capped, wins.
  const p6 = (await a.c.rpc('sa_proposal_create', { p_title: 'Pick a colour', p_body: '', p_kind: 'engineering', p_choices: ['Red', 'Blue', 'Green'] })).data;
  sql(`update public.sa_proposals set quorum = 1 where id = '${p6}'`); open(p6);
  setWeight(p6, b.id, 10); setWeight(p6, a.id, 9); setWeight(p6, c.id, 8);
  await b.c.rpc('sa_proposal_vote', { p_id: p6, p_choice: 2 });
  await a.c.rpc('sa_proposal_vote', { p_id: p6, p_choice: 2 });
  await c.c.rpc('sa_proposal_vote', { p_id: p6, p_choice: 1 });
  close(p6);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p6 })).data;
  check(t.outcome === 'decided' && t.winner === 2 && Number(t.cap_at) === 8 && t.scores.map(Number).join() === '8,16,0',
    'with named choices, the one with the most weight wins: (10, 9, 8) all count 8, Blue 16 to Red 8');

  // The cap decides it. B's 12M is capped at a third: two 1.5M accounts
  // outvote it. D's 50M would have set the cap at 3M, but D's company is paid,
  // so D sits out and the cap is worked out without it. Then quorum on the
  // capped total: 12M with two 100-ARROW accounts counts 300, short of 2M; the
  // others need about 1.33M of their own (b is a lead by now).
  const p7 = (await b.c.rpc('sa_proposal_create', { p_title: 'The cap decides', p_body: '', p_kind: 'funding', p_payee_orgs: ['CapCo'], p_key: 'cap-decides' })).data;
  open(p7);
  setWeight(p7, a.id, 1500000); setWeight(p7, b.id, 12000000); setWeight(p7, c.id, 1500000); setWeight(p7, d.id, 50000000);
  check(!(await b.c.rpc('sa_proposal_vote', { p_id: p7, p_choice: 2 })).error && !(await a.c.rpc('sa_proposal_vote', { p_id: p7, p_choice: 1 })).error
    && !(await c.c.rpc('sa_proposal_vote', { p_id: p7, p_choice: 1 })).error && !(await d.c.rpc('sa_proposal_vote', { p_id: p7, p_choice: 1 })).error,
  `${p7}: B (12M) Against; A, C (1.5M each) and D (50M) For`);
  await d.c.rpc('sa_affiliation_set', { p_org: 'CapCo', p_on: true });
  close(p7);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p7 })).data;
  check(t.voters === 3 && Number(t.uncapped_total) === 15000000 && Number(t.cap_at) === 1500000 && t.capped.length === 1 && t.capped[0].user_id === b.id && Number(t.capped[0].weight) === 12000000 && Number(t.capped[0].counted) === 1500000,
    'D sits out (CapCo is paid) and the cap is worked out without D: B\'s 12M counts as 1.5M');
  check(t.outcome === 'passed' && t.winner === 1 && t.scores.map(Number).join() === '3000000,1500000,0' && Number(t.total) === 4500000 && t.quorum_met,
    'passed: For 3M to Against 1.5M, 4.5M counted of a 2M quorum (uncapped, 12M Against would have won)');
  const p8 = (await b.c.rpc('sa_proposal_create', { p_title: 'Quorum on the capped total', p_body: '', p_kind: 'governance', p_key: 'cap-quorum' })).data;
  open(p8);
  setWeight(p8, b.id, 12000000); setWeight(p8, a.id, 100); setWeight(p8, c.id, 100);
  await b.c.rpc('sa_proposal_vote', { p_id: p8, p_choice: 1 });
  await a.c.rpc('sa_proposal_vote', { p_id: p8, p_choice: 2 });
  await c.c.rpc('sa_proposal_vote', { p_id: p8, p_choice: 3 });
  close(p8);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p8 })).data;
  check(t.outcome === 'no quorum' && !t.quorum_met && Number(t.total) === 300 && Number(t.uncapped_total) === 12000200 && t.scores.map(Number).join() === '100,100,100',
    'quorum on the capped total: 12M For with two 100-ARROW accounts counts 300, no quorum (12,000,200 raw would have passed)');
  setWeight(p8, a.id, 666666); setWeight(p8, c.id, 666666);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p8 })).data;
  const short = Number(t.total);
  setWeight(p8, a.id, 666667); setWeight(p8, c.id, 666667);
  t = (await anon.rpc('sa_proposal_tally', { p_id: p8 })).data;
  check(short === 1999998 && Number(t.total) === 2000001 && t.quorum_met && t.outcome === 'rejected',
    'beside a capped 12M, the others need about 1.33M: 1,333,332 counts 1,999,998 (short), 1,333,334 counts 2,000,001 (quorum)');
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
