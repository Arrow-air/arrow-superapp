<script setup lang="ts">
// Shared CAD for one project: the model, one next step at a time, drafts kept for the person, and
// proposals as pull requests on GitHub. For Caribou PT1.5 the published sections show as one
// assembly; other projects list their SolidCraft designs.
//
// One state at a time: the library (model, next step, drafts, more ways to contribute, about this
// model), a draft open (review and propose), a pull request under review (?pr=N), the practice
// result, and a pull request just opened. The SolidCraft editor stays running between edits
// (EditorEngine), starting when someone shows intent.
//
// Drafts, one per section: privately on the person's Arrow account while signed in, else in this
// browser (GitDraft.ts, useDrafts.ts), through reloads and GitHub sign-in. Publishing, comments
// and reviews each need an explicit, confirmed click.
import { computed, nextTick, ref, shallowRef, watch, onBeforeUnmount, onMounted } from 'vue';
import { useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import PublishChoice from './PublishChoice.vue';
import ForkSteps from './ForkSteps.vue';
import { clearDisplays } from './CompareLoader';
import Editor from './Editor.vue';
import EditorDock from './EditorDock.vue';
import AssemblyView from './AssemblyView.vue';
import CadStatusLine, { type StatusItem } from './CadStatusLine.vue';
import CadNextStep from './CadNextStep.vue';
import CadMoreWays from './CadMoreWays.vue';
import CadAboutModel from './CadAboutModel.vue';
import CadDraftPanel from './CadDraftPanel.vue';
import CadReviewPanel from './CadReviewPanel.vue';
import CadPracticeResult from './CadPracticeResult.vue';
import CadDesignList from './CadDesignList.vue';
import DesignCompare from './DesignCompare.vue';
import DraftPictures from './DraftPictures.vue';
import type { PictureSet } from './ChangePictures';
import GitChangeSummary from './GitChangeSummary.vue';
import DraftList from './DraftList.vue';
import { isDetail, isSection, sections as pt15, type AssemblyContext, type AssemblyViewSource, type Section } from './assembly';
import { matchesSection } from './DesktopFile';
import { gh, type Index, type Pull, type Review } from './GitApi';
import { downloadDesktop, importDesktop, type DesktopInput } from './DesktopTransfer';
import { DraftConflict, draftToReopen, rememberOpen, rememberedOpen, type Clash, type Content, type Listed, type Where } from './GitDraft';
import { useDrafts } from './useDrafts';
import { markdown, summarize } from './GitSummary';
import { cadFile, downloadJson, parseDesign, short } from './repository';
import { EditorEngine } from './editorEngine';
import { sectionSession } from './editorSessions';
import { isPhone, mayWarmEditor } from './device';
import { typicalSeconds } from './waits';
import { remote } from '../../lib/backend';
import { requireSignIn } from '../../lib/session';

interface Draft {
  repo: string; name: string; before: string | null; document: string;
  title: string; body: string; base_sha: string; summary: boolean;
}
interface EditorFrame {
  viewer?: AssemblyViewSource; solo?: boolean; practice?: boolean; name: string; text: string;
  mode: 'create' | 'edit' | 'preview'; sample?: boolean; base?: string; pair?: { before: string; after: string };
}
interface Auth {
  configured: boolean; login: string | null; personalFork?: boolean; dual?: boolean; pilot?: boolean; reviewer?: boolean;
  images?: boolean;
}
type BaseCheck = { state: 'movable' | 'conflict'; main: string; reason: string };

const route = useRoute();
const project = String(route.params.project);
const caribou = project === 'caribou';
const sectionLabels: Record<string, string> = Object.fromEntries(pt15.map(s => [s.key, s.label]));
const pendingSha = import.meta.env.VITE_CAD_REVIEW_SHA;
const editorOrigin = new URL(import.meta.env.VITE_CAD_ORIGIN || 'https://cad-editor.arrowair.com').origin;

// ---- GitHub: the connected account, the designs on main, a pull request under review ----
const auth = ref<Auth>();
const index = ref<Index>();
const review = ref<Review>();
const published = ref<Pull>();
// Caribou's baseline still under review (VITE_CAD_REVIEW_SHA): drafts only.
const candidate = ref(false);
// The pull request head someone inspected in 3D, for GitPullStatus's review.
const inspected = ref('');
const compare = ref(false);

// ---- The open draft and where it is kept ----
const draft = ref<Draft>();
const saved = ref<'saved' | 'memory' | ''>('');
const savedAt = ref(0);
const restored = ref(false);
// Another tab or device changed or removed the saved draft; this copy is not saved.
const conflict = ref(false);
// Why the open draft is in this browser, or why it isn't saved.
const storeNote = ref('');
const base = ref<BaseCheck>();
const book = useDrafts(project);
const drafts = book.desk;
const where = computed<Where>(() => drafts.open?.where ?? (book.state.user ? 'account' : 'browser'));
const restoredDraftChecked = ref(false);
const draftVersion = ref(0);
const draftPanel = ref<InstanceType<typeof CadDraftPanel>>();
// Pictures of the open draft's change (DraftPictures), for its pull request's description.
const draftPictures = shallowRef<PictureSet | null>(null);
watch([draftVersion, () => draft.value?.document], () => { draftPictures.value = null; });

// ---- The editor, practice and the selection in the model ----
const engine = new EditorEngine({
  origin: editorOrigin, production: location.origin === 'https://app.arrowair.com', mayWarm: mayWarmEditor,
});
// On a phone, people view and review; editing says it works on a computer.
const editingHere = !isPhone();
const frame = ref<EditorFrame>();
const editorView = ref<InstanceType<typeof Editor>>();
const exercise = ref<{ before: string; after: string }>();
const sampleBase = ref('');
const exerciseVersion = ref(0);
const selection = ref<{ section: Section; part: string } | null>(null);
const PRACTISED = 'arrow.cad.practised';
const practised = ref(readFlag(PRACTISED));

// ---- Desktop .sc transfers ----
const transfer = ref('');
const desktopHint = ref('');
const desktopError = ref('');

const error = ref('');
const working = ref(false);
const loading = ref(false);
const busy = computed(() => working.value || loading.value);
let loadTicket = 0;
// Leaving on purpose (GitHub sign-in, reopening a saved draft): no unsaved-draft warning.
let leaving = false;

function readFlag(key: string) {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}

const publishedSections = computed(() => caribou
  ? pt15.filter(s => index.value?.designs.some(d => d.name === s.key)).map(s => s.key) : []);
// A Caribou section opens in place in the assembly when both reference sections are published.
const assemblyFor = (name: string, sha: string): AssemblyContext | undefined =>
  publishedSections.value.includes('frame') && publishedSections.value.includes('mounts-and-guides') && isSection(name)
    ? { name, sha, read: readSection } : undefined;
const context = computed<AssemblyContext | undefined>(() => {
  const f = frame.value;
  if (route.query.pr || !f?.base || f.solo || f.practice) return;
  return assemblyFor(f.name, f.base);
});
const editor = computed(() => {
  if (!frame.value) return;
  const { base: _base, solo: _solo, ...props } = frame.value;
  return props;
});
const canCopy = computed(() => caribou && !!frame.value?.base && !draft.value && !route.query.pr && restoredDraftChecked.value);
// Drafts for a section not published at this revision cannot be proposed.
const unpublished = computed(() => caribou && !!draft.value && !index.value?.designs.some(d => d.name === draft.value?.name));
// GitHub is read only here: stale snapshot, baseline under review, team preview, or not configured.
const readOnly = computed(() => !!index.value?.staleAt || candidate.value || !!auth.value?.reviewer ||
  !(auth.value?.configured || auth.value?.dual));
const draftOnly = computed(() => unpublished.value || readOnly.value);

// Where GitHub lists the section on main, else where a new design goes.
const path = (name: string) => index.value?.designs.find(d => d.name === name)?.path ?? cadFile(project, name);
const url = (number?: number) => ({ path: route.path, query: { pr: number } });
// The engineering change summary, added to the pull request's description when chosen.
const notice = computed(() => {
  try {
    return draft.value ? markdown(summarize(draft.value.before, draft.value.document), { path: path(draft.value.name), base: draft.value.base_sha }) : '';
  } catch { return ''; }
});
const description = computed(() => {
  const d = draft.value;
  if (!d) return '';
  if (!d.summary || !notice.value) return d.body;
  return (d.body.trim() ? d.body.trim() + '\n\n' : '') + notice.value;
});
const publishable = computed(() => !!index.value && !draftOnly.value && !auth.value?.reviewer && !conflict.value &&
  saved.value === 'saved' && !!draft.value && (!!auth.value?.login || !!auth.value?.dual) && !base.value &&
  !!draft.value.title && draft.value.document !== draft.value.before && description.value.length <= 20000);

// Your drafts (DraftList.vue): beside an open draft, and in the library.
const draftListProps = computed(() => ({
  drafts: book.state.listed,
  open: draft.value && drafts.open
    ? { key: drafts.open.key, where: drafts.open.where, name: draft.value.name, title: draft.value.title, saved_at: savedAt.value } : null,
  labels: sectionLabels, signedIn: !!book.state.user, canSignIn: remote && !book.state.user,
  accountError: book.state.accountError, browserError: book.state.browserError, clashes: book.state.clashes,
  moved: book.state.moved, busy: busy.value,
}));

// The one status line: the pilot, read-only GitHub, a stale snapshot, a baseline under review.
const statusItems = computed<StatusItem[]>(() => {
  const items: StatusItem[] = [];
  const stale = index.value?.staleAt;
  if (stale && !route.query.pr)
    items.push({ text: 'GitHub is unavailable. Showing the last verified snapshot from ' + new Date(stale).toLocaleString() + '. Refresh before sharing.', refresh: true });
  if (candidate.value)
    items.push({ text: 'Explore and draft now. This preview doesn’t create branches or publish changes.',
      link: { href: 'https://github.com/Arrow-air/project-caribou/pull/76', text: 'Baseline under review ↗' } });
  if (auth.value?.pilot) items.push({ text: 'Publishing pilot: invited contributors can propose changes. Anyone can practice and keep drafts.' });
  else if (auth.value?.reviewer) items.push({ text: 'Team preview: drafts are private to you. Download a copy to share it.' });
  else if (auth.value?.personalFork) items.push({ text: 'Private CAD preview: practice stays here. Pull requests and comments go to GitHub.' });
  else if (readOnly.value && !stale && !candidate.value) items.push({ text: 'Drafts only: GitHub is read only here.' });
  return items;
});

// ---- Running actions ----

async function run(task: () => Promise<void>) {
  if (busy.value) return;
  error.value = '';
  working.value = true;
  try { await task(); }
  catch (e) { error.value = e instanceof Error ? e.message : String(e); }
  finally { working.value = false; }
}

// ---- Saving the open draft ----
// Snapshots are serialized: an older autosave must never win against a sign-in flush.
let saveTimer = 0;
let saveGeneration = 0;
let writes = Promise.resolve();

function markStale() {
  conflict.value = true;
  saved.value = 'memory';
}

// Back in this tab: has another tab or device removed the saved draft?
async function checkOtherTab() {
  const open = drafts.open;
  if (!draft.value || !open || saved.value !== 'saved' || working.value) return;
  try {
    const current = await drafts.current();
    if (open === drafts.open && saved.value === 'saved' && !working.value && !current) markStale();
  } catch { /* A failed check cannot authorize a write. */ }
}

function reopenSaved() {
  if (!confirm('Reopen the saved draft? Unsaved changes in this tab will be lost. Download this copy first.')) return;
  leaving = true;
  location.reload();
}

const snapshotOf = (d: Draft): Content => ({
  project, repo: d.repo, name: d.name, base_sha: d.base_sha, before: d.before,
  document: d.document, title: d.title, body: d.body, summary: d.summary,
});

async function persist(check = false) {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const d = draft.value;
  if (!d || conflict.value) return;
  const ticket = ++saveGeneration;
  const snapshot = snapshotOf(d);
  let ok = false, at = 0, note = '';
  writes = writes.then(async () => {
    if (conflict.value) return;
    try {
      const result = await drafts.save(snapshot);
      ok = true;
      at = result.saved_at;
      note = result.note;
      if (check && !(await drafts.current())) throw new DraftConflict();
    } catch (e) {
      ok = false;
      if (e instanceof DraftConflict) markStale();
      else note = e instanceof Error ? e.message : '';
    }
  });
  await writes;
  if (ticket !== saveGeneration || draft.value !== d) return;
  saved.value = ok ? 'saved' : 'memory';
  storeNote.value = note;
  if (ok) {
    savedAt.value = at || Date.now();
    rememberOpen(project, { where: where.value, name: d.name });
  }
}

watch(() => draft.value && [draft.value, draft.value.title, draft.value.body, draft.value.summary], (now, old) => {
  if (!now || !old || now[0] !== old[0] || conflict.value) return;
  saved.value = '';
  saveGeneration++;
  // The shell can remount immediately at a responsive breakpoint. Start a save on the first input
  // and coalesce the keystrokes after it.
  if (!saveTimer) {
    void persist();
    saveTimer = window.setTimeout(() => {
      saveTimer = 0;
      if (saved.value !== 'saved') void persist();
    }, 180);
  } else {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = 0;
      void persist();
    }, 180);
  }
}, { flush: 'sync' });

