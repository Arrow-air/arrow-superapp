// Wallets linked to Arrow accounts, and the ARROW in them: what a token vote
// counts. A wallet signs one message naming the account, once; after that
// its holder votes without it, and a vote reads what the wallet holds when
// the vote opens.
//
// Live, a link is a row of sa_wallet_links (public: who holds which wallet is
// what makes a token vote checkable) and GoTrue checks the signature
// (supabase/migrations/20261203000000_sa_wallets.sql has the whole flow). In
// the demo, links stay in this browser and the signature is checked here with
// the same rules: the wallet named in the message signed it, the message
// carries this link's code, and it's under 10 minutes old.
//
// Either way the ARROW comes from Snapshot's scorer with the arrowair.eth
// space's own strategies (ARROW on Ethereum and on Optimism, plus vesting),
// so the number is the voting power Snapshot would give the wallet.
import { computed, reactive, watch } from 'vue';
import { remote, sb, throwawayClient } from '../../lib/backend';
import { session } from '../../lib/session';

export const SNAPSHOT_SPACE = 'arrowair.eth';
export const ARROW_L1 = '0x736609D310B5F925531B5ad895925CB0586F6241';
export const ARROW_OP = '0x78b3C724A2F663D11373C4a1978689271895256f';
const VESTING_FACTORY = '0xB93427b83573C8F27a08A909045c3e809610411a';
/** The arrowair.eth space's strategies (hub.snapshot.org, checked Dec 3 2026). */
export const STRATEGIES = [
  { name: 'erc20-balance-of', network: '1', params: { symbol: 'ARROW', address: ARROW_L1, decimals: 18 } },
  { name: 'erc20-balance-of', network: '10', params: { symbol: 'ARROW', address: ARROW_OP, decimals: 18 } },
  { name: 'arrow-vesting', network: '10', params: { symbol: 'ARROW', address: ARROW_OP, decimals: 18, vestingFactory: VESTING_FACTORY } },
];
export const STRATEGY_LABELS = ['Ethereum', 'Optimism', 'Vesting'];
const SCORER = 'https://score.snapshot.org/';
/** GoTrue's limit for a signed message, and a link code's life. */
export const LINK_MINUTES = 10;
/** A demo-only wallet's made-up balance. */
export const SAMPLE_ARROW = 25_000;

export interface WalletLink {
  address: string;
  /** Account id; 'me' for the demo visitor. */
  userId: string;
  linkedAt: string;
  /** The Sign in with Ethereum message the wallet signed, and its signature: evidence anyone can check. */
  message: string;
  signature: string;
  /** Demo only: a sample wallet made in this browser, with a made-up balance. */
  sample?: number;
}
export interface Power { total: number; parts: number[]; state: 'pending' | 'final' | 'sample'; at: number }
type PowerEntry = Power | { error: string; at: number } | 'loading';

export const wallets = reactive({
  links: [] as WalletLink[],
  power: {} as Record<string, PowerEntry>,
  /** The link dialog. */
  linkOpen: false,
  /** Live: the links table isn't there yet (the migration waits for its ship). */
  unavailable: false,
});

// Demo state -------------------------------------------------------------------------
const DEMO_KEY = 'arrow-demo.wallets.v1';
let demoCode: { code: string; at: number } | null = null;
function loadDemo() {
  try { wallets.links = JSON.parse(localStorage.getItem(DEMO_KEY) ?? '[]'); } catch { wallets.links = []; }
}
function saveDemo() {
  try { localStorage.setItem(DEMO_KEY, JSON.stringify(wallets.links)); } catch { /* storage unavailable */ }
}
if (!remote) loadDemo();
export function resetDemoWallets() {
  wallets.links = [];
  wallets.power = {};
  saveDemo();
}

// Reading ------------------------------------------------------------------------------
const me = () => (remote ? session.userId : 'me');
export const myLinks = computed(() => wallets.links.filter((l) => l.userId === me()));
export const linksOf = (userId: string) => wallets.links.filter((l) => l.userId === userId);
/** What a wallet's ARROW is known to be, without fetching: a sample's made-up
 * amount, or the last answer from Snapshot's scorer. */
export function powerFor(l: WalletLink): PowerEntry | undefined {
  if (l.sample !== undefined) return { total: l.sample, parts: [l.sample, 0, 0], state: 'sample', at: Date.now() };
  return wallets.power[l.address];
}
const amountOf = (p: PowerEntry | undefined) => (p && p !== 'loading' && 'total' in p ? p.total : 0);
/** The signed-in person's ARROW across their wallets, as far as it has loaded. */
export const myArrow = computed(() => myLinks.value.reduce((s, l) => s + amountOf(powerFor(l)), 0));

/** Live: everyone's open links. Separate from the workspace load, so a
 * missing table (before the migration) never takes the workspace down. */
export async function loadWalletLinks() {
  if (!sb) return;
  // sa_wallet_links_public withholds the signature until the link is closed or
  // past GoTrue's sign-in window, so the public evidence can't be replayed.
  const { data, error } = await sb.from('sa_wallet_links_public').select('address,user_id,linked_at,message,signature').is('unlinked_at', null).order('linked_at');
  if (error) { wallets.unavailable = true; return; }
  wallets.unavailable = false;
  wallets.links = (data ?? []).map((r) => ({ address: r.address, userId: r.user_id, linkedAt: r.linked_at, message: r.message, signature: r.signature ?? '' }));
}

