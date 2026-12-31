<script setup lang="ts">
// A Work board entry in the slide-out pane (Gavin, Dec 14: "section off the
// item list and take some inspiration from the dashboard"). Sections, top to
// bottom: what it's worth, what it is, its history, then the person's update
// and the Senate review, each in its own card.
import { computed, reactive, ref, watch } from 'vue';
import { remote } from '../../lib/backend';
import Avatar from '../threads/Avatar.vue';
import './work.css';
import Icon from '../../frame/Icon.vue';
import type { IconName } from '../../frame/icons';
import AppIcon from '../../frame/AppIcon.vue';
import { findProject } from '../../frame/nav';
import { usePrices } from '../../lib/prices';
import {
  ARROW_WIDE, KIND_LABEL, LEVELS, LEVEL_HINT, RATE, STAGE_LABEL,
  addEvidence, back, beingPaid, decline, evidenceOf, needsEvidence, pay, readLink, removeEvidence, senate, talk, canPost, update, work, type EvidenceKind, type Level, type WorkItem, type WorkStage,
} from './work';
import { batchOf, SAFE } from './payouts';

// Evidence (Gavin, Dec 17): links that show the work, and adding one.
const EV_ICON: Record<EvidenceKind, IconName> = { pr: 'branch', commit: 'github', issue: 'github', post: 'comment', doc: 'book', file: 'file', link: 'globe' };
const evIcon = (e: { kind: EvidenceKind; url: string }): IconName => (/\/\/(www\.)?(x|twitter)\.com/.test(e.url) ? 'x-logo' : /discord\.com/.test(e.url) ? 'discord' : EV_ICON[e.kind]);
const linkIn = ref('');
const linkSeen = computed(() => (linkIn.value.trim() ? readLink(linkIn.value) : null));
function addLink(id: string) { if (addEvidence(id, linkIn.value)) linkIn.value = ''; }
import { arrowN, money, nameOf, place, price, priceNote, sourceText, split } from './workView';

