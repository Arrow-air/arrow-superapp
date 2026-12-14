<script setup lang="ts">
// The Work board (modules/growth/work.ts), at #/?s=work on the dashboard and
// #/growth/work. Trusted members log work in any project or Arrow-wide upkeep,
// as an idea, under way or done; the weekly Senate review sets its AIP-004
// level and pays hours × rate in the person's USDC/ARROW blend, backs an idea
// up front, talks it over, or says not for now. Trusted circle only, for now.
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import Avatar from '../../modules/threads/Avatar.vue';
import Icon from '../../frame/Icon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import Menu, { type MenuItem } from '../../frame/Menu.vue';
import { person } from '../../modules/threads/store';
import { remote } from '../../lib/backend';
import { arrowRate, usd as usdExact } from '../../lib/prices';
import { findProject, projects } from '../../frame/nav';
import {
  AIP004, ARROW_STEPS, ARROW_WIDE, KIND_HINT, KIND_LABEL, LEVELS, LEVEL_HINT, MIN_ARROW, RATE, REVIEW_LABEL, STAGE_LABEL,
  back, canRead, decline, isSample, loadWork, log, pay, payout, senate, setPublic, talk, trusted, update, work,
  type Level, type Review, type WorkItem, type WorkKind, type WorkStage,
} from '../../modules/growth/work';

const props = defineProps<{ embedded?: boolean }>();
const route = useRoute();
onMounted(() => {
  if (!props.embedded) document.title = 'Work board · Arrow';
  void loadWork();
  // "Log it" from a claim you finished (ClaimButton): upkeep, done, titled.
  if (typeof route.query.log === 'string' && trusted.value) {
    Object.assign(draft, { kind: 'upkeep', stage: 'done', project: typeof route.query.in === 'string' ? route.query.in : ARROW_WIDE, title: typeof route.query.title === 'string' ? route.query.title : '' });
    logging.value = true;
  }
});

type Tab = Review | 'mine';
const TABS: { id: Tab; label: string }[] = [
  { id: 'waiting', label: 'For the next review' }, { id: 'talk', label: 'To talk over' }, { id: 'paid', label: 'Paid' }, { id: 'declined', label: 'Not for now' }, { id: 'mine', label: 'Mine' },
];
const tab = ref<Tab>('waiting');
const where = ref('all');
const inTab = (w: WorkItem, t: Tab) => (t === 'mine' ? w.by === 'me' : w.review === t);
const inWhere = (w: WorkItem) => where.value === 'all' || w.project === where.value;
const count = (t: Tab) => work.items.filter((w) => inTab(w, t) && inWhere(w)).length;
const rows = computed(() => work.items.filter((w) => inTab(w, tab.value) && inWhere(w)));

// Projects: Arrow-wide first, then each project; the filter shows only those with entries.
const PLACES = [{ id: ARROW_WIDE, label: 'Arrow-wide', accent: 'indigo', icon: 'grid' }, ...projects.map((p) => ({ id: p.id, label: p.short ?? p.label.replace('Arrow ', ''), accent: p.accent, icon: p.icon }))];
const place = (id: string) => PLACES.find((x) => x.id === id) ?? PLACES[0];
const usedPlaces = computed(() => PLACES.filter((x) => work.items.some((w) => w.project === x.id)));
const whereItems = computed<MenuItem[]>(() => [{ id: 'all', label: 'Every project', sep: true }, ...usedPlaces.value.map((x) => ({ id: x.id, label: x.label, dot: `var(--${x.accent}-9)` }))]);

const name = (id: string) => (id === 'me' ? 'You' : id === 'senate' ? 'Senate review' : person(id)?.name ?? 'Someone');
const money = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const arrowN = (v: number) => Math.round(v).toLocaleString('en-US');
const price = computed(() => arrowRate.value.usd);
const priceNote = computed(() => `ARROW at ${usdExact(price.value)}${arrowRate.value.kind === 'policy' ? ' (AIP-010 policy rate)' : ' market price'}, ×1.5 on the ARROW part`);
/** "$102 → $81.60 USDC + 291 ARROW". */
const split = (hours: number, level: Level, pct: number) => { const p = payout(hours, level, pct, price.value); return `${money(p.usd)}: ${money(Math.round(p.usdc * 100) / 100)} USDC + ${arrowN(p.arrow)} ARROW`; };
/** What an entry might come to: at its suggested level, else the span of levels. */
function expect(w: { hours: number | null; suggest: Level | null; arrowPct: number }) {
  if (!w.hours) return '';
  if (w.suggest) return `≈ ${money(w.hours * RATE[w.suggest])} at level ${w.suggest}`;
  return `${money(w.hours * RATE[1])}–${money(w.hours * RATE[5])} by level`;
}
const KINDS: WorkKind[] = ['upkeep', 'one-off', 'ongoing', 'project'];
const STAGES: WorkStage[] = ['planned', 'doing', 'done'];

