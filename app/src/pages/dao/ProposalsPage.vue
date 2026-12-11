<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { remote } from '../../lib/backend';
import { ARCHIVE, KINDS, RULES, arrow, ballotsOf, capWords, gov, loadGovernance, nameOf, outcomeLabel, phaseOf, tally, until, type Proposal } from '../../modules/governance/governance';
import { countOn, loadDiscussion } from '../../modules/governance/discussion';
import Icon from '../../frame/Icon.vue';
import '../../modules/registry/registry.css';

// Arrow's proposals, the page we show first (Gavin, Dec 11), so it's allowed
// a little more than the house style: a live vote is the hero with a big
// tally; one line of numbers says the DAO is alive; voters have their own tab. Upcoming and closed votes are
// compact rows, like Snapshot's (status, by whom, votes, quorum, when, and a
// small result bar). Any proposal opens in the side pane (?proposal=P-1).
const route = useRoute();
const router = useRouter();
onMounted(() => { document.title = 'Proposals · Arrow DAO'; void loadGovernance(); void loadDiscussion(); });
// A proposal opens on its Overview, whichever tab the last one was on.
const open = (id: string) => { const { tab: _t, ...rest } = route.query; return router.replace({ query: { ...rest, proposal: id } }); };

const view = computed(() => String(route.query.view ?? 'all'));
const by = (ph: string) => gov.proposals.filter((p) => phaseOf(p) === ph || (ph === 'closed' && phaseOf(p) === 'withdrawn'));
const live = computed(() => by('active'));
const groups = computed(() => {
  const all = [
    { id: 'active', label: 'Voting now', list: live.value },
    { id: 'pending', label: 'Opening soon', list: by('pending').sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)) },
    { id: 'closed', label: 'Closed', list: by('closed').sort((a, b) => Date.parse(ended(b)) - Date.parse(ended(a))) },
  ];
  return view.value === 'all' ? all : all.filter((g) => g.id === view.value);
});

const words = capWords(RULES.cap);
const comments = (p: Proposal) => { const n = countOn(p); return n ? `${n} ${n === 1 ? 'comment' : 'comments'}` : ''; };
// When a closed vote ended: its close, or the day it was withdrawn.
const ended = (p: Proposal) => p.cancelledAt ?? p.endsAt;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** The row's line, as before: what happened or when it opens, then the count. */
function line(p: Proposal) {
  const t = tally(p);
  const ph = phaseOf(p);
  if (ph === 'pending') return `Voting opens ${until(p.startsAt)}`;
  if (ph === 'active') return `Closes ${until(p.endsAt)} · ${arrow(t.total)} of ${arrow(p.quorum)} quorum · ${t.voters} ${t.voters === 1 ? 'voter' : 'voters'}`;
  if (ph === 'withdrawn') return `Withdrawn${p.cancelReason ? `: ${p.cancelReason}` : ''}`;
  const lead = t.winner ? `${p.choices[t.winner - 1]} ${arrow(t.scores[t.winner - 1])}` : '';
  return `${outcomeLabel[t.outcome]}${lead && t.outcome !== 'no quorum' ? ` · ${lead}` : ''} · ${arrow(t.total)} counted`;
}
// Votes in vote colours, never the app's purple (Gavin, Dec 11): For green,
// Against red, Abstain grey; named choices take a palette with no purple.
const PALETTE = ['var(--jade-9)', 'var(--red-9)', 'var(--slate-9)', 'var(--amber-9)', 'var(--slate-11)', 'var(--orange-9)'];
const shares = (p: Proposal) => { const t = tally(p); return t.scores.map((s, i) => ({ label: p.choices[i], score: s, share: t.total ? s / t.total : 0, colour: PALETTE[i % PALETTE.length] })); };
const statusIcon = (p: Proposal) => {
  const o = tally(p).outcome;
  if (o === 'passed' || o === 'decided') return { name: 'passed' as const, tone: 'ok' };
  if (o === 'pending') return { name: 'clock-quarter' as const, tone: 'wait' };
  if (o === 'active') return { name: 'ballot' as const, tone: 'live' };
  if (o === 'withdrawn') return { name: 'withdrawn' as const, tone: 'off' };
  if (o === 'no quorum') return { name: 'no-quorum' as const, tone: 'warn' };  // amber: a vote that didn't count, not a no
  if (o === 'rejected') return { name: 'rejected' as const, tone: 'bad' };
  return { name: 'alert' as const, tone: 'bad' };
};
const voters = (p: Proposal) => ballotsOf(p).map((b) => b.userId);

