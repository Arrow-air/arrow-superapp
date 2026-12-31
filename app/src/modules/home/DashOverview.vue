<script setup lang="ts">
// The dashboard's Overview (Gavin, Dec 11: the first version was "so plain
// and uninspiring that it's as good as not having one"). A greeting that
// says what's waiting on you; four focus cards in their apps' colours with
// the launcher's glass icons; the live vote with its count; work picked for
// you; and Arrow's latest, beside the treasury for the Senate.
import { itemsOf, SAFE, toSign, totals } from '../growth/payouts';
import { money, nameOf } from '../growth/workView';
import { computed } from 'vue';
import Icon from '../../frame/Icon.vue';
import SourceIcon from '../../frame/SourceIcon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import { Tag } from '../../frame/kit';
import { findProject } from '../../frame/nav';
import { greeting, firstName } from '../registry/you';
import { DEMO_AVATAR, DEMO_COLOR, DEMO_NAME } from '../../frame/account';
import { session } from '../../lib/session';
import { usePictureColor } from '../../lib/avatarColor';
import { myLook } from '../../frame/me';
import LookAvatar from '../registry/LookAvatar.vue';
import ProfileExtras from '../registry/ProfileExtras.vue';
import { remote } from '../../lib/backend';
import { shortDate } from '../../data/quiver';
import { tally, until } from '../governance/governance';
import { inSenate } from '../senate';
import {
  accentOf, rowSource, myProjects, reviewsWaiting, waitedFor, bounties, bountyTotal, can, changes, forMe, inboxCount, meetings, profile, projectOf, toReview, toVote,
  treasuryHeld, unanswered, usd, votes, whyOf, supportLanes, toArrow, arrowShort, rateNote, treasuryArrow, treasuryArrowUsd, holdingUsd, usdShort,
} from './dash';
import { usePrices } from '../../lib/prices';
import { POSTS, TREASURY, VIDEOS } from './samples';
import ChangeThumb from './ChangeThumb.vue';
import FrameCard from '../../frame/FrameCard.vue';
import DashProjectPane from './DashProjectPane.vue';
import ClaimButton from './ClaimButton.vue';
import { projectLogs } from './dash';
import { ago, longDate } from '../../data/changelog';

usePrices();
// Signed in, their own first name; in the demo, the demo user's (Sleety).
const helloName = computed(() => firstName(profile.value?.name ?? '') || (remote ? '' : DEMO_NAME));
const hello = computed(() => `${greeting()}${helloName.value ? `, ${helloName.value}` : ''}`);
// Your picture, and its colour on the first pane (Gavin, Dec 14): GitHub's
// picture when signed in, Sleety's stand-in in the demo.
const picture = computed(() => (remote ? session.member?.avatar_url ?? null : DEMO_AVATAR));
const sampled = usePictureColor(picture);
// The colour they picked when they joined wins (Gavin, Dec 29).
const me = computed(() => myLook.value?.color ?? (remote ? sampled.value : DEMO_COLOR));
const ink = (accent: string) => (accent === 'amber' ? 'rgba(48, 30, 0, 0.88)' : 'rgba(255, 255, 255, 0.96)');
const glass = (accent: string) => ({ '--a9': `var(--${accent}-9)`, '--ink': ink(accent) });

// What's waiting on you, in a sentence.
const summary = computed(() => {
  const bits: string[] = [];
  if (forMe.value.length) bits.push(`${forMe.value.length} ${forMe.value.length === 1 ? 'task fits' : 'tasks fit'} what you can do`);
  if (toVote.value.length) bits.push(`${toVote.value.length} ${toVote.value.length === 1 ? 'vote is' : 'votes are'} waiting on you`);
  if (inboxCount.value) bits.push(`${inboxCount.value} ${inboxCount.value === 1 ? 'question needs' : 'questions need'} an answer`);
  return bits.length ? `${bits.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : 'All caught up. Here\'s what\'s happening across Arrow.';
});

const focus = computed(() => [
  { id: 'tasks', accent: 'blue', icon: 'wrench' as const, n: String(forMe.value.length), label: forMe.value.length === 1 ? 'Task for you' : 'Tasks for you',
    sub: can.value.length ? `Matched to ${can.value.slice(0, 2).join(' and ')}` : 'Add your skills to get matches', cta: can.value.length ? 'See them' : 'Add skills',
    to: can.value.length ? { path: '/', query: { s: 'tasks' } } : { path: '/join', query: { step: 'skills' } } },
  { id: 'votes', accent: 'indigo', icon: 'ballot' as const, n: String(toVote.value.length), label: toVote.value.length === 1 ? 'Vote waiting on you' : 'Votes waiting on you',
    sub: toVote.value[0] ? `Next closes ${until(toVote.value[0].p.endsAt)}` : votes.value.length ? `${votes.value.length} opening soon` : 'Nothing open', cta: 'Vote', to: { path: '/', query: { s: 'votes' } } },
  { id: 'inbox', accent: 'jade', icon: 'help' as const, n: String(inboxCount.value), label: 'Support',
    sub: `DMs, Discord and social questions, and ${unanswered.value.length} unanswered threads`, cta: 'Answer', to: { path: '/', query: { s: 'inbox' } } },
  // The Work board in place of bounties (Gavin, Dec 14): log what you did, paid after the weekly review.
  { id: 'work', accent: 'amber', icon: 'ui-card' as const, n: String(toReview.value), label: 'On the Work board',
    sub: toReview.value === 1 ? '1 entry for this week\'s review' : `${toReview.value} entries for this week's review`, cta: 'Log your work', unit: undefined as string | undefined, to: { path: '/', query: { s: 'work' } } },
]);