// Main moved since the draft started: safe to move only if this design is byte-identical there.
async function checkBase() {
  const d = draft.value, listing = index.value;
  base.value = undefined;
  if (!d || !listing || d.base_sha === listing.base_sha) return;
  const exists = listing.designs.some(x => x.name === d.name);
  let reason = '';
  if (d.before === null && exists) reason = 'A design named ' + d.name + ' now exists on main.';
  else if (d.before !== null && !exists) reason = path(d.name) + ' is no longer on main.';
  else if (d.before !== null) {
    const { document } = await gh<{ document: string }>(project, 'read', { name: d.name, sha: listing.base_sha });
    if (document !== d.before) reason = path(d.name) + ' changed on main since your draft started.';
  }
  if (draft.value !== d || index.value !== listing) return;
  base.value = { state: reason ? 'conflict' : 'movable', main: listing.base_sha, reason };
}

function rebase() {
  if (!draft.value || base.value?.state !== 'movable') return;
  draft.value.base_sha = base.value.main;
  base.value = undefined;
  void persist();
}

// ---- Reading GitHub ----
// Reads can overlap (back/forward, fast PR changes). Only the newest route may render, set
// inspection state, report an error or finish loading.
async function load() {
  if (working.value) return;
  const ticket = ++loadTicket, requested = route.query.pr;
  const obsolete = () => ticket !== loadTicket || route.query.pr !== requested;
  loading.value = true;
  error.value = '';
  inspected.value = '';
  compare.value = false;
  review.value = undefined;
  published.value = undefined;
  try {
    const session = await gh<Auth>(project, 'session');
    if (obsolete()) return;
    auth.value = session;
    if (requested) {
      const number = Number(requested);
      if (!Number.isSafeInteger(number) || number <= 0) throw Error('Enter a valid PR number.');
      const found = await gh<Review>(project, 'review', { number });
      if (obsolete()) return;
      if (found.number !== number) throw Error('Wrong pull request returned. Refresh the page.');
      parseDesign(found.after);
      if (found.before) parseDesign(found.before);
      review.value = found;
    } else {
      const listing = await gh<Index>(project, 'list');
      if (obsolete()) return;
      candidate.value = caribou && !listing.designs.length && /^[a-f0-9]{40}$/.test(pendingSha || '');
      if (candidate.value) {
        listing.base_sha = pendingSha;
        listing.designs = Object.keys(sectionLabels).filter(name => name === 'frame' || name === 'mounts-and-guides').map(name => ({ name, path: path(name) }));
      }
      index.value = listing;
      await checkBase();
    }
  } catch (e) {
    if (!obsolete()) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (ticket === loadTicket) loading.value = false;
  }
}

