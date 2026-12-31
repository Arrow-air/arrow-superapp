// The Work board (Gavin, Dec 14), grown from Growth and Ops' Work log (Dec 11).
// Bounties take longer to write than agents take to claim, so Arrow pays for
// work after the fact: a member logs what they're doing or did, in any
// project or Arrow-wide upkeep (answering comments, reviews, tokens spent),
// as an idea, under way or done, with their hours. Once a week the Senate
// review sets its level (AIP-004's 1 to 5) and pays hours × that level's rate,
// in the person's blend of USDC and ARROW (at least 10% ARROW, the ARROW part
// ×1.5), with expenses back at cost. Nothing is guaranteed: the review can
// talk it over, or say not for now. An idea can be backed up front, so the
// person knows the Senate expects to fund it; anyone may still start at their
// own risk. Every signed-in member can read it and log work (Gavin, Dec 17):
// nothing pays out from the board itself, the Senate reviews each entry by
// hand every week. It began with the trusted circle only. In the demo the
// Senate is the demo menu's "I'm in the Senate" box; live, a lead stands in for it (senate.ts).
// Live, the board is sa_growth_work and its history sa_growth_work_updates
// (supabase/migrations/20261211200000_sa_growth_work.sql, and
// 20261214300000_sa_work_board.sql for projects, levels and expenses): any
// signed-in account reads them, and every write goes through its sa_work_*
// function. The demo keeps the board
// in this browser (localStorage).
import { computed, reactive, watch } from 'vue';
import { viewer } from '../registry/community';
import { inSenate } from '../senate';
import { remote, sb } from '../../lib/backend';
import { session } from '../../lib/session';
import type { ClaimKind } from '../home/claims';

export type WorkKind = 'one-off' | 'ongoing' | 'project' | 'upkeep';
export type WorkStage = 'planned' | 'doing' | 'done';
/** Where it stands with the Senate review. In the demo, an approved entry
 *  waits for the next payout, goes into a Safe batch ('queued'), and is paid
 *  once that batch executes (payouts.ts, Gavin, Dec 17). */
export type Review = 'waiting' | 'talk' | 'declined' | 'approved' | 'queued' | 'paid';
export type Level = 1 | 2 | 3 | 4 | 5;
/** Where an entry came from: the claimed thread, support message or pull request review (Gavin, Dec 15). */
export interface WorkSource { kind: ClaimKind; ref: string; url: string | null; label: string | null }
export interface WorkUpdate { at: string; by: string; text: string; senate?: boolean }
/** Evidence (Gavin, Dec 17): links that show the work happened, a PR, a commit,
 *  a post, a doc, added by the person who logged it. A mock for now: the demo
 *  keeps them; live has no column for them yet. */
export type EvidenceKind = 'pr' | 'commit' | 'issue' | 'post' | 'doc' | 'file' | 'link';
export interface Evidence { url: string; label: string; kind: EvidenceKind; at: string }
/** What the review paid: the level, the hours it counted, and the split. */
export interface Paid { level: Level; hours: number; usd: number; usdc: number; arrow: number; price: number; expenses: number }
export interface WorkItem {
  id: string;
  title: string;
  /** The problem, and what you're doing about it. */
  body: string;
  /** A project id from frame/nav, or 'arrow' for Arrow-wide work. */
  project: string;
  kind: WorkKind;
  stage: WorkStage;
  by: string;
  /** Hours, so far or expected; optional until the review. */
  hours: number | null;
  /** The level the person thinks it is; the Senate sets the real one. */
  suggest: Level | null;
  /** Their blend: the share paid in ARROW, 10 to 100 in steps of 5 (AIP-004). */
  arrowPct: number;
  /** Money they spent on it (tokens, credits, parts), in USD, and what for. */
  expense: number | null;
  expenseNote: string;
  /** The Senate backed the idea up front: go ahead, it expects to fund it. */
  backed: boolean;
  review: Review;
  paid: Paid | null;
  updates: WorkUpdate[];
  at: string;
  /** Logged from a claim: what it was, so the claim links here and it isn't logged twice. */
  source?: WorkSource | null;
  /** The payout batch it went out in (B-1, …), once proposed to the Safe. */
  batch?: string | null;
  /** Links that show the work: PRs, posts, docs (Gavin, Dec 17). */
  evidence?: Evidence[];
}

