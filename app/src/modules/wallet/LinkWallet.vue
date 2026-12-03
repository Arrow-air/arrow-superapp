<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { remote } from '../../lib/backend';
import {
  LINK_MINUTES, SAMPLE_ARROW, arrowAmount, finishElsewhere, findWallets, linkBrowserWallet, linkSampleWallet, prepareElsewhere, shortAddr, walletError, wallets,
  type FoundWallet,
} from './wallet';

// Link a wallet: one signature, from a wallet in this browser, or from one
// that isn't (sign the message there and paste the signature back). Nothing
// is sent to the chain and nothing is spent.
const found = ref<FoundWallet[] | null>(null);
const busy = ref('');
const error = ref('');
const linked = ref('');
const elsewhere = ref(false);
const address = ref('');
const prep = ref<{ code: string; message: string; until: number } | null>(null);
const signature = ref('');
const copied = ref(false);
const now = ref(Date.now());
let tick = 0;

watch(() => wallets.linkOpen, async (o) => {
  if (!o) return;
  found.value = null; busy.value = ''; error.value = ''; linked.value = ''; elsewhere.value = false;
  address.value = ''; prep.value = null; signature.value = ''; copied.value = false;
  found.value = await findWallets();
}, { immediate: true });
onBeforeUnmount(() => window.clearInterval(tick));
const left = computed(() => (prep.value ? Math.max(0, Math.round((prep.value.until - now.value) / 1000)) : 0));
const leftText = computed(() => `${Math.floor(left.value / 60)}:${String(left.value % 60).padStart(2, '0')}`);

async function run(what: string, fn: () => Promise<string>) {
  busy.value = what;
  error.value = '';
  try { linked.value = await fn(); } catch (e) { error.value = walletError(e); } finally { busy.value = ''; }
}
const withWallet = (w: FoundWallet) => run(w.id, () => linkBrowserWallet(w));
const withSample = () => run('sample', () => linkSampleWallet());
async function makeMessage() {
  busy.value = 'prep';
  error.value = '';
  try {
    prep.value = await prepareElsewhere(address.value);
    window.clearInterval(tick);
    tick = window.setInterval(() => { now.value = Date.now(); }, 1000);
  } catch (e) { error.value = (e as Error).message; } finally { busy.value = ''; }
}
const finishIt = () => run('paste', () => finishElsewhere(prep.value!, signature.value));
async function copy() {
  try { await navigator.clipboard.writeText(prep.value!.message); copied.value = true; window.setTimeout(() => { copied.value = false; }, 1500); } catch { /* clipboard unavailable */ }
}
function close() {
  wallets.linkOpen = false;
  window.clearInterval(tick);
}
</script>

<template>
  <div v-if="wallets.linkOpen" class="scrim" @click.self="close">
    <div class="dlg" role="dialog" aria-modal="true" aria-labelledby="lw-title" data-link-dialog>
      <h2 id="lw-title">Link a wallet</h2>

      <template v-if="linked">
        <p class="sub" data-linked>Linked {{ shortAddr(linked) }}. Its ARROW now counts in votes that open from here on, and you vote without the wallet.</p>
        <button class="primary wide" type="button" @click="close">Done</button>
      </template>

      <template v-else-if="!elsewhere">
        <p class="sub">The wallet signs one message that names your Arrow account. That's the whole link: nothing goes on chain, nothing is spent, and you won't need the wallet to vote.</p>
        <p v-if="found === null" class="muted" role="status">Looking for a wallet in this browser…</p>
        <div v-else-if="found.length" class="wallets">
          <button v-for="w in found" :key="w.id" class="wbtn" type="button" :disabled="!!busy" :data-wallet-option="w.name" @click="withWallet(w)">
            <img v-if="w.icon" :src="w.icon" alt="" width="20" height="20" />
            <span>{{ busy === w.id ? 'Waiting for the wallet…' : `Sign with ${w.name}` }}</span>
          </button>
        </div>
        <p v-else class="muted" data-no-browser-wallet>No wallet in this browser.</p>
        <button class="link" type="button" :disabled="!!busy" data-elsewhere @click="elsewhere = true">The wallet isn't in this browser</button>
        <template v-if="!remote">
          <div class="or"><span>demo</span></div>
          <button class="ghostbtn" type="button" :disabled="!!busy" data-sample-wallet @click="withSample">{{ busy === 'sample' ? 'Signing…' : `Link a sample wallet (${arrowAmount(SAMPLE_ARROW)} made-up ARROW)` }}</button>
        </template>
      </template>

      <template v-else>
        <p class="sub">For a hardware wallet, a phone, or a key you keep offline: sign this message there with "Sign message" (personal_sign), then paste the signature here within {{ LINK_MINUTES }} minutes.</p>
        <form v-if="!prep" class="pw" @submit.prevent="makeMessage">
          <input v-model="address" class="mono" type="text" inputmode="text" autocomplete="off" spellcheck="false" placeholder="0x… the wallet's address" aria-label="Wallet address" required />
          <button class="primary" type="submit" :disabled="!!busy || !address.trim()">Make the message</button>
        </form>
        <template v-else>
          <pre class="msg" data-elsewhere-message>{{ prep.message }}</pre>
          <div class="msgbar">
            <button class="link inline" type="button" @click="copy">{{ copied ? 'Copied' : 'Copy the message' }}</button>
            <span class="muted" :class="{ late: left < 60 }">{{ left ? `${leftText} left` : 'Expired: make a new one' }}</span>
          </div>
          <form class="pw" @submit.prevent="finishIt">
            <textarea v-model="signature" class="mono" rows="3" spellcheck="false" placeholder="0x… the signature (130 hex digits)" aria-label="Signature" required></textarea>
            <button class="primary" type="submit" :disabled="!!busy || !signature.trim() || !left">{{ busy === 'paste' ? 'Checking…' : 'Link it' }}</button>
          </form>
          <button v-if="!left" class="link" type="button" @click="prep = null; signature = ''">Make a new message</button>
        </template>
        <button class="link" type="button" :disabled="!!busy" @click="elsewhere = false; prep = null">Back</button>
      </template>

      <p v-if="error" class="err" role="alert" data-link-error>{{ error }}</p>
      <button class="close" type="button" aria-label="Close" @click="close">✕</button>
    </div>
  </div>
