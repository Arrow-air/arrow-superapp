<script setup lang="ts">
// A Work board entry in the slide-out pane (Gavin, Dec 14: "section off the
// item list and take some inspiration from the dashboard"). Sections, top to
// bottom: what it's worth, what it is, its history, then the person's update
// and the Senate review, each in its own card.
import { computed, reactive, watch } from 'vue';
import Avatar from '../threads/Avatar.vue';
import './work.css';
import Icon from '../../frame/Icon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import { findProject } from '../../frame/nav';
import { usePrices } from '../../lib/prices';
import {
  ARROW_WIDE, KIND_LABEL, LEVELS, LEVEL_HINT, RATE, REVIEW_LABEL, STAGE_LABEL,
  back, decline, pay, senate, talk, trusted, update, work, type Level, type WorkItem, type WorkStage,
} from './work';
import { arrowN, expect, money, nameOf, place, price, priceNote, sourceText, split } from './workView';

const props = defineProps<{ item: WorkItem; id: string }>();
usePrices();
const w = computed(() => props.item);
const where = computed(() => place(w.value.project));
const STAGES: WorkStage[] = ['planned', 'doing', 'done'];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const num = (v: string | number) => (v === '' || Number(v) <= 0 ? null : Number(v));

const edit = reactive({ text: '', stage: 'planned' as WorkStage, hours: '' as string | number, level: 2 as Level, payHours: '' as string | number, expenses: true, note: '' });
watch(() => props.item.id, () => Object.assign(edit, {
  text: '', stage: w.value.stage, hours: w.value.hours ?? '', level: w.value.suggest ?? 2, payHours: w.value.hours ?? '', expenses: !!w.value.expense, note: '',
}), { immediate: true });

const mine = computed(() => trusted.value && w.value.by === 'me' && w.value.review !== 'paid');
const reviewing = computed(() => senate.value && w.value.review !== 'paid');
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
    <p class="meta">
      <span class="who"><Avatar :id="w.by" :size="16" />{{ nameOf(w.by) }}</span>
      <span class="stage" :data-stage="w.stage">{{ STAGE_LABEL[w.stage] }}</span>
      <span>{{ KIND_LABEL[w.kind] }}</span>
      <span>Logged {{ w.at }}</span>
      <span v-if="w.backed" class="backed"><Icon name="check-circle" :size="12" />Backed</span>
    </p>

    <!-- What it's worth: paid, or what it might come to. -->
    <div class="worth" :class="{ paid: w.paid }" data-work-worth>
      <template v-if="w.paid">
        <span class="lbl">Paid · level {{ w.paid.level }}, {{ w.paid.hours }} h</span>
        <b>{{ arrowN(w.paid.arrow) }}<small>ARROW</small></b>
        <span class="plus">+ {{ money(w.paid.usdc) }} USDC<template v-if="w.paid.expenses"> + {{ money(w.paid.expenses) }} expenses</template></span>
      </template>
      <template v-else>
        <span class="lbl">{{ REVIEW_LABEL[w.review] }}</span>
        <b>{{ expect(w) || 'No hours yet' }}</b>
        <span class="plus">{{ w.arrowPct }}% in ARROW<template v-if="w.expense"> · + {{ money(w.expense) }} expenses</template></span>
      </template>
    </div>

    <section class="sec">
      <h3>What it is</h3>
      <p class="body">{{ w.body }}</p>
      <dl class="spec">
        <dt>Hours</dt><dd>{{ w.hours ? `${w.hours} h` : 'Not given' }}</dd>
        <dt>Suggested level</dt><dd>{{ w.suggest ? `${w.suggest} · ${LEVEL_HINT[w.suggest]}, $${RATE[w.suggest]} an hour` : 'None' }}</dd>
        <dt>Paid in</dt><dd>{{ w.arrowPct }}% ARROW<template v-if="w.arrowPct < 100">, {{ 100 - w.arrowPct }}% USDC</template></dd>
        <template v-if="w.source"><dt>Logged from</dt><dd data-work-from><a v-if="w.source.url" :href="w.source.url" target="_blank" rel="noopener">{{ cap(sourceText(w.source)) }}</a><template v-else>{{ cap(sourceText(w.source)) }}</template></dd></template>
        <template v-if="w.expense"><dt>Expenses</dt><dd>{{ money(w.expense) }}<span v-if="w.expenseNote" class="sub">{{ w.expenseNote }}</span></dd></template>
      </dl>
    </section>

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
      <textarea v-model="edit.note" rows="2" placeholder="Review note: sent with any decision, needed to talk over or decline." />
      <div class="row">
        <button class="btn primary" type="button" :disabled="work.busy || !sum" data-pay @click="doPay">Pay {{ sum ? money(sum.usd + ex) : '' }}</button>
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
.t { margin: 10px 0 8px; color: var(--fg); font-size: var(--page-title); font-weight: 600; line-height: 1.3; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.who { display: inline-flex; align-items: center; gap: 5px; color: var(--fg-2); }
.stage::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: var(--fg-faint); vertical-align: 1px; }
.stage[data-stage='doing']::before { background: var(--status-upcoming); }
.stage[data-stage='done']::before { background: var(--status-current); }
.backed { display: inline-flex; align-items: center; gap: 4px; color: var(--jade-11); }

.worth { display: flex; flex-direction: column; gap: 2px; margin: 18px 0 0; padding: 14px 16px; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); }
.worth.paid { border-color: color-mix(in oklab, var(--jade-9) 35%, transparent); background: color-mix(in oklab, var(--jade-9) 8%, transparent); }
.worth .lbl { color: var(--fg-muted); font-size: var(--text-sm); }
.worth b { color: var(--fg); font-size: 24px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.worth b small { margin-left: 6px; color: var(--fg-muted); font-size: var(--text-sm); font-weight: 600; }
.worth .plus { color: var(--fg-2); font-size: var(--text-base); }

.sec { margin-top: 24px; }
.sec h3 { margin: 0 0 10px; color: var(--fg-muted); font-size: var(--text-xs); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.card { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px 16px; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); }
.card h3 { margin: 0; }
.body { margin: 0; color: var(--fg-2); font-size: var(--text-read); line-height: 1.6; }
.spec { display: grid; grid-template-columns: max-content 1fr; gap: 7px 16px; margin: 14px 0 0; font-size: var(--text-base); }
.spec dt { color: var(--fg-muted); }
.spec dd { margin: 0; color: var(--fg-2); }
.spec dd a { color: var(--link); }
.sub { display: block; margin-top: 2px; color: var(--fg-muted); font-size: var(--text-sm); }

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
.btn.quiet { border-color: transparent; background: none; color: var(--fg-muted); }
.btn.quiet:hover:not(:disabled) { color: var(--fg); }
.err { margin: 14px 0 0; color: var(--red-11); font-size: var(--text-base); }
@media (max-width: 560px) { .detail { padding: 18px 18px 40px; } .levels { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
</style>
