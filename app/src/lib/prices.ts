// ARROW and ETH in US dollars, at market prices: what holdings are worth, and
// what the ETH quote divides by. A price is public market data, not account
// data, so the demo reads it the same way a live build does.
//
// DefiLlama first: one call prices both, each with its time, and ARROW with a
// confidence. GeckoTerminal fills in whatever DefiLlama couldn't price or was
// unsure of: ARROW from its deepest Ethereum pool (Uniswap v4 ARROW/USDC), ETH
// as WETH. Neither needs a key, and both allow any origin. The last good
// prices stay in localStorage with their times, so a reload shows them at
// once and an outage shows them saying when they're from. They refresh every
// five minutes while the tab is visible; nothing waits on them.
//
// With no price at all, ARROW falls back to the AIP-010 policy rate and says
// so. ETH has no fallback: values in ETH show a dash until an ETH price loads.
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';

/** AIP-010's policy rate, in US dollars per ARROW. A policy, not a price: it
 * values nothing in the app unless no market price has ever loaded, and then
 * it's labelled as the policy rate wherever it shows. */
export const AIP010_POLICY_RATE = 0.2;

// ARROW on Ethereum (18 decimals; ARROW_L1 in modules/wallet), and WETH.
const ARROW = '0x736609d310b5f925531b5ad895925cb0586f6241';
const WETH = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const LLAMA = `https://coins.llama.fi/prices/current/ethereum:${ARROW},coingecko:ethereum`;
const GECKO = `https://api.geckoterminal.com/api/v2/simple/networks/eth/token_price/${ARROW},${WETH}`;
/** Under this DefiLlama confidence, the price comes from GeckoTerminal instead. */
const MIN_CONFIDENCE = 0.9;
const REFRESH_MS = 5 * 60_000;
/** Checked longer ago than this, a price shows as the last known one. */
const FRESH_MS = 15 * 60_000;
const TIMEOUT_MS = 8_000;
const KEY = 'arrow.prices.v1';

export type PriceSource = 'DefiLlama' | 'GeckoTerminal';
export interface Price {
  usd: number;
  source: PriceSource;
  /** When the source priced it (ms). GeckoTerminal gives no time, so it's when we asked. */
  at: number;
  /** When the app last got it from the source (ms). */
  checkedAt: number;
}
/** The price a value rests on: the market's, the last known one, or AIP-010's rate. */
export type Rate =
  | { kind: 'market' | 'last'; usd: number; source: PriceSource; at: number }
  | { kind: 'policy'; usd: number };

const good = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
// A kept price from a clock set ahead would never look due for a refresh, so it doesn't count.
const valid = (p: Partial<Price> | null | undefined): Price | null =>
  p && good(p.usd) && (p.source === 'DefiLlama' || p.source === 'GeckoTerminal') && good(p.at) && good(p.checkedAt) && p.checkedAt <= Date.now() + 60_000
    ? { usd: p.usd, source: p.source, at: p.at, checkedAt: p.checkedAt }
    : null;
function read(): { arrow: Price | null; eth: Price | null } {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { arrow: valid(j?.arrow), eth: valid(j?.eth) };
  } catch {
    return { arrow: null, eth: null };
  }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ arrow: prices.arrow, eth: prices.eth })); } catch { /* storage unavailable */ }
}

export const prices = reactive(read());
/** Moves every 30 seconds while prices show, so "3 min ago" stays true. */
export const now = ref(Date.now());

export const arrowRate = computed<Rate>(() => {
  const p = prices.arrow;
  if (!p) return { kind: 'policy', usd: AIP010_POLICY_RATE };
  return { kind: now.value - p.checkedAt <= FRESH_MS ? 'market' : 'last', usd: p.usd, source: p.source, at: p.at };
});
export const ethRate = computed<Rate | null>(() => {
  const p = prices.eth;
  return p ? { kind: now.value - p.checkedAt <= FRESH_MS ? 'market' : 'last', usd: p.usd, source: p.source, at: p.at } : null;
});

// Words ---------------------------------------------------------------------------------
/** "$0.105", "$0.20", "$1,434": three figures under a dollar (two decimals at
 * least), cents up to $1,000, whole dollars above. */
