/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

interface ImportMetaEnv {
  /** Shared Arrow Supabase (the flight tracking app's). Unset: the in-browser demo. */
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** '1': Sign in with a linked wallet, once GoTrue has Ethereum sign-in on. */
  readonly VITE_WALLET_SIGN_IN?: string;
  /** Reown Cloud project for WalletConnect. Unset: no WalletConnect. */
  readonly VITE_WALLETCONNECT_PROJECT_ID?: string;
  /** e2e builds only: WalletConnect's stand-in (modules/wallet/walletconnect-e2e.ts). */
  readonly VITE_E2E_WALLETCONNECT?: string;
}
