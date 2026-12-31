<script setup lang="ts">
// #/join: the join wizard, after Gavin's mockup (Dec 18). Sign in, then four
// questions, one a screen: interests, projects to follow, a goal, skills. That
// finishes the profile. The rest (story, place, time, links, privacy) is
// optional: offered on the last screen, and sections of their own when someone
// edits a finished profile here. Answers stay in this browser until saved
// (modules/registry/join.ts); each step is saved once they're signed in.
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../frame/Icon.vue';
import ProfileCard from '../modules/registry/ProfileCard.vue';
import SkillRows from '../modules/registry/SkillRows.vue';
import {
  CALL_WINDOWS, EXPERIENCE, EXTRA_STEPS, HEARD, HOURS, STEPS as STEP_ORDER, STEP_LABEL, TRAVEL, WHEN,
  blankDraft, cardOf, draftFrom, fieldOfError, fieldsUpTo, following, forgetDraft, forgetPendingJoin, goalIdeas, heardFromRef,
  loadDraft, mapDisciplines, mapOf, problemsOf, questionSteps, rememberPendingJoin, resumeStep, stepsFor, storeDraft,
  type JoinDraft, type Problems, type StepId,
} from '../modules/registry/join';
import { matchesFor, type MatchItem } from '../modules/registry/matching';
import { DISCORD_INVITE, WELCOME_CALL, firstName } from '../modules/registry/you';
import { BLURB_MAX, BUILD_OPTIONS, DEMO_ME, LANES, TOOLS, WANTS, myProfile, rememberJoinRef, saveProfile, type BuildOption, type Lane, type Person, type Tool, type Want } from '../lib/registry';
import { remote } from '../lib/backend';
import AppIcon from '../frame/AppIcon.vue';
import { projects } from '../frame/nav';
import { DEMO_NAME } from '../frame/account';
import { say, session, signInWithGitHub } from '../lib/session';
import { state as threadState } from '../modules/threads/store';
import { answers, loadAnswers } from '../modules/guide/store';
import { longshotGuide } from '../projects/longshot/guide';
import type { IconName } from '../frame/icons';
import '../modules/registry/registry.css';

const route = useRoute();
const router = useRouter();

const stored = loadDraft();
const d = reactive<JoinDraft>(stored ?? blankDraft());
const finishedNow = ref(false);
// Once the profile is finished the database has it all; nothing more to keep.
watch(d, () => { if (!finishedNow.value) storeDraft(d); }, { deep: true });
watch(() => d.step, (s) => { if (s === 'time') d.tzSeen = true; }, { immediate: true });

// The demo has no accounts: its sign-in step just carries on as the visitor.
const demoIn = ref(false);
const signedIn = computed(() => (remote ? !!session.userId : demoIn.value));
const userKey = computed(() => (remote ? session.userId : DEMO_ME));
const me = ref<Person | null>(null);
const phase = ref<'loading' | 'ready' | 'error'>('loading');
const loadError = ref('');
const busy = ref(false);
const saveNote = ref('');
const saveError = ref('');
const problems = ref<Problems>({});
const root = ref<HTMLElement>();

const steps = computed(() => stepsFor(d, signedIn.value));
const questions = computed(() => questionSteps(d, signedIn.value));
const qIndex = computed(() => questions.value.indexOf(d.step));
const isFinished = computed(() => !!me.value?.profile?.finished_at);
const hasAnswers = (x: JoinDraft) => !!(x.wants_to_build.trim() || x.lanes.length || x.can.length || x.learn.length || x.story.trim());

// Steps ------------------------------------------------------------------------
const last = computed(() => questions.value[questions.value.length - 1]);
/** The step someone may be on: sign-in first, and nothing past a question
 * that needs an answer until it has one. */
function allowed(s: StepId): StepId {
  if (!signedIn.value) return 'signin';
  if (s === 'done') return finishedNow.value || isFinished.value ? 'done' : last.value;
  const target = s === 'signin' ? 'interests' : steps.value.includes(s) ? s : last.value;
  if (d.edit) return target;
  const at = STEP_ORDER.indexOf(target);
  if (!d.lanes.length) return 'interests';
  if (!d.wants_to_build.trim() && at > STEP_ORDER.indexOf('goal')) return 'goal';
  return target;
}
function go(s: StepId, how: 'push' | 'replace' = 'push') {
  // Back from the last screen to add something: now they're editing.
  if (isFinished.value && s !== 'done' && !d.edit) { d.edit = true; finishedNow.value = false; }
  const t = allowed(s);
  problems.value = {};
  saveError.value = '';
  d.step = t;
  if (route.query.step !== t) void router[how]({ path: '/join', query: { step: t } });
  void nextTick(() => {
    root.value?.closest('.slot')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
    root.value?.querySelector<HTMLElement>('.wizq')?.focus({ preventScroll: true });
  });
}
// The browser's back and forward buttons move between steps.
watch(() => route.query.step, (q) => {
  if (phase.value !== 'ready' || typeof q !== 'string' || q === d.step) return;
  if (STEP_ORDER.includes(q as StepId)) go(q as StepId, 'replace');
});

