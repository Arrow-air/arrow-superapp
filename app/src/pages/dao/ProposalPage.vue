<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { remote } from '../../lib/backend';
import { session } from '../../lib/session';
import { wallets } from '../../modules/wallet/wallet';
import Markdown from '../../lib/Markdown.vue';
import ProposalDiscussion from '../../modules/governance/ProposalDiscussion.vue';
import {
  ARCHIVE, KINDS, arrow, ballotsOf, canWithdraw, capWords, demoShift, gov, isBasic, loadGovernance, me, nameOf, outcomeLabel, paysWhom, phaseOf, recordUrl, tally, until, vote, weightOf, weightRows, when, withdraw,
} from '../../modules/governance/governance';
import '../../modules/registry/registry.css';

// One proposal: what it asks (written in Markdown; a long one opens folded),
// the count so far against the quorum, your vote, the discussion under it,
// every ballot with its weight, and how it was counted (the two blocks and
// every wallet's ARROW at them), so anyone can check it. The count and the
// quorum are capped weights: an account over a third of the count shows its
// ARROW and what it counts as. Once a vote closes or is withdrawn, it links its
// public record in Arrow-air/dao-votes (the closed samples do too, in the demo).
const route = useRoute();
const id = computed(() => String(route.params.id));
const p = computed(() => gov.proposals.find((x) => x.id === id.value));
onMounted(() => { void loadGovernance(); });
watch(p, (x) => { if (x) document.title = `${x.id} · ${x.title} · Arrow DAO`; }, { immediate: true });

