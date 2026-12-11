// Arrow's binding votes: proposals voted with linked ARROW, by the rules
// Snapshot ran under the Jan 2024 bylaws vote (15,000 ARROW to propose,
// voting opens a day later and runs 7 days, a 2M quorum across every choice,
// ARROW on Ethereum and Optimism plus vesting). The app is the venue since
// Snapshot stopped taking arrowair.eth's proposals (Thomas, Dec 3 2026).
// One rule is new (Thomas, Dec 6 2026): no account counts for more than a
// third of the weight counted; an account above that counts as exactly a
// third (cap.ts), and the quorum counts the capped weight.
//
// Live, the database reads the chains once when a proposal is made and keeps
// every linked wallet's ARROW at those blocks; votes and the tally come from
// there (supabase/migrations/20261203100000_sa_governance.sql). Anyone a
// proposal pays, or whose company it pays, sits out (Thomas, Dec 3).
//
// The demo runs the same rules in this browser with sample proposals and
// sample voters (the registry's invented people), and counts the visitor's
// linked wallets as they are now.
import { computed, reactive, watch } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import { remote, sb } from '../../lib/backend';
import { requireSignIn, session } from '../../lib/session';
import { SAMPLE_PEOPLE } from '../../data/registry-sample';
import { myLinks, powerFor } from '../wallet/wallet';
import type { SideGroup } from '../registry/community';
import { capLevel, counted } from './cap';

export const RULES = {
  proposeMin: 15_000,
  quorum: 2_000_000,
  delayMs: 24 * 3600_000,
  periodMs: 7 * 24 * 3600_000,
  /** No account counts for more than 1/cap of the weight counted (sa_governance_rules' 'cap'). */
  cap: 3,
};
export const BASIC = ['For', 'Against', 'Abstain'];
/**
 * The public record (Dec 7 2026): a scheduled job in Arrow-air/dao-votes copies every closed or
 * withdrawn proposal there, in full, within about 15 minutes, never rewrites a copy, and opens an
 * issue there if the database changes afterwards.
 */
export const ARCHIVE = { label: 'github.com/Arrow-air/dao-votes', url: 'https://github.com/Arrow-air/dao-votes' };
export const recordUrl = (id: string) => `${ARCHIVE.url}/blob/main/proposals/${encodeURIComponent(id)}.json`;
export type Kind = 'governance' | 'funding' | 'engineering';
export const KINDS: Record<Kind, { label: string; hint: string }> = {
  governance: { label: 'Governance', hint: 'AIPs, rules, leads, the board' },
  funding: { label: 'Funding', hint: 'Money out of the treasury: projects, grants, bounties' },
  engineering: { label: 'Engineering', hint: 'Design and build choices' },
};

export interface Proposal {
  id: string; title: string; body: string; kind: Kind; choices: string[];
  authorId: string | null; discussion: string | null; payees: string[]; payeeOrgs: string[];
  createdAt: string; startsAt: string; endsAt: string;
  l1Block: number; opBlock: number; snapshotAt: string; quorum: number;
  /** The cap its rules were made with (3: a third), or null for the old, uncapped count. */
  cap: number | null;
  cancelledAt: string | null; cancelReason: string | null;
  sample?: boolean;
}
export interface Weight { proposalId: string; address: string; userId: string | null; l1: number; op: number; vesting: number }
export interface Ballot { proposalId: string; userId: string; choice: number; reason: string | null; votedAt: string }
/** removedAt: when the member took the company off their list (kept, as the database keeps it). */
export interface Affiliation { userId: string; org: string; removedAt?: string | null }
export type Outcome = 'pending' | 'active' | 'no quorum' | 'passed' | 'rejected' | 'decided' | 'tied' | 'withdrawn';

export const gov = reactive({
  proposals: [] as Proposal[],
  weights: [] as Weight[],
  ballots: [] as Ballot[],
  affiliations: [] as Affiliation[],
  phase: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '',
  /** Live: the tables aren't there yet (the migration waits for its ship). */
  unavailable: false,
  /** Ticks once a minute so open/closed states move on screen. */
  now: Date.now(),
});
setInterval(() => { gov.now = Date.now(); }, 60_000);

