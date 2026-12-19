<script setup lang="ts">
// One of the dashboard's sections, opened from its sidebar (dash.ts): the
// full list behind each Overview card, in the catalog's row style.
import { computed, ref } from 'vue';
import Icon from '../../frame/Icon.vue';
import SourceIcon from '../../frame/SourceIcon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import ClaimButton from './ClaimButton.vue';
import PayoutsPanel from '../growth/PayoutsPanel.vue';
import { Tag } from '../../frame/kit';
import { shortDate } from '../../data/quiver';
import { zoneLabel, zonePath, findProject } from '../../frame/nav';
import { until } from '../governance/governance';
import type { DashView } from './dash';
import {
  accentOf, rowSource, myProjects, reviewQueue, reviewsWaiting, waitedFor, bounties, bountyTotal, can, changes, forMe, glance, meetings, projectName, projectOf, toReview, treasuryHeld,
  upForGrabs, usd, votes, whyOf, supportLanes, toArrow, arrowShort, rateNote, treasuryArrow, treasuryArrowUsd, holdingUsd, usdShort,
} from './dash';
import { POSTS, TREASURY, VIDEOS } from './samples';
import { useRoute } from 'vue-router';
import ChangeThumb from './ChangeThumb.vue';
import { projectLogs } from './dash';
import { changelog, ago, longDate } from '../../data/changelog';

const props = defineProps<{ view: DashView }>();
const HEAD: Record<string, { title: string; lede: string }> = {
  tasks: { title: 'For you', lede: 'Open tasks whose work needs something you said you can do in your Community profile.' },
  votes: { title: 'Votes', lede: 'DAO proposals voting now or opening soon.' },
  inbox: { title: 'Support', lede: 'Everything waiting for someone from Arrow: DMs, the Discord help channels, questions on social, and threads nobody has answered.' },
  bounties: { title: 'Bounties', lede: 'Funded tasks anyone can claim, biggest first.' },
  reviews: { title: 'Reviews', lede: 'Pull requests waiting for someone to review them, longest waiting first. Pick one that fits your time and take it, so the next person picks another.' },
  changelog: { title: 'Changelog', lede: 'What each project has shipped, newest first. Every project keeps its changelog up to date.' },
  changes: { title: 'Activity', lede: 'Pull requests and decisions across the projects, newest first.' },
  meetings: { title: 'Meetings', lede: 'What was agreed and reported at the latest calls.' },
  media: { title: 'Posts and videos', lede: 'Arrow on X and YouTube.' },
  treasury: { title: 'Treasury', lede: 'What the DAO holds and what is going out. For the Senate.' },
};
const head = computed(() => HEAD[props.view] ?? { title: '', lede: '' });
const runway = Math.floor(treasuryHeld / TREASURY.monthlyBurnUsd);

// The changelog, filtered to one project with ?p=.
const route = useRoute();
const lane = computed(() => (typeof route.query.lane === 'string' ? route.query.lane : ''));
const only = computed(() => (typeof route.query.p === 'string' ? route.query.p : ''));
// Reviews: every project, or only the ones you follow (?p=mine).
const mineOnly = computed(() => props.view === 'reviews' && only.value === 'mine');
const inScope = (project: string) => !mineOnly.value || myProjects.value.some((p) => p.id === project);
const readyReviews = computed(() => reviewQueue.value.filter((r) => !r.draft && inScope(r.project)));
const draftReviews = computed(() => reviewQueue.value.filter((r) => r.draft && inScope(r.project)));
const oldest = computed(() => reviewsWaiting.value[0]);
const logOf = (id: string) => projectLogs.find((l) => l.id === id);
const entries = computed(() => changelog.filter((e) => !only.value || e.project === only.value).sort((a, b) => b.date.localeCompare(a.date)));
// The changelog as a weekly post (Gavin, Dec 14): a quiet marker for each
// week, then each project's changes that week, with a picture, a line or two,
// and Read more. Weeks start on Monday; the six latest show first.
const DAY = 86400000;
const weekStart = (d: string) => { const t = new Date(`${d}T12:00:00Z`); return new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * DAY); };
const fmt = (t: Date, o: Intl.DateTimeFormatOptions) => t.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
const weeksShown = ref(6);
const weeks = computed(() => {
  const out: { key: string; label: string; range: string; count: number; groups: { id: string; items: typeof entries.value }[] }[] = [];
  const thisWeek = weekStart(new Date().toISOString().slice(0, 10)).getTime();
  for (const e of entries.value) {
    const start = weekStart(e.date); const key = start.toISOString().slice(0, 10);
    let w = out.at(-1);
    if (w?.key !== key) {
      const end = new Date(start.getTime() + 6 * DAY);
      const ago = Math.round((thisWeek - start.getTime()) / (7 * DAY));
      const range = start.getUTCMonth() === end.getUTCMonth() ? `${fmt(start, { month: 'long', day: 'numeric' })}–${end.getUTCDate()}` : `${fmt(start, { month: 'short', day: 'numeric' })} – ${fmt(end, { month: 'short', day: 'numeric' })}`;
      w = { key, label: ago === 0 ? 'This week' : ago === 1 ? 'Last week' : `Week of ${fmt(start, { month: 'long', day: 'numeric' })}`, range: ago <= 1 ? `${range} · ` : start.getUTCFullYear() !== new Date().getUTCFullYear() ? `${start.getUTCFullYear()} · ` : '', count: 0, groups: [] };
      out.push(w);
    }
    w.count++;
    const g = w.groups.find((x) => x.id === e.project) ?? (w.groups.push({ id: e.project, items: [] }), w.groups.at(-1)!);
    g.items.push(e);
  }
  return out;
});
</script>

