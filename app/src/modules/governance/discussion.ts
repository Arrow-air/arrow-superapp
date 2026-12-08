// The discussion under each proposal (Thomas, Dec 7 2026: "some comments or
// discussion under each proposal"), in Markdown like the proposals. Any member
// comments or replies to a comment; the author edits or deletes their own; a
// lead removes anyone's, saying why. A deleted comment keeps its place for the
// replies under it but loses its words and its author. Comments never touch
// the vote: the proposal, its weights, ballots and count stay as they are.
//
// Live: sa_proposal_comments, written only through sa_proposal_comment,
// sa_proposal_comment_edit and sa_proposal_comment_delete
// (supabase/migrations/20261207100000_sa_proposal_discussion.sql). Loaded on
// its own, so a missing table never takes the proposals down.
// Demo: this browser, with a few sample comments, back to them on Reset demo.
import { reactive } from 'vue';
import { remote, sb } from '../../lib/backend';
import { requireSignIn, session } from '../../lib/session';
import { state as workspace } from '../threads/store';
import { demoResets, me, type Proposal } from './governance';

export const MAX_COMMENT = 10_000;
export interface PComment {
  id: string; proposalId: string; parentId: string | null; authorId: string | null; body: string;
  createdAt: string; editedAt: string | null; deletedAt: string | null; removed: boolean; removeReason: string | null;
}
export const talk = reactive({
  comments: [] as PComment[],
  phase: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
  error: '',
  /** Live: the table isn't there yet (the migration waits for its ship). */
  unavailable: false,
});

const COLS = 'id,proposal_id,parent_id,author_id,body,created_at,edited_at,deleted_at,removed,remove_reason';
/* eslint-disable @typescript-eslint/no-explicit-any */
const fromRow = (r: Record<string, any>): PComment => ({
  id: r.id, proposalId: r.proposal_id, parentId: r.parent_id ?? null, authorId: r.author_id ?? null, body: r.body ?? '',
  createdAt: r.created_at, editedAt: r.edited_at ?? null, deletedAt: r.deleted_at ?? null, removed: !!r.removed, removeReason: r.remove_reason ?? null,
});

let inflight: Promise<void> | null = null;
let again = false;
/** Loads every proposal's comments (the list shows counts). A forced load while one runs runs once more after it. */
export function loadDiscussion(force = false): Promise<void> {
  if (inflight) { if (force) again = true; return inflight; }
  if (talk.phase === 'ready' && !force) return Promise.resolve();
  inflight = (async () => {
    if (talk.phase !== 'ready') talk.phase = 'loading';
    if (!remote) { loadDemo(); talk.phase = 'ready'; return; }
    try {
      const { data, error } = await sb!.from('sa_proposal_comments').select(COLS).order('created_at', { ascending: true });
      if (error) {
        if (/does not exist|schema cache|not find/i.test(error.message)) { talk.unavailable = true; talk.phase = 'ready'; return; }
        throw new Error(error.message);
      }
      talk.comments = (data ?? []).map(fromRow);
      talk.unavailable = false;
      talk.phase = 'ready';
    } catch (e) {
      talk.error = (e as Error).message;
      if (talk.phase !== 'ready') talk.phase = 'error';
    }
  })().finally(() => {
    inflight = null;
    if (again) { again = false; void loadDiscussion(true); }
  });
  return inflight;
}

export const commentsOn = (p: Proposal) => talk.comments.filter((c) => c.proposalId === p.id);
/** Comments still standing on a proposal. */
export const countOn = (p: Proposal) => talk.comments.filter((c) => c.proposalId === p.id && !c.deletedAt).length;
export const isLead = () => (remote ? session.member?.role === 'lead' : workspace.role === 'lead');
export const isMine = (c: PComment) => !!c.authorId && c.authorId === me() && (!remote || !!session.userId);
export const canEdit = (c: PComment) => !c.deletedAt && isMine(c);
export const canDelete = (c: PComment) => !c.deletedAt && (isMine(c) || (isLead() && (!remote || !!session.userId)));

