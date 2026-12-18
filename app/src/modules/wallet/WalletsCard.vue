<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { remote } from '../../lib/backend';
import { requireSignIn } from '../../lib/session';
import {
  STRATEGY_LABELS, arrowAmount, etherscan, evidenceHolds, myArrow, myLinks, optimistic, powerFor, refreshMyPower, shortAddr, unlinkWallet, wallets, type WalletLink,
} from './wallet';

// Your ARROW on Your Arrow: the wallets linked to your account, what each
// holds as Snapshot counts it, the message each one signed (anyone can check
// it), and Link a wallet (Link another wallet once one is linked: an account
// can have any number, each wallet on one account at a time).
const open = ref<string | null>(null);
const checked = ref<Record<string, 'checking' | 'holds' | 'fails' | 'pending'>>({});
const error = ref('');

onMounted(refreshMyPower);
// The total only once every wallet's ARROW has been read: a wallet that
// couldn't be read must not look like a wallet holding nothing.
const total = computed(() => {
  const ps = myLinks.value.map((l) => powerFor(l));
  if (!ps.length) return '';
  if (ps.some((p) => !p || p === 'loading')) return '…';
  if (ps.some((p) => p && p !== 'loading' && 'error' in p)) return '';
  return arrowAmount(myArrow.value);
});
function amount(l: WalletLink) {
  const p = powerFor(l);
  if (!p || p === 'loading') return { text: 'Reading…', state: 'loading' };
  if ('error' in p) return { text: "Couldn't read", state: 'error', why: p.error };
  return { text: `${arrowAmount(p.total)} ARROW`, state: p.state, parts: p.parts };
}
async function check(l: WalletLink) {
  // The signed evidence is published ~15 min after linking (so it can't be
  // replayed as a sign-in); until then there is nothing to check.
  if (!l.signature) { checked.value[l.address] = 'pending'; return; }
  checked.value[l.address] = 'checking';
  checked.value[l.address] = (await evidenceHolds(l)) ? 'holds' : 'fails';
}
async function unlink(l: WalletLink) {
  if (!confirm(`Unlink ${shortAddr(l.address)}? Its ARROW stops counting in votes that open after this. You can link it again with a new signature.`)) return;
  error.value = '';
  try { await unlinkWallet(l.address); if (open.value === l.address) open.value = null; } catch (e) { error.value = (e as Error).message; }
}
function link() {
  if (!requireSignIn()) return;
  wallets.linkOpen = true;
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
</script>

<template>
  <section class="sec wal" aria-labelledby="w-h" data-wallets>
    <h2 id="w-h">Your ARROW <span v-if="total" class="n" data-arrow-total>{{ total }}</span></h2>
    <p v-if="remote && wallets.unavailable" class="why" data-wallets-off>Wallet linking isn't switched on here yet.</p>
    <template v-else>
      <ul v-if="myLinks.length" class="wl">
        <li v-for="l in myLinks" :key="l.address" :data-wallet="l.address">
          <button class="wrow" type="button" :aria-expanded="open === l.address" @click="open = open === l.address ? null : l.address">
            <span class="mono">{{ shortAddr(l.address) }}</span>
            <span class="amt" :data-state="amount(l).state">{{ amount(l).text }}<span v-if="l.sample !== undefined" class="tag">sample</span></span>
            <svg class="chev" :class="{ up: open === l.address }" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
          </button>
          <div v-if="open === l.address" class="wdet">
            <p v-if="l.sample !== undefined" class="why">A sample wallet made in this browser for the demo. Its {{ arrowAmount(l.sample) }} ARROW is made up, not on any chain.</p>
            <dl v-else-if="amount(l).parts" class="parts">
              <template v-for="(label, i) in STRATEGY_LABELS" :key="label">
                <dt>{{ label }}</dt><dd class="mono">{{ arrowAmount(amount(l).parts![i] ?? 0) }}</dd>
              </template>
            </dl>
            <p v-else-if="amount(l).why" class="err">{{ amount(l).why }}</p>
            <p class="meta">Linked {{ day(l.linkedAt) }} · <a :href="etherscan(l.address)" target="_blank" rel="noopener">Etherscan</a> · <a :href="optimistic(l.address)" target="_blank" rel="noopener">Optimism</a></p>
            <details class="msg">
              <summary>The message it signed</summary>
              <pre data-signed-message>{{ l.message }}</pre>
              <p class="sig mono">{{ l.signature || 'Published about 15 minutes after linking, so it cannot be replayed as a sign-in.' }}</p>
            </details>
            <div class="acts">
              <button class="btn sm ghost" type="button" :disabled="checked[l.address] === 'checking'" data-check-signature @click="check(l)">Check the signature</button>
              <button class="btn sm ghost danger" type="button" data-unlink @click="unlink(l)">Unlink</button>
            </div>
            <p v-if="checked[l.address] === 'holds'" class="ok" data-signature-ok>The signature checks out: {{ shortAddr(l.address) }} signed this message.</p>
            <p v-else-if="checked[l.address] === 'pending'" class="why" data-signature-pending>The signed evidence becomes public to check about 15 minutes after linking.</p>
            <p v-else-if="checked[l.address] === 'fails'" class="err" data-signature-bad>The signature doesn't match this wallet.</p>
          </div>
        </li>
      </ul>
      <p v-else class="why" data-no-wallets>Link a wallet so its ARROW counts in votes. You sign one message, once.</p>
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <div class="row"><button class="btn sm" type="button" data-link-wallet @click="link">{{ myLinks.length ? 'Link another wallet' : 'Link a wallet' }}</button></div>
      <details class="rules" data-wallets-rule>
        <summary><svg class="chev" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>How votes count</summary>
        <ul>
          <li>A vote counts the ARROW in your wallets when it opens: on Ethereum, on Optimism, and vesting.</li>
          <li>Link as many wallets as you like. Each belongs to one account at a time, and only its own signature moves it.</li>
          <li>If you move tokens, their vote moves with them.</li>
        </ul>
      </details>
    </template>
  </section>
</template>

<style scoped>
.wl { margin: 0 0 10px; padding: 0; list-style: none; border: 1px solid var(--slate-a4); border-radius: 10px; overflow: hidden; }
.wl li + li { border-top: 1px solid var(--slate-a3); }
.wrow { display: flex; align-items: center; gap: 10px; width: 100%; padding: 9px 12px; border: 0; background: none; color: var(--fg); font: inherit; font-size: var(--text-base); text-align: left; cursor: pointer; }
.wrow:hover { background: var(--slate-a2); }
.mono { font-family: var(--font-mono); }
.amt { margin-left: auto; color: var(--fg-2); white-space: nowrap; }
.amt[data-state='loading'], .amt[data-state='error'] { color: var(--fg-muted); }
.tag { margin-left: 6px; padding: 1px 6px; border-radius: 5px; background: var(--amber-a3, var(--slate-a3)); color: var(--amber-11, var(--fg-muted)); font-size: var(--text-xs); }
.chev { flex: none; width: 12px; height: 12px; fill: none; stroke: var(--fg-muted); stroke-width: 1.6; transition: transform 120ms; }
.chev.up { transform: rotate(180deg); }
.wdet { padding: 2px 12px 12px; font-size: var(--text-sm); }
.parts { display: grid; grid-template-columns: max-content 1fr; gap: 2px 14px; margin: 4px 0 8px; }
.parts dt { color: var(--fg-muted); }
.parts dd { margin: 0; color: var(--fg-2); text-align: right; }
.meta { margin: 6px 0; color: var(--fg-muted); }
.meta a { color: var(--indigo-11); text-decoration: none; }
.msg summary { color: var(--fg-muted); cursor: pointer; }
.msg pre { margin: 6px 0 4px; padding: 8px; border-radius: 8px; background: var(--slate-a2); color: var(--fg-2); font-size: var(--text-xs); white-space: pre-wrap; overflow-wrap: anywhere; }
.sig { margin: 0 0 6px; color: var(--fg-faint); font-size: var(--text-xs); overflow-wrap: anywhere; }
.acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.wal > .row { margin-top: 10px; }
.rules { margin-top: 10px; font-size: var(--text-sm); }
.rules summary { display: inline-flex; align-items: center; gap: 5px; border-radius: 4px; color: var(--fg-muted); cursor: pointer; list-style: none; }
.rules summary::-webkit-details-marker { display: none; }
.rules summary:hover { color: var(--fg); }
.rules summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.rules[open] .chev { transform: rotate(90deg); }
.rules ul { display: grid; gap: 6px; margin: 8px 0 0; padding-left: 17px; color: var(--fg-muted); line-height: 1.5; }
.danger { color: var(--red-11); }
.ok { margin: 8px 0 0; color: var(--jade-11, var(--fg-2)); }
.err { margin: 8px 0 0; color: var(--red-11); }
</style>