const props = defineProps<{ item: WorkItem; id: string }>();
usePrices();
const w = computed(() => props.item);
const where = computed(() => place(w.value.project));
const STAGES: WorkStage[] = ['planned', 'doing', 'done'];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
// Where it stands, in words (Gavin, Dec 17: "more obvious what is going on").
const STANDING: Record<WorkItem['review'], string> = {
  waiting: 'Waiting for review', talk: 'Senate wants to talk', declined: 'Not for now', approved: 'Approved, in the next payout', queued: 'In the Safe queue', paid: 'Paid',
};
// Where its payout is (payouts.ts): the batch, its signatures, its transaction.
const bt = computed(() => batchOf(w.value.batch));
const standing = computed(() => (w.value.review === 'queued' && bt.value ? `In ${bt.value.id} · ${bt.value.signed.length} of ${SAFE.threshold} signed` : STANDING[w.value.review]));
const logged = computed(() => new Date(`${w.value.at}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
/** What it might come to: hours x the suggested level's rate, or the range. */
// The hour dots: whole hours, then a half (1 or 0.5 each), at most MAX_DOTS shown.
const MAX_DOTS = 24;
const dotsAll = computed(() => { const h = w.value.hours ?? 0; const whole = Math.floor(h); return [...Array(whole).fill(1), ...(h - whole >= 0.5 ? [0.5] : [])] as number[]; });
const dots = computed(() => dotsAll.value.slice(0, MAX_DOTS));
const more = computed(() => Math.max(0, Math.floor((w.value.hours ?? 0) - MAX_DOTS)));
const est = computed(() => {
  const { hours, suggest } = w.value;
  if (!hours) return null;
  return suggest ? `≈ ${money(hours * RATE[suggest])}` : `${money(hours * RATE[1])}–${money(hours * RATE[5])}`;
});
const num = (v: string | number) => (v === '' || Number(v) <= 0 ? null : Number(v));

const edit = reactive({ text: '', stage: 'planned' as WorkStage, hours: '' as string | number, level: 2 as Level, payHours: '' as string | number, expenses: true, note: '' });
watch(() => props.item.id, () => Object.assign(edit, {
  text: '', stage: w.value.stage, hours: w.value.hours ?? '', level: w.value.suggest ?? 2, payHours: w.value.hours ?? '', expenses: !!w.value.expense, note: '',
}), { immediate: true });

const decided = computed(() => w.value.review === 'paid' || beingPaid(w.value));
const mine = computed(() => canPost.value && w.value.by === 'me' && !decided.value);
const reviewing = computed(() => senate.value && !decided.value);
const sum = computed(() => { const h = num(edit.payHours); return h ? { h, ...split(h, edit.level, w.value.arrowPct) } : null; });
const ex = computed(() => (w.value.expense && edit.expenses ? w.value.expense : 0));

const saveUpdate = async () => { if (await update(w.value.id, edit.text, edit.stage, num(edit.hours))) edit.text = ''; };
const doPay = async () => { if (sum.value && await pay(w.value.id, edit.level, sum.value.h, price.value, edit.expenses, edit.note)) edit.note = ''; };
const doBack = async () => { if (await back(w.value.id, edit.note)) edit.note = ''; };
const doTalk = async () => { if (edit.note.trim() && await talk(w.value.id, edit.note)) edit.note = ''; };
const doDecline = async () => { if (edit.note.trim() && await decline(w.value.id, edit.note)) edit.note = ''; };
</script>

<template>
  <div class="detail wp" :data-work-peek="w.id">
    <span class="ptab" :style="{ '--c': `var(--${where.accent}-9)` }">
      <AppIcon v-if="w.project !== ARROW_WIDE" :app="w.project" :icon="findProject(w.project)?.icon ?? 'grid'" :size="11" /><Icon v-else name="grid" :size="11" />{{ where.label }}
    </span>
    <h2 class="t">{{ w.title }}</h2>
    <!-- Who and where it stands, under the title (Gavin, Dec 17). -->
    <p class="meta">
      <span class="who"><Avatar :id="w.by" :size="18" />{{ nameOf(w.by) }}</span>
      <span class="stage" :data-stage="w.stage">{{ STAGE_LABEL[w.stage] }}</span>
      <span v-if="w.backed" class="backed">Backed</span>
      <span class="standing" :data-standing="w.review">{{ standing }}</span>
    </p>
    <p class="kind">{{ KIND_LABEL[w.kind] }} · Logged {{ logged }}</p>

    <!-- The post itself first (Gavin, Dec 17: "the text should be above the other stuff"). -->
    <p class="body">{{ w.body }}</p>

    <!-- Evidence: links that show the work (Gavin, Dec 17). -->
    <section class="sec ev" data-evidence>
      <h3>Evidence</h3>
      <ul v-if="evidenceOf(w).length" class="evl">
        <li v-for="e in evidenceOf(w)" :key="e.url">
          <a :href="e.url" target="_blank" rel="noopener noreferrer"><Icon :name="evIcon(e)" :size="14" /><span>{{ e.label }}</span></a>
          <button v-if="mine && !remote && w.evidence?.some((x) => x.url === e.url)" class="evx" type="button" :aria-label="`Remove ${e.label}`" @click="removeEvidence(w.id, e.url)">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </li>
      </ul>
      <p v-else-if="needsEvidence(w)" class="noev" data-no-evidence><Icon name="alert" :size="13" />No evidence linked yet.<template v-if="mine"> Add a link below so the Senate can see the work.</template></p>
      <p v-else class="none">Nothing linked.</p>
      <form v-if="mine && !remote" class="addev" novalidate @submit.prevent="addLink(w.id)">
        <input v-model="linkIn" type="url" inputmode="url" placeholder="Paste a link: a PR, commit, post or doc" aria-label="Evidence link" data-evidence-input />
        <button class="btn" type="submit" :disabled="!linkSeen" data-add-evidence>Add link</button>
        <span v-if="linkSeen" class="seen"><Icon :name="evIcon(linkSeen)" :size="12" />{{ linkSeen.label }}</span>
      </form>
    </section>

    <!-- Hours and what it's worth, large (Gavin, Dec 17). -->
    <div class="facts">
      <div class="fact">
        <span class="k">Hours</span>
        <svg class="ficon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="currentColor"><path d="m13,4.054v-2.054h3V0h-8v2h3v2.054c-4.77.502-8.5,4.546-8.5,9.446,0,5.238,4.262,9.5,9.5,9.5s9.5-4.262,9.5-9.5c0-4.9-3.73-8.945-8.5-9.446Zm-1,10.36l-4.414-4.414,1.414-1.414,4.414,4.414-1.414,1.414Z"/><rect x="19.375" y="2.284" width="2" height="5.182" transform="translate(2.521 15.835) rotate(-45)"/><rect x="1.034" y="3.875" width="5.182" height="2" transform="translate(-2.385 3.991) rotate(-45)"/></g></svg>
        <span class="v">{{ w.hours ? `${w.hours} h` : '–' }}</span>
        <!-- A circle per hour, a half circle for a half (Gavin, Dec 17). -->
        <span v-if="w.hours" class="hdots" :title="`${w.hours} hours`" aria-hidden="true" data-hour-dots>
          <svg v-for="(d, i) in dots" :key="i" viewBox="0 0 12 12" width="12" height="12">
            <circle cx="6" cy="6" r="5" class="ring" />
            <circle v-if="d === 1" cx="6" cy="6" r="5" class="fill" />
            <path v-else d="M6 1a5 5 0 0 0 0 10Z" class="fill" />
          </svg>
          <small v-if="more">+{{ more }}</small>
        </span>
      </div>
      <div class="fact" data-work-worth>
        <span class="k">Worth</span>
        <svg class="ficon" viewBox="0 0 18 18" width="22" height="22" aria-hidden="true"><g fill="currentColor"><path d="m16.25,17H1.75c-.4141,0-.75-.3359-.75-.75s.3359-.75.75-.75h14.5c.4141,0,.75.3359.75.75s-.3359.75-.75.75Z"/><path d="m9,1C4.5889,1,1,4.5889,1,9c0,1.6914.5283,3.3135,1.5273,4.6904.1416.1943.3672.3096.6074.3096h11.7305c.2402,0,.4658-.1152.6074-.3096.999-1.377,1.5273-2.999,1.5273-4.6904,0-4.4111-3.5889-8-8-8Zm2.6465,8.707l-1.9395,1.9395c-.1953.1948-.4512.2925-.707.2925s-.5117-.0977-.707-.2925l-1.9395-1.9395c-.3896-.3896-.3896-1.0244,0-1.4141l1.9395-1.9395c.3906-.3896,1.0234-.3896,1.4141,0l1.9395,1.9395c.3896.3896.3896,1.0244,0,1.4141Z"/></g></svg>
        <template v-if="w.paid">
          <span class="v">{{ money(w.paid.usd) }}</span>
          <span class="s">{{ w.review === 'paid' ? 'Paid' : 'Approved' }} · level {{ w.paid.level }}, {{ w.paid.hours }} h</span>
        </template>
        <template v-else>
          <span class="v">{{ est ?? '–' }}</span>
          <span class="s">{{ w.suggest ? `Level ${w.suggest} suggested` : w.hours ? 'No level suggested' : 'No hours yet' }}</span>
        </template>
      </div>
      <div class="foot">
        <span v-if="bt && bt.state === 'executed'" data-work-tx>Sent in payout {{ bt.id }} · transaction {{ bt.tx }}</span>
        <span v-else-if="bt">In payout {{ bt.id }}, Safe transaction #{{ bt.nonce }}</span>
        <span>Paid {{ w.arrowPct }}% in ARROW<template v-if="w.arrowPct < 100">, {{ 100 - w.arrowPct }}% in USDC</template></span>
        <span v-if="w.expense">{{ money(w.expense) }} expenses<template v-if="w.expenseNote">: {{ w.expenseNote }}</template></span>
        <span v-if="w.source">Logged from <span data-work-from><a v-if="w.source.url" :href="w.source.url" target="_blank" rel="noopener">{{ cap(sourceText(w.source)) }}</a><template v-else>{{ cap(sourceText(w.source)) }}</template></span></span>
      </div>
    </div>


    <section v-if="w.updates.length" class="sec">
      <h3>History</h3>
      <ol class="updates">
        <li v-for="(u, i) in w.updates" :key="i" :class="{ senate: u.senate }">
          <span class="uh"><b>{{ nameOf(u.by) }}</b><span>{{ u.at }}</span></span>
          <p>{{ u.text }}</p>
        </li>
      </ol>
    </section>

    <!-- The person doing it. -->
    <section v-if="mine" class="sec card" data-update>
      <h3>Your update</h3>
      <textarea v-model="edit.text" rows="3" placeholder="Progress, links, or a reply to the review." />
      <div class="row">
        <div class="seg" role="radiogroup" aria-label="Where it's at">
          <button v-for="s in STAGES" :key="s" type="button" role="radio" :aria-checked="edit.stage === s" @click="edit.stage = s">{{ STAGE_LABEL[s] }}</button>
        </div>
        <label class="hrs"><input v-model="edit.hours" type="number" min="0" step="0.5" aria-label="Hours" /><span>h</span></label>
        <button class="btn primary end" type="button" :disabled="work.busy || (!edit.text.trim() && edit.stage === w.stage && num(edit.hours) === w.hours)" data-save-update @click="saveUpdate">Save update</button>
      </div>
    </section>

    <!-- The Senate review: a level and hours make the sum; then a decision. -->
    <section v-if="reviewing" class="sec card review" data-review>
      <h3>Senate review</h3>
      <div class="levels" role="radiogroup" aria-label="Level">
        <button v-for="l in LEVELS" :key="l" type="button" role="radio" :aria-checked="edit.level === l" :data-level="l" @click="edit.level = l">
          <b>{{ l }}</b><span>${{ RATE[l] }}/h</span><small>{{ LEVEL_HINT[l] }}</small>
        </button>
      </div>
      <div class="row">
        <label class="hrs"><input v-model="edit.payHours" type="number" min="0" step="0.5" aria-label="Hours to pay" data-pay-hours /><span>hours</span></label>
        <label v-if="w.expense" class="tick"><input v-model="edit.expenses" type="checkbox" />Repay {{ money(w.expense) }} expenses</label>
      </div>
      <div v-if="sum" class="sum" data-pay-sum>
        <div><span>Value</span><b>{{ money(sum.usd) }}</b><small>{{ sum.h }} h × ${{ RATE[edit.level] }}</small></div>
        <div><span>USDC</span><b>{{ money(sum.usdc + ex) }}</b><small>{{ 100 - w.arrowPct }}%<template v-if="ex"> + expenses</template></small></div>
        <div><span>ARROW</span><b>{{ arrowN(sum.arrow) }}</b><small>{{ w.arrowPct }}%, ×1.5</small></div>
      </div>
      <p v-if="sum" class="note">{{ priceNote }}.</p>
      <p v-if="needsEvidence(w)" class="noev" data-review-no-evidence><Icon name="alert" :size="13" />No evidence linked. Ask for some, or approve if the work has nothing to link, like calls or support.</p>
      <textarea v-model="edit.note" rows="2" placeholder="Review note: sent with any decision, needed to talk over or decline." />
      <div class="row">
        <button class="btn primary" type="button" :disabled="work.busy || !sum" data-pay @click="doPay">Approve {{ sum ? money(sum.usd + ex) : '' }}</button>
        <button v-if="!w.backed" class="btn" type="button" :disabled="work.busy" data-back @click="doBack">Back it</button>
        <button class="btn" type="button" :disabled="work.busy || !edit.note.trim()" data-talk @click="doTalk">Talk it over</button>
        <button v-if="w.review !== 'declined'" class="btn quiet end" type="button" :disabled="work.busy || !edit.note.trim()" data-decline @click="doDecline">Not for now</button>
      </div>
    </section>
    <p v-if="work.error" class="err" role="alert">{{ work.error }}</p>
  </div>
</template>

<style scoped>
.detail { padding: 22px 32px 48px; }
.ptab { display: inline-flex; align-items: center; gap: 5px; padding: 1px 7px; border-radius: 5px; background: color-mix(in oklab, var(--c) 18%, transparent); color: color-mix(in oklab, var(--c) 55%, var(--fg)); font-size: var(--text-xs); font-weight: 500; }
.kind { margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
/* The facts as one panel (Gavin, Dec 17: "the info below the main text isn't
   pretty"): four cells split by hairlines, the terms in a strip under them.
   The 1px gap over the border colour draws the lines, wrapped or not. */
.facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; margin: 22px 0 0; overflow: hidden; border: 1px solid var(--slate-5); border-radius: 10px; background: var(--slate-5); }
.fact { position: relative; overflow: hidden; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; padding: 12px 14px; background: var(--slate-2); }
/* A faint icon in the corner, a little stronger on hover (Gavin, Dec 17). */
.ficon { position: absolute; top: 14px; right: -24px; width: 72px; height: 72px; color: var(--fg); opacity: 0.035; transition: opacity 0.15s; pointer-events: none; }
.fact:hover .ficon { opacity: 0.08; }
.foot { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 9px 14px; background: var(--slate-2); color: var(--fg-muted); font-size: var(--text-xs); }
.foot a { color: var(--link); }
.fact > :not(.ficon) { position: relative; }
.fact .k { color: var(--fg-muted); font-size: var(--text-xs); }
.fact .v { display: inline-flex; align-items: center; gap: 6px; color: var(--fg); font-size: 26px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; font-variant-numeric: tabular-nums; }
.fact .s { color: var(--fg-muted); font-size: var(--text-xs); }
.hdots { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 4px; }
.hdots .ring { fill: none; stroke: var(--slate-a7); stroke-width: 1.5; }
.hdots .fill { fill: var(--indigo-9); }
.hdots small { color: var(--fg-muted); font-size: var(--text-xs); }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 2px 0 6px; font-size: var(--text-sm); }
.meta .who { display: inline-flex; align-items: center; gap: 6px; color: var(--fg); font-weight: 500; }
.standing { color: var(--fg-muted); }
.standing[data-standing='waiting'] { color: var(--amber-11); }
.standing[data-standing='talk'] { color: var(--blue-11); }
.standing[data-standing='paid'] { color: var(--jade-11); }
.standing[data-standing='approved'], .standing[data-standing='queued'] { color: var(--plum-11); }
.t { margin: 10px 0 4px; color: var(--fg); font-size: var(--page-title); font-weight: 600; line-height: 1.3; }
/* Stage as the board draws it: a pill, grey, blue or green; Backed outlined. */
.stage { display: inline-flex; align-items: center; height: 22px; padding: 0 7px; border-radius: 5px; background: var(--slate-a3); color: var(--fg-2); font-size: var(--text-xs); font-weight: 500; }
.stage[data-stage='doing'] { background: var(--blue-a3); color: var(--blue-11); }
.stage[data-stage='done'] { background: var(--jade-a3); color: var(--jade-11); }
.backed { display: inline-flex; align-items: center; gap: 4px; height: 22px; padding: 0 7px; border: 1px solid var(--jade-a6); border-radius: 5px; color: var(--jade-11); font-size: var(--text-xs); }


.sec { margin-top: 24px; }
.sec h3 { margin: 0 0 10px; color: var(--fg-muted); font-size: var(--text-xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.card { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px 16px; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); }
.card h3 { margin: 0; }
.body { margin: 16px 0 0; color: var(--fg); font-size: var(--text-read); line-height: 1.65; white-space: pre-line; }

.updates { display: flex; flex-direction: column; gap: 12px; margin: 0; padding: 0 0 0 12px; border-left: 2px solid var(--slate-a4); list-style: none; }
.updates li.senate { margin-left: -14px; padding-left: 12px; border-left: 2px solid var(--accent-9, var(--indigo-9)); }
.uh { display: flex; gap: 8px; align-items: baseline; font-size: var(--text-sm); }
.uh b { color: var(--fg); font-weight: 500; }
.senate .uh b { color: var(--accent-text); }
.uh span { color: var(--fg-faint); }
.updates p { margin: 2px 0 0; color: var(--fg-2); font-size: var(--text-base); line-height: 1.55; }

textarea, .hrs input { width: 100%; padding: 9px 11px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--bg); color: var(--fg); font: inherit; font-size: var(--text-base); resize: vertical; }
textarea:focus, .hrs input:focus { outline: none; border-color: var(--fg-2); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.end { margin-left: auto; }
.hrs { display: inline-flex; align-items: center; gap: 6px; color: var(--fg-muted); font-size: var(--text-sm); }
.hrs input { width: 76px; height: 32px; padding: 0 9px; }
.seg { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--slate-a4); border-radius: 8px; }
.seg button { height: 28px; padding: 0 11px; border: 0; border-radius: 6px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.seg button[aria-checked='true'] { background: var(--slate-a4); color: var(--fg); }
.tick { display: inline-flex; align-items: center; gap: 6px; color: var(--fg-2); font-size: var(--text-sm); }

.levels { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.levels button { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 8px 10px; border: 1px solid var(--slate-a4); border-radius: 9px; background: var(--bg); color: var(--fg-2); font: inherit; text-align: left; cursor: pointer; }
.levels button:hover { border-color: var(--slate-a7); }
.levels button[aria-checked='true'] { border-color: var(--fg-2); background: var(--slate-a3); color: var(--fg); }
.levels b { font-size: var(--text-md); font-weight: 600; }
.levels span { color: var(--fg-2); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
.levels small { color: var(--fg-faint); font-size: var(--text-xs); line-height: 1.3; }
.sum { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--slate-a4); border-radius: 9px; background: var(--bg); }
.sum div { display: flex; flex-direction: column; gap: 1px; padding: 10px 12px; }
.sum div + div { border-left: 1px solid var(--slate-a4); }
.sum span { color: var(--fg-muted); font-size: var(--text-xs); font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
.sum b { color: var(--fg); font-size: var(--text-lg); font-weight: 600; font-variant-numeric: tabular-nums; }
.sum small { color: var(--fg-faint); font-size: var(--text-xs); }
.note { margin: -4px 0 0; color: var(--fg-faint); font-size: var(--text-xs); }
.evl { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.evl li { display: flex; align-items: center; gap: 6px; }
.evl a { display: inline-flex; align-items: center; gap: 8px; min-width: 0; padding: 5px 0; color: var(--link); font-size: var(--text-sm); text-decoration: none; }
.evl a :deep(svg) { flex: none; color: var(--fg-muted); }
.evl a span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.evl a:hover span { text-decoration: underline; }
.evx { display: inline-grid; place-items: center; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--fg-faint); cursor: pointer; }
.evx:hover { background: var(--slate-a3); color: var(--fg); }
.noev { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--amber-11); font-size: var(--text-sm); }
.ev .none { margin: 0; color: var(--fg-faint); font-size: var(--text-sm); }
.addev { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
.addev input { flex: 1; min-width: 200px; height: 32px; padding: 0 10px; border: 1px solid var(--slate-a6); border-radius: 8px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: var(--text-sm); }
.addev input:focus { outline: none; border-color: var(--indigo-9); }
.addev .seen { display: inline-flex; align-items: center; gap: 5px; flex-basis: 100%; color: var(--fg-muted); font-size: var(--text-xs); }
.btn.quiet { border-color: transparent; background: none; color: var(--fg-muted); }
.btn.quiet:hover:not(:disabled) { color: var(--fg); }
.err { margin: 14px 0 0; color: var(--red-11); font-size: var(--text-base); }
@media (max-width: 560px) { .detail { padding: 18px 18px 40px; } .levels { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
</style>
