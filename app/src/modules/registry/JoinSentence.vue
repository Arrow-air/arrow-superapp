<script setup lang="ts">
// Join: their name on a screen of its own, an easy start, and then one sentence
// that begins with it (Gavin, Dec 29): "I'm Maya. I'd like to contribute to writing software,
// and I'm interested in Quiver. I can do CAD." Each blank opens a menu of pictures to
// tick, after the mega menus on big sites: in a panel docked beside the sentence on a
// desktop, always open and pointing at its blank; up from the bottom on a phone. Editing a
// finished profile has the same answers as sections (JoinPage).
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import Icon from '../../frame/Icon.vue';
import AppIcon from '../../frame/AppIcon.vue';
import type { IconName } from '../../frame/icons';
import LookAvatar from './LookAvatar.vue';
import LookPicker from './LookPicker.vue';
import { lookDone, lookProblem } from '../../lib/look';
import { DISCIPLINES, LANES, TAXONOMY, type Lane } from '../../lib/registry';
import { following, goalIdeas, goalOf, suggestedSkills, type JoinDraft, type Problems } from './join';
import { ART, LANE_ART, LANE_COLOUR, accentOf, laneWordsOf, projectWordsOf, skillWordsOf, type ProjectOpt } from './sentence';

type Blank = 'lanes' | 'projects' | 'skills' | 'goal';
const props = defineProps<{
  problems: Problems; busy: boolean; error: string; submitLabel: string;
  hardware: ProjectOpt[]; across: ProjectOpt[]; laneIcon: Record<Lane, IconName>; laneHint: Record<Lane, string>;
  /** The picture their sign-in came with. */
  accountPhoto?: string | null;
}>();
const emit = defineEmits<{ submit: []; lane: [Lane] }>();
const d = defineModel<JoinDraft>('draft', { required: true });

const LANE_ORDER: Lane[] = ['engineer', 'hardware', 'code', 'fly', 'story', 'dao'];

// What each blank says ------------------------------------------------------------
const allProjects = computed(() => [...props.hardware, ...props.across]);
const laneWords = computed(() => laneWordsOf(d.value.lanes));
const has = (p: ProjectOpt) => d.value.projects.includes(p.id);
const followsAll = computed(() => allProjects.value.every(has));
const followsHardware = computed(() => props.hardware.every(has));
const projectWords = computed(() => projectWordsOf(d.value.projects, props.hardware, props.across));
/** Tick or clear the aircraft and the pack together; the rest stay as they are. */
function toggleHardware() {
  const ids = props.hardware.map((p) => p.id), rest = d.value.projects.filter((x) => !ids.includes(x));
  d.value.projects = followsHardware.value ? rest : [...ids, ...rest];
}
const skillWords = computed(() => skillWordsOf(d.value.can));
const follower = computed(() => following(d.value));

// The goal follows their picks until they write one of their own ------------------
const written = computed(() => {
  const names = allProjects.value.filter((p) => d.value.projects.includes(p.id)).map((p) => p.name);
  return goalOf(goalIdeas(d.value, names)) || (follower.value ? 'I\'d like to follow along with Arrow.' : '');
});
const own = ref(!!d.value.wants_to_build.trim() && d.value.wants_to_build !== written.value);
const ownText = ref(own.value ? d.value.wants_to_build : '');
watch([written, ownText], () => { own.value = !!ownText.value.trim(); d.value.wants_to_build = own.value ? ownText.value : written.value; }, { immediate: true, flush: 'sync' });

