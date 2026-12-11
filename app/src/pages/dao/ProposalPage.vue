<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { remote } from '../../lib/backend';
import { session } from '../../lib/session';
import { wallets } from '../../modules/wallet/wallet';
import Markdown from '../../lib/Markdown.vue';
import ProposalDiscussion from '../../modules/governance/ProposalDiscussion.vue';
import { countOn } from '../../modules/governance/discussion';
import VoteChart from '../../modules/governance/VoteChart.vue';
import {
  ARCHIVE, KINDS, arrow, ballotsOf, canWithdraw, capWords, demoShift, gov, isBasic, loadGovernance, me, nameOf, outcomeLabel, paysWhom, phaseOf, recordUrl, tally, until, vote, weightOf, weightRows, when, withdraw,
} from '../../modules/governance/governance';
import '../../modules/registry/registry.css';

// One proposal: what it asks (written in Markdown, always in full),
// the count so far against the quorum, your vote, the discussion under it,
// every ballot with its weight, and how it was counted (the two blocks and
// every wallet's ARROW at them), so anyone can check it. The count and the
// quorum are capped weights: an account over a third of the count shows its
// ARROW and what it counts as. Once a vote closes or is withdrawn, it links its
// public record in Arrow-air/dao-votes (the closed samples do too, in the demo).
// In the side pane it gets `pid` and `peek`: no back link, and the tab
// title stays the list's (Gavin, Dec 11).
const props = defineProps<{ pid?: string; peek?: boolean }>();
const route = useRoute();
const router = useRouter();
const id = computed(() => props.pid ?? String(route.params.id));
const p = computed(() => gov.proposals.find((x) => x.id === id.value));
onMounted(() => { void loadGovernance(); });
watch(p, (x) => { if (x && !props.peek) document.title = `${x.id} · ${x.title} · Arrow DAO`; }, { immediate: true });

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
// The vote section shows while a vote can still happen, then only to
// someone who voted (Gavin, Dec 11: a closed P-2 still said Cast your vote).
const votable = computed(() => phase.value === 'active' || phase.value === 'pending' || !!myBallot.value);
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
// Three tabs, like Snapshot's (Gavin, Dec 11): Overview (what it asks, your
// vote, the result), Votes (every ballot and how it's counted) and Discussion.
type Tab = 'overview' | 'votes' | 'discussion';
// The tab lives in the address (?tab=votes), so a link can point at a
// proposal's discussion and a reload stays where you were.
const tab = computed<Tab>({
  get: () => (['votes', 'discussion'].includes(String(route.query.tab)) ? (route.query.tab as Tab) : 'overview'),
  set: (v) => { const { tab: _t, ...rest } = route.query; void router.replace({ query: v === 'overview' ? rest : { ...rest, tab: v } }); },
});
const tabs = computed(() => (p.value ? [
  { id: 'overview' as Tab, label: 'Overview', n: null },
  { id: 'votes' as Tab, label: 'Votes', n: ballotsOf(p.value).length },
  { id: 'discussion' as Tab, label: 'Discussion', n: countOn(p.value) },
] : []));
// For, Against, Abstain in vote colours; named choices neutral.
const COLOUR: Record<string, string> = { For: 'var(--jade-9)', Against: 'var(--red-9)', Abstain: 'var(--slate-9)' };
const colour = (c: string) => COLOUR[c] ?? 'var(--slate-11)';
const lead = computed(() => {
  if (!p.value || !t.value || !t.value.total) return '';
  const i = t.value.scores.indexOf(Math.max(...t.value.scores));
  return `${Math.round(share(t.value.scores[i]) * 100)}% ${p.value.choices[i]}`;
});
// A ballot's share of the count, and when it was cast.
const shareOf = (b: { weight: number; counts: number | null; recused: boolean }) => (b.recused || !t.value?.total ? 0 : (b.counts ?? b.weight) / t.value.total);
const ago = (iso: string) => {
  const d = (gov.now - Date.parse(iso)) / 86400e3;
  return d < 1 / 24 ? 'just now' : d < 1 ? `${Math.round(d * 24)}h ago` : d < 45 ? `${Math.round(d)}d ago` : `${Math.round(d / 30)}mo ago`;
};
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
</script>

