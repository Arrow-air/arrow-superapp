// Payouts (Gavin, Dec 17): how approved Work board entries leave the treasury.
// The Senate approves an entry at review; each week a Senate member proposes
// everything approved as one batch to the DAO's Safe (a MultiSend of USDC and
// ARROW transfers); the Safe's owners sign it; once enough have, it executes
// and every entry in it is paid. The app never holds keys: live, proposing
// signs the batch in the member's wallet and posts it to Safe's Transaction
// Service, and signing happens in the Safe app.
//
// This is the demo's mock of that flow, kept in this browser (localStorage).
// Nothing here talks to a chain or to Safe yet.
import { computed, reactive, watch } from 'vue';
import { remote } from '../../lib/backend';
import { inSenate } from '../senate';
import { work, type WorkItem } from './work';

/** The Safe the payouts come from. Sample values until it's connected. */
export const SAFE = { name: 'Arrow DAO Safe', chain: 'Optimism', threshold: 2, owners: ['thomas', 'erick', 'me'] };

export interface Batch {
  id: string;
  /** When it was proposed, and by whom. */
  at: string;
  by: string;
  /** The Work board entries in it. */
  ids: string[];
  /** Who has signed, out of SAFE.owners. */
  signed: string[];
  /** The Safe's transaction number, so it can be found in the Safe app. */
  nonce: number;
  state: 'queued' | 'executed';
  /** Once executed: the transaction and when. */
  tx?: string;
  done?: string;
}

const SEED: Batch[] = [{ id: 'B-1', at: '2026-12-12', by: 'thomas', ids: ['G-14', 'G-15'], signed: ['thomas'], nonce: 41, state: 'queued' }];
const KEY = 'arrow.growth.payouts.v1';
const read = (): Batch[] => { try { const r = localStorage.getItem(KEY); return r ? JSON.parse(r) as Batch[] : structuredClone(SEED); } catch { return structuredClone(SEED); } };
export const payouts = reactive({ batches: remote ? [] as Batch[] : read() });
if (!remote) watch(() => payouts.batches, (b) => { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* storage unavailable */ } }, { deep: true });

const today = () => new Date().toISOString().slice(0, 10);
const find = (id: string) => work.items.find((w) => w.id === id);

/** A sample wallet for each person (the demo has no linked wallets); Alex hasn't linked one. */
export function walletOf(person: string): string | null {
  if (person === 'alex') return null;
  let h = 0;
  for (const c of person) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hex = h.toString(16).padStart(8, '0');
  return `0x${hex.slice(0, 4)}…${hex.slice(4, 8)}`;
}

/** What a set of entries comes to: USDC (with expenses), ARROW, and the dollar value. */
export function totals(items: WorkItem[]) {
  return items.reduce((t, w) => {
    if (!w.paid) return t;
    t.usdc += w.paid.usdc + w.paid.expenses;
    t.arrow += w.paid.arrow;
    t.usd += w.paid.usd + w.paid.expenses;
    return t;
  }, { usdc: 0, arrow: 0, usd: 0 });
}

/** Approved at review, not yet in a batch. */
export const approved = computed(() => work.items.filter((w) => w.review === 'approved'));
/** Approved entries whose person has a wallet to pay; the rest wait until they link one. */
export const payable = computed(() => approved.value.filter((w) => walletOf(w.by)));
export const itemsOf = (b: Batch) => b.ids.map(find).filter((w): w is WorkItem => !!w);
export const queued = computed(() => payouts.batches.filter((b) => b.state === 'queued'));
export const sent = computed(() => payouts.batches.filter((b) => b.state === 'executed').reverse());
export const batchOf = (id: string | null | undefined) => payouts.batches.find((b) => b.id === id) ?? null;
/** Batches in the Safe queue that you, a Safe owner in the Senate, haven't signed. */
export const toSign = computed(() => (inSenate.value ? queued.value.filter((b) => !b.signed.includes('me')) : []));
export const ready = (b: Batch) => b.signed.length >= SAFE.threshold;

/** Propose every payable approved entry to the Safe as one batch, signed by you. */
export function propose(): Batch | null {
  if (!inSenate.value || !payable.value.length) return null;
  const n = Math.max(0, ...payouts.batches.map((b) => Number(b.id.slice(2)) || 0)) + 1;
  const nonce = Math.max(40, ...payouts.batches.map((b) => b.nonce)) + 1;
  const b: Batch = { id: `B-${n}`, at: today(), by: 'me', ids: payable.value.map((w) => w.id), signed: ['me'], nonce, state: 'queued' };
  for (const w of payable.value) { w.review = 'queued'; w.batch = b.id; }
  payouts.batches.push(b);
  return b;
}
/** Your signature on a queued batch. Live, it's given in the Safe app. */
export function sign(id: string, who = 'me') {
  const b = batchOf(id);
  if (!b || b.state !== 'queued' || b.signed.includes(who) || !SAFE.owners.includes(who)) return false;
  b.signed.push(who);
  return true;
}
/** Once enough owners have signed, anyone can execute it: every entry in it is paid. */
export function execute(id: string) {
  const b = batchOf(id);
  if (!b || b.state !== 'queued' || !ready(b)) return false;
  b.state = 'executed';
  b.done = today();
  b.tx = `0x${Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}…`;
  for (const w of itemsOf(b)) {
    w.review = 'paid';
    w.updates.push({ at: b.done, by: 'senate', text: `Paid in payout ${b.id}, transaction ${b.tx}`, senate: true });
  }
  return true;
}