// The menus -----------------------------------------------------------------------
/** The steps after their name, in order. Their own words are an extra, not a step. */
const order = computed<Blank[]>(() => (follower.value ? ['lanes', 'projects'] : ['lanes', 'projects', 'skills']));
const TITLE: Record<Blank, string> = { lanes: 'How would you like to contribute?', projects: 'What are you interested in?', skills: 'What can you do?', goal: 'Your bio' };
const NOTE: Record<Blank, string> = {
  lanes: 'Tick any that interest you. Beginners are welcome.', projects: 'Tick at least one. Each one goes on your dashboard.',
  skills: 'This is how Arrow matches people with bounties and work. Tick at least one. Still learning it counts.', goal: 'Optional. A few sentences on who you are, what you\'ve done and what you\'d like to work on. It goes on your profile, and the core team reads it.',
};
// Their name first; someone coming back to a started sentence goes straight to it.
const stage = ref<'name' | 'sentence'>(d.value.name.trim() && lookDone(d.value.look) && d.value.lanes.length ? 'sentence' : 'name');
const nameMissing = ref(false);
const lookMissing = ref(false);
const open = ref<Blank | null>(null);
const root = ref<HTMLElement>();
const notch = ref(40);
const phone = window.matchMedia('(max-width: 767px)');
// Room for the menu beside the sentence; then one is always open.
const side = window.matchMedia('(min-width: 1024px)');
const beside = ref(side.matches);
const onSide = () => { beside.value = side.matches; if (stage.value === 'name') return; if (beside.value && !open.value) void show('lanes', false); else void nextTick(point); };
const blankOf = (b: Blank) => root.value?.querySelector<HTMLElement>(`[data-blank="${b}"]`);
/** The menu's pointer, under the blank it belongs to. */
function point() {
  const el = open.value && blankOf(open.value);
  if (!el || !root.value) return;
  const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
  if (beside.value) {
    const menu = root.value.querySelector<HTMLElement>('.menu');
    const top = menu?.getBoundingClientRect().top ?? 0;
    notch.value = Math.max(32, Math.min((menu?.offsetHeight ?? 400) - 32, r.top + r.height / 2 - top));
    return;
  }
  notch.value = Math.max(24, Math.min(root.value.clientWidth - 24, r.left + Math.min(r.width / 2, 60) - root.value.getBoundingClientRect().left));
}
/** On a phone, keep the end of the word being filled in above the sheet as it grows. */
function keepInView() {
  if (!phone.matches || !open.value) return;
  const last = [...(blankOf(open.value)?.getClientRects() ?? [])].pop(), menu = root.value?.querySelector<HTMLElement>('.menu');
  const over = last && menu ? last.bottom + 14 - (window.innerHeight - menu.offsetHeight - parseFloat(getComputedStyle(menu).bottom)) : 0;
  if (over > 0) window.scrollBy({ top: over, behavior: 'smooth' });
}
async function show(b: Blank | null, focus = true) {
  if (!b && beside.value) return;
  // The sentence fills in from the front: no going past a question that needs an answer.
  const g = gap.value;
  if (b && g && b !== g && (b === 'goal' || order.value.indexOf(b) > order.value.indexOf(g))) { missing.value = g; b = g; }
  stage.value = 'sentence';
  const was = open.value;
  open.value = b;
  if (b) reached.value = new Set([...reached.value, b]);
  await nextTick();
  if (!b) { if (was && focus) blankOf(was)?.focus({ preventScroll: true }); return; }
  if (missing.value === b) root.value?.querySelector('.menu .body')?.scrollTo(0, 0);
  point();
  // The sheet covers most of a phone: bring the word it's for up above it.
  if (phone.matches) { const y = blankOf(b)?.getClientRects()[0]?.top ?? 0; window.scrollBy({ top: y - 84, behavior: 'smooth' }); }
  if (focus) root.value?.querySelector<HTMLElement>(b === 'goal' ? '#js-goal' : '.menu h2')?.focus({ preventScroll: true });
}
/** What to look at first: the step they're up to. On a phone the sentence comes first. */
function begin(focus: boolean) {
  const first = nextStep.value ?? 'lanes';
  if (beside.value || (first === 'lanes' && !phone.matches)) void show(first, focus);
}
const discordName = computed(() => d.value.discord.trim().replace(/^@/, ''));
function toName(field = '#js-first') {
  stage.value = 'name';
  open.value = null;
  void nextTick(() => root.value?.querySelector<HTMLElement>(field)?.focus());
}
function named() {
  nameMissing.value = !d.value.name.trim();
  if (nameMissing.value || d.value.discord.trim().length > 40 || d.value.name.trim().length > 80) { root.value?.querySelector<HTMLElement>('#js-first')?.focus(); return; }
  lookMissing.value = !lookDone(d.value.look);
  if (lookMissing.value) { void nextTick(() => root.value?.querySelector<HTMLElement>(d.value.look.color ? '[data-look-icon]' : '[data-look-color]')?.focus()); return; }
  stage.value = 'sentence';
  begin(true);
}
const nameError = computed(() => props.problems.name || (nameMissing.value && !d.value.name.trim() ? 'Your name, as people will see it.' : d.value.name.trim().length > 80 ? 'Your name is 80 characters at most.' : ''));
const lookError = computed(() => (lookMissing.value || props.problems.look ? lookProblem(d.value.look) : ''));
const discordError = computed(() => props.problems.discord || (d.value.discord.trim().length > 40 ? 'A Discord username is 40 characters at most.' : ''));
const toggle = (b: Blank) => show(open.value === b && !beside.value ? null : b);