async function readAt(name: string, sha: string) {
  const data = await gh<{ document: string; sha: string }>(project, 'read', { name, sha });
  if (data.sha !== sha) throw Error('This section changed. Refresh and try again.');
  return data.document;
}

// Coalesce the viewer, desktop and editor reads of the same immutable source. Only published
// sections are eligible; no draft text is stored here.
const sources = new Map<string, Promise<string>>();
async function readSection(name: string, sha: string) {
  if (!caribou || !isSection(name) || !/^[a-f0-9]{40}$/.test(sha)) throw Error('Choose a Caribou section.');
  const key = sha + ':' + name;
  let source = sources.get(key);
  if (!source) {
    source = readAt(name, sha).then(text => {
      if (!matchesSection(name, JSON.parse(text)?.features?.[0]))
        throw Error('Unexpected Caribou geometry. Refresh and try again.');
      return text;
    });
    sources.set(key, source);
    while (sources.size > pt15.length) sources.delete(sources.keys().next().value!);
    source.catch(() => { if (sources.get(key) === source) sources.delete(key); });
  }
  return source;
}

// GitHub sign-in for the GitHub path of Propose, and Disconnect.
function connect() {
  void run(async () => {
    if (auth.value?.login) {
      if (draft.value) {
        await persist(true);
        if (saved.value !== 'saved') throw Error('Save a copy before disconnecting.');
      }
      await gh(project, 'disconnect');
      clearDisplays();
      sources.clear();
      auth.value.login = null;
      if (auth.value.personalFork) location.reload();
      return;
    }
    if (draft.value) {
      await persist(true);
      if (saved.value !== 'saved') throw Error('Could not verify this saved draft. Download it before leaving or enable browser storage and try again.');
    }
    const { url: address } = await gh<{ url: string }>(project, 'connect', { return: route.fullPath });
    if (new URL(address).origin !== 'https://github.com') throw Error('Invalid login URL');
    leaving = true;
    location.assign(address);
  });
}