<template>
  <div class="view read prop rg" :class="{ inpeek: peek }" data-proposal-page>
    <RouterLink v-if="!peek" class="back" to="/dao/proposals">All proposals</RouterLink>
    <p v-if="gov.phase !== 'ready'" class="muted" role="status">Loading…</p>
    <p v-else-if="!p" class="muted">No proposal {{ id }}.</p>
    <template v-else>
      <header class="phead">
        <p class="eyebrow">
          <span v-if="!peek" class="mono">{{ p.id }}</span><!-- the pane's breadcrumb already names it (Gavin, Dec 11) -->
          <span class="kind" :data-kind="p.kind">{{ KINDS[p.kind].label }}</span>
          <span class="state" :data-outcome="t!.outcome" data-outcome-label>{{ outcomeLabel[t!.outcome] }}</span>
          <span v-if="p.sample" class="sample">Sample</span>
        </p>
        <h1 class="ptitle">{{ p.title }}</h1>
        <p class="meta">
          {{ nameOf(p.authorId) }} · {{ when(p.createdAt) }} ·
          <template v-if="phase === 'pending'">opens {{ until(p.startsAt) }}</template>
          <template v-else-if="phase === 'active'">closes {{ until(p.endsAt) }}</template>
          <template v-else-if="phase === 'withdrawn'">withdrawn{{ p.cancelReason ? `: ${p.cancelReason}` : '' }}</template>
          <template v-else>closed {{ when(p.endsAt) }}</template>
        </p>
        <!-- The result at a glance, before the reading. -->
        <div v-if="t!.total" class="glance" aria-hidden="true">
          <span class="gbar"><span v-for="(c, i) in p.choices" :key="c" :style="{ width: `${share(t!.scores[i]) * 100}%`, background: colour(c) }"></span></span>
          <span class="gtext"><b>{{ lead }}</b> · {{ arrow(t!.total) }} of {{ arrow(p.quorum) }} quorum<template v-if="t!.quorumMet"> · <span class="met">reached</span></template></span>
        </div>
      </header>

      <nav class="ptabs" role="tablist" aria-label="Proposal">
        <button v-for="x in tabs" :key="x.id" type="button" role="tab" :aria-selected="tab === x.id" @click="tab = x.id">
          {{ x.label }}<span v-if="x.n" class="tn">{{ x.n }}</span>
        </button>
      </nav>

      <!-- Overview: the proposal to read, then your vote, then the count. -->
      <div v-if="tab === 'overview'" class="panel" role="tabpanel">
        <Markdown v-if="p.body" class="body" :text="p.body" :shift="1" data-proposal-body />
        <p v-if="p.payees.length || p.payeeOrgs.length" class="pays" data-pays>
          Pays <b>{{ [...p.payees.map(nameOf), ...p.payeeOrgs].join(', ') }}</b>. Anyone it pays, or whose company it pays, sits out.
        </p>

        <!-- The voting tray (Gavin, Dec 11, option A): the vote and the results
             in one darker band below the proposal, so the reading ends where
             voting starts. Once voting is over, the vote section only shows a
             vote you cast. -->
        <div class="tray" data-vote-tray>
        <section v-if="votable" class="card yourvote" aria-labelledby="v-h" data-your-vote>
          <h2 id="v-h" class="ch">{{ myBallot ? 'Your vote' : 'Cast your vote' }}</h2>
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
              <label v-for="(c, i) in p.choices" :key="c" class="opt" :class="{ on: choice === i + 1 }" :style="{ '--c': colour(c) }">
                <input v-model="choice" type="radio" name="choice" :value="i + 1" /> {{ c }}
              </label>
            </fieldset>
            <input v-model="reason" class="reason" type="text" maxlength="300" placeholder="Why (optional, public)" :disabled="phase !== 'active'" aria-label="Why" />
            <button class="btn primary cast" type="button" :disabled="phase !== 'active' || !choice || busy" data-cast @click="cast">{{ myBallot ? 'Change my vote' : 'Vote' }}</button>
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

        <section class="card results" aria-labelledby="r-h">
          <h2 id="r-h" class="ch">Results</h2>
          <ul class="choices">
            <li v-for="(c, i) in p.choices" :key="c" :data-choice="c" :class="{ win: t!.winner === i + 1 && !['active', 'pending'].includes(t!.outcome) }">
              <span class="clabel">{{ c }}</span>
              <span class="cval">{{ arrow(t!.scores[i]) }} <span class="pct">{{ Math.round(share(t!.scores[i]) * 100) }}%</span></span>
              <span class="cbar"><span :style="{ width: `${share(t!.scores[i]) * 100}%`, background: colour(c) }"></span></span>
            </li>
          </ul>
          <div class="quorum" data-quorum>
            <span>{{ arrow(t!.total) }} of {{ arrow(p.quorum) }} quorum{{ t!.quorumMet ? ': reached' : '' }}</span>
            <span class="qbar"><span :style="{ width: `${quorumShare * 100}%` }" :class="{ met: t!.quorumMet }"></span></span>
          </div>
          <p v-if="capNow" class="capnow small" data-cap-now>{{ capNow }}</p>
        </section>

        <footer class="pfoot">
          <p v-if="p.discussion">{{ /^https?:/.test(p.discussion) ? 'Forum thread' : 'Workspace thread' }}: <a v-if="/^https?:/.test(p.discussion)" :href="p.discussion" target="_blank" rel="noopener">{{ p.discussion }}</a><RouterLink v-else :to="{ query: { thread: p.discussion } }">{{ p.discussion }}</RouterLink></p>
          <p v-if="showRecord" class="record" data-public-record>
            Public record: <a :href="recordUrl(p.id)" target="_blank" rel="noopener">{{ ARCHIVE.label }}</a>
            <span class="rnote">Archived within about 15 minutes of closing, never rewritten. Anyone can check it.<template v-if="p.sample"> Samples aren't archived.</template></span>
          </p>
        </footer>
        </div>
      </div>

      <!-- Votes: every ballot, and how they're counted. -->
      <div v-else-if="tab === 'votes'" class="panel" role="tabpanel">
        <VoteChart v-if="ballots.length && phase !== 'pending'" :p="p" />
        <section aria-labelledby="b-h">
          <h2 id="b-h" class="sh">Ballots <span class="n">{{ ballots.length }}</span></h2>
          <!-- Like Snapshot's: each row carries a thin bar of its share of the
               count, in its choice's colour, and the reason sits under the choice. -->
          <table v-if="ballots.length" class="vt bt" data-ballots>
            <thead><tr><th>Voter</th><th>Choice</th><th class="hide-sm">Date</th><th class="num">ARROW</th></tr></thead>
            <tbody>
              <tr v-for="b in ballots" :key="b.userId" :class="{ recused: b.recused }" :style="{ '--share': `${shareOf(b) * 100}%`, '--c': colour(p.choices[b.choice - 1]) }">
                <td class="who">{{ nameOf(b.userId) }}<span v-if="b.recused" class="tag">sits out</span></td>
                <td><span class="ch-cell"><span class="sw" :style="{ background: colour(p.choices[b.choice - 1]) }"></span>{{ p.choices[b.choice - 1] }}</span><span v-if="b.reason" class="why">{{ b.reason }}</span></td>
                <td class="hide-sm when"><span>{{ ago(b.votedAt) }}</span><span class="sub">{{ when(b.votedAt) }}</span></td>
                <td class="num">{{ arrow(b.weight) }}<span v-if="b.counts !== null && !b.recused" class="counts" data-counts-as>counts as {{ arrow(b.counts) }}</span><span v-else-if="!b.recused" class="counts">{{ (shareOf(b) * 100).toFixed(1) }}%</span></td>
              </tr>
            </tbody>
          </table>
          <p v-else class="muted">No votes yet.</p>
        </section>

        <section aria-labelledby="h-h">
          <h2 id="h-h" class="sh">How it's counted</h2>
          <p class="note" data-count-rule>
            {{ isBasic(p) ? 'Passes when For beats Against and the votes, Abstain included, reach the quorum.' : 'The choice with the most ARROW wins once the votes reach the quorum.' }}
            <template v-if="t!.cap !== null">No account counts for more than {{ words.share }} of the ARROW counted; one with more counts as exactly {{ words.share }}. So fewer than {{ words.accounts }} accounts can't pass a vote: with fewer, every vote counts 0.</template>
          </p>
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
      </div>

      <div v-else class="panel" role="tabpanel">
        <ProposalDiscussion :p="p" />
      </div>
    </template>
  </div>