// The steps, and the one button that leads through them (Gavin, Dec 29) ------------
const STEP: Record<Blank, string> = { lanes: 'Contribute', projects: 'Interests', skills: 'Skills', goal: 'Bio' };
const answered = computed<Record<Blank, boolean>>(() => ({ lanes: !!d.value.lanes.length, projects: !!d.value.projects.length, skills: !!d.value.can.length, goal: own.value }));
/** The blanks they've opened. The rest of the sentence stays faint until its turn. */
const reached = ref(new Set<Blank>(!d.value.lanes.length ? [] : d.value.can.length ? ['lanes', 'projects', 'skills'] : d.value.projects.length ? ['lanes', 'projects'] : ['lanes']));
/** The first question with no answer yet. Each step needs one, skills too (Gavin, Dec 29). */
const gap = computed(() => order.value.find((b) => !answered.value[b]));
/** They tried to go past this one, so it says what it needs. */
const missing = ref<Blank | null>(null);
watch(answered, (a) => { if (missing.value && a[missing.value]) missing.value = null; });
/** The step to go to next; none once they've been through them all. */
const nextStep = computed<Blank | undefined>(() => {
  if (!gap.value) return order.value.find((b) => !reached.value.has(b));
  return open.value === gap.value ? order.value[order.value.indexOf(gap.value) + 1] : gap.value;
});
const later = (b: Blank) => !reached.value.has(b);
const offersOwn = computed(() => own.value || open.value === 'goal' || (!nextStep.value && !gap.value));
const at = ref<Blank>('lanes');
watch(open, (b) => { if (b) at.value = b; });
const steps = computed(() => [
  { id: 'name' as const, label: 'You', done: !!d.value.name.trim() && lookDone(d.value.look) && stage.value !== 'name', on: stage.value === 'name' },
  ...order.value.map((b) => ({ id: b, label: STEP[b], done: answered.value[b] && reached.value.has(b) && !(b === at.value && open.value === b), on: stage.value === 'sentence' && b === at.value && open.value !== 'goal' })),
]);
const where = computed(() => (open.value === 'goal' ? '' : `${order.value.indexOf(at.value) + 2} of ${order.value.length + 1}`));
const leadLabel = computed(() => {
  if (nextStep.value) return `Next: ${STEP[nextStep.value].toLowerCase()}`;
  return open.value && !beside.value ? 'Done' : props.submitLabel;
});
function lead() {
  if (nextStep.value) void show(nextStep.value);
  else if (gap.value) { missing.value = gap.value; void show(gap.value); }
  else if (open.value && !beside.value) void show(null);
  else emit('submit');
}
/** One step back, to their name from the first. Nothing they picked is lost. */
function back() {
  const i = open.value === 'goal' ? order.value.length : order.value.indexOf(at.value);
  if (i > 0) void show(order.value[i - 1]); else toName();
}
function go(id: 'name' | Blank) {
  if (id === 'name') toName();
  else if (stage.value === 'name' && !(d.value.name.trim() && lookDone(d.value.look))) named();
  else void show(id);
}
watch([laneWords, projectWords, skillWords], () => void nextTick(point));
watch([laneWords, projectWords, skillWords], () => void nextTick(keepInView));
watch(() => props.problems, (p) => {
  if (p.lanes) void show('lanes');
  else if (p.can) void show('skills');
  else if (p.wants_to_build) void show('goal');
  else if (p.name || p.look || p.discord) toName();
});
const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && open.value) { e.stopPropagation(); void show(null); } };
onMounted(() => {
  window.addEventListener('resize', point);
  window.addEventListener('scroll', point, true);
  side.addEventListener('change', onSide);
  if (stage.value === 'sentence') begin(false);
  else root.value?.querySelector<HTMLElement>('#js-first')?.focus({ preventScroll: true });
  void document.fonts?.ready.then(point);
});
onUnmounted(() => { window.removeEventListener('resize', point); window.removeEventListener('scroll', point, true); side.removeEventListener('change', onSide); });

const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// Skills: every area, the ones that go with their picks first ----------------------
const q = ref('');
const areas = computed(() => {
  const t = q.value.trim().toLowerCase();
  const fit = suggestedSkills(d.value.lanes, DISCIPLINES.length);
  return TAXONOMY.map(([name, hint, colour, tags]) => ({ name, hint, colour, tags: !t || name.toLowerCase().includes(t) ? tags : tags.filter((x) => x.toLowerCase().includes(t)), fits: tags.some((x) => fit.includes(x)) }))
    .filter((g) => g.tags.length).sort((a, b) => Number(b.fits) - Number(a.fits));
});
</script>