// Who's who ---------------------------------------------------------------------------------
const SAMPLE_VOTERS: { id: string; arrow: number }[] = [
  { id: 'maya', arrow: 412_000 }, { id: 'jake', arrow: 88_500 }, { id: 'diego', arrow: 1_150_000 }, { id: 'hannah', arrow: 23_400 },
  { id: 'tomasz', arrow: 640_000 }, { id: 'noor', arrow: 15_200 }, { id: 'omar', arrow: 305_000 }, { id: 'aiko', arrow: 9_800 },
];
const sampleName = (id: string) => SAMPLE_PEOPLE.find((p) => p.id === id)?.name ?? id;
export const me = () => (remote ? session.userId ?? '' : 'me');
export function nameOf(userId: string | null) {
  if (!userId) return 'Someone';
  if (userId === me()) return 'You';
  if (!remote) return sampleName(userId);
  return session.members[userId]?.display_name ?? 'A member';
}

// Counting -----------------------------------------------------------------------------------
export const weightRows = (p: Proposal) => gov.weights.filter((w) => w.proposalId === p.id);
export const ballotsOf = (p: Proposal) => gov.ballots.filter((b) => b.proposalId === p.id);
const rowTotal = (w: Weight) => w.l1 + w.op + w.vesting;
/** An account's ARROW on this proposal: its wallets at the proposal's blocks. */
export const weightOf = (p: Proposal, userId: string) => weightRows(p).filter((w) => w.userId === userId).reduce((s, w) => s + rowTotal(w), 0);
/** Who the proposal pays among this account's own and its companies: 'you', a company, or null.
 *  As sa_proposal_pays: a company counts while it's on the list, or if it came off only after the proposal was made. */
export function paysWhom(p: Proposal, userId: string): string | null {
  if (p.payees.includes(userId)) return 'you';
  return gov.affiliations.find((a) => a.userId === userId && p.payeeOrgs.includes(a.org)
    && (!a.removedAt || Date.parse(a.removedAt) > Date.parse(p.createdAt)))?.org ?? null;
}
export const isBasic = (p: Proposal) => p.choices.length === 3 && p.choices.every((c, i) => c === BASIC[i]);
export function phaseOf(p: Proposal, now = gov.now): 'withdrawn' | 'pending' | 'active' | 'closed' {
  if (p.cancelledAt) return 'withdrawn';
  if (now < Date.parse(p.startsAt)) return 'pending';
  if (now < Date.parse(p.endsAt)) return 'active';
  return 'closed';
}
export interface Capped { userId: string; weight: number; counted: number }
export interface Tally {
  /** Each choice's weight, capped; total is their sum, and the quorum is checked against it. */
  scores: number[]; total: number; voters: number; quorumMet: boolean; winner: number | null; outcome: Outcome; recused: string[];
  /** The proposal's cap (3), or null for the old count. */
  cap: number | null;
  /** The level accounts over a third count as, or null when nobody is over it; 0 with fewer than three accounts. */
  capAt: number | null;
  /** The accounts over it, heaviest first: their ARROW and what it counts as. */
  capped: Capped[];
  /** The counted ballots' ARROW before the cap. */
  uncappedTotal: number;
}
/** The same count as sa_proposal_tally: recused ballots never count, then the cap. */
export function tally(p: Proposal, now = gov.now): Tally {
  const scores = p.choices.map(() => 0);
  let voters = 0;
  const recused: string[] = [];
  const counting: { userId: string; choice: number; weight: number }[] = [];
  for (const b of ballotsOf(p)) {
    if (paysWhom(p, b.userId)) { recused.push(b.userId); continue; }
    if (b.choice >= 1 && b.choice <= scores.length) { counting.push({ userId: b.userId, choice: b.choice, weight: weightOf(p, b.userId) }); voters++; }
  }
  const cap = p.cap ?? null;
  const capAt = cap === null ? null : capLevel(counting.map((c) => c.weight), cap);
  for (const c of counting) scores[c.choice - 1] += counted(c.weight, capAt);
  const capped = capAt === null ? [] : counting.filter((c) => c.weight > capAt)
    .map((c) => ({ userId: c.userId, weight: c.weight, counted: capAt }))
    .sort((a, b) => b.weight - a.weight || a.userId.localeCompare(b.userId));
  const uncappedTotal = counting.reduce((s, c) => s + c.weight, 0);
  const total = scores.reduce((a, b) => a + b, 0);
  let winner: number | null = null;
  if (isBasic(p)) winner = scores[0] > scores[1] ? 1 : scores[1] > scores[0] ? 2 : null;
  else {
    const max = Math.max(...scores);
    winner = max > 0 && scores.filter((s) => s === max).length === 1 ? scores.indexOf(max) + 1 : null;
  }
  const ph = phaseOf(p, now);
  const quorumMet = total >= p.quorum;
  const outcome: Outcome = ph === 'withdrawn' ? 'withdrawn' : ph === 'pending' ? 'pending' : ph === 'active' ? 'active'
    : !quorumMet ? 'no quorum' : isBasic(p) ? (winner === 1 ? 'passed' : 'rejected') : winner === null ? 'tied' : 'decided';
  return { scores, total, voters, quorumMet, winner, outcome, recused, cap, capAt, capped, uncappedTotal };
}