const FRESH_MS = 5 * 60_000;
/** Ask Snapshot's scorer again for each of your wallets whose answer is over five minutes old. */
export function refreshMyPower() {
  for (const l of myLinks.value) {
    if (l.sample !== undefined) continue;
    const cur = wallets.power[l.address];
    if (!cur || (cur !== 'loading' && Date.now() - cur.at > FRESH_MS)) void fetchPower(l.address);
  }
}
// Your wallets' ARROW stays fetched wherever it shows: the top bar, the drawer, Your Arrow.
watch(() => myLinks.value.map((l) => l.address).join(','), refreshMyPower, { immediate: true });
async function fetchPower(address: string) {
  wallets.power[address] = 'loading';
  try {
    const res = await fetch(SCORER, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'get_vp', id: 1, params: { address, network: '1', strategies: STRATEGIES, snapshot: 'latest', space: SNAPSHOT_SPACE, delegation: false } }),
    });
    if (!res.ok) throw new Error(`Snapshot's scorer answered ${res.status}`);
    const j = await res.json();
    if (j.error || !j.result) throw new Error(j.error?.message ?? "Snapshot's scorer gave no answer");
    wallets.power[address] = { total: Number(j.result.vp) || 0, parts: (j.result.vp_by_strategy ?? []).map(Number), state: j.result.vp_state === 'final' ? 'final' : 'pending', at: Date.now() };
  } catch (e) {
    wallets.power[address] = { error: /fetch|network/i.test(String((e as Error).message)) ? "Couldn't reach Snapshot's scorer" : (e as Error).message, at: Date.now() };
  }
}

// Messages and signatures --------------------------------------------------------------
const hexOf = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
const nonce = () => hexOf(8);
/** What the wallet agrees to: one line, the account's name and the code. */
export function linkStatement(code: string) {
  const name = (remote ? session.member?.display_name : 'the demo visitor') ?? 'my account';
  const clean = name.replace(/[^\p{L}\p{N} .'_-]/gu, '').trim().slice(0, 60) || 'my account';
  return `Link this wallet's ARROW to the Arrow account of ${clean}. Code ${code}`;
}
async function siwe(address: string, statement: string, issuedAt = new Date()) {
  const [{ createSiweMessage }, { getAddress }] = await Promise.all([import('viem/siwe'), import('viem')]);
  return createSiweMessage({ domain: location.host, address: getAddress(address), statement, uri: `${location.origin}/`, version: '1', chainId: 1, nonce: nonce(), issuedAt });
}
/** The wallet a message was signed for (its second line, EIP-4361). */
export const addressIn = (message: string) => /\n(0x[0-9a-fA-F]{40})\n/.exec(message)?.[1]?.toLowerCase() ?? null;
const issuedIn = (message: string) => { const m = /\nIssued At: (\S+)/.exec(message); return m ? Date.parse(m[1]) : NaN; };
/** Who signed it: the address the signature recovers to, or null. */
export async function signer(message: string, signature: string): Promise<string | null> {
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature.trim())) return null;
  const { recoverMessageAddress } = await import('viem');
  try { return (await recoverMessageAddress({ message, signature: signature.trim() as `0x${string}` })).toLowerCase(); } catch { return null; }
}
/** Anyone's check of a link's evidence: the wallet it names signed this message. */
export async function evidenceHolds(l: WalletLink) {
  return !!l.message && (await signer(l.message, l.signature)) === l.address && addressIn(l.message) === l.address;
}

// Browser wallets (EIP-6963, else window.ethereum) ------------------------------------------
export interface Eip1193 { request(args: { method: string; params?: unknown[] }): Promise<unknown> }
export interface FoundWallet { id: string; name: string; icon?: string; provider: Eip1193 }
export function findWallets(wait = 350): Promise<FoundWallet[]> {
  return new Promise((resolve) => {
    const found = new Map<string, FoundWallet>();
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.info?.uuid && d.provider?.request) found.set(d.info.uuid, { id: d.info.uuid, name: d.info.name ?? 'Wallet', icon: d.info.icon, provider: d.provider });
    };
    window.addEventListener('eip6963:announceProvider', on);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    window.setTimeout(() => {
      window.removeEventListener('eip6963:announceProvider', on);
      const eth = (window as unknown as { ethereum?: Eip1193 & { isMetaMask?: boolean; isRabby?: boolean } }).ethereum;
      if (!found.size && eth?.request) found.set('injected', { id: 'injected', name: eth.isRabby ? 'Rabby' : eth.isMetaMask ? 'MetaMask' : 'Browser wallet', provider: eth });
      resolve([...found.values()]);
    }, wait);
  });
}
async function walletSigns(w: FoundWallet, makeMessage: (address: string) => Promise<string>) {
  const accounts = (await w.provider.request({ method: 'eth_requestAccounts' })) as string[];
  const address = accounts?.[0];
  if (!address) throw new Error('The wallet shared no account');
  const message = await makeMessage(address);
  const { stringToHex } = await import('viem');
  const signature = (await w.provider.request({ method: 'personal_sign', params: [stringToHex(message), address] })) as string;
  return { address: address.toLowerCase(), message, signature };
}
/** Wallet errors in words: a rejected request is the common one. */
export function walletError(e: unknown) {
  const err = e as { code?: number; message?: string };
  if (err?.code === 4001 || /reject|denied|cancel/i.test(err?.message ?? '')) return 'The wallet declined. Nothing was linked.';
  return err?.message ?? String(e);
}

