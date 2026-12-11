<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { remote } from '../../lib/backend';
import { arrow, ballotsOf, gov, loadGovernance, me, nameOf, paysWhom, phaseOf, weightOf, type Proposal } from '../../modules/governance/governance';
import '../../modules/registry/registry.css';

// Who votes: the Leaderboard tab beside Proposals (Gavin, Dec 11). Ranked by turnout
// by default: the share of the votes someone could cast that they did, so
// showing up counts more than holding. "Weight" ranks by the ARROW they've
// voted with instead. Like Snapshot's leaderboard it also counts proposals
// made and votes cast. A vote you could cast: one that has opened, wasn't
// withdrawn, where you held ARROW at its blocks and it doesn't pay you.
onMounted(() => { document.title = 'Leaderboard · Arrow DAO'; void loadGovernance(); });
type Rank = 'turnout' | 'weight';
const rank = ref<Rank>('turnout');

const counted = computed(() => gov.proposals.filter((p) => ['active', 'closed'].includes(phaseOf(p))));
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

interface Row { id: string; name: string; could: number; cast: number; proposed: number; weight: number; last: string | null; turnout: number }
const rows = computed<Row[]>(() => {
  const ids = new Set<string>();
  for (const w of gov.weights) if (w.userId) ids.add(w.userId);
  for (const b of gov.ballots) ids.add(b.userId);
  for (const p of gov.proposals) if (p.authorId) ids.add(p.authorId);
  return [...ids].map((id) => {
    const could = counted.value.filter((p) => weightOf(p, id) > 0 && !paysWhom(p, id));
    const mine = counted.value.flatMap((p) => ballotsOf(p).filter((b) => b.userId === id).map((b) => ({ p, b })));
    const n = Math.max(could.length, mine.length);
    return {
      id, name: nameOf(id), could: n, cast: mine.length,
      proposed: gov.proposals.filter((p) => p.authorId === id).length,
      weight: mine.reduce((s, x) => s + weightOf(x.p, id), 0),
      last: mine.map((x) => x.b.votedAt).sort().at(-1) ?? null,
      turnout: n ? mine.length / n : 0,
    };
  }).filter((r) => r.could > 0 || r.proposed > 0);
});
const ranked = computed(() => [...rows.value].sort((a, b) =>
  rank.value === 'turnout' ? b.turnout - a.turnout || b.cast - a.cast || b.weight - a.weight : b.weight - a.weight || b.turnout - a.turnout,
));
const others = computed(() => ranked.value.filter((r) => r.id !== me()));
const you = computed(() => ranked.value.find((r) => r.id === me()));
const place = (r: Row) => ranked.value.indexOf(r) + 1;
// The open vote you haven't cast yet, for the nudge on your row.
const nudge = computed<Proposal | undefined>(() => gov.proposals.find((p) => phaseOf(p) === 'active' && !ballotsOf(p).some((b) => b.userId === me())));
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const hue = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const maxWeight = computed(() => Math.max(1, ...rows.value.map((r) => r.weight)));
const fill = (r: Row) => (rank.value === 'turnout' ? r.turnout : r.weight / maxWeight.value);
</script>