// Loading ------------------------------------------------------------------------
async function start() {
  const r = route.query.ref;
  if (typeof r === 'string' && r) {
    rememberJoinRef(r);
    if (!d.heard_from) d.heard_from = heardFromRef(r);
  }
  if (!remote && !demoIn.value) demoIn.value = d.userId === DEMO_ME || !!(await myProfile());
  if (!signedIn.value) {
    phase.value = 'ready';
    go('signin', 'replace');
    return;
  }
  forgetPendingJoin();
  phase.value = 'loading';
  try {
    me.value = await myProfile();
  } catch (e) {
    loadError.value = (e as Error).message;
    phase.value = 'error';
    return;
  }
  // Someone else's answers on this browser are not theirs to carry on.
  if (d.userId && d.userId !== userKey.value) Object.assign(d, blankDraft());
  // Answers in this browser win (they're the newest), unless the profile was
  // finished since, here or on another device.
  const useLocal = hasAnswers(d) && !(isFinished.value && !d.edit);
  if (!useLocal && me.value) {
    const heard = d.heard_from;
    Object.assign(d, draftFrom(me.value, blankDraft()));
    if (!d.heard_from) d.heard_from = heard;
    d.step = d.edit ? 'interests' : resumeStep(d);
  }
  d.userId = userKey.value;
  if (!d.name.trim()) d.name = (me.value && me.value.name !== 'You' ? me.value.name : remote ? session.member?.display_name : DEMO_NAME) ?? '';
  phase.value = 'ready';
  const q = route.query.step;
  go(typeof q === 'string' && STEP_ORDER.includes(q as StepId) ? (q as StepId) : d.step === 'signin' ? 'interests' : d.step, 'replace');
}
onMounted(() => {
  document.title = 'Join · Arrow';
  if (remote && !session.ready) {
    const stop = watch(() => session.ready, (r) => { if (r) { stop(); void start(); } });
  } else void start();
});
// Signed in from this page (email and password in the box), or signed out.
watch(() => [session.userId, session.member?.user_id], ([id, joined], [was]) => {
  if (!remote || !session.ready) return;
  if (id && joined && d.step === 'signin') void start();
  else if (!id && was) { phase.value = 'ready'; go('signin', 'replace'); }
});

// Sign in ------------------------------------------------------------------------
function signIn(how: 'github' | 'email') {
  if (!remote) { demoIn.value = true; void start(); return; }
  // GitHub and email links leave the page; this brings them back to /join.
  rememberPendingJoin();
  storeDraft(d);
  if (how === 'github') {
    busy.value = true;
    void signInWithGitHub().then(({ error }) => { if (error) { busy.value = false; saveError.value = error.message; forgetPendingJoin(); } });
  } else {
    session.signInFor = 'join';
    session.signInOpen = true;
  }
}

