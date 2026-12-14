<script setup lang="ts">
// One project's dashboard (Gavin, Dec 11): open it from the sidebar's
// Projects group (#/?project=quiver) and the dashboard turns that project's
// colour and shows only that project: what's waiting, what it shipped, the
// work you could pick up in it, and its calls and conversations. The frame
// takes the colour too (App.vue). The Overview is a little of everything.
import { computed } from 'vue';
import Icon from '../../frame/Icon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import FrameCard from '../../frame/FrameCard.vue';
import { Tag } from '../../frame/kit';
import { homePath, zoneLabel, zonePath, type Project } from '../../frame/nav';
import { shortDate } from '../../data/quiver';
import { ago, longDate } from '../../data/changelog';
import { until } from '../governance/governance';
import ChangeThumb from './ChangeThumb.vue';
import { projectDash, whyOf, toArrow, arrowShort, usd, rateNote } from './dash';
import { usePrices } from '../../lib/prices';

const props = defineProps<{ project: Project }>();
usePrices();

const d = computed(() => projectDash(props.project.id));
const p = computed(() => props.project);
const ink = computed(() => (p.value.accent === 'amber' ? 'rgba(48, 30, 0, 0.88)' : 'rgba(255, 255, 255, 0.96)'));
const theme = computed(() => ({ '--a9': `var(--${p.value.accent}-9)`, '--a11': `var(--${p.value.accent}-11)`, '--ink': ink.value }));

const summary = computed(() => {
  const x = d.value;
  const bits = [
    `${x.open.length} open ${x.open.length === 1 ? 'thread' : 'threads'}`,
    `${x.unanswered.length} with no reply yet`,
    `${x.prsOpen.length} open pull ${x.prsOpen.length === 1 ? 'request' : 'requests'}`,
  ];
  return `${bits.join(', ')}.${x.log[0] ? ` Last changelog entry ${ago(x.log[0].date)}.` : ''}`;
});
const stats = computed(() => {
  const x = d.value;
  return [
    { id: 'tasks', icon: 'wrench' as const, n: String(x.tasks.length), label: 'Tasks for you', sub: 'Match what you can do' },
    { id: 'open', icon: 'comment' as const, n: String(x.open.length), label: 'Open threads', sub: `${x.unanswered.length} with no reply yet` },
    { id: 'prs', icon: 'github' as const, n: String(x.prsOpen.length), label: 'Open pull requests', sub: 'Waiting for review or merge' },
    x.bounties.length
      ? { id: 'bounties', icon: 'coin' as const, n: arrowShort(toArrow(x.bounties.reduce((s, t) => s + (t.priceUsd ?? 0), 0))), unit: 'ARROW', label: 'In open bounties', sub: `${x.bounties.length} claimable` }
      : { id: 'log', icon: 'log' as const, n: String(x.log.length), label: 'Changelog entries', sub: x.log[0] ? `Last ${ago(x.log[0].date)}` : 'None yet' },
  ];
});
</script>