/** What a pasted link is, and a short label for it, from its URL. */
export function readLink(raw: string): { url: string; kind: EvidenceKind; label: string } | null {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`); } catch { return null; }
  if (!u.hostname.includes('.')) return null;
  const host = u.hostname.replace(/^www\./, '');
  const seg = u.pathname.split('/').filter(Boolean);
  if (host === 'github.com' && seg.length >= 4) {
    const repo = `${seg[0]}/${seg[1]}`;
    if (seg[2] === 'pull') return { url: u.href, kind: 'pr', label: `PR ${seg[3]} · ${repo}` };
    if (seg[2] === 'commit') return { url: u.href, kind: 'commit', label: `Commit ${seg[3].slice(0, 7)} · ${repo}` };
    if (seg[2] === 'issues') return { url: u.href, kind: 'issue', label: `Issue ${seg[3]} · ${repo}` };
  }
  if (/\.(pdf|png|jpe?g|gif|mp4|mov|zip|csv|stl|step)$/i.test(u.pathname)) return { url: u.href, kind: 'file', label: `${decodeURIComponent(seg[seg.length - 1])} · ${host}` };
  if (/^(docs|drive)\.google\.com$|notion\.(so|site)$|hackmd\.io$/.test(host)) return { url: u.href, kind: 'doc', label: host.startsWith('drive') ? 'Google Drive file' : host.startsWith('docs') ? 'Google Doc' : `Doc · ${host}` };
  if (/^(x|twitter)\.com$|discord\.com$|forum\.|discourse|youtube\.com$|youtu\.be$|reddit\.com$/.test(host)) return { url: u.href, kind: 'post', label: host === 'x.com' || host === 'twitter.com' ? 'Post on X' : host === 'discord.com' ? 'Discord message' : host.includes('youtu') ? 'YouTube video' : `Post · ${host}` };
  return { url: u.href, kind: 'link', label: `${host}${u.pathname.length > 1 ? u.pathname.replace(/\/$/, '') : ''}` };
}
/** Its evidence: the claim it was logged from first, then the links added. */
export function evidenceOf(w: WorkItem): Evidence[] {
  const src: Evidence[] = w.source?.url ? [{ url: w.source.url, label: `Logged from ${w.source.label ?? w.source.ref}`, kind: w.source.kind === 'review' ? 'pr' : 'post', at: w.at }] : [];
  return [...src, ...(w.evidence ?? [])];
}
/** Done and up for review with nothing linked: a nudge, not a rule; some work
 *  (calls, support) has nothing to link. */
export const needsEvidence = (w: WorkItem) => w.stage === 'done' && (w.review === 'waiting' || w.review === 'talk') && evidenceOf(w).length === 0;

/** Who reads the board and logs work: anyone signed in. */
export const canPost = computed(() => viewer.value !== 'public');
/** The Senate's part (level, pay, back, talk over): modules/senate.ts. */
export const senate = inSenate;
export const KIND_LABEL: Record<WorkKind, string> = { upkeep: 'Upkeep', 'one-off': 'One-off task', ongoing: 'Ongoing task', project: 'Micro project' };
export const KIND_HINT: Record<WorkKind, string> = {
  upkeep: 'Answering comments, reviews, support: the shared chores',
  'one-off': 'Something that gets done once',
  ongoing: 'Something you keep doing',
  project: 'A small project you propose or run',
};
export const STAGE_LABEL: Record<WorkStage, string> = { planned: 'Idea', doing: 'In progress', done: 'Done' };
export const REVIEW_LABEL: Record<Review, string> = { waiting: 'For the next review', talk: 'To talk over', declined: 'Not for now', approved: 'Approved', queued: 'In the Safe queue', paid: 'Paid' };
/** Approved or in the Safe queue: decided, the money not yet out. */
export const beingPaid = (w: WorkItem) => w.review === 'approved' || w.review === 'queued';

// AIP-004's levels and hourly rates, its ARROW multiplier and minimum share.
export const AIP004 = 'https://github.com/Arrow-air/dao-aips/blob/main/AIPs/AIP-004.md';
export const LEVELS: Level[] = [1, 2, 3, 4, 5];
export const RATE: Record<Level, number> = { 1: 19, 2: 34, 3: 48, 4: 64, 5: 75 };
export const LEVEL_HINT: Record<Level, string> = { 1: 'Small help', 2: 'Regular work', 3: 'Solid work', 4: 'Highly skilled', 5: 'Really impactful' };
export const ARROW_BONUS = 1.5;
export const MIN_ARROW = 10;
export const ARROW_STEPS = Array.from({ length: 19 }, (_, i) => MIN_ARROW + i * 5);
/** What hours at a level come to, in the person's blend at an ARROW price. */
export function payout(hours: number, level: Level, arrowPct: number, price: number) {
  const usd = hours * RATE[level];
  const usdc = usd * (1 - arrowPct / 100);
  const arrow = price > 0 ? (usd * (arrowPct / 100) / price) * ARROW_BONUS : 0;
  return { usd, usdc, arrow };
}
/** Every project's own, plus Arrow-wide. */
export const ARROW_WIDE = 'arrow';

const today = () => new Date().toISOString().slice(0, 10);

// Sample entries so the board has something to show. The page no longer labels
// them (Gavin, Dec 17); each row carries data-sample, and isSample() and SEED
// are where to clear them out in one go.
// No updates here: a shared [] would be one history for every entry that leaves it out.
const base = { suggest: null, arrowPct: MIN_ARROW, expense: null, expenseNote: '', backed: false, paid: null } as const;
const SEED: WorkItem[] = [
  { ...base, id: 'G-1', evidence: [{ url: 'https://x.com/arrowair/status/1866001', label: 'Post on X', kind: 'post', at: '2026-12-09' }, { url: 'https://drive.google.com/file/d/meetup-cuts', label: 'Google Drive file', kind: 'doc', at: '2026-12-09' }], project: 'growth', title: 'Clip the August meetup flights for socials', body: 'Nobody has posted the meetup footage yet. Cutting a 60-second vertical and landscape version with captions for X and LinkedIn.', kind: 'one-off', stage: 'done', by: 'julius', hours: 4, suggest: 2, arrowPct: 25, review: 'waiting', updates: [{ at: '2026-12-08', by: 'julius', text: 'Both cuts are in the shared drive; posted on X.' }], at: '2026-12-05' },
  { ...base, id: 'G-5', project: ARROW_WIDE, title: 'Answered the Discord support backlog', body: 'Fourteen questions in #support had sat for over a week: battery connectors, the Dev Kit BOM, two Longshot shipping questions. Answered them all and pointed three to existing threads.', kind: 'upkeep', stage: 'done', by: 'karan', hours: 1.5, suggest: 2, updates: [], review: 'waiting', at: '2026-12-12' },
  { ...base, id: 'G-6', evidence: [{ url: 'https://github.com/Arrow-air/longshot/pull/41', label: 'PR 41 · Arrow-air/longshot', kind: 'pr', at: '2026-12-11' }, { url: 'https://docs.google.com/document/d/thermal-test', label: 'Google Doc', kind: 'doc', at: '2026-12-11' }], project: 'longshot', title: 'Pack thermal test, with the logs read by an agent', body: 'Ran the 30-minute hover thermal test on the Longshot pack and had Claude go through the 2 GB of logs for cell drift. Write-up and plots are in the Longshot repo.', kind: 'one-off', stage: 'done', by: 'zeynep', hours: 6, suggest: 4, arrowPct: 50, expense: 38, expenseNote: 'Claude API tokens for the log analysis (receipt in the write-up)', updates: [], review: 'waiting', at: '2026-12-10' },
  { ...base, id: 'G-7', project: 'quiver', title: 'Rough-field landing gear for Quiver', body: 'Growers keep asking about landing in stubble. Proposing a swappable taller gear: CAD, two printed sets, and a field test. About 20 hours.', kind: 'project', stage: 'planned', by: 'alperen', hours: 20, suggest: 4, arrowPct: 30, backed: true, review: 'waiting', updates: [{ at: '2026-12-09', by: 'senate', text: 'Backed: go ahead. Share the CAD before printing the second set.', senate: true }], at: '2026-12-07' },
  { ...base, id: 'G-2', project: ARROW_WIDE, title: 'Monthly contributor update', body: 'Each month: what shipped in each project, who did it, and what is open, posted to the forum. Taking this on as an ongoing job.', kind: 'ongoing', stage: 'doing', by: 'erick', hours: 3, updates: [], review: 'waiting', at: '2026-12-01' },
  { ...base, id: 'G-3', project: 'growth', title: 'A CRM for partner and grower contacts', body: 'Contacts live in three spreadsheets and people\'s DMs. Planning to pick a tool, import them, and write a one-page note on how the team uses it.', kind: 'project', stage: 'planned', by: 'thomas', hours: 10, suggest: 3, review: 'talk', updates: [{ at: '2026-12-04', by: 'senate', text: 'Worth doing. Check the community registry first, it may already cover most of this.', senate: true }], at: '2026-11-30' },
  { ...base, id: 'G-4', evidence: [{ url: 'https://drive.google.com/file/d/quiver-es.pdf', label: 'Google Drive file', kind: 'doc', at: '2026-12-02' }], project: 'growth', title: 'Spanish Quiver one-pager', body: 'For the Texas and Mexico grower outreach: translated the one-pager, kept the layout.', kind: 'one-off', stage: 'done', by: 'julius', hours: 3, suggest: 2, arrowPct: 20, review: 'paid', paid: { level: 2, hours: 3, usd: 102, usdc: 81.6, arrow: 291.43, price: 0.105, expenses: 0 }, updates: [{ at: '2026-11-04', by: 'senate', text: 'Level 2, 3 hours: $81.60 USDC and 291 ARROW.', senate: true }], at: '2026-10-30' },
  // More samples for trying the board out (Gavin, Dec 17): every stage and
  // review, one of yours, one with no hours, a long title, and more projects.
  { ...base, id: 'G-8', project: 'spearhead', title: 'Bring the Spearhead motor mount drawings up to date with the V2 bolt pattern and the revised carbon plate thickness', body: 'The drawings in the repo still show the V1 four-bolt pattern and 3 mm plate. Redrawing both views, adding the 2.5 mm plate and the new standoffs, and exporting PDFs for the build guide.', kind: 'one-off', stage: 'doing', by: 'kbm', hours: 5, suggest: 3, arrowPct: 15, updates: [{ at: '2026-12-13', by: 'kbm', text: 'Top view done; side view next.' }], review: 'waiting', at: '2026-12-11' },
  { ...base, id: 'G-9', project: 'caribou', title: 'Weather-sealing test for the Caribou avionics bay', body: 'Nobody knows how the bay does in rain. Idea: a garden-hose spray test with moisture strips inside, before the January field trip. Not started; hours depend on whether we need a new gasket.', kind: 'one-off', stage: 'planned', by: 'alex', hours: null, review: 'waiting', updates: [], at: '2026-12-14' },
  { ...base, id: 'G-10', project: 'community', title: 'Welcome thread for new Discord members', body: 'New members land in #general with no pointer to where things are. Wrote a pinned welcome post: the projects, where to ask, how the Work board and bounties pay.', kind: 'one-off', stage: 'done', by: 'me', hours: 2, suggest: 2, arrowPct: 50, review: 'waiting', updates: [], at: '2026-12-15' },
  { ...base, id: 'G-11', project: 'dao', title: 'Plain-language summaries of the open AIPs', body: 'Each open AIP gets a five-line summary on the forum: what it changes, who it affects, when it closes. Proposing to do it for every AIP from now on.', kind: 'ongoing', stage: 'doing', by: 'thomas', hours: 4, suggest: 3, arrowPct: 30, review: 'talk', updates: [{ at: '2026-12-09', by: 'senate', text: 'Good idea. Can the summaries go on the Votes page instead of the forum?', senate: true }], at: '2026-12-02' },
  { ...base, id: 'G-12', project: ARROW_WIDE, title: 'Rebranded the slide template', body: 'New colours and fonts for the shared slide deck template.', kind: 'one-off', stage: 'done', by: 'mahmud', hours: 8, suggest: 4, review: 'declined', updates: [{ at: '2026-12-09', by: 'senate', text: 'Not for now: the brand refresh is on hold until the new site ships, so this can\'t be used yet.', senate: true }], at: '2026-12-03' },
  { ...base, id: 'G-13', evidence: [{ url: 'https://github.com/Arrow-air/longshot/commit/8f3c2d1e', label: 'Commit 8f3c2d1 · Arrow-air/longshot', kind: 'commit', at: '2026-11-22' }], project: 'longshot', title: 'Longshot battery harness rework', body: 'Remade the harness with 10 AWG silicone wire and XT90 anti-spark connectors after the old one warmed up in the thermal test.', kind: 'one-off', stage: 'done', by: 'zeynep', hours: 5, suggest: 3, arrowPct: 40, expense: 46, expenseNote: 'Wire, connectors and heat-shrink (receipt in the Longshot repo)', review: 'paid', paid: { level: 3, hours: 5, usd: 240, usdc: 144, arrow: 1371.43, price: 0.105, expenses: 46 }, updates: [{ at: '2026-11-25', by: 'senate', text: 'Level 3, 5 h: $144 USDC and 1,371 ARROW, plus $46 expenses.', senate: true }], at: '2026-11-20' },
  // In payout B-1, waiting in the Safe queue for a signature (payouts.ts).
  { ...base, id: 'G-14', evidence: [{ url: 'https://github.com/Arrow-air/arrow-superapp/issues/12', label: 'Issue 12 · Arrow-air/arrow-superapp', kind: 'issue', at: '2026-12-08' }], project: ARROW_WIDE, title: 'Triaged the stale GitHub issues across the project repos', body: 'Went through 60 issues older than six months: closed the fixed and duplicate ones, labelled the rest, and linked each open one to its project board.', kind: 'upkeep', stage: 'done', by: 'karan', hours: 3, suggest: 2, arrowPct: 20, review: 'queued', batch: 'B-1', paid: { level: 2, hours: 3, usd: 102, usdc: 81.6, arrow: 291.43, price: 0.105, expenses: 0 }, updates: [{ at: '2026-12-10', by: 'senate', text: 'Approved at level 2, 3 h: $81.60 USDC and 291 ARROW.', senate: true }], at: '2026-12-06' },
  { ...base, id: 'G-15', evidence: [{ url: 'https://forum.arrowair.com/t/quiver-pilot-checklist/212', label: 'Post · forum.arrowair.com', kind: 'post', at: '2026-12-09' }], project: 'quiver', title: 'Quiver pilot checklist, printed and laminated for the field kit', body: 'Turned the checklist in the Pilot\'s Handbook into a one-page card, printed and laminated ten for the field kits.', kind: 'one-off', stage: 'done', by: 'alperen', hours: 2, suggest: 2, arrowPct: 50, expense: 24, expenseNote: 'Lamination and printing (receipt attached)', review: 'queued', batch: 'B-1', paid: { level: 2, hours: 2, usd: 68, usdc: 34, arrow: 485.71, price: 0.105, expenses: 24 }, updates: [{ at: '2026-12-10', by: 'senate', text: 'Approved at level 2, 2 h: $34 USDC and 486 ARROW, plus $24 expenses.', senate: true }], at: '2026-12-08' },
];

const KEY = 'arrow.growth.work.v7';
const read = (): WorkItem[] => { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) as WorkItem[] : structuredClone(SEED); } catch { return structuredClone(SEED); } };
export const work = reactive({
  items: remote ? [] as WorkItem[] : read(),
  phase: (remote ? 'idle' : 'ready') as 'idle' | 'loading' | 'ready' | 'error',
  error: '',
  /** Live: the tables aren't there yet (the migration isn't applied). */
  unavailable: false,
  busy: false,
});
if (!remote) watch(() => work.items, (items) => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage unavailable */ } }, { deep: true });
export const isSample = (w: WorkItem) => !remote && SEED.some((s) => s.id === w.id);
/** Waiting on the next review. */
export const forReview = computed(() => work.items.filter((w) => w.review === 'waiting'));

// Live ---------------------------------------------------------------------------
/* eslint-disable @typescript-eslint/no-explicit-any */
const who = (uid: string | null) => (!uid ? '' : uid === session.userId ? 'me' : uid);
const day = (iso: string) => iso.slice(0, 10);
const n = (v: unknown) => (v == null ? null : Number(v));
export async function loadWork(force = false) {
  if (!remote || (work.phase === 'loading') || (work.phase === 'ready' && !force)) return;
  if (work.phase !== 'ready') work.phase = 'loading';
  try {
    const [items, ups] = await Promise.all([
      sb!.from('sa_growth_work').select('*').order('updated_at', { ascending: false }),
      sb!.from('sa_growth_work_updates').select('*').order('created_at', { ascending: true }),
    ]);
    const err = items.error ?? ups.error;
    if (err) {
      if (/does not exist|schema cache|not find/i.test(err.message)) { work.unavailable = true; work.phase = 'ready'; return; }
      throw new Error(err.message);
    }
    const byWork = new Map<string, WorkUpdate[]>();
    for (const u of (ups.data ?? []) as any[]) {
      const list = byWork.get(u.work_id) ?? [];
      list.push({ at: day(u.created_at), by: u.senate ? 'senate' : who(u.author_id), text: u.body || (u.stage ? `Moved to ${STAGE_LABEL[u.stage as WorkStage].toLowerCase()}.` : ''), senate: u.senate });
      byWork.set(u.work_id, list);
    }
    work.items = ((items.data ?? []) as any[]).map((r): WorkItem => ({
      id: r.id, title: r.title, body: r.body, project: r.project ?? 'growth', kind: r.kind, stage: r.stage, by: who(r.author_id),
      hours: n(r.hours), suggest: n(r.suggest_level) as Level | null, arrowPct: Number(r.arrow_pct ?? MIN_ARROW),
      expense: n(r.expense_usd), expenseNote: r.expense_note ?? '', backed: !!r.backed, review: r.review,
      paid: r.review === 'paid' && r.level ? {
        level: r.level, hours: Number(r.paid_hours ?? r.hours ?? 0), usd: Number(r.paid_value_usd ?? r.paid_usd ?? 0),
        usdc: Number(r.paid_usd ?? 0), arrow: Number(r.paid_arrow ?? 0), price: Number(r.paid_price ?? 0), expenses: Number(r.paid_expenses ?? 0),
      } : null,
      updates: byWork.get(r.id) ?? [], at: day(r.created_at),
      source: r.source_ref ? { kind: r.source_kind, ref: r.source_ref, url: r.source_url ?? null, label: r.source_label ?? null } : null,
    }));
    work.unavailable = false; work.error = ''; work.phase = 'ready';
  } catch (e) {
    work.error = (e as Error).message;
    if (work.phase !== 'ready') work.phase = 'error';
  }
}
watch(() => session.userId, () => { if (remote && work.phase !== 'idle') void loadWork(true); });

/** Runs a write: live, the function, then a fresh read; an error shows on the page. Returns whether it worked. */
async function live(fn: string, args: Record<string, unknown>): Promise<unknown> {
  work.busy = true; work.error = '';
  try {
    const { data, error } = await sb!.rpc(fn, args);
    if (error) throw new Error(error.message);
    await loadWork(true);
    return data ?? true;
  } catch (e) {
    work.error = (e as Error).message;
    return null;
  } finally { work.busy = false; }
}

// Writes ---------------------------------------------------------------------------
const nextId = () => `G-${Math.max(0, ...work.items.map((w) => Number(w.id.slice(2)) || 0)) + 1}`;
const find = (id: string) => work.items.find((w) => w.id === id);
const money = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

export type LogFields = Pick<WorkItem, 'title' | 'body' | 'project' | 'kind' | 'stage' | 'hours' | 'suggest' | 'arrowPct' | 'expense' | 'expenseNote' | 'source'>;
/** The entry logged from this thread, message or review, if there is one. */
export const entryFor = (kind: ClaimKind, ref: string) => work.items.find((w) => w.source?.kind === kind && w.source.ref === ref) ?? null;
/** Returns the new entry's id, or null when it didn't save. */
export async function log(p: LogFields): Promise<string | null> {
  if (remote) {
    const id = await live('sa_work_log', {
      p_title: p.title, p_body: p.body, p_project: p.project, p_kind: p.kind, p_stage: p.stage, p_hours: p.hours,
      p_suggest: p.suggest, p_arrow_pct: p.arrowPct, p_expense: p.expense, p_expense_note: p.expenseNote || null, p_key: crypto.randomUUID(),
      p_source_kind: p.source?.kind ?? null, p_source_ref: p.source?.ref ?? null, p_source_url: p.source?.url ?? null, p_source_label: p.source?.label ?? null,
    });
    return typeof id === 'string' ? id : null;
  }
  const dup = p.source ? entryFor(p.source.kind, p.source.ref) : null;
  if (dup) { work.error = `Already logged as ${dup.id}`; return null; }
  work.error = '';
  const item: WorkItem = { ...p, source: p.source ?? null, id: nextId(), by: 'me', backed: false, review: 'waiting', paid: null, updates: [], at: today() };
  work.items.unshift(item);
  return item.id;
}
/** The owner's update: a note, where it's got to, and the hours so far. Anything new goes back for review. */
/** Link evidence to your entry (demo only for now; live has nowhere to keep it). */
export function addEvidence(id: string, raw: string): boolean {
  const w = find(id); const l = readLink(raw);
  if (remote || !w || !l || w.by !== 'me') return false;
  if (evidenceOf(w).some((e) => e.url === l.url)) return false;
  (w.evidence ??= []).push({ ...l, at: today() });
  w.updates.push({ at: today(), by: 'me', text: `Linked evidence: ${l.label}` });
  return true;
}
export function removeEvidence(id: string, url: string) {
  const w = find(id); if (remote || !w || w.by !== 'me' || !w.evidence) return;
  const gone = w.evidence.find((e) => e.url === url); if (!gone) return;
  w.evidence = w.evidence.filter((e) => e.url !== url);
  w.updates.push({ at: today(), by: 'me', text: `Removed evidence: ${gone.label}` });
}
export async function update(id: string, text: string, stage: WorkStage, hours: number | null): Promise<boolean> {
  if (remote) return !!(await live('sa_work_update', { p_id: id, p_body: text, p_stage: stage, p_hours: hours }));
  const w = find(id); if (!w) return false;
  if (text.trim()) w.updates.push({ at: today(), by: 'me', text: text.trim() });
  w.stage = stage;
  if (hours != null) w.hours = hours;
  if (w.review === 'talk' || w.review === 'declined') w.review = 'waiting';
  return true;
}
/** The review sets the level and approves hours × its rate in the person's blend,
 *  plus expenses at cost. Live, that's still "paid" (sa_work_pay); in the demo it's
 *  approved, and goes out in the next payout batch (payouts.ts). */
export async function pay(id: string, level: Level, hours: number, price: number, expenses: boolean, text = ''): Promise<boolean> {
  if (remote) return !!(await live('sa_work_pay', { p_id: id, p_level: level, p_hours: hours, p_price: price, p_expenses: expenses, p_note: text || null }));
  const w = find(id); if (!w || !senate.value || hours <= 0) return false;
  const p = payout(hours, level, w.arrowPct, price);
  const ex = expenses ? (w.expense ?? 0) : 0;
  w.review = 'approved';
  w.paid = { level, hours, usd: p.usd, usdc: Math.round(p.usdc * 100) / 100, arrow: Math.round(p.arrow * 100) / 100, price, expenses: ex };
  const line = `Approved at level ${level}, ${hours} h: ${money(w.paid.usdc)} USDC and ${Math.round(w.paid.arrow).toLocaleString('en-US')} ARROW${ex ? `, plus ${money(ex)} expenses` : ''}.`;
  w.updates.push({ at: today(), by: 'senate', text: text.trim() ? `${line} ${text.trim()}` : line, senate: true });
  return true;
}
export async function talk(id: string, text: string): Promise<boolean> {
  if (remote) return !!(await live('sa_growth_work_talk', { p_id: id, p_note: text }));
  const w = find(id); if (!w || !senate.value || !text.trim()) return false;
  w.review = 'talk';
  w.updates.push({ at: today(), by: 'senate', text: text.trim(), senate: true });
  return true;
}
/** Not for now: the review won't fund it as it stands. The person can revise it, which sends it back. */
export async function decline(id: string, text: string): Promise<boolean> {
  if (remote) return !!(await live('sa_work_decline', { p_id: id, p_note: text }));
  const w = find(id); if (!w || !senate.value || !text.trim()) return false;
  w.review = 'declined';
  w.updates.push({ at: today(), by: 'senate', text: `Not for now: ${text.trim()}`, senate: true });
  return true;
}
/** Back an idea up front: go ahead, the Senate expects to fund it once it's done. */
export async function back(id: string, text = ''): Promise<boolean> {
  if (remote) return !!(await live('sa_work_back', { p_id: id, p_note: text || null }));
  const w = find(id); if (!w || !senate.value) return false;
  w.backed = true;
  w.updates.push({ at: today(), by: 'senate', text: text.trim() ? `Backed: ${text.trim()}` : 'Backed: go ahead.', senate: true });
  return true;
}
