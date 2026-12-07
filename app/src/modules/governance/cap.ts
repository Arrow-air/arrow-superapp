// The one-account cap on token votes (Thomas, Dec 6 2026: "still the biggest
// voice, never the only one"): no account counts for more than a third of the
// weight counted, and an account above that counts as exactly a third.
//
// The same rule as public.sa_cap_level in
// supabase/migrations/20261203100000_sa_governance.sql, which is the canonical
// count; e2e/cap-cases.json checks both against the same cases.
//
// Sort the voting accounts' weights W1 >= W2 >= ... >= Wn. For k = 0 .. D-1
// (k accounts capped; D = 3 for a third), with S = W(k+1) + ... + Wn (0 when
// k >= n), k is valid when
//   (k = 0 or Wk*(D-k) >= S) and (k >= n or W(k+1)*(D-k) <= S).
// The first valid k wins; one always exists. k = 0: nobody is capped.
// Otherwise every account counts min(W, c) with c = S/(D-k), so each capped
// account holds exactly 1/D of what's counted. With fewer than D accounts
// c = 0: nothing counts.
//
// The database rounds c to 18 decimals exactly. A float carries about 16
// significant digits, so here c agrees with it to about 1e-15 relative; at a
// boundary tie both sides of the tie give the same c, so a float that lands
// on the other side moves it by no more than that.

/** The level every account is capped at, or null when nobody is over 1/d of the count. */
export function capLevel(weights: readonly number[], d: number): number | null {
  if (!(d >= 1)) return null;
  const w = weights.filter((x) => Number.isFinite(x)).sort((a, b) => b - a);
  const n = w.length;
  for (let k = 0; k < d; k++) {
    let s = 0; // S = W(k+1) + ... + Wn, smallest first
    for (let i = n - 1; i >= k; i--) s += w[i];
    if ((k === 0 || w[k - 1] * (d - k) >= s) && (k >= n || w[k] * (d - k) <= s)) return k === 0 ? null : s / (d - k);
  }
  return null; // not reached: k = d-1 is always valid
}

/** What a weight counts as under a cap level (null: as it is). */
export const counted = (weight: number, capAt: number | null) => (capAt === null ? weight : Math.min(weight, capAt));