// Saving -------------------------------------------------------------------------
const OFFLINE = /failed to fetch|networkerror|load failed|network request failed|fetch failed/i;
async function save(step: StepId, finish: boolean): Promise<boolean> {
  if (remote && !session.member) {
    saveError.value = 'You\'re signed in, but not in the workspace yet, so nothing was saved. Reload the page and try again; your answers are kept in this browser.';
    return false;
  }
  try {
    me.value = await saveProfile(fieldsUpTo(step, d, steps.value), finish);
    saveNote.value = '';
    return true;
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    if (OFFLINE.test(msg)) {
      if (finish) { saveError.value = 'Couldn\'t reach Arrow, so your profile isn\'t saved yet. Your answers are kept in this browser; check your connection and press Finish again.'; return false; }
      saveNote.value = 'Not saved yet: couldn\'t reach Arrow. Your answers are kept in this browser and go with the next step.';
      return true;
    }
    const f = fieldOfError(msg);
    if (f && steps.value.includes(f.step)) {
      if (f.step !== d.step) go(f.step);
      problems.value = { [f.field]: msg };
      // Not every field has a place for a message; then it goes by the buttons.
      void nextTick(() => { if (!root.value?.querySelector('section[data-step] .err')) saveError.value = msg; });
    } else saveError.value = msg;
    return false;
  }
}
function showProblems(p: Problems) {
  problems.value = p;
  void nextTick(() => root.value?.querySelector<HTMLElement>('[aria-invalid="true"], .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
}
async function next() {
  if (busy.value) return;
  // Editing saves every section at once; joining, the steps so far.
  for (const s of d.edit ? questions.value : [d.step]) {
    const p = problemsOf(s, d);
    if (!Object.keys(p).length) continue;
    if (s !== d.step) go(s);
    showProblems(p);
    return;
  }
  const finish = d.edit || d.step === last.value;
  busy.value = true;
  const ok = await save(d.edit ? last.value : d.step, finish);
  busy.value = false;
  if (!ok) return;
  if (!finish) { go(steps.value[steps.value.indexOf(d.step) + 1]); return; }
  const editing = d.edit;
  forgetDraft();
  finishedNow.value = true;
  if (editing) { say('Profile saved.'); void router.push('/you'); return; }
  go('done');
}
/** Leaves the edit without saving it. */
function cancel() { finishedNow.value = true; forgetDraft(); void router.push('/you'); }
function back() {
  const list = steps.value;
  const i = list.indexOf(d.step);
  if (i > 0 && list[i - 1] !== 'signin') go(list[i - 1]);
}
const canBack = computed(() => { const i = steps.value.indexOf(d.step); return i > 0 && steps.value[i - 1] !== 'signin'; });

// Answers ------------------------------------------------------------------------
const LANE_ICON: Record<Lane, IconName> = { engineer: 'ruler', hardware: 'wrench', fly: 'plane', code: 'chip', story: 'megaphone', dao: 'vote', follow: 'eye' };
const LANE_HINT: Record<Lane, string> = {
  engineer: 'CAD, electronics and aerodynamics', hardware: 'Print, machine, solder or assemble parts', fly: 'Fly missions, review logs and maintain aircraft',
  code: 'Firmware, QuiverHub and developer tools', story: 'Make videos, write guides or grow the community', dao: 'Proposals, funding and token economics',
  follow: 'Get updates and vote. Skips the work questions.',
};
const lanes = Object.keys(LANES) as Lane[];
function toggleLane(l: Lane) {
  if (d.lanes.includes(l)) d.lanes = d.lanes.filter((x) => x !== l);
  // Just following is on its own: it skips the work questions.
  else d.lanes = l === 'follow' ? ['follow'] : [...d.lanes.filter((x) => x !== 'follow'), l];
}
// The projects they follow (Gavin, Dec 14): one pane each on their dashboard.
const PROJECT_HINT: Record<string, string> = {
  quiver: 'Quadcopter', spearhead: 'Fixed-wing aircraft', caribou: 'Heavy-lift aircraft', longshot: 'Battery pack',
  community: 'Meet other members', dao: 'Vote on proposals', growth: 'Help run and grow Arrow',
};
const projectOpts = projects.map((p) => ({ id: p.id, name: p.short ?? p.label.replace('Arrow ', ''), hint: PROJECT_HINT[p.id] ?? p.kind, icon: p.icon }));
const followsAll = computed(() => projectOpts.every((o) => d.projects.includes(o.id)));
const followAll = () => { d.projects = followsAll.value ? [] : projectOpts.map((o) => o.id); };
// Goals to start from. One picked as it stands follows its answer: change the
// projects and the sentence changes too. Their own words are never replaced.
const ideas = computed(() => goalIdeas(d, projectOpts.filter((o) => d.projects.includes(o.id)).map((o) => o.name)));
watch(ideas, (now, was) => {
  const old = was.find((i) => i.text === d.wants_to_build.trim());
  if (old) d.wants_to_build = now.find((i) => i.id === old.id)?.text ?? '';
});
function useIdea(text: string) {
  const mine = d.wants_to_build.trim();
  if (mine.includes(text)) d.wants_to_build = mine.replace(text, '').replace(/ {2,}/g, ' ').trim();
  else d.wants_to_build = !mine || ideas.value.some((i) => i.text === mine) ? text : `${mine} ${text}`;
}
const EXTRA: Partial<Record<StepId, { label: string; hint: string }>> = {
  story: { label: 'Something you\'ve built', hint: 'The part the team reads closest' }, links: { label: 'Links and Discord', hint: 'So we can see your work and reach you' },
  place: { label: 'Place and tools', hint: 'Finds builds near you' }, time: { label: 'Time', hint: 'So we only suggest work that fits' },
  visibility: { label: 'Map and privacy', hint: 'You\'re off the map until you turn it on' },
};
const toggleProject = (id: string) => { d.projects = d.projects.includes(id) ? d.projects.filter((x) => x !== id) : [...d.projects, id]; };
const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const tools = Object.entries(TOOLS) as [Tool, string][];
const buildOptions = Object.entries(BUILD_OPTIONS) as [BuildOption, string][];
const wants = Object.entries(WANTS) as [Want, string][];
function toggleBuild(b: BuildOption) { d.build = toggleIn(d.build, b); if (d.build.length) d.buildNotNow = false; }
function buildNotNow() { d.buildNotNow = !d.buildNotNow; if (d.buildNotNow) d.build = []; }
const hoursOptions = computed(() => (d.hours && !HOURS.includes(d.hours) ? [...HOURS, d.hours] : HOURS));
const travelOptions = computed(() => (d.travel && !TRAVEL.includes(d.travel) ? [...TRAVEL, d.travel] : TRAVEL));
const mapChoice = computed(() => (!d.mapOn ? 'off' : d.mapAt));
/** Where they are, as signed-in people see it: the map's precision. */
const seenPlace = computed(() => ({ off: 'not where you are (you\'re off the map)', country: 'your country and local time, as on the map', city: 'your city and local time, as on the map' })[mapOf(d)]);
function setMap(v: 'city' | 'country' | 'off') { if (v === 'off') d.mapOn = false; else { d.mapOn = true; d.mapAt = v; } }
const zones = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return [] as string[]; } })();
const tzOptions = computed(() => (zones.includes(d.tz) || !d.tz ? zones : [d.tz, ...zones]));
const proven = computed(() => me.value?.github ?? session.member?.github ?? null);
const fromRef = computed(() => { try { return localStorage.getItem('superapp:join-ref') ?? me.value?.ref ?? ''; } catch { return ''; } });
function addWork() { if (d.work.length < 9) d.work = [...d.work, '']; }
const blurbLeft = computed(() => BLURB_MAX - d.blurb.trim().length);
const card = computed(() => cardOf(d, { github: proven.value, joined: (me.value?.claimed_at ?? undefined)?.slice(0, 7) }));
const mapPicks = computed(() => mapDisciplines(d));
function toggleMapDisc(x: string) {
  const cur = mapPicks.value;
  if (cur.includes(x)) { d.map_disciplines = cur.filter((y) => y !== x); d.mapPicked = true; return; }
  if (cur.length >= 3) { problems.value = { ...problems.value, map_disciplines: 'The card shows 3 at most. Take one off first.' }; return; }
  d.map_disciplines = [...cur, x];
  d.mapPicked = true;
  problems.value = { ...problems.value, map_disciplines: undefined };
}
const pickable = computed(() => [...d.can, ...d.learn.filter((x) => !d.can.includes(x))]);
// Any change to a field clears what was wrong with it.
watch(d, () => {
  if (!Object.keys(problems.value).length) return;
  const now = problemsOf(d.step, d);
  problems.value = Object.fromEntries(Object.entries(problems.value).filter(([k, v]) => v && now[k]));
}, { deep: true });

// Done ----------------------------------------------------------------------------
const doneMatches = ref<MatchItem[]>([]);
watch(() => d.step, async (s) => {
  if (s !== 'done') return;
  await loadAnswers(longshotGuide.project, longshotGuide.id);
  const pr = me.value?.profile;
  if (!pr) return;
  // The guide first, as somewhere to do one real thing, then a thread.
  const all = matchesFor(pr, threadState.threads, longshotGuide.steps, (q) => answers.list.some((a) => a.question === q));
  const first = all.find((m) => m.kind === 'guide') ?? all[0];
  doneMatches.value = [first, all.find((m) => m !== first && m.kind !== first?.kind) ?? all.find((m) => m !== first)].filter((m): m is MatchItem => !!m);
});
const doneName = computed(() => firstName(me.value?.name ?? d.name));
</script>