// One entry open at a time.
const openId = ref('');
const toggle = (w: WorkItem) => {
  openId.value = openId.value === w.id ? '' : w.id;
  Object.assign(edit, { text: '', stage: w.stage, hours: w.hours ?? '', level: w.suggest ?? 2, payHours: w.hours ?? '', expenses: !!w.expense, note: '' });
};
const edit = reactive({ text: '', stage: 'planned' as WorkStage, hours: '' as string | number, level: 2 as Level, payHours: '' as string | number, expenses: true, note: '' });

// Logging something.
const logging = ref(false);
const blank = () => ({ title: '', body: '', project: ARROW_WIDE, kind: 'one-off' as WorkKind, stage: 'done' as WorkStage, hours: '' as string | number, suggest: null as Level | null, arrowPct: MIN_ARROW, expense: '' as string | number, expenseNote: '' });
const draft = reactive(blank());
const canLog = computed(() => draft.title.trim().length > 3 && draft.body.trim().length > 10);
const num = (v: string | number) => (v === '' || Number(v) <= 0 ? null : Number(v));
const draftExpect = computed(() => expect({ hours: num(draft.hours), suggest: draft.suggest, arrowPct: draft.arrowPct }));
async function submit() {
  if (!canLog.value || work.busy) return;
  const id = await log({
    title: draft.title.trim(), body: draft.body.trim(), project: draft.project, kind: draft.kind, stage: draft.stage,
    hours: num(draft.hours), suggest: draft.suggest, arrowPct: draft.arrowPct, expense: num(draft.expense), expenseNote: draft.expenseNote.trim(),
  });
  if (!id) return; // the error shows above the form; the draft stays
  Object.assign(draft, blank());
  logging.value = false; tab.value = 'waiting'; where.value = 'all'; openId.value = '';
  const w = work.items.find((x) => x.id === id); if (w) toggle(w);
}
const saveUpdate = async (w: WorkItem) => { if (await update(w.id, edit.text, edit.stage, num(edit.hours))) { edit.text = ''; tab.value = 'waiting'; } };
const doPay = async (w: WorkItem) => { const h = num(edit.payHours); if (h && await pay(w.id, edit.level, h, price.value, edit.expenses, edit.note)) { tab.value = 'paid'; edit.note = ''; } };
const doTalk = async (w: WorkItem) => { if (edit.note.trim() && await talk(w.id, edit.note)) { tab.value = 'talk'; edit.note = ''; } };
const doDecline = async (w: WorkItem) => { if (edit.note.trim() && await decline(w.id, edit.note)) { tab.value = 'declined'; edit.note = ''; } };
const doBack = async (w: WorkItem) => { if (await back(w.id, edit.note)) edit.note = ''; };
const flipPublic = () => setPublic(!work.public);
</script>

