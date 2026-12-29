<script setup lang="ts">
// One editing session in the SolidCraft dialog: the header with what is happening and how long it
// usually takes, the parameters, linked-part choices, linked sketches and Review draft. The editor
// itself (iframe, bridge connection) belongs to the page's EditorEngine and stays running after this
// closes; this session only takes it over (EditorDock places this content around the editor).
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { downloadDesktop, importDesktop, nativeFile } from './DesktopTransfer';
import { openNative } from './modelCaches';
import { aircraftMegabytes, airframeCache, isDetail, isFullRelease, sections, type AssemblyContext, type AssemblyViewSource, type Section } from './assembly';
import { inRelease, rememberShown, sessionShown } from './aircraftView';
import AircraftSections from './AircraftSections.vue';
import { hasDisplay, rememberDisplay } from './CompareLoader';
import { downloadJson, parseDesign } from './repository';
import LinkedScope from './LinkedScope.vue';
import SketchLinks from './SketchLinks.vue';
import { takeScope } from './linkedChoice';
import { sessionKey, type EditorEngine, type Lease, type OpenSpec } from './editorEngine';
import { sectionSession } from './editorSessions';
import { megabytes, typicalSeconds, waitText } from './waits';

const props = defineProps<{
  engine: EditorEngine;
  stageOnly?: boolean;
  assembly?: AssemblyContext;
  viewer?: AssemblyViewSource;
  canCopy?: boolean;
  desktopBase?: string;
  practice?: boolean;
  pair?: { before: string; after: string };
  name: string;
  text: string;
  mode: 'preview' | 'edit' | 'create';
  sample?: boolean;
  save: (text: string, message: string) => Promise<void>;
}>();
const emit = defineEmits<{ solo: []; copy: []; close: []; baseline: [text: string]; inspected: [] }>();

const origin = props.engine.origin;
const detail = !props.viewer && isDetail(props.name) && props.text.includes('"records_blob"');
const native = computed(()=>detail || isFullRelease(airframe.value));
const fileInput=ref<HTMLInputElement>();
const label = sections.find(s => s.key === props.assembly?.name)?.label;
// The complete aircraft: the sections shown, as last chosen in this tab (aircraftView.ts).
const shown = ref<Section[]>(sessionShown());
const aircraft = computed(() => !!props.viewer && isFullRelease(airframe.value));
// An older bridge can't change what shows: the aircraft opens as chosen, without the toggles.
const sectionsShown = computed(() => aircraft.value && ready.value && !outside.value && props.engine.supports('sections'));
// Edit all, or Make this one independent, as picked in the assembly view (LinkedScope.vue).
const choice = props.practice || props.viewer ? undefined : takeScope(props.assembly?.name ?? props.name, props.assembly?.sha);
const linked = ref<InstanceType<typeof LinkedScope>>();
const sketchLinks = ref<InstanceType<typeof SketchLinks>>();

const status = ref('');
const error = ref('');
const message = ref('');
const syncing = ref(false);
const ready = ref(false);
const busy = ref(false);
const dirty = ref(false);
const internal = ref(false);
const airframe = ref('');
// Inside SolidCraft, someone opened the assembly tab or another design (not the section draft).
const outside = ref<'' | 'assembly' | 'other'>('');
let lease: Lease | undefined;
let revision = -1;
let pollTimer = 0;
let disposed = false;
let viewerItems: { key: string; text: string }[] = [];

// ---- Progress: what is happening, about how long it usually takes, how long so far ----

interface Stage { kind: 'starting' | 'opening' | 'finishing' | 'checking'; since: number }
const stage = ref<Stage | null>(null);
const clock = ref(Date.now());
let clockTimer = 0;
watchEffect(() => {
  window.clearInterval(clockTimer);
  if (stage.value) clockTimer = window.setInterval(() => { clock.value = Date.now(); }, 1000);
});