// ---- Opening the editor ----

// Someone may edit or practice soon: load the editor in the background (not on phones or Save-Data).
function warmEditor() {
  if (editingHere) engine.warm('plain');
}
function warmPractice() {
  if (editingHere) engine.warm('sample');
}

// A section or part selected in the model: start opening that section in the background, so Edit
// can take it over. Not when the edit would carry on with a saved draft of the section instead.
let prepareTimer = 0;
function selected(now: { section: Section; part: string } | null) {
  selection.value = now;
  clearTimeout(prepareTimer);
  if (!now || !editingHere || !mayWarmEditor()) return;
  engine.warm('plain');
  // Only once the selection holds: a quick click on Edit or Download .sc needs no background open.
  prepareTimer = window.setTimeout(() => void prepareEdit(now.section), 1500);
}
async function prepareEdit(section: Section) {
  const listing = index.value;
  // Don't open a native file on selection or hover.
  if(caribou && isDetail(section))return;
  const context = listing && assemblyFor(section, listing.base_sha);
  if (!context || draft.value || frame.value || route.query.pr || book.state.listed.some(d => d.name === section)) return;
  try {
    const text = await readSection(section, listing.base_sha);
    if (selection.value?.section !== section || frame.value || draft.value) return;
    const spec = await sectionSession(context, text);
    engine.prepare({ ...spec, label: sectionLabels[section], usual: typicalSeconds.sections[section] });
  } catch { /* Edit opens it when clicked. */ }
}

function practice() {
  if (busy.value || draft.value || frame.value || !restoredDraftChecked.value || !editingHere) return;
  sampleBase.value = '';
  frame.value = { practice: true, name: 'Practice plate', text: '', mode: 'create', sample: true };
}
function practiceAgain(text: string) {
  frame.value = { practice: true, name: 'Practice plate', text, mode: 'create' };
}
function finishPractice() {
  exercise.value = undefined;
  sampleBase.value = '';
  practised.value = true;
  try { localStorage.setItem(PRACTISED, '1'); } catch { /* this visit only */ }
}

// Preview mode with edits: keep them as a copy (Edit a copy in the editor's header).
function keepPreview() {
  if (canCopy.value && frame.value?.mode === 'preview') frame.value.mode = 'edit';
}

function openAssembly() {
  if (!index.value || !publishedSections.value.length || busy.value || frame.value || draft.value || !restoredDraftChecked.value) return;
  // Pin the whole published model, independent of isolation or selection in the quick view.
  frame.value = { name: 'Caribou PT1.5', text: '', mode: 'preview',
    viewer: { sha: index.value.base_sha, names: publishedSections.value, read: readSection } };
}

const gone = 'That draft changed or was discarded in another tab or on another device. Check Your drafts.';
function edit(slug: string, preview: boolean) {
  // A section with a saved draft already: carry on with that draft rather than start a second one.
  const mine = preview ? undefined : book.state.listed.find(d => d.name === slug);
  if (mine) {
    void run(async () => {
      if (!(await openStored(mine))) {
        await book.refresh();
        throw Error(gone);
      }
      frame.value = { mode: 'create', text: draft.value!.document, name: slug, base: draft.value!.base_sha };
      void checkBase().catch(() => {});
    });
    return;
  }
  void run(async () => {
    const sha = index.value!.base_sha;
    const document = caribou ? await readSection(slug, sha) : await readAt(slug, sha);
    parseDesign(document);
    frame.value = { name: slug, text: document, mode: preview ? 'preview' : 'edit', base: sha };
  });
}

