import { ref, watch } from 'vue';
import { arrowRate, ethRate } from '../lib/prices';

// The demo visitor: no account, no wallet linked, no history. Identity and
// wallets plug in later; until then nothing here should look like a balance.
// The demo's signed-in user, so it reads as someone's own (Gavin, Dec 14).
export const DEMO_NAME = 'Sleety';
/** The projects they follow until they pick their own: a pane each on the Overview. */
export const DEMO_PROJECTS = ['quiver'];
// What the demo visitor can do until they say in the join wizard (Gavin, Dec 14:
// "some dummy onboarding content just so I can get better test data"): a
// mechanical designer with a printer, so the dashboard has matches to show.
export const DEMO_SKILLS = ['Mechanical', 'CAD', '3D Printing', 'Documentation'];
/** Their picture: a stand-in drawing (public/demo/sleety.svg). */
export const DEMO_AVATAR = `${import.meta.env.BASE_URL}demo/sleety.svg`;
/** Their colour, the picture's pink, set rather than sampled from it (Gavin, Dec 14). */
export const DEMO_COLOR = '#DD79B8';
export const contributor = {
  name: DEMO_NAME,
  handle: 'Demo visitor · no wallet linked',
  address: '',
  arrow: 0,
};

export const holdings: { symbol: string; name: string; amount: number }[] = [
  { symbol: 'ARROW', name: 'Arrow', amount: 0 },
];

export const activity: { id: string; kind: 'in' | 'out'; label: string; detail: string; amount: number; symbol: string; date: string }[] = [];

// Footer status. The demo has no network connection; the GitHub data is a
// snapshot taken at build time.
export const network = { name: 'Demo', connected: false };

// What one of each token is worth in US dollars: ARROW and ETH at market
// prices (lib/prices.ts), USDC as a dollar. When a refresh fails that's the
// last known price; for ARROW with no price at all, AIP-010's policy rate.
// Wherever a value shows, a line beside it says which price it used.
function usdPer(symbol: string): number | null {
  if (symbol === 'USDC') return 1;
  if (symbol === 'ARROW') return arrowRate.value.usd;
  if (symbol === 'ETH') return ethRate.value?.usd ?? null;
  return null;
}

export type Quote = 'USDC' | 'ETH';

// Value of an amount of any held token, in the chosen quote currency. Null
// when a price it needs hasn't loaded (anything in ETH before an ETH price).
export function quoteValue(amount: number, symbol: string, q: Quote): number | null {
  const usd = usdPer(symbol);
  const per = q === 'USDC' ? 1 : usdPer('ETH');
  return usd === null || !per ? null : (amount * usd) / per;
}
// How amounts read on screen. No uppercase tickers: USDC shows as dollars,
// ETH with the ether sign, and ARROW as the word "Arrow". A value with no
// price shows as a dash.
export function formatMoney(n: number | null, symbol: string, signed = false) {
  if (n === null) return '—';
  const sign = signed && n > 0 ? '+' : n < 0 ? '−' : '';
  const abs = Math.abs(n);
  if (symbol === 'USDC') return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (symbol === 'ETH') return `${sign}Ξ${abs.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
  return `${sign}${abs.toLocaleString('en-US', { maximumFractionDigits: 2 })} Arrow`;
}
export const shortAddress = (a: string) => (a.startsWith('0x') ? `${a.slice(0, 6)}…${a.slice(-4)}` : 'Not linked');

// The chosen quote currency, shared by the toolbar and the wallet drawer.
// A per-viewer convenience, so it lives in localStorage.
const KEY = 'arrow.quote';
const read = (): Quote => {
  try { return localStorage.getItem(KEY) === 'ETH' ? 'ETH' : 'USDC'; } catch { return 'USDC'; }
};
export const quote = ref<Quote>(read());
watch(quote, (q) => { try { localStorage.setItem(KEY, q); } catch { /* storage unavailable */ } });

// What the balance in the top bar shows (Gavin, Dec 10: some people don't want
// their dollar value on screen): the ARROW amount, its value in the chosen
// currency, both, or neither. Per viewer, so localStorage too.
export type BalanceShow = 'arrow' | 'value' | 'both' | 'none';
const SHOW_KEY = 'arrow.balance-show';
const readShow = (): BalanceShow => {
  try { const v = localStorage.getItem(SHOW_KEY); return v === 'arrow' || v === 'value' || v === 'none' ? v : 'both'; } catch { return 'both'; }
};
export const balanceShow = ref<BalanceShow>(readShow());
watch(balanceShow, (v) => { try { localStorage.setItem(SHOW_KEY, v); } catch { /* storage unavailable */ } });
