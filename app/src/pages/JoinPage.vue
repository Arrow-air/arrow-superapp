<script setup lang="ts">
// #/join: sign in, then one sentence to fill in (JoinSentence.vue; Gavin, Dec
// 29): a name, interests, projects to follow, skills. That finishes the
// profile. The rest (story, place, time, links, privacy) is optional, offered
// on their dashboard (ProfileExtras.vue). Someone editing a finished profile here gets every
// section as a tab instead. Answers stay in this browser until saved
// (modules/registry/join.ts); they're saved once they're signed in.
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '../frame/Icon.vue';
import ProfileCard from '../modules/registry/ProfileCard.vue';
import SkillRows from '../modules/registry/SkillRows.vue';
import JoinSentence from '../modules/registry/JoinSentence.vue';
import {
  CALL_WINDOWS, EXPERIENCE, HEARD, HOURS, STEPS as STEP_ORDER, STEP_LABEL, TRAVEL, WHEN,
  blankDraft, cardOf, changedFrom, draftFrom, fieldOfError, fieldsUpTo, following, forgetDraft, forgetPendingJoin, goalIdeas, goalOf, heardFromRef,
  loadDraft, mapDisciplines, mapOf, problemsOf, questionSteps, readGoal, rememberPendingJoin, stepsFor, storeDraft, toggleGoal,
  type JoinDraft, type Problems, type StepId,
} from '../modules/registry/join';
import JoinDone from '../modules/registry/JoinDone.vue';
import { BLURB_MAX, BUILD_OPTIONS, DEMO_ME, LANES, TOOLS, WANTS, myProfile, rememberJoinRef, saveProfile, type BuildOption, type Lane, type Person, type Tool, type Want } from '../lib/registry';
import { remote } from '../lib/backend';
import AppIcon from '../frame/AppIcon.vue';
import { projects } from '../frame/nav';
import { joining } from '../frame/quiet';
import { DEMO_NAME } from '../frame/account';
import LookPicker from '../modules/registry/LookPicker.vue';
import { keepLook, lookFor } from '../lib/look';
import { say, session, signInWithGitHub } from '../lib/session';
import type { IconName } from '../frame/icons';
import '../modules/registry/registry.css';

// Every question, choice and limit in plain text, for someone's own agent
// (public/join.txt: keep it in step with the questions here).
const AGENT_GUIDE = `${import.meta.env.BASE_URL}join.txt`;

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
const saveError = ref('');
const problems = ref<Problems>({});
const root = ref<HTMLElement>();

const steps = computed(() => stepsFor(d, signedIn.value));
const questions = computed(() => questionSteps(d, signedIn.value));
const qIndex = computed(() => questions.value.indexOf(d.step));
const isFinished = computed(() => !!me.value?.profile?.finished_at);
const hasAnswers = (x: JoinDraft) => !!(x.wants_to_build.trim() || x.lanes.length || x.can.length || x.learn.length || x.story.trim());

// Joining, it's one sentence with menus; the sections are for editing.
const asSentence = computed(() => signedIn.value && !d.edit && d.step !== 'signin' && d.step !== 'done');

