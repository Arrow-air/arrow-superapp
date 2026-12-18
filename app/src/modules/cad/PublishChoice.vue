<script setup lang="ts">
// "Propose this change": where a saved draft becomes a public pull request.
// - Submit through Arrow, the default for anyone signed in to Arrow: no GitHub account needed. Arrow's
//   app opens the PR and credits the person by their Arrow name, or anonymously if they choose. Needs
//   Arrow's CLA accepted in the app once (ClaAcceptance).
// - Use my GitHub account: the PR opens under their GitHub name, from their own fork (GithubSetup).
// Either way: Check geometry (Caribou), then Open public PR after a confirmation. Never automatic.
// Pictures of the change (DraftPictures) go into the description when the person keeps them ticked:
// Arrow's app stores them in Arrow's submissions fork on either path, never in the person's fork.
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue';
import { session, requireSignIn } from '../../lib/session';
import { gh, type Pull } from './GitApi';
import { base64, type PictureSet } from './ChangePictures';
import { imagesRepo } from '../../../scripts/cad/review-pictures.mjs';
import ClaAcceptance from './ClaAcceptance.vue';
import ForkSteps from './ForkSteps.vue';
import GithubSetup from './GithubSetup.vue';
import { creditLine, type ProposeOptions, type ProposePath } from './propose';
import { cadFile } from './repository';

const props = defineProps<{project:string;login:string|null;name:string;file?:string;document:string;existing:boolean;
  base:string;title:string;description:string;allowed:boolean;busy:boolean;pictures?:PictureSet|null}>();
const emit = defineEmits<{published:[pull:Pull];working:[value:boolean];connect:[]}>();

// The chosen path survives the round trip to GitHub's sign-in page.
const PATH_KEY = 'arrow-cad-propose-path';
const chosen = ref<ProposePath | null>(readPath());
function readPath(): ProposePath | null {
  try {
    const saved = sessionStorage.getItem(PATH_KEY);
    return saved === 'arrow' || saved === 'github' ? saved : null;
  } catch { return null; }
}
const path = computed<ProposePath>({
  get: () => chosen.value ?? (session.userId || !props.login ? 'arrow' : 'github'),
  set: (value) => {
    chosen.value = value;
    try { sessionStorage.setItem(PATH_KEY, value); } catch { /* the choice lasts for this page */ }
  },
});
const managed = computed(() => path.value === 'arrow');

const opts = ref<ProposeOptions>(), loading = ref(false), refreshing = ref(false), notice = ref(''), manual = ref(false);
const creditChoice = ref<'name' | 'anonymous'>('name');
const repo = computed(() => managed.value ? opts.value?.repo : opts.value?.personal.repo);
// What the PR credits: the Arrow name or tag the member chose, or the GitHub login.
const credit = computed(() => {
  if (!managed.value) return props.login;
  const options = opts.value?.credit;
  if (!options) return null;
  return creditChoice.value === 'name' && options.name ? options.name : options.anonymous;
});
const line = computed(() => credit.value ? creditLine(managed.value ? credit.value : '@' + credit.value) : '');
// Pictures go in only when this site can store them and the person keeps them ticked.
const withPictures = ref(true);
const offerPictures = computed(() => !!opts.value?.pictures);
const sendPictures = computed(() => offerPictures.value && withPictures.value && !!props.pictures?.pictures.length);
const ready = computed(() => !!repo.value && !!credit.value &&
  (managed.value ? opts.value?.managed === 'ready' : opts.value?.personal.state === 'ready' && props.login === opts.value?.login));
const blocked = computed(() => props.busy || loading.value);
// The path GitHub listed for this section; Caribou's moved from cad/ to pt1.5/cad/.
const nameOfFile = computed(() => props.file || cadFile(props.project, props.name));