<template>
  <!-- The blanks are spans, not buttons: a button is a box, and wouldn't wrap with the words. -->
  <div ref="root" class="js" :class="{ beside: beside && stage === 'sentence', sheet: open && !beside, first: stage === 'name' }" @keydown="esc">
    <h1 v-if="stage === 'sentence'" class="sr" tabindex="-1">Join Arrow: fill in the sentence</h1>
    <nav class="progress" aria-label="Steps">
      <button v-for="(p, i) in steps" :key="p.id" type="button" :class="{ done: p.done, on: p.on }" :aria-current="p.on ? 'step' : undefined" :data-part="p.id" @click="go(p.id)">
        <span class="n"><svg v-if="p.done" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" role="img" aria-label="Done"><path d="m5 12 5 5 9-10" /></svg><template v-else>{{ i + 1 }}</template></span>{{ p.label }}
      </button>
    </nav>
    <form v-if="stage === 'name'" class="intro" novalidate @submit.prevent="named">
      <h1 tabindex="-1"><label for="js-first">First, what's your name?</label></h1>
      <p class="iam"><LookAvatar :look="d.look" :size="64" /><span aria-hidden="true">I'm</span><input id="js-first" v-model="d.name" class="input" placeholder="Your name" maxlength="90" autocomplete="name" :aria-invalid="!!nameError" aria-describedby="js-first-err" /></p>
      <p v-if="nameError" id="js-first-err" class="err" role="alert">{{ nameError }}</p>
      <LookPicker v-model="d.look" class="lookrow" :error="lookError" :account="accountPhoto" />
      <div class="disc">
        <label for="js-discord">Discord username (optional)</label>
        <input id="js-discord" v-model="d.discord" class="input" placeholder="maya.builds" autocomplete="off" :aria-invalid="!!discordError" />
        <p v-if="discordError" class="err" role="alert">{{ discordError }}</p>
        <p v-else class="why">So the team can reach you. Other members can see it too.</p>
      </div>
      <button type="submit" class="btn lg primary" data-named>Continue</button>
    </form>
    <template v-else>
    <div class="say">
      <h2 class="whose"><LookAvatar v-if="lookDone(d.look)" :look="d.look" :size="26" />Your introduction</h2>
      <p>
        I'm <input id="js-name" v-model="d.name" class="in" aria-label="Your name" placeholder="your name" maxlength="90" autocomplete="name" :aria-invalid="!!problems.name" /><template v-if="discordName"> <span role="button" tabindex="0" class="handle" title="Change your Discord username" :aria-label="`Discord username ${discordName}, change`" data-handle @click="toName('#js-discord')" @keydown.enter.prevent="toName('#js-discord')" @keydown.space.prevent="toName('#js-discord')">@{{ discordName }}</span></template>.
        {{ laneWords.length && !follower ? "I'd like to contribute to " : "I'd like to " }}
        <span role="button" tabindex="0" class="blank" :class="{ on: open === 'lanes', empty: !laneWords.length }" data-blank="lanes" :aria-expanded="open === 'lanes'" aria-haspopup="dialog" @click="toggle('lanes')" @keydown.enter.prevent="toggle('lanes')" @keydown.space.prevent="toggle('lanes')"><template v-if="laneWords.length"><template v-for="w in laneWords" :key="w.text"><span class="w" :style="{ '--c': w.colour }">{{ w.text }}</span>{{ w.sep }}</template></template><template v-else>contribute to</template></span><span class="clause" :class="{ later: later('projects') }">, and I'm interested in
        <span role="button" tabindex="0" class="blank" :class="{ on: open === 'projects', empty: !projectWords.length || later('projects') }" data-blank="projects" :aria-expanded="open === 'projects'" aria-haspopup="dialog" @click="toggle('projects')" @keydown.enter.prevent="toggle('projects')" @keydown.space.prevent="toggle('projects')"><template v-if="projectWords.length && !later('projects')"><template v-for="w in projectWords" :key="w.text"><span class="w" :style="{ '--c': w.colour }">{{ w.text }}</span>{{ w.sep }}</template></template><template v-else>these projects</template></span>.</span>
        <span v-if="!follower" class="clause" :class="{ later: later('skills') }">
          I can do
          <span role="button" tabindex="0" class="blank" :class="{ on: open === 'skills', empty: !skillWords.length }" data-blank="skills" :aria-expanded="open === 'skills'" aria-haspopup="dialog" @click="toggle('skills')" @keydown.enter.prevent="toggle('skills')" @keydown.space.prevent="toggle('skills')"><template v-if="skillWords.length"><template v-for="w in skillWords" :key="w.text"><span class="w" :style="{ '--c': w.colour }">{{ w.text }}</span>{{ w.sep }}</template></template><template v-else>these things</template></span>.
        </span>
      </p>
      <!-- An extra, not part of the sentence: offered once the sentence is done. -->
      <button v-if="offersOwn" type="button" class="own" :class="{ on: open === 'goal', said: own }" data-blank="goal" :aria-expanded="open === 'goal'" aria-haspopup="dialog" @click="toggle('goal')"><template v-if="own">“{{ ownText.trim() }}”</template><template v-else><b>+ Add a bio in your own words</b><small>Optional. Tell people who you are and what you've done. It goes on your profile.</small></template></button>
    </div>

    <div v-if="open" class="shade" @click="show(null)"></div>
    <section v-if="open" class="menu" role="dialog" :aria-label="TITLE[open]" :style="{ '--notch': `${notch}px` }" :data-menu="open">
      <header :key="`h-${open}`">
        <div><small v-if="where" class="step">{{ where }}</small><h2 tabindex="-1">{{ TITLE[open] }}</h2><p>{{ NOTE[open] }}</p></div>
        <label v-if="open === 'skills'" class="find"><Icon name="search" :size="14" /><input v-model="q" type="search" placeholder="Search" aria-label="Search skills" autocomplete="off" data-skill-search @keydown.enter.prevent /></label>
        <button v-else-if="open === 'projects'" type="button" class="link" data-follow-all @click="d.projects = followsAll ? [] : allProjects.map((p) => p.id)">{{ followsAll ? 'Clear all' : 'Follow everything' }}</button>
      </header>
      <div :key="open" class="body">
        <p v-if="open === 'lanes' && (problems.lanes || missing === 'lanes')" class="err" role="alert">{{ problems.lanes || 'Pick at least one to go on. You can change it later.' }}</p>
        <p v-if="open === 'projects' && missing === 'projects'" class="err" role="alert">Pick at least one to go on. You can change it later.</p>
        <p v-if="open === 'skills' && (problems.can || missing === 'skills')" class="err" role="alert">{{ problems.can || 'Pick at least one to go on. You can change it later.' }}</p>

        <template v-if="open === 'lanes'">
          <div class="tiles three">
            <button v-for="l in LANE_ORDER" :key="l" type="button" class="tile" role="checkbox" :aria-checked="d.lanes.includes(l)" :style="{ '--c': LANE_COLOUR[l] }" :data-lane="l" @click="emit('lane', l)">
              <span class="art tint" :class="{ mono: LANE_ART[l] }"><img v-if="LANE_ART[l]" :src="LANE_ART[l]" alt="" /><Icon v-else :name="laneIcon[l]" :size="34" /></span>
              <span class="cap"><b>{{ LANES[l] }}</b><span>{{ laneHint[l] }}</span></span>
              <span class="tick"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>
            </button>
          </div>
          <button type="button" class="line" role="checkbox" :aria-checked="follower" data-lane="follow" @click="emit('lane', 'follow')"><Icon name="eye" :size="16" /><span class="cap"><b>{{ LANES.follow }}</b><span>{{ laneHint.follow }}</span></span><span class="tick"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span></button>
        </template>

        <div v-else-if="open === 'projects'" class="split">
          <button type="button" class="line every" role="checkbox" :aria-checked="followsHardware" data-follow-hardware @click="toggleHardware"><span class="cap"><b>All engineering projects</b><span>Every aircraft and the battery pack</span></span><span class="tick"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span></button>
          <div class="tiles two">
            <button v-for="p in hardware" :key="p.id" type="button" class="tile" role="checkbox" :aria-checked="d.projects.includes(p.id)" :style="{ '--c': accentOf(p) }" :data-follow="p.id" @click="d.projects = flip(d.projects, p.id)">
              <span class="art photo" :class="p.id"><img :src="ART[p.id]" alt="" /></span>
              <span class="cap"><b>{{ p.name }}</b><span>{{ p.hint }}</span></span>
              <span class="tick"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>
            </button>
          </div>
          <div class="side">
            <h3>Across Arrow</h3>
            <button v-for="p in across" :key="p.id" type="button" class="line" role="checkbox" :aria-checked="d.projects.includes(p.id)" :style="{ '--c': accentOf(p) }" :data-follow="p.id" @click="d.projects = flip(d.projects, p.id)"><AppIcon :app="p.id" :icon="p.icon" active :size="16" /><span class="cap"><b>{{ p.name }}</b><span>{{ p.hint }}</span></span><span class="tick"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span></button>
          </div>
        </div>

        <template v-else-if="open === 'skills'">
          <div class="areas">
            <section v-for="g in areas" :key="g.name" :style="{ '--c': g.colour }" :data-skill-group="g.name">
              <h3>{{ g.name }}</h3>
              <button v-for="s in g.tags" :key="s" type="button" class="skill" role="checkbox" :aria-checked="d.can.includes(s)" :data-skill="s" @click="d.can = flip(d.can, s)"><span class="tick"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>{{ s }}</button>
            </section>
          </div>
          <p v-if="!areas.length" class="none" role="status">No skill on Arrow's list matches “{{ q.trim() }}”.</p>
        </template>

        <template v-else>
          <textarea id="js-goal" v-model="ownText" rows="5" maxlength="600" aria-label="Your bio, in your own words" placeholder="I'm a mechanical engineer and I fly FPV at weekends. I've built two quads, and I'd like to help design payload mounts for Quiver." :aria-invalid="!!problems.wants_to_build"></textarea>
          <p v-if="problems.wants_to_build" class="err" role="alert">{{ problems.wants_to_build }}</p>
        </template>
      </div>
      <footer v-if="!beside">
        <button type="button" class="btn ghost" data-back @click="back">Back</button>
        <button type="button" class="btn primary" data-lead @click="lead">{{ leadLabel }}</button>
      </footer>
    </section>

    <div v-if="beside || !open" class="end">
      <div class="facts">
        <p>You can change any of this later.</p>
        <small data-who-sees-short>Anyone signed in to Arrow can see your profile.</small>
      </div>
      <button type="button" class="btn lg primary" :disabled="busy" data-lead :data-next="nextStep ? undefined : ''" @click="lead">{{ leadLabel }}</button>
      <button type="button" class="btn ghost" :disabled="busy" data-back @click="back">Back</button>
    </div>
    <p v-if="error" class="err" role="alert">{{ error }}</p>
    </template>
  </div>
