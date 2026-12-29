<script setup lang="ts">
import { computed } from 'vue';
import Icon from '../../frame/Icon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import FrameCard from '../../frame/FrameCard.vue';
import { zoneLabel, zonePath, type Project } from '../../frame/nav';
import { shortDate } from '../../data/quiver';
import { ago } from '../../data/changelog';
import ChangeThumb from './ChangeThumb.vue';
import ClaimButton from './ClaimButton.vue';
import { projectDash, toArrow, arrowShort, rateNote } from './dash';

// One project you follow, on the Overview (Gavin, Dec 14: "a pane section that
// had a summary of the information about a certain project they're involved
// with"), washed in the project's colour so it stands apart: what it shipped,
// work you could pick up in it, and who's waiting for a reply. Its whole
// dashboard is one click away.
const props = defineProps<{ project: Project }>();
const p = computed(() => props.project);
const d = computed(() => projectDash(p.value.id));
const work = computed(() => (d.value.tasks.length ? d.value.tasks.map((x) => x.t) : d.value.bounties).slice(0, 3));
// What kind of project it is, then only what there is to say: no zeros (Gavin, Dec 29).
const summary = computed(() => {
  const x = d.value, say = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
  const now = [...say(x.open.length, 'open thread', 'open threads'), ...say(x.unanswered.length, 'waiting for a reply', 'waiting for a reply'), ...say(x.prsOpen.length, 'open pull request', 'open pull requests')];
  return [p.value.kind, ...(now.length ? now : ['nothing waiting'])].join(' · ');
});
</script>

<template>
  <div class="pane ppane" :style="{ '--a9': `var(--${p.accent}-9)`, '--a11': `var(--${p.accent}-11)` }" :data-my-project="p.id" :aria-labelledby="`mp-${p.id}`">
    <header class="ph">
      <div class="pt">
        <span class="pglass" :data-light="p.accent === 'amber' || undefined"><AppIcon :app="p.id" :icon="p.icon" active :size="22" /></span>
        <div>
          <h2 :id="`mp-${p.id}`">{{ d.name }}</h2>
          <p>{{ summary }}</p>
        </div>
      </div>
      <RouterLink class="pl" :to="{ path: '/', query: { project: p.id } }" :data-my-project-open="p.id">{{ d.name }}'s dashboard <Icon name="chevron-right" :size="13" /></RouterLink>
    </header>
    <div class="trio">
      <FrameCard title="What's new" :desc="d.log[0] ? `Updated ${ago(d.log[0].date)}` : 'No changelog yet'" :head-to="{ path: '/', query: { s: 'changelog', p: p.id } }" more="All" pad="6px">
        <template #badge><span v-if="d.stale" class="stale">Behind</span></template>
        <component :is="e.to ? 'RouterLink' : 'a'" v-for="e in d.log.slice(0, 3)" :key="e.date + e.title" class="lrow" :to="e.to" :href="e.to ? undefined : e.href" :target="e.to ? undefined : '_blank'" rel="noopener">
          <ChangeThumb :src="e.thumb" :app="p.id" :icon="p.icon" :accent="p.accent" small />
          <span class="lt2"><b>{{ e.title }}</b><span>{{ shortDate(e.date) }} · {{ ago(e.date) }}</span></span>
        </component>
        <p v-if="!d.log.length" class="empty">Nothing in {{ d.name }}'s changelog yet.</p>
      </FrameCard>
      <FrameCard :title="d.tasks.length ? 'Work for you' : 'Open bounties'" :desc="d.tasks.length ? 'Matches what you can do' : 'Funded, anyone can claim'" :head-to="{ path: '/', query: { s: d.tasks.length ? 'tasks' : 'bounties' } }" more="All" pad="6px">
        <RouterLink v-for="t in work" :key="t.id" class="trow" :to="{ query: { ...$route.query, task: t.id } }">
          <span class="lt2"><b>{{ t.title }}</b><span>{{ t.id }}<template v-if="t.claimable"> · claimable</template></span></span>
          <span v-if="t.priceUsd" class="price" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd)) }} <small>ARROW</small></span>
        </RouterLink>
        <p v-if="!work.length" class="empty">Nothing to pick up in {{ d.name }} right now.</p>
      </FrameCard>
      <FrameCard title="Waiting for a reply" :desc="`${d.unanswered.length} ${d.unanswered.length === 1 ? 'thread' : 'threads'} with no reply`" :head-to="{ path: '/', query: { s: 'inbox', lane: 'comments' } }" more="All" pad="6px">
        <RouterLink v-for="t in d.unanswered.slice(0, 3)" :key="t.id" class="trow" :to="{ query: { ...$route.query, thread: t.id } }">
          <span class="lt2"><b>{{ t.title }}</b><span>{{ zoneLabel(t.zone) }}</span><ClaimButton compact kind="thread" :ref-id="t.id" class="pclaim" /></span>
        </RouterLink>
        <p v-if="!d.unanswered.length" class="empty">Every thread in {{ d.name }} has a reply.</p>
      </FrameCard>
    </div>
  </div>
</template>

<style scoped src="./panes.css"></style>
<style scoped>
/* The project's colour, so each followed project reads as its own place. */
.ppane.pane, .ppane.pane:nth-child(even) {
  --pane: color-mix(in oklab, var(--slot-bg) 92%, var(--a9));
  background: linear-gradient(180deg, color-mix(in oklab, var(--slot-bg) 84%, var(--a9)), color-mix(in oklab, var(--slot-bg) 93%, var(--a9)) 75%);
}
.pt { display: flex; align-items: center; gap: 16px; min-width: 0; }
.pt h2 { line-height: 1.1; }
.pt p { margin-top: 4px; }
.pglass {
  display: grid; place-items: center; width: 50px; height: 50px; flex: none; border-radius: 14px; color: #fff;
  background: linear-gradient(165deg, color-mix(in oklab, var(--a9) 82%, white), var(--a9) 50%, color-mix(in oklab, var(--a9) 78%, black));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--a9) 55%, black), inset 0 2px 0 -1px rgba(255, 255, 255, 0.5);
}
.pglass[data-light] { color: rgba(48, 30, 0, 0.88); }
.ppane .ph { align-items: center; }
.trio { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
.lrow, .trow { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 10px; color: inherit; text-decoration: none; }
.lrow { padding: 4px; }
.lrow + .lrow, .trow + .trow { border-top: 1px solid var(--slate-a3); border-radius: 0 0 10px 10px; }
.lrow:hover, .trow:hover { background: var(--slate-a2); }
.lrow > :first-child { width: 84px; flex: none; }
.lt2 { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
.lt2 b { color: var(--fg); font-size: var(--text-base); font-weight: 500; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lt2 span { color: var(--fg-muted); font-size: var(--text-sm); }
.price { flex: none; color: var(--fg); font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.price small { color: var(--fg-muted); font-size: 10px; font-weight: 600; }
.stale { padding: 1px 6px; border-radius: 6px; background: color-mix(in oklab, var(--amber-9) 15%, transparent); color: var(--amber-11); font-size: var(--text-xs); font-weight: 500; }
.pclaim { align-self: flex-start; margin-top: 3px; height: 22px; }
.empty { margin: 0; padding: 10px; color: var(--fg-muted); font-size: var(--text-sm); }
@media (max-width: 1100px) { .trio { grid-template-columns: minmax(0, 1fr); } }
</style>
