<script setup lang="ts">
// #/growth/work: Growth and Ops' Work log (modules/growth/work.ts). Trusted
// team members log what they're taking on, planned, under way or done; the
// weekly Senate review pays for it or talks it over. Trusted circle only, for now.
import { computed, onMounted, reactive, ref } from 'vue';
import Avatar from '../../modules/threads/Avatar.vue';
import Icon from '../../frame/Icon.vue';
import { person } from '../../modules/threads/store';
import { remote } from '../../lib/backend';
import {
  KIND_LABEL, REVIEW_LABEL, STAGE_LABEL, canRead, isSample, loadWork, log, pay, senate, setPublic, talk, trusted, update, work,
  type Review, type WorkItem, type WorkKind, type WorkStage,
} from '../../modules/growth/work';

onMounted(() => { document.title = 'Work · Growth and Ops · Arrow'; void loadWork(); });

const TABS: { id: Review | 'mine'; label: string }[] = [
  { id: 'waiting', label: 'For the next review' }, { id: 'talk', label: 'To talk over' }, { id: 'paid', label: 'Paid' }, { id: 'mine', label: 'Mine' },
];
const tab = ref<Review | 'mine'>('waiting');
const inTab = (w: WorkItem, t: Review | 'mine') => (t === 'mine' ? w.by === 'me' : w.review === t);
const count = (t: Review | 'mine') => work.items.filter((w) => inTab(w, t)).length;
const rows = computed(() => work.items.filter((w) => inTab(w, tab.value)));

const name = (id: string) => (id === 'me' ? 'You' : id === 'senate' ? 'Senate review' : person(id)?.name ?? 'Someone');
const usd = (n: number | null) => (n == null ? '' : `$${n.toLocaleString('en-US')}`);
const KINDS: WorkKind[] = ['one-off', 'ongoing', 'project'];
const STAGES: WorkStage[] = ['planned', 'doing', 'done'];

// One entry open at a time.
const openId = ref('');
const toggle = (w: WorkItem) => {
  openId.value = openId.value === w.id ? '' : w.id;
  Object.assign(edit, { text: '', stage: w.stage, pay: null, talk: '' });
};
const edit = reactive({ text: '', stage: 'planned' as WorkStage, pay: null as number | null, talk: '' });

// Logging something.
const logging = ref(false);
const draft = reactive({ title: '', body: '', kind: 'one-off' as WorkKind, stage: 'planned' as WorkStage, hours: '' as string | number, ask: '' as string | number });
const canLog = computed(() => draft.title.trim().length > 3 && draft.body.trim().length > 10);
const num = (v: string | number) => (v === '' || Number(v) <= 0 ? null : Number(v));
async function submit() {
  if (!canLog.value || work.busy) return;
  const id = await log({ title: draft.title.trim(), body: draft.body.trim(), kind: draft.kind, stage: draft.stage, hours: num(draft.hours), ask: num(draft.ask) });
  if (!id) return; // the error shows above the form; the draft stays
  Object.assign(draft, { title: '', body: '', kind: 'one-off', stage: 'planned', hours: '', ask: '' });
  logging.value = false; tab.value = 'waiting'; openId.value = '';
  const w = work.items.find((x) => x.id === id); if (w) toggle(w);
}
const saveUpdate = async (w: WorkItem) => { if (await update(w.id, edit.text, edit.stage)) { edit.text = ''; tab.value = 'waiting'; } };
const doPay = async (w: WorkItem) => { const n = edit.pay ?? w.ask; if (n && n > 0 && await pay(w.id, n, edit.talk)) { tab.value = 'paid'; edit.talk = ''; } };
const doTalk = async (w: WorkItem) => { if (edit.talk.trim() && await talk(w.id, edit.talk)) { tab.value = 'talk'; edit.talk = ''; } };
const flipPublic = () => setPublic(!work.public);
</script>

