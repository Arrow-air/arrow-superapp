<script setup lang="ts">
// The Work board (modules/growth/work.ts), at #/?s=work on the dashboard and
// #/growth/work. Members log work in any project or Arrow-wide upkeep,
// as an idea, under way or done; the weekly Senate review sets its AIP-004
// level and pays hours × rate in the person's USDC/ARROW blend, backs an idea
// up front, talks it over, or says not for now. Open to every signed-in member.
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Avatar from '../../modules/threads/Avatar.vue';
import '../../modules/growth/work.css';
import Icon from '../../frame/Icon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import Menu, { type MenuItem } from '../../frame/Menu.vue';
import { person } from '../../modules/threads/store';
import { remote } from '../../lib/backend';
import { batchOf, SAFE } from '../../modules/growth/payouts';
import { PLACES, arrowN, expect, money, nameOf, place, SOURCE_ICON, sourceText, split as splitOf } from '../../modules/growth/workView';
import { findProject, projects } from '../../frame/nav';
import {
  AIP004, ARROW_STEPS, ARROW_WIDE, KIND_HINT, KIND_LABEL, LEVELS, LEVEL_HINT, MIN_ARROW, RATE, STAGE_LABEL,
  beingPaid, needsEvidence, canPost, entryFor, isSample, loadWork, log, work,
  type Level, type Review, type WorkItem, type WorkKind, type WorkSource, type WorkStage,
} from '../../modules/growth/work';

const props = defineProps<{ embedded?: boolean }>();
const route = useRoute();
onMounted(() => {
  if (!props.embedded) document.title = 'Work board · Arrow';
  void loadWork();
});

// "Being paid": approved, or in a payout batch in the Safe queue (payouts.ts).
type Tab = 'waiting' | 'talk' | 'paying' | 'paid' | 'declined' | 'mine';
const TABS: { id: Tab; label: string }[] = [
  { id: 'waiting', label: 'For the next review' }, { id: 'talk', label: 'To talk over' }, { id: 'paying', label: 'Being paid' }, { id: 'paid', label: 'Paid' }, { id: 'declined', label: 'Not for now' }, { id: 'mine', label: 'Mine' },
];
const tab = ref<Tab>('waiting');
const where = ref('all');
const inTab = (w: WorkItem, t: Tab) => (t === 'mine' ? w.by === 'me' : t === 'paying' ? beingPaid(w) : w.review === t);
const payState = (w: WorkItem) => { const b = batchOf(w.batch); return w.review === 'queued' && b ? `In ${b.id} · ${b.signed.length} of ${SAFE.threshold} signed` : 'Approved'; };
const inWhere = (w: WorkItem) => where.value === 'all' || w.project === where.value;
const count = (t: Tab) => work.items.filter((w) => inTab(w, t) && inWhere(w)).length;
const rows = computed(() => work.items.filter((w) => inTab(w, tab.value) && inWhere(w)));

const usedPlaces = computed(() => PLACES.filter((x) => work.items.some((w) => w.project === x.id)));
const whereItems = computed<MenuItem[]>(() => [{ id: 'all', label: 'Every project', sep: true }, ...usedPlaces.value.map((x) => ({ id: x.id, label: x.label, dot: `var(--${x.accent}-9)` }))]);

const split = (hours: number, level: Level, pct: number) => { const p = splitOf(hours, level, pct); return `${money(p.usd)}: ${money(p.usdc)} USDC + ${arrowN(p.arrow)} ARROW`; };
const KINDS: WorkKind[] = ['upkeep', 'one-off', 'ongoing', 'project'];
const STAGES: WorkStage[] = ['planned', 'doing', 'done'];

// An entry opens in the slide-out pane (?work=G-7, WorkPeek.vue).
const router = useRouter();