<template>
  <div class="ds" :data-dash-view="view">
    <h1 class="view-title">{{ head.title }}</h1>
    <p class="view-lede">{{ head.lede }}</p>

    <template v-if="view === 'tasks'">
      <ul v-if="forMe.length" class="rows" data-dash="tasks">
        <li v-for="{ t, zone } in forMe" :key="t.id">
          <RouterLink class="row" :to="{ query: { ...$route.query, task: t.id } }" :data-task="t.id">
            <span class="ri" :style="{ '--c': accentOf(projectOf(zone)?.id) }"><Icon name="wrench" :size="15" /></span>
            <span class="rt"><b>{{ t.title }}</b><span class="rd">{{ projectName(zone) }} · {{ zoneLabel(zone) }}</span><span class="tags"><Tag v-for="w in whyOf(zone)" :key="w">{{ w }}</Tag></span></span>
            <span v-if="t.priceUsd" class="rv" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd)) }} <small>ARROW</small><span class="ru">≈ {{ usd(t.priceUsd) }}</span></span>
            <span v-if="t.claimable" class="claim">Claimable</span>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="empty">
        <template v-if="can.length">No open tasks need {{ can.slice(0, 3).join(', ') }} right now. <RouterLink :to="{ path: '/', query: { s: 'bounties' } }">The open bounties are for anyone.</RouterLink></template>
        <template v-else>Say what you can do in your profile and the tasks that need it show here. <RouterLink :to="{ path: '/join', query: { step: 'skills' } }">Add skills</RouterLink></template>
      </p>
    </template>

    <template v-else-if="view === 'votes'">
      <ul v-if="votes.length" class="rows" data-dash="votes">
        <li v-for="{ p, phase, voted } in votes" :key="p.id">
          <RouterLink class="row" :to="{ path: '/dao/proposals', query: { proposal: p.id } }">
            <span class="ri" style="--c: var(--indigo-9)"><Icon :name="phase === 'active' ? 'ballot' : 'clock-quarter'" :size="15" /></span>
            <span class="rt"><b>{{ p.title }}</b><span class="rd">{{ phase === 'active' ? `Closes ${until(p.endsAt)}` : `Opens ${until(p.startsAt)}` }}</span></span>
            <span class="state" :data-on="voted">{{ voted ? 'You voted' : phase === 'active' ? 'Not voted yet' : 'Opening soon' }}</span>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="empty">No votes open or coming up. <RouterLink to="/dao/proposals">Every proposal</RouterLink></p>
    </template>

    <template v-else-if="view === 'inbox'">
      <nav class="chips" aria-label="Lane">
        <RouterLink :to="{ path: '/', query: { s: 'inbox' } }" class="chip" :class="{ on: !lane }">Everything</RouterLink>
        <RouterLink v-for="l in supportLanes" :key="l.id" :to="{ path: '/', query: { s: 'inbox', lane: l.id } }" class="chip" :class="{ on: lane === l.id }" :data-chip="l.id">
          {{ l.title }} <span class="cn">{{ l.rows.length }}</span>
        </RouterLink>
      </nav>
      <section v-for="l in supportLanes.filter((x) => !lane || x.id === lane)" :key="l.id" class="lane" :data-dash="`support-${l.id}`">
        <h2 class="sub first-sub">{{ l.title }} <Tag v-if="l.sample">Sample</Tag></h2>
        <ul v-if="l.rows.length" class="rows">
          <li v-for="r in l.rows" :key="r.id" class="claimable">
            <component :is="r.to ? 'RouterLink' : 'a'" class="row" :to="r.to" :href="r.to ? undefined : r.url" :target="r.to ? undefined : '_blank'" rel="noopener">
              <SourceIcon :source="rowSource(l, r)" />
              <span class="rt"><b>{{ r.text }}</b><span class="rd">{{ r.who }} · {{ r.source }} · {{ ago(r.at.slice(0, 10)) }}</span></span>
            </component>
            <ClaimButton :kind="l.id === 'comments' ? 'thread' : 'support'" :ref-id="r.id" :title="`${r.who}'s ${l.id === 'comments' ? 'thread' : `${r.source} message`}`" />
          </li>
        </ul>
        <p v-else class="empty">Nothing waiting.</p>
      </section>
    </template>

    <template v-else-if="view === 'reviews'">
      <p class="kpi"><b>{{ reviewsWaiting.length }}</b> waiting for a reviewer<template v-if="oldest"> · the oldest for {{ waitedFor(oldest.waited) }}</template></p>
      <nav class="chips" aria-label="Show">
        <RouterLink :to="{ path: '/', query: { s: 'reviews' } }" class="chip" :class="{ on: !mineOnly }">Every project</RouterLink>
        <RouterLink v-if="myProjects.length" :to="{ path: '/', query: { s: 'reviews', p: 'mine' } }" class="chip" :class="{ on: mineOnly }" data-reviews-mine>Projects you follow</RouterLink>
      </nav>
      <ul class="rows" data-dash="reviews">
        <li v-for="r in readyReviews" :key="r.key" class="claimable" :data-review="r.key">
          <a class="row" :href="r.url" target="_blank" rel="noopener">
            <span class="ri ptab" :style="{ '--c': accentOf(r.project) }"><AppIcon :app="r.project" :icon="findProject(r.project)?.icon ?? 'grid'" active :size="13" /></span>
            <span class="rt">
              <b>{{ r.title }}</b>
              <span class="rd">{{ r.repo }} #{{ r.number }}<template v-if="r.author"> · by {{ r.author }}</template> · waiting {{ waitedFor(r.waited) }}<template v-if="r.reviewers.length"> · reviewed by {{ r.reviewers.join(', ') }}</template><template v-if="r.decision === 'APPROVED'"> · approved, not merged</template></span>
            </span>
            <span class="size" :data-size="r.size" :title="`${r.additions} lines added, ${r.deletions} removed, ${r.files} files`">{{ r.size }} · {{ r.files }} {{ r.files === 1 ? 'file' : 'files' }}</span>
          </a>
          <ClaimButton kind="review" :ref-id="r.key" :title="`${r.repo} #${r.number}`" :project="r.project" :url="r.url" />
        </li>
      </ul>
      <p v-if="!readyReviews.length" class="empty">Nothing waiting for review{{ mineOnly ? ' in the projects you follow' : '' }}.</p>
      <template v-if="draftReviews.length">
        <h2 class="sub">Drafts <span class="rd">not ready for review yet</span></h2>
        <ul class="rows drafts">
          <li v-for="r in draftReviews" :key="r.key">
            <a class="row" :href="r.url" target="_blank" rel="noopener">
              <span class="ri ptab" :style="{ '--c': accentOf(r.project) }"><AppIcon :app="r.project" :icon="findProject(r.project)?.icon ?? 'grid'" active :size="13" /></span>
              <span class="rt"><b>{{ r.title }}</b><span class="rd">{{ r.repo }} #{{ r.number }}<template v-if="r.author"> · by {{ r.author }}</template> · opened {{ waitedFor(r.waited) }} ago</span></span>
            </a>
          </li>
        </ul>
      </template>
    </template>

    <template v-else-if="view === 'bounties'">
      <p class="kpi" :title="rateNote"><b>{{ arrowShort(toArrow(bountyTotal)) }} ARROW</b> in {{ bounties.length }} claimable tasks, about {{ usd(bountyTotal) }}</p>
      <ul class="rows" data-dash="bounties">
        <li v-for="t in bounties" :key="t.id">
          <RouterLink class="row" :to="{ query: { ...$route.query, task: t.id } }" :data-task="t.id">
            <span class="ri mono">{{ t.id }}</span>
            <span class="rt"><b>{{ t.title }}</b><span v-if="t.deadline" class="rd">Due {{ t.deadline.split(/\. | \(/)[0] }}</span></span>
            <span class="rv big" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd!)) }} <small>ARROW</small><span class="ru">≈ {{ usd(t.priceUsd!) }}</span></span>
          </RouterLink>
        </li>
      </ul>
      <p class="more">
        <RouterLink to="/quiver/work">The whole Quiver task board</RouterLink>
        <RouterLink to="/quiver/attachments/catalog">{{ upForGrabs.length }} attachments waiting for a builder</RouterLink>
      </p>
    </template>

    <template v-else-if="view === 'changelog'">
      <nav class="chips" aria-label="Project">
        <RouterLink :to="{ path: '/', query: { s: 'changelog' } }" class="chip" :class="{ on: !only }">All projects</RouterLink>
        <RouterLink v-for="l in projectLogs" :key="l.id" :to="{ path: '/', query: { s: 'changelog', p: l.id } }" class="chip" :class="{ on: only === l.id }" :style="{ '--c': `var(--${l.accent}-9)` }" :data-chip="l.id">
          <i></i>{{ l.name }}<span v-if="l.stale" class="behind" title="No entry in over 30 days">behind</span>
        </RouterLink>
      </nav>
      <div class="blog" data-dash="changelog">
        <section v-for="w in weeks.slice(0, weeksShown)" :key="w.key" class="week" :data-week="w.key">
          <header class="wk"><h2>{{ w.label }}</h2><span>{{ w.range }}{{ w.count }} {{ w.count === 1 ? 'update' : 'updates' }}</span></header>
          <div v-for="g in w.groups" :key="g.id" class="proj" :style="{ '--c': `var(--${logOf(g.id)?.accent ?? 'slate'}-9)` }" :data-week-project="g.id">
            <RouterLink class="pname" :to="{ path: '/', query: { s: 'changelog', p: g.id } }"><i></i>{{ logOf(g.id)?.name }}</RouterLink>
            <article v-for="e in g.items" :key="e.date + e.title" class="post" :data-entry="e.project">
              <component :is="e.to ? 'RouterLink' : 'a'" class="pthumb" :to="e.to" :href="e.to ? undefined : e.href" :target="e.to ? undefined : '_blank'" rel="noopener" tabindex="-1" aria-hidden="true">
                <ChangeThumb :src="e.thumb" :app="e.project" :icon="logOf(e.project)?.icon ?? 'grid'" :accent="logOf(e.project)?.accent ?? 'slate'" :alt="e.title" small />
              </component>
              <div class="ptext">
                <h3>{{ e.title }}</h3>
                <p>{{ e.summary }}</p>
                <span class="pfoot">
                  <time :datetime="e.date" :title="ago(e.date)">{{ longDate(e.date) }}</time>
                  <RouterLink v-if="e.to" :to="e.to" class="more">Read more<span aria-hidden="true"> ›</span></RouterLink>
                  <a v-else-if="e.href" :href="e.href" target="_blank" rel="noopener" class="more">Read more<span aria-hidden="true"> ›</span></a>
                </span>
              </div>
            </article>
          </div>
        </section>
        <button v-if="weeks.length > weeksShown" type="button" class="earlier" data-earlier @click="weeksShown += 6">Earlier weeks</button>
      </div>
    </template>

    <template v-else-if="view === 'changes'">
      <ul class="rows" data-dash="changes">
        <li v-for="c in changes.slice(0, 30)" :key="c.key">
          <component :is="c.to ? 'RouterLink' : 'a'" class="row" :to="c.to" :href="c.href" :target="c.href ? '_blank' : undefined" rel="noopener">
            <span class="ri" :style="{ '--c': accentOf(c.project) }"><Icon :name="c.to ? 'check-circle' : 'github'" :size="15" /></span>
            <span class="rt"><b>{{ c.text }}</b><span class="rd">{{ c.where }} · {{ shortDate(c.at) }}</span></span>
          </component>
        </li>
      </ul>
    </template>

    <template v-else-if="view === 'meetings'">
      <div class="calls" data-dash="meetings">
        <div v-for="c in meetings" :key="c.id" class="call">
          <div class="ch"><b>{{ c.title }}</b><span>{{ shortDate(c.date) }}</span></div>
          <ul><li v-for="i in c.items.filter((x) => x.kind === 'agreement' || x.kind === 'update').slice(0, 5)" :key="i.id">{{ i.text }}</li></ul>
          <a v-if="c.url" class="more" :href="c.url" target="_blank" rel="noopener">The published notes</a>
        </div>
      </div>
    </template>

    <template v-else-if="view === 'media'">
      <p class="note"><Tag>Sample</Tag> These show for real once Arrow's X and YouTube are connected.</p>
      <div class="vids">
        <a v-for="(v, i) in VIDEOS" :key="v.id" class="vcard" :href="v.url" target="_blank" rel="noopener">
          <span class="thumb" :style="{ '--a9': ['var(--blue-9)', 'var(--amber-9)', 'var(--indigo-9)'][i % 3] }"><span class="play"><Icon name="send" :size="14" /></span><i>{{ v.length }}</i></span>
          <b>{{ v.title }}</b><span>YouTube · {{ shortDate(v.at) }} · {{ v.views.toLocaleString('en-US') }} views</span>
        </a>
      </div>
      <ul class="rows posts">
        <li v-for="x in POSTS" :key="x.id"><a class="row" :href="x.url" target="_blank" rel="noopener"><span class="ri"><Icon name="x-logo" :size="13" /></span><span class="rt"><b class="plain">{{ x.text }}</b><span class="rd">@ArrowAir_ · {{ shortDate(x.at) }} · {{ x.likes }} likes</span></span></a></li>
      </ul>
    </template>

    <template v-else-if="view === 'treasury'">
      <div class="tgrid" data-dash="treasury">
        <div class="tile" :title="rateNote"><span>ARROW held</span><b>{{ arrowShort(treasuryArrow) }}</b><span>≈ {{ usdShort(treasuryArrowUsd) }}</span><Tag>Sample</Tag></div>
        <div class="tile"><span>USDC and ETH</span><b>{{ usd(treasuryHeld) }}</b></div>
        <div class="tile"><span>Monthly spend</span><b>{{ usd(TREASURY.monthlyBurnUsd) }}</b></div>
        <div class="tile"><span>Runway, in USDC and ETH</span><b>{{ runway }} months</b></div>
        <RouterLink class="tile link" :to="{ path: '/', query: { s: 'work' } }"><span>Work to review</span><b>{{ toReview }}</b></RouterLink>
      </div>
      <PayoutsPanel />
      <h2 class="sub">Holdings</h2>
      <ul class="rows">
        <li v-for="h in [...TREASURY.holdings].sort((a, b) => (a.asset === 'ARROW' ? -1 : b.asset === 'ARROW' ? 1 : 0))" :key="h.asset"><div class="row"><span class="ri mono">{{ h.asset }}</span><span class="rt"><b>{{ h.amount }} {{ h.asset }}</b><span class="rd">{{ h.chain }}</span></span><span class="rv">{{ usd(holdingUsd(h)) }}</span></div></li>
      </ul>
      <h2 class="sub">Going out</h2>
      <ul class="rows">
        <li v-for="o in TREASURY.outflows" :key="o.id"><div class="row"><span class="ri"><Icon name="send" :size="14" /></span><span class="rt"><b>{{ o.what }}</b><span class="rd">{{ o.when }} · {{ o.state }}</span></span><span class="rv">{{ usd(o.usd) }}</span></div></li>
      </ul>
      <p class="note">Shown to the Senate only. The real figures come from the DAO's Safe once it's connected.</p>
    </template>

    <div v-if="view === 'bounties' || view === 'tasks'" class="glance">
      <div v-for="s in glance" :key="s.label" class="g"><b>{{ s.value }}</b><span>{{ s.label }}</span></div>
    </div>
  </div>