interface Report {version:string; bodies:number; features:number; warnings:number; until:number; volume_mm3:number; sha256:string}
const report = ref<Report>(), checking = ref(false);
const mustCheck = computed(() => props.project === 'caribou' || !!opts.value?.checkRequired);
let seq = 0, epoch = 0, expiry = 0;
function reset() {
  epoch++;
  clearTimeout(expiry);
  report.value = undefined;
}
// A geometry check is for these bytes, this base and this account: anything else needs a new one.
// The credit choice isn't part of it.
watch(() => [props.document, props.base, props.name, props.project, repo.value, path.value, session.userId, props.login], reset);

function proposal(publish: boolean) {
  return {mode: managed.value ? 'managed' : 'personal', name: props.name, document: props.document,
    base_sha: props.base, title: props.title, body: props.description,
    confirm: {public: publish, mode: managed.value ? 'managed' : 'personal', project: props.project, base: props.base,
      name: props.name, credit: credit.value, repo: repo.value}};
}

async function check() {
  if (!ready.value || blocked.value || !props.allowed || checking.value) return;
  reset();
  const ticket = epoch;
  checking.value = true;
  notice.value = '';
  emit('working', true);
  try {
    const result = await gh<Report>(props.project, 'check', proposal(false));
    if (ticket !== epoch) return;
    report.value = result;
    expiry = window.setTimeout(reset, Math.min(900000, Math.max(0, result.until - Date.now())));
  } catch (err) {
    notice.value = (err as Error).message + ' Nothing was published. Your draft is still here.';
  } finally {
    checking.value = false;
    emit('working', false);
  }
}

// quiet: keep showing the current steps while asking again (polling, "Check again").
async function refresh(quiet = false) {
  const id = ++seq;
  notice.value = '';
  if (quiet && opts.value) refreshing.value = true;
  else {
    loading.value = true;
    opts.value = undefined;
  }
  try {
    const data = await gh<ProposeOptions>(props.project, 'publish-options');
    if (seq !== id) return;
    opts.value = data;
    if (!data.credit?.name) creditChoice.value = 'anonymous';
  } catch (err) {
    if (seq === id) notice.value = (err as Error).message || 'Could not verify publishing access. Your draft is still here.';
  } finally {
    if (seq === id) {
      loading.value = false;
      refreshing.value = false;
    }
  }
}
watch(() => [props.login, props.project, session.userId, session.member?.user_id], () => refresh(), {immediate: true});
watch(path, () => {
  notice.value = '';
  manual.value = false;
  stopWaiting();
});

// While a GitHub step is open in another tab, ask every few seconds (for 5 minutes) and whenever this
// tab comes back, so the step completes when GitHub reports it.
const waiting = ref('');
let poll = 0, pollUntil = 0;
function waitFor(step: string) {
  waiting.value = step;
  pollUntil = Date.now() + 5 * 60 * 1000;
  if (!poll) poll = window.setInterval(tick, 6000);
}
function tick() {
  if (Date.now() > pollUntil || ready.value) stopWaiting();
  else if (!refreshing.value && !loading.value) void refresh(true);
}
function stopWaiting() {
  clearInterval(poll);
  poll = 0;
  waiting.value = '';
}
function returned() {
  if (waiting.value && document.visibilityState === 'visible') void refresh(true);
}
onMounted(() => {
  window.addEventListener('focus', returned);
  document.addEventListener('visibilitychange', returned);
});
// The step a GitHub tab was opened for is done: wait for the next one only when it's opened.
watch(() => opts.value?.personal.state, (state, before) => {
  if (state !== before) stopWaiting();
});
onBeforeUnmount(() => {
  reset();
  stopWaiting();
  window.removeEventListener('focus', returned);
  document.removeEventListener('visibilitychange', returned);
});