</template>

<style scoped>
/* Typography first (Gavin, Dec 11): a big title, one quiet line of meta, the
   proposal set for reading (15px, 1.7, a measure of about 66 characters),
   and room between the parts instead of rules and boxes. */
.prop { max-width: 760px; }
.inpeek { padding: 24px 40px 48px; }
.back { display: inline-block; margin-bottom: 16px; color: var(--fg-muted); font-size: var(--text-sm); text-decoration: none; }
.back:hover { color: var(--fg); }
.mono { font-family: var(--font-mono); }

.eyebrow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.kind, .state, .sample { height: 20px; padding: 0 8px; border-radius: 6px; background: var(--slate-a3); color: var(--fg-muted); font-size: var(--text-xs); line-height: 20px; }
.kind[data-kind='funding'] { background: var(--amber-a3); color: var(--amber-11); }
.kind[data-kind='engineering'] { background: var(--slate-a4); color: var(--fg-2); }
.state[data-outcome='active'], .state[data-outcome='passed'], .state[data-outcome='decided'] { background: var(--jade-a3); color: var(--jade-11); }
.state[data-outcome='rejected'], .state[data-outcome='no quorum'] { background: var(--red-a3); color: var(--red-11); }
.sample { background: var(--amber-a3); color: var(--amber-11); }
.ptitle { margin: 14px 0 0; color: var(--fg); font-size: 34px; font-weight: var(--weight-title); line-height: 1.25; letter-spacing: -0.025em; text-wrap: balance; }
.inpeek .ptitle { font-size: 28px; }
.meta { margin: 10px 0 0; color: var(--fg-muted); font-size: var(--text-nav); }