</template>

<style scoped>
.ds { max-width: 900px; }
.view-lede { margin-bottom: 18px; }
.rows { margin: 0; padding: 0; list-style: none; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); overflow: hidden; }
.rows li + li { border-top: 1px solid var(--slate-a3); }
/* A row with "I'll take this" beside its link. */
.rows li.claimable { display: flex; align-items: center; gap: 8px; padding-right: 14px; }
.rows li.claimable > .row { flex: 1; min-width: 0; }
/* A phone: the title takes the width, then the size, then the claim, all in line past the icon. */
@media (max-width: 640px) {
  .rows li.claimable { flex-wrap: wrap; padding: 0 0 12px; }
  .rows li.claimable > .row { flex: 1 1 100%; flex-wrap: wrap; row-gap: 4px; padding-bottom: 6px; }
  .rows li.claimable > .row > .rt { flex-basis: calc(100% - 44px); }
  .rows li.claimable > .row > .size { margin-left: 44px; }
  .rows li.claimable > :last-child { margin-left: 58px; }
}
.ptab { background: color-mix(in oklab, var(--c) 85%, transparent); color: #fff; }
.size { flex: none; color: var(--fg-muted); font-size: var(--text-sm); white-space: nowrap; }
.size[data-size='Small'] { color: var(--jade-11); }
.size[data-size='Large'] { color: var(--amber-11); }
.drafts { opacity: 0.75; }
.row { display: flex; align-items: center; gap: 12px; padding: 12px 14px; color: inherit; text-decoration: none; }
a.row:hover { background: var(--slate-a2); }
.ri { display: grid; place-items: center; min-width: 32px; height: 32px; flex: none; padding: 0 4px; border-radius: 9px; color: var(--c, var(--fg-muted));
  background: color-mix(in oklab, var(--c, var(--slate-9)) 16%, transparent); }
.ri.mono { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-2); background: var(--slate-a3); }
.rt { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
.rt b { color: var(--fg); font-weight: 500; font-size: var(--text-md); }
.rt b.plain { font-weight: 400; font-size: var(--text-base); color: var(--fg-2); }
.rd { color: var(--fg-muted); font-size: var(--text-sm); }
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.rv { color: var(--fg); font-weight: 600; font-variant-numeric: tabular-nums; }
.rv.big { font-size: 17px; }
.rv small { color: var(--fg-muted); font-size: 11px; font-weight: 600; }
.ru { display: block; color: var(--fg-muted); font-size: var(--text-xs); font-weight: 400; text-align: right; }
.rv { text-align: right; white-space: nowrap; }
.claim { color: var(--jade-11); font-size: var(--text-sm); font-weight: 500; }
.state { color: var(--fg-muted); font-size: var(--text-sm); white-space: nowrap; }
.state[data-on='false'] { color: var(--indigo-11); font-weight: 500; }
.empty { margin: 0; padding: 16px; border: 1px dashed var(--slate-a5); border-radius: 12px; color: var(--fg-muted); }
.empty a, .more a, a.more { color: var(--link); }
.more { display: flex; flex-wrap: wrap; gap: 16px; margin: 12px 2px 0; font-size: var(--text-sm); }
.kpi { margin: 0 0 12px; color: var(--fg-muted); }
.kpi b { color: var(--fg); font-size: 26px; font-weight: 650; margin-right: 6px; font-variant-numeric: tabular-nums; }
.note { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; color: var(--fg-faint); font-size: var(--text-sm); }
.sub { margin: 26px 0 10px; color: var(--fg); font-size: var(--text-lg); font-weight: 600; }

.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 18px; }
.chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 11px; border: 1px solid var(--slate-a4); border-radius: 14px; color: var(--fg-2); font-size: var(--text-sm); text-decoration: none; }
.chip i { width: 8px; height: 8px; border-radius: 3px; background: var(--c); }
.chip:hover { border-color: var(--slate-a7); color: var(--fg); }
.cn { color: var(--fg-faint); font-variant-numeric: tabular-nums; }
.lane + .lane { margin-top: 4px; }
.lane .sub { display: flex; align-items: center; gap: 8px; }
.lane:first-of-type .sub { margin-top: 0; }
.chip.on { border-color: var(--slate-a7); background: var(--slate-a3); color: var(--fg); }
.behind { color: var(--amber-11); font-size: var(--text-xs); }
.blog { max-width: 720px; margin-top: 8px; }
.week + .week { margin-top: 44px; }
.wk { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--slate-a4); }
.wk h2 { margin: 0; color: var(--fg); font-size: var(--text-md); font-weight: 600; letter-spacing: -0.01em; }
.wk span { color: var(--fg-faint); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
.proj { margin-top: 22px; }
.pname { display: inline-flex; align-items: center; gap: 7px; margin-bottom: 4px; color: color-mix(in oklab, var(--c) 60%, var(--fg)); font-size: var(--text-xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; text-decoration: none; }
.pname i { width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
.pname:hover { color: var(--fg); }
.post { display: grid; grid-template-columns: 148px minmax(0, 1fr); gap: 18px; padding: 12px 0; }
.post + .post { border-top: 1px solid var(--slate-a2); }
.pthumb { display: block; align-self: start; }
.pthumb :deep(.cthumb) { border-radius: 8px; }
.pthumb:hover :deep(.cthumb) { outline: 1px solid var(--slate-a7); }
.ptext { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ptext h3 { margin: 0; color: var(--fg); font-size: var(--text-md); font-weight: 600; line-height: 1.35; letter-spacing: -0.01em; }
.ptext p { display: -webkit-box; margin: 0; overflow: hidden; color: var(--fg-muted); font-size: var(--text-base); line-height: 1.5; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.pfoot { display: flex; align-items: baseline; gap: 14px; margin-top: 2px; color: var(--fg-faint); font-size: var(--text-sm); }
.more { color: var(--link); text-decoration: none; }
.more:hover { text-decoration: underline; }
.earlier { margin-top: 32px; height: 32px; padding: 0 14px; border: 1px solid var(--slate-a5); border-radius: 8px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.earlier:hover { border-color: var(--slate-a7); color: var(--fg); }
@media (max-width: 640px) { .post { grid-template-columns: 96px minmax(0, 1fr); gap: 12px; } .wk { flex-direction: column; gap: 2px; } }

.calls { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.call { display: flex; flex-direction: column; gap: 10px; padding: 16px; border: 1px solid var(--slate-a4); border-radius: 14px; background: var(--slate-a2); }
.ch { display: flex; justify-content: space-between; gap: 8px; }
.ch b { color: var(--fg); font-weight: 600; }
.ch span { color: var(--fg-muted); font-size: var(--text-sm); }
.call ul { display: flex; flex-direction: column; gap: 6px; margin: 0; padding-left: 16px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.5; }

.vids { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; margin-bottom: 18px; }
.vcard { display: flex; flex-direction: column; gap: 6px; color: inherit; text-decoration: none; }
.vcard b { color: var(--fg); font-weight: 500; line-height: 1.35; }
.vcard > span:last-child { color: var(--fg-muted); font-size: var(--text-sm); }
.vcard:hover b { text-decoration: underline; }
.thumb { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; border-radius: 12px;
  background: radial-gradient(120% 90% at 30% 0%, color-mix(in oklab, var(--a9) 70%, white 10%), color-mix(in oklab, var(--a9) 55%, black) 80%); }
.play { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: rgba(0, 0, 0, 0.45); color: #fff; }
.thumb i { position: absolute; right: 8px; bottom: 7px; padding: 1px 5px; border-radius: 4px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 11px; font-style: normal; }

.tgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.tile { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; padding: 16px; border: 1px solid var(--slate-a4); border-radius: 14px; background: var(--slate-a2); color: inherit; text-decoration: none; }
.tile span { color: var(--fg-muted); font-size: var(--text-sm); }
.tile b { color: var(--fg); font-size: 24px; font-weight: 650; font-variant-numeric: tabular-nums; }
.tile.link:hover { border-color: var(--slate-a7); }

.glance { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 28px; }
.g { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border: 1px solid var(--slate-a3); border-radius: 12px; }
.g b { color: var(--fg); font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.g span { color: var(--fg-muted); font-size: var(--text-sm); }
@media (max-width: 760px) { .tgrid, .glance { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