const opening = computed(() => {
  if (native.value) return {text:detail?'Opening section in SolidCraft':'Opening the full aircraft · '+aircraftMegabytes(airframe.value)+' MB',usual:undefined};
  if (props.viewer) return airframe.value
    ? { text: 'Opening the airframe in SolidCraft', usual: typicalSeconds.airframe }
    : { text: 'Linking the published sections in SolidCraft', usual: undefined };
  if (props.assembly) return { text: 'Opening ' + label + ' in SolidCraft', usual: typicalSeconds.sections[props.assembly.name] };
  if (props.practice || props.sample) return { text: 'Opening the practice plate', usual: typicalSeconds.practice };
  return { text: 'Opening ' + documentTitle(props.text) + ' in SolidCraft', usual: undefined };
});
const starting = computed(() => {
  const { loaded, total, loadedBefore } = props.engine.state;
  if (total > 0 && loaded < total) return { text: 'Downloading SolidCraft · ' + megabytes(loaded) + ' of ' + megabytes(total), usual: undefined };
  return { text: 'Starting SolidCraft', usual: loadedBefore || total > 0 ? typicalSeconds.start : undefined };
});
const stageText = computed(() => {
  const now = stage.value;
  if (!now) return null;
  if (now.kind === 'checking') return { text: 'Checking the assembly revision', usual: undefined };
  if (now.kind === 'finishing') return { text: 'Finishing the previous design in SolidCraft', usual: undefined };
  return now.kind === 'starting' ? starting.value : opening.value;
});
// The status (read by screen readers when it changes) and the timing beside it (not read out).
const shownStatus = computed(() => stageText.value?.text ?? status.value);
const timing = computed(() => {
  const now = stage.value, text = stageText.value;
  return now && text ? waitText((clock.value - now.since) / 1000, text.usual) : '';
});

// ---- Opening the session ----

function documentTitle(text: string) {
  try {
    const title = JSON.parse(text)?.name;
    if (typeof title === 'string' && title.trim() && title.length <= 160 && !/[\u0000-\u001F]/.test(title)) return title;
  } catch { /* The editor reports malformed files. */ }
  return props.name;
}

// Caribou sections start by importing a hashed STEP file, and SolidCraft marks that first timeline
// step with a tolerance warning from the original export.
function importsStep(text: string) {
  try {
    const first = JSON.parse(text)?.features?.[0];
    return first?.type === 'import' && /^blobs\/[0-9a-f]{64}\.step$/.test(first.step_blob);
  } catch { return false; }
}
const stepNote = ref(!props.practice && importsStep(props.text));

// What this session opens in the editor, and how (editorEngine.ts).
async function sessionSpec(): Promise<OpenSpec> {
  if (props.viewer && isFullRelease(airframe.value)) return {
    key:'aircraft:'+props.viewer.sha,reusable:false,
    open:async request=>request('native',{section:'aircraft',file:await nativeFile(undefined,shown.value,airframe.value),shown:[...shown.value]}),
  };
  if (detail && !props.assembly) return {
    key:await sessionKey('import',props.name,'',props.text),reusable:false,
    open:async request=>openNative(request,props.name,props.text,()=>nativeFile({name:props.name,text:props.text})),
  };
  if (props.viewer) {
    return {
      key: 'viewer:' + props.viewer.sha + ':' + props.viewer.names.join(','),
      start: airframe.value ? `airframe:${airframe.value}` : undefined,
      reusable: false,
      open: async request => {
        const opened = await request('viewAssembly', { items: viewerItems });
        return { internal: opened?.internal === true };
      },
    };
  }
  if (props.assembly) return sectionSession(props.assembly, props.text);
  if (!props.text && (props.practice || props.sample)) return { key: await sessionKey('sample', '', '', ''), start: 'sample', reusable: true };
  if (!props.text) return { key: 'blank:' + props.name, reusable: false, open: async () => {} };
  return {
    key: await sessionKey('import', props.name, '', props.text),
    reusable: true,
    open: async request => {
      const opened = await request('import', { text: props.text, name: documentTitle(props.text) });
      return { errors: opened?.errors || 0 };
    },
  };
}

