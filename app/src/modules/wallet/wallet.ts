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
import type { EthereumProviderOptions } from '@walletconnect/ethereum-provider';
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
type Injected = Eip1193 & Record<string, unknown>;
/** An injected wallet says which it is with a flag, and many set isMetaMask
 * as well, so the specific flags are checked first. */
const FLAGS: [flag: string, name: string][] = [
  ['isRabby', 'Rabby'], ['isBraveWallet', 'Brave Wallet'], ['isCoinbaseWallet', 'Coinbase Wallet'], ['isTrust', 'Trust Wallet'], ['isTrustWallet', 'Trust Wallet'],
  ['isOkxWallet', 'OKX Wallet'], ['isOKExWallet', 'OKX Wallet'], ['isPhantom', 'Phantom'], ['isZerion', 'Zerion'], ['isRainbow', 'Rainbow'], ['isFrame', 'Frame'],
  ['isTaho', 'Taho'], ['isTally', 'Taho'], ['isBitKeep', 'Bitget Wallet'], ['isExodus', 'Exodus'], ['isTokenPocket', 'TokenPocket'], ['isOneKey', 'OneKey'],
  ['isBackpack', 'Backpack'], ['isTalisman', 'Talisman'], ['isSubWallet', 'SubWallet'], ['isEnkrypt', 'Enkrypt'], ['isAvalanche', 'Core'], ['isCtrl', 'Ctrl'],
  ['isXDEFI', 'Ctrl'], ['isOpera', 'Opera Wallet'], ['isImToken', 'imToken'], ['isMathWallet', 'MathWallet'], ['isStatus', 'Status'],
  ['isMetaMask', 'MetaMask'],
];
const GENERIC = 'Browser wallet';
export const injectedName = (p: Record<string, unknown>) => FLAGS.find(([flag]) => p[flag] === true)?.[1] ?? GENERIC;
/** How long the dialogs give wallets to answer before saying none is here. */
export const LOOK_MS = 400;
/**
 * The wallets in this browser, for as long as something is looking: each one
 * that announces itself (EIP-6963), late ones too, and what's injected as
 * window.ethereum, one per entry when several wallets share it
 * (`window.ethereum.providers`), read again on `ethereum#initialized`. An
 * injected wallet shows when no wallet announced itself, or when it's a named
 * one that didn't. Returns `again` (ask once more) and `stop`.
 */
export function watchWallets(onChange: (found: FoundWallet[]) => void) {
  const announced = new Map<string, FoundWallet>();
  let injected: FoundWallet[] = [];
  const merged = () => {
    const list = [...announced.values()];
    if (!list.length) return injected;
    const names = list.map((w) => w.name.toLowerCase());
    const providers = new Set<unknown>(list.map((w) => w.provider));
    return [...list, ...injected.filter((w) => {
      const n = w.name.toLowerCase();
      return w.name !== GENERIC && w.name !== 'MetaMask' && !providers.has(w.provider) && !names.some((a) => a.includes(n) || n.includes(a));
    })];
  };
  const onAnnounce = (e: Event) => {
    const d = (e as CustomEvent).detail;
    if (typeof d?.info?.uuid !== 'string' || typeof d.provider?.request !== 'function') return;
    // EIP-6963 icons are data URIs; anything else (a remote image) is left out.
    const icon = typeof d.info.icon === 'string' && d.info.icon.startsWith('data:image/') ? d.info.icon : undefined;
    announced.set(d.info.uuid, { id: d.info.uuid, name: String(d.info.name || 'Wallet'), icon, provider: d.provider });
    onChange(merged());
  };
  const readInjected = () => {
    const eth = (window as unknown as { ethereum?: Injected }).ethereum;
    const several = Array.isArray(eth?.providers) ? (eth.providers as Injected[]).filter(Boolean) : [];
    const seen = new Set<unknown>();
    injected = (several.length ? several : eth ? [eth] : []).filter((p) => typeof p?.request === 'function' && !seen.has(p) && !!seen.add(p))
      .map((p, i) => ({ id: `injected-${i}`, name: injectedName(p), provider: p }));
    onChange(merged());
  };
  const ask = () => {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    readInjected();
  };
  window.addEventListener('eip6963:announceProvider', onAnnounce);
  window.addEventListener('ethereum#initialized', readInjected);
  ask();
  return {
    again: ask,
    stop() {
      window.removeEventListener('eip6963:announceProvider', onAnnounce);
      window.removeEventListener('ethereum#initialized', readInjected);
    },
  };
}

