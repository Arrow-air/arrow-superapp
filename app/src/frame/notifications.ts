import { computed, ref } from 'vue';
import { remote } from '../lib/backend';
import { entryFor, loadWork, canPost, needsEvidence, work, type WorkItem, type WorkUpdate } from '../modules/growth/work';
import { loadClaims, myClaims, type Claim } from '../modules/home/claims';
import { SAFE, toSign } from '../modules/growth/payouts';

// What's new for you across every app, in one place (the bell in the top bar).
// Work board decisions and lapsing claims are real, live and in the demo; the
// demo adds sample activity from the other apps. Each one links to where it happened and carries its app's
// accent, so the list reads by app at a glance.
export interface Notice { id: string; app: string; accent: string; text: string; when: string; to: string; /** For ordering, newest first. */ t?: number }

const sample: Notice[] = [
  { id: 'n1', app: 'DAO Voting', accent: 'var(--indigo-9)', text: 'Voting opened on “Ratify moving Arrow’s votes”', when: '2h', to: '/dao/proposals' },
  { id: 'n2', app: 'Longshot', accent: 'var(--amber-9)', text: '3 replies on “Cells for the next packs”', when: '5h', to: '/longshot/discussion' },
  { id: 'n3', app: 'Quiver', accent: 'var(--blue-9)', text: 'Your improvement is converging', when: '1d', to: '/quiver/overview' },
  { id: 'n4', app: 'Quiver', accent: 'var(--blue-9)', text: 'A bounty you follow was claimed', when: '2d', to: '/quiver/work' },
];

// Yours, worked out from what the app already reads (Gavin, Dec 16): the
// Senate's decisions on your Work board entries, and claims of yours with
// under a day left that you haven't logged. A decision's id is its place in
// the entry's history, which only ever grows, so each one is new once.
const HOUR = 3_600_000;
const tick = ref(Date.now());
if (typeof window !== 'undefined') setInterval(() => { tick.value = Date.now(); }, 5 * 60_000);

const ago = (t: number) => { const h = (tick.value - t) / HOUR; return h < 24 ? 'today' : `${Math.round(h / 24)}d`; };
const quoted = (w: WorkItem) => `“${w.title}”`;
function decision(w: WorkItem, u: WorkUpdate) {
  const lv = /^Level (\d)/.exec(u.text);
  if (lv) return `${quoted(w)} was paid, at level ${lv[1]}`;
  const ap = /^Approved at level (\d)/.exec(u.text);
  if (ap) return `${quoted(w)} was approved at level ${ap[1]}; it goes out in the next payout`;
  if (u.text.startsWith('Paid in payout')) return `${quoted(w)} was paid`;
  if (u.text.startsWith('Backed')) return `The Senate backed ${quoted(w)}: go ahead`;
  if (u.text.startsWith('Not for now')) return `${quoted(w)} is not for now; the note says why`;
  return `The Senate wants to talk over ${quoted(w)}`;
}
const decisions = computed<Notice[]>(() => (canPost.value ? work.items.filter((w) => w.by === 'me') : []).flatMap((w) =>
  w.updates.flatMap((u, i) => (u.senate ? [{
    id: `work:${w.id}:${i}`, app: 'Work board', accent: 'var(--jade-9)', text: decision(w, u),
    when: ago(Date.parse(u.at)), to: `/?s=work&work=${w.id}`, t: Date.parse(u.at),
  }] : []))));

const CLAIM_WHAT: Record<Claim['kind'], (ref: string) => string> = {
  review: (r) => `the review of ${r.replace('#', ' #')}`, support: () => 'a support message', thread: () => 'a thread',
};
const lapsing = computed<Notice[]>(() => myClaims.value.flatMap((c) => {
  const left = Date.parse(c.until) - tick.value;
  if (left <= 0 || left > 24 * HOUR || entryFor(c.kind, c.ref)) return [];
  const h = Math.max(1, Math.round(left / HOUR));
  return [{
    id: `claim:${c.kind}:${c.ref}:${c.until}`, app: c.kind === 'review' ? 'Reviews' : 'Support', accent: 'var(--amber-9)',
    text: `Your claim on ${CLAIM_WHAT[c.kind](c.ref)} lapses in ${h} h: log it, or take it again`,
    when: `${h}h left`, to: c.kind === 'review' ? '/?s=reviews' : '/?s=inbox', t: tick.value,
  }];
}));

/** Reads what the notices are worked out from; the bell calls it once it's on screen. */
export function loadNotices() { void loadClaims(); if (canPost.value) void loadWork(); }

// Your finished entries with nothing linked, before the review (Gavin, Dec 17).
const unproven = computed<Notice[]>(() => (canPost.value ? work.items.filter((w) => w.by === 'me' && needsEvidence(w)) : []).map((w) => ({
  id: `evidence:${w.id}`, app: 'Work board', accent: 'var(--amber-9)', text: `Add evidence to ${quoted(w)} before the Senate review`,
  when: ago(Date.parse(w.at)), to: `/?s=work&work=${w.id}`, t: Date.parse(w.at),
})));

// A payout batch waiting on your signature, for Senate members (Gavin, Dec 17).
const signing = computed<Notice[]>(() => toSign.value.map((b) => ({
  id: `sign:${b.id}`, app: 'Treasury', accent: 'var(--plum-9)', text: `Payout ${b.id} needs your signature: ${b.signed.length} of ${SAFE.threshold} signed`,
  when: ago(Date.parse(b.at)), to: '/?s=treasury', t: Date.now(),
})));

export const notices = computed<Notice[]>(() => [
  ...[...signing.value, ...unproven.value, ...lapsing.value, ...decisions.value].sort((a, b) => (b.t ?? 0) - (a.t ?? 0)),
  ...(remote ? [] : sample),
]);
const seen = ref(new Set<string>(JSON.parse(localStorage.getItem('arrow.seen') ?? '[]')));
export const unread = computed(() => notices.value.filter((n) => !seen.value.has(n.id)).length);
export function markAllSeen() {
  seen.value = new Set(notices.value.map((n) => n.id));
  localStorage.setItem('arrow.seen', JSON.stringify([...seen.value]));
}