<template>
  <div class="proj" :style="theme" :data-project-dash="p.id">
    <div class="pane top">
      <header class="head">
        <span class="glass"><AppIcon :app="p.id" :icon="p.icon" :size="30" /></span>
        <div class="hi">
          <span class="kicker">{{ p.kind }}</span>
          <h1 class="title" data-project-title>{{ d.name }}</h1>
          <p class="sum">{{ summary }}</p>
        </div>
        <RouterLink class="btn primary open" :to="homePath(p)" data-open-project>Open {{ d.name }} <Icon name="chevron-right" :size="13" /></RouterLink>
      </header>
      <section class="stats" aria-label="At a glance">
        <FrameCard v-for="s in stats" :key="s.id" :title="s.label" :desc="s.sub" :data-stat="s.id">
          <template #icon><span class="sicon"><Icon :name="s.icon" :size="15" /></span></template>
          <b class="fn" :title="'unit' in s ? rateNote : undefined">{{ s.n }}<small v-if="'unit' in s" class="unit">{{ s.unit }}</small></b>
        </FrameCard>
      </section>
    </div>

    <div class="pane" aria-labelledby="new-h">
      <header class="ph"><div><h2 id="new-h">What's new in {{ d.name }}</h2><p>Its changelog, and the pull requests and decisions behind it.</p></div></header>
      <div class="duo">
        <FrameCard title="Changelog" :head-to="{ path: '/', query: { s: 'changelog', p: p.id } }" more="Open" pad="6px" :desc="d.log[0] ? `Updated ${ago(d.log[0].date)}` : 'No entries yet'">
          <template #badge><span v-if="d.stale" class="stale">Behind</span></template>
          <component :is="e.to ? 'RouterLink' : 'a'" v-for="e in d.log.slice(0, 5)" :key="e.date + e.title" class="lrow" :to="e.to" :href="e.to ? undefined : e.href" :target="e.to ? undefined : '_blank'" rel="noopener">
            <ChangeThumb :src="e.thumb" :app="p.id" :icon="p.icon" :accent="p.accent" small />
            <span class="lt2"><b>{{ e.title }}</b><span :title="longDate(e.date)">{{ shortDate(e.date) }} · {{ ago(e.date) }}</span></span>
          </component>
          <p v-if="!d.log.length" class="empty">Nothing in {{ d.name }}'s changelog yet.</p>
        </FrameCard>
        <FrameCard title="Activity" desc="Pull requests and decisions" :head-to="{ path: '/', query: { s: 'changes' } }" more="All projects" pad="6px">
          <component :is="c.to ? 'RouterLink' : 'a'" v-for="c in d.activity.slice(0, 8)" :key="c.key" class="arow" :to="c.to" :href="c.href" :target="c.href ? '_blank' : undefined" rel="noopener">
            <span class="atext">{{ c.text }}</span>
            <span class="awhen">{{ c.where }} · {{ shortDate(c.at) }}</span>
          </component>
          <p v-if="!d.activity.length" class="empty">No pull requests or decisions yet.</p>
        </FrameCard>
      </div>
    </div>

    <div class="pane" aria-labelledby="work-h">
      <header class="ph"><div><h2 id="work-h">Your work in {{ d.name }}</h2><p>Tasks that fit what you can do, open bounties, and questions nobody has answered.</p></div></header>
      <div class="duo">
        <FrameCard :title="d.bounties.length && !d.tasks.length ? 'Open bounties' : 'Tasks for you'" :head-to="{ path: '/', query: { s: d.tasks.length ? 'tasks' : 'bounties' } }" more="All" pad="6px">
          <RouterLink v-for="{ t, zone } in d.tasks.slice(0, 5)" :key="t.id" class="trow" :to="{ query: { ...$route.query, task: t.id } }">
            <span class="lt2"><b>{{ t.title }}</b><span>{{ t.id }} · {{ zoneLabel(zone) }}<template v-if="whyOf(zone).length"> · {{ whyOf(zone).join(', ') }}</template></span></span>
            <span v-if="t.priceUsd" class="price" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd)) }} <small class="unit">ARROW</small></span>
          </RouterLink>
          <template v-if="!d.tasks.length">
            <RouterLink v-for="t in d.bounties.slice(0, 5)" :key="t.id" class="trow" :to="{ query: { ...$route.query, task: t.id } }">
              <span class="lt2"><b>{{ t.title }}</b><span>{{ t.id }} · claimable · ≈ {{ usd(t.priceUsd!) }}</span></span>
              <span class="price" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd!)) }} <small class="unit">ARROW</small></span>
            </RouterLink>
            <p v-if="!d.bounties.length" class="empty">No tasks in {{ d.name }} match your skills yet. <RouterLink :to="{ path: '/join', query: { step: 'skills' } }">Add skills</RouterLink></p>
          </template>
        </FrameCard>
        <FrameCard title="No reply yet" :desc="`${d.unanswered.length} ${d.unanswered.length === 1 ? 'thread' : 'threads'} waiting for someone`" :head-to="{ path: '/', query: { s: 'inbox', lane: 'comments' } }" more="Support" pad="6px">
          <RouterLink v-for="t in d.unanswered.slice(0, 5)" :key="t.id" class="trow" :to="{ path: zonePath(t.zone), query: { thread: t.id } }">
            <span class="lt2"><b>{{ t.title }}</b><span>{{ zoneLabel(t.zone) }}</span></span>
          </RouterLink>
          <p v-if="!d.unanswered.length" class="empty">Every thread in {{ d.name }} has a reply.</p>
        </FrameCard>
      </div>
      <FrameCard v-if="d.votes.length" title="Votes" desc="Voting now and opening soon" :head-to="{ path: '/', query: { s: 'votes' } }" more="All" pad="6px">
        <RouterLink v-for="v in d.votes" :key="v.p.id" class="trow" :to="{ path: '/dao/proposals', query: { proposal: v.p.id } }">
          <span class="lt2"><b>{{ v.p.title }}</b><span>{{ v.phase === 'active' ? `Closes ${until(v.p.endsAt)}` : `Opens ${until(v.p.startsAt)}` }}</span></span>
          <span class="state">{{ v.voted ? 'You voted' : v.phase === 'active' ? 'Not voted yet' : 'Opening soon' }}</span>
        </RouterLink>
      </FrameCard>
    </div>

    <div class="pane" aria-labelledby="talk-h">
      <header class="ph"><div><h2 id="talk-h">Calls and conversations</h2><p>What was agreed at {{ d.name }}'s calls, what's been decided, and who's asking about it.</p></div></header>
      <div class="trio">
        <FrameCard title="Last call" :desc="d.meetings[0] ? `${d.meetings[0].title} · ${shortDate(d.meetings[0].date)}` : 'No calls yet'" :head-to="{ path: '/', query: { s: 'meetings' } }" more="All" pad="12px 16px">
          <ul v-if="d.meetings[0]" class="items"><li v-for="i in d.meetings[0].items.filter((x) => x.kind === 'agreement' || x.kind === 'update').slice(0, 4)" :key="i.id">{{ i.text }}</li></ul>
          <p v-else class="empty">No call notes for {{ d.name }} yet.</p>
        </FrameCard>
        <FrameCard title="Decided" desc="Threads settled most recently" pad="6px">
          <RouterLink v-for="t in d.decided.slice(0, 4)" :key="t.id" class="trow" :to="{ path: zonePath(t.zone), query: { thread: t.id } }">
            <span class="lt2"><b>{{ t.title }}</b><span>{{ zoneLabel(t.zone) }} · {{ shortDate(t.activeAt) }}</span></span>
          </RouterLink>
          <p v-if="!d.decided.length" class="empty">Nothing decided yet.</p>
        </FrameCard>
        <FrameCard :title="`Asking about ${d.name}`" desc="DMs, Discord and social" :head-to="{ path: '/', query: { s: 'inbox' } }" more="Support" pad="6px">
          <template #badge><Tag>Sample</Tag></template>
          <a v-for="m in d.support.slice(0, 4)" :key="m.id" class="trow" :href="m.url" target="_blank" rel="noopener">
            <span class="lt2"><b>{{ m.text }}</b><span>{{ m.who }} · {{ m.source }}</span></span>
          </a>
          <p v-if="!d.support.length" class="empty">Nobody is asking about {{ d.name }} right now.</p>
        </FrameCard>
      </div>
    </div>
  </div>