function keepEditing() {
  const d = draft.value;
  if (!d || !editingHere) return;
  frame.value = { mode: 'create', text: d.document, name: d.name, base: d.base_sha };
}

// Non-Caribou projects: a new design from the sample plate, a blank one, or an imported JSON file.
function create(name: string, sample: boolean, text = '') {
  frame.value = { name, text, mode: 'create', sample, base: index.value!.base_sha };
}
function upload(name: string, file: File) {
  void run(async () => {
    if (file.size > 8388608) throw Error('Use a standalone design up to 8 MiB.');
    const text = await file.text();
    parseDesign(text);
    create(name, false, text);
  });
}

// The editor's Review draft: the practice result, or a draft saved for the section.
async function stage(document: string, message: string) {
  const f = frame.value!, d = draft.value;
  if (f.viewer) throw Error('Select a section to make a draft.');
  if (f.practice) {
    if (!sampleBase.value) throw Error('Reopen the sample plate.');
    if (JSON.parse(document).params.find((p: { name: string }) => p.name === 'width')?.expr === '80 mm')
      throw Error('Change the width and press Enter first.');
    exerciseVersion.value++;
    exercise.value = { before: sampleBase.value, after: document };
    return;
  }
  compare.value = false;
  const next: Draft = {
    name: f.name, document,
    repo: d?.repo || index.value?.repo || 'Arrow-air/project-' + project,
    before: d ? d.before : f.mode === 'edit' ? f.text : null,
    base_sha: d?.base_sha || f.base || index.value!.base_sha,
    title: message || d?.title || (caribou ? 'Update ' + sectionLabels[f.name] : 'Add ' + f.name),
    body: d?.body || '', summary: d?.summary ?? true,
  };
  if (caribou && !d) {
    await writes;
    const added = await drafts.add({ project, ...next });
    saved.value = 'saved';
    savedAt.value = added.saved_at;
    storeNote.value = added.note;
    rememberOpen(project, { where: added.where, name: next.name });
    void book.refresh();
  }
  draftVersion.value++;
  draft.value = next;
  restored.value = false;
  if (!caribou || d) await persist();
  await checkBase().catch(() => {});
}

// ---- Desktop .sc files ----

async function desktopTask(label: string, task: () => Promise<void>) {
  if (busy.value) return;
  working.value = true;
  transfer.value = label;
  desktopHint.value = '';
  desktopError.value = '';
  error.value = '';
  try { await task(); }
  catch (e) { desktopError.value = e instanceof Error ? e.message : 'Transfer failed. Keep your original file and try again.'; }
  finally {
    working.value = false;
    transfer.value = '';
  }
}

function download(name: string) {
  const current = draft.value;
  // Working on the desktop instead: the editor needn't open this section in the background.
  clearTimeout(prepareTimer);
  engine.stopBackground();
  const sha = current?.base_sha || index.value!.base_sha;
  void desktopTask('Preparing ' + sectionLabels[name] + '…', async () => {
    await downloadDesktop(name, current?.document || await readSection(name, sha), sha);
    desktopHint.value = current ? 'Open the .sc copy in SolidCraft. Your browser draft is unchanged.' :
      'Download started. In SolidCraft, choose File → Open, add a feature and save. Return here to import the edited .sc file.';
  });
}

// A file under any name, zipped or not, or a dropped folder's files (read while the task runs).
function bringBack(input: DesktopInput | Promise<DesktopInput>) {
  const listing = index.value;
  if (!listing || draft.value || !restoredDraftChecked.value) return;
  void desktopTask('Checking your file on this device…', async () => {
    const result = await importDesktop(await input, name => {
      if (!listing.designs.some(d => d.name === name)) throw Error('This section is not available in the current library. Keep the original file.');
      return readSection(name, listing.base_sha);
    });
    if (index.value !== listing || draft.value || route.query.pr) throw Error('The page changed. Choose your file again.');
    if (book.state.listed.some(x => x.name === result.name))
      throw Error('You already have a ' + sectionLabels[result.name] + ' draft. Open it from Your drafts, or discard it, then import again.');
    const d = { ...result, repo: listing.repo, base_sha: listing.base_sha, title: 'Update ' + sectionLabels[result.name], body: '', summary: true };
    await writes;
    const added = await drafts.add({ project, ...d });
    draftVersion.value++;
    saved.value = 'saved';
    savedAt.value = added.saved_at;
    storeNote.value = added.note;
    restored.value = false;
    draft.value = d;
    rememberOpen(project, { where: added.where, name: d.name });
    void book.refresh();
    desktopHint.value = 'Desktop changes saved ' + (added.where === 'account' ? 'to your account' : 'in this browser') +
      '. Compare them below. Nothing has been published.';
    await nextTick();
    draftPanel.value?.focusHeading();
  });
}

// ---- Proposing ----

async function publishedDraft(pull: Pull) {
  clearTimeout(saveTimer);
  saveGeneration++;
  await writes;
  published.value = pull;
  // Keep display data for the newly opened PR only in this tab, keyed by exact text.
  draft.value = undefined;
  saved.value = '';
  storeNote.value = '';
  try { await drafts.drop(); }
  catch { error.value = 'PR opened. The saved draft changed or could not be cleared. Reopen the library to check it.'; }
  drafts.close();
  rememberOpen(project, null);
  void book.refresh();
}

