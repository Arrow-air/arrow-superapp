<script setup lang="ts">
// Payouts on the Treasury view (Gavin, Dec 17): what's approved and ready to
// send, batches waiting in the Safe queue with who has signed, and what went
// out. A demo mock: nothing here reaches a chain or Safe yet (payouts.ts).
import { computed, ref } from 'vue';
import Avatar from '../threads/Avatar.vue';
import Icon from '../../frame/Icon.vue';
import './work.css';
import { approved, execute, itemsOf, payable, propose, queued, ready, SAFE, sent, sign, totals, walletOf, type Batch } from './payouts';
import { arrowN, money, nameOf } from './workView';

const short = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const toSend = computed(() => totals(payable.value));
const just = ref('');
function doPropose() { const b = propose(); just.value = b ? `Proposed ${b.id} to the Safe and signed it. It needs ${SAFE.threshold - 1} more signature to go out.` : ''; }
const left = (b: Batch) => Math.max(0, SAFE.threshold - b.signed.length);
// In the demo, the other owners' signatures come from here.
const other = (b: Batch) => SAFE.owners.find((o) => o !== 'me' && !b.signed.includes(o)) ?? null;
</script>

<template>
  <section class="po" data-payouts>
    <header class="poh">
      <h2 class="sub">Payouts</h2>
      <p>From the {{ SAFE.name }} on {{ SAFE.chain }}. {{ SAFE.threshold }} of its {{ SAFE.owners.length }} owners sign each batch before it goes out.</p>
    </header>

    <!-- Approved at review, not yet proposed. -->
    <div class="box" data-payout-ready>
      <div class="bh"><b>Ready to send</b><span>{{ approved.length }} approved</span></div>
      <ul v-if="approved.length" class="items">
        <li v-for="w in approved" :key="w.id" :class="{ held: !walletOf(w.by) }">
          <Avatar :id="w.by" :size="20" />
          <span class="it"><b>{{ w.title }}</b><small>{{ nameOf(w.by) }} · <template v-if="walletOf(w.by)">{{ walletOf(w.by) }}</template><template v-else>No wallet linked, held until they add one</template></small></span>
          <span class="amt">{{ money(w.paid!.usdc + w.paid!.expenses) }} USDC<small>{{ arrowN(w.paid!.arrow) }} ARROW</small></span>
        </li>
      </ul>
      <p v-else class="empty">Nothing approved since the last payout.</p>
      <div v-if="payable.length" class="bf">
        <span>{{ payable.length }} {{ payable.length === 1 ? 'payment' : 'payments' }}: <b>{{ money(toSend.usdc) }} USDC</b> and <b>{{ arrowN(toSend.arrow) }} ARROW</b></span>
        <button class="btn primary" type="button" data-propose @click="doPropose"><Icon name="send" :size="13" />Propose to Safe</button>
      </div>
      <p v-if="payable.length" class="hint">Live, your wallet asks you to sign the batch, and it goes into the Safe's queue for the other owners.</p>
    </div>
    <p v-if="just" class="just" role="status">{{ just }}</p>

    <!-- In the Safe queue: who has signed. -->
    <div v-for="b in queued" :key="b.id" class="box" :data-batch="b.id">
      <div class="bh">
        <b>{{ b.id }} · in the Safe queue</b>
        <span>Safe transaction #{{ b.nonce }} · proposed by {{ nameOf(b.by) }}, {{ short(b.at) }}</span>
      </div>
      <ul class="items">
        <li v-for="w in itemsOf(b)" :key="w.id">
          <Avatar :id="w.by" :size="20" />
          <span class="it"><b>{{ w.title }}</b><small>{{ nameOf(w.by) }} · {{ walletOf(w.by) }}</small></span>
          <span class="amt">{{ money(w.paid!.usdc + w.paid!.expenses) }} USDC<small>{{ arrowN(w.paid!.arrow) }} ARROW</small></span>
        </li>
      </ul>
      <div class="bf">
        <span class="signers">
          <span v-for="o in SAFE.owners" :key="o" class="signer" :class="{ on: b.signed.includes(o) }" :data-signer="o">
            <Icon v-if="b.signed.includes(o)" name="check-circle" :size="12" /><i v-else class="ring" />{{ nameOf(o) }}
          </span>
          <span class="count" data-sigs>{{ b.signed.length }} of {{ SAFE.threshold }} signed</span>
        </span>
        <span class="acts">
          <button v-if="!b.signed.includes('me')" class="btn primary" type="button" data-sign @click="sign(b.id)">Sign</button>
          <button v-else-if="ready(b)" class="btn primary" type="button" data-execute @click="execute(b.id)">Execute</button>
          <template v-else>
            <span class="wait">Waiting for {{ left(b) }} more</span>
            <button v-if="other(b)" class="link" type="button" data-demo-sign @click="sign(b.id, other(b)!)">Add {{ nameOf(other(b)!) }}'s signature (demo)</button>
          </template>
        </span>
      </div>
    </div>

    <!-- What went out. -->
    <div v-if="sent.length" class="box" data-payout-sent>
      <div class="bh"><b>Sent</b><span>{{ sent.length }} {{ sent.length === 1 ? 'payout' : 'payouts' }}</span></div>
      <ul class="items">
        <li v-for="b in sent" :key="b.id" :data-sent="b.id">
          <span class="ok"><Icon name="check-circle" :size="14" /></span>
          <span class="it"><b>{{ b.id }} · {{ itemsOf(b).length }} {{ itemsOf(b).length === 1 ? 'payment' : 'payments' }}</b><small>{{ short(b.done!) }} · transaction {{ b.tx }}</small></span>
          <span class="amt">{{ money(totals(itemsOf(b)).usdc) }} USDC<small>{{ arrowN(totals(itemsOf(b)).arrow) }} ARROW</small></span>
        </li>
      </ul>
    </div>
    <p class="hint">A demo of the flow: nothing here reaches the Safe or a chain yet.</p>
  </section>