/** A smart-contract wallet's signature (EIP-1271, or EIP-6492 before the
 * wallet is deployed) is checked by a contract on chain. GoTrue checks
 * ordinary signatures only, so these wallets can't link yet. */
export class ContractWalletError extends Error {}
const CONTRACT_WALLET = "This is a smart-contract wallet (a Safe, Coinbase Smart Wallet or the like). Arrow can only check ordinary signatures for now, so this kind of wallet can't link or sign in yet.";
const ERC6492 = '6492649264926492649264926492649264926492649264926492649264926492';
const ordinary = (signature: string) => /^0x[0-9a-fA-F]{130}$/.test(signature.trim());
/** Longer than an ordinary signature, or wrapped for an undeployed wallet. */
const contractSigned = (signature: string) => { const s = signature.trim().toLowerCase(); return /^0x[0-9a-f]*$/.test(s) && (s.length > 132 || s.endsWith(ERC6492)); };
async function walletSigns(w: FoundWallet, makeMessage: (address: string) => Promise<string>) {
  const accounts = (await w.provider.request({ method: 'eth_requestAccounts' })) as string[];
  const address = accounts?.[0];
  if (!address) throw new Error('The wallet shared no account');
  const message = await makeMessage(address);
  const { stringToHex } = await import('viem');
  const signature = String((await w.provider.request({ method: 'personal_sign', params: [stringToHex(message), address] })) ?? '');
  // Anything but 65 bytes that recover to the account is a contract's to check.
  if (!ordinary(signature)) throw new ContractWalletError(CONTRACT_WALLET);
  if ((await signer(message, signature)) !== address.toLowerCase()) {
    throw new ContractWalletError(`The signature isn't from ${shortAddr(address.toLowerCase())}. If it's a smart-contract wallet (a Safe, Coinbase Smart Wallet or the like), it can't link yet: Arrow can only check ordinary signatures for now.`);
  }
  return { address: address.toLowerCase(), message, signature };
}
/** Wallet errors in words. `signIn` for the sign-in box, where nothing links. */
export function walletError(e: unknown, signIn = false) {
  const err = e as { code?: number; message?: unknown };
  const msg = typeof err?.message === 'string' ? err.message : String(e);
  if (e instanceof ContractWalletError) return msg;
  // WalletConnect's own words when its QR window is closed before a wallet connects.
  if (/connection request reset/i.test(msg)) return `The WalletConnect window closed before a wallet connected.${signIn ? '' : ' Nothing was linked.'}`;
  if (err?.code === 4001 || err?.code === 5000 || /reject|denied|cancel/i.test(msg)) return `The wallet declined.${signIn ? '' : ' Nothing was linked.'}`;
  if (/relay|socket|subscrib|publish|internet connection|connection interrupted/i.test(msg)) return "Couldn't reach WalletConnect. Check the connection and try again.";
  // Its code, loaded when picked, didn't arrive (the provider says the modal's package is missing).
  if (/dynamically imported module|module script|@reown\/appkit/i.test(msg)) return "Couldn't load WalletConnect. Check the connection and try again.";
  return msg;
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
  if (contractSigned(signature)) throw new ContractWalletError(CONTRACT_WALLET);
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

// WalletConnect: a wallet on a phone or another device -------------------------------------
// On when the build has a project ID from Reown Cloud
// (VITE_WALLETCONNECT_PROJECT_ID); its allow-list must name the site. The
// provider and its QR modal load only when someone picks WalletConnect. The
// flow is a browser wallet's: the account, the same Sign in with Ethereum
// message, personal_sign, the same check by GoTrue. The session is closed
// when the link finishes or fails, so none lingers on the phone.
const WC_PROJECT_ID = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID ?? '';
export const walletConnectOn = !!WC_PROJECT_ID;
export interface WalletConnectProvider extends Eip1193 {
  session?: unknown;
  enable(): Promise<string[]>;
  disconnect(): Promise<void>;
  modal?: { close?: () => void };
  on?(event: 'display_uri', fn: (uri: string) => void): unknown;
  removeListener?(event: 'display_uri', fn: (uri: string) => void): unknown;
}
/** The QR code shows once the relay has taken the pairing; without it this
 * long, the relay can't be reached (the provider itself retries for over a
 * minute behind an empty QR code). */
const RELAY_MS = import.meta.env.VITE_E2E_WALLETCONNECT === '1' ? 1500 : 20_000;
let wcProvider: Promise<WalletConnectProvider> | null = null;
let wcBusy: WalletConnectProvider | null = null;
/** Bumped by each attempt and by cancelling, so a cancelled one stops. */
let wcTurn = 0;
let wcClosing: Promise<unknown> = Promise.resolve();
const within = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => window.setTimeout(r, ms))]);
function walletConnect() {
  if (wcProvider) return wcProvider;
  wcProvider = (async () => {
    const root = document.documentElement.dataset.theme;
    const dark = root === 'dark' || (root !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const opts: EthereumProviderOptions = {
      projectId: WC_PROJECT_ID,
      optionalChains: [1, 10],
      showQrModal: true,
      qrModalOptions: { themeMode: dark ? 'dark' : 'light', themeVariables: { '--wcm-z-index': '1000' } },
      metadata: { name: 'Arrow', description: "Link a wallet's ARROW to an Arrow account", url: location.origin, icons: [new URL('arrow-icon.png', location.href).href] },
      telemetryEnabled: false,
    };
    // e2e builds only (VITE_E2E_WALLETCONNECT=1, set by e2e/wallet-connect.cjs):
    // a stand-in for the provider that needs no relay. Other builds drop this.
    if (import.meta.env.VITE_E2E_WALLETCONNECT === '1') return (await import('./walletconnect-e2e')).init(opts);
    // Only a build with a project ID carries WalletConnect at all.
    if (import.meta.env.VITE_WALLETCONNECT_PROJECT_ID) {
      const { EthereumProvider } = await import('@walletconnect/ethereum-provider');
      return (await EthereumProvider.init(opts)) as unknown as WalletConnectProvider;
    }
    throw new Error('WalletConnect is off in this build');
  })();
  // Failed (its code didn't load): the next try starts over.
  wcProvider.catch(() => { wcProvider = null; });
  return wcProvider;
}
/** Connect a wallet through WalletConnect's QR modal, run `fn` with it, and
 * close the session whatever happens. */
async function withWalletConnect<T>(fn: (w: FoundWallet) => Promise<T>): Promise<T> {
  const turn = ++wcTurn;
  const p = await walletConnect();
  // A session that couldn't be closed last time would skip the QR code.
  await within(wcClosing, 5000);
  if (p.session) await within(p.disconnect().catch(() => undefined), 5000);
  // Cancelled while the provider loaded: no QR window over a closed dialog.
  if (turn !== wcTurn) throw new Error('Cancelled');
  wcBusy = p;
  let silent = false;
  const watchdog = window.setTimeout(() => { silent = true; p.modal?.close?.(); }, RELAY_MS);
  const shown = () => window.clearTimeout(watchdog);
  p.on?.('display_uri', shown);
  try {
    try {
      await p.enable();
    } catch (e) {
      throw silent ? new Error("WalletConnect's relay didn't answer") : e;
    } finally {
      shown();
      p.removeListener?.('display_uri', shown);
    }
    return await fn({ id: 'walletconnect', name: 'WalletConnect', provider: p });
  } finally {
    if (wcBusy === p) wcBusy = null;
    // Not awaited: with the relay down, closing waits on retries.
    wcClosing = p.disconnect().catch(() => undefined);
  }
}
/** The dialog closed while WalletConnect waited: drop the request and the session. */
export function cancelWalletConnect() {
  wcTurn++;
  const p = wcBusy;
  if (!p) return;
  wcBusy = null;
  p.modal?.close?.();
  wcClosing = p.disconnect().catch(() => undefined);
}
/** Link a wallet through WalletConnect. The code is made once the wallet is
 * connected, so scanning doesn't eat into its ten minutes. */
export const linkWithWalletConnect = () => withWalletConnect(async (w) => {
  const code = await newCode();
  const s = await walletSigns(w, (address) => siwe(address, linkStatement(code)));
  return finish(code, s.message, s.signature);
});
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
export const signInWithWalletConnect = () => withWalletConnect((w) => signInWithWallet(w));

// Formatting ------------------------------------------------------------------------------
export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const arrowAmount = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 });
export const etherscan = (a: string) => `https://etherscan.io/address/${a}`;
export const optimistic = (a: string) => `https://optimistic.etherscan.io/address/${a}`;