// The older GitHub path (a configured gateway without the two ways to propose): straight to a PR.
function publish() {
  if (auth.value?.personalFork || auth.value?.dual) return;
  const d = draft.value, login = auth.value?.login;
  if (!d || !login || !publishable.value || !confirm('Publish as @' + login + '? This creates a public fork if needed, a branch and a pull request to ' +
      d.repo + ' for ' + path(d.name) + ' at ' + short(d.base_sha) + '. Nothing is merged.')) return;
  void run(async () => {
    const pull = await gh<Pull>(project, 'propose', { name: d.name, base_sha: d.base_sha, document: d.document,
      title: d.title, body: description.value, confirmLogin: login });
    await publishedDraft(pull);
  });
}

async function discard() {
  if (busy.value || conflict.value || !confirm('Discard this draft? Download it first if you need a copy.')) return;
  working.value = true;
  clearTimeout(saveTimer);
  saveTimer = 0;
  saveGeneration++;
  try {
    await writes;
    if (conflict.value) return;
    await drafts.drop();
    clearDisplays();
    draft.value = undefined;
    saved.value = '';
    base.value = undefined;
    desktopHint.value = '';
    desktopError.value = '';
    storeNote.value = '';
    rememberOpen(project, null);
    void book.refresh();
  } catch (e) {
    if (e instanceof DraftConflict) markStale();
    else error.value = 'Could not discard the saved draft. Your draft is still here.';
  } finally {
    working.value = false;
  }
}

// ---- Your drafts (DraftList.vue): one per section, opened one at a time ----

async function openStored(item: Listed) {
  const d = await drafts.load(item).catch(() => null);
  if (!d) return false;
  draft.value = { repo: d.repo, name: d.name, before: d.before, document: d.document, title: d.title, body: d.body, base_sha: d.base_sha, summary: d.summary };
  saved.value = 'saved';
  savedAt.value = d.saved_at;
  restored.value = true;
  conflict.value = false;
  storeNote.value = '';
  draftVersion.value++;
  compare.value = false;
  base.value = undefined;
  rememberOpen(project, { where: d.where, name: d.name });
  return true;
}

// Saves the open draft, then closes it. False when it isn't saved and the person keeps it open.
async function leaveDraft() {
  if (!draft.value) return true;
  if (saved.value !== 'saved') await persist();
  if (saved.value !== 'saved' && !confirm('Leave this unsaved draft? Download it first if you need a copy.')) return false;
  clearTimeout(saveTimer);
  saveTimer = 0;
  saveGeneration++;
  await writes;
  drafts.close();
  clearDisplays();
  draft.value = undefined;
  saved.value = '';
  base.value = undefined;
  conflict.value = false;
  storeNote.value = '';
  desktopHint.value = '';
  desktopError.value = '';
  return true;
}

function closeDraft() {
  void run(async () => {
    if (await leaveDraft()) {
      rememberOpen(project, null);
      await book.refresh();
    }
  });
}

function openListed(item: Listed) {
  void run(async () => {
    if (!(await leaveDraft())) return;
    if (!(await openStored(item))) {
      await book.refresh();
      throw Error(gone);
    }
    await checkBase().catch(() => {});
  });
}

function discardListed(item: Listed) {
  if (busy.value || !confirm('Discard your ' + (sectionLabels[item.name] || item.name) + ' draft? Open it first to download a copy.')) return;
  void run(async () => {
    try { await drafts.discard(item); }
    catch (e) { throw e instanceof DraftConflict ? Error(gone) : e; }
    finally { await book.refresh(); }
  });
}

// Moving or settling a clash starts from the open draft's latest text, with no save in flight.
async function settle() {
  if (saved.value !== 'saved') await persist();
  clearTimeout(saveTimer);
  saveTimer = 0;
  saveGeneration++;
  await writes;
}

function moveDrafts() {
  void run(async () => {
    await settle();
    await book.move();
    if (draft.value && drafts.open) rememberOpen(project, { where: drafts.open.where, name: draft.value.name });
  });
}

function keepClash(clash: Clash, keep: Where) {
  void run(async () => {
    await settle();
    // Both copies as they are now: the choice is between the copies, whatever changed in them since.
    await book.refresh();
    const now = book.state.clashes.find(c => c.name === clash.name);
    if (!now) return;
    const wasOpen = !!draft.value && drafts.open?.key === now.browser.key;
    try { await book.keep(now, keep); }
    catch (e) {
      await book.refresh();
      throw e instanceof DraftConflict ? Error('One of the two drafts changed meanwhile. Check them and choose again.') : e;
    }
    // The open copy was discarded or replaced: open the one kept, now on the account.
    if (wasOpen && !drafts.open) {
      clearDisplays();
      draft.value = undefined;
      saved.value = '';
      const kept = book.state.listed.find(d => d.where === 'account' && d.name === now.name);
      if (kept && await openStored(kept)) await checkBase().catch(() => {});
    } else if (draft.value && drafts.open) rememberOpen(project, { where: drafts.open.where, name: draft.value.name });
  });
}

function retryAccount() {
  void run(() => book.refresh());
}