// Logging something.
const logging = ref(false);
const blank = () => ({ title: '', body: '', project: ARROW_WIDE, kind: 'one-off' as WorkKind, stage: 'done' as WorkStage, hours: '' as string | number, suggest: null as Level | null, arrowPct: MIN_ARROW, expense: '' as string | number, expenseNote: '', source: null as WorkSource | null });
const draft = reactive(blank());
// "Log it" from a claim you finished (ClaimButton): upkeep, done, titled. On
// arrival, and when a Log it link is followed with the board already open.
function prefill() {
  if (typeof route.query.log !== 'string' || !canPost.value) return;
  const q = (k: string) => (typeof route.query[k] === 'string' ? route.query[k] as string : null);
  Object.assign(draft, blank(), { kind: 'upkeep', stage: 'done', project: q('in') ?? ARROW_WIDE, title: q('title') ?? '' });
  // What it was logged from, so the claim links here and it isn't logged twice (Gavin, Dec 15).
  const kind = q('log');
  if (q('ref') && (kind === 'review' || kind === 'support' || kind === 'thread')) draft.source = { kind, ref: q('ref')!, url: q('url'), label: q('from') };
  logging.value = true;
}
watch(() => [route.query.log, route.query.ref, route.query.title, canPost.value], prefill, { immediate: true });
/** Already on the board from the same thread, message or review. */
const already = computed(() => (draft.source ? entryFor(draft.source.kind, draft.source.ref) : null));
const canLog = computed(() => draft.title.trim().length > 3 && draft.body.trim().length > 10 && !already.value);
const num = (v: string | number) => (v === '' || Number(v) <= 0 ? null : Number(v));
const draftExpect = computed(() => expect({ hours: num(draft.hours), suggest: draft.suggest }));
async function submit() {
  if (!canLog.value || work.busy) return;
  const id = await log({
    title: draft.title.trim(), body: draft.body.trim(), project: draft.project, kind: draft.kind, stage: draft.stage,
    hours: num(draft.hours), suggest: draft.suggest, arrowPct: draft.arrowPct, expense: num(draft.expense), expenseNote: draft.expenseNote.trim(), source: draft.source,
  });
  if (!id) return; // the error shows above the form; the draft stays
  Object.assign(draft, blank());
  logging.value = false; tab.value = 'waiting'; where.value = 'all';
  void router.replace({ query: { ...route.query, log: undefined, title: undefined, in: undefined, ref: undefined, url: undefined, from: undefined, work: id } });
}
</script>