</template>

<style scoped>
.js { position: relative; padding-top: 20px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.progress { display: flex; gap: 6px; margin-bottom: 26px; }
.progress button { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 0; padding: 10px 0 8px; border: 0; border-top: 3px solid var(--slate-6); background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); text-align: left; white-space: nowrap; cursor: pointer; }
.progress .n { display: inline-grid; place-items: center; min-width: 12px; font-variant-numeric: tabular-nums; }
.progress button:hover { color: var(--fg); }
.progress button.done { border-top-color: var(--indigo-7); color: var(--fg-2); }
.progress .done .n { color: var(--indigo-11); }
.progress button.on { border-top-color: var(--indigo-9); color: var(--fg); font-weight: 600; }
.progress button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.clause { transition: opacity 0.25s ease-out; }
/* Still to come: there to read, but plainly not yet. */
.clause.later { opacity: 0.42; }
.clause.later:hover, .clause.later:focus-within { opacity: 0.8; }
.menu .step { display: none; color: var(--fg-muted); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
.whose { display: flex; align-items: center; gap: 10px; margin: 0 0 6px; color: var(--fg-2); font-size: var(--text-base); font-weight: 500; }
.say p { margin: 0; color: var(--fg-muted); font-size: 34px; font-weight: 500; line-height: 1.5; letter-spacing: -0.02em; }
.say .err { font-size: var(--text-base); font-weight: 400; letter-spacing: 0; color: var(--red-11); }
.blank { display: inline; padding: 0 3px 2px; border: 0; border-bottom: 2px solid var(--slate-7); border-radius: 0; background: none; color: var(--fg); font: inherit; letter-spacing: inherit; text-align: left; cursor: pointer; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.blank:hover { border-bottom-color: var(--fg-muted); }
.blank, .in { transition: background 0.12s; }
/* The one being filled in: lit, so it's plain which word the menu is for. */
.blank.on, .in:focus { border-bottom-color: var(--indigo-9); border-radius: 6px 6px 0 0; background: var(--indigo-a5); }
.blank.on.empty { border-bottom-style: solid; color: var(--indigo-11); }
/* Typing in a box, the menu's word steps back. */
.say:has(.in:focus) .blank.on { background: none; }
.blank.empty { border-bottom-style: dashed; color: var(--fg-muted); }
.blank:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); border-radius: 4px; }
.w { color: color-mix(in srgb, var(--c, var(--fg)) 80%, var(--fg)); }
.in { field-sizing: content; height: 1.33em; min-height: 0; line-height: 1.2; min-width: 4ch; max-width: 100%; padding: 0 3px; border: 0; border-bottom: 2px solid var(--slate-7); background: none; color: var(--fg); font: inherit; letter-spacing: inherit; outline: none; }
.own { display: block; max-width: 100%; margin-top: 32px; padding: 4px 0; border: 0; background: none; color: var(--fg-muted); font: inherit; font-size: 14px; line-height: 1.5; text-align: left; overflow-wrap: anywhere; cursor: pointer; animation: appear 0.3s ease-out; }
.own.said { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; color: var(--fg-2); font-size: 15px; }
.own:hover, .own.on { color: var(--fg); }
.own b { display: block; color: var(--fg-2); font-weight: 500; }
.own:hover b, .own.on b { color: var(--fg); }
.own small { display: block; margin-top: 2px; padding-left: 14px; color: var(--fg-muted); font-size: var(--text-base); }
.own:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 4px; }
@keyframes appear { from { opacity: 0; } }
.handle { margin-left: 0.1em; color: var(--slate-7); overflow-wrap: anywhere; cursor: pointer; transition: color 0.12s; }
.handle:hover { color: var(--fg-2); }
.handle:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 4px; }
.in::placeholder { color: var(--fg-muted); }
.in[aria-invalid='true'] { border-bottom-color: var(--red-9); }