// The live vote, with its count so far.
const live = computed(() => {
  const v = votes.value.find((x) => x.phase === 'active');
  if (!v) return null;
  const t = tally(v.p);
  const total = t.total || 1;
  return { ...v, t, rows: v.p.choices.map((c, i) => ({ c, share: t.scores[i]! / total, i })) };
});
const TONES = ['var(--jade-9)', 'var(--red-9)', 'var(--slate-8)', 'var(--indigo-9)', 'var(--amber-9)'];

const picks = computed(() => forMe.value.slice(0, 4));
const pickFallback = computed(() => (picks.value.length ? [] : bounties.value.slice(0, 4)));

// The treasury's split, for the bar.
// ARROW first, then the rest, each at its dollar value.
const split = computed(() => {
  const hs = [...TREASURY.holdings].sort((a, b) => (a.asset === 'ARROW' ? -1 : b.asset === 'ARROW' ? 1 : 0)).map((h) => ({ ...h, v: holdingUsd(h) })).filter((h) => h.v > 0);
  const total = hs.reduce((t, h) => t + h.v, 0) || 1;
  return hs.map((h, i) => ({ ...h, share: h.v / total, c: ['var(--indigo-9)', 'var(--blue-9)', 'var(--slate-9)'][i] }));
});
const runway = Math.floor(treasuryHeld / TREASURY.monthlyBurnUsd);
const latestCall = computed(() => meetings.value[0]);
</script>