const t = computed(() => (p.value ? tally(p.value) : null));
const phase = computed(() => (p.value ? phaseOf(p.value) : 'pending'));
const mine = computed(() => (p.value ? weightOf(p.value, me()) : 0));
const pays = computed(() => (p.value ? paysWhom(p.value, me()) : null));
const myBallot = computed(() => (p.value ? ballotsOf(p.value).find((b) => b.userId === me()) : undefined));
const choice = ref(0);
const reason = ref('');
watch(myBallot, (b) => { if (b) { choice.value = b.choice; reason.value = b.reason ?? ''; } }, { immediate: true });
const busy = ref(false);
const error = ref('');
const done = ref('');
async function cast() {
  if (!p.value || !choice.value) return;
  busy.value = true; error.value = ''; done.value = '';
  try { await vote(p.value, choice.value, reason.value.trim()); done.value = `Your vote is in: ${p.value.choices[choice.value - 1]}.`; } catch (e) { error.value = (e as Error).message; } finally { busy.value = false; }
}
const withdrawWhy = ref('');
const withdrawing = ref(false);
async function pull() {
  if (!p.value) return;
  error.value = '';
  try { await withdraw(p.value, withdrawWhy.value.trim()); withdrawing.value = false; } catch (e) { error.value = (e as Error).message; }
}
const countsAs = (userId: string) => t.value?.capped.find((c) => c.userId === userId)?.counted ?? null;
const ballots = computed(() => (p.value ? ballotsOf(p.value).map((b) => ({
  ...b, weight: weightOf(p.value!, b.userId), recused: !!paysWhom(p.value!, b.userId), counts: countsAs(b.userId),
})).sort((a, b) => b.weight - a.weight) : []));
const myCount = computed(() => countsAs(me()));
const words = computed(() => capWords(t.value?.cap ?? 3));
// What the cap does to this count right now, or '' when nobody is over it.
const capNow = computed(() => {
  const x = t.value;
  if (!x || x.capAt === null) return '';
  if (x.capAt === 0) return phase.value === 'closed' ? `Fewer than ${words.value.accounts} accounts with ARROW voted, so nothing counted.` : `Fewer than ${words.value.accounts} accounts with ARROW have voted, so nothing counts yet.`;
  const n = x.capped.length;
  return `${n === 1 ? 'One account' : `${n} accounts`} over ${words.value.share} ${n === 1 ? 'counts' : 'count'} as ${arrow(x.capAt)}: ${arrow(x.total)} of the ${arrow(x.uncappedTotal)} ARROW voted counts.`;
});
const share = (s: number) => (t.value?.total ? s / t.value.total : 0);
const quorumShare = computed(() => (p.value && t.value ? Math.min(1, t.value.total / p.value.quorum) : 0));
const rows = computed(() => (p.value ? weightRows(p.value).filter((w) => w.l1 + w.op + w.vesting > 0) : []));
// Live, every closed or withdrawn proposal; in the demo, the samples.
const showRecord = computed(() => !!p.value && (phase.value === 'closed' || phase.value === 'withdrawn') && (remote || !!p.value.sample));
function download() {
  if (!p.value) return;
  const data = { proposal: p.value, tally: t.value, weights: weightRows(p.value), ballots: ballotsOf(p.value) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `${p.value.id}-ballots.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
</script>

<template>
  <div class="view prop rg" data-proposal-page>
    <RouterLink class="back" to="/dao/proposals">All proposals</RouterLink>
    <p v-if="gov.phase !== 'ready'" class="muted" role="status">Loading…</p>
    <p v-else-if="!p" class="muted">No proposal {{ id }}.</p>
    <template v-else>
      <div class="phead">
        <span class="pid mono">{{ p.id }}</span>
        <span class="kind" :data-kind="p.kind">{{ KINDS[p.kind].label }}</span>
        <span class="state" :data-outcome="t!.outcome" data-outcome-label>{{ outcomeLabel[t!.outcome] }}</span>
        <span v-if="p.sample" class="sample">Sample</span>
      </div>
      <h1 class="view-title">{{ p.title }}</h1>
      <p class="meta">
        Proposed by {{ nameOf(p.authorId) }} {{ when(p.createdAt) }} ·
        <template v-if="phase === 'pending'">voting opens {{ when(p.startsAt) }} ({{ until(p.startsAt) }})</template>
        <template v-else-if="phase === 'active'">voting closes {{ when(p.endsAt) }} ({{ until(p.endsAt) }})</template>
        <template v-else-if="phase === 'withdrawn'">withdrawn{{ p.cancelReason ? `: ${p.cancelReason}` : '' }}</template>
        <template v-else>closed {{ when(p.endsAt) }}</template>
      </p>
      <p v-if="showRecord" class="record" data-public-record>
        Public record: <a :href="recordUrl(p.id)" target="_blank" rel="noopener">{{ ARCHIVE.label }}</a>
        <span class="rnote">Archived within about 15 minutes of closing, never rewritten. Anyone can check it.<template v-if="p.sample"> Samples aren't archived.</template></span>
      </p>
      <Markdown v-if="p.body" class="body" :text="p.body" :shift="1" :collapse="560" more="Read the whole proposal" data-proposal-body />
      <p v-if="p.discussion" class="meta">{{ /^https?:/.test(p.discussion) ? 'Forum thread' : 'Workspace thread' }}: <a v-if="/^https?:/.test(p.discussion)" :href="p.discussion" target="_blank" rel="noopener">{{ p.discussion }}</a><RouterLink v-else :to="{ query: { thread: p.discussion } }">{{ p.discussion }}</RouterLink></p>
      <p v-if="p.payees.length || p.payeeOrgs.length" class="pays" data-pays>
        Pays {{ [...p.payees.map(nameOf), ...p.payeeOrgs].join(', ') }}. Anyone it pays, or whose company it pays, sits out.
      </p>

      <div class="grid">
        <section class="view-section results" aria-labelledby="r-h">
          <h2 id="r-h">The count</h2>
          <ul class="choices">
            <li v-for="(c, i) in p.choices" :key="c" :data-choice="c" :class="{ win: t!.winner === i + 1 && !['active', 'pending'].includes(t!.outcome) }">
              <span class="clabel">{{ c }}</span>
              <span class="cval">{{ arrow(t!.scores[i]) }} <span class="pct">{{ Math.round(share(t!.scores[i]) * 100) }}%</span></span>
              <span class="cbar"><span :style="{ width: `${share(t!.scores[i]) * 100}%` }"></span></span>
            </li>
          </ul>
          <div class="quorum" data-quorum>
            <span>{{ arrow(t!.total) }} of {{ arrow(p.quorum) }} quorum{{ t!.quorumMet ? ': reached' : '' }}</span>
            <span class="qbar"><span :style="{ width: `${quorumShare * 100}%` }" :class="{ met: t!.quorumMet }"></span></span>
          </div>
          <p class="muted small" data-count-rule>
            {{ isBasic(p) ? 'Passes when For beats Against and the votes, Abstain included, reach the quorum.' : 'The choice with the most ARROW wins once the votes reach the quorum.' }}
            <template v-if="t!.cap !== null">No account counts for more than {{ words.share }} of the ARROW counted; one with more counts as exactly {{ words.share }}. So fewer than {{ words.accounts }} accounts can't pass a vote: with fewer, every vote counts 0.</template>
          </p>
          <p v-if="capNow" class="capnow small" data-cap-now>{{ capNow }}</p>
        </section>

        <section class="view-section yourvote" aria-labelledby="v-h" data-your-vote>
          <h2 id="v-h">Your vote</h2>
          <template v-if="remote && !session.userId"><p class="muted">Sign in to vote.</p></template>
          <template v-else-if="pays"><p class="note" data-recused>{{ p.id }} pays {{ pays === 'you' ? 'you' : pays }}, so you sit out this one.</p></template>
          <template v-else-if="mine <= 0">
            <p class="note" data-no-weight>{{ remote ? `Your linked wallets held no ARROW when ${p.id} was made, so you have no vote on it.` : 'Your linked wallets hold no ARROW, so you have no vote.' }}</p>
            <button class="btn sm" type="button" @click="wallets.linkOpen = true">Link a wallet</button>
          </template>
          <template v-else>
            <p class="muted small" data-my-weight>{{ remote ? `Your wallets held ${fmt(mine)} ARROW when ${p.id} was made.` : `Your linked wallets: ${fmt(mine)} ARROW.` }}</p>
            <p v-if="myBallot && myCount !== null" class="muted small" data-my-cap>Your vote counts as {{ fmt(myCount) }} under the cap.</p>
            <fieldset class="opts" :disabled="phase !== 'active' || busy">
              <legend class="sr">Choose</legend>
              <label v-for="(c, i) in p.choices" :key="c" class="opt" :class="{ on: choice === i + 1 }">
                <input v-model="choice" type="radio" name="choice" :value="i + 1" /> {{ c }}
              </label>
            </fieldset>
            <input v-model="reason" class="reason" type="text" maxlength="300" placeholder="Why (optional, public)" :disabled="phase !== 'active'" aria-label="Why" />
            <button class="btn primary" type="button" :disabled="phase !== 'active' || !choice || busy" data-cast @click="cast">{{ myBallot ? 'Change my vote' : 'Vote' }}</button>
            <p v-if="phase === 'pending'" class="muted small">Voting opens {{ until(p.startsAt) }}.</p>
            <p v-else-if="phase !== 'active'" class="muted small">Voting has closed.</p>
          </template>
          <p v-if="done" class="ok" role="status" data-voted>{{ done }}</p>
          <p v-if="error" class="err" role="alert" data-vote-error>{{ error }}</p>
          <div v-if="canWithdraw(p)" class="wd">
            <button v-if="!withdrawing" class="btn sm ghost" type="button" data-withdraw @click="withdrawing = true">Withdraw it</button>
            <template v-else>
              <input v-model="withdrawWhy" class="reason" type="text" maxlength="200" placeholder="Why (a lead must say)" aria-label="Why withdraw" />
              <button class="btn sm" type="button" data-withdraw-confirm @click="pull">Withdraw {{ p.id }}</button>
            </template>
          </div>
          <div v-if="p.sample || (!remote && p.authorId === 'me')" class="demo">
            <button v-if="phase === 'pending'" class="btn sm ghost" type="button" data-demo-open @click="demoShift(p, 'open')">Open voting now (demo)</button>
            <button v-if="phase === 'active'" class="btn sm ghost" type="button" data-demo-close @click="demoShift(p, 'close')">End the vote now (demo)</button>
          </div>
        </section>
      </div>

      <ProposalDiscussion :p="p" />

      <section class="view-section" aria-labelledby="b-h">
        <h2 id="b-h">Ballots <span class="n">{{ ballots.length }}</span></h2>
        <table v-if="ballots.length" class="vt" data-ballots>
          <thead><tr><th>Who</th><th>Choice</th><th class="num">ARROW</th><th class="hide-sm">Why</th></tr></thead>
          <tbody>
            <tr v-for="b in ballots" :key="b.userId" :class="{ recused: b.recused }">
              <td>{{ nameOf(b.userId) }}<span v-if="b.recused" class="tag">sits out</span></td>
              <td>{{ p.choices[b.choice - 1] }}</td>
              <td class="num">{{ arrow(b.weight) }}<span v-if="b.counts !== null && !b.recused" class="counts" data-counts-as>counts as {{ arrow(b.counts) }}</span></td>
              <td class="hide-sm muted">{{ b.reason }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted">No votes yet.</p>
      </section>

      <section class="view-section" aria-labelledby="h-h">
        <h2 id="h-h">How it's counted</h2>
        <p class="note">
          Every wallet linked to an account when {{ p.id }} was made, read at Ethereum block
          <a :href="`https://etherscan.io/block/${p.l1Block}`" target="_blank" rel="noopener" class="mono">{{ p.l1Block }}</a> and Optimism block
          <a :href="`https://optimistic.etherscan.io/block/${p.opBlock}`" target="_blank" rel="noopener" class="mono">{{ p.opBlock }}</a>:
          ARROW on each chain, plus vested ARROW not yet claimed from the Optimism vesting escrows. The same three strategies the arrowair.eth Snapshot space used.
        </p>
        <details class="wtab">
          <summary>{{ rows.length }} wallets with ARROW at those blocks</summary>
          <table class="vt">
            <thead><tr><th>Wallet</th><th>Account</th><th class="num">Ethereum</th><th class="num">Optimism</th><th class="num">Vesting</th></tr></thead>
            <tbody>
              <tr v-for="w in rows" :key="w.address">
                <td class="mono">{{ w.address.startsWith('0x') ? `${w.address.slice(0, 6)}…${w.address.slice(-4)}` : 'sample' }}</td>
                <td>{{ nameOf(w.userId) }}</td>
                <td class="num">{{ fmt(w.l1) }}</td><td class="num">{{ fmt(w.op) }}</td><td class="num">{{ fmt(w.vesting) }}</td>
              </tr>
            </tbody>
          </table>
        </details>
        <button class="btn sm ghost" type="button" data-download @click="download">Download the ballots (JSON)</button>
      </section>
    </template>
  </div>
</template>

<style scoped>
.prop { max-width: 980px; }
.back { display: inline-block; margin-bottom: 12px; color: var(--fg-muted); font-size: var(--text-sm); text-decoration: none; }
.back:hover { color: var(--fg); }
.phead { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 6px; }
.pid { color: var(--fg-muted); font-size: var(--text-sm); }
.mono { font-family: var(--font-mono); }
.kind, .state, .sample { height: 20px; padding: 0 8px; border-radius: 6px; background: var(--slate-a3); color: var(--fg-muted); font-size: var(--text-xs); line-height: 20px; }
.kind[data-kind='funding'] { background: var(--amber-a3, var(--slate-a3)); color: var(--amber-11, var(--fg-muted)); }
.kind[data-kind='engineering'] { background: var(--indigo-a3, var(--slate-a3)); color: var(--indigo-11); }
.state[data-outcome='active'] { background: var(--jade-a3, var(--slate-a3)); color: var(--jade-11, var(--fg)); }
.state[data-outcome='passed'], .state[data-outcome='decided'] { background: var(--indigo-9); color: #fff; }
.state[data-outcome='rejected'], .state[data-outcome='no quorum'] { background: var(--red-a3, var(--slate-a3)); color: var(--red-11); }
.sample { background: var(--amber-a3, var(--slate-a3)); color: var(--amber-11, var(--fg-muted)); }
.meta { margin: 6px 0 0; color: var(--fg-muted); font-size: var(--text-sm); }
.meta a { color: var(--indigo-11); }
.record { margin: 8px 0 0; color: var(--fg-2); font-size: var(--text-sm); overflow-wrap: anywhere; }
.record a { color: var(--indigo-11); }
.rnote { display: block; color: var(--fg-muted); }
.body { margin: 14px 0 0; max-width: 760px; }
.pays { margin: 10px 0 0; padding: 8px 12px; border-radius: 8px; background: var(--amber-a2, var(--slate-a2)); color: var(--fg-2); font-size: var(--text-sm); }
.grid { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: 20px; }
@media (max-width: 760px) { .grid { grid-template-columns: 1fr; } }
.choices { margin: 0 0 12px; padding: 0; list-style: none; display: grid; gap: 10px; }
.choices li { display: grid; grid-template-columns: 1fr auto; gap: 4px 10px; font-size: var(--text-base); }
.clabel { color: var(--fg); font-weight: 500; }
.win .clabel::after { content: ' ✓'; color: var(--indigo-11); }
.cval { color: var(--fg-2); font-family: var(--font-mono); }
.pct { margin-left: 6px; color: var(--fg-muted); }
.cbar, .qbar { grid-column: 1 / -1; display: block; height: 6px; border-radius: 3px; background: var(--slate-a3); overflow: hidden; }
.cbar span, .qbar span { display: block; height: 100%; border-radius: 3px; background: var(--indigo-9); }
.qbar span { background: var(--slate-8); }
.qbar span.met { background: var(--jade-9, var(--indigo-9)); }
.quorum { display: grid; gap: 6px; color: var(--fg-2); font-size: var(--text-sm); }
.capnow { margin: 6px 0 0; color: var(--fg-2); }
.counts { display: block; color: var(--fg-muted); font-size: var(--text-xs); white-space: nowrap; }
.small { font-size: var(--text-sm); }
.muted { color: var(--fg-muted); }
.note { margin: 0 0 8px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.55; }
.note a { color: var(--indigo-11); }
.yourvote { padding: 14px; border: 1px solid var(--slate-a4); border-radius: 12px; align-self: start; }
.opts { display: grid; gap: 6px; margin: 10px 0; padding: 0; border: 0; }
.opt { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--slate-a4); border-radius: 8px; color: var(--fg); font-size: var(--text-base); cursor: pointer; }
.opt.on { border-color: var(--indigo-9); background: var(--indigo-a2, var(--slate-a2)); }
.reason { width: 100%; box-sizing: border-box; height: 32px; margin-bottom: 8px; padding: 0 10px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: var(--text-sm); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.ok { margin: 8px 0 0; color: var(--jade-11, var(--fg-2)); font-size: var(--text-sm); }
.err { margin: 8px 0 0; color: var(--red-11); font-size: var(--text-sm); }
.wd, .demo { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.n { margin-left: 4px; color: var(--fg-muted); }
.tag { margin-left: 6px; padding: 1px 6px; border-radius: 5px; background: var(--amber-a3, var(--slate-a3)); color: var(--amber-11, var(--fg-muted)); font-size: var(--text-xs); }
tr.recused td { color: var(--fg-muted); }
.wtab { margin: 4px 0 10px; }
.wtab summary { color: var(--fg-muted); font-size: var(--text-sm); cursor: pointer; }
</style>