async function begin() {
  error.value = '';
  ready.value = false;
  try {
    if (props.viewer && !viewerItems.length) {
      stage.value = { kind: 'checking', since: Date.now() };
      const { read, sha, names } = props.viewer;
      viewerItems = await Promise.all(names.map(async key => ({ key, text: await read(key, sha) })));
      stepNote.value = viewerItems.some(item => importsStep(item.text));
      airframe.value = await airframeCache(viewerItems);
      if(viewerItems.some(item=>isDetail(item.key)) && !isFullRelease(airframe.value))
        throw Error('The complete release differs from this revision. Open the current sections individually.');
      // A choice made on another release may name a section this one doesn't have.
      if (isFullRelease(airframe.value)) shown.value = inRelease(shown.value, airframe.value);
      if (disposed) return;
    }
    const spec = await sessionSpec();
    if (disposed) return;
    stage.value = { kind: props.engine.state.phase === 'ready' ? 'opening' : 'starting', since: Date.now() };
    lease = props.engine.claim(spec, (kind, since) => { stage.value = { kind, since }; });
    await lease.ready;
    if (disposed) return;
    const opened = lease.opened;
    if (opened.errors) error.value = 'Model opened with ' + opened.errors + ' feature errors. Check the timeline.';
    if (props.viewer) internal.value = opened.internal === true;
    stage.value = null;
    status.value = 'Rebuilding the model…';
    const first = await request('revision');
    if (props.viewer && first.location !== 'assembly') throw Error('The assembly is not active.');
    if (props.assembly && first.location !== 'section') throw Error('The working section is not active.');
    revision = first.revision;
    if (!error.value) await capture(props.text, first);
    await refresh();
    if (props.practice && !props.text) {
      const baseline = (await request('export')).text;
      const plate = JSON.parse(baseline);
      if (!plate.features?.length || !plate.params?.some((p: { name: string; expr: string }) => p.name === 'width' && /^80(?:\.0+)?\s*mm$/i.test(p.expr)))
        throw Error('The practice plate did not finish loading. Close and try again.');
      emit('baseline', baseline);
    }
    ready.value = true;
    if (props.mode === 'preview' && !props.viewer && !error.value) emit('inspected');
    void check();
  } catch (e) {
    if (disposed) return;
    stage.value = null;
    status.value = props.assembly || props.viewer ? 'Assembly unavailable' : 'Could not open this revision';
    error.value = (props.assembly || props.viewer) && String(e).includes('Unknown CAD operation')
      ? 'This editor does not support this assembly view yet.' : String(e);
  }
}

// The cached airframe didn't open: link the published sections live instead.
function fallback() {
  if (!airframe.value || ready.value) return;
  lease?.release();
  airframe.value = '';
  void begin();
}

function request(method: string, args: unknown = {}, onLoading?: (text: string) => void): Promise<any> {
  return lease ? lease.request(method, args, onLoading) : Promise.reject(Error('Editor not connected.'));
}

// ---- While editing ----

interface Parameter { name: string; expression: string; model: boolean }
const params = ref<Parameter[]>([]);

function active(info: { location?: 'assembly' | 'other' | 'section' }) {
  if (props.viewer) {
    outside.value = info.location === 'assembly' ? '' : 'other';
    if (outside.value) status.value = 'Different document';
    return !outside.value;
  }
  outside.value = info.location === 'assembly' || info.location === 'other' ? info.location : '';
  if (outside.value) {
    status.value = outside.value === 'assembly' ? 'Assembly · reference only' : 'Different document';
    if (error.value.includes('No finished changes yet.')) error.value = '';
  }
  return !outside.value;
}