<template>
  <!-- Four panes, alternating with the slot's ground and split by grooves
       (Gavin, Dec 11): what's waiting on you; your work and the vote; what
       each project shipped; and what's going on around Arrow. -->
  <div class="ov" data-home-overview>
    <div class="pane mine" :class="{ tinted: !!me }" :style="me ? { '--me': me } : undefined" :data-me-color="me ?? undefined">
      <header class="hero">
        <LookAvatar v-if="myLook" :look="myLook" :size="56" flip />
        <img v-else-if="picture" class="me-pic" :src="picture" alt="" />
        <div class="hi">
          <h1 class="title" data-home-hello>{{ hello }}</h1>
          <p class="sum">{{ summary }}</p>
        </div>
      </header>

      <header class="ph"><div><h2>Waiting on you</h2><p>Your tasks, votes and questions, and the money on offer right now.</p></div></header>
      <!-- A payout waiting on your signature (Gavin, Dec 17), for Senate members who own the Safe. -->
      <FrameCard v-for="b in toSign" :key="b.id" class="tosign" :to="{ path: '/', query: { s: 'treasury' } }" :title="`To sign: payout ${b.id}`" :desc="`${money(totals(itemsOf(b)).usd)} to ${itemsOf(b).length} ${itemsOf(b).length === 1 ? 'person' : 'people'} · ${b.signed.length} of ${SAFE.threshold} signed · proposed by ${nameOf(b.by)}`" :style="glass('plum')" :data-to-sign="b.id">
        <template #icon><span class="glass sm"><Icon name="send" :size="16" /></span></template>
        <span class="fcta">Sign in Safe <Icon name="chevron-right" :size="12" /></span>
      </FrameCard>
      <section class="focus" aria-label="Waiting on you">
        <FrameCard v-for="f in focus" :key="f.id" :to="f.to" :title="f.label" :desc="f.sub" :style="glass(f.accent)" :data-focus="f.id">
          <template #icon><span class="glass sm"><Icon :name="f.icon" :size="16" /></span></template>
          <b class="fn" :title="f.unit ? rateNote : undefined">{{ f.n }}<small v-if="f.unit" class="unit">{{ f.unit }}</small></b>
          <span class="fcta">{{ f.cta }} <Icon name="chevron-right" :size="12" /></span>
        </FrameCard>
      </section>
      <ProfileExtras :me="profile" />
    </div>

    <DashProjectPane v-for="mp in myProjects" :key="mp.id" :project="mp" />
    <div class="pane" aria-labelledby="work-h">
      <header class="ph"><div><h2 id="work-h">Your work and votes</h2><p>Work you can pick up, and the decision in front of the DAO.</p></div></header>
      <div class="cols">
        <div class="left">
          <div class="sh"><h2>{{ picks.length ? 'Picked for you' : 'Open bounties' }}</h2><RouterLink :to="{ path: '/', query: { s: picks.length ? 'tasks' : 'bounties' } }">See all</RouterLink></div>
          <div class="picks">
            <RouterLink v-for="{ t, zone } in picks" :key="t.id" class="pickl" :to="{ query: { ...$route.query, task: t.id } }" :data-pick="t.id">
              <FrameCard :title="t.title" class="pick">
              <template #desc><span class="pdesc"><i :style="{ background: accentOf(projectOf(zone)?.id) }"></i>{{ projectOf(zone)?.short ?? projectOf(zone)?.label }} · {{ t.id }}</span></template>
                <span v-if="whyOf(zone).length" class="tags"><Tag v-for="w in whyOf(zone)" :key="w">{{ w }}</Tag></span>
                <span class="pf"><span v-if="t.priceUsd" class="price" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd)) }} <small class="unit">ARROW</small><span class="usd">≈ {{ usd(t.priceUsd) }}</span></span><span v-else class="price none">Unpriced</span><span v-if="t.claimable" class="claim">Claimable</span></span>
              </FrameCard>
            </RouterLink>
            <RouterLink v-for="t in pickFallback" :key="t.id" class="pickl" :to="{ query: { ...$route.query, task: t.id } }" :data-pick="t.id">
              <FrameCard :title="t.title" class="pick">
              <template #desc><span class="pdesc"><i style="background: var(--blue-9)"></i>Quiver · {{ t.id }}</span></template>
                <span class="pf"><span class="price" :title="rateNote">{{ arrowShort(toArrow(t.priceUsd!)) }} <small class="unit">ARROW</small><span class="usd">≈ {{ usd(t.priceUsd!) }}</span></span><span class="claim">Claimable</span></span>
              </FrameCard>
            </RouterLink>
          </div>
        </div>
        <div class="right">
          <div v-if="live" class="sh first"><h2>Voting now</h2><RouterLink :to="{ path: '/', query: { s: 'votes' } }">All votes</RouterLink></div>
          <FrameCard v-if="live" :to="{ path: '/dao/proposals', query: { proposal: live.p.id } }" :title="live.p.title" :desc="`${live.p.id} · closes ${until(live.p.endsAt)}`" pad="16px" class="vote" data-live-vote>
            <template #aside><span class="vk"><span class="pulse" aria-hidden="true"></span>Live</span></template>
            <div class="bars">
              <div v-for="r in live.rows" :key="r.i" class="bar">
                <span class="bl">{{ r.c }}</span>
                <span class="track"><i :style="{ width: `${Math.max(r.share * 100, r.share ? 2 : 0)}%`, background: TONES[r.i % TONES.length] }"></i></span>
                <span class="bp">{{ Math.round(r.share * 100) }}%</span>
              </div>
            </div>
            <div class="vf">
              <span>{{ live.t.voters }} {{ live.t.voters === 1 ? 'voter' : 'voters' }} · quorum {{ live.t.quorumMet ? 'met' : 'not met yet' }}</span>
              <span class="btn primary sm">{{ live.voted ? 'See the count' : 'Cast your vote' }}</span>
            </div>
          </FrameCard>
          <FrameCard v-if="inSenate" title="Treasury" desc="What the DAO holds · for the Senate" :to="{ path: '/', query: { s: 'treasury' } }" pad="16px" data-home-treasury>
            <template #aside><Tag>Sample</Tag></template>
            <b class="big" :title="rateNote">{{ arrowShort(treasuryArrow) }} <small class="unit">ARROW</small></b>
              <span class="tsub">≈ {{ usdShort(treasuryArrowUsd) }} at the market price, plus {{ usd(treasuryHeld) }} in USDC and ETH</span>
            <span class="split"><i v-for="h in split" :key="h.asset" :style="{ width: `${h.share * 100}%`, background: h.c }" :title="`${h.asset} ${usd(h.usd)}`"></i></span>
            <span class="legend"><span v-for="h in split" :key="h.asset"><i :style="{ background: h.c }"></i>{{ h.asset }} {{ Math.round(h.share * 100) }}%</span></span>
            <span class="runway">About {{ runway }} months of runway in USDC and ETH · {{ toReview }} work {{ toReview === 1 ? 'entry' : 'entries' }} to review</span>
          </FrameCard>
        </div>
      </div>
    </div>

    <div class="pane" aria-labelledby="support-h" data-pane="support">
      <header class="ph"><div><h2 id="support-h">Support</h2><p>Messages and questions waiting for someone from Arrow, wherever they were asked.</p></div><RouterLink class="pl" :to="{ path: '/', query: { s: 'inbox' } }">Everything waiting <Icon name="chevron-right" :size="13" /></RouterLink></header>
      <div class="lanes" data-home-support>
        <FrameCard v-for="l in supportLanes" :key="l.id" :title="l.title" :desc="l.desc" :head-to="{ path: '/', query: { s: 'inbox', lane: l.id } }" pad="6px" :class="{ wide: l.id === 'comments' }" :data-lane="l.id">
          <template #icon><SourceIcon :source="l.icon" /></template>
          <template #aside><span class="lcount" :data-zero="!l.rows.length">{{ l.rows.length }}</span><Tag v-if="l.sample">Sample</Tag></template>
          <component :is="r.to ? 'RouterLink' : 'a'" v-for="r in l.rows.slice(0, l.id === 'comments' ? 4 : 3)" :key="r.id" class="srow" :to="r.to" :href="r.to ? undefined : r.url" :target="r.to ? undefined : '_blank'" rel="noopener">
            <ClaimButton compact :kind="l.id === 'comments' ? 'thread' : 'support'" :ref-id="r.id" class="sclaim" />
            <span class="smeta"><b>{{ r.who }}</b><span class="ssrc"><SourceIcon :source="rowSource(l, r)" :size="11" bare />{{ r.source }} · {{ ago(r.at.slice(0, 10)) }}</span></span>
            <span class="st">{{ r.text }}</span>
          </component>
          <p v-if="!l.rows.length" class="sempty">Nothing waiting.</p>
        </FrameCard>
      </div>
    </div>

    <div class="pane">
      <section aria-labelledby="log-h">
        <header class="ph"><div><h2 id="log-h">Project changelogs</h2><p>What each project has shipped lately. Every project keeps its changelog up to date.</p></div><RouterLink class="pl" :to="{ path: '/', query: { s: 'changelog' } }">Every change <Icon name="chevron-right" :size="13" /></RouterLink></header>
        <div class="logs" data-home-changelog>
          <FrameCard v-for="l in projectLogs" :key="l.id" :title="l.name" :dot="`var(--${l.accent}-9)`" :head-to="{ path: '/', query: { s: 'changelog', p: l.id } }"
            :more="l.count > l.recent.length ? `All ${l.count}` : 'Open'" pad="8px" :data-log="l.id">
            <template #badge><span v-if="l.stale" class="stale" data-stale title="No entry in over 30 days">Behind</span></template>
            <component :is="e.to ? 'RouterLink' : 'a'" v-for="e in l.recent" :key="e.date + e.title" class="lrow" :to="e.to" :href="e.to ? undefined : e.href" :target="e.to ? undefined : '_blank'" rel="noopener">
              <ChangeThumb :src="e.thumb" :app="l.id" :icon="l.icon" :accent="l.accent" small />
              <span class="lt2"><b>{{ e.title }}</b><span :title="longDate(e.date)">{{ shortDate(e.date) }} · {{ ago(e.date) }}</span></span>
            </component>
          </FrameCard>
        </div>
        <!-- Activity: the latest pull requests and decisions, each tagged with its project (Gavin, Dec 11). -->
        <FrameCard title="Activity" desc="The latest pull requests and decisions across the projects" :head-to="{ path: '/', query: { s: 'changes' } }" more="See all" pad="6px" data-home-activity>
          <component :is="c.to ? 'RouterLink' : 'a'" v-for="c in changes.slice(0, 6)" :key="c.key" class="arow" :to="c.to" :href="c.href" :target="c.href ? '_blank' : undefined" rel="noopener">
            <span class="ptab" :style="{ '--a9': accentOf(c.project), '--ink': ink(findProject(c.project)?.accent ?? 'slate') }">
              <span class="pico"><AppIcon :app="c.project" :icon="findProject(c.project)?.icon ?? 'grid'" :size="11" /></span>{{ findProject(c.project)?.short ?? findProject(c.project)?.label ?? 'Arrow' }}
            </span>
            <span class="atext">{{ c.text }}</span>
            <span class="awhen">{{ c.where }} · {{ shortDate(c.at) }}</span>
          </component>
        </FrameCard>
        <!-- The review queue's longest waiting (Gavin, Dec 14): take one so the next person picks another. -->
        <FrameCard title="Waiting for review" :desc="`${reviewsWaiting.length} pull requests nobody has taken${reviewsWaiting[0] ? `, the oldest for ${waitedFor(reviewsWaiting[0].waited)}` : ''}`" :head-to="{ path: '/', query: { s: 'reviews' } }" more="Review queue" pad="6px" data-home-reviews>
          <div v-for="r in reviewsWaiting.slice(0, 4)" :key="r.key" class="arow rq" :data-review="r.key">
            <span class="ptab" :style="{ '--a9': accentOf(r.project), '--ink': ink(findProject(r.project)?.accent ?? 'slate') }">
              <span class="pico"><AppIcon :app="r.project" :icon="findProject(r.project)?.icon ?? 'grid'" :size="11" /></span>{{ findProject(r.project)?.short ?? findProject(r.project)?.label ?? 'Arrow' }}
            </span>
            <a class="atext" :href="r.url" target="_blank" rel="noopener">{{ r.title }}</a>
            <span class="awhen">waiting {{ waitedFor(r.waited) }} · {{ r.size }}</span>
            <ClaimButton kind="review" :ref-id="r.key" :title="`${r.repo} #${r.number}`" :project="r.project" :url="r.url" />
          </div>
          <p v-if="!reviewsWaiting.length" class="sempty">Every open pull request has a reviewer.</p>
        </FrameCard>
      </section>
    </div>

    <div class="pane" aria-labelledby="around-h" data-pane="social">
      <header class="ph"><div><h2 id="around-h">Latest Arrow Social Media</h2><p>Arrow on YouTube and X, and what was said at the last call.</p></div></header>
      <div class="duo">
          <FrameCard title="Posts and videos" desc="Arrow on YouTube and X" :head-to="{ path: '/', query: { s: 'media' } }" more="All" pad="8px">
            <template #badge><Tag>Sample</Tag></template>
            <a v-for="(v, i) in VIDEOS.slice(0, 2)" :key="v.id" class="vid" :href="v.url" target="_blank" rel="noopener">
              <span class="thumb" :style="{ '--a9': i ? 'var(--amber-9)' : 'var(--blue-9)' }"><span class="play"><Icon name="send" :size="12" /></span><i>{{ v.length }}</i></span>
              <span class="vt2"><b>{{ v.title }}</b><span>YouTube · {{ v.views.toLocaleString('en-US') }} views</span></span>
            </a>
            <a class="post" :href="POSTS[0]!.url" target="_blank" rel="noopener">
              <span class="xh"><Icon name="x-logo" :size="12" /> @ArrowAir_ · {{ shortDate(POSTS[0]!.at) }}</span>
              <span class="xt">{{ POSTS[0]!.text }}</span>
            </a>
          </FrameCard>
          <FrameCard v-if="latestCall" title="Last meeting" :desc="`${latestCall.title} · ${shortDate(latestCall.date)}`" :to="{ path: '/', query: { s: 'meetings' } }" pad="14px 16px" class="call">
            <ul><li v-for="i in latestCall.items.filter((x) => x.kind === 'agreement' || x.kind === 'update').slice(0, 3)" :key="i.id">{{ i.text }}</li></ul>
          </FrameCard>
      </div>
    </div>
  </div>