<template>
  <div class="gw" :class="embedded ? 'embedded' : 'view'" data-growth-work>
    <p v-if="remote && work.phase !== 'ready'" class="empty">{{ work.phase === 'error' ? `The board didn't load: ${work.error}` : 'Loading the board…' }}</p>
    <p v-else-if="work.unavailable" class="empty" data-work-unavailable>The Work board isn't set up on this server yet.</p>
    <template v-else-if="canRead">
      <div class="view-head">
        <div>
          <h1 class="view-title">Work board</h1>
          <p class="view-lede">Log what you're working on or did for Arrow, in any project or the shared upkeep: an idea, something under way, or done. Each week the Senate review looks at what's new and pays for good work after the fact, at an <a :href="AIP004" target="_blank" rel="noopener">AIP-004</a> level for the hours. There's no guarantee of payment, so propose ideas early: the review can back one before you start.</p>
        </div>
        <button v-if="trusted && !logging" class="btn primary" type="button" data-log-work @click="logging = true"><Icon name="plus" :size="14" />Log work</button>
      </div>
      <p class="trial" data-trial>
        <template v-if="work.public"><Icon name="globe" :size="13" />Open to everyone. Logging stays with the trusted circle.</template>
        <template v-else><Icon name="padlock" :size="13" />Only the trusted circle sees this while we try it out. It opens to wider circles once the process settles.</template>
        <button v-if="remote && senate" class="link" type="button" :disabled="work.busy" data-set-public @click="flipPublic">{{ work.public ? 'Make it trusted-circle only' : 'Open it to everyone' }}</button>
      </p>
      <p v-if="work.error" class="err" role="alert" data-work-error>{{ work.error }}</p>

      <form v-if="logging" class="newwork" data-work-form @submit.prevent="submit">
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
      <ul v-if="rows.length" class="list">
        <li v-for="w in rows" :key="w.id" class="row" :class="{ on: openId === w.id }" :data-work="w.id">
          <button class="head" type="button" :aria-expanded="openId === w.id" @click="toggle(w)">
            <span class="ttl"><span class="ptab" :style="{ '--c': `var(--${place(w.project).accent}-9)` }"><AppIcon v-if="w.project !== ARROW_WIDE" :app="w.project" :icon="findProject(w.project)?.icon ?? 'grid'" :size="11" /><Icon v-else name="grid" :size="11" />{{ place(w.project).label }}</span>{{ w.title }}</span>
            <span class="meta">
              <span class="who"><Avatar :id="w.by" :size="16" />{{ name(w.by) }}</span>
              <span class="stage" :data-stage="w.stage">{{ STAGE_LABEL[w.stage] }}</span>
              <span>{{ KIND_LABEL[w.kind] }}</span>
              <span v-if="w.hours">{{ w.hours }} h</span>
              <span v-if="w.expense">+ {{ money(w.expense) }} expenses</span>
              <span v-if="w.backed" class="backed" data-backed><Icon name="check-circle" :size="12" />Backed</span>
              <span v-if="isSample(w)" class="sample">Sample</span>
            </span>
            <span class="val">
              <template v-if="w.paid"><b>Level {{ w.paid.level }}</b>{{ money(w.paid.usdc) }} + {{ arrowN(w.paid.arrow) }} ARROW</template>
              <template v-else-if="expect(w)">{{ expect(w) }}</template>
            </span>
          </button>
          <div v-if="openId === w.id" class="more">
            <p class="body">{{ w.body }}</p>
            <p class="facts">Logged {{ w.at }} · {{ REVIEW_LABEL[w.review] }} · {{ w.arrowPct }}% in ARROW<template v-if="w.expense"> · expenses {{ money(w.expense) }}{{ w.expenseNote ? `: ${w.expenseNote}` : '' }}</template></p>
            <ol v-if="w.updates.length" class="updates">
              <li v-for="(u, i) in w.updates" :key="i" :class="{ senate: u.senate }"><b>{{ name(u.by) }}</b> <span>{{ u.at }}</span><p>{{ u.text }}</p></li>
            </ol>

            <!-- The person doing it: a note, where it's got to, and the hours. -->
            <div v-if="trusted && w.by === 'me' && w.review !== 'paid'" class="box" data-update>
              <label class="fld"><span>Update</span><textarea v-model="edit.text" rows="2" placeholder="Progress, links, or a reply to the review." /></label>
              <div class="acts">
                <div class="seg" role="radiogroup" aria-label="Where it's at">
                  <button v-for="s in STAGES" :key="s" type="button" role="radio" :aria-checked="edit.stage === s" @click="edit.stage = s">{{ STAGE_LABEL[s] }}</button>
                </div>
                <label class="fld inline"><span>Hours</span><input v-model="edit.hours" type="number" min="0" step="0.5" /></label>
                <button class="btn primary" type="button" :disabled="work.busy || (!edit.text.trim() && edit.stage === w.stage && num(edit.hours) === w.hours)" data-save-update @click="saveUpdate(w)">Save update</button>
              </div>
            </div>

            <!-- The Senate review: set the level and pay, back it, talk it over, or not for now. -->
            <div v-if="senate && w.review !== 'paid'" class="box" data-review>
              <div class="acts">
                <div class="fld">
                  <span>Level</span>
                  <div class="seg" role="radiogroup" aria-label="Level">
                    <button v-for="l in LEVELS" :key="l" type="button" role="radio" :title="LEVEL_HINT[l]" :aria-checked="edit.level === l" :data-level="l" @click="edit.level = l">{{ l }} <small>${{ RATE[l] }}</small></button>
                  </div>
                </div>
                <label class="fld inline"><span>Hours</span><input v-model="edit.payHours" type="number" min="0" step="0.5" data-pay-hours /></label>
                <label v-if="w.expense" class="tick"><input v-model="edit.expenses" type="checkbox" />Repay {{ money(w.expense) }} expenses</label>
              </div>
              <p v-if="num(edit.payHours)" class="expect" data-pay-sum>
                {{ LEVEL_HINT[edit.level] }}: {{ num(edit.payHours) }} h × ${{ RATE[edit.level] }} = <b>{{ split(num(edit.payHours)!, edit.level, w.arrowPct) }}</b><template v-if="w.expense && edit.expenses">, plus {{ money(w.expense) }} expenses</template>. {{ priceNote }}.
              </p>
              <label class="fld"><span>Review note <i>sent with any of these; needed to talk over or decline</i></span><textarea v-model="edit.note" rows="2" placeholder="What the review decided, or what to talk over." /></label>
              <div class="acts">
                <button class="btn primary" type="button" :disabled="work.busy || !num(edit.payHours)" data-pay @click="doPay(w)">Pay</button>
                <button v-if="!w.backed" class="btn" type="button" :disabled="work.busy" data-back @click="doBack(w)">Back it</button>
                <button class="btn" type="button" :disabled="work.busy || !edit.note.trim()" data-talk @click="doTalk(w)">Talk it over</button>
                <button v-if="w.review !== 'declined'" class="btn" type="button" :disabled="work.busy || !edit.note.trim()" data-decline @click="doDecline(w)">Not for now</button>
              </div>
            </div>
          </div>
        </li>
      </ul>
      <p v-else class="empty">{{ tab === 'mine' ? 'You haven\'t logged anything yet.' : tab === 'waiting' ? 'Nothing waiting for the next review.' : `Nothing ${TABS.find((t) => t.id === tab)!.label.toLowerCase()}.` }}</p>
    </template>

    <div v-else class="locked" data-work-locked>
      <span class="tile"><Icon name="padlock" :size="20" /></span>
      <h1 class="view-title">Work board</h1>
      <p>Where contributors log work for Arrow and the weekly Senate review pays for it after the fact, at an AIP-004 level. It's open to the trusted circle while the team tries it out, and opens to wider circles once the process settles.</p>
    </div>
  </div>