async function resume() {
  if (busy.value || outside.value !== 'assembly') return;
  busy.value = true;
  error.value = '';
  try {
    const info = await request('resume');
    if (!active(info)) throw Error('Finish the current edit first.');
    revision = info.revision;
    dirty.value = !!info.changed;
    await refresh();
  } catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}

async function refresh() {
  const inspection = await request('inspect');
  params.value = inspection.params.filter((p: Parameter) => !p.model);
  const bodies = inspection.bodies.length, features = inspection.timeline.length;
  status.value = bodies + (bodies === 1 ? ' body · ' : ' bodies · ') + features + (features === 1 ? ' feature' : ' features');
}

// SolidCraft's browser build stops at 4 GB and never gives memory back while it runs (an older
// bridge doesn't say how much it holds). Past this, say so before it stops.
const memory = ref(0);
const memoryLimit = 4 * 2 ** 30, memoryWarning = 3.25 * 2 ** 30;
const memoryText = computed(() => (memory.value / 2 ** 30).toFixed(1));

// Follow edits made in SolidCraft itself.
async function check() {
  if (disposed) return;
  try {
    if (!busy.value && ready.value) {
      const info = await request('revision');
      if (Number.isSafeInteger(info.memory)) memory.value = Math.min(info.memory, memoryLimit);
      syncing.value = false;
      if (!busy.value && active(info) && info.revision !== revision) {
        dirty.value = true;
        if (error.value.includes('No finished changes yet.')) error.value = '';
        await refresh();
        revision = info.revision;
      }
    }
  } catch { syncing.value = true; }
  if (!disposed) pollTimer = window.setTimeout(check, 1250);
}

// Show or hide sections of the complete aircraft. Not an edit: the revision it leaves is the
// baseline, so the next check doesn't read every body of the aircraft again or call it unsaved work.
async function showSections(next: Section[]) {
  if (busy.value || !ready.value || outside.value) return;
  busy.value = true;
  error.value = '';
  try {
    const changed = await request('sections', { shown: [...next] });
    shown.value = next;
    rememberShown(next);
    revision = changed.revision;
  } catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}

const side = ref(props.text === props.pair?.before ? 'before' : 'after');
async function compare(nextSide: 'before' | 'after') {
  if (busy.value || !props.pair || !ready.value) return;
  busy.value = true;
  error.value = '';
  try {
    const opened = await request('import', { text: props.pair[nextSide], name: documentTitle(props.pair[nextSide]) });
    side.value = nextSide;
    if (opened.errors) error.value = 'Revision opened with ' + opened.errors + ' feature errors.';
    revision = opened.revision;
    await refresh();
  } catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}

// The model is already built here. Sample it once instead of asking two new SolidCraft instances
// to rebuild after saving. A cache miss must not lose a draft.
async function capture(text: string, at: { revision: number; document_id: string }) {
  if(native.value)return;
  if (!props.stageOnly || !text.includes('"step_blob"') || hasDisplay(origin, text)) return;
  const previous = status.value;
  status.value = 'Preparing 3D preview…';
  try {
    const model = await request('display', { revision: at.revision, document_id: at.document_id });
    if (!disposed) rememberDisplay(origin, text, model);
  } catch { /* Optional display data. CompareView can read it on demand. */ }
  finally { status.value = previous; }
}

async function apply(parameter: Parameter, input: HTMLInputElement) {
  if (parameter.expression === input.value || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await request('set', { name: parameter.name, expression: input.value });
    dirty.value = true;
    await refresh();
  } catch (e) {
    error.value = String(e);
    input.value = parameter.expression;
  } finally { busy.value = false; }
}

async function backup() {
  busy.value = true;
  error.value = '';
  try {
    if (props.viewer) {
      await request('downloadAssembly');
      return;
    }
    const doc = await request('export');
    if (props.desktopBase) {
      try { await downloadDesktop(props.name, doc.text, props.desktopBase); }
      catch {
        downloadJson(doc.text, 'working-copy');
        error.value = 'Could not package the .sc file. Downloaded the editable JSON instead. Keep it with the original geometry.';
      }
    } else downloadJson(doc.text, 'working-copy');
  } catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}

