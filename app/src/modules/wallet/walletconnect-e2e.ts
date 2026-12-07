// e2e builds only. e2e/wallet-connect.cjs builds with VITE_E2E_WALLETCONNECT=1,
// and wallet.ts then loads this instead of @walletconnect/ethereum-provider:
// no relay and no QR code. The test drives it through window.__wcTest, and
// its wallet signs in Node with viem, so the signatures are real. Other
// builds never include this file (the branch that imports it compiles out).
import type { EthereumProviderOptions } from '@walletconnect/ethereum-provider';
import type { WalletConnectProvider } from './wallet';

interface TestControl {
  address: string;
  /** Once the QR window opens: a wallet connects, declines, or the relay
   * can't be reached (the provider gives up with its error, or no QR code
   * ever shows); 'wait' leaves it open until it's closed. */
  connect: 'approve' | 'reject' | 'relay-down' | 'relay-silent' | 'wait';
  /** The signature request: signed, declined, signed by a smart-contract
   * wallet (EIP-6492, or a Safe's owner key), or left waiting. */
  sign: 'approve' | 'reject' | 'erc6492' | 'owner-key' | 'wait';
  signHex(hex: string): Promise<string>;
  ownerSignHex(hex: string): Promise<string>;
  inits: unknown[];
  connects: number;
  /** When the last session was approved (ms), to check what happened after. */
  connectedAt: number;
  disconnects: number;
  requests: string[];
  live: boolean;
}
const ERC6492 = '6492649264926492649264926492649264926492649264926492649264926492';

export async function init(opts: EthereumProviderOptions): Promise<WalletConnectProvider> {
  const t = (window as unknown as { __wcTest: TestControl }).__wcTest;
  t.inits.push(JSON.parse(JSON.stringify(opts)));
  let session: { topic: string } | undefined;
  let closeModal: (() => void) | null = null;
  const waiting = new Set<(e: unknown) => void>();
  const uriListeners = new Set<(uri: string) => void>();
  return {
    get session() { return session; },
    modal: { close: () => closeModal?.() },
    on(event, fn) { if (event === 'display_uri') uriListeners.add(fn); },
    removeListener(event, fn) { uriListeners.delete(fn); },
    async enable() {
      if (!session) {
        t.connects++;
        const modal = document.createElement('div');
        modal.setAttribute('data-wc-test-modal', '');
        modal.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:1000;padding:16px;border-radius:12px;background:#fff;color:#111;font:14px system-ui';
        modal.textContent = 'WalletConnect (test): scan with your wallet ';
        const close = document.createElement('button');
        close.textContent = 'Close';
        close.setAttribute('data-wc-test-close', '');
        modal.append(close);
        document.body.append(modal);
        try {
          await new Promise<void>((resolve, reject) => {
            // The provider's own words when its QR window closes without a wallet.
            closeModal = () => reject(new Error('Connection request reset. Please try again.'));
            close.onclick = closeModal;
            const soon = (fn: () => void) => window.setTimeout(fn, 150);
            // The QR code: only once the relay has the pairing.
            if (t.connect !== 'relay-silent' && t.connect !== 'relay-down') window.setTimeout(() => uriListeners.forEach((fn) => fn('wc:e2e@2')), 50);
            if (t.connect === 'approve') soon(() => { session = { topic: 'e2e' }; t.live = true; t.connectedAt = Date.now(); resolve(); });
            if (t.connect === 'reject') soon(() => reject(new Error('User rejected.')));
            if (t.connect === 'relay-down') soon(() => reject(new Error("Couldn't establish socket connection to the relay server: wss://relay.walletconnect.org")));
          });
        } finally {
          modal.remove();
          closeModal = null;
        }
      }
      return [t.address];
    },
    async request({ method, params }) {
      t.requests.push(method);
      if (!session) throw new Error('Please call connect() before request()');
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [t.address];
      if (method !== 'personal_sign') throw new Error(`unsupported ${method}`);
      const hex = String(params?.[0]);
      // A wallet's refusal comes back as a JSON-RPC error, not an Error.
      if (t.sign === 'reject') throw { code: 5000, message: 'User rejected.' };
      if (t.sign === 'erc6492') return `0x${'00'.repeat(31)}20${'ab'.repeat(160)}${ERC6492}`;
      if (t.sign === 'owner-key') return t.ownerSignHex(hex);
      if (t.sign === 'wait') return new Promise((_, reject) => { waiting.add(reject); });
      return t.signHex(hex);
    },
    async disconnect() {
      waiting.forEach((reject) => reject(new Error('The session was closed')));
      waiting.clear();
      if (session) t.disconnects++;
      session = undefined;
      t.live = false;
    },
  };
}