// The strip: what's open, what passed, how much ARROW has been counted, and by how many people.
const stats = computed(() => {
  const counted = gov.proposals.filter((p) => ['active', 'closed'].includes(phaseOf(p)));
  const closed = by('closed').filter((p) => phaseOf(p) === 'closed');
  const passed = closed.filter((p) => ['passed', 'decided'].includes(tally(p).outcome)).length;
  return [
    { k: 'voting now', v: String(live.value.length) },
    { k: `of ${closed.length} passed`, v: String(passed) },
    { k: 'ARROW voted', v: arrow(counted.reduce((s, p) => s + tally(p).total, 0)) },
    { k: 'voters', v: String(new Set(counted.flatMap(voters)).size) },
  ];
});
</script>

<template>
  <div class="view dao rg" data-proposals>
    <!-- Trimmed (Gavin, Dec 11: "a lot of fluff here"): the title, a sample
         badge and one line of numbers. The rules sit under the voters. -->
    <div class="view-head">
      <h1 class="view-title">Proposals <span v-if="!remote" class="sample" title="Sample proposals and voters, not real" data-sample-note>Sample</span></h1>
      <Teleport defer to="#page-action"><span class="rg"><RouterLink class="btn primary" to="/dao/proposals/new" data-new-proposal>New proposal</RouterLink></span></Teleport>
    </div>
    <p v-if="gov.phase === 'loading' || gov.phase === 'idle'" class="muted" role="status">Loading proposals…</p>
    <p v-else-if="gov.phase === 'error'" class="err">Couldn't load proposals: {{ gov.error }}</p>
    <p v-else-if="gov.unavailable" class="muted" data-governance-off>Voting here isn't switched on yet.</p>
    <template v-else>
      <p class="stats" data-stats><template v-for="(s, i) in stats" :key="s.k"><span v-if="i" class="dot" aria-hidden="true">·</span><span><b>{{ s.v }}</b> {{ s.k }}</span></template></p>

      <div class="layout">
        <div class="main">
          <section v-for="g in groups" :key="g.id" class="view-section">
            <h2>{{ g.label }} <span v-if="g.list.length" class="n">{{ g.list.length }}</span></h2>

            <!-- Voting now: each live vote is a card you can't miss. -->
            <template v-if="g.id === 'active' && g.list.length">
              <!-- Less on it (Gavin, Dec 11: "all the info I want, but too dense"):
                   the heading already says Voting now, the bar already shows the
                   split, so one line of meta, one bar, one line under it. -->
              <article v-for="p in g.list" :key="p.id" class="hero" :data-proposal="p.id" role="button" tabindex="0" @click="open(p.id)" @keydown.enter="open(p.id)">
                <div class="h-top">
                  <div class="h-head">
                    <h3 class="h-title">{{ p.title }}</h3>
                    <p class="h-meta">Closes {{ until(p.endsAt) }} · {{ nameOf(p.authorId) }} · {{ KINDS[p.kind].label }}<template v-if="comments(p)"> · <span data-comment-count>{{ comments(p) }}</span></template></p>
                  </div>
                  <button type="button" class="btn primary vote" @click.stop="open(p.id)">Vote</button>
                </div>
                <div class="tally" aria-hidden="true">
                  <span v-for="s in shares(p).filter((x) => x.share > 0)" :key="s.label" :style="{ width: `${s.share * 100}%`, background: s.colour }"></span>
                </div>
                <div class="h-foot">
                  <ul class="legend">
                    <li v-for="s in shares(p)" :key="s.label" :title="`${arrow(s.score)} ARROW`"><span class="sw" :style="{ background: s.colour }"></span>{{ s.label }} <b>{{ Math.round(s.share * 100) }}%</b></li>
                  </ul>
                  <span class="q">{{ arrow(tally(p).total) }} of {{ arrow(p.quorum) }} quorum<span v-if="tally(p).quorumMet" class="met"> ✓</span> · {{ tally(p).voters }} {{ tally(p).voters === 1 ? 'voter' : 'voters' }}</span>
                </div>
                <span class="sr-line">{{ line(p) }}</span>
              </article>
            </template>

            <!-- Opening soon and closed: a plain list, like a ledger (Gavin, Dec 11:
                 "this feels like it is archival"): no boxes, one line per
                 proposal, columns you can scan down. -->
            <div v-else-if="g.list.length" class="ledger" role="list">
              <button v-for="p in g.list" :key="p.id" type="button" class="prow" role="listitem" :data-proposal="p.id" :aria-current="route.query.proposal === p.id ? 'true' : undefined" @click="open(p.id)">
                <span class="st" :data-tone="statusIcon(p).tone"><Icon :name="statusIcon(p).name" :size="14" /></span>
                <span class="pmain">
                  <span class="ptitle">{{ p.title }}</span>
                  <span class="pby"><span class="mono">{{ p.id }}</span> · {{ nameOf(p.authorId) }} · <span class="kind" :data-kind="p.kind">{{ KINDS[p.kind].label }}</span><template v-if="comments(p)"> · <span data-comment-count>{{ comments(p) }}</span></template></span>
                </span>
                <span class="res">
                  <span class="rtop">
                    <template v-if="phaseOf(p) === 'pending'"><span class="out">Opens {{ until(p.startsAt) }}</span></template>
                    <template v-else-if="phaseOf(p) === 'withdrawn'"><span class="out">Withdrawn</span></template>
                    <template v-else>
                      <span v-if="tally(p).total" class="mini" aria-hidden="true"><span v-for="x in shares(p).filter((y) => y.share > 0)" :key="x.label" :style="{ width: `${x.share * 100}%`, background: x.colour }"></span></span>
                      <span class="out" :data-tone="statusIcon(p).tone">{{ outcomeLabel[tally(p).outcome] }}</span>
                    </template>
                  </span>
                  <span class="dim">{{ phaseOf(p) === 'pending' ? day(p.startsAt) : day(ended(p)) }}</span>
                </span>
                <span class="sr-line">{{ line(p) }}</span>
              </button>
            </div>
            <p v-else class="muted none">None.</p>
          </section>
          <section class="rules" aria-labelledby="rules-h">
            <h2 id="rules-h">Rules</h2>
            <ul>
              <li><b>{{ RULES.proposeMin.toLocaleString('en-US') }}</b> ARROW to propose</li>
              <li>Voting opens a day later and runs <b>7 days</b></li>
              <li><b>{{ arrow(RULES.quorum) }}</b> quorum</li>
              <li :title="`No account counts for more than ${words.share} of the ARROW counted, so a vote needs at least ${words.accounts} accounts.`" data-cap-chip>No account over {{ words.share }}, so at least {{ words.accounts }} accounts</li>
              <li>ARROW on Ethereum and Optimism, plus vesting</li>
            </ul>
            <p>Every closed vote is copied to a <a :href="ARCHIVE.url" target="_blank" rel="noopener" data-archive-link>public record</a>.</p>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dao { max-width: 1180px; }