.glance { display: flex; flex-direction: column; gap: 8px; margin-top: 20px; }
.gbar { display: flex; gap: 2px; height: 6px; border-radius: 3px; overflow: hidden; background: var(--slate-a4); }
.gbar span { height: 100%; }
.gtext { color: var(--fg-muted); font-size: var(--text-sm); }
.gtext b { color: var(--fg); font-weight: 600; }
.met { color: var(--jade-11); }

/* Tabs that read as tabs (Gavin, Dec 11): the unselected ones in the
   secondary grey, not the muted one, counts in a small pill, and close to
   the header they belong to. */
.ptabs { display: flex; gap: 24px; margin-top: 18px; border-bottom: 1px solid var(--slate-a4); }
.ptabs button { position: relative; height: 36px; padding: 0; border: 0; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-md); font-weight: 500; cursor: pointer; }
.ptabs button:hover { color: var(--fg); }
.ptabs button[aria-selected='true'] { color: var(--fg); }
.ptabs button[aria-selected='true']::after { content: ''; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 1px; background: var(--fg); }
.tn { display: inline-grid; place-items: center; min-width: 18px; height: 18px; margin-left: 7px; padding: 0 5px; box-sizing: border-box; border-radius: 9px; background: var(--slate-a3); color: var(--fg-2); font-size: var(--text-xs); font-weight: 500; vertical-align: 1px; }
.ptabs button[aria-selected='true'] .tn { background: var(--slate-a4); color: var(--fg); }
.panel { padding-top: 28px; }

