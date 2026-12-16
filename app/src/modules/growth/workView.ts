// What the Work board's list and its slide-out pane share (Gavin, Dec 14):
// where an entry belongs, names, and the money as the board shows it.
import { computed } from 'vue';
import type { IconName } from '../../frame/icons';
import { projects } from '../../frame/nav';
import { person } from '../threads/store';
import { arrowRate, usd as usdExact } from '../../lib/prices';
import { ARROW_WIDE, RATE, payout, type Level, type WorkSource } from './work';

export const PLACES = [{ id: ARROW_WIDE, label: 'Arrow-wide', accent: 'indigo', icon: 'grid' }, ...projects.map((p) => ({ id: p.id, label: p.short ?? p.label.replace('Arrow ', ''), accent: p.accent, icon: p.icon }))];
export const place = (id: string) => PLACES.find((x) => x.id === id) ?? PLACES[0];
export const nameOf = (id: string) => (id === 'me' ? 'You' : id === 'senate' ? 'Senate review' : person(id)?.name ?? 'Someone');
export const money = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const arrowN = (v: number) => Math.round(v).toLocaleString('en-US');
/** ARROW at the market price (Gavin, Dec 14: "use market"). */
export const price = computed(() => arrowRate.value.usd);
export const priceNote = computed(() => `ARROW at ${usdExact(price.value)}${arrowRate.value.kind === 'policy' ? ' (AIP-010 policy rate)' : ' market price'}, ×1.5 on the ARROW part`);
/** Hours at a level, split by the blend. */
export const split = (hours: number, level: Level, pct: number) => {
  const p = payout(hours, level, pct, price.value);
  return { usd: p.usd, usdc: Math.round(p.usdc * 100) / 100, arrow: p.arrow };
};
/** What an entry might come to: at its suggested level, else the span of levels. */
export function expect(w: { hours: number | null; suggest: Level | null }) {
  if (!w.hours) return '';
  if (w.suggest) return `≈ ${money(w.hours * RATE[w.suggest])} at level ${w.suggest}`;
  return `${money(w.hours * RATE[1])}–${money(w.hours * RATE[5])} by level`;
}

/** What an entry was logged from, in words: "the review of project-quiver #222". */
const SOURCE_WHAT: Record<WorkSource['kind'], string> = { review: 'the review of', support: 'the support message', thread: 'the thread' };
export const sourceText = (s: WorkSource) => `${SOURCE_WHAT[s.kind]}${s.label ? ` ${s.label}` : s.kind === 'review' ? ` ${s.ref}` : ''}`;
/** Its icon: a branch for a review, a question for support, a comment for a thread. */
export const SOURCE_ICON: Record<WorkSource['kind'], IconName> = { review: 'branch', support: 'question', thread: 'comment' };
