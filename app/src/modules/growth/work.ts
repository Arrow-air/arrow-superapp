// Growth and Ops' Work log (Gavin, Dec 11). A trusted team member logs
// something they're taking on to solve a real problem: a one-off task, an
// ongoing task, or a small project, each more than an hour or two. They log
// it whenever suits: as an intention, while it's under way, or once it's
// done, and keep it updated. Once a week the Senate review goes through
// what's new: it pays for work (retroactive compensation), or asks to talk it
// over and refine the project, including work already started. Trust is the
// point: these are small, low-risk pieces the team keeps close tabs on.
// For now only the trusted circle (core and leads) sees it; it goes public
// once the process settles. In the demo the Senate is the demo menu's "I'm in the Senate" box; live, a lead stands in for it (senate.ts).
// Live, the log is sa_growth_work and its history sa_growth_work_updates
// (supabase/migrations/20261211200000_sa_growth_work.sql): the database lets
// only the trusted circle read them until a lead opens them to everyone, and
// every write goes through its sa_growth_work_* function. The demo keeps the
// log in this browser (localStorage).
import { computed, reactive, watch } from 'vue';
import { onTeam } from '../registry/community';
import { inSenate } from '../senate';
import { remote, sb } from '../../lib/backend';
import { session } from '../../lib/session';

export type WorkKind = 'one-off' | 'ongoing' | 'project';
export type WorkStage = 'planned' | 'doing' | 'done';
/** Where it stands with the Senate review. */
export type Review = 'waiting' | 'talk' | 'paid';
export interface WorkUpdate { at: string; by: string; text: string; senate?: boolean }
export interface WorkItem {
  id: string;
  title: string;
  /** The problem, and what you're doing about it. */
  body: string;
  kind: WorkKind;
  stage: WorkStage;
  by: string;
  /** Rough hours, so far or expected; optional. */
  hours: number | null;
  /** What they'd suggest it's worth, in USD; optional, the Senate decides. */
  ask: number | null;
  review: Review;
  paidUsd: number | null;
  updates: WorkUpdate[];
  at: string;
}

/** Who logs work: core contributors and leads. */
export const trusted = onTeam;
/** The Senate's part (pay, talk it over): modules/senate.ts. */
export const senate = inSenate;
export const KIND_LABEL: Record<WorkKind, string> = { 'one-off': 'One-off task', ongoing: 'Ongoing task', project: 'Small project' };
export const STAGE_LABEL: Record<WorkStage, string> = { planned: 'Planned', doing: 'In progress', done: 'Done' };
export const REVIEW_LABEL: Record<Review, string> = { waiting: 'For the next review', talk: 'To talk over', paid: 'Paid' };

const today = () => new Date().toISOString().slice(0, 10);

// Sample entries so the log has something to show; the page labels them.
const SEED: WorkItem[] = [
  { id: 'G-1', title: 'Clip the August meetup flights for socials', body: 'Nobody has posted the meetup footage yet. Cutting a 60-second vertical and landscape version with captions for X and LinkedIn.', kind: 'one-off', stage: 'done', by: 'julius', hours: 4, ask: 80, review: 'waiting', paidUsd: null, updates: [{ at: '2026-12-08', by: 'julius', text: 'Both cuts are in the shared drive; posted on X.' }], at: '2026-12-05' },
  { id: 'G-2', title: 'Monthly contributor update', body: 'Each month: what shipped in each project, who did it, and what is open, posted to the forum. Taking this on as an ongoing job.', kind: 'ongoing', stage: 'doing', by: 'erick', hours: 3, ask: 100, review: 'waiting', paidUsd: null, updates: [], at: '2026-12-01' },
  { id: 'G-3', title: 'A CRM for partner and grower contacts', body: 'Contacts live in three spreadsheets and people\'s DMs. Planning to pick a tool, import them, and write a one-page note on how the team uses it.', kind: 'project', stage: 'planned', by: 'thomas', hours: 10, ask: 400, review: 'talk', paidUsd: null, updates: [{ at: '2026-12-04', by: 'senate', text: 'Worth doing. Check the community registry first, it may already cover most of this.', senate: true }], at: '2026-11-30' },
  { id: 'G-4', title: 'Spanish Quiver one-pager', body: 'For the Texas and Mexico grower outreach: translated the one-pager, kept the layout.', kind: 'one-off', stage: 'done', by: 'julius', hours: 3, ask: 60, review: 'paid', paidUsd: 60, updates: [], at: '2026-10-30' },
];