<template>
  <div ref="root" class="rg join">
    <div class="wizcard">
      <p v-if="phase === 'loading'" class="wizsub" role="status">Loading your profile…</p>
      <div v-else-if="phase === 'error'" class="loaderr">
        <p class="wizq" tabindex="-1">Couldn't load your profile</p>
        <p class="wizsub">{{ loadError }}. Your answers in this browser are safe.</p>
        <div class="center"><button class="btn primary" type="button" @click="start">Try again</button></div>
      </div>
      <template v-else>
        <nav v-if="qIndex >= 0" class="steps" :class="{ all: d.edit }" :aria-label="d.edit ? 'Your profile' : 'Steps'">
          <button v-for="(q, i) in questions" :key="q" type="button" :class="{ on: d.edit ? q === d.step : i <= qIndex }" :aria-current="q === d.step ? 'step' : undefined" :disabled="!d.edit && i > qIndex" :data-goto="q" @click="go(q)">{{ STEP_LABEL[q] }}</button>
        </nav>
        <div v-else class="spacer"></div>

        <!-- Sign in -->
        <section v-if="d.step === 'signin'" data-step="signin">
          <h1 class="wizq" tabindex="-1">Join Arrow</h1>
          <p class="wizsub">Four quick questions, about a minute. A person on the core team reads every profile.</p>
          <div class="signin">
            <button class="btn lg primary" type="button" :disabled="busy" @click="signIn('github')"><Icon name="github" :size="16" /> Continue with GitHub</button>
            <button class="btn lg" type="button" :disabled="busy" @click="signIn('email')"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg> Continue with email</button>
            <p class="why center">One Arrow account for this app, flights.arrowair.com and the forum. Discord sign-in is coming soon.</p>
            <p v-if="!remote" class="why center">Demo: there are no accounts here, so either button carries on as the demo visitor and your answers stay in this browser.</p>
            <p v-if="saveError" class="err center" role="alert">{{ saveError }}</p>
          </div>
        </section>

        <!-- Interests -->
        <section v-else-if="d.step === 'interests'" data-step="interests">
          <h1 class="wizq" tabindex="-1">What brings you to Arrow?</h1>
          <p class="wizsub">Choose any that interest you. Beginners are welcome.</p>
          <div class="opts" role="group" aria-label="What interests you">
            <button v-for="l in lanes" :key="l" type="button" class="opt" role="checkbox" :aria-checked="d.lanes.includes(l)" :data-lane="l" @click="toggleLane(l)">
              <Icon :name="LANE_ICON[l]" :size="18" class="ic" />
              <span class="otext"><b>{{ LANES[l] }}</b><span>{{ LANE_HINT[l] }}</span></span>
              <span class="box"><svg v-if="d.lanes.includes(l)" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>
            </button>
          </div>
          <p v-if="problems.lanes" class="err" role="alert">{{ problems.lanes }}</p>
        </section>

        <!-- Projects to follow: each one a pane on their dashboard (Gavin, Dec 14). -->
        <section v-else-if="d.step === 'projects'" data-step="projects">
          <h1 class="wizq" tabindex="-1">What would you like to follow?</h1>
          <p class="wizsub">Pick any for your dashboard. You can change these later.</p>
          <div class="opts" role="group" aria-label="Projects you follow">
            <button v-for="o in projectOpts" :key="o.id" type="button" class="opt" role="checkbox" :aria-checked="d.projects.includes(o.id)" :data-follow="o.id" @click="toggleProject(o.id)">
              <span class="ic"><AppIcon :app="o.id" :icon="o.icon" active :size="18" /></span>
              <span class="otext"><b>{{ o.name }}</b><span>{{ o.hint }}</span></span>
              <span class="box"><svg v-if="d.projects.includes(o.id)" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>
            </button>
          </div>
          <button type="button" class="textbtn" data-follow-all @click="followAll">{{ followsAll ? 'Clear all' : 'Follow everything' }}</button>
        </section>

        <!-- Goal, and the name it goes under -->
        <section v-else-if="d.step === 'goal'" data-step="goal">
          <h1 class="wizq" tabindex="-1">{{ following(d) ? 'What would you like to keep up with?' : 'What would you like to work on?' }}</h1>
          <p class="wizsub">Choose a starting point and edit it, or write your own.</p>
          <div v-if="ideas.length" class="picks ideas" role="group" aria-label="Starting points">
            <button v-for="i in ideas" :key="i.id" type="button" class="pick" :aria-pressed="d.wants_to_build.includes(i.text)" :data-idea="i.id" @click="useIdea(i.text)">{{ i.text }}</button>
          </div>
          <div class="field">
            <label class="label strong" for="wtb">Your goal</label>
            <textarea id="wtb" v-model="d.wants_to_build" class="input big" rows="4" maxlength="600" placeholder="A Longshot pack for my own Quiver, flight logs that make sense…" :aria-invalid="!!problems.wants_to_build" aria-describedby="wtb-err"></textarea>
            <p v-if="problems.wants_to_build" id="wtb-err" class="err" role="alert">{{ problems.wants_to_build }}</p>
          </div>
          <div class="field half">
            <label class="label strong" for="name">Your name</label>
            <input id="name" v-model="d.name" class="input big" autocomplete="name" maxlength="90" placeholder="As people will see it" :aria-invalid="!!problems.name" />
            <p v-if="problems.name" class="err" role="alert">{{ problems.name }}</p>
          </div>
        </section>

        <!-- Skills -->
        <section v-else-if="d.step === 'skills'" data-step="skills">
          <h1 class="wizq" tabindex="-1">Where do your skills fit?</h1>
          <p class="wizsub">Choose what you can do or want to learn. Tap a selection again to clear it.</p>
          <SkillRows v-model:can="d.can" v-model:learn="d.learn" :lanes="d.lanes" />
          <p v-if="problems.can" class="err" role="alert">{{ problems.can }}</p>
          <div v-if="d.edit" class="field">
            <span id="exp-l" class="label">How much experience, across the ones you can do?</span>
            <div class="seg" role="radiogroup" aria-labelledby="exp-l">
              <button v-for="x in EXPERIENCE" :key="x" type="button" role="radio" :aria-checked="d.experience === x" @click="d.experience = d.experience === x ? '' : x">{{ x }}</button>
            </div>
          </div>
        </section>

        <!-- The story -->
        <section v-else-if="d.step === 'story'" data-step="story">
          <h1 class="wizq" tabindex="-1">Tell us about something you've built, and what went wrong along the way.</h1>
          <p class="wizsub">The one question we really read. Specifics beat polish.</p>
          <div class="storybox">
            <div>
              <textarea v-model="d.story" class="input" rows="9" aria-label="Something you've built, and what went wrong" :aria-invalid="!!problems.story"
                placeholder="Name the thing, what broke, and what you changed."></textarea>
              <div class="row"><span class="why">Optional, but it's what we read first.</span><span class="count" :class="{ over: d.story.trim().length > 4000 }">{{ d.story.trim().length }} / 4000</span></div>
              <p v-if="problems.story" class="err" role="alert">{{ problems.story }}</p>
            </div>
            <div class="hint"><b>Why this question</b>A story with specifics is easy to follow up on and hard to fake. Name the thing, what broke, and what you changed.<br /><br /><b>Using an AI?</b>Fine. Edit it until it sounds like you. We weigh links and real work far more than polish.</div>
          </div>
        </section>

        <!-- Place and shop -->
        <section v-else-if="d.step === 'place'" data-step="place">
          <h1 class="wizq" tabindex="-1">Where are you, and what can you build with?</h1>
          <p class="wizsub">This is how we find people for builds near them.</p>
          <div class="formgrid">
            <div><label class="label" for="city">City (optional)</label><input id="city" v-model="d.city" class="input" autocomplete="address-level2" :aria-invalid="!!problems.city" /><p v-if="problems.city" class="err">{{ problems.city }}</p></div>
            <div><label class="label" for="country">Country</label><input id="country" v-model="d.country" class="input" autocomplete="country-name" :aria-invalid="!!problems.country" /><p v-if="problems.country" class="err">{{ problems.country }}</p></div>
            <div class="wide">
              <span id="map-l" class="label">On the map, show</span>
              <div class="seg" role="radiogroup" aria-labelledby="map-l">
                <button type="button" role="radio" :aria-checked="mapChoice === 'city'" @click="setMap('city')">My city</button>
                <button type="button" role="radio" :aria-checked="mapChoice === 'country'" @click="setMap('country')">Country only</button>
                <button type="button" role="radio" :aria-checked="mapChoice === 'off'" @click="setMap('off')">Don't show me</button>
              </div>
              <p v-if="d.mapOn && d.mapAt === 'city' && !d.city.trim()" class="why">No city: the map shows your country only.</p>
            </div>
            <div class="wide">
              <span id="tools-l" class="label">Tools you can use</span>
              <div class="picks" role="group" aria-labelledby="tools-l">
                <button v-for="[k, v] in tools" :key="k" type="button" class="pick" :aria-pressed="d.tools.includes(k)" :data-tool="k" @click="d.tools = toggleIn(d.tools, k)">{{ v }}</button>
              </div>
            </div>
            <div class="wide">
              <span id="build-l" class="label">Would you build Arrow hardware?</span>
              <div class="picks" role="group" aria-labelledby="build-l">
                <button v-for="[k, v] in buildOptions" :key="k" type="button" class="pick" :aria-pressed="d.build.includes(k)" @click="toggleBuild(k)">{{ v }}</button>
                <button type="button" class="pick" :aria-pressed="d.buildNotNow" @click="buildNotNow">Not now</button>
              </div>
            </div>
            <div class="wide">
              <span id="travel-l" class="label">For the right build, you'd travel</span>
              <div class="seg" role="radiogroup" aria-labelledby="travel-l">
                <button v-for="x in travelOptions" :key="x" type="button" role="radio" :aria-checked="d.travel === x" @click="d.travel = d.travel === x ? '' : x">{{ x }}</button>
              </div>
            </div>
          </div>
        </section>

        <!-- Time -->
        <section v-else-if="d.step === 'time'" data-step="time">
          <h1 class="wizq" tabindex="-1">How much time, and what do you want out of it?</h1>
          <p class="wizsub">Be honest. We only suggest work that fits.</p>
          <div class="formgrid">
            <div class="wide">
              <span id="hours-l" class="label">Time</span>
              <div class="picks" role="radiogroup" aria-labelledby="hours-l">
                <button v-for="x in hoursOptions" :key="x" type="button" class="pick" role="radio" :aria-checked="d.hours === x" @click="d.hours = d.hours === x ? '' : x">{{ x }}</button>
              </div>
            </div>
            <div class="wide">
              <span id="when-l" class="label">When</span>
              <div class="picks" role="group" aria-labelledby="when-l">
                <button v-for="x in WHEN" :key="x" type="button" class="pick" :aria-pressed="d.when.includes(x)" @click="d.when = toggleIn(d.when, x)">{{ x }}</button>
              </div>
            </div>
            <div>
              <label class="label" for="tz">Time zone</label>
              <select v-if="tzOptions.length" id="tz" v-model="d.tz" class="input" :aria-invalid="!!problems.tz"><option v-for="z in tzOptions" :key="z" :value="z">{{ z.replace(/_/g, ' ') }}</option></select>
              <input v-else id="tz" v-model="d.tz" class="input" :aria-invalid="!!problems.tz" />
              <p v-if="problems.tz" class="err">{{ problems.tz }}</p>
              <p v-else class="why">From your browser. Change it if that's wrong.</p>
            </div>
            <div class="hide-sm"></div>
            <div class="wide">
              <span id="wants-l" class="label">What do you want out of it?</span>
              <div class="picks" role="group" aria-labelledby="wants-l">
                <button v-for="[k, v] in wants" :key="k" type="button" class="pick" :aria-pressed="d.wants.includes(k)" @click="d.wants = toggleIn(d.wants, k)">{{ v }}</button>
              </div>
            </div>
            <div class="wide">
              <label class="label" for="never">Anything you never want to be asked to do? (optional)</label>
              <input id="never" v-model="d.never" class="input" placeholder="e.g. social media, cold outreach" :aria-invalid="!!problems.never" />
              <p v-if="problems.never" class="err">{{ problems.never }}</p>
            </div>
          </div>
        </section>

        <!-- Links -->
        <section v-else-if="d.step === 'links'" data-step="links">
          <h1 class="wizq" tabindex="-1">Where can we see your work?</h1>
          <p class="wizsub">Links carry more weight than anything you write about yourself.</p>
          <div class="formgrid">
            <div><label class="label" for="discord"><Icon name="discord" :size="13" /> Discord username</label><input id="discord" v-model="d.discord" class="input" placeholder="maya.builds" autocomplete="off" :aria-invalid="!!problems.discord" /><p v-if="problems.discord" class="err">{{ problems.discord }}</p></div>
            <div>
              <label class="label" for="github"><Icon name="github" :size="13" /> GitHub</label>
              <input v-if="proven" id="github" class="input" :value="`${proven} · signed in`" disabled />
              <template v-else><input id="github" v-model="d.github" class="input" placeholder="your-login" autocomplete="off" :aria-invalid="!!problems.github" /><p v-if="problems.github" class="err">{{ problems.github }}</p></template>
            </div>
            <div><label class="label" for="x"><Icon name="x-logo" :size="12" /> X</label><input id="x" v-model="d.x" class="input" placeholder="@handle" autocomplete="off" :aria-invalid="!!problems.x" /><p v-if="problems.x" class="err">{{ problems.x }}</p></div>
            <div><label class="label" for="linkedin">LinkedIn</label><input id="linkedin" v-model="d.linkedin" class="input" placeholder="linkedin.com/in/…" autocomplete="off" :aria-invalid="!!problems.linkedin" /><p v-if="problems.linkedin" class="err">{{ problems.linkedin }}</p></div>
            <div class="wide">
              <label class="label" for="work0">Projects, videos, CAD, a portfolio</label>
              <div class="worklist">
                <template v-for="(_, i) in d.work" :key="i">
                  <input :id="`work${i}`" v-model="d.work[i]" class="input" :aria-label="i ? `Another link ${i + 1}` : undefined" placeholder="youtube.com/watch?v=…, printables.com/@you, github.com/you/project" autocomplete="off" :aria-invalid="!!problems[`work${i}`]" />
                  <p v-if="problems[`work${i}`]" class="err">{{ problems[`work${i}`] }}</p>
                </template>
              </div>
              <button v-if="d.work.length < 9" class="btn sm ghost addlink" type="button" @click="addWork">+ Add another</button>
              <p v-if="problems.work" class="err">{{ problems.work }}</p>
            </div>
            <div class="wide">
              <span id="heard-l" class="label">How did you hear about Arrow?</span>
              <div class="picks" role="radiogroup" aria-labelledby="heard-l">
                <button v-for="x in HEARD" :key="x" type="button" class="pick" role="radio" :aria-checked="d.heard_from === x" @click="d.heard_from = d.heard_from === x ? '' : x">{{ x }}</button>
              </div>
              <p v-if="fromRef && heardFromRef(fromRef) && d.heard_from === heardFromRef(fromRef)" class="why">Filled in from your link ({{ fromRef }}). Change it if that's wrong.</p>
            </div>
          </div>
        </section>

        <!-- Who sees what -->
        <section v-else-if="d.step === 'visibility'" data-step="visibility">
          <h1 class="wizq" tabindex="-1">Who sees what</h1>
          <p class="wizsub">You can change all of this later, or take yourself off the map.</p>
          <div class="grid2">
            <div>
              <span class="label">Your public card, on the map</span>
              <ProfileCard :card="card" data-card-preview />
              <p class="why">Up to 3 disciplines and {{ BLURB_MAX }} characters, no links: the map's rules.</p>
              <div class="field">
                <div class="row"><label class="label" for="blurb">One line about you</label><span class="count" :class="{ over: blurbLeft < 0 }" data-blurb-count>{{ blurbLeft }}</span></div>
                <textarea id="blurb" v-model="d.blurb" class="input" rows="2" placeholder="Utility field tech in Houston. Built a 14S e-bike pack from salvaged cells." :aria-invalid="!!problems.blurb"></textarea>
                <p v-if="problems.blurb" class="err" role="alert">{{ problems.blurb }}</p>
              </div>
              <div v-if="pickable.length" class="field">
                <span id="md-l" class="label">On the card ({{ mapPicks.length }} of 3)</span>
                <div class="picks" role="group" aria-labelledby="md-l">
                  <button v-for="x in pickable" :key="x" type="button" class="pick" :aria-pressed="mapPicks.includes(x)" :data-mapd="x" @click="toggleMapDisc(x)">{{ x }}</button>
                </div>
                <p v-if="problems.map_disciplines" class="err" role="alert">{{ problems.map_disciplines }}</p>
              </div>
            </div>
            <div class="vis">
              <button type="button" class="toggle" role="switch" :aria-checked="d.mapOn" data-toggle="map" @click="d.mapOn = !d.mapOn"><span class="sw"></span><span>Show me on the contributor map</span></button>
              <div v-if="d.mapOn && (!d.country.trim() || problems.country)" class="field sub">
                <label class="label" for="vcountry">Country (the map needs at least this)</label>
                <input id="vcountry" v-model="d.country" class="input" autocomplete="country-name" :aria-invalid="!!problems.country" />
                <p v-if="problems.country" class="err" role="alert">{{ problems.country }}</p>
              </div>
              <button type="button" class="toggle" role="switch" :aria-checked="d.call_ok" data-toggle="call" @click="d.call_ok = !d.call_ok"><span class="sw"></span><span>I'm up for a 20-minute intro call with the core team</span></button>
              <div v-if="d.call_ok" class="sub">
                <div class="picks" role="group" aria-label="Times that suit you">
                  <button v-for="x in CALL_WINDOWS" :key="x" type="button" class="pick sm" :aria-pressed="d.call_windows.includes(x)" @click="d.call_windows = toggleIn(d.call_windows, x)">{{ x }}</button>
                </div>
                <p class="why">Your time zone: {{ d.tz.replace(/_/g, ' ') }}.</p>
              </div>
              <div class="callout" data-who-sees><Icon name="eye" :size="14" /><div><b>Anyone signed in to Arrow</b> sees your profile: what you want to build, the story, what you can do, links, tools and time, and {{ seenPlace }}. What you never want to be asked and your call times stay with you and the core team. Everyone else sees only your card, and only if you're on the map.</div></div>
            </div>
          </div>
        </section>

        <!-- Done -->
        <section v-else-if="d.step === 'done'" data-step="done">
          <div class="donehero">
            <div class="ok"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></div>
            <h1 class="wizq" tabindex="-1">You're in{{ doneName ? `, ${doneName}` : '' }}</h1>
            <p class="wizsub">{{ mapOf(d) !== 'off' && me?.map !== 'off' ? 'You\'re on the map. ' : '' }}A person on the core team reads every profile. If there's a fit, Thomas or a project lead will get in touch, usually within a week.</p>
          </div>
          <div class="next3">
            <div class="it">
              <span class="k">01</span>
              <div class="grow" v-if="doneMatches[0]"><b>{{ doneMatches[0].title }}</b><span class="muted">{{ doneMatches[0].where }} · {{ doneMatches[0].because.replace(/^because: /, '') }}</span></div>
              <div class="grow" v-else><b>See what's being built</b><span class="muted">Longshot, Arrow's battery pack, at a glance: what's done and what's next.</span></div>
              <RouterLink class="btn sm" :to="doneMatches[0]?.to ?? '/longshot/overview/summary'">Open</RouterLink>
            </div>
            <div class="it">
              <span class="k">02</span>
              <div class="grow"><b>Say hello in #introductions</b><span class="muted">We drafted a hello from your answers. Edit it and post it on Arrow's Discord.</span></div>
              <RouterLink class="btn sm" to="/you">See draft</RouterLink>
            </div>
            <div class="it">
              <span class="k">03</span>
              <template v-if="WELCOME_CALL">
                <div class="grow"><b>{{ WELCOME_CALL.label }}</b><span class="muted">{{ WELCOME_CALL.detail }}</span></div>
                <a v-if="WELCOME_CALL.url" class="btn sm" :href="WELCOME_CALL.url" target="_blank" rel="noopener">Add to calendar</a>
              </template>
              <template v-else-if="doneMatches[1]">
                <div class="grow"><b>{{ doneMatches[1].title }}</b><span class="muted">{{ doneMatches[1].where }} · {{ doneMatches[1].because.replace(/^because: /, '') }}</span></div>
                <RouterLink class="btn sm" :to="doneMatches[1].to">Open</RouterLink>
              </template>
              <template v-else>
                <div class="grow"><b>Come and say hi on Discord</b><span class="muted">Most of Arrow's talk happens there.</span></div>
                <a class="btn sm" :href="DISCORD_INVITE" target="_blank" rel="noopener">Open Discord</a>
              </template>
            </div>
          </div>
          <section class="extras" aria-labelledby="extras-h" data-extras>
            <h2 id="extras-h">Add more when you like</h2>
            <p class="why">All optional. It helps the team match you with work.</p>
            <div class="opts">
              <RouterLink v-for="x in EXTRA_STEPS" :key="x" class="opt link" :to="{ path: '/join', query: { step: x } }" :data-extra="x">
                <span class="otext"><b>{{ EXTRA[x]!.label }}</b><span>{{ EXTRA[x]!.hint }}</span></span><Icon name="chevron-right" :size="14" class="go" />
              </RouterLink>
            </div>
          </section>
          <div class="wiznav">
            <span class="skip"></span>
            <RouterLink class="btn primary lg" to="/you">Go to your dashboard</RouterLink>
          </div>
        </section>

        <div v-if="d.step !== 'signin' && d.step !== 'done'" class="wiznav">
          <button v-if="d.edit" class="btn ghost lg" type="button" data-cancel @click="cancel">Cancel</button>
          <button v-else-if="canBack" class="btn ghost lg" type="button" @click="back">Back</button>
          <span class="skip" role="status">
            <span v-if="saveNote" class="note">{{ saveNote }}</span>
            <span v-else-if="d.step === 'interests' && !d.edit">{{ d.lanes.length }} selected</span>
            <span v-else-if="d.step === 'skills'" data-counts>{{ d.can.length }} can do · {{ d.learn.length }} to learn</span>
            <!-- In the bar, so it's on screen when they press Finish. -->
            <small v-if="!d.edit && d.step === last" data-who-sees-short>Anyone signed in to Arrow can see your profile.</small>
          </span>
          <button class="btn primary lg" type="button" :disabled="busy" data-next @click="next">{{ d.edit ? 'Save profile' : d.step === last ? 'Finish' : 'Continue' }}</button>
        </div>
        <p v-if="saveError && d.step !== 'signin'" class="err right" role="alert">{{ saveError }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.join { display: flex; flex-direction: column; align-items: center; padding: 20px 16px 40px; }
.wizcard { width: min(720px, 100%); }
.spacer { height: 20px; }
.steps { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; margin-bottom: 32px; }
.steps button { padding: 0 0 10px; border: 0; border-bottom: 3px solid var(--slate-a4); background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); text-align: left; cursor: pointer; transition: border-color 0.2s; }
.steps button:disabled { cursor: default; }
.steps button.on { border-bottom-color: var(--indigo-9); color: var(--indigo-11); }
.steps button:not(:disabled):hover { color: var(--fg); }
.steps button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
/* Editing: every section, as plain tabs. */
.steps.all { display: flex; flex-wrap: wrap; gap: 4px 18px; border-bottom: 1px solid var(--slate-a3); }
.steps.all button { margin-bottom: -1px; padding: 8px 0; border-bottom: 2px solid transparent; }
.steps.all button.on { border-bottom-color: var(--fg); color: var(--fg); }
.wizq { margin: 0; color: var(--fg); font-size: 30px; font-weight: 600; line-height: 1.2; letter-spacing: -0.025em; outline: none; text-wrap: balance; }
.wizsub { max-width: 600px; margin: 8px 0 24px; color: var(--fg-muted); font-size: 15px; line-height: 1.5; }
[data-step='signin'], .donehero, .loaderr { text-align: center; }
:is([data-step='signin'], .donehero, .loaderr) .wizsub { margin-inline: auto; }
.center { text-align: center; justify-content: center; }
.right { text-align: right; }
.faint { color: var(--fg-faint); }
.small { font-size: var(--text-sm); }
.muted { color: var(--fg-muted); }
.row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-top: 6px; }
.row .label { margin: 0; }
.field { margin-top: 14px; }
.field.sub, .sub { margin: -4px 0 0 40px; }

