<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { capLevel, counted } from './cap';
import { arrow, ballotsOf, gov, paysWhom, weightOf, type Proposal } from './governance';

// The count over time, like Snapshot's votes chart (Gavin, Dec 11): a step
// line per choice from the moment voting opened, with the quorum dashed
// across. Each step re-runs the count with the votes in so far, cap included,
// so the lines end where Results says.
const props = defineProps<{ p: Proposal }>();
const COLOUR: Record<string, string> = { For: 'var(--jade-9)', Against: 'var(--red-9)', Abstain: 'var(--slate-9)' };
const PALETTE = ['var(--amber-9)', 'var(--slate-11)', 'var(--orange-9)', 'var(--jade-9)'];
const colour = (c: string, i: number) => COLOUR[c] ?? PALETTE[i % PALETTE.length];

const el = ref<HTMLElement>();
const w = ref(560);
let ro: ResizeObserver | undefined;
onMounted(() => { ro = new ResizeObserver(([e]) => { w.value = Math.max(240, e.contentRect.width); }); if (el.value) ro.observe(el.value); });
onBeforeUnmount(() => ro?.disconnect());
const H = 180;
const PAD = { l: 4, r: 10, t: 12, b: 26 };

const t0 = computed(() => Date.parse(props.p.startsAt));
const t1 = computed(() => Math.max(t0.value + 3600e3, Math.min(gov.now, Date.parse(props.p.endsAt))));
// The running count after each vote.
const steps = computed(() => {
  const votes = ballotsOf(props.p)
    .filter((b) => !paysWhom(props.p, b.userId) && b.choice >= 1 && b.choice <= props.p.choices.length)
    .map((b) => ({ at: Date.parse(b.votedAt), choice: b.choice, weight: weightOf(props.p, b.userId) }))
    .sort((a, b) => a.at - b.at);
  const out: { at: number; scores: number[] }[] = [{ at: t0.value, scores: props.p.choices.map(() => 0) }];
  votes.forEach((_, i) => {
    const so = votes.slice(0, i + 1);
    const capAt = props.p.cap == null ? null : capLevel(so.map((v) => v.weight), props.p.cap);
    const scores = props.p.choices.map(() => 0);
    for (const v of so) scores[v.choice - 1] += counted(v.weight, capAt);
    out.push({ at: Math.max(t0.value, votes[i].at), scores });
  });
  return out;
});
const final = computed(() => steps.value.at(-1)!.scores);
const top = computed(() => Math.max(props.p.quorum * 1.25, ...final.value.map((s) => s * 1.12), 1));
const x = (t: number) => PAD.l + ((t - t0.value) / (t1.value - t0.value)) * (w.value - PAD.l - PAD.r);
const y = (v: number) => PAD.t + (1 - v / top.value) * (H - PAD.t - PAD.b);
const paths = computed(() => props.p.choices.map((c, i) => {
  let d = `M${x(t0.value)},${y(0)}`;
  let prev = 0;
  for (const s of steps.value.slice(1)) {
    const v = s.scores[i];
    if (v === prev) continue;
    d += ` H${x(s.at)} V${y(v)}`;
    prev = v;
  }
  d += ` H${x(t1.value)}`;
  return { c, d, colour: colour(c, i), end: y(prev), value: prev };
}));
// A tick per day, thinned to fit.
const ticks = computed(() => {
  const day = 86400e3;
  const start = new Date(t0.value); start.setHours(0, 0, 0, 0);
  const all: number[] = [];
  for (let t = start.getTime() + day; t < t1.value; t += day) all.push(t);
  const every = Math.ceil(all.length / Math.max(1, Math.floor(w.value / 90)));
  return all.filter((_, i) => i % every === 0).map((t) => ({ x: x(t), label: new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }));
});
</script>

<template>
  <figure ref="el" class="vc" data-vote-chart>
    <figcaption class="lg">
      <span v-for="l in paths" :key="l.c"><i :style="{ background: l.colour }"></i>{{ l.c }} <b>{{ arrow(l.value) }}</b></span>
    </figcaption>
    <svg :width="w" :height="H" :viewBox="`0 0 ${w} ${H}`" role="img" :aria-label="`The count over time: ${paths.map((l) => `${l.c} ${arrow(l.value)}`).join(', ')}; quorum ${arrow(p.quorum)}`">
      <line :x1="PAD.l" :x2="w - PAD.r" :y1="y(0)" :y2="y(0)" class="base" />
      <line :x1="PAD.l" :x2="w - PAD.r" :y1="y(p.quorum)" :y2="y(p.quorum)" class="quorum" />
      <text :x="PAD.l" :y="y(p.quorum) - 6" class="qlabel">Quorum {{ arrow(p.quorum) }}</text>
      <path v-for="l in [...paths].reverse()" :key="l.c" :d="l.d" :stroke="l.colour" class="line" />
      <circle v-for="l in paths" :key="`${l.c}-end`" :cx="x(t1)" :cy="l.end" r="3" :fill="l.colour" />
      <text v-for="t in ticks" :key="t.label" :x="t.x" :y="H - 6" class="tick">{{ t.label }}</text>
    </svg>
  </figure>
</template>

<style scoped>
.vc { margin: 0; }
.lg { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-bottom: 10px; color: var(--fg-muted); font-size: var(--text-sm); }
.lg span { display: inline-flex; align-items: center; gap: 6px; }
.lg i { width: 7px; height: 7px; border-radius: 50%; }
.lg b { color: var(--fg); font-weight: 600; }
svg { display: block; overflow: visible; }
.base { stroke: var(--slate-a5); stroke-width: 1; }
.quorum { stroke: var(--slate-a8, var(--slate-a6)); stroke-width: 1; stroke-dasharray: 5 5; }
.qlabel { fill: var(--fg-faint); font-size: 10px; }
.line { fill: none; stroke-width: 1.75; stroke-linejoin: round; }
.tick { fill: var(--fg-faint); font-size: 10px; text-anchor: middle; }
</style>