</template>

<style scoped src="./panes.css"></style>
<style scoped>
.ov { display: flex; flex-direction: column; }


/* The greeting. The apps are in the sidebar's Projects group (Gavin, Dec 11). */
.hero { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; }
.hi { flex: 1; min-width: 0; }
.me-pic { width: 56px; height: 56px; flex: none; border-radius: 16px; object-fit: cover; box-shadow: 0 0 0 1px rgb(0 0 0 / 0.25), 0 1px 2px rgb(0 0 0 / 0.2); }
/* The first pane in your colour (Gavin, Dec 14): a card inset from the
   edges with the sidebar card's top spacing and corners, in a light tint of
   your colour (#E48DC3 for Sleety's #DD79B8) with a subtle gradient and a
   border; the number boxes keep the dark ground. Its padding gives back the
   inset, so the content lines up with the panes below. */
.pane.mine.tinted {
  /* #E48DC3's lightness and strength for any picture's colour, so dark text always reads. */
  --me-bg: oklch(from var(--me) 0.75 min(c, 0.12) h);
  margin: 10px 8px 10px;
  padding-left: 24px;
  padding-right: max(24px, calc(100% - 1216px));
  border: 1px solid oklch(from var(--me-bg) calc(l - 0.12) c h);
  border-radius: 18px;
  background: linear-gradient(180deg, oklch(from var(--me-bg) calc(l + 0.035) c h), var(--me-bg) 60%, oklch(from var(--me-bg) calc(l - 0.02) c h));
}
/* On the light colour the text is a deep shade of it, with greys worked out
   from that. Each count card is one surface, a step lighter than the card
   with an edge a shade deeper, its number under a hairline rather than in a
   box of its own (Gavin, Dec 14: "more coherent and readable"). */