<template>
  <div class="gw" :class="embedded ? 'embedded' : 'view'" data-growth-work>
    <p v-if="remote && work.phase !== 'ready'" class="empty">{{ work.phase === 'error' ? `The board didn't load: ${work.error}` : 'Loading the board…' }}</p>
    <p v-else-if="work.unavailable" class="empty" data-work-unavailable>The Work board isn't set up on this server yet.</p>
    <template v-else-if="canPost">
      <div class="view-head">
        <div>
          <h1 class="view-title">Work board</h1>
          <p class="view-lede">Log work you've done or plan to do. The Senate reviews it weekly and pays at an <a :href="AIP004" target="_blank" rel="noopener">AIP-004</a> level; payment isn't guaranteed.</p>
        </div>
        <button v-if="canPost && !logging" class="btn primary" type="button" data-log-work @click="logging = true"><Icon name="plus" :size="14" />Log work</button>
      </div>
      <p v-if="work.error" class="err" role="alert" data-work-error>{{ work.error }}</p>

      <form v-if="logging" class="newwork" data-work-form @submit.prevent="submit">
        <div class="formtop">
          <h2 class="formhead">Log work</h2>
          <button class="formx" type="button" aria-label="Close the form" title="Close" data-work-close @click="logging = false">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <p v-if="draft.source" class="from" :class="{ dup: already }" data-work-source>
          <Icon :name="SOURCE_ICON[draft.source.kind]" :size="13" />
          <span v-if="already">Already logged from {{ sourceText(draft.source) }}, as <RouterLink :to="{ query: { s: 'work', work: already.id } }" data-work-dup>{{ already.id }}: {{ already.title }}</RouterLink>.</span>
          <span v-else>From <a v-if="draft.source.url" :href="draft.source.url" target="_blank" rel="noopener">{{ sourceText(draft.source) }}</a><template v-else>{{ sourceText(draft.source) }}</template>, so the claim links to this entry.</span>
          <button v-if="!already" type="button" class="link" data-work-unlink @click="draft.source = null">Unlink</button>
        </p>
        <label class="fld"><span>What you did or are doing</span><input v-model="draft.title" type="text" placeholder="Answered the Discord support backlog" required /></label>
        <label class="fld"><span>The problem, and what you did about it</span><textarea v-model="draft.body" rows="4" placeholder="What wasn't working, what you did, and where the team can see it: links, a PR, a write-up." required /></label>
        <div class="fld">
          <span>Where</span>
          <div class="chips" role="radiogroup" aria-label="Where">
            <button v-for="x in PLACES" :key="x.id" type="button" role="radio" class="chip" :aria-checked="draft.project === x.id" :style="{ '--c': `var(--${x.accent}-9)` }" :data-work-place="x.id" @click="draft.project = x.id">
              <i class="dot" />{{ x.label }}
            </button>
          </div>
        </div>
        <div class="two">
          <div class="fld">
            <span>Kind</span>
            <div class="seg" role="radiogroup" aria-label="Kind">
              <button v-for="k in KINDS" :key="k" type="button" role="radio" :title="KIND_HINT[k]" :aria-checked="draft.kind === k" @click="draft.kind = k">{{ KIND_LABEL[k] }}</button>
            </div>
          </div>
          <div class="fld">
            <span>Where it's at</span>
            <div class="seg" role="radiogroup" aria-label="Where it's at">
              <button v-for="s in STAGES" :key="s" type="button" role="radio" :aria-checked="draft.stage === s" @click="draft.stage = s">{{ STAGE_LABEL[s] }}</button>
            </div>
          </div>
        </div>
        <div class="two">
          <label class="fld"><span>Hours, so far or expected</span><input v-model="draft.hours" type="number" min="0" step="0.5" inputmode="decimal" placeholder="4" data-work-hours /></label>
          <div class="fld">
            <span>The level you'd suggest <i>optional, the Senate sets it</i></span>
            <div class="seg" role="radiogroup" aria-label="Suggested level">
              <button v-for="l in LEVELS" :key="l" type="button" role="radio" :title="`${LEVEL_HINT[l]}: $${RATE[l]} an hour`" :aria-checked="draft.suggest === l" :data-suggest="l" @click="draft.suggest = draft.suggest === l ? null : l">{{ l }}</button>
            </div>
          </div>
        </div>
        <div class="two">
          <label class="fld"><span>Paid in ARROW <i>the rest in USDC; the ARROW part counts ×1.5</i></span>
            <select v-model.number="draft.arrowPct" data-work-blend><option v-for="p in ARROW_STEPS" :key="p" :value="p">{{ p }}% ARROW{{ p === 100 ? '' : ` · ${100 - p}% USDC` }}</option></select>
          </label>
          <label class="fld"><span>Expenses, USD <i>optional: tokens, credits, parts</i></span><input v-model="draft.expense" type="number" min="0" step="1" inputmode="decimal" placeholder="0" data-work-expense /></label>
        </div>
        <label v-if="num(draft.expense)" class="fld"><span>What the expenses were for, and a receipt link</span><input v-model="draft.expenseNote" type="text" placeholder="Claude API tokens for the log analysis, receipt: …" /></label>
        <p class="expect" data-work-expect>
          <template v-if="draftExpect"><b>{{ draftExpect }}</b><template v-if="draft.suggest && num(draft.hours)">, paid {{ split(num(draft.hours)!, draft.suggest, draft.arrowPct) }}</template>. </template>
          Levels pay {{ LEVELS.map((l) => `$${RATE[l]}`).join(', ') }} an hour (1 to 5). No guarantee of payment: the weekly review decides.
        </p>
        <div class="formacts">
          <button class="btn primary" type="submit" :disabled="!canLog || work.busy">Log it</button>
          <button class="btn" type="button" @click="logging = false">Cancel</button>
        </div>
      </form>

      <div class="tabbar">
        <nav class="tabs" aria-label="Filter">
          <button v-for="t in TABS" :key="t.id" type="button" :aria-pressed="tab === t.id" :data-work-tab="t.id" @click="tab = t.id">{{ t.label }} <span class="tn">{{ count(t.id) }}</span></button>
        </nav>
        <!-- Every project by default; one at a time from the menu (Gavin, Dec 14). -->
        <Menu class="where" :items="whereItems" :current="where" align="end" @select="where = $event">
          <template #trigger="{ open, toggle }">
            <button class="wbtn" type="button" aria-haspopup="menu" :aria-expanded="open" data-work-where @click="toggle">
              <i v-if="where !== 'all'" class="dot" :style="{ background: `var(--${place(where).accent}-9)` }" />{{ where === 'all' ? 'Every project' : place(where).label }}<Icon name="chevrons-v" :size="12" />
            </button>
          </template>
        </Menu>
      </div>
      <!-- A ledger, each row led by the person (Gavin, Dec 14: "I like the ledger ... and the person led"). -->
      <div v-if="rows.length" class="ledger" role="table" aria-label="Work entries" data-work-ledger>
        <div class="lrow lhead" role="row"><span role="columnheader" class="c-work">Work</span><span role="columnheader">Stage</span><span role="columnheader" class="num">Hours</span><span role="columnheader" class="num">Worth</span></div>
        <RouterLink v-for="w in rows" :key="w.id" class="lrow head" :class="{ on: route.query.work === w.id }" role="row" :to="{ query: { ...route.query, work: w.id } }" :data-work="w.id" :data-sample="isSample(w) || undefined">
          <span class="c-work" role="cell">
            <span class="ttlrow"><Avatar :id="w.by" :size="22" class="lav" /><span class="ttl">{{ w.title }}</span></span>
            <span class="meta">
              <span class="who">{{ nameOf(w.by) }}</span>
              <span class="proj"><i :style="{ background: `var(--${place(w.project).accent}-9)` }" />{{ place(w.project).label }}</span>
              <span>{{ KIND_LABEL[w.kind] }}</span>
              <span v-if="needsEvidence(w)" class="noev" data-no-evidence title="Done, with nothing linked to show it"><Icon name="alert" :size="12" />No evidence</span>
            </span>
          </span>
          <span class="c-stage" role="cell">
            <!-- A backed idea just says Backed; once under way or done, Backed sits under the stage. -->
            <span v-if="!(w.backed && w.stage === 'planned')" class="stage" :data-stage="w.stage">{{ STAGE_LABEL[w.stage] }}</span>
            <span v-if="w.backed" class="backed" data-backed>Backed</span>
          </span>
          <span class="num c-hrs" role="cell">{{ w.hours ? `${w.hours} h` : '–' }}<small v-if="w.expense">+ {{ money(w.expense) }}</small></span>
          <span class="num c-worth" role="cell">
            <template v-if="w.paid"><b>{{ money(w.paid.usdc) }} + {{ arrowN(w.paid.arrow) }} ARROW</b><small v-if="beingPaid(w)" class="paying">{{ payState(w) }}</small><small v-else>Paid · level {{ w.paid.level }}</small></template>
            <template v-else-if="w.hours && w.suggest"><b>≈ {{ money(w.hours * RATE[w.suggest]) }}</b><small>level {{ w.suggest }}</small></template>
            <template v-else-if="w.hours"><b>{{ money(w.hours * RATE[1]) }}–{{ money(w.hours * RATE[5]) }}</b><small>by level</small></template>
            <template v-else><small>No hours yet</small></template>
          </span>
        </RouterLink>
      </div>
      <p v-else class="empty">{{ tab === 'mine' ? 'You haven\'t logged anything yet.' : tab === 'waiting' ? 'Nothing waiting for the next review.' : `Nothing ${TABS.find((t) => t.id === tab)!.label.toLowerCase()}.` }}</p>
    </template>

    <div v-else class="locked" data-work-locked>
      <span class="tile"><Icon name="padlock" :size="20" /></span>
      <h1 class="view-title">Work board</h1>
      <p>Where contributors log work for Arrow and the weekly Senate review pays for it after the fact, at an AIP-004 level. Sign in to see it and log your own work.</p>
    </div>
  </div>