async function submit() {
  if (!ready.value || blocked.value || !props.allowed) return;
  if (mustCheck.value && (!report.value || report.value.until <= Date.now())) {
    reset();
    return;
  }
  const who = managed.value ? 'Arrow’s app, crediting ' + credit.value : '@' + credit.value;
  const set = sendPictures.value ? props.pictures! : null;
  const shown = set ? '\nWith ' + set.pictures.length + ' pictures of the change, stored in ' + imagesRepo(props.project) + '.' : '';
  if (!confirm('Open a public pull request as ' + who + '?\n\n' + props.title + '\n' + nameOfFile.value + '\n' + repo.value +
      ' → Arrow-air/project-' + props.project + ' (main @ ' + props.base.slice(0, 8) + ')\n\nThe PR will say: ' + line.value + shown +
      '\n\nYour design, title, description and credit will be public. Nothing is merged.')) return;
  notice.value = '';
  emit('working', true);
  try {
    const request: Record<string, unknown> = proposal(true);
    if (set) request.pictures = { linked: set.linked, images: await Promise.all(set.pictures.map(async p => ({ view: p.view, state: p.state, data: await base64(p.blob) }))) };
    const pr = await gh<Pull>(props.project, 'publish', request);
    emit('published', pr);
  } catch (err) {
    reset();
    notice.value = (err as Error).message + ' Your draft is still here. Check GitHub before retrying.';
  } finally {
    emit('working', false);
  }
}
</script>