.pane.mine.tinted :deep(.fcard) { border-color: oklch(from var(--me-bg) calc(l - 0.08) c h); background: oklch(from var(--me-bg) calc(l + 0.06) calc(c * 0.75) h); }
.pane.mine.tinted :deep(.fr.link:hover .fcard) { border-color: oklch(from var(--me-bg) calc(l - 0.16) c h); }
.pane.mine.tinted :deep(.fb) { margin: 0; padding: 12px 16px 14px; border: 0; border-top: 1px solid oklch(from var(--me-bg) calc(l - 0.03) c h); border-radius: 0; background: none; }
.pane.mine.tinted {
  --fg: oklch(from var(--me-bg) 0.27 calc(c * 0.6) h);
  --fg-2: color-mix(in oklab, var(--fg) 84%, var(--me-bg));
  --fg-muted: color-mix(in oklab, var(--fg) 72%, var(--me-bg));
  --fg-faint: color-mix(in oklab, var(--fg) 60%, var(--me-bg));
}
/* The page's "Continue in" link sits on the card: a dark ink there too. */
/* "Waiting on you" and its cards on a band a shade darker, edge to edge,
   from midway between the greeting and the heading (Gavin, Dec 14: "subtle
   differentiation between the top and bottom half"). */
.pane.mine.tinted { position: relative; isolation: isolate; overflow: hidden; }
.pane.mine.tinted .ph { position: relative; }
.pane.mine.tinted .ph::before {
  content: ''; position: absolute; z-index: -1; inset: calc(var(--band-gap, 38px) / -2) -100vw -100vh;
  border-top: 1px solid oklch(from var(--me-bg) calc(l - 0.05) c h);
  background: oklch(from var(--me-bg) calc(l - 0.035) c h);
}
/* The cards' links in the dark text; the icons carry the colour. */
.pane.mine.tinted .fcta { color: var(--fg); }
:global(.home:has(.pane.mine.tinted) > .resume) { color: rgb(0 0 0 / 0.62); }
:global(.home:has(.pane.mine.tinted) > .resume:hover) { color: rgb(0 0 0 / 0.85); }
@media (max-width: 767px) {
  .pane.mine.tinted { margin: 8px 8px 8px; padding-inline: calc(var(--gutter) - 8px); }
}
.title { margin: 0; color: var(--fg); font-size: 30px; line-height: 1.15; font-weight: var(--weight-title); letter-spacing: -0.02em; }
.sum { margin: 4px 0 0; max-width: 620px; color: var(--fg-2); font-size: var(--text-read); line-height: 1.5; }