.signin { display: grid; gap: 10px; max-width: 380px; margin: 0 auto; }
.signin .why { margin: 4px 0 0; }
.input.big { padding: 10px 12px; border-radius: 10px; font-size: 15px; }
.rg .label.strong { color: var(--fg); font-size: var(--text-base); font-weight: 500; }
.field.half { max-width: 350px; }
.ideas { margin-bottom: 22px; }
.ideas .pick { min-height: 36px; padding: 6px 13px; }
.opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.opt { display: flex; align-items: center; gap: 14px; min-height: 76px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--slate-a2); color: inherit; font: inherit; text-align: left; text-decoration: none; cursor: pointer; }
/* An odd one out takes the whole row. */
.opt:last-child:nth-child(odd) { grid-column: 1 / -1; }
.opt:hover { border-color: var(--slate-a7); }
.opt[aria-checked='true'] { border-color: var(--indigo-9); background: var(--indigo-a3); }
.opt .ic { display: grid; place-items: center; flex: none; color: var(--fg-muted); }
.opt[aria-checked='true'] .ic { color: var(--indigo-11); }
.otext { flex: 1; min-width: 0; }
.opt b { display: block; margin-bottom: 1px; color: var(--fg); font-size: 14px; font-weight: 500; }
.otext span { color: var(--fg-muted); font-size: var(--text-base); line-height: 1.45; }
.opt .box { display: grid; place-items: center; width: 18px; height: 18px; flex: none; border: 1.5px solid var(--slate-7); border-radius: 5px; color: #fff; }
.opt[aria-checked='true'] .box { border-color: var(--indigo-9); background: var(--indigo-9); }
.textbtn { margin-top: 12px; padding: 4px 0; border: 0; background: none; color: var(--link); font: inherit; font-size: var(--text-base); cursor: pointer; }
.textbtn:hover { text-decoration: underline; }
.extras { margin-top: 30px; }
.extras h2 { margin: 0; color: var(--fg); font-size: var(--text-md); font-weight: 600; }
.extras .why { margin: 2px 0 12px; }
.extras .opt { min-height: 0; padding: 11px 14px; }
.extras .go { flex: none; color: var(--fg-faint); }

.storybox { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 14px; }
.hint { padding: 12px 14px; border: 1px solid var(--border-soft); border-radius: 12px; background: var(--slate-a2); color: var(--fg-muted); font-size: var(--text-base); line-height: 1.5; }
.hint b { display: block; margin-bottom: 4px; color: var(--fg-2); font-weight: 500; }

.formgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 14px; }
.formgrid .wide { grid-column: 1 / -1; }
.worklist { display: grid; gap: 6px; }
.worklist .err { margin: 0 0 4px; }
.addlink { margin-top: 6px; padding-left: 0; }