export function usd(n: number) {
  if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`;
  if (n >= 1) return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const s = n.toLocaleString('en-US', { maximumSignificantDigits: 3 });
  return `$${(s.split('.')[1] ?? '').length < 2 ? n.toFixed(2) : s}`;
}
/** "just now", "3 min ago", "2 h ago", "Dec 5". */
export function since(at: number, t = now.value) {
  const m = Math.floor((t - at) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
/** Where the ARROW price comes from and how old it is: "Market price $0.105 · DefiLlama · 3 min ago". */
export function arrowLine(r = arrowRate.value) {
  if (r.kind === 'policy') return `AIP-010 policy rate ${usd(r.usd)} · not a market price`;
  return `${r.kind === 'market' ? 'Market price' : 'Last known price'} ${usd(r.usd)} · ${r.source} · ${since(r.at)}`;
}
/** The same for ETH: "ETH $1,434 · DefiLlama · 3 min ago". */
export function ethLine(r = ethRate.value) {
  if (!r || r.kind === 'policy') return 'No ETH price yet';
  return `${r.kind === 'market' ? 'ETH' : 'Last known ETH'} ${usd(r.usd)} · ${r.source} · ${since(r.at)}`;
}
/** A word or two beside a price where space is short, when it isn't the current market price. */
export function arrowNote(r = arrowRate.value) {
  return r.kind === 'policy' ? 'policy rate' : r.kind === 'last' ? since(r.at) : '';
}

// Fetching ------------------------------------------------------------------------------
async function getJson(url: string) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

interface LlamaCoin { price?: unknown; timestamp?: unknown; confidence?: unknown }
const sure = (c: LlamaCoin | undefined): c is LlamaCoin & { price: number } =>
  !!c && good(c.price) && (c.confidence === undefined || (typeof c.confidence === 'number' && c.confidence >= MIN_CONFIDENCE));

let checking = false;
let lastTry = 0;
async function refresh() {
  checking = true;
  lastTry = Date.now();
  let arrow: Price | null = null;
  let eth: Price | null = null;
  try {
    const coins: Record<string, LlamaCoin> = (await getJson(LLAMA))?.coins ?? {};
    const coin = (key: string) => coins[key] ?? Object.entries(coins).find(([k]) => k.toLowerCase() === key)?.[1];
    const t = Date.now();
    const when = (s: unknown) => (good(s) ? Math.min(s * 1000, t) : t);
    const a = coin(`ethereum:${ARROW}`);
    const e = coin('coingecko:ethereum');
    if (sure(a)) arrow = { usd: a.price, source: 'DefiLlama', at: when(a.timestamp), checkedAt: t };
    if (sure(e)) eth = { usd: e.price, source: 'DefiLlama', at: when(e.timestamp), checkedAt: t };
  } catch { /* GeckoTerminal next */ }
  if (!arrow || !eth) {
    try {
      const quoted: Record<string, unknown> = (await getJson(GECKO))?.data?.attributes?.token_prices ?? {};
      const t = Date.now();
      const a = Number(quoted[ARROW]);
      const e = Number(quoted[WETH]);
      if (!arrow && good(a)) arrow = { usd: a, source: 'GeckoTerminal', at: t, checkedAt: t };
      if (!eth && good(e)) eth = { usd: e, source: 'GeckoTerminal', at: t, checkedAt: t };
    } catch { /* the last known prices stay */ }
  }
  if (arrow) prices.arrow = arrow;
  if (eth) prices.eth = eth;
  if (arrow || eth) save();
  now.value = Date.now();
  checking = false;
}

function tick() {
  now.value = Date.now();
  if (checking || document.visibilityState === 'hidden') return;
  const oldest = Math.min(prices.arrow?.checkedAt ?? 0, prices.eth?.checkedAt ?? 0);
  if (Date.now() - Math.max(lastTry, oldest) >= REFRESH_MS) void refresh();
}
const onVisible = () => document.visibilityState === 'visible' && tick();
// Another tab got newer prices: take them rather than asking again.
function onStorage(e: StorageEvent) {
  if (e.key !== KEY) return;
  const got = read();
  if (got.arrow && got.arrow.checkedAt > (prices.arrow?.checkedAt ?? 0)) prices.arrow = got.arrow;
  if (got.eth && got.eth.checkedAt > (prices.eth?.checkedAt ?? 0)) prices.eth = got.eth;
}

let users = 0;
let timer: ReturnType<typeof setInterval> | undefined;
/** For a component that shows a price: prices stay fresh while any such component is mounted. */
export function usePrices() {
  onMounted(() => {
    if (users++) return;
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('storage', onStorage);
    timer = setInterval(tick, 30_000);
    tick();
  });
  onBeforeUnmount(() => {
    if (--users) return;
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('storage', onStorage);
    clearInterval(timer);
  });
}
