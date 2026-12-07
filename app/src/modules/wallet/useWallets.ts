import { onScopeDispose, shallowRef, ref, watch } from 'vue';
import { LOOK_MS, watchWallets, type FoundWallet } from './wallet';

/**
 * The wallets in this browser while `active()` holds (a dialog is open).
 * `found` changes as wallets announce themselves, late ones too; `looked`
 * turns true once they've had LOOK_MS to answer; `again()` asks once more.
 * `found` is shallow on purpose: a wallet's provider object is used as the
 * wallet gave it, never through a Vue proxy.
 */
export function useWallets(active: () => boolean) {
  const found = shallowRef<FoundWallet[]>([]);
  const looked = ref(false);
  let watcher: ReturnType<typeof watchWallets> | null = null;
  let timer = 0;
  const look = () => {
    looked.value = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { looked.value = true; }, LOOK_MS);
  };
  const stop = () => {
    watcher?.stop();
    watcher = null;
    window.clearTimeout(timer);
  };
  watch(active, (on) => {
    stop();
    if (!on) return;
    found.value = [];
    look();
    watcher = watchWallets((list) => { found.value = list; });
  }, { immediate: true });
  onScopeDispose(stop);
  return {
    found,
    looked,
    again() {
      if (!watcher) return;
      look();
      watcher.again();
    },
    /** Resolves once the wallets have had their time to answer. */
    settled: () => new Promise<void>((resolve) => {
      if (looked.value) return resolve();
      const off = watch(looked, (v) => { if (v) { off(); resolve(); } });
    }),
  };
}