</template>

<style scoped>
.gw { max-width: 900px; }
.view-lede a { color: var(--link); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid var(--slate-a5); border-radius: 14px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.chip:hover { border-color: var(--slate-a7); color: var(--fg); }
.chip[aria-checked='true'] { border-color: color-mix(in oklab, var(--c, var(--fg)) 60%, transparent); background: color-mix(in oklab, var(--c, var(--fg)) 14%, transparent); color: var(--fg); }
.chip .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--c); }
.tabbar { display: flex; align-items: flex-end; gap: 16px; margin: 0 0 6px; border-bottom: 1px solid var(--slate-a3); }
.tabbar .tabs { flex: 1; min-width: 0; margin: 0; border-bottom: 0; }
.where { flex: none; margin-bottom: 6px; }
.wbtn { display: inline-flex; align-items: center; gap: 7px; height: 28px; padding: 0 9px; border: 1px solid var(--slate-a5); border-radius: 7px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.wbtn:hover, .wbtn[aria-expanded='true'] { border-color: var(--slate-a7); color: var(--fg); }
.wbtn .dot { width: 7px; height: 7px; border-radius: 50%; }
.fld select { width: 100%; height: 38px; padding: 0 10px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--bg); color: var(--fg); font: inherit; font-size: var(--text-base); }
.expect { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.55; }
.expect b { color: var(--fg); font-weight: 500; }
.ptab { display: inline-flex; align-items: center; gap: 5px; margin-right: 9px; padding: 1px 7px; border-radius: 5px; background: color-mix(in oklab, var(--c) 18%, transparent); color: color-mix(in oklab, var(--c) 55%, var(--fg)); font-size: var(--text-xs); font-weight: 500; vertical-align: 2px; }
.backed { display: inline-flex; align-items: center; gap: 4px; color: var(--jade-11); }
.val b { display: block; color: var(--fg); font-weight: 500; text-align: right; }
.val { text-align: right; font-size: var(--text-sm); }
.seg small { color: var(--fg-faint); font-size: var(--text-xs); }
.tick { display: inline-flex; align-items: center; gap: 6px; color: var(--fg-2); font-size: var(--text-sm); }
.view-head .btn { flex: none; white-space: nowrap; }
.trial { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin: -6px 0 18px; color: var(--fg-muted); font-size: var(--text-sm); }
.trial .link { margin-left: 4px; padding: 0; border: 0; background: none; color: var(--link); font: inherit; cursor: pointer; }
.err { margin: -8px 0 16px; color: var(--red-11); font-size: var(--text-base); }