// Large imports exceed SolidCraft's text channel. Read the native .sc (under
// any name, zipped or not) locally with exactly the checks of a desktop contribution.
async function reviewFile(){
  const input=fileInput.value, file=input?.files?.[0];
  if(!input||!file||busy.value||!ready.value||outside.value)return;
  input.value='';
  busy.value=true;error.value='';
  try{
    const result=await importDesktop(file,async name=>{
      if(name!==props.name)throw Error('Choose the downloaded file for this section.');
      return props.text;
    });
    if(disposed)return;
    parseDesign(result.document);
    // We can verify the selected file against the original section, but not
    // against unsaved changes made since the user downloaded that file.
    if(!confirm('Review '+file.name+' and close SolidCraft? Only edits in that file will be saved. Cancel to download a newer copy.'))return;
    await props.save(result.document,message.value.trim());
    dirty.value=false;
    emit('close');
  }catch(e){error.value=String(e);}
  finally{busy.value=false;}
}

async function save() {
  if (!ready.value || busy.value || outside.value || props.mode === 'preview') return;
  if(detail){fileInput.value?.click();return;}
  busy.value = true;
  error.value = '';
  try {
    const doc = await request('export');
    parseDesign(doc.text);
    const unchanged = props.assembly ? doc.changed !== true :
      props.mode === 'edit' && !doc.dirty && !dirty.value && doc.revision === revision;
    if (unchanged || (props.desktopBase && doc.text === props.text))
      throw Error('No finished changes yet. Finish your sketch or feature first.');
    if (doc.errors) throw Error('Resolve the feature errors before reviewing this design.');
    // A Caribou section (hashed STEP import) goes to Arrow's checker, which refuses linked sketches.
    if (sketchLinks.value && importsStep(doc.text) && !sketchLinks.value.confirm(doc.text)) return;
    if (linked.value && !linked.value.confirm(doc.text)) return;
    await capture(doc.text, doc);
    await props.save(doc.text, message.value.trim());
    dirty.value = false;
    await request('saved', { revision: doc.revision }).catch(() => {});
    // SolidCraft now holds exactly the saved draft: Keep editing can take it over.
    const savedKey = props.assembly
      ? await sessionKey('assembly', props.assembly.name, props.assembly.sha, doc.text)
      : await sessionKey('import', props.name, '', doc.text);
    lease?.saved(savedKey, { document_id: doc.document_id, revision: doc.revision, location: props.assembly ? 'section' : undefined });
    emit('close');
  } catch (e) { error.value = String(e) + ' Your work is still here. Download a copy before leaving.'; }
  finally { busy.value = false; }
}

// ---- Leaving ----

const editable = computed(() => props.mode !== 'preview');
// Internal airframes can be modified from the first click. A close can race the revision poll, so
// protect them even before the next check.
const protect = () => ready.value && (internal.value || editable.value || !!props.canCopy || dirty.value);
const leave = () => !busy.value && (!protect() || confirm('Close without saving? Edits in this window will be lost. Cancel to keep working.'));
function close() {
  if (leave()) emit('close');
}
function warn(e: BeforeUnloadEvent) {
  if (protect()) {
    e.preventDefault();
    e.returnValue = true;
  }
}
defineExpose({ close });
onBeforeRouteLeave(leave);
onBeforeRouteUpdate(leave);

// SolidCraft takes input only while this session is ready and not busy.
watchEffect(() => { props.engine.state.frameInert = disposed || busy.value || !ready.value; });

onMounted(() => {
  window.addEventListener('beforeunload', warn);
  void begin();
});
onBeforeUnmount(() => {
  disposed = true;
  window.clearTimeout(pollTimer);
  window.clearInterval(clockTimer);
  window.removeEventListener('beforeunload', warn);
  lease?.release();
});
</script>