// Loading ------------------------------------------------------------------------------------
const num = (v: unknown) => Number(v) || 0;
export async function loadGovernance(force = false) {
  if (gov.phase === 'loading' || (gov.phase === 'ready' && !force)) return;
  gov.phase = gov.phase === 'ready' ? 'ready' : 'loading';
  if (!remote) { loadDemo(); gov.phase = 'ready'; return; }
  try {
    const [p, w, b, a] = await Promise.all([
      sb!.from('sa_proposals').select('*').order('created_at', { ascending: false }),
      sb!.from('sa_proposal_weights').select('*'),
      sb!.from('sa_proposal_votes').select('*'),
      sb!.from('sa_affiliations').select('user_id,org,removed_at'),
    ]);
    const err = p.error ?? w.error ?? b.error ?? a.error;
    if (err) {
      if (/does not exist|schema cache|not find/i.test(err.message)) { gov.unavailable = true; gov.phase = 'ready'; return; }
      throw new Error(err.message);
    }
    gov.proposals = (p.data ?? []).map((r) => ({
      id: r.id, title: r.title, body: r.body ?? '', kind: r.kind, choices: r.choices ?? BASIC,
      authorId: r.author_id, discussion: r.discussion, payees: r.payees ?? [], payeeOrgs: r.payee_orgs ?? [],
      createdAt: r.created_at, startsAt: r.starts_at, endsAt: r.ends_at, l1Block: num(r.l1_block), opBlock: num(r.op_block),
      snapshotAt: r.snapshot_at, quorum: num(r.quorum), cap: r.rules?.cap == null ? null : num(r.rules.cap),
      cancelledAt: r.cancelled_at, cancelReason: r.cancel_reason,
    }));
    gov.weights = (w.data ?? []).map((r) => ({ proposalId: r.proposal_id, address: r.address, userId: r.user_id, l1: num(r.l1), op: num(r.op), vesting: num(r.vesting) }));
    gov.ballots = (b.data ?? []).map((r) => ({ proposalId: r.proposal_id, userId: r.user_id, choice: r.choice, reason: r.reason, votedAt: r.voted_at }));
    gov.affiliations = (a.data ?? []).map((r) => ({ userId: r.user_id, org: r.org, removedAt: r.removed_at ?? null }));
    gov.unavailable = false;
    gov.phase = 'ready';
  } catch (e) {
    gov.error = (e as Error).message;
    gov.phase = 'error';
  }
}

