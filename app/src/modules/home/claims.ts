// "I'll take this" (Gavin, Dec 14): claims on shared upkeep, so a thread with
// no reply, a support message or a pull request waiting for review shows who
// is on it, and nobody doubles up. A claim holds three days, then lapses.
// Live, sa_claims (20261214200000); in the demo, this browser, with a couple
// of other people's claims so it reads as a shared space.
import { computed, reactive, watch } from 'vue';
import { remote, sb } from '../../lib/backend';
import { session } from '../../lib/session';

export type ClaimKind = 'thread' | 'support' | 'review';
export interface Claim { kind: ClaimKind; ref: string; by: string; at: string; until: string }

export const CLAIM_DAYS = 3;
const KEY = 'arrow.claims.v1';
const day = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

// Someone else on two pieces of upkeep, so the demo shows both kinds of claim.
const seed = (): Claim[] => {
  const now = Date.now();
  return [
    { kind: 'review', ref: 'project-quiver#246', by: 'thomas', at: iso(now - day), until: iso(now + 2 * day) },
    { kind: 'support', ref: 'd1', by: 'erick', at: iso(now - day / 3), until: iso(now + (CLAIM_DAYS - 0.4) * day) },
  ];
};

const state = reactive({ claims: [] as Claim[], loaded: false, error: '' });
export const me = () => (remote ? session.userId : 'me');
const keyOf = (kind: ClaimKind, ref: string) => `${kind}:${ref}`;
const live = (c: Claim) => Date.parse(c.until) > Date.now();

const byKey = computed(() => new Map(state.claims.filter(live).map((c) => [keyOf(c.kind, c.ref), c])));
/** The claim holding this thing now, if any. */
export const claimOf = (kind: ClaimKind, ref: string) => byKey.value.get(keyOf(kind, ref));
export const mine = (c: Claim | undefined) => !!c && c.by === me();
/** Everything you're on, soonest to lapse first. */
export const myClaims = computed(() => state.claims.filter((c) => live(c) && mine(c)).sort((a, b) => a.until.localeCompare(b.until)));
export const claimError = computed(() => state.error);

function persist() { if (!remote) try { localStorage.setItem(KEY, JSON.stringify(state.claims)); } catch { /* storage unavailable */ } }

export async function loadClaims(force = false) {
  if (state.loaded && !force) return;
  state.loaded = true;
  if (!remote) {
    try { const r = localStorage.getItem(KEY); state.claims = r ? JSON.parse(r) as Claim[] : seed(); } catch { state.claims = seed(); }
    return;
  }
  if (!session.userId) { state.loaded = false; return; }
  const { data, error } = await sb!.from('sa_claims').select('kind, ref, user_id, claimed_at, until');
  if (error) { state.error = error.message; return; }
  state.claims = (data ?? []).map((r) => ({ kind: r.kind as ClaimKind, ref: r.ref as string, by: r.user_id as string, at: r.claimed_at as string, until: r.until as string }));
}

// Live, signing in (or switching account) reads the claims afresh.
if (remote) watch(() => session.userId, (u) => { if (u) void loadClaims(true); });

/** Claims it for you for three days (or renews yours). */
export async function claim(kind: ClaimKind, ref: string) {
  state.error = '';
  const who = me();
  if (!who) { state.error = 'Sign in to take this on'; return; }
  const held = claimOf(kind, ref);
  if (held && !mine(held)) { state.error = 'Someone is already on it'; return; }
  const now = Date.now();
  const c: Claim = { kind, ref, by: who, at: iso(now), until: iso(now + CLAIM_DAYS * day) };
  if (remote) {
    const { data, error } = await sb!.rpc('sa_claim', { p_kind: kind, p_ref: ref });
    if (error) { state.error = error.message; await loadClaims(true); return; }
    c.at = data.claimed_at; c.until = data.until;
  }
  state.claims = [...state.claims.filter((x) => keyOf(x.kind, x.ref) !== keyOf(kind, ref)), c];
  persist();
}

/** Lets it go, so someone else can take it. */
export async function release(kind: ClaimKind, ref: string) {
  state.error = '';
  if (remote) {
    const { error } = await sb!.rpc('sa_release', { p_kind: kind, p_ref: ref });
    if (error) { state.error = error.message; return; }
  }
  state.claims = state.claims.filter((x) => keyOf(x.kind, x.ref) !== keyOf(kind, ref));
  persist();
}

/** "2 days left", "under a day left". */
export function timeLeft(c: Claim) {
  const d = (Date.parse(c.until) - Date.now()) / day;
  return d < 1 ? 'under a day left' : `${Math.floor(d)} ${Math.floor(d) === 1 ? 'day' : 'days'} left`;
}