/* The proposal, set for reading. */
.body { max-width: 66ch; }
.body :deep(.md) { color: var(--fg); font-size: var(--text-read); line-height: var(--leading-read); letter-spacing: var(--tracking-read); }
.body :deep(.md p) { margin: 0 0 1.1em; }
.body :deep(.md h2), .body :deep(.md h3) { margin: 24px 0 6px; font-size: var(--text-read-h); line-height: 24px; letter-spacing: 0.1px; }
.body :deep(.md h4) { margin: 1.6em 0 0.5em; font-size: var(--text-lg); }
.body :deep(.md ul), .body :deep(.md ol) { margin: 0 0 1.1em; padding-left: 1.3em; }
.body :deep(.md li) { margin: 0.35em 0; }
.body :deep(.md li::marker) { color: var(--fg-faint); }
.body :deep(.md strong) { font-weight: 600; }
.body :deep(.md a) { color: var(--app-11); }
.body :deep(.md table) { margin: 0.4em 0 1.4em; font-size: var(--text-nav); line-height: 1.5; }
.body :deep(.md blockquote) { margin: 0 0 1.1em; padding-left: 14px; border-left: 2px solid var(--slate-a5); color: var(--fg-2); }
.pays { max-width: 66ch; margin: 8px 0 0; padding: 10px 14px; border-radius: 10px; background: var(--amber-a2, var(--slate-a2)); color: var(--fg-2); font-size: var(--text-base); }
.pays b { color: var(--fg); font-weight: 600; }

/* The cards hang out past the text column, so what's in them lines up with
   the title and the proposal (Gavin, Dec 11). */
.card { margin: 36px -18px 0; padding: 18px 17px; border: 1px solid var(--slate-a4); border-radius: 14px; }
.card + .card { margin-top: 16px; }
.tray { margin: 44px -18px 0; padding: 26px 17px 22px; border: 1px solid var(--slate-a3); border-radius: 14px; background: var(--slate-a2); }
.inpeek .tray { margin: 44px -40px -48px; padding: 30px 40px 48px; border: 0; border-top: 1px solid var(--slate-a4); border-radius: 0; background: var(--tray-bg);
  /* Halfway between the pane and the page behind it (Gavin, Dec 11), and on to the pane's bottom
     edge when the pane is taller: a shadow grown and pushed down by the same
     100vh starts at the tray's top; the pane clips its sides and it never
     adds scroll. */
  box-shadow: 0 100vh 0 100vh var(--tray-bg); }
@media (max-width: 600px) {
  .inpeek { padding: 20px 20px 40px; }
  .inpeek .tray { margin: 36px -20px -40px; padding: 24px 20px 40px; }
}
.tray .card { margin: 0; padding: 0; border: 0; border-radius: 0; }
.tray .card + .card { margin-top: 26px; padding-top: 26px; border-top: 1px solid var(--slate-a3); }
.tray .pfoot { margin-top: 30px; }
.tray > :first-child { margin-top: 0; }
.ch { margin: 0 0 12px; color: var(--fg); font-size: var(--text-lg); font-weight: 600; }

/* Your vote. */
.opts { display: grid; gap: 8px; margin: 14px 0 12px; padding: 0; border: 0; }
.opt { display: flex; align-items: center; gap: 10px; height: 42px; padding: 0 14px; border: 1px solid var(--slate-a5); border-radius: 10px; color: var(--fg); font-size: var(--text-md); font-weight: 500; cursor: pointer; transition: border-color 120ms, background 120ms; }
.opt:hover { border-color: var(--slate-a7); }
.opt input { accent-color: var(--c); }
.opt.on { border-color: color-mix(in oklab, var(--c) 70%, transparent); background: color-mix(in oklab, var(--c) 10%, transparent); }
.reason { width: 100%; box-sizing: border-box; height: 36px; margin-bottom: 10px; padding: 0 12px; border: 1px solid var(--slate-a5); border-radius: 10px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: var(--text-base); }
/* The Vote button neutral, so purple never reads as a side. */
.prop .btn.primary { background: var(--fg); color: var(--bg); }
.prop .btn.primary:hover:not(:disabled) { background: color-mix(in oklab, var(--fg) 85%, var(--bg)); }
.cast { width: 100%; height: 40px; justify-content: center; font-size: var(--text-md); font-weight: 600; }
.note { margin: 0 0 10px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.6; }
.note a, .pfoot a, .record a { color: var(--app-11); }