<template>
  <div class="view gw" data-growth-work>
    <p v-if="remote && work.phase !== 'ready'" class="empty">{{ work.phase === 'error' ? `The log didn't load: ${work.error}` : 'Loading the log…' }}</p>
    <p v-else-if="work.unavailable" class="empty" data-work-unavailable>The Work log isn't set up on this server yet.</p>
    <template v-else-if="canRead">
      <div class="view-head">
        <div>
          <h1 class="view-title">Work</h1>
          <p class="view-lede">Small projects, ongoing tasks and one-off tasks that take more than an hour or two. Log what you're taking on, whether you're planning it, part-way through, or already done, and keep it updated. Each week the Senate review pays for it, or talks it over with you to refine it.</p>
        </div>
        <button v-if="trusted && !logging" class="btn primary" type="button" data-log-work @click="logging = true"><Icon name="plus" :size="14" />Log work</button>
      </div>
      <p class="trial" data-trial>
        <template v-if="work.public"><Icon name="globe" :size="13" />Open to everyone. Logging stays with the trusted circle.</template>
        <template v-else><Icon name="padlock" :size="13" />Only the trusted circle sees this while we try it out. It opens to everyone once the process settles.</template>
        <button v-if="remote && senate" class="link" type="button" :disabled="work.busy" data-set-public @click="flipPublic">{{ work.public ? 'Make it trusted-circle only' : 'Open it to everyone' }}</button>
      </p>
      <p v-if="work.error" class="err" role="alert" data-work-error>{{ work.error }}</p>

      <form v-if="logging" class="newwork" data-work-form @submit.prevent="submit">
        <label class="fld"><span>What you're taking on</span><input v-model="draft.title" type="text" placeholder="Clip the meetup flights for socials" required /></label>
        <label class="fld"><span>The problem, and what you're doing about it</span><textarea v-model="draft.body" rows="4" placeholder="What isn't working, what you'll do, and how the team can tell it's done." required /></label>
        <div class="fld">
          <span>Kind</span>
          <div class="seg" role="radiogroup" aria-label="Kind">
            <button v-for="k in KINDS" :key="k" type="button" role="radio" :aria-checked="draft.kind === k" @click="draft.kind = k">{{ KIND_LABEL[k] }}</button>
          </div>
        </div>
        <div class="fld">
          <span>Where it's at</span>
          <div class="seg" role="radiogroup" aria-label="Where it's at">
            <button v-for="s in STAGES" :key="s" type="button" role="radio" :aria-checked="draft.stage === s" @click="draft.stage = s">{{ STAGE_LABEL[s] }}</button>
          </div>
        </div>
        <div class="two">
          <label class="fld"><span>Hours, so far or expected <i>optional</i></span><input v-model="draft.hours" type="number" min="0" step="1" inputmode="numeric" placeholder="4" /></label>
          <label class="fld"><span>What you'd suggest it's worth, USD <i>optional</i></span><input v-model="draft.ask" type="number" min="0" step="10" inputmode="numeric" placeholder="100" /></label>
        </div>
        <div class="formacts">
          <button class="btn primary" type="submit" :disabled="!canLog || work.busy">Log it</button>
          <button class="btn" type="button" @click="logging = false">Cancel</button>
        </div>
      </form>

      <nav class="tabs" aria-label="Filter">
        <button v-for="t in TABS" :key="t.id" type="button" :aria-pressed="tab === t.id" :data-work-tab="t.id" @click="tab = t.id">{{ t.label }} <span class="tn">{{ count(t.id) }}</span></button>
      </nav>

      <ul v-if="rows.length" class="list">
        <li v-for="w in rows" :key="w.id" class="row" :class="{ on: openId === w.id }" :data-work="w.id">
          <button class="head" type="button" :aria-expanded="openId === w.id" @click="toggle(w)">
            <span class="ttl">{{ w.title }}</span>
            <span class="meta">
              <span class="who"><Avatar :id="w.by" :size="16" />{{ name(w.by) }}</span>
              <span class="stage" :data-stage="w.stage">{{ STAGE_LABEL[w.stage] }}</span>
              <span>{{ KIND_LABEL[w.kind] }}</span>
              <span v-if="w.hours">{{ w.hours }} h</span>
              <span v-if="isSample(w)" class="sample">Sample</span>
            </span>
            <span class="val">{{ w.review === 'paid' ? usd(w.paidUsd) : w.ask ? `asks ${usd(w.ask)}` : '' }}</span>
          </button>
          <div v-if="openId === w.id" class="more">
            <p class="body">{{ w.body }}</p>
            <p class="facts">Logged {{ w.at }} · {{ REVIEW_LABEL[w.review] }}</p>
            <ol v-if="w.updates.length" class="updates">
              <li v-for="(u, i) in w.updates" :key="i" :class="{ senate: u.senate }"><b>{{ name(u.by) }}</b> <span>{{ u.at }}</span><p>{{ u.text }}</p></li>
            </ol>

            <!-- The person doing it: a note, and where it's got to. -->
            <div v-if="trusted && w.by === 'me' && w.review !== 'paid'" class="box" data-update>
              <label class="fld"><span>Update</span><textarea v-model="edit.text" rows="2" placeholder="Progress, links, or a reply to the review." /></label>
              <div class="acts">
                <div class="seg" role="radiogroup" aria-label="Where it's at">
                  <button v-for="s in STAGES" :key="s" type="button" role="radio" :aria-checked="edit.stage === s" @click="edit.stage = s">{{ STAGE_LABEL[s] }}</button>
                </div>
                <button class="btn primary" type="button" :disabled="work.busy || (!edit.text.trim() && edit.stage === w.stage)" data-save-update @click="saveUpdate(w)">Save update</button>
              </div>
            </div>

            <!-- The Senate review: pay for it, or talk it over. -->
            <div v-if="senate && w.review !== 'paid'" class="box" data-review>
              <label class="fld"><span>Senate review note <i>sent with either</i></span><textarea v-model="edit.talk" rows="2" placeholder="What the review decided, or what to talk over." /></label>
              <div class="acts">
                <label class="fld inline"><span>Pay, USD</span><input v-model.number="edit.pay" type="number" min="0" step="10" :placeholder="w.ask ? String(w.ask) : '100'" /></label>
                <button class="btn primary" type="button" :disabled="work.busy" data-pay @click="doPay(w)">Pay</button>
                <button class="btn" type="button" :disabled="work.busy || !edit.talk.trim()" data-talk @click="doTalk(w)">Talk it over</button>
              </div>
            </div>
          </div>
        </li>
      </ul>
      <p v-else class="empty">{{ tab === 'mine' ? 'You haven\'t logged anything yet.' : tab === 'waiting' ? 'Nothing waiting for the next review.' : `Nothing ${TABS.find((t) => t.id === tab)!.label.toLowerCase()}.` }}</p>
    </template>

    <div v-else class="locked" data-work-locked>
      <span class="tile"><Icon name="padlock" :size="20" /></span>
      <h1 class="view-title">Work</h1>
      <p>Growth and Ops' log of small projects and tasks, paid for after the weekly Senate review. It's open to the trusted circle while the team tries it out, and opens to everyone once the process settles.</p>
    </div>
  </div>
</template>

<style scoped>
.gw { max-width: 860px; }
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

.list { margin: 0; padding: 0; list-style: none; }
.row { border-bottom: 1px solid var(--slate-a3); }
.head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 16px; width: 100%; padding: 13px 8px; border: 0; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.head:hover, .row.on .head { background: var(--slate-a2); }
.ttl { color: var(--fg); font-size: var(--text-md); font-weight: 500; }
.val { grid-row: 1 / span 2; grid-column: 2; align-self: center; color: var(--fg-2); font-variant-numeric: tabular-nums; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; color: var(--fg-muted); font-size: var(--text-sm); }
.who { display: inline-flex; align-items: center; gap: 5px; color: var(--fg-2); }
.stage::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; background: var(--fg-faint); vertical-align: 1px; }
.stage[data-stage='doing']::before { background: var(--status-upcoming); }
.stage[data-stage='done']::before { background: var(--status-current); }
.sample { padding: 0 6px; border: 1px solid var(--slate-a5); border-radius: 5px; color: var(--fg-faint); font-size: var(--text-xs); }

.more { padding: 4px 8px 20px; }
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