// Steps ------------------------------------------------------------------------
const last = computed(() => questions.value[questions.value.length - 1]);
/** The step someone may be on: sign-in first; joining, just the sentence. */
function allowed(s: StepId): StepId {
  if (!signedIn.value) return 'signin';
  if (s === 'done') return finishedNow.value || isFinished.value ? 'done' : 'interests';
  if (!d.edit) return 'interests';
  return s === 'signin' ? 'interests' : steps.value.includes(s) ? s : last.value;
}
function go(s: StepId, how: 'push' | 'replace' = 'push') {
  // Back from the last screen to add something: now they're editing.
  if (isFinished.value && s !== 'done' && !d.edit) { d.edit = true; finishedNow.value = false; }
  const t = allowed(s);
  problems.value = {};
  saveError.value = '';
  discarding.value = false;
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
    if (me.value?.profile) me.value.profile.look ??= lookFor(userKey.value);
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
    // Not answered yet: read from the link they joined by, for them to check under Links.
    if (me.value.profile?.heard_from == null) d.heard_from = heard || heardFromRef(me.value.ref);
    d.step = 'interests';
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
async function save(): Promise<boolean> {
  if (remote && !session.member) {
    saveError.value = 'You\'re signed in, but not in the workspace yet, so nothing was saved. Reload the page and try again; your answers are kept in this browser.';
    return false;
  }
  try {
    me.value = await saveProfile(fieldsUpTo(last.value, d, steps.value), true);
    keepLook(userKey.value, d.look);
    return true;
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    if (OFFLINE.test(msg)) { saveError.value = 'Couldn\'t reach Arrow, so your profile isn\'t saved yet. Your answers are kept in this browser; check your connection and try again.'; return false; }
    const f = fieldOfError(msg);
    // Joining, Discord is asked with their name; there's no Links step yet.
    if (f?.field === 'discord' && !d.edit) f.step = 'goal';
    if (f && steps.value.includes(f.step)) {
      if (d.edit && f.step !== d.step) go(f.step);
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
  // Everything goes at once.
  for (const s of questions.value) {
    const p = problemsOf(s, d);
    if (!Object.keys(p).length) continue;
    if (d.edit && s !== d.step) go(s);
    showProblems(p);
    return;
  }
  busy.value = true;
  const ok = await save();
  busy.value = false;
  if (!ok) return;
  const editing = d.edit;
  forgetDraft();
  finishedNow.value = true;
  if (editing) { say('Profile saved.'); void router.push('/you'); return; }
  go('done');
}
/** Leaves the edit without saving it, asking first if that loses anything. */
const discarding = ref(false);
function cancel() {
  if (me.value && changedFrom(me.value, d)) {
    discarding.value = true;
    void nextTick(() => root.value?.querySelector<HTMLElement>('[data-keep]')?.focus());
    return;
  }
  discard();
}
function keepEditing() {
  discarding.value = false;
  void nextTick(() => root.value?.querySelector<HTMLElement>('[data-cancel]')?.focus());
}
function discard() { finishedNow.value = true; forgetDraft(); void router.push('/you'); }

// Answers ------------------------------------------------------------------------
const LANE_ICON: Record<Lane, IconName> = { engineer: 'ruler', hardware: 'wrench', fly: 'plane', code: 'chip', story: 'megaphone', dao: 'vote', follow: 'eye' };
const LANE_HINT: Record<Lane, string> = {
  engineer: 'CAD, electronics and aircraft design', hardware: 'Print and assemble', fly: 'Missions and flight logs',
  code: 'Apps, firmware, docs and tools', story: 'Videos, guides and social media', dao: 'Proposals, tokens and funding',
  follow: 'Updates and votes, no work questions',
};
// In small groups, so a step reads as a few short lists rather than a wall.
const LANE_SETS: { label: string; lanes: Lane[] }[] = [
  { label: 'Build and fly', lanes: ['engineer', 'hardware', 'code', 'fly'] },
  { label: 'Share and run', lanes: ['story', 'dao'] },
  { label: 'Not looking to work on anything?', lanes: ['follow'] },
];
function toggleLane(l: Lane) {
  if (d.lanes.includes(l)) d.lanes = d.lanes.filter((x) => x !== l);
  // Just following is on its own: it skips the work questions.
  else d.lanes = l === 'follow' ? ['follow'] : [...d.lanes.filter((x) => x !== 'follow'), l];
}
// The projects they follow (Gavin, Dec 14): one pane each on their dashboard.
const PROJECT_HINT: Record<string, string> = {
  quiver: 'Quadcopter', spearhead: 'Fixed-wing aircraft', caribou: 'Heavy-lift aircraft', longshot: 'Battery pack',
  community: 'Meet other members', dao: 'Vote on proposals', growth: 'Help run Arrow',
};
const projectOpts = projects.map((p) => ({ id: p.id, name: p.short ?? p.label.replace('Arrow ', ''), hint: PROJECT_HINT[p.id] ?? p.kind, icon: p.icon, accent: p.accent as string }));
// Anything new in the nav lands with the rest of Arrow.
const HARDWARE = ['quiver', 'spearhead', 'caribou', 'longshot'];
const PROJECT_SETS = [
  { label: 'Aircraft and hardware', items: projectOpts.filter((o) => HARDWARE.includes(o.id)) },
  { label: 'Across Arrow', items: projectOpts.filter((o) => !HARDWARE.includes(o.id)) },
];
const followsAll = computed(() => projectOpts.every((o) => d.projects.includes(o.id)));
const followAll = () => { d.projects = followsAll.value ? [] : projectOpts.map((o) => o.id); };
// Goals to start from, as many as fit, joined into one sentence. Picked as they
// stand they follow their answers: change the projects and the sentence changes
// too. Their own words are never replaced.
const ideas = computed(() => goalIdeas(d, projectOpts.filter((o) => d.projects.includes(o.id)).map((o) => o.name)));
watch(ideas, (now, was) => {
  if (!d.edit) return; // the sentence writes its own
  const { lead, rest } = readGoal(d.wants_to_build, was);
  if (lead.length) d.wants_to_build = (goalOf(now.filter((i) => lead.includes(i.id))) + rest).trim();
});
const pickedIdeas = computed(() => readGoal(d.wants_to_build, ideas.value).picked);
const useIdea = (id: string) => { d.wants_to_build = toggleGoal(d.wants_to_build, ideas.value, id); };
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

const nextLabel = computed(() => (d.edit ? 'Save profile' : 'Join Arrow'));

// The quiet frame while they're joining, and a way out that keeps their answers.
const quiet = computed(() => !d.edit && d.step !== 'done');
watch(quiet, (v) => { joining.value = v; }, { immediate: true, flush: 'sync' });
onUnmounted(() => { joining.value = true; });
async function leave() {
  if (busy.value) return;
  // What's answered is in this browser; signed in, it goes to their profile too
  // when it can, and leaving doesn't wait on it being right.
  const at = d.lanes.length ? last.value : 'interests';
  if (signedIn.value && d.step !== 'signin' && !Object.keys(problemsOf(at, d)).length) {
    busy.value = true;
    try { await saveProfile(fieldsUpTo(at, d, steps.value), false); } catch { /* kept in this browser */ }
    busy.value = false;
  }
  void router.push('/');
}
</script>

<template>
  <div ref="root" class="rg join">
    <Teleport v-if="quiet" defer to="#join-actions">
      <button type="button" class="leave" :disabled="busy" data-leave @click="leave">{{ d.step === 'signin' ? 'Exit' : 'Save and exit' }}</button>
    </Teleport>
    <div class="wizcard" :class="{ wide: asSentence || d.step === 'done' }">
      <p v-if="phase === 'loading'" class="wizsub" role="status">Loading your profile…</p>
      <div v-else-if="phase === 'error'" class="loaderr">
        <p class="wizq" tabindex="-1">Couldn't load your profile</p>
        <p class="wizsub">{{ loadError }}. Your answers in this browser are safe.</p>
        <div class="center"><button class="btn primary" type="button" @click="start">Try again</button></div>
      </div>
      <JoinSentence v-else-if="asSentence" :draft="d" :problems="problems" :busy="busy" :error="saveError" :submit-label="nextLabel" :hardware="PROJECT_SETS[0].items" :across="PROJECT_SETS[1].items" :lane-icon="LANE_ICON" :lane-hint="LANE_HINT" :account-photo="session.member?.avatar_url" @lane="toggleLane" @submit="next" />
      <template v-else>
        <nav v-if="qIndex >= 0" class="steps" aria-label="Your profile">
          <button v-for="q in questions" :key="q" type="button" :class="{ on: q === d.step }" :aria-current="q === d.step ? 'step' : undefined" :data-goto="q" @click="go(q)">{{ STEP_LABEL[q] }}</button>
        </nav>
        <div v-else-if="d.step !== 'done'" class="spacer"></div>

        <!-- Sign in -->
        <section v-if="d.step === 'signin'" data-step="signin">
          <h1 class="wizq" tabindex="-1">Join Arrow</h1>
          <p class="wizsub">Arrow is a community that designs, builds and flies its own aircraft, from the Quiver quadcopter to the Longshot battery pack.</p>
          <div class="signin">
            <button class="btn lg primary" type="button" :disabled="busy" @click="signIn('github')"><Icon name="github" :size="16" /> Continue with GitHub</button>
            <button class="btn lg" type="button" :disabled="busy" @click="signIn('email')"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg> Continue with email</button>
            <p class="why center">Your name and one sentence to fill in, about a minute. A person on the core team reads every profile.</p>
            <p class="why center">One Arrow account for this app, flights.arrowair.com and the forum. Discord sign-in is coming soon.</p>
            <p class="why center">Is an AI agent filling this in for you? <a :href="AGENT_GUIDE" target="_blank" rel="noopener" data-agent-guide>Here's its guide</a>.</p>
            <p v-if="!remote" class="why center">Demo: there are no accounts here, so either button carries on as the demo visitor and your answers stay in this browser.</p>
            <p v-if="saveError" class="err center" role="alert">{{ saveError }}</p>
          </div>
        </section>

        <!-- Interests -->
        <section v-else-if="d.step === 'interests'" data-step="interests">
          <h1 class="wizq" tabindex="-1">What brings you to Arrow?</h1>
          <p class="wizsub">Choose any that interest you. Beginners are welcome.</p>
          <div v-for="(set, i) in LANE_SETS" :key="set.label" class="optset" role="group" :aria-labelledby="`lanes-${i}`">
            <h2 :id="`lanes-${i}`">{{ set.label }}</h2>
            <button v-for="l in set.lanes" :key="l" type="button" class="opt" role="checkbox" :aria-checked="d.lanes.includes(l)" :data-lane="l" @click="toggleLane(l)">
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
          <div v-for="(set, i) in PROJECT_SETS" :key="set.label" class="optset" role="group" :aria-labelledby="`projects-${i}`">
            <h2 :id="`projects-${i}`">{{ set.label }}</h2>
            <button v-for="o in set.items" :key="o.id" type="button" class="opt" role="checkbox" :aria-checked="d.projects.includes(o.id)" :data-follow="o.id" @click="toggleProject(o.id)">
              <span class="ic"><AppIcon :app="o.id" :icon="o.icon" active :size="18" /></span>
              <span class="otext"><b>{{ o.name }}</b><span>{{ o.hint }}</span></span>
              <span class="box"><svg v-if="d.projects.includes(o.id)" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>
            </button>
          </div>
          <button type="button" class="textbtn" data-follow-all @click="followAll">{{ followsAll ? 'Clear all' : 'Follow everything' }}</button>
        </section>

        <!-- Goal, and the name it goes under -->
        <section v-else-if="d.step === 'goal'" data-step="goal">
          <h1 class="wizq" tabindex="-1">Your bio</h1>
          <p class="wizsub">Who you are, what you've done and what you'd like to work on. It goes on your profile, and the core team reads it.{{ ideas.length ? ' Tap any that fit to start it off.' : '' }}</p>
          <div v-if="ideas.length" class="picks ideas" role="group" aria-label="Starting points">
            <button v-for="i in ideas" :key="i.id" type="button" class="pick" :aria-pressed="pickedIdeas.includes(i.id)" :data-idea="i.id" @click="useIdea(i.id)">{{ i.text }}</button>
          </div>
          <div class="field">
            <label class="label strong" for="wtb">In your own words</label>
            <textarea id="wtb" v-model="d.wants_to_build" class="input big" rows="4" maxlength="600" placeholder="I'm a mechanical engineer and I fly FPV at weekends. I'd like to help design payload mounts for Quiver." :aria-invalid="!!problems.wants_to_build" aria-describedby="wtb-err"></textarea>
            <p v-if="problems.wants_to_build" id="wtb-err" class="err" role="alert">{{ problems.wants_to_build }}</p>
          </div>
          <div class="formgrid who">
            <div>
              <label class="label strong" for="name">Your name</label>
              <input id="name" v-model="d.name" class="input big" autocomplete="name" maxlength="90" placeholder="As people will see it" :aria-invalid="!!problems.name" />
              <p v-if="problems.name" class="err" role="alert">{{ problems.name }}</p>
            </div>
          </div>
          <div class="field"><LookPicker v-model="d.look" :account="session.member?.avatar_url" /></div>
        </section>

        <!-- Skills -->
        <section v-else-if="d.step === 'skills'" data-step="skills">
          <h1 class="wizq" tabindex="-1">Where do your skills fit?</h1>
          <p class="wizsub">Choose what you can do or want to learn. Tap a selection again to clear it.</p>
          <SkillRows v-model:can="d.can" v-model:learn="d.learn" :lanes="d.lanes" />
          <p v-if="problems.can" class="err" role="alert">{{ problems.can }}</p>
          <div class="field">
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
              <ProfileCard :card="card" :look="d.look" data-card-preview />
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
        <JoinDone v-else-if="d.step === 'done' && me" :me="me" :hardware="PROJECT_SETS[0].items" :across="PROJECT_SETS[1].items" />

        <div v-if="discarding" class="wiznav" role="alertdialog" aria-labelledby="discard-q" data-discard-ask @keydown.esc="keepEditing">
          <span id="discard-q" class="skip ask">Discard your changes? They haven't been saved.</span>
          <button class="btn lg" type="button" data-keep @click="keepEditing">Keep editing</button>
          <button class="btn lg danger" type="button" data-discard @click="discard">Discard</button>
        </div>
        <div v-else-if="d.step !== 'signin' && d.step !== 'done'" class="wiznav">
          <button class="btn ghost lg" type="button" data-cancel @click="cancel">Cancel</button>
          <span class="skip" role="status">
            <span v-if="d.step === 'skills'" data-counts>{{ d.can.length }} can do · {{ d.learn.length }} to learn</span>
          </span>
          <button class="btn lg primary" type="button" :disabled="busy" data-next @click="next">{{ nextLabel }}</button>
        </div>
        <p v-if="saveError && d.step !== 'signin'" class="err right" role="alert">{{ saveError }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.join { display: flex; flex-direction: column; align-items: center; padding: 20px 16px 40px; }
.wizcard { width: min(720px, 100%); }
.wizcard.wide { width: min(880px, 100%); }
@media (min-width: 1024px) { .join:has(.wizcard.wide) { padding: 0; } .wizcard.wide { width: 100%; } }
.spacer { height: 20px; }
.leave { height: 30px; margin-right: 8px; padding: 0 10px; border: 0; border-radius: 8px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); cursor: pointer; }
.leave:hover { background: var(--nav-hover); color: var(--fg); }
.leave:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.steps button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
/* Every section, as plain tabs. */
.steps { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-bottom: 32px; border-bottom: 1px solid var(--slate-a3); }
.steps button { margin-bottom: -1px; padding: 8px 0; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); cursor: pointer; }
.steps button:hover { color: var(--fg); }
.steps button.on { border-bottom-color: var(--fg); color: var(--fg); }
.wizq { margin: 0; color: var(--fg); font-size: 30px; font-weight: 600; line-height: 1.2; letter-spacing: -0.025em; outline: none; text-wrap: balance; }
.wizsub { max-width: 600px; margin: 8px 0 24px; color: var(--fg-muted); font-size: 15px; line-height: 1.5; }
[data-step='signin'], .loaderr { text-align: center; }
:is([data-step='signin'], .loaderr) .wizsub { margin-inline: auto; }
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
.who { margin-top: 14px; }
.who .why { margin: 6px 0 0; }
.ideas { margin-bottom: 22px; }
.ideas .pick { min-height: 36px; padding: 6px 13px; }
.opts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.opt { display: flex; align-items: center; gap: 14px; padding: 17px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--slate-a2); color: inherit; font: inherit; text-align: left; text-decoration: none; cursor: pointer; }
/* An odd one out takes the whole row. */
.opts > .opt:last-child:nth-child(odd) { grid-column: 1 / -1; }
.opt:hover { border-color: var(--slate-a7); }
.opt[aria-checked='true'] { border-color: var(--indigo-9); background: var(--indigo-a3); }
/* The icon sits on the heading's line, and headings line up across a row. */
.opt .ic { display: grid; place-items: center; align-self: flex-start; flex: none; height: 20px; color: var(--fg); }
.optset { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.optset + .optset { margin-top: 28px; }
.optset h2 { grid-column: 1 / -1; margin: 0; color: var(--fg-2); font-size: var(--text-base); font-weight: 500; }
.optset + .textbtn { margin-top: 18px; }
.otext { align-self: flex-start; flex: 1; min-width: 0; }
.opt b { display: block; margin-bottom: 1px; color: var(--fg); font-size: 14px; font-weight: 500; line-height: 20px; }
.otext span { color: var(--fg-muted); font-size: var(--text-base); line-height: 1.45; }
.opt .box { display: grid; place-items: center; width: 18px; height: 18px; flex: none; border: 1.5px solid var(--slate-7); border-radius: 5px; color: #fff; }
.opt[aria-checked='true'] .box { border-color: var(--indigo-9); background: var(--indigo-9); }
.textbtn { margin-top: 12px; padding: 4px 0; border: 0; background: none; color: var(--link); font: inherit; font-size: var(--text-base); cursor: pointer; }
.textbtn:hover { text-decoration: underline; }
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

.wiznav { position: sticky; bottom: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-top: 28px; padding: 16px 0; border-top: 1px solid var(--slate-a4); background: var(--slot-bg); }
.wiznav .btn.ghost { padding-left: 0; padding-right: 8px; }
.wiznav .btn.ghost:hover { background: none; }
.wiznav .skip > * { display: block; }
.wiznav .skip { flex: 1; min-width: 0; color: var(--fg-muted); font-size: var(--text-base); }
.wiznav .ask { color: var(--fg); }
.wiznav .btn.danger { border-color: var(--red-a7); color: var(--red-11); }
.wiznav .btn.danger:hover { background: var(--red-a3); }
.loaderr .center { display: flex; }

@media (max-width: 767px) {
  .join { padding: 14px var(--page-x) 28px; }
  .wizq { font-size: 23px; }
  .steps { margin-bottom: 22px; }
  .wizsub { font-size: 13.5px; margin-bottom: 18px; }
  .opts, .optset, .formgrid, .grid2, .storybox { grid-template-columns: minmax(0, 1fr); }
  .hide-sm { display: none; }
  .field.sub, .sub { margin-left: 0; }
  .wiznav { margin-top: 22px; padding: 10px 0; }
  .wiznav .skip { font-size: 11.5px; }
}
</style>