.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: start; }
.vis { display: grid; gap: 14px; }
.pick.sm { min-height: 26px; font-size: var(--text-sm); }

.donehero { text-align: center; }
.donehero .ok { display: grid; place-items: center; width: 46px; height: 46px; margin: 0 auto 14px; border-radius: 50%; background: var(--jade-a3); color: var(--jade-11); }
.next3 { display: grid; gap: 8px; margin-top: 4px; }
.next3 .it { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; border: 1px solid var(--border-soft); border-radius: 12px; background: var(--slate-a2); }
.next3 .k { padding-top: 3px; color: var(--indigo-11); font: 600 11px/1 var(--font-mono); }
.next3 .grow { flex: 1; min-width: 0; }
.next3 b { display: block; color: var(--fg); font-weight: 500; }
.next3 .muted { font-size: var(--text-sm); }

.wiznav { position: sticky; bottom: 0; z-index: 1; display: flex; align-items: center; gap: 14px; margin-top: 28px; padding: 16px 0; border-top: 1px solid var(--slate-a4); background: var(--slot-bg); }
.wiznav .btn.ghost { padding-left: 0; padding-right: 8px; }
.wiznav .btn.ghost:hover { background: none; }
.wiznav .skip > * { display: block; }
.wiznav small { font-size: var(--text-sm); }
.wiznav .skip { flex: 1; min-width: 0; color: var(--fg-muted); font-size: var(--text-base); }
.wiznav .note { color: var(--amber-11); }
.loaderr .center { display: flex; }

@media (max-width: 767px) {
  .join { padding: 14px var(--page-x) 28px; }
  .wizq { font-size: 23px; }
  .steps { margin-bottom: 22px; }
  .wizsub { font-size: 13.5px; margin-bottom: 18px; }
  .opts, .formgrid, .grid2, .storybox { grid-template-columns: minmax(0, 1fr); }
  .hide-sm { display: none; }
  .field.sub, .sub { margin-left: 0; }
  .wiznav { margin-top: 22px; padding: 10px 0; }
  .wiznav .skip { font-size: 11.5px; }
}
</style>
