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

// OpenCascade's STEP reader as WebAssembly (lib/step.ts). No types ship with it.
declare module 'occt-import-js' {
  interface OcctMesh {
    name?: string;
    color?: [number, number, number];
    attributes: { position: { array: number[] }; normal?: { array: number[] } };
    index: { array: number[] };
  }
  interface Occt { ReadStepFile(data: Uint8Array, params: unknown): { success: boolean; meshes: OcctMesh[] } }
  const init: (opts?: { locateFile?: (name: string) => string }) => Promise<Occt>;
  export default init;
}