</template>

<style scoped src="./panes.css"></style>
<style scoped>
/* The project's colour: a wash over every pane, stronger at the top. */
.proj .pane { background: color-mix(in oklab, var(--slot-bg) 95%, var(--a9)); --pane: color-mix(in oklab, var(--slot-bg) 95%, var(--a9)); }
.proj .pane:nth-child(even) { background: color-mix(in oklab, var(--slot-bg) 91%, var(--a9)); --pane: color-mix(in oklab, var(--slot-bg) 91%, var(--a9)); }
.proj .pane.top { background: linear-gradient(180deg, color-mix(in oklab, var(--slot-bg) 80%, var(--a9)), color-mix(in oklab, var(--slot-bg) 95%, var(--a9)) 85%); }

.head { display: flex; align-items: center; gap: 18px; }
.glass {
  display: grid; place-items: center; width: 64px; height: 64px; flex: none; border-radius: 27%; color: var(--ink);
  background:
    radial-gradient(120% 70% at 50% 0%, rgba(255, 255, 255, 0.38), rgba(255, 255, 255, 0) 60%),
    linear-gradient(165deg, color-mix(in oklab, var(--a9) 82%, white), var(--a9) 50%, color-mix(in oklab, var(--a9) 78%, black));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--a9) 55%, black), inset 0 2px 0 -1px rgba(255, 255, 255, 0.5), 0 1px 2px rgba(0, 0, 0, 0.25);
}
.hi { flex: 1; min-width: 0; }
.kicker { color: var(--a11); font-size: var(--text-sm); font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.title { margin: 2px 0 0; color: var(--fg); font-size: 34px; font-weight: var(--weight-title); letter-spacing: -0.02em; line-height: 1.1; }
.sum { margin: 6px 0 0; color: var(--fg-2); font-size: var(--text-read); }
.btn.primary { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 32px; padding: 0 14px; border-radius: 8px; background: var(--indigo-9); color: #fff; font-size: var(--text-base); font-weight: 500; text-decoration: none; white-space: nowrap; }
.btn.primary:hover { background: var(--indigo-10); }
.btn.primary.sm { height: 28px; padding: 0 11px; font-size: var(--text-sm); }
.open { flex: none; display: inline-flex; align-items: center; gap: 4px; }

.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.sicon { display: grid; place-items: center; width: 30px; height: 30px; flex: none; border-radius: 9px; background: color-mix(in oklab, var(--a9) 20%, transparent); color: var(--a11); }
.fn { color: var(--fg); font-size: 30px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; line-height: 1.1; }
.unit { margin-left: 4px; color: var(--fg-muted); font-size: 0.5em; font-weight: 600; letter-spacing: 0.02em; }

.duo { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
.trio { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }

.lrow, .trow, .arow { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 10px; color: inherit; text-decoration: none; }
.lrow { padding: 4px; }
.lrow + .lrow, .trow + .trow, .arow + .arow { border-top: 1px solid var(--slate-a3); border-radius: 0 0 10px 10px; }
.lrow:hover, .trow:hover, .arow:hover { background: var(--slate-a2); }
.lrow > :first-child { width: 96px; flex: none; }
.lt2 { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
.lt2 b { color: var(--fg); font-size: var(--text-base); font-weight: 500; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lt2 span { color: var(--fg-muted); font-size: var(--text-sm); }
.atext { flex: 1; min-width: 0; overflow: hidden; color: var(--fg); font-size: var(--text-base); text-overflow: ellipsis; white-space: nowrap; }
.awhen { flex: none; color: var(--fg-faint); font-size: var(--text-sm); white-space: nowrap; }
.price { flex: none; color: var(--fg); font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.price .unit { font-size: 10px; }
.state { flex: none; color: var(--a11); font-size: var(--text-sm); font-weight: 500; white-space: nowrap; }
.stale { padding: 1px 6px; border-radius: 6px; background: color-mix(in oklab, var(--amber-9) 15%, transparent); color: var(--amber-11); font-size: var(--text-xs); font-weight: 500; }
.items { display: flex; flex-direction: column; gap: 6px; margin: 0; padding-left: 16px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.5; }
.empty { margin: 0; padding: 10px; color: var(--fg-muted); font-size: var(--text-sm); }
.empty a { color: var(--link); }

@media (max-width: 1100px) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .trio { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 760px) { .duo { grid-template-columns: minmax(0, 1fr); } .head { flex-wrap: wrap; } .title { font-size: 28px; } }
</style>