</template>

<style scoped>
.po { display: flex; flex-direction: column; gap: 12px; margin-top: 8px; }
.poh .sub { margin: 26px 0 4px; color: var(--fg); font-size: var(--text-lg); font-weight: 600; }
.poh p { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.box { border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); overflow: hidden; }
.bh { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; padding: 12px 16px; border-bottom: 1px solid var(--slate-a4); }
.bh b { color: var(--fg); font-size: var(--text-base); font-weight: 600; }
.bh span { color: var(--fg-muted); font-size: var(--text-sm); }
.items { margin: 0; padding: 0; list-style: none; }
.items li { display: flex; align-items: center; gap: 10px; padding: 10px 16px; }
.items li + li { border-top: 1px solid var(--slate-a3); }
.items li.held { opacity: 0.6; }
.it { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.it b { overflow: hidden; color: var(--fg); font-size: var(--text-base); font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.it small { color: var(--fg-muted); font-size: var(--text-xs); }
.amt { display: flex; flex-direction: column; align-items: flex-end; flex: none; color: var(--fg); font-size: var(--text-sm); font-weight: 500; font-variant-numeric: tabular-nums; }
.amt small { color: var(--fg-muted); font-size: var(--text-xs); font-weight: 400; }
.ok { display: inline-grid; place-items: center; width: 20px; color: var(--jade-11); }
.bf { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 12px 16px; border-top: 1px solid var(--slate-a4); background: var(--slate-a2); color: var(--fg-2); font-size: var(--text-sm); }
.bf b { color: var(--fg); font-weight: 500; }
.signers { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.signer { display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 8px; border: 1px solid var(--slate-a5); border-radius: 5px; color: var(--fg-muted); font-size: var(--text-xs); }
.signer.on { border-color: var(--jade-a6); background: var(--jade-a2); color: var(--jade-11); }
.ring { width: 10px; height: 10px; border: 1.5px solid var(--slate-a7); border-radius: 50%; }
.count { margin-left: 4px; color: var(--fg-2); font-size: var(--text-sm); }
.acts { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.wait { color: var(--fg-muted); }
.link { padding: 0; border: 0; background: none; color: var(--link); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.empty { margin: 0; padding: 14px 16px; color: var(--fg-muted); font-size: var(--text-sm); }
.hint { margin: 0; padding: 0 16px 12px; background: var(--slate-a2); color: var(--fg-faint); font-size: var(--text-xs); }
.po > .hint { padding: 0; background: none; }
.just { margin: 0; color: var(--jade-11); font-size: var(--text-sm); }
</style>