.menu { position: relative; margin-top: 22px; border: 1px solid var(--border); border-radius: 14px; background: var(--slate-2); box-shadow: var(--shadow); animation: drop 0.14s ease-out; }
.menu::before { content: ''; position: absolute; top: -7px; left: calc(var(--notch) - 6px); width: 12px; height: 12px; border: solid var(--border); border-width: 1px 0 0 1px; background: var(--slate-2); transform: rotate(45deg); }
@keyframes drop { from { opacity: 0; transform: translateY(-4px); } }
.menu header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 16px 18px 12px; }
.menu h2 { margin: 0; color: var(--fg); font-size: 15px; font-weight: 600; outline: none; }
.menu header p { margin: 2px 0 0; color: var(--fg-muted); font-size: var(--text-base); }
.menu .body { padding: 0 18px 16px; }
.menu .body > .err { margin: 0 0 12px; font-size: var(--text-base); }
.menu footer { display: flex; justify-content: space-between; padding: 10px 18px; border-top: 1px solid var(--border-soft); }
.menu footer .btn.ghost { margin-left: -12px; }
.menu footer .btn.primary { min-width: 150px; }
.shade { display: none; }
.link { padding: 2px 0; border: 0; background: none; color: var(--link); font: inherit; font-size: inherit; cursor: pointer; }
.menu .link { font-size: var(--text-base); }
.link:hover { text-decoration: underline; }