<template>
  <article class="box propose" aria-labelledby="propose-heading">
    <h3 id="propose-heading">Propose this change</h3>
    <p v-if="opts?.pilot"><b>Pilot.</b> Only invited accounts can submit for now. Anyone can keep drafts and download a copy.</p>
    <fieldset class="paths" :disabled="blocked">
      <legend>How to propose it</legend>
      <label><input v-model="path" type="radio" value="arrow"> Submit through Arrow</label>
      <label><input v-model="path" type="radio" value="github"> Use my GitHub account</label>
    </fieldset>
    <p class="hint">{{ managed ? 'No GitHub account needed: Arrow’s app opens the pull request and credits you.'
      : 'The pull request opens under your GitHub name, from your own copy of the project.' }}</p>

    <p v-if="loading" role="status">Checking access…</p>
    <template v-else-if="opts">
      <template v-if="managed">
        <p v-if="opts.managed === 'sign-in'">Sign in to Arrow to submit without a GitHub account.
          <button type="button" class="primary" @click="requireSignIn">Sign in to Arrow</button></p>
        <p v-else-if="opts.managed === 'join'">This Arrow account hasn’t joined the workspace yet. Reload the page to finish joining.</p>
        <p v-else-if="opts.managed === 'restricted'">This Arrow account isn’t in the pilot. Download your draft to share it.</p>
        <p v-else-if="opts.managed === 'disabled'">Submitting through Arrow isn’t available here. Use your GitHub account instead.</p>
        <p v-else-if="opts.managed === 'unavailable'" role="alert">Arrow can’t check your agreement right now, so nothing can be submitted.
          <button type="button" :disabled="refreshing" @click="refresh(true)">Check again</button></p>
        <ClaAcceptance v-else-if="opts.managed === 'cla'" :project="project" :busy="blocked" @accepted="refresh(true)"/>
      </template>
      <template v-else>
        <p v-if="opts.personal.state === 'restricted'">This GitHub account isn’t in the pilot. Download your draft to share it.</p>
        <template v-else>
          <GithubSetup :project="project" :login="login" :personal="opts.personal" :busy="blocked" :checking="refreshing"
            :waiting="waiting" @connect="emit('connect')" @check="refresh(true)" @opened="waitFor"/>
          <p v-if="opts.personal.state === 'unavailable'" role="alert">GitHub isn’t answering, so your fork can’t be checked.
            <button type="button" :disabled="refreshing" @click="refresh(true)">Check again</button></p>
        </template>
      </template>

      <section v-if="ready" class="submit" aria-label="Open the pull request">
        <fieldset v-if="managed && opts.credit?.name" class="credit" :disabled="blocked">
          <legend>Credit on GitHub</legend>
          <label><input v-model="creditChoice" type="radio" value="name"> {{ opts.credit.name }}</label>
          <label><input v-model="creditChoice" type="radio" value="anonymous"> Stay anonymous ({{ opts.credit.anonymous }})</label>
        </fieldset>
        <p v-else-if="managed">Your Arrow name can’t be shown on GitHub, so Arrow credits you as {{ credit }}.</p>
        <p class="line">The pull request will say: <strong>{{ line }}</strong></p>
        <p>Public on GitHub: the design, title, description and this credit. Only <code>{{ nameOfFile }}</code> changes. A maintainer decides whether to merge it.</p>
        <template v-if="offerPictures">
          <label v-if="pictures?.pictures.length" class="pictures"><input v-model="withPictures" type="checkbox" :disabled="blocked">
            Show the {{ pictures.pictures.length }} pictures of the change in the description</label>
          <p v-if="pictures?.pictures.length && withPictures" class="hint">Arrow’s app keeps them public in {{ imagesRepo(project) }}{{ managed ? '' : ', not in your fork' }},
            so GitHub shows them in the pull request.</p>
          <p v-else-if="!pictures?.pictures.length" class="hint">No pictures of the change yet: they appear at the top of the draft once its 3D shapes are
            on this page. You can propose without them.</p>
        </template>
        <template v-if="mustCheck && !report">
          <p>Check geometry sends the model to Arrow for a temporary SolidCraft rebuild. Nothing is published until you confirm.</p>
          <button type="button" class="primary" :disabled="blocked || !allowed || checking" @click="check">{{ checking ? 'Rebuilding solids…' : 'Check geometry' }}</button>
        </template>
        <template v-else>
          <p v-if="report" role="status">SolidCraft {{ report.version }} rebuilt {{ report.features }} features and {{ report.bodies }} closed solids.
            <span v-if="report.warnings">{{ report.warnings }} timeline warning(s). Inspect the model before sharing.</span>
            This does not check fit or safety. Valid for 15 minutes.</p>
          <button type="button" class="primary" :disabled="blocked || !allowed" @click="submit">Open public PR</button>
        </template>
        <p v-if="!allowed">Check the title, draft changes, description and starting revision above.</p>
      </section>
    </template>
    <p v-if="notice" role="alert">{{ notice }}</p>
    <button v-if="!loading && !opts" type="button" :disabled="blocked" @click="refresh()">Check access</button>
    <template v-if="project !== 'caribou' && !managed && login">
      <button type="button" class="manual" :disabled="blocked" :aria-expanded="manual" @click="manual = !manual">{{ manual ? 'Hide manual steps' : 'Already committed your branch?' }}</button>
      <ForkSteps v-if="manual" v-bind="props" :login="login" @working="emit('working', $event)" @published="emit('published', $event)"/>
    </template>
  </article>
</template>

<style scoped src="./propose.css"></style>
<style scoped>
.propose { overflow-wrap: anywhere; min-width: 0; }
fieldset { display: flex; gap: 10px; flex-wrap: wrap; border: 0; padding: 0; margin: 12px 0 4px; }
legend { font-size: 12px; margin-bottom: 6px; color: var(--fg-muted); }
fieldset label { display: flex; align-items: center; gap: 8px; cursor: pointer; border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; font-size: 14px; }
fieldset label:has(input:checked) { background: var(--indigo-a3); border-color: #6571cb; }
.hint { font-size: 13px; }
.submit { border-top: 1px solid var(--border); margin-top: 14px; padding-top: 12px; }
.line strong { color: var(--fg); font-weight: 550; }
button.manual { display: block; margin-top: 14px; font-size: 12px; }
label.pictures { display: flex; align-items: center; gap: 8px; margin: 10px 0 2px; font-size: 14px; cursor: pointer; }
label.pictures input { width: auto; margin: 0; }
</style>
