<script setup lang="ts">
import { walletConnectOn, type FoundWallet } from './wallet';

// The ways to reach a wallet, for the link dialog and the sign-in box: each
// wallet in this browser, WalletConnect when the build has it, and a hint
// with Look again when no wallet answers.
defineProps<{ found: FoundWallet[]; looked: boolean; busy: string; verb: string }>();
defineEmits<{ pick: [w: FoundWallet]; walletconnect: []; again: [] }>();
const secure = window.isSecureContext;
</script>

<template>
  <div class="choices">
    <p v-if="!found.length && !looked" class="muted" role="status">Looking for a wallet in this browser…</p>
    <template v-else>
      <button v-for="w in found" :key="w.id" class="wbtn" type="button" :disabled="!!busy" :data-wallet-option="w.name" @click="$emit('pick', w)">
        <img v-if="w.icon" :src="w.icon" alt="" width="20" height="20" />
        <span>{{ busy === w.id ? 'Waiting for the wallet…' : `${verb} ${w.name}` }}</span>
      </button>
      <p v-if="!found.length" class="muted" data-no-browser-wallet>
        No wallet in this browser. {{ secure ? "Check that the wallet's extension is allowed on this site." : "This page isn't on https, and some wallets only connect to https pages." }}
        <button class="again" type="button" :disabled="!!busy" data-look-again @click="$emit('again')">Look again</button>
      </p>
    </template>
    <button v-if="walletConnectOn" class="wbtn wc" type="button" :disabled="!!busy" data-walletconnect @click="$emit('walletconnect')">
      <svg viewBox="0 0 89 89" width="20" height="20" aria-hidden="true">
        <path d="M60.05 39.25 65.91 33.39c-13.26-13.26-29.73-13.26-42.98 0l5.87 5.86c10.08-10.08 21.18-10.08 31.26 0Z" />
        <path d="M58.09 52.91 44.42 39.24 30.74 52.91 17.06 39.24l-5.86 5.86 19.54 19.54 13.68-13.68 13.67 13.68 19.54-19.54-5.86-5.86-13.68 13.67Z" />
      </svg>
      <span>{{ busy === 'walletconnect' ? 'Waiting for the wallet…' : `${verb} WalletConnect` }}</span>
    </button>
    <p v-if="walletConnectOn" class="muted small">For a wallet on your phone or another device.</p>
  </div>
</template>

<style scoped>
.choices { display: grid; gap: 8px; }
.muted { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.5; }
.small { font-size: var(--text-xs); }
.wbtn { display: flex; align-items: center; justify-content: center; gap: 8px; height: 38px; border: 0; border-radius: 9px; background: var(--fg); color: var(--surface); font: inherit; font-size: var(--text-nav); font-weight: 500; cursor: pointer; }
.wbtn img { border-radius: 4px; }
.wbtn svg { flex: none; fill: currentColor; }
.wbtn.wc { border: 1px solid var(--slate-a6, var(--slate-a5)); background: none; color: var(--fg); }
.wbtn.wc:hover:not(:disabled) { background: var(--slate-a2); }
.wbtn:disabled { opacity: 0.6; cursor: default; }
.again { padding: 0; border: 0; background: none; color: var(--indigo-11); font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.again:disabled { opacity: 0.6; cursor: default; }
</style>