.view-head { align-items: flex-start; }
.mono { font-family: var(--font-mono); }
.muted { color: var(--fg-muted); }
.err { color: var(--red-11); }
.none { margin: 0; }
.n { margin-left: 4px; color: var(--fg-muted); }

.view-title { display: flex; align-items: center; gap: 10px; }
.sample { height: 20px; padding: 0 8px; border-radius: 6px; background: var(--amber-a3); color: var(--amber-11); font-size: var(--text-sm); font-weight: 500; line-height: 20px; cursor: help; }

/* One line of numbers. */
.stats { display: flex; flex-wrap: wrap; gap: 4px 8px; margin: 6px 0 0; color: var(--fg-muted); font-size: var(--text-nav); }
.stats b { color: var(--fg); font-weight: 600; font-variant-numeric: tabular-nums; }
.stats .dot { color: var(--fg-faint); }

/* The rules, quiet, at the bottom. */
.rules { margin-top: 40px; padding: 14px 16px; border: 1px solid var(--slate-a3); border-radius: 12px; }
.rules h2 { margin: 0 0 6px; color: var(--fg-2); font-size: var(--text-base); font-weight: 600; }
.rules ul { margin: 0; padding: 0 0 0 14px; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.7; }
.rules b { color: var(--fg-2); font-weight: 600; }
.rules p { margin: 6px 0 0; color: var(--fg-muted); font-size: var(--text-sm); }
.rules a { color: var(--app-11); }

