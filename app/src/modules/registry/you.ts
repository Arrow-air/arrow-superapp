// Your Arrow's pieces that aren't layout: the greeting, the hello drafted
// from someone's answers, the welcome call, and the getting-started ticks
// only this browser knows about.
import { ref, watch } from 'vue';
import type { Person } from '../../lib/registry';
import { isSentence, listing } from './taxonomy';

export const DISCORD_INVITE = 'https://discord.com/invite/arrow';

/** The next welcome call, shown on Your Arrow and the done screen when set.
 * Null for now: phase 4 schedules them (30 minutes, a rotating host, anyone
 * new; coming to one gives the Member role). */
export const WELCOME_CALL: { label: string; detail: string; url?: string } | null = null;

export function greeting(at = new Date()) {
  const h = at.getHours();
  return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
}
export const firstName = (name: string) => (name === 'You' ? '' : name.trim().split(/\s+/)[0] ?? '');

const lower = (s: string) => (s && !/^[A-Z]{2}/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const sentence = (s: string) => { const t = s.trim().replace(/\s+/g, ' '); return t && !/[.!?]$/.test(t) ? `${t}.` : t; };

/** A hello for #introductions, from what they said. Theirs to edit. It gets
 * posted in public, so it says where they are only as far as the map does. */
export function helloDraft(me: Person): string {
  const pr = me.profile;
  const first = firstName(me.name);
  const where = me.map === 'off' ? '' : (me.map === 'city' && me.city) || me.country;
  const lines = [`Hi all, I'm ${first || 'new here'}${first && where ? ` from ${where}` : ''}.`];
  const goal = pr?.wants_to_build?.trim();
  if (goal) lines.push(sentence(isSentence(goal) ? goal : `What I'd like to work on: ${lower(goal)}`));
  const can = (pr?.can ?? []).slice(0, 3).map(lower);
  const learn = (pr?.learn ?? []).slice(0, 2).map(lower);
  if (can.length && learn.length) lines.push(`I do ${listing(can)}, and I'm learning ${listing(learn)}.`);
  else if (can.length) lines.push(`I do ${listing(can)}.`);
  else if (learn.length) lines.push(`I'm learning ${listing(learn)}.`);
  lines.push('Happy to help where that fits.');
  return lines.join(' ');
}

/** Fills the hello in, and keeps it up with their answers until they edit it:
 * the last one we wrote is remembered, and only that one is replaced. */
const AUTO = 'superapp:you.hello-auto';
export function refreshHello(text: string, me: Person, force = false): string {
  let auto = '';
  try { auto = localStorage.getItem(AUTO) ?? ''; } catch { /* storage unavailable */ }
  if (!force && text.trim() && text !== auto) return text;
  const next = helloDraft(me);
  try { localStorage.setItem(AUTO, next); } catch { /* storage unavailable */ }
  return next;
}

/** A tick someone gives themselves (they posted their hello), kept in this browser. */
export function useTick(name: string) {
  const key = `superapp:you.${name}`;
  const read = () => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
  const on = ref(read());
  watch(on, (v) => { try { if (v) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch { /* storage unavailable */ } });
  return on;
}