// Signed out, or another account signed in: an open account draft closes, and the list shows only
// what whoever is signed in now may see. Changes not yet on the account stay open, in this browser.
watch(() => book.state.user, async () => {
  if (draft.value && drafts.open?.where === 'account') {
    clearTimeout(saveTimer);
    saveTimer = 0;
    saveGeneration++;
    await writes;
    if (draft.value && saved.value !== 'saved') {
      try {
        const kept = await drafts.rescue(snapshotOf(draft.value));
        conflict.value = false;
        saved.value = 'saved';
        savedAt.value = kept.saved_at;
        storeNote.value = kept.note;
        rememberOpen(project, { where: 'browser', name: draft.value.name });
      } catch (e) { error.value = e instanceof Error ? e.message : String(e); }
    } else {
      drafts.close();
      clearDisplays();
      draft.value = undefined;
      saved.value = '';
      base.value = undefined;
      conflict.value = false;
      storeNote.value = '';
    }
  }
  await book.refresh();
});

// ---- Leaving the page ----
// A saved draft stays saved (on the account or in this browser); only an unsaved one needs a warning.
const unsaved = () => !!draft.value && saved.value !== 'saved' && !leaving;
function warn(e: BeforeUnloadEvent) {
  if (unsaved()) {
    e.preventDefault();
    e.returnValue = true;
  }
}
onBeforeRouteUpdate(() => !working.value);
onBeforeRouteLeave(() => !working.value && (!unsaved() || confirm('Leave and lose this unsaved draft? Download it first if you need a copy.')));

onMounted(async () => {
  window.addEventListener('beforeunload', warn);
  window.addEventListener('focus', checkOtherTab);
  // Reopens the draft this tab had open (reload, GitHub sign-in), else the only one.
  await book.ready();
  if (book.state.browserError && !book.state.user) error.value = 'Browser storage unavailable. Download a copy before closing.';
  const reopen = draftToReopen(book.state.listed, rememberedOpen(project));
  const opened = !!reopen && !draft.value && await openStored(reopen);
  restoredDraftChecked.value = true;
  if (opened) await checkBase().catch(() => {});
});
onBeforeUnmount(() => {
  loadTicket++;
  window.removeEventListener('focus', checkOtherTab);
  window.removeEventListener('beforeunload', warn);
  clearTimeout(saveTimer);
  clearTimeout(prepareTimer);
  if (draft.value && saved.value !== 'saved') void persist();
  engine.dispose();
});
// Leaving the library for a draft, a pull request or the practice result: a background open is no
// longer what comes next.
watch(() => !!draft.value || !!route.query.pr || !!exercise.value || !!published.value, away => {
  if (away) {
    clearTimeout(prepareTimer);
    engine.stopBackground();
  }
});
watch(() => route.query.pr, load, { immediate: true });
</script>