.main > .view-section:first-child { margin-top: 28px; }
.layout { max-width: 860px; }

/* The live vote. */
.hero {
  position: relative; padding: 20px 22px; border: 1px solid var(--slate-a5); border-radius: 14px;
  background: var(--slate-a2); cursor: pointer; transition: border-color 150ms;
}
.hero + .hero { margin-top: 12px; }
.hero:hover { border-color: var(--slate-a7); }
.hero:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.h-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
.h-head { min-width: 0; }
.h-title { margin: 0; color: var(--fg); font-size: 19px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; text-wrap: balance; }
.h-meta { margin: 6px 0 0; color: var(--fg-muted); font-size: var(--text-sm); }
.tally { display: flex; gap: 2px; height: 8px; margin-top: 22px; border-radius: 4px; overflow: hidden; background: var(--slate-a4); }
.tally span { height: 100%; }
.h-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; margin-top: 10px; }
.legend { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0; padding: 0; list-style: none; color: var(--fg-muted); font-size: var(--text-sm); }
.legend li { display: inline-flex; align-items: center; gap: 6px; }
.legend b { color: var(--fg); font-weight: 600; }
.sw { width: 8px; height: 8px; border-radius: 2px; }
.q { color: var(--fg-muted); font-size: var(--text-sm); }
.q .met { color: var(--jade-11); }
.vote { flex: none; height: 34px; padding: 0 20px; font-size: var(--text-md); font-weight: 600; }
/* Buttons here are neutral, so purple never reads as a side in a vote. */
.dao .btn.primary, :global(#page-action .btn.primary[data-new-proposal]) { background: var(--fg); color: var(--bg); }
.dao .btn.primary:hover, :global(#page-action .btn.primary[data-new-proposal]:hover) { background: color-mix(in oklab, var(--fg) 85%, var(--bg)); }
.sr-line { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

/* Opening soon and closed. */
/* No boxes, no rules: rows that breathe, a rounded hover. */
.dao .view-section > h2::after { display: none; }
.ledger { display: flex; flex-direction: column; gap: 1px; margin: 0 -10px; }
/* An inset hairline between rows, from the title's edge (Gavin, Dec 11,
   option A). It steps aside around a hovered or open row's highlight. */
.prow { position: relative; }
.prow + .prow::before { content: ''; position: absolute; top: -1px; left: 42px; right: 10px; height: 1px; background: var(--slate-a4); pointer-events: none; transition: opacity 120ms; }
.prow:hover::before, .prow:hover + .prow::before, .prow[aria-current='true']::before, .prow[aria-current='true'] + .prow::before { opacity: 0; }
.prow { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: center; column-gap: 14px; width: calc(100% + 0px); padding: 12px 10px; border: 0; border-radius: 10px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.prow:hover { background: var(--slate-a2); }
.prow[aria-current='true'] { background: var(--slate-a3); }
.prow:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--focus-ring); }
.st { display: grid; place-items: center; align-self: start; padding-top: 2px; color: var(--fg-muted); }
.st[data-tone='ok'] { color: var(--jade-11); }
.st[data-tone='bad'] { color: var(--red-11); }
.st[data-tone='warn'] { color: var(--amber-11); }
.pmain { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ptitle { color: var(--fg); font-weight: 500; font-size: var(--text-md); line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pby { color: var(--fg-muted); font-size: var(--text-sm); }
.res { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.rtop { display: flex; align-items: center; gap: 10px; }
.out { color: var(--fg-2); font-size: var(--text-sm); font-weight: 500; }
.out[data-tone='ok'] { color: var(--jade-11); }
.out[data-tone='bad'] { color: var(--red-11); }
.out[data-tone='warn'] { color: var(--amber-11); }
.dim { color: var(--fg-muted); font-size: var(--text-sm); }
.mini { display: flex; gap: 1px; width: 48px; height: 4px; border-radius: 2px; overflow: hidden; background: var(--slate-a4); }

@media (max-width: 640px) {
  .view-head { flex-direction: column; }
}
</style>