// Linking ---------------------------------------------------------------------------------
async function newCode(): Promise<string> {
  if (!remote) {
    demoCode = { code: `arrow-link-${hexOf(12)}`, at: Date.now() };
    return demoCode.code;
  }
  const { data, error } = await sb!.rpc('sa_wallet_link_start');
  if (error) throw new Error(error.message);
  return data as string;
}
async function finish(code: string, message: string, signature: string, sample?: number) {
  signature = signature.trim();
  if (!remote) {
    const named = addressIn(message);
    if (!named) throw new Error("That isn't a Sign in with Ethereum message");
    if ((await signer(message, signature)) !== named) throw new Error("The signature doesn't come from the wallet the message names");
    if (!demoCode || demoCode.code !== code || !message.includes(code)) throw new Error("The signed message doesn't carry this link's code. Start again.");
    if (Date.now() - demoCode.at > LINK_MINUTES * 60_000 || !(Math.abs(Date.now() - issuedIn(message)) < LINK_MINUTES * 60_000)) throw new Error('More than 10 minutes passed. Start again.');
    demoCode = null;
    wallets.links = [...wallets.links.filter((l) => l.address !== named), { address: named, userId: 'me', linkedAt: new Date().toISOString(), message, signature: signature.toLowerCase(), ...(sample !== undefined ? { sample } : {}) }];
    saveDemo();
    return named;
  }
  // Live: GoTrue checks the signature for a throwaway client; the wallet's own
  // session then hands the wallet to this account (sa_wallet_link_finish).
  const temp = throwawayClient();
  const { error: se } = await temp.auth.signInWithWeb3({ chain: 'ethereum', message, signature: signature as `0x${string}` });
  if (se) throw new Error(se.message);
  try {
    const { data, error } = await temp.rpc('sa_wallet_link_finish', { p_code: code, p_message: message, p_signature: signature });
    if (error) throw new Error(error.message);
    await loadWalletLinks();
    return (data as { address: string }).address;
  } finally {
    await temp.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
}
/** Link the wallet a browser extension holds: one signature. Returns the address. */
export async function linkBrowserWallet(w: FoundWallet) {
  const code = await newCode();
  const s = await walletSigns(w, (address) => siwe(address, linkStatement(code)));
  return finish(code, s.message, s.signature);
}
/** For a wallet that isn't in this browser (a hardware wallet, a phone): the
 * message to sign there, and the code it carries. Ten minutes. */
export async function prepareElsewhere(address: string) {
  const { isAddress } = await import('viem');
  if (!isAddress(address.trim(), { strict: false })) throw new Error("That isn't an Ethereum address");
  const code = await newCode();
  return { code, message: await siwe(address.trim(), linkStatement(code)), until: Date.now() + LINK_MINUTES * 60_000 };
}
export const finishElsewhere = (prep: { code: string; message: string }, signature: string) => finish(prep.code, prep.message, signature);
/** Demo only: a throwaway wallet made in this browser, holding sample ARROW. */
export async function linkSampleWallet() {
  if (remote) throw new Error('Sample wallets are for the demo');
  const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts');
  const account = privateKeyToAccount(generatePrivateKey());
  const code = await newCode();
  const message = await siwe(account.address, linkStatement(code));
  return finish(code, message, await account.signMessage({ message }), SAMPLE_ARROW);
}
export async function unlinkWallet(address: string) {
  if (!remote) {
    wallets.links = wallets.links.filter((l) => !(l.address === address && l.userId === 'me'));
    delete wallets.power[address];
    saveDemo();
    return;
  }
  const { error } = await sb!.rpc('sa_wallet_unlink', { p_address: address });
  if (error) throw new Error(error.message);
  await loadWalletLinks();
}

// Signing in with a linked wallet (live, once Ethereum sign-in is on) ----------------------
export const walletSignInOn = remote && import.meta.env.VITE_WALLET_SIGN_IN === '1';
export async function signInWithWallet(w: FoundWallet) {
  const s = await walletSigns(w, (address) => siwe(address, 'Sign in to Arrow'));
  const { error } = await sb!.auth.signInWithWeb3({ chain: 'ethereum', message: s.message, signature: s.signature as `0x${string}` });
  if (error) throw new Error(error.message);
}

// Formatting ------------------------------------------------------------------------------
export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const arrowAmount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 });
export const etherscan = (a: string) => `https://etherscan.io/address/${a}`;
export const optimistic = (a: string) => `https://optimistic.etherscan.io/address/${a}`;