// Writing ------------------------------------------------------------------------------------
// The database keeps a comment as written, less blank lines at the start and whitespace at the end.
const tidy = (s: string) => s.replace(/^(?:[ \t]*\r?\n)+/, '').replace(/\s+$/, '');
function check(body: string) {
  const b = tidy(body);
  if (!b.trim()) throw new Error('Say something first');
  if (b.length > MAX_COMMENT) throw new Error(`Keep a comment under ${MAX_COMMENT.toLocaleString('en-US')} characters`);
  return b;
}
/** A new comment, or a reply under parentId. key: the draft's retry key, so a retry never posts twice. */
export async function postComment(p: Proposal, body: string, parentId: string | null, key: string): Promise<string> {
  if (!requireSignIn()) throw new Error('Sign in first');
  const b = check(body);
  if (remote) {
    const { data, error } = await sb!.rpc('sa_proposal_comment', { p_id: p.id, p_body: b, p_parent: parentId, p_key: key });
    if (error) throw new Error(error.message);
    const id = data as string;
    // Shown at once; the reload brings the database's own copy.
    if (!talk.comments.some((c) => c.id === id)) {
      talk.comments.push({ id, proposalId: p.id, parentId, authorId: me(), body: b, createdAt: new Date().toISOString(), editedAt: null, deletedAt: null, removed: false, removeReason: null });
    }
    void loadDiscussion(true);
    return id;
  }
  const demo = demoState();
  const had = demo.comments.find((c) => c.key === key);
  if (had) return had.id;
  if (parentId && !demo.comments.some((c) => c.id === parentId && c.proposalId === p.id && !c.deletedAt)) throw new Error(`That comment is not on ${p.id} (or was deleted)`);
  const id = `pc-demo-${demo.next++}`;
  demo.comments.push({ id, proposalId: p.id, parentId, authorId: 'me', body: b, createdAt: new Date().toISOString(), editedAt: null, deletedAt: null, removed: false, removeReason: null, key });
  saveDemo();
  return id;
}
export async function editComment(c: PComment, body: string) {
  if (!requireSignIn()) throw new Error('Sign in first');
  const b = check(body);
  if (remote) {
    const { error } = await sb!.rpc('sa_proposal_comment_edit', { p_comment: c.id, p_body: b });
    if (error) throw new Error(error.message);
    const x = talk.comments.find((y) => y.id === c.id);
    if (x && x.body !== b) { x.body = b; x.editedAt = new Date().toISOString(); }
    void loadDiscussion(true);
    return;
  }
  const d = demoState().comments.find((y) => y.id === c.id && !y.deletedAt);
  if (!d) throw new Error('No such comment');
  if (d.authorId !== 'me') throw new Error('You can only edit your own comments');
  if (d.body === b) return;
  d.body = b;
  d.editedAt = new Date().toISOString();
  saveDemo();
}
/** Your own comment, or anyone's as a lead (who says why). */
export async function deleteComment(c: PComment, reason = '') {
  if (!requireSignIn()) throw new Error('Sign in first');
  if (remote) {
    const { error } = await sb!.rpc('sa_proposal_comment_delete', { p_comment: c.id, p_reason: reason.trim() || null });
    if (error) throw new Error(error.message);
    const x = talk.comments.find((y) => y.id === c.id);
    if (x) Object.assign(x, { deletedAt: new Date().toISOString(), removed: !isMine(c), removeReason: isMine(c) ? null : reason.trim() || null, body: '', authorId: null });
    void loadDiscussion(true);
    return;
  }
  const d = demoState().comments.find((y) => y.id === c.id && !y.deletedAt);
  if (!d) throw new Error('No such comment');
  const own = d.authorId === 'me';
  if (!own && workspace.role !== 'lead') throw new Error('You can only delete your own comments');
  if (!own && !reason.trim()) throw new Error('Say why you\'re removing it');
  Object.assign(d, { deletedAt: new Date().toISOString(), removed: !own, removeReason: own ? null : reason.trim(), body: '', authorId: null, editedAt: null });
  saveDemo();
}

/** The discussion as one Markdown file, replies quoted under what they answer. */
export function discussionMarkdown(p: Proposal, nameOf: (id: string | null) => string, link: string): string {
  const all = commentsOn(p);
  const out: string[] = [`# ${p.id}: ${p.title}`, '', `Discussion, as of ${new Date().toUTCString()}. ${link}`, ''];
  const walk = (parent: string | null, depth: number) => {
    for (const c of all.filter((x) => x.parentId === parent)) {
      const q = '> '.repeat(depth);
      const head = c.deletedAt ? (c.removed ? `*Removed by a lead${c.removeReason ? `: ${c.removeReason}` : ''}*` : '*Deleted*')
        : `**${nameOf(c.authorId)}**, ${new Date(c.createdAt).toUTCString()}${c.editedAt ? ' (edited)' : ''}`;
      out.push(`${q}${head}`, q.trimEnd());
      if (!c.deletedAt) for (const l of c.body.split('\n')) out.push(`${q}${l}`.trimEnd());
      out.push('');
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

// Demo ---------------------------------------------------------------------------------------
const DEMO_KEY = 'arrow-demo.governance-discussion.v1';
interface DemoComment extends PComment { key?: string }
interface DemoState { comments: DemoComment[]; next: number }
function seed(): DemoState {
  const t = Date.now();
  const h = 3600_000;
  const at = (ago: number) => new Date(t - ago).toISOString();
  const c = (id: string, proposalId: string, authorId: string, body: string, ago: number, parentId: string | null = null): DemoComment => ({
    id, proposalId, parentId, authorId, body, createdAt: at(ago), editedAt: null, deletedAt: null, removed: false, removeReason: null,
  });
  return {
    next: 1,
    comments: [
      c('pc-s1', 'P-1', 'omar', 'I\'d rather pay for **Snapshot Plus** than move. What does it cost?', 60 * h),
      c('pc-s2', 'P-1', 'maya', 'About $30–50 a proposal, and it still wouldn\'t count the vesting escrows the way we do now. The comparison is in the [token-voting notes](https://github.com/Arrow-air/arrow-superapp/blob/main/ideas/token-weighted-governance.md).', 58 * h, 'pc-s1'),
      c('pc-s3', 'P-1', 'tomasz', 'For, with one ask: keep the rules in the proposal itself, so a vote can be checked later.\n\n1. The blocks it was counted at\n2. Every wallet\'s ARROW at them\n3. The cap, in words', 40 * h),
      c('pc-s4', 'P-1', 'hannah', 'Each proposal already keeps its `rules`, and the closed ones go to the public record.', 30 * h, 'pc-s3'),
      c('pc-s5', 'P-2', 'jake', 'Sitting this one out: I\'m at Costa Fabrication. Happy to answer questions about the board.', 9 * 24 * h),
    ],
  };
}
let demo: DemoState | undefined;
function loadDemo() {
  try { demo = JSON.parse(localStorage.getItem(DEMO_KEY) ?? 'null') ?? seed(); } catch { demo = seed(); }
  view();
}
function demoState(): DemoState { if (!demo) loadDemo(); return demo!; }
function saveDemo() {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(demo)); } catch { /* storage unavailable */ }
  view();
}
// Copies, so every change reaches the views.
function view() { talk.comments = JSON.parse(JSON.stringify(demoState().comments)).map(({ key: _k, ...c }: DemoComment) => c); }
demoResets.push(() => { if (remote) return; demo = seed(); saveDemo(); });