<template>
  <section class="cad">
    <CadStatusLine :project="project" :login="auth?.login ?? null" :busy="busy" :loading="busy && !transfer"
      :items="statusItems" @disconnect="connect" @refresh="load" />
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <CadPracticeResult v-if="exercise" :key="exerciseVersion" :exercise="exercise" :draft-only="draftOnly"
      @finish="finishPractice" @again="practiceAgain(exercise.after)" />

    <article v-else-if="published" class="box">
      <h2>Pull request opened</h2>
      <p>#{{ published.number }} · {{ published.title }}. Checks, reviews and discussion are on its review page.</p>
      <p v-if="published.picture_count">Its description shows {{ published.picture_count }} pictures of the change.</p>
      <p v-if="published.first_pr">{{ published.mode === 'managed' ? 'A maintainer starts the checks on this PR.' : 'A maintainer starts the checks on your first PR.' }}</p>
      <div class="row actions">
        <RouterLink :to="url(published.number)">Review #{{ published.number }} in 3D</RouterLink>
        <a :href="published.url" target="_blank" rel="noopener">Open on GitHub ↗</a>
      </div>
    </article>

    <template v-else-if="route.query.pr">
      <p v-if="draft" class="banner">Your draft <strong>{{ draft.name }}</strong> is
        {{ saved !== 'saved' ? 'open in this tab' : where === 'account' ? 'saved to your account' : 'saved in this browser' }}.
        <RouterLink :to="url()">Resume draft →</RouterLink></p>
      <CadReviewPanel v-if="review && review.number === Number(route.query.pr)" :review="review" :project="project"
        :caribou="caribou" :path="review.path || path(review.name)" :compare="compare" :inspected="inspected === review.head_sha"
        :login="auth?.pilot ? null : auth?.login ?? null" :configured="!!auth?.configured && !auth.pilot" :pilot="!!auth?.pilot"
        :images="!!auth?.images && !auth.pilot"
        @before="review.before && (frame = { name: review.name, text: review.before, mode: 'preview' })"
        @compare="compare = true" @view="frame = { name: review.name, text: review.after, mode: 'preview' }"
        @inspected="inspected = review.head_sha" @connect="connect" @reload="load" />
    </template>

    <div v-else-if="draft" class="stack">
      <DraftList v-if="restoredDraftChecked" compact v-bind="draftListProps" @open="openListed" @discard="discardListed"
        @move="moveDrafts" @keep="keepClash" @retry="retryAccount" @sign-in="requireSignIn" />
      <CadDraftPanel ref="draftPanel" :draft="draft" :label="sectionLabels[draft.name] || draft.name" :where="where"
        :saved="saved" :saved-at="savedAt" :restored="restored" :conflict="conflict" :store-note="storeNote"
        :busy="busy" :transfer="transfer" :desktop-hint="desktopHint" :desktop-error="desktopError"
        :location="draft.repo + ' · ' + (candidate ? 'review' : 'main') + ' @ ' + short(draft.base_sha) + ' · ' + path(draft.name)"
        :base="base" :draft-only="draftOnly" :auth="auth" :notice="notice" :description-length="description.length"
        :publishable="publishable" :caribou="caribou" :editing-here="editingHere"
        @update="Object.assign(draft, $event)" @rebase="rebase" @reopen="reopenSaved" @keep-editing="keepEditing"
        @intent="warmEditor" @download-sc="download(draft.name)" @download-json="downloadJson(draft.document, draft.name)"
        @publish="publish" @connect="connect" @close="closeDraft" @discard="discard">
        <template #pictures>
          <DraftPictures v-if="draft.before && !(caribou && isDetail(draft.name))" :key="draftVersion" :before="draft.before"
            :after="draft.document" :origin="editorOrigin" @ready="draftPictures = $event" />
        </template>
      </CadDraftPanel>
      <div v-if="draft.before && caribou && isDetail(draft.name)" class="row actions">
        <button :disabled="busy" @click="frame = { name: draft.name, text: draft.before, mode: 'preview' }">Before in SolidCraft</button>
        <button :disabled="busy" @click="frame = { name: draft.name, text: draft.document, mode: 'preview' }">After in SolidCraft</button>
      </div>
      <DesignCompare v-else-if="draft.before" defer :key="draftVersion" :before="draft.before" :after="draft.document" />
      <GitChangeSummary :before="draft.before" :after="draft.document" />
      <PublishChoice v-if="auth?.dual && !draftOnly" :project="project" :login="auth.login" :name="draft.name" :file="path(draft.name)"
        :document="draft.document" :existing="draft.before !== null" :base="draft.base_sha" :title="draft.title" :description="description"
        :busy="busy" :allowed="publishable" :pictures="draftPictures" @connect="connect" @working="working = $event" @published="publishedDraft" />
      <article v-else-if="!caribou && auth?.personalFork && auth.login" class="box">
        <ForkSteps :project="project" :login="auth.login" :name="draft.name" :document="draft.document"
          :existing="draft.before !== null" :base="draft.base_sha" :title="draft.title" :description="description"
          :busy="busy" :allowed="publishable" @working="working = $event" @published="publishedDraft" />
      </article>
    </div>

    <!-- The catalogue and local/account storage race on reload. Don't launch
         main's renderer (or ten reads) until a restored draft has first refusal. -->
    <p v-else-if="caribou && index && !restoredDraftChecked" class="box" role="status">Checking for saved drafts…</p>
    <template v-else-if="index">
      <AssemblyView v-if="caribou && publishedSections.length" class="overview"
        :key="index.base_sha + ':' + publishedSections.join(',')" :names="publishedSections" :sha="index.base_sha"
        :candidate="candidate" :origin="editorOrigin" :read="readSection" :disabled="busy || !restoredDraftChecked"
        :editable="editingHere" @open="openAssembly" @edit="edit($event, false)" @download="download"
        @selected="selected" @intent="warmEditor" />
      <p v-else-if="caribou" class="box empty">No public Caribou sections are available yet.</p>
      <CadNextStep v-if="caribou && publishedSections.length" :editing-here="editingHere" :selection="selection"
        :labels="sectionLabels" :practised="practised" :ready="restoredDraftChecked && !busy" :engine="engine"
        @practice="practice" @intent="warmPractice" />
      <DraftList v-if="restoredDraftChecked" v-bind="draftListProps" @open="openListed" @discard="discardListed"
        @move="moveDrafts" @keep="keepClash" @retry="retryAccount" @sign-in="requireSignIn" />
      <CadDesignList v-if="!caribou" :project="project" :index="index" :taken="book.state.listed.map(d => d.name)"
        :busy="busy" :ready="restoredDraftChecked" @view="edit($event, true)" @edit="edit($event, false)"
        @create="create" @upload="upload" />
      <CadMoreWays :project="project" :pulls="index.pulls" :desktop="caribou" :busy="busy || !restoredDraftChecked"
        :transfer="transfer" :desktop-hint="desktopHint" :desktop-error="desktopError" @import="bringBack" />
      <CadAboutModel v-if="caribou" :sha="index.base_sha" :candidate="candidate"
        :published="publishedSections.map(key => sectionLabels[key])" />
    </template>

    <EditorDock :engine="engine" :open="!!editor" @cancel="editorView?.close()">
      <Editor v-if="editor" ref="editorView" :key="frame?.solo ? 'solo' : 'standard'" :engine="engine" v-bind="editor" :assembly="context"
        stage-only :desktop-base="caribou ? frame?.base || review?.head_sha : undefined" :can-copy="canCopy" :save="stage"
        @solo="frame && (frame.solo = true)" @copy="keepPreview" @baseline="sampleBase = $event"
        @inspected="review && frame?.text === review.after && (inspected = review.head_sha)" @close="frame = undefined" />
    </EditorDock>
  </section>
</template>

<style scoped src="./cad.css"></style>
<style scoped>
.overview { margin-bottom: 14px; }
.stack { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
.banner { padding: 10px 14px; border-radius: 10px; background: var(--surface-hover); margin: 0 0 12px; }
.empty { padding: 18px; }
</style>