const KEY = 'arrow.growth.work.v2';
const read = (): WorkItem[] => { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) as WorkItem[] : structuredClone(SEED); } catch { return structuredClone(SEED); } };
export const work = reactive({
  items: remote ? [] as WorkItem[] : read(),
  phase: (remote ? 'idle' : 'ready') as 'idle' | 'loading' | 'ready' | 'error',
  error: '',
  /** Live: a lead opened the log to everyone. */
  public: false,
  /** Live: the tables aren't there yet (the migration isn't applied). */
  unavailable: false,
  busy: false,
});
if (!remote) watch(() => work.items, (items) => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage unavailable */ } }, { deep: true });
export const isSample = (w: WorkItem) => !remote && SEED.some((s) => s.id === w.id);
/** Who may read the log: the trusted circle, or everyone once it's public. */
export const canRead = computed(() => trusted.value || work.public);

// Live ---------------------------------------------------------------------------
/* eslint-disable @typescript-eslint/no-explicit-any */
const who = (uid: string | null) => (!uid ? '' : uid === session.userId ? 'me' : uid);
const day = (iso: string) => iso.slice(0, 10);
export async function loadWork(force = false) {
  if (!remote || (work.phase === 'loading') || (work.phase === 'ready' && !force)) return;
  if (work.phase !== 'ready') work.phase = 'loading';
  try {
    const [st, items, ups] = await Promise.all([
      sb!.from('sa_growth_settings').select('public').maybeSingle(),
      sb!.from('sa_growth_work').select('*').order('updated_at', { ascending: false }),
      sb!.from('sa_growth_work_updates').select('*').order('created_at', { ascending: true }),
    ]);
    const err = st.error ?? items.error ?? ups.error;
    if (err) {
      if (/does not exist|schema cache|not find/i.test(err.message)) { work.unavailable = true; work.phase = 'ready'; return; }
      throw new Error(err.message);
    }
    work.public = !!(st.data as any)?.public;
    const byWork = new Map<string, WorkUpdate[]>();
    for (const u of (ups.data ?? []) as any[]) {
      const list = byWork.get(u.work_id) ?? [];
      list.push({ at: day(u.created_at), by: u.senate ? 'senate' : who(u.author_id), text: u.body || (u.stage ? `Moved to ${STAGE_LABEL[u.stage as WorkStage].toLowerCase()}.` : ''), senate: u.senate });
      byWork.set(u.work_id, list);
    }
    work.items = ((items.data ?? []) as any[]).map((r): WorkItem => ({
      id: r.id, title: r.title, body: r.body, kind: r.kind, stage: r.stage, by: who(r.author_id),
      hours: r.hours == null ? null : Number(r.hours), ask: r.ask_usd == null ? null : Number(r.ask_usd),
      review: r.review, paidUsd: Number(r.paid_usd) || null, updates: byWork.get(r.id) ?? [], at: day(r.created_at),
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

/** Returns the new entry's id, or null when it didn't save. */
export async function log(p: { title: string; body: string; kind: WorkKind; stage: WorkStage; hours: number | null; ask: number | null }): Promise<string | null> {
  if (remote) {
    const id = await live('sa_growth_work_log', { p_title: p.title, p_body: p.body, p_kind: p.kind, p_stage: p.stage, p_hours: p.hours, p_ask: p.ask, p_key: crypto.randomUUID() });
    return typeof id === 'string' ? id : null;
  }
  const item: WorkItem = { ...p, id: nextId(), by: 'me', review: 'waiting', paidUsd: null, updates: [], at: today() };
  work.items.unshift(item);
  return item.id;
}
/** The owner's update: a note, and where it's got to. Anything new goes back for review. */
export async function update(id: string, text: string, stage: WorkStage): Promise<boolean> {
  if (remote) return !!(await live('sa_growth_work_update', { p_id: id, p_body: text, p_stage: stage }));
  const w = find(id); if (!w) return false;
  if (text.trim()) w.updates.push({ at: today(), by: 'me', text: text.trim() });
  w.stage = stage;
  if (w.review !== 'paid') w.review = 'waiting';
  return true;
}
export async function pay(id: string, usd: number, text = ''): Promise<boolean> {
  if (remote) return !!(await live('sa_growth_work_pay', { p_id: id, p_usd: usd, p_note: text || null }));
  const w = find(id); if (!w || !senate.value) return false;
  w.review = 'paid'; w.paidUsd = (w.paidUsd ?? 0) + usd;
  w.updates.push({ at: today(), by: 'senate', text: text.trim() || `Paid $${usd.toLocaleString('en-US')}.`, senate: true });
  return true;
}
export async function talk(id: string, text: string): Promise<boolean> {
  if (remote) return !!(await live('sa_growth_work_talk', { p_id: id, p_note: text }));
  const w = find(id); if (!w || !senate.value || !text.trim()) return false;
  w.review = 'talk';
  w.updates.push({ at: today(), by: 'senate', text: text.trim(), senate: true });
  return true;
}
/** A lead opens the log to everyone, or back to the trusted circle. Live only. */
export async function setPublic(on: boolean): Promise<boolean> {
  if (!remote) return false;
  return !!(await live('sa_growth_work_set_public', { p_on: on }));
}