// Demo state ---------------------------------------------------------------------------------
// v2: proposals carry their cap (Dec 6 2026); a v1 demo would count without it.
// v3: the sample proposals are written in Markdown (Dec 7 2026).
// v4: more samples, so the list has a few of each (Dec 11 2026).
const DEMO_KEY = 'arrow-demo.governance.v4';
interface DemoState { proposals: Proposal[]; weights: Weight[]; ballots: Ballot[]; affiliations: Affiliation[]; next: number }
function seed(): DemoState {
  const day = 24 * 3600_000;
  const t = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  const mk = (id: string, title: string, body: string, kind: Kind, choices: string[], created: number, extra: Partial<Proposal> = {}): Proposal => ({
    id, title, body, kind, choices, authorId: 'tomasz', discussion: null, payees: [], payeeOrgs: [],
    createdAt: iso(created), startsAt: iso(created + RULES.delayMs), endsAt: iso(created + RULES.delayMs + RULES.periodMs),
    l1Block: 26_540_000 + Math.round((created - t) / 12_000), opBlock: 160_300_000 + Math.round((created - t) / 2_000), snapshotAt: iso(created),
    quorum: RULES.quorum, cap: RULES.cap, cancelledAt: null, cancelReason: null, sample: true, ...extra,
  });
  // Diego's 1.15M is over a third of what's counted on P-1 and P-2, so it counts as a third there.
  const proposals = [
    mk('P-1', 'Sample: ratify moving Arrow\'s votes to app.arrowair.com', SAMPLE_P1, 'governance', BASIC, t - 3 * day, { authorId: 'maya' }),
    mk('P-2', 'Sample: fund the BMS board bounty, 5,000 USDC', 'A sample funding proposal. It pays **Costa Fabrication** (Rafael\'s shop), so anyone in that shop sits out.\n\n- Deliverable: the BMS board, assembled and tested\n- Paid on acceptance: 5,000 USDC', 'funding', BASIC, t - 12 * day, { authorId: 'diego', payeeOrgs: ['Costa Fabrication'] }),
    mk('P-3', 'Sample: busbar metal for the 14S9P', 'A sample engineering choice between two options a lead has cleared.', 'engineering', ['Copper', 'H62 brass'], t - 0.2 * day, { authorId: 'omar' }),
    // More of each, so the list has something to scan (Gavin, Dec 11).
    mk('P-4', 'Sample: a second PT2 build weekend in Houston, 1,800 USDC', 'A sample funding proposal: travel and cells for six builders over one weekend.', 'funding', BASIC, t - 0.5 * day, { authorId: 'maya' }),
    mk('P-5', 'Sample: the default telemetry radio for Quiver', 'A sample engineering choice between three radios a lead has cleared.', 'engineering', ['RFD900x', 'Herelink', 'Doodle Labs Mini'], t - 0.8 * day, { authorId: 'tomasz' }),
    mk('P-6', 'Sample: adopt the Quiver Dev Kit v1.1 part list', 'A sample engineering proposal: freeze the v1.1 BOM so kits can be quoted.', 'engineering', BASIC, t - 20 * day, { authorId: 'tomasz' }),
    mk('P-7', 'Sample: pay for a second Longshot test rig, 3,200 USDC', 'A sample funding proposal that was voted down.', 'funding', BASIC, t - 28 * day, { authorId: 'omar' }),
    mk('P-8', 'Sample: move the weekly call to Thursdays', 'A sample governance proposal that never reached the quorum.', 'governance', BASIC, t - 35 * day, { authorId: 'hannah' }),
    mk('P-9', 'Sample: fund a carbon-fibre arm jig, 900 USDC', 'A sample funding proposal its author withdrew.', 'funding', BASIC, t - 14 * day, { authorId: 'jake', cancelledAt: new Date(t - 13.6 * day).toISOString(), cancelReason: "Rafael's shop already has one" }),
  ];
  const weights: Weight[] = [];
  for (const p of proposals) for (const v of SAMPLE_VOTERS) weights.push({ proposalId: p.id, address: `sample:${v.id}`, userId: v.id, l1: Math.round(v.arrow * 0.3), op: v.arrow - Math.round(v.arrow * 0.3), vesting: 0 });
  const vote = (proposalId: string, userId: string, choice: number, reason: string | null = null, ago = day): Ballot => ({ proposalId, userId, choice, reason, votedAt: iso(t - ago) });
  const ballots = [
    vote('P-1', 'maya', 1, 'We can\'t vote anywhere else right now.'), vote('P-1', 'diego', 1), vote('P-1', 'tomasz', 1), vote('P-1', 'omar', 2, 'I\'d rather pay for Snapshot.'), vote('P-1', 'hannah', 3),
    vote('P-2', 'diego', 1, null, 5 * day), vote('P-2', 'maya', 1, null, 5 * day), vote('P-2', 'tomasz', 1, null, 6 * day), vote('P-2', 'jake', 2, null, 6 * day), vote('P-2', 'omar', 1, null, 7 * day),
    vote('P-6', 'tomasz', 1, null, 18 * day), vote('P-6', 'maya', 1, 'Kits need a frozen list to be quoted.', 17 * day), vote('P-6', 'diego', 1, null, 16 * day), vote('P-6', 'jake', 1, null, 15 * day), vote('P-6', 'omar', 1, null, 14 * day), vote('P-6', 'aiko', 2, 'The GNSS module is still open.', 13 * day),
    vote('P-7', 'omar', 1, null, 26 * day), vote('P-7', 'diego', 2, 'One rig is enough until PT2 flies.', 25 * day), vote('P-7', 'tomasz', 2, null, 24 * day), vote('P-7', 'maya', 1, null, 23 * day), vote('P-7', 'jake', 2, null, 22 * day), vote('P-7', 'hannah', 3, null, 21 * day),
    vote('P-8', 'hannah', 1, null, 33 * day), vote('P-8', 'noor', 1, null, 31 * day), vote('P-8', 'aiko', 2, 'Thursdays clash with Tokyo mornings.', 30 * day), vote('P-8', 'jake', 1, null, 29 * day),
  ];
  return { proposals, weights, ballots, affiliations: [{ userId: 'jake', org: 'Costa Fabrication' }], next: 10 };
}
// The first sample shows what a proposal written in Markdown looks like.
const SAMPLE_P1 = `A sample proposal for the demo. Snapshot stopped taking the space's proposals, so the DAO votes here, by the same rules.

## What changes

- **Where:** app.arrowair.com instead of Snapshot.
- **The rules:** as before. 15,000 ARROW to propose, a day's delay, 7 days to vote, a 2M quorum, the same voting power.
- **One new rule:** no account counts for more than a third of the ARROW counted.

## Why

Snapshot's sequencer refuses the space: two of its three strategies are on Optimism, which isn't on its free list. See the [token-voting notes](https://github.com/Arrow-air/arrow-superapp/blob/main/ideas/token-weighted-governance.md).

| | Snapshot | The app |
|---|---|---|
| To propose | 15,000 ARROW | 15,000 ARROW |
| Quorum | 2M | 2M, capped |
| Record | IPFS | [Arrow-air/dao-votes](https://github.com/Arrow-air/dao-votes) |

> Every closed vote is copied to a public record within about 15 minutes.`;
let demo: DemoState;
function loadDemo() {
  try { demo = JSON.parse(localStorage.getItem(DEMO_KEY) ?? 'null') ?? seed(); } catch { demo = seed(); }
  syncDemoVisitor();
  loadDemoView();
}
function saveDemo() {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(demo)); } catch { /* storage unavailable */ }
  loadDemoView();
}
// Copies, so every change reaches the views (the demo edits its own objects, which Vue doesn't watch).
function loadDemoView() {
  const copy: DemoState = JSON.parse(JSON.stringify(demo));
  gov.proposals = copy.proposals.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  gov.weights = copy.weights;
  gov.ballots = copy.ballots;
  gov.affiliations = copy.affiliations;
}
/** Demo: the visitor's linked wallets, as they are now, count on every proposal. */
function syncDemoVisitor() {
  demo.weights = demo.weights.filter((w) => w.userId !== 'me');
  for (const p of demo.proposals) {
    for (const l of myLinks.value) {
      const pw = powerFor(l);
      const parts = pw && pw !== 'loading' && 'parts' in pw ? pw.parts : [0, 0, 0];
      demo.weights.push({ proposalId: p.id, address: l.address, userId: 'me', l1: parts[0] ?? 0, op: parts[1] ?? 0, vesting: parts[2] ?? 0 });
    }
  }
}
// Demo: a wallet linked (or its ARROW read) after the page loaded counts at once.
watch(() => myLinks.value.map((l) => { const pw = powerFor(l); return `${l.address}:${pw && pw !== 'loading' && 'total' in pw ? pw.total : 0}`; }).join('|'), () => {
  if (!remote && demo) { syncDemoVisitor(); saveDemo(); }
});
/** What else the demo keeps for the DAO (the discussion) and puts back on Reset demo. */
export const demoResets: (() => void)[] = [];
export function resetDemoGovernance() {
  demo = seed();
  syncDemoVisitor();
  saveDemo();
  // The discussion's sample comments come back too, even before its page has loaded (discussion.ts).
  try { localStorage.removeItem('arrow-demo.governance-discussion.v1'); } catch { /* storage unavailable */ }
  for (const r of demoResets) r();
}
/** Demo only: skip the day before voting opens, or end the vote now, to see what happens. */
export function demoShift(p: Proposal, what: 'open' | 'close') {
  const d = demo.proposals.find((x) => x.id === p.id);
  if (!d) return;
  if (what === 'open') d.startsAt = new Date(Date.now() - 1_000).toISOString();
  else d.endsAt = new Date(Date.now() - 1_000).toISOString();
  gov.now = Date.now();
  saveDemo();
}