</template>

<style scoped>
.scrim { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; background: rgb(0 0 0 / 0.45); backdrop-filter: blur(2px); }
.dlg { position: relative; width: min(440px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto; padding: 22px; border: 1px solid var(--slate-a5); border-radius: 14px; background: var(--surface); box-shadow: 0 24px 60px -12px rgb(0 0 0 / 0.5); }
h2 { margin: 0; font-size: 16px; font-weight: 600; color: var(--fg); }
.sub { margin: 8px 0 14px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.55; }
.muted { margin: 6px 0; color: var(--fg-muted); font-size: var(--text-sm); }
.late { color: var(--red-11); }
.mono { font-family: var(--font-mono); }
.wallets { display: grid; gap: 8px; }
.wbtn { display: flex; align-items: center; justify-content: center; gap: 8px; height: 38px; border: 0; border-radius: 9px; background: var(--fg); color: var(--surface); font: inherit; font-size: var(--text-nav); font-weight: 500; cursor: pointer; }
.wbtn img { border-radius: 4px; }
.wbtn:disabled, .ghostbtn:disabled { opacity: 0.6; cursor: default; }
.ghostbtn { width: 100%; height: 34px; border: 1px solid var(--slate-a5); border-radius: 9px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.or { display: flex; align-items: center; gap: 10px; margin: 14px 0 10px; color: var(--fg-faint); font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
.or::before, .or::after { content: ''; flex: 1; height: 1px; background: var(--slate-a4); }
.link { display: block; margin: 12px auto 0; padding: 0; border: 0; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.link:hover { color: var(--fg); }
.link.inline { display: inline; margin: 0; }
.pw { display: grid; gap: 8px; margin-top: 10px; }
.pw input, .pw textarea { padding: 8px 10px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--slate-a2); color: var(--fg); font-size: var(--text-sm); outline: none; resize: vertical; }
.pw input { height: 34px; }
.primary { height: 34px; border: 0; border-radius: 8px; background: var(--indigo-9); color: #fff; font: inherit; font-size: var(--text-base); font-weight: 500; cursor: pointer; }
.primary:disabled { opacity: 0.4; }
.primary.wide { width: 100%; }
.msg { margin: 0; padding: 10px; max-height: 210px; overflow: auto; border-radius: 8px; background: var(--slate-a2); color: var(--fg-2); font-size: var(--text-xs); white-space: pre-wrap; overflow-wrap: anywhere; }
.msgbar { display: flex; justify-content: space-between; align-items: center; margin: 6px 0 2px; font-size: var(--text-sm); }
.err { margin: 10px 0 0; color: var(--red-11); font-size: var(--text-sm); }
.close { position: absolute; top: 12px; right: 12px; padding: 4px; border: 0; background: none; color: var(--fg-muted); cursor: pointer; }
</style>