<template>
  <div class="view voters rg" data-leaderboard>
    <div class="view-head">
      <h1 class="view-title">Leaderboard <span v-if="!remote" class="sample" title="Sample voters, not real">Sample</span></h1>
    </div>
    <div class="bar">
      <p class="lede">{{ rank === 'turnout' ? 'Ranked by turnout: the votes someone cast out of those they could, so showing up counts more than holding.' : 'Ranked by the ARROW each voter has voted with, before the one-third cap.' }}</p>
      <div class="seg" role="radiogroup" aria-label="Rank voters by">
        <button v-for="r in (['turnout', 'weight'] as Rank[])" :key="r" type="button" role="radio" :aria-checked="rank === r" @click="rank = r">{{ r === 'turnout' ? 'Turnout' : 'Weight' }}</button>
      </div>
    </div>

    <p v-if="gov.phase !== 'ready'" class="muted" role="status">Loading voters…</p>
    <table v-else class="lb" data-voter-board>
      <thead>
        <tr><th class="rk">#</th><th>Voter</th><th class="meter-h">{{ rank === 'turnout' ? 'Turnout' : 'ARROW voted' }}</th><th class="num">Votes</th><th class="num hide-sm">Proposed</th><th class="num hide-sm">{{ rank === 'turnout' ? 'ARROW voted' : 'Turnout' }}</th><th class="hide-sm">Last voted</th></tr>
      </thead>
      <tbody>
        <tr v-for="r in others" :key="r.id" :data-voter="r.id">
          <td class="rk mono">{{ place(r) }}</td>
          <td><span class="who"><span class="av" :style="{ '--h': hue(r.id) }" aria-hidden="true">{{ initials(r.name) }}</span>{{ r.name }}</span></td>
          <td><span class="mcell"><span class="meter" aria-hidden="true"><span :style="{ width: `${fill(r) * 100}%` }"></span></span><b class="mono">{{ rank === 'turnout' ? `${Math.round(r.turnout * 100)}%` : arrow(r.weight) }}</b></span></td>
          <td class="num mono">{{ r.cast }} <span class="of">of {{ r.could }}</span></td>
          <td class="num mono hide-sm">{{ r.proposed || '–' }}</td>
          <td class="num mono hide-sm dim">{{ rank === 'turnout' ? (r.weight ? arrow(r.weight) : '–') : `${Math.round(r.turnout * 100)}%` }}</td>
          <td class="hide-sm dim">{{ r.last ? day(r.last) : '–' }}</td>
        </tr>
      </tbody>
      <tbody class="you-b">
        <tr class="you" data-voter-you>
          <td class="rk mono">{{ you?.cast ? place(you) : '–' }}</td>
          <td><span class="who"><span class="av you-av" aria-hidden="true">Y</span>You</span></td>
          <td colspan="5">
            <span class="you-line">
              <span class="dim">{{ you?.could ? `${you.cast} of ${you.could} votes` : 'No votes yet' }}</span>
              <RouterLink v-if="nudge" class="btn sm" :to="{ path: '/dao/proposals', query: { proposal: nudge.id } }">Vote on {{ nudge.id }}</RouterLink>
            </span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.voters { max-width: 960px; }
.view-title { display: flex; align-items: center; gap: 10px; }
.sample { height: 20px; padding: 0 8px; border-radius: 6px; background: var(--amber-a3); color: var(--amber-11); font-size: var(--text-sm); font-weight: 500; line-height: 20px; cursor: help; }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin: 6px 0 24px; }
.lede { margin: 0; color: var(--fg-muted); font-size: var(--text-nav); }
.seg { display: inline-flex; flex: none; padding: 2px; border-radius: 8px; background: var(--slate-a3); }
.seg button { height: 26px; padding: 0 12px; border: 0; border-radius: 6px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); cursor: pointer; }
.seg button[aria-checked='true'] { background: var(--slate-a5); color: var(--fg); }
.muted { color: var(--fg-muted); }
.mono { font-family: var(--font-mono); }

.lb { width: 100%; border-collapse: collapse; font-size: var(--text-nav); }
.lb th { padding: 0 12px 10px; border-bottom: 1px solid var(--slate-a4); color: var(--fg-faint); font-size: var(--text-sm); font-weight: 500; text-align: left; white-space: nowrap; }
.lb td { padding: 12px; border-bottom: 1px solid var(--slate-a3); color: var(--fg-2); vertical-align: middle; }
.lb .num { text-align: right; }
.rk { width: 28px; padding-left: 4px !important; color: var(--fg-faint) !important; font-size: var(--text-sm); }
.who { display: inline-flex; align-items: center; gap: 10px; color: var(--fg); font-weight: 500; white-space: nowrap; }
.av { display: grid; place-items: center; flex: none; width: 26px; height: 26px; border-radius: 50%; background: hsl(var(--h) 45% 32%); color: hsl(var(--h) 70% 88%); font-size: 10px; font-weight: 600; }
.you-av { background: var(--slate-a6); color: var(--fg); }
.meter-h { width: 30%; }
.mcell { display: flex; align-items: center; gap: 12px; }
.meter { flex: 1; max-width: 160px; height: 5px; border-radius: 3px; background: var(--slate-a4); overflow: hidden; }
.meter span { display: block; height: 100%; border-radius: 3px; background: var(--slate-11); }
.mcell b { min-width: 44px; color: var(--fg); font-weight: 500; font-size: var(--text-base); }
.of, .dim { color: var(--fg-muted); }
.you td { background: var(--slate-a2); border-bottom: 0; }
.you td:first-child { border-radius: 10px 0 0 10px; }
.you td:last-child { border-radius: 0 10px 10px 0; }
.you-b::before { content: ''; display: block; height: 10px; }
.you-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
@media (max-width: 640px) {
  .bar { flex-direction: column; align-items: flex-start; }
  .hide-sm { display: none; }
}
</style>