</template>

<style scoped>
.gw { max-width: 1100px; }
.newwork { max-width: 900px; }
.view-lede { max-width: none; }
.view-lede a { color: var(--link); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid var(--field-line, var(--slate-a6)); border-radius: 14px; background: var(--field-bg, var(--slate-a3)); color: var(--fg-2); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.chip:hover { border-color: var(--slate-a7); color: var(--fg); }
.chip[aria-checked='true'] { border-color: color-mix(in oklab, var(--c, var(--fg)) 75%, transparent); background: color-mix(in oklab, var(--c, var(--fg)) 22%, transparent); color: var(--fg); font-weight: 500; }
.chip .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--c); }
.tabbar { display: flex; align-items: flex-end; gap: 16px; margin: 0 0 6px; border-bottom: 1px solid var(--slate-a3); }
.tabbar .tabs { flex: 1; min-width: 0; margin: 0; border-bottom: 0; }
.where { flex: none; margin-bottom: 6px; }
.wbtn { display: inline-flex; align-items: center; gap: 7px; height: 28px; padding: 0 9px; border: 1px solid var(--slate-a5); border-radius: 7px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.wbtn:hover, .wbtn[aria-expanded='true'] { border-color: var(--slate-a7); color: var(--fg); }
.wbtn .dot { width: 7px; height: 7px; border-radius: 50%; }
.fld select { width: 100%; height: 38px; padding: 0 10px; border: 1px solid var(--field-line); border-radius: 8px; background: var(--field-bg); color: var(--fg); font: inherit; font-size: var(--text-base); }
.fld select:hover { border-color: var(--slate-a8); }
.fld select:focus { outline: none; border-color: var(--indigo-9); }
.expect { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.55; }
.expect b { color: var(--fg); font-weight: 500; }
.backed { display: inline-flex; align-items: center; gap: 4px; color: var(--jade-11); }
.seg small { color: var(--fg-faint); font-size: var(--text-xs); }
.tick { display: inline-flex; align-items: center; gap: 6px; color: var(--fg-2); font-size: var(--text-sm); }
/* Log work level with the title, not floating beside the lede (Gavin, Dec 17). */
.view-head { align-items: flex-start; }
.view-head .btn { flex: none; white-space: nowrap; }
.from { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 9px 12px; border: 1px solid var(--slate-a4); border-radius: 8px; background: var(--slate-a2); color: var(--fg-2); font-size: var(--text-sm); }
.from > :first-child { flex: none; margin-top: 3px; }
.from > span { flex: 1; min-width: 0; }
.from a { color: var(--link); }
.from .link { flex: none; padding: 0; border: 0; background: none; color: var(--fg-muted); font: inherit; cursor: pointer; }
.from .link:hover { color: var(--fg); }
.from.dup { border-color: var(--amber-a6); background: var(--amber-a2); color: var(--fg); }
.err { margin: -8px 0 16px; color: var(--red-11); font-size: var(--text-base); }

/* The form reads as a form (Gavin, Dec 17: "too dark and dingy"): fields sit
   raised on the card, not sunk into it; labels in full colour; the chosen
   option in each group in indigo. */
/* Dec 17, second pass ("still more contrast, a lighter background"): the
   card a step lighter than the page, the fields set into it. Light theme:
   an off-white card, white fields. */
.newwork { --form-bg: var(--slate-4); --field-bg: var(--slate-2); --field-line: var(--slate-7);
  display: flex; flex-direction: column; gap: 16px; margin: 0 0 22px; padding: 20px; border: 1px solid var(--slate-6); border-radius: 12px; background: var(--form-bg); }
:global(:root[data-theme='light']) .newwork { --form-bg: var(--slate-2); --field-bg: #fff; --field-line: var(--slate-7); }
@media (prefers-color-scheme: light) { :global(:root[data-theme='system']) .newwork { --form-bg: var(--slate-2); --field-bg: #fff; --field-line: var(--slate-7); } }
.formtop { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: -4px -6px -4px 0; }
.formx { display: inline-grid; place-items: center; flex: none; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 7px; background: none; color: var(--fg-muted); cursor: pointer; }
.formx:hover { background: var(--slate-a4); color: var(--fg); }
.formx:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.formx svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
.formhead { margin: 0; color: var(--fg); font-size: var(--text-md); font-weight: 600; }
.fld { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.fld > span { color: var(--fg); font-size: var(--text-sm); font-weight: 500; }
.fld i { color: var(--fg-muted); font-style: normal; font-weight: 400; }
.fld input, .fld textarea { width: 100%; padding: 9px 11px; border: 1px solid var(--field-line); border-radius: 8px; background: var(--field-bg); color: var(--fg); font: inherit; font-size: var(--text-base); resize: vertical; }
.fld input::placeholder, .fld textarea::placeholder { color: var(--fg-faint); opacity: 1; }
.fld input:hover, .fld textarea:hover { border-color: var(--slate-a8); }
.fld input:focus, .fld textarea:focus { outline: none; border-color: var(--indigo-9); }
.fld.inline { flex-direction: row; align-items: center; gap: 8px; }
.fld.inline input { width: 110px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border: 1px solid var(--field-line, var(--slate-a6)); border-radius: 8px; background: var(--field-bg, var(--slate-a3)); align-self: flex-start; }
.seg button { height: 30px; padding: 0 12px; border: 1px solid transparent; border-radius: 6px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-base); cursor: pointer; }
.seg button:hover { background: var(--slate-a3); color: var(--fg); }
.seg button[aria-checked='true'] { border-color: var(--indigo-8); background: var(--indigo-a4); color: var(--fg); font-weight: 500; }
.formacts { padding-top: 14px; border-top: 1px solid var(--slate-a5); }
.formacts, .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.tabs { display: flex; flex-wrap: wrap; gap: 4px 22px; margin: 0 0 6px; border-bottom: 1px solid var(--slate-a3); }
.tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 8px 0 10px; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-md); cursor: pointer; }
.tabs button:hover { color: var(--fg); }
.tabs button[aria-pressed='true'] { border-bottom-color: var(--fg); color: var(--fg); }
.tn { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--slate-a3); font-size: var(--text-xs); font-weight: 500; }
[aria-pressed='true'] .tn { background: var(--slate-a4); }

/* The ledger (Gavin, Dec 14). */
.ledger { margin: 14px 0 0; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); overflow: hidden; }
.lrow { display: grid; grid-template-columns: minmax(0, 1fr) 120px 84px 200px; align-items: stretch; }
/* Each cell its own padding, with a line between columns (Gavin, Dec 14). */
.lrow > * { display: flex; flex-direction: column; justify-content: flex-start; min-width: 0; padding: 12px 16px; }
.lrow > * + * { border-left: 1px solid var(--slate-a3); }
.lrow + .lrow { border-top: 1px solid var(--slate-a4); }
/* Every other row a shade lighter (Gavin, Dec 14). */
.lhead > * { padding-block: 8px; }
/* The header row its own band (Gavin, Dec 17: "the top bar blends into the items"). */
.lhead { background: var(--slate-a3); color: var(--fg-2); font-size: var(--text-xs); font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.lhead + .lrow { border-top: 1px solid var(--slate-a5); }
.head { color: inherit; text-decoration: none; cursor: pointer; }
.lrow.head:nth-child(odd) { background: color-mix(in oklab, var(--slate-a2) 50%, transparent); }
.lrow.head:hover { background: var(--slate-a3); }
.lrow.head.on { background: var(--slate-a4); box-shadow: inset 2px 0 0 var(--fg-2); }
.head:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--focus-ring); }
/* The person's picture on the title's line, the details under the title
   (Gavin, Dec 17: "the first line should have both the profile image and title"). */