.tiles { display: grid; gap: 10px; }
.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.tile { position: relative; display: flex; flex-direction: column; padding: 0; overflow: hidden; border: 1px solid var(--border-soft); border-radius: 10px; background: var(--slate-3); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.tile:hover, .line:hover { border-color: var(--slate-a7); }
.tile[aria-checked='true'] { border-color: var(--c, var(--indigo-9)); box-shadow: 0 0 0 1px var(--c, var(--indigo-9)); }
:is(.tile, .line, .skill, .link):focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.art { display: grid; place-items: center; height: 84px; }
.tint { background: color-mix(in srgb, var(--c) 16%, var(--slate-2)); color: var(--c); }
.tile[aria-checked='true'] .tint { background: color-mix(in srgb, var(--c) 30%, var(--slate-2)); }
/* The picture multiplied by the area's colour: light parts take it, dark parts stay dark. */
.photo { height: 132px; background: radial-gradient(circle at 50% 38%, #2f3642, #14171c 78%); }
.photo img { width: 100%; height: 100%; min-height: 0; object-fit: cover; transition: transform 0.2s ease-out; }
.tile:hover .photo img { transform: scale(1.03); }
.art.mono { overflow: hidden; isolation: isolate; background: color-mix(in srgb, var(--c) 82%, var(--slate-8)); }
.mono img { width: 100%; height: 100%; min-height: 0; object-fit: cover; mix-blend-mode: multiply; filter: brightness(1.1); transition: filter 0.15s; }
.tile[aria-checked='true'] .mono { background: var(--c); }
.tile[aria-checked='true'] .mono img, .tile:hover .mono img { filter: brightness(1.5); }
.cap { display: block; flex: 1; min-width: 0; }
.tile .cap { padding: 10px 12px 12px; }
.cap b { display: block; color: var(--fg); font-size: 14px; font-weight: 500; line-height: 20px; }
.cap span { display: block; color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.45; }
.tick { display: grid; place-items: center; flex: none; width: 18px; height: 18px; border: 1.5px solid var(--slate-7); border-radius: 5px; color: transparent; }
.tile .tick { position: absolute; top: 8px; right: 8px; }
.tile[aria-checked='false'] .tick { border-color: rgb(255 255 255 / 0.55); background: rgb(16 17 19 / 0.78); }
[aria-checked='true'] > .tick { border-color: var(--c, var(--indigo-9)); background: var(--c, var(--indigo-9)); color: var(--slate-1); }
.line { display: flex; align-items: flex-start; gap: 12px; width: 100%; padding: 10px 12px; border: 1px solid var(--border-soft); border-radius: 10px; background: none; color: var(--fg-2); font: inherit; text-align: left; cursor: pointer; }
/* The icon and the tick sit on the title's line; the description runs underneath. */
.line > :deep(svg) { flex: none; margin-top: 2px; }
.line .tick { margin-top: 1px; }
.tiles + .line { margin-top: 10px; }
.every { grid-column: 1 / -1; margin-bottom: -4px; }
.line[aria-checked='true'] { border-color: var(--c, var(--indigo-9)); }
.split { display: grid; grid-template-columns: minmax(0, 1fr) 250px; gap: 18px; }
.side { display: grid; align-content: start; gap: 8px; }
.menu h3 { display: flex; align-items: center; gap: 8px; margin: 0 0 4px; color: var(--fg-2); font-size: var(--text-base); font-weight: 500; }

.find { display: flex; align-items: center; gap: 8px; width: 210px; padding: 0 10px; border: 1px solid var(--border); border-radius: 8px; color: var(--fg-muted); }
.find input { width: 100%; height: 32px; border: 0; background: none; color: var(--fg); font: inherit; font-size: var(--text-base); outline: none; }
/* Packed like a mega menu: short areas share a column, so all nine fit on a desktop screen. */
.areas { columns: 4 140px; column-gap: 20px; }
.areas > * { break-inside: avoid; margin-bottom: 22px; }
.areas h3 { margin: 0 0 6px; color: color-mix(in srgb, var(--c) 88%, var(--fg)); font-size: 17px; font-weight: 600; letter-spacing: -0.015em; }
.skill { display: flex; align-items: center; gap: 9px; width: 100%; padding: 5px 0; border: 0; background: none; color: var(--fg-2); font: inherit; font-size: 14px; text-align: left; cursor: pointer; }
.skill:hover, .skill[aria-checked='true'] { color: var(--fg); }
.skill .tick { width: 16px; height: 16px; border-radius: 4px; }
.skill[aria-checked='false'] .tick { border-color: color-mix(in srgb, var(--c) 50%, transparent); background: color-mix(in srgb, var(--c) 12%, transparent); }
.skill[aria-checked='false']:hover .tick { border-color: var(--c); }
.none { color: var(--fg-muted); }
textarea { display: block; width: 100%; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: 15px; line-height: 1.5; resize: vertical; outline: none; }
textarea:focus { border-color: var(--indigo-8); }

.end { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-top: 28px; padding: 18px 0 16px; background: var(--groove-x) top / 100% 2px no-repeat; }
.facts { min-width: 0; }
.facts p { margin: 0 0 2px; overflow: hidden; color: var(--fg-muted); font-size: var(--text-base); text-overflow: ellipsis; white-space: nowrap; }
.facts small { color: var(--fg-muted); font-size: var(--text-sm); }
.end .btn { flex: none; }

/* Cards lifted off the panel, so they read as things to press (Gavin, Dec 29). */
.menu :is(.tile, .line) { background: var(--slate-4); transition: background 0.12s, border-color 0.12s; }
.menu :is(.tile, .line)[aria-checked='false'] { border-color: var(--slate-7); }
.menu :is(.tile, .line):hover { background: var(--slate-5); }
.menu :is(.tile, .line)[aria-checked='false']:hover { border-color: var(--slate-9); }
.menu :is(.tile, .line) .cap > span { color: var(--slate-11); }
.menu .line[aria-checked='false'] .tick { border-color: var(--slate-9); }

/* Picture cards: the photo sits inside the card like a print in a mount, so neighbours
   don't run together; then one strong title and one quiet line (Gavin, Dec 29). */
.menu .tiles { gap: 14px; }
.menu .tile { padding: 7px; border-radius: 14px; }
/* The same light along the top as the panel they sit on. */
.menu .tile[aria-checked='false'] { border-color: var(--groove-light) transparent transparent; }
.menu .tile .art { border-radius: 8px; overflow: hidden; }
.menu .tile .cap { padding: 12px 5px 8px; }
.menu .tile .cap b { font-size: 15px; font-weight: 600; line-height: 20px; letter-spacing: -0.01em; }
.menu .tile .cap > span { margin-top: 3px; font-size: 13px; line-height: 18px; }
.menu .tile .tick { top: 15px; right: 15px; }
.menu .tiles + .line { margin-top: 22px; }
.menu .line { padding: 13px 14px; border-radius: 14px; }
.menu .line[aria-checked='false'] { border-color: var(--groove-light) transparent transparent; }
.menu .line .cap b { font-weight: 600; letter-spacing: -0.01em; }
.menu .line .cap > span { margin-top: 2px; }
.menu .every { margin-bottom: 0; }

/* The name: one easy question in the middle of the page. */
.first { width: min(460px, 100%); margin-inline: auto; padding-top: clamp(20px, 5vh, 70px); }
.intro h1 { margin: 0 0 18px; color: var(--fg); font-size: 26px; font-weight: 600; letter-spacing: -0.02em; outline: none; }
.iam { display: flex; align-items: center; gap: 14px; margin: 0; color: var(--fg-muted); font-size: 26px; font-weight: 500; letter-spacing: -0.02em; }
.iam .input { flex: 1; min-width: 0; height: 56px; padding: 0 16px; border-color: var(--slate-7); border-radius: 12px; font-size: 22px; letter-spacing: -0.01em; }
.lookrow { margin-top: 24px; }
.disc { margin: 22px 0 24px; }
.disc label { display: block; margin-bottom: 6px; color: var(--fg-2); font-size: var(--text-base); }
.disc .input { padding: 10px 12px; border-radius: 10px; font-size: 15px; }
.intro .btn { width: 100%; }

/* Side by side: the sentence and the button on the left, the choices on a raised panel on the right.
   It stands clear of the header and the window, so no two lines ever have to meet (Gavin, Dec 29). */
.beside { --edge-light: var(--groove-light); --edge: inset 0 0 0 1px var(--edge-light), inset 0 1px 0 var(--edge-light), 0 0 0 1px var(--groove-dark), 0 2px 6px rgb(0 0 0 / 0.18); box-sizing: border-box; width: 46vw; padding: clamp(16px, 6vh, 64px) clamp(20px, 3.5vw, 64px) 40px; }
.beside > :not(.menu) { max-width: 540px; margin-inline: auto; }
.beside .say p { font-size: 30px; line-height: 1.5; }
/* The panel stays put; what's in it slides in when the word changes. */
.beside > .menu { position: fixed; inset: calc(var(--join-top, 56px) + 12px) 12px 12px 46vw; display: flex; flex-direction: column; margin: 0; border: 0; border-radius: 18px; box-shadow: var(--edge); animation: none; }
/* Cut from the same sheet: the pointer carries the panel's own edge round its two outer sides. */
.beside > .menu::before { z-index: 1; top: calc(var(--notch) - 8px); left: -8px; width: 16px; height: 16px; border: 0; border-radius: 0 0 0 3px; box-shadow: inset 1px -1px 0 var(--edge-light), -1px 1px 0 var(--groove-dark); }
.beside .menu :is(header, .body) { box-sizing: border-box; width: min(760px, 100%); margin-inline: auto; animation: slide 0.18s ease-out; }
.beside .menu header { padding: 26px 28px 16px; }
.beside .menu h2 { font-size: 18px; }
.beside .menu .body { flex: 1; min-height: 0; padding: 2px 28px 24px; overflow-y: auto; }
.beside .end { flex-direction: column; align-items: stretch; gap: 14px; }
.end [data-back] { color: var(--slate-11); }
.beside .end [data-back] { margin-top: -6px; }
.beside .facts p { white-space: normal; }
.beside .art { height: 118px; }
/* Two columns beside the sentence, like the projects (Gavin, Dec 29). The pictures give way on a short screen, so all six and "Just following along" stay in view. */
.beside .tiles.three { grid-template-columns: 1fr 1fr; }
.beside .tiles.three .art { height: clamp(84px, calc((100dvh - 546px) / 3), 200px); }
.beside [data-lane="hardware"] .art img { object-position: 50% 12%; }
.beside .photo { height: 140px; }
.beside .split { grid-template-columns: minmax(0, 1fr); gap: 14px; }
.beside .side { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.beside .side h3 { grid-column: 1 / -1; margin: 0; }
@keyframes slide { from { opacity: 0; transform: translateX(-10px); } }

@media (max-width: 767px) {
  .js { padding-top: 8px; }
  .first { padding-top: 8px; }
  .say p { font-size: 26px; line-height: 1.55; }
  /* The sentence stays bright and tappable above the sheet; a tap anywhere else closes it. */
  .shade { display: block; position: fixed; inset: 0; z-index: 39; }
  .say { position: relative; z-index: 40; }
  .sheet .say { pointer-events: none; }
  .sheet .say [role="button"] { pointer-events: auto; }
  .menu { position: fixed; inset: auto 10px max(10px, env(safe-area-inset-bottom)); z-index: 41; display: flex; flex-direction: column; max-height: 65dvh; margin: 0; overflow: hidden; border-radius: 18px; box-shadow: 0 8px 40px rgb(0 0 0 / 0.5); animation-name: rise; }
  .menu::before { display: none; }
  .menu .step { display: block; margin-bottom: 2px; }
  .sheet { padding-bottom: calc(65dvh + 24px); }
  .progress { margin-bottom: 18px; }
  .progress button { font-size: var(--text-sm); }
  .menu .body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  .menu header { flex-wrap: wrap; }
  .find { width: 100%; }
  .three { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .split { grid-template-columns: minmax(0, 1fr); }
  .menu .tiles { gap: 10px; }
  .menu .tile { padding: 6px; }
  .menu .tile .cap { padding: 9px 6px 7px; }
  .menu .tile .cap b { font-size: 14px; line-height: 18px; }
  .menu .tile .cap > span { font-size: 12px; line-height: 16px; }
  .menu .tile .tick { top: 12px; right: 12px; }
  .art { height: 72px; }
  .photo { height: 92px; }
  .areas { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 20px; }
  .skill { padding: 8px 0; }
  .end { flex-direction: column; align-items: stretch; }
  .facts p { white-space: normal; }
}
@keyframes rise { from { transform: translateY(24px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .menu, .own, .beside .menu :is(header, .body) { animation: none; } }
</style>