<template>
  <div class="editor-session">
    <header>
      <strong>{{ label || name }}</strong>
      <span class="muted"><span role="status">{{ shownStatus }}</span><span v-if="timing" aria-hidden="true">{{ timing }}</span></span>
      <div v-if="pair" class="switch">
        <button :disabled="busy || !ready" :aria-pressed="side === 'before'" @click="compare('before')">Before</button>
        <button :disabled="busy || !ready" :aria-pressed="side === 'after'" @click="compare('after')">After</button>
      </div>
      <small v-if="native">File → Download design keeps your edits</small>
      <small v-else-if="internal">{{ dirty ? 'Unsaved edits · download before closing' : 'Editable airframe · download to keep edits' }}</small>
      <small v-else-if="viewer && ready">Linked view · use Edit a copy to change a section</small>
      <small v-else-if="!viewer && !editable">{{ canCopy ? (dirty ? 'Edits detected · keep them in a copy' : 'Viewing · edit a copy to save changes') : 'Preview · changes are temporary' }}</small>
      <small v-else-if="ready && !outside">{{ dirty ? 'Uncommitted changes' : 'Manual save' }}</small>
      <button v-if="!editable && canCopy" class="primary" :disabled="!ready || busy" @click="emit('copy')">{{ dirty ? 'Keep my edits' : 'Edit a copy' }}</button>
      <button v-if="outside === 'assembly'" class="primary" :disabled="busy" @click="resume">Return to {{ label }}</button>
      <button v-if="viewer && ready && !native" :disabled="busy || !!outside" @click="backup">{{ internal ? 'Download airframe .sc' : 'Download assembly JSON' }}</button>
      <button v-else-if="!native && !viewer && (editable || stageOnly)" :disabled="!ready || busy || !!outside" @click="backup">{{ desktopBase ? 'Download .sc' : 'Download JSON' }}</button>
      <button :disabled="busy" @click="close">Close</button>
    </header>
    <small v-if="syncing && !error" class="syncing" role="status">SolidCraft is still working. Finish your sketch and wait for the model to rebuild.</small>
    <p v-if="memory >= memoryWarning" class="memory" role="alert">
      SolidCraft is using {{ memoryText }} of the 4 GB a browser gives it, and it stops at 4 GB.
      {{ aircraft ? 'Hide sections you don’t need, or close and open the aircraft again before showing more.' : 'Keep your work (Review draft or a download), then close and reopen the editor.' }}
    </p>
    <p v-if="error" class="error" role="alert">{{ error }}
      <button v-if="!native && airframe && !ready" @click="fallback">Open section view</button>
      <button v-if="!native && assembly && !ready" @click="emit('solo')">Open section only</button>
    </p>
    <div v-if="viewer && outside" class="note" role="status">Return to the assembly to download it.</div>
    <div v-else-if="outside" class="note" role="status">
      {{ outside === 'assembly' ? 'Return to ' + label + ' to review your changes.' : 'Finish the other edit and return to the assembly.' }}
      SolidCraft’s Finish Edit does not save an Arrow draft.
    </div>
    <div v-else-if="native" class="note quiet">
      <template v-if="viewer">{{ sectionsShown ? 'For a draft or PR, open one section.' : 'Keep dense electronics and fasteners hidden while editing. For a draft or PR, open one section.' }}</template>
      <template v-else-if="editable">Use File → Download design, then choose the saved section below to review your edit.</template>
      <template v-else>Inspect this revision. Edits here will not change the draft or pull request.</template>
      <span v-if="viewer || name!=='harness'"> ⚠ Some imported parts need repair before direct modeling. Check the timeline.</span>
    </div>
    <AircraftSections v-if="sectionsShown" :shown="shown" :disabled="busy" :release="airframe" @change="showSections" />
    <input v-if="detail" ref="fileInput" hidden type="file" @change="reviewFile" />
    <div v-if="!native && !outside && stepNote" class="note quiet">The ⚠ on the first timeline step is SolidCraft noting tolerances in the original STEP export. It doesn't change the model.</div>
    <LinkedScope v-if="editable && !practice && !viewer && !detail" ref="linked" :choice="choice" :text="text" :active="ready && !outside"
      :busy="busy" :origin="origin" :request="request" @busy="busy = $event" @proceed="save" />
    <SketchLinks v-if="editable && !practice && !viewer && !detail" ref="sketchLinks" :active="ready && !outside" :busy="busy"
      :can-convert="() => engine.supports('unlinkSketches')" :request="request" @busy="busy = $event" @proceed="save" />
    <div v-if="practice" class="note">
      <b>Practice · 1 of 2</b> Set <strong>width</strong> to <strong>96 mm</strong>, press Enter and choose <strong>Review draft</strong>. The starting width is 80 mm.
    </div>
    <div v-if="editable && ready && !outside && params.length" class="parameters">
      <label v-for="parameter in params.slice(0, 8)" :key="parameter.name">{{ parameter.name }}
        <input :value="parameter.expression" :disabled="busy" @keydown.enter="($event.target as HTMLInputElement).blur()"
          @change="apply(parameter, $event.target as HTMLInputElement)" />
      </label>
      <span class="muted">Enter to apply</span>
    </div>
    <form v-if="editable" @submit.prevent="save">
      <span v-if="assembly">Draft: {{ label }} only.</span>
      <span v-else-if="canCopy && mode === 'edit'">Finish the sketch, then save a private draft.</span>
      <input v-if="mode === 'edit'" v-model="message" maxlength="160" aria-label="Commit message" placeholder="Describe your change" required />
      <span v-else-if="stageOnly">Local draft · nothing is sent to GitHub yet.</span>
      <span v-else>New public design · only publish files you can share.</span>
      <button class="primary" :disabled="busy || !ready || !!outside || (mode === 'edit' && !message.trim())">
        {{ detail ? 'Review downloaded .sc' : stageOnly ? 'Review draft' : mode === 'edit' ? 'Commit to branch' : 'Publish design' }}
      </button>
    </form>
  </div>