// Acting -------------------------------------------------------------------------------------
export const myArrowNow = computed(() => myLinks.value.reduce((s, l) => {
  const pw = powerFor(l);
  return s + (pw && pw !== 'loading' && 'total' in pw ? pw.total : 0);
}, 0));
export interface Draft { title: string; body: string; kind: Kind; choices: string[]; discussion: string; payees: string[]; payeeOrgs: string[]; key: string }
export async function propose(d: Draft): Promise<string> {
  if (!requireSignIn()) throw new Error('Sign in first');
  const choices = d.choices.map((c) => c.trim()).filter(Boolean);
  if (!d.title.trim()) throw new Error('A proposal needs a title');
  if (choices.length < 2 || choices.length > 20) throw new Error('Give 2 to 20 choices');
  if (remote) {
    const { data, error } = await sb!.rpc('sa_proposal_create', {
      p_title: d.title.trim(), p_body: d.body, p_kind: d.kind, p_choices: choices, p_discussion: d.discussion.trim() || null,
      p_payees: d.payees, p_payee_orgs: d.payeeOrgs.map((o) => o.trim()).filter(Boolean), p_key: d.key,
    });
    if (error) throw new Error(error.message);
    await loadGovernance(true);
    return data as string;
  }
  syncDemoVisitor();
  if (myArrowNow.value < RULES.proposeMin) throw new Error(`Proposing takes 15,000 ARROW in your linked wallets; they hold ${Math.round(myArrowNow.value).toLocaleString('en-US')}`);
  const id = `P-${demo.next++}`;
  const t = Date.now();
  demo.proposals.push({
    id, title: d.title.trim(), body: d.body, kind: d.kind, choices: [...choices], authorId: 'me', discussion: d.discussion.trim() || null,
    payees: [...d.payees], payeeOrgs: d.payeeOrgs.map((o) => o.trim()).filter(Boolean), createdAt: new Date(t).toISOString(),
    startsAt: new Date(t + RULES.delayMs).toISOString(), endsAt: new Date(t + RULES.delayMs + RULES.periodMs).toISOString(),
    l1Block: 26_550_000, opBlock: 160_350_000, snapshotAt: new Date(t).toISOString(), quorum: RULES.quorum, cap: RULES.cap, cancelledAt: null, cancelReason: null,
  });
  for (const v of SAMPLE_VOTERS) demo.weights.push({ proposalId: id, address: `sample:${v.id}`, userId: v.id, l1: Math.round(v.arrow * 0.3), op: v.arrow - Math.round(v.arrow * 0.3), vesting: 0 });
  syncDemoVisitor();
  saveDemo();
  return id;
}
export async function vote(p: Proposal, choice: number, reason: string) {
  if (!requireSignIn()) throw new Error('Sign in first');
  if (remote) {
    const { error } = await sb!.rpc('sa_proposal_vote', { p_id: p.id, p_choice: choice, p_reason: reason || null });
    if (error) throw new Error(error.message);
    await loadGovernance(true);
    return;
  }
  const ph = phaseOf(p);
  if (ph === 'pending') throw new Error(`Voting on ${p.id} hasn't opened yet`);
  if (ph !== 'active') throw new Error(`Voting on ${p.id} has closed`);
  if (weightOf(p, 'me') <= 0) throw new Error('Your linked wallets hold no ARROW, so you have no vote. Link a wallet on Your Arrow.');
  const pays = paysWhom(p, 'me');
  if (pays) throw new Error(`${p.id} pays ${pays}, so you sit out this one`);
  demo.ballots = [...demo.ballots.filter((b) => !(b.proposalId === p.id && b.userId === 'me')), { proposalId: p.id, userId: 'me', choice, reason: reason || null, votedAt: new Date().toISOString() }];
  saveDemo();
}
export async function withdraw(p: Proposal, reason: string) {
  if (remote) {
    const { error } = await sb!.rpc('sa_proposal_cancel', { p_id: p.id, p_reason: reason || null });
    if (error) throw new Error(error.message);
    await loadGovernance(true);
    return;
  }
  const d = demo.proposals.find((x) => x.id === p.id)!;
  d.cancelledAt = new Date().toISOString();
  d.cancelReason = reason || null;
  saveDemo();
}
export const canWithdraw = (p: Proposal) => {
  const ph = phaseOf(p);
  if (ph === 'withdrawn' || ph === 'closed') return false;
  const lead = remote ? session.member?.role === 'lead' : false;
  return lead || (p.authorId === me() && ph === 'pending');
};
export const myCompanies = computed(() => gov.affiliations.filter((a) => a.userId === me() && !a.removedAt).map((a) => a.org));
export async function setCompany(org: string, on: boolean) {
  const o = org.trim();
  if (!o) return;
  if (remote) {
    const { error } = await sb!.rpc('sa_affiliation_set', { p_org: o, p_on: on });
    if (error) throw new Error(error.message);
    await loadGovernance(true);
    return;
  }
  // Kept when removed, as the database keeps it: a proposal made before still has you sit out.
  const rest = demo.affiliations.filter((a) => !(a.userId === 'me' && a.org === o));
  const was = demo.affiliations.find((a) => a.userId === 'me' && a.org === o);
  if (on) demo.affiliations = [...rest, { userId: 'me', org: o, removedAt: null }];
  else if (was && !was.removedAt) demo.affiliations = [...rest, { ...was, removedAt: new Date().toISOString() }];
  saveDemo();
}