/* Every cell top-aligned, so a row reads straight across from its title (Gavin, Dec 17). */
.lrow > .c-work { gap: 4px; }
.ttlrow { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.lav { flex: none; }
.c-work > .meta { padding-left: 32px; }
/* A long title wraps to a second line before it is cut. */
.ttl { display: -webkit-box; overflow: hidden; color: var(--fg); font-size: var(--text-md); font-weight: 500; line-height: 22px; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.proj { display: inline-flex; align-items: center; gap: 5px; }
.proj i { width: 7px; height: 7px; border-radius: 50%; }
/* Stage as a status pill, its colour from the stage (Gavin, Dec 17, option 3):
   idea grey, in progress blue, done green; Backed its own outlined badge. */
.c-stage { display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 5px; font-size: var(--text-sm); }
.c-stage .stage { display: inline-flex; align-items: center; height: 22px; padding: 0 7px; border-radius: 5px; background: var(--slate-a3); color: var(--fg-2); font-size: var(--text-xs); font-weight: 500; white-space: nowrap; }
.c-stage .stage::before { display: none; }
.c-stage .stage[data-stage='doing'] { background: var(--blue-a3); color: var(--blue-11); }
.c-stage .stage[data-stage='done'] { background: var(--jade-a3); color: var(--jade-11); }
.c-stage .backed { height: 18px; padding: 0 6px; border: 1px solid var(--jade-a6); border-radius: 5px; color: var(--jade-11); font-size: var(--text-xs); }
.c-stage .backed:first-child { height: 22px; padding: 0 7px; }
.lrow > .num { align-items: flex-end; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.c-hrs { display: flex; flex-direction: column; color: var(--fg-2); font-size: var(--text-sm); }
.c-worth { display: flex; flex-direction: column; gap: 1px; }
.c-worth b { color: var(--fg); font-size: var(--text-base); font-weight: 500; }
.num small { color: var(--fg-faint); font-size: var(--text-xs); }
.num small.paying { color: var(--plum-11); }
/* Quiet: a small amber mark, the words in grey (a dot reads as a project). */
.meta .noev { display: inline-flex; align-items: center; gap: 5px; }
.meta .noev > :first-child { color: var(--amber-11); }
@media (max-width: 720px) {
  /* One width for Worth on every row, so the column line runs straight. */
  .lrow { grid-template-columns: minmax(0, 1fr) 116px; }
  .lrow > * { padding-inline: 12px; }
  .lhead, .c-stage, .c-hrs { display: none; }
  /* The tabs keep to one row and scroll sideways, the project menu beside them. */
  .tabbar .tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-bottom: 1px; }
  .tabbar .tabs button { flex: none; }
  /* The lock stays on the note's first line. */
    }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--fg-muted); font-size: var(--text-sm); }
.who { display: inline-flex; align-items: center; gap: 5px; color: var(--fg-2); }
.stage::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: var(--fg-faint); vertical-align: 1px; }
.stage[data-stage='doing']::before { background: var(--status-upcoming); }
.stage[data-stage='done']::before { background: var(--status-current); }

.empty { margin: 24px 8px; color: var(--fg-muted); }

.locked { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; max-width: 520px; padding-top: 48px; }
.locked .tile { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--slate-a3); color: var(--fg-2); }
.locked p { margin: 0; color: var(--fg-muted); line-height: 1.6; }

@media (max-width: 600px) { .two { grid-template-columns: 1fr; } .view-head { flex-direction: column; align-items: flex-start; } }
</style>