.newwork { display: flex; flex-direction: column; gap: 14px; margin: 0 0 22px; padding: 18px; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); }
.fld { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.fld > span { color: var(--fg-2); font-size: var(--text-sm); font-weight: 500; }
.fld i { color: var(--fg-faint); font-style: normal; font-weight: 400; }
.fld input, .fld textarea { width: 100%; padding: 9px 11px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--bg); color: var(--fg); font: inherit; font-size: var(--text-base); resize: vertical; }
.fld input:focus, .fld textarea:focus { outline: none; border-color: var(--fg-2); }
.fld.inline { flex-direction: row; align-items: center; gap: 8px; }
.fld.inline input { width: 110px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 2px; border: 1px solid var(--slate-a4); border-radius: 8px; align-self: flex-start; }
.seg button { height: 30px; padding: 0 12px; border: 0; border-radius: 6px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); cursor: pointer; }
.seg button[aria-checked='true'] { background: var(--slate-a4); color: var(--fg); }
.formacts, .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

.tabs { display: flex; flex-wrap: wrap; gap: 4px 22px; margin: 0 0 6px; border-bottom: 1px solid var(--slate-a3); }
.tabs button { display: inline-flex; align-items: center; gap: 6px; padding: 8px 0 10px; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; background: none; color: var(--fg-2); font: inherit; font-size: var(--text-md); cursor: pointer; }
.tabs button:hover { color: var(--fg); }
.tabs button[aria-pressed='true'] { border-bottom-color: var(--fg); color: var(--fg); }
.tn { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--slate-a3); font-size: var(--text-xs); font-weight: 500; }
[aria-pressed='true'] .tn { background: var(--slate-a4); }

/* Each entry its own card (Gavin, Dec 14: "only a faint underline between them"). */
.list { display: flex; flex-direction: column; gap: 8px; margin: 14px 0 0; padding: 0; list-style: none; }
.row { border: 1px solid var(--slate-a4); border-radius: 10px; background: var(--slate-a2); transition: border-color 120ms; }
.row:hover { border-color: var(--slate-a6); }
.row.on { border-color: var(--slate-a7); background: var(--slate-a3); }
.head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 16px; width: 100%; padding: 13px 16px; border: 0; border-radius: 10px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.head:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.ttl { color: var(--fg); font-size: var(--text-md); font-weight: 500; }
.val { grid-row: 1 / span 2; grid-column: 2; align-self: center; color: var(--fg-2); font-variant-numeric: tabular-nums; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--fg-muted); font-size: var(--text-sm); }
.who { display: inline-flex; align-items: center; gap: 5px; color: var(--fg-2); }
.stage::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: var(--fg-faint); vertical-align: 1px; }
.stage[data-stage='doing']::before { background: var(--status-upcoming); }
.stage[data-stage='done']::before { background: var(--status-current); }
.sample { padding: 0 6px; border: 1px solid var(--slate-a5); border-radius: 5px; color: var(--fg-faint); font-size: var(--text-xs); }

.more { padding: 2px 16px 16px; border-top: 1px solid var(--slate-a3); margin-top: 2px; padding-top: 14px; }
.body { margin: 0; color: var(--fg-2); font-size: var(--text-read); line-height: 1.6; }
.facts { margin: 10px 0 0; color: var(--fg-muted); font-size: var(--text-sm); }
.updates { display: flex; flex-direction: column; gap: 10px; margin: 14px 0 0; padding: 0 0 0 12px; border-left: 2px solid var(--slate-a4); list-style: none; }
.updates li { font-size: var(--text-base); }
.updates b { color: var(--fg); font-weight: 500; }
.updates span { color: var(--fg-faint); font-size: var(--text-sm); }
.updates p { margin: 2px 0 0; color: var(--fg-2); line-height: 1.55; }
.updates li.senate b { color: var(--accent-text); }
.box { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; padding: 14px; border: 1px solid var(--slate-a4); border-radius: 10px; background: var(--slate-a2); }
.empty { margin: 24px 8px; color: var(--fg-muted); }

.locked { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; max-width: 520px; padding-top: 48px; }
.locked .tile { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--slate-a3); color: var(--fg-2); }
.locked p { margin: 0; color: var(--fg-muted); line-height: 1.6; }

@media (max-width: 600px) { .two { grid-template-columns: 1fr; } .view-head { flex-direction: column; align-items: flex-start; } }
</style>