/* Results. */
.choices { margin: 0 0 16px; padding: 0; list-style: none; display: grid; gap: 12px; }
.choices li { display: grid; grid-template-columns: 1fr auto; gap: 6px 10px; font-size: var(--text-nav); }
.clabel { color: var(--fg); font-weight: 500; }
.win .clabel::after { content: ' ✓'; color: var(--fg); }
.cval { color: var(--fg-2); font-family: var(--font-mono); font-size: var(--text-base); }
.pct { margin-left: 6px; color: var(--fg-muted); }
.cbar, .qbar { grid-column: 1 / -1; display: block; height: 6px; border-radius: 3px; background: var(--slate-a3); overflow: hidden; }
.cbar span, .qbar span { display: block; height: 100%; border-radius: 3px; }
.qbar span { background: var(--slate-8); }
.qbar span.met { background: var(--jade-9); }
.quorum { display: grid; gap: 6px; padding-top: 14px; border-top: 1px solid var(--slate-a3); color: var(--fg-2); font-size: var(--text-sm); }
.capnow { margin: 10px 0 0; color: var(--fg-muted); }

.pfoot { margin-top: 28px; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.6; overflow-wrap: anywhere; }
.pfoot p { margin: 0 0 6px; }
.rnote { display: block; color: var(--fg-faint); }

/* Votes tab. */
.sh { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; color: var(--fg); font-size: var(--text-lg); font-weight: 600; }
section + section > .sh { margin-top: 36px; }
.ch-cell { white-space: nowrap; }
.vc { margin-bottom: 36px; }
.bt td { padding-top: 12px; padding-bottom: 12px; vertical-align: top; }
.bt tbody tr { background: linear-gradient(to left, color-mix(in oklab, var(--c) 45%, transparent) var(--share), transparent var(--share)) top / 100% 2px no-repeat; }
.bt .who { color: var(--fg); font-weight: 500; }
.bt .why { display: block; max-width: 40ch; margin-top: 3px; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.45; white-space: normal; }
.bt .when span { display: block; white-space: nowrap; }
.bt .when .sub, .bt .counts { color: var(--fg-muted); font-size: var(--text-xs); }
.sw { display: inline-block; width: 8px; height: 8px; margin-right: 7px; border-radius: 2px; vertical-align: 0; }
.counts { display: block; color: var(--fg-muted); font-size: var(--text-xs); white-space: nowrap; }
.small { font-size: var(--text-sm); }
.muted { color: var(--fg-muted); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.ok { margin: 10px 0 0; color: var(--jade-11); font-size: var(--text-sm); }
.err { margin: 10px 0 0; color: var(--red-11); font-size: var(--text-sm); }
.wd, .demo { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.n { color: var(--fg-muted); font-weight: 400; font-size: var(--text-base); }
.tag { margin-left: 6px; padding: 1px 6px; border-radius: 5px; background: var(--amber-a3); color: var(--amber-11); font-size: var(--text-xs); }
tr.recused td { color: var(--fg-muted); }
.wtab { margin: 4px 0 12px; }
.wtab summary { color: var(--fg-muted); font-size: var(--text-sm); cursor: pointer; }
/* The discussion brings its own heading; the tab already says it. */
.panel :deep(.disc) { margin-top: 0; }
.panel :deep(.disc > h2) { display: none; }
</style>