</template>

<style scoped>
/* Laid out by EditorDock's dialog: this session's parts around the editor, the form below it. */
.editor-session { display: contents; }
header, form, .parameters, label { display: flex; align-items: center; gap: 12px; }
header, form, .parameters { padding: 10px 16px; flex-wrap: wrap; }
form { order: 3; }
.switch { display: flex; gap: 4px; }
.switch button[aria-pressed=true] { background: #4055bd; color: white; }
header > button:first-of-type, form button { margin-left: auto; }
header strong { max-width: 45vw; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.muted { color: var(--fg-2); }
small { color: var(--accent-text); font-size: 12px; }
.syncing { padding: 0 16px; }
.memory { margin: 0; padding: 7px 16px; color: var(--red-11, #df6c54); background: var(--surface-header); font-size: 12px; }
.note { padding: 9px 14px; color: var(--fg); background: var(--indigo-a3); font-size: 13px; line-height: 1.45; }
.note b { margin-right: 10px; color: var(--accent-text); }
.note.quiet { padding-block: 6px; color: var(--fg-2); background: var(--surface-header); font-size: 12px; }
.parameters { background: var(--surface-header); padding-block: 6px; max-height: 21vh; overflow: auto; }
label { gap: 6px; }
input, button { border: 1px solid var(--border); background: var(--surface); font: inherit; color: inherit; padding: 7px 12px; border-radius: 8px; }
input { width: 105px; font-family: var(--font-mono); }
form input { flex: 1; min-width: 160px; font: inherit; }
button { cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
.primary { background: var(--accent); color: var(--accent-fg); font-weight: 600; }
.error { margin: 0; padding: 8px 16px; color: var(--red-11, #df6c54); }
</style>