// The sidebar --------------------------------------------------------------------------------
export function daoSidebar(route: RouteLocationNormalizedLoaded): SideGroup[] {
  const view = String(route.query.view ?? 'all');
  const onList = route.path === '/dao/proposals';
  const count = (ph: string) => gov.proposals.filter((p) => ph === 'all' || phaseOf(p) === ph || (ph === 'closed' && phaseOf(p) === 'withdrawn')).length;
  const item = (id: string, label: string, icon: 'ballot' | 'clock-quarter' | 'padlock' | 'stack') => ({
    id: `view:${id}`, label, icon, to: { path: '/dao/proposals', query: (id === 'all' ? {} : { view: id }) as Record<string, string> }, active: onList && view === id,
    count: gov.phase === 'ready' ? count(id) : undefined,
  });
  return [
    { id: 'proposals', label: 'Proposals', items: [item('all', 'All', 'stack'), item('active', 'Voting now', 'ballot'), item('pending', 'Opening soon', 'clock-quarter'), item('closed', 'Closed', 'padlock')] },
    { id: 'make', label: 'Propose', items: [{ id: 'new', label: 'New proposal', icon: 'plus', to: '/dao/proposals/new', active: route.path === '/dao/proposals/new' }] },
  ];
}

// Formatting ---------------------------------------------------------------------------------
export const arrow = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })}M` : n >= 1e4 ? `${Math.round(n / 1e3).toLocaleString('en-US')}K` : Math.round(n).toLocaleString('en-US'));
export function until(iso: string, now = gov.now) {
  const ms = Date.parse(iso) - now;
  const h = Math.round(Math.abs(ms) / 3600_000);
  const span = h >= 48 ? `${Math.round(h / 24)} days` : h >= 1 ? `${h} h` : `${Math.max(1, Math.round(Math.abs(ms) / 60_000))} min`;
  return ms >= 0 ? `in ${span}` : `${span} ago`;
}
export const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const COUNTS = ['none', 'one', 'two', 'three', 'four', 'five', 'six'];
/** The cap in words: a third, and the three accounts a vote needs. */
export const capWords = (d: number) => ({
  share: d === 2 ? 'half' : d === 3 ? 'a third' : d === 4 ? 'a quarter' : `1/${d}`,
  accounts: COUNTS[d] ?? String(d),
});
export const outcomeLabel: Record<Outcome, string> = {
  pending: 'Opening soon', active: 'Voting now', 'no quorum': 'No quorum', passed: 'Passed', rejected: 'Rejected', decided: 'Decided', tied: 'Tied', withdrawn: 'Withdrawn',
};