/* The launcher's glass: the app's colour, lit from above, with a darker rim. */
.glass {
  display: grid; place-items: center; width: 40px; height: 40px; border-radius: 27%; color: var(--ink);
  background:
    radial-gradient(120% 70% at 50% 0%, rgba(255, 255, 255, 0.38), rgba(255, 255, 255, 0) 60%),
    linear-gradient(165deg, color-mix(in oklab, var(--a9) 82%, white), var(--a9) 50%, color-mix(in oklab, var(--a9) 78%, black));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--a9) 55%, black), inset 0 2px 0 -1px rgba(255, 255, 255, 0.5), 0 1px 2px rgba(0, 0, 0, 0.25);
}
.glass.sm { width: 34px; height: 34px; }

/* Focus cards: one number each, in its app's colour (FrameCard). */
.tosign { margin: 0 0 12px; }
.focus { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.focus .glass.sm { width: 30px; height: 30px; flex: none; }
.fn { color: var(--fg); font-size: 32px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; line-height: 1.1; }
.fcta { display: inline-flex; align-items: center; gap: 3px; color: color-mix(in oklab, var(--a9) 60%, var(--fg)); font-size: var(--text-sm); font-weight: 500; }

.cols { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
.left, .right { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.hero + .ph { margin-top: 18px; }

/* Support: a card per lane, the latest few messages in each. */
.lanes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.lanes .wide { grid-column: span 2; }
.licon { display: grid; place-items: center; width: 30px; height: 30px; flex: none; border-radius: 9px; background: color-mix(in oklab, var(--jade-9) 16%, transparent); color: var(--jade-11); }
.lcount { min-width: 22px; padding: 1px 7px; border-radius: 10px; background: color-mix(in oklab, var(--jade-9) 18%, transparent); color: var(--jade-11); font-weight: 600; text-align: center; font-variant-numeric: tabular-nums; }
.lcount[data-zero='true'] { background: var(--slate-a3); color: var(--fg-muted); }
.srow { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; border-radius: 10px; color: inherit; text-decoration: none; }
.srow + .srow { border-top: 1px solid var(--slate-a3); border-radius: 0 0 10px 10px; }
.srow:hover { background: var(--slate-a2); }
.ssrc { display: inline-flex; align-items: center; gap: 5px; }
.smeta { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.smeta b { min-width: 0; overflow: hidden; color: var(--fg); font-size: var(--text-sm); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.smeta span { flex: none; color: var(--fg-faint); font-size: var(--text-xs); }
.st { color: var(--fg-2); font-size: var(--text-base); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.sempty { margin: 0; padding: 10px; color: var(--fg-muted); font-size: var(--text-sm); }

/* Project changelogs: each project's latest entries, with pictures. */
.logs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.stale { padding: 1px 6px; border-radius: 6px; background: color-mix(in oklab, var(--amber-9) 15%, transparent); color: var(--amber-11); font-size: var(--text-xs); font-weight: 500; }
.lrow { display: flex; gap: 12px; align-items: center; padding: 4px; border-radius: 10px; color: inherit; text-decoration: none; }
.lrow:hover { background: var(--slate-a2); }
.lrow > :first-child { width: 96px; flex: none; }
.lt2 { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.lt2 b { color: var(--fg); font-size: var(--text-base); font-weight: 500; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lt2 span { color: var(--fg-muted); font-size: var(--text-sm); }
.lrow:hover b { text-decoration: underline; }

.btn.primary { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 32px; padding: 0 14px; border-radius: 8px; background: var(--indigo-9); color: #fff; font-size: var(--text-base); font-weight: 500; text-decoration: none; white-space: nowrap; }
.btn.primary:hover { background: var(--indigo-10); }
.btn.primary.sm { height: 28px; padding: 0 11px; font-size: var(--text-sm); }
/* The live vote. */
.vk { display: inline-flex; align-items: center; gap: 7px; color: var(--jade-11); font-weight: 500; }
.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--jade-9); box-shadow: 0 0 0 3px color-mix(in oklab, var(--jade-9) 25%, transparent); }
.vote :deep(.ft) { font-size: 19px; letter-spacing: -0.01em; }
.bars { display: flex; flex-direction: column; gap: 8px; }
.bar { display: grid; grid-template-columns: 80px minmax(0, 1fr) 40px; align-items: center; gap: 10px; font-size: var(--text-sm); }
.bl { color: var(--fg-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track { height: 8px; border-radius: 4px; background: var(--slate-a3); overflow: hidden; }
.track i { display: block; height: 100%; border-radius: 4px; }
.bp { color: var(--fg-muted); text-align: right; font-variant-numeric: tabular-nums; }
.vf { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--fg-muted); font-size: var(--text-sm); }

/* Picked for you: each task a framed card, the whole card one link. */
.picks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.pickl { display: flex; color: inherit; text-decoration: none; }
.pick { flex: 1; }
.pickl:hover .pick :deep(.fcard) { border-color: var(--slate-a7); }
.pick :deep(.ft) { font-weight: 500; }
/* The project's dot sits with its name, not the title (Gavin, Dec 11). */
.pdesc { display: inline-flex; align-items: center; gap: 6px; }
.pdesc i { width: 8px; height: 8px; border-radius: 3px; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; }
.pf { display: flex; align-items: center; justify-content: space-between; margin-top: auto; }
.price { color: var(--fg); font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.claim { color: var(--jade-11); font-size: var(--text-sm); font-weight: 500; }

/* Activity: a timeline with each project's colour. */
.spaced { margin-top: 10px; }
/* Activity: a row per change with its project's tab (icon and name in its colour). */
.arow { display: grid; grid-template-columns: 132px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 10px; color: inherit; text-decoration: none; }
.arow + .arow { border-top: 1px solid var(--slate-a3); border-radius: 0 0 10px 10px; }
.arow:hover { background: var(--slate-a2); }
.arow.rq { grid-template-columns: 132px minmax(0, 1fr) auto auto; }
.arow.rq .atext { text-decoration: none; }
.arow.rq .atext:hover { text-decoration: underline; }
[data-home-reviews] { margin-top: 12px; }
.sclaim { align-self: flex-start; margin-bottom: 4px; height: 22px; }
.ptab { display: inline-flex; align-items: center; gap: 6px; justify-self: start; max-width: 100%; height: 24px; padding: 0 9px 0 3px; overflow: hidden; border-radius: 7px;
  background: color-mix(in oklab, var(--a9) 14%, transparent); color: color-mix(in oklab, var(--a9) 55%, var(--fg)); font-size: var(--text-sm); font-weight: 500; white-space: nowrap; text-overflow: ellipsis; }
.pico { display: grid; place-items: center; width: 18px; height: 18px; flex: none; border-radius: 5px; color: var(--ink);
  background: linear-gradient(165deg, color-mix(in oklab, var(--a9) 82%, white), var(--a9) 50%, color-mix(in oklab, var(--a9) 78%, black)); }
.atext { min-width: 0; overflow: hidden; color: var(--fg); font-size: var(--text-base); text-overflow: ellipsis; white-space: nowrap; }
.awhen { color: var(--fg-faint); font-size: var(--text-sm); white-space: nowrap; }
.duo { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }

/* Right column cards. */
.unit { margin-left: 4px; color: var(--fg-muted); font-size: 0.5em; font-weight: 600; letter-spacing: 0.02em; }
.usd { margin-left: 8px; color: var(--fg-muted); font-size: var(--text-sm); font-weight: 400; }
.price .unit { font-size: 11px; }
.price.none { color: var(--fg-muted); font-size: var(--text-base); font-weight: 500; }
.tsub { color: var(--fg-2); font-size: var(--text-sm); }
.big { color: var(--fg); font-size: 30px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.split { display: flex; height: 10px; border-radius: 5px; overflow: hidden; gap: 2px; }
.split i { display: block; height: 100%; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--fg-muted); font-size: var(--text-sm); }
.legend i { display: inline-block; width: 8px; height: 8px; margin-right: 5px; border-radius: 2px; }
.runway { color: var(--fg-2); font-size: var(--text-sm); }
.vid { display: flex; gap: 12px; align-items: center; padding: 4px; border-radius: 10px; color: inherit; text-decoration: none; }
.vid:hover { background: var(--slate-a2); }
.thumb { position: relative; display: grid; place-items: center; width: 96px; height: 56px; flex: none; border-radius: 9px;
  background: radial-gradient(120% 90% at 30% 0%, color-mix(in oklab, var(--a9) 70%, white 10%), color-mix(in oklab, var(--a9) 55%, black) 80%); }
.play { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: rgba(0, 0, 0, 0.45); color: #fff; }
.thumb i { position: absolute; right: 5px; bottom: 4px; padding: 0 4px; border-radius: 4px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 10px; font-style: normal; }
.vt2 { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.vt2 b { color: var(--fg); font-size: var(--text-base); font-weight: 500; line-height: 1.35; }
.vt2 span { color: var(--fg-muted); font-size: var(--text-sm); }
.vid:hover b, .post:hover .xt { text-decoration: underline; }
.post { display: flex; flex-direction: column; gap: 4px; margin: 0 4px; padding: 10px 0 4px; border-top: 1px solid var(--slate-a3); color: inherit; text-decoration: none; }
.xh { display: flex; align-items: center; gap: 5px; color: var(--fg-muted); font-size: var(--text-sm); }
.xt { color: var(--fg-2); font-size: var(--text-base); line-height: 1.45; }
.call ul { display: flex; flex-direction: column; gap: 6px; margin: 0; padding-left: 16px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.5; }

@media (max-width: 1199px) { .focus { grid-template-columns: repeat(2, minmax(0, 1fr)); } .cols { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 1100px) { .lanes { grid-template-columns: repeat(2, minmax(0, 1fr)); } .lanes .wide { grid-column: auto; } .logs { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 760px) { .duo { grid-template-columns: minmax(0, 1fr); } .arow { grid-template-columns: minmax(0, 1fr); gap: 4px; } }
/* Phones: a review row stacks: the project and its claim button, then the title, then how long it's waited. */
@media (max-width: 760px) {
  .arow.rq { grid-template-columns: minmax(0, 1fr) auto; }
  .arow.rq .atext, .arow.rq .awhen { grid-column: 1 / -1; white-space: normal; }
  .arow.rq > :last-child { grid-row: 1; grid-column: 2; }
}
@media (max-width: 640px) { .picks, .logs, .lanes { grid-template-columns: minmax(0, 1fr); } .title { font-size: 26px; } .fn { font-size: 28px; } }
</style>
