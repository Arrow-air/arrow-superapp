<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { downloadDesktop } from './DesktopTransfer';
import { airframeCache, sections, type AssemblyContext, type AssemblyViewSource } from './assembly';
import { hasDisplay, rememberDisplay } from './CompareLoader';
import { downloadJson, parseDesign } from './repository';
import LinkedScope from './LinkedScope.vue';
import { takeScope } from './linkedChoice';

const props = defineProps<{
  stageOnly?: boolean;
  assembly?: AssemblyContext;
  viewer?: AssemblyViewSource;
  canCopy?: boolean;
  desktopBase?: string;
  practice?: boolean;
  pair?: {before:string;after:string};
  name: string; text: string; mode: 'preview' | 'edit' | 'create'; sample?: boolean;
  save: (text: string, message: string) => Promise<void>;
}>();
const emit = defineEmits<{ solo: []; copy: []; close: []; baseline: [text: string]; inspected: [] }>();
const production = location.origin === 'https://app.arrowair.com';
const origin = new URL(import.meta.env.VITE_CAD_ORIGIN || 'https://cad-editor.arrowair.com').origin;
const dialog = ref<HTMLDialogElement>();
const frame = ref<HTMLIFrameElement>();
const status = ref('Starting SolidCraft · large first download');
const error = ref('');
const message = ref('');
const syncing = ref(false);
const outside=ref<''|'assembly'|'other'>('');
const label=sections.find(s=>s.key===props.assembly?.name)?.label;
// Edit all, or Make this one independent, as picked in the assembly view (LinkedScope.vue).
const choice=props.practice||props.viewer ? undefined : takeScope(props.assembly?.name ?? props.name,props.assembly?.sha);
const linked=ref<InstanceType<typeof LinkedScope>>();
// Caribou sections start by importing a hashed STEP file, and SolidCraft marks
// that first timeline step with a tolerance warning from the original export.
function importsStep(text:string) {
  try {
    const first=JSON.parse(text)?.features?.[0];
    return first?.type==='import' && /^blobs\/[0-9a-f]{64}\.step$/.test(first.step_blob);
  } catch { return false; }
}
const stepNote=ref(!props.practice && importsStep(props.text));
function active(info:{location?:'assembly'|'other'|'section'}) {
  if(props.viewer){
    outside.value=info.location==='assembly'?'':'other';
    if(outside.value)status.value='Different document';
    return !outside.value;
  }
  outside.value=info.location==='assembly'||info.location==='other'?info.location:'';
  if(outside.value){
    status.value=outside.value==='assembly'?'Assembly · reference only':'Different document';
    if(error.value.includes('No finished changes yet.'))error.value='';
  }
  return !outside.value;
}
async function resume(){
  if(busy.value||outside.value!=='assembly')return;
  busy.value=true;error.value='';
  try{
    const info=await request('resume');
    if(!active(info))throw Error('Finish the current edit first.');
    revision=info.revision;
    dirty.value=!!info.changed;
    await refresh();
  }catch(e){error.value=String(e);}
  finally{busy.value=false;}
}
const ready = ref(false), busy = ref(false), dirty = ref(false);
const started = ref(false);
const airframe = ref(''), internal = ref(false);
let items:{key:string;text:string}[]=[];
async function startEditor(){
  if(props.viewer){
    const {read,sha,names}=props.viewer;
    status.value='Checking airframe revision…';
    try{
      items=await Promise.all(names.map(async key=>({key,text:await read(key,sha)})));
      stepNote.value=items.some(i=>importsStep(i.text));
      airframe.value=await airframeCache(items);
    }catch(e){
      if(!disposed){status.value='Assembly unavailable';error.value=String(e);}
      return;
    }
  }
  if(!disposed)startFrame();
}
function startFrame(){
  status.value='Starting SolidCraft · large first download';
  started.value=true;
  startup=window.setTimeout(()=>{status.value='Still loading · leave this window open while the download progresses';},60000);
}
function fallback(){
  if(!airframe.value || ready.value)return;
  clearTimeout(startup);
  port?.close();port=undefined;
  airframe.value='';error.value='';
  startFrame();
}
interface Parameter {name: string; expression: string; model: boolean}
const params = ref<Parameter[]>([]);
let port: MessagePort | undefined;
let next = 0, revision = -1, poll = 0, startup = 0, disposed = false;
const pending = new Map<number, {ok: (data: any) => void; fail: (err: Error) => void}>();

function request(method: string, args: unknown = {}): Promise<any> {
  return new Promise((resolve, reject) => {
    if (!port) return reject(Error('Editor not connected.'));
    const id = ++next;
    const wait = window.setTimeout(() => {
      pending.delete(id);
      reject(Error('SolidCraft is still busy. Check the model before trying again.'));
    }, ['assembly','viewAssembly'].includes(method)?360000:['import','resume','export','downloadAssembly'].includes(method)?180000:45000);
    pending.set(id, {
      ok: r => { clearTimeout(wait); resolve(r); },
      fail: e => { clearTimeout(wait); reject(e); },
    });
    port.postMessage({id, method, args});
  });
}
async function refresh() {
  const inspection = await request('inspect');
  params.value = inspection.params.filter((p:Parameter) => !p.model);
  status.value = inspection.bodies.length + (inspection.bodies.length === 1 ? ' body · ' : ' bodies · ') + inspection.timeline.length + (inspection.timeline.length === 1 ? ' feature' : ' features');
}
async function check() {
  if (disposed) return;
  try {
    if (!busy.value && ready.value) {
      const info = await request('revision');
      syncing.value = false;
      if (!busy.value && active(info) && info.revision !== revision) {
        dirty.value = true;
        if(error.value.includes('No finished changes yet.'))error.value='';
        await refresh();
        revision = info.revision;
      }
    }
  } catch { syncing.value = true; }
  if (!disposed) poll = window.setTimeout(check, 1250);
}
const side = ref(props.text === props.pair?.before ? 'before' : 'after');
function documentTitle(text:string) {
  try {
    const title=JSON.parse(text)?.name;
    if(typeof title==='string' && title.trim() && title.length<=160 && !/[\u0000-\u001F]/.test(title))return title;
  } catch { /* The editor will report malformed files. */ }
  return props.name;
}
async function compare(nextSide: 'before'|'after') {
  if (busy.value || !props.pair || !ready.value) return;
  busy.value = true; error.value = '';
  try {
    const r = await request('import',{ text: props.pair[nextSide], name: documentTitle(props.pair[nextSide]) });
    side.value = nextSide;
    if (r.errors) error.value = 'Revision opened with ' + r.errors + ' feature errors.';
    revision = r.revision;
    await refresh();
  } catch(e) { error.value = String(e); }
  finally { busy.value = false; }
}
// The model is already built here. Sample it once instead of asking two new
// SolidCraft instances to rebuild after saving. A cache miss must not lose a draft.
async function capture(text:string, rev:{revision:number;document_id:string}) {
  if(!props.stageOnly || !text.includes('"step_blob"') || hasDisplay(origin,text))return;
  const previous=status.value;
  status.value='Preparing 3D preview…';
  try {
    const model=await request('display',{revision:rev.revision,document_id:rev.document_id});
    if(!disposed)rememberDisplay(origin,text,model);
  } catch { /* Optional display data. CompareView can read it on demand. */ }
  finally { status.value=previous; }
}
async function connect(event: MessageEvent) {
  if (event.origin !== origin || event.source !== frame.value?.contentWindow || port) return;
  if (event.data?.type === 'cad-startup-error') {
    clearTimeout(startup); error.value = String(event.data.error); status.value = 'Not connected'; return;
  }
  if (event.data !== 'arrow.cad.v1' || !event.ports[0]) return;
  clearTimeout(startup);
  port = event.ports[0];
  port.onmessage = ({data}) => {
    const receipt = pending.get(data.id);
    if (!receipt) return;
    if(data.loading){status.value=String(data.loading);return;}
    pending.delete(data.id);
    if (data.error) receipt.fail(Error(data.error));
    else receipt.ok(data.result);
  };
  try {
    error.value = '';
    status.value = 'Rebuilding the model…';
    if(props.viewer){
      status.value='Loading assembly…';
      const opened=await request('viewAssembly',{items});
      internal.value=opened.internal===true;
    }else if(props.assembly){
      const {read,sha,name}=props.assembly;
      const peer=sections.find(s=>s.key!==name)!;
      status.value='Loading '+peer.label+' for reference…';
      const source=await read(peer.key,sha);
      if(disposed)return;
      const r=await request('assembly',{section:name,text:props.text,peer:source});
      if(r.location!=='section')throw Error('The assembly did not open the selected section.');
    }else if (props.text) {
      const r = await request('import', {text:props.text, name:documentTitle(props.text)});
      if (r.errors) error.value = 'Model opened with ' + r.errors + ' feature errors. Check the timeline.';
    }
    const first = await request('revision');
    if(props.viewer && first.location!=='assembly')throw Error('The assembly is not active.');
    if(props.assembly && first.location!=='section')throw Error('The working section is not active.');
    revision = first.revision;
    if(!error.value) await capture(props.text,first);
    await refresh();
    if (props.practice && !props.text) {
      const baseline = (await request('export')).text;
      const sample = JSON.parse(baseline);
      if (!sample.features?.length || !sample.params?.some((p: any) => p.name==='width' && /^80(?:\.0+)?\s*mm$/i.test(p.expr)))
        throw Error('The practice plate did not finish loading. Close and try again.');
      emit('baseline',baseline);
    }
    ready.value = true;
    if(props.mode==='preview' && !props.viewer && !error.value) emit('inspected');
    void check();
  } catch (e) {
    status.value=props.assembly||props.viewer?'Assembly unavailable':'Could not open this revision';
    error.value=(props.assembly||props.viewer) && String(e).includes('Unknown CAD operation')
      ? 'This editor does not support this assembly view yet.' : String(e);
  }
}
async function apply(p: Parameter, input: HTMLInputElement) {
  if (p.expression === input.value || busy.value) return;
  busy.value = true; error.value = '';
  try {
    await request('set', {name:p.name, expression:input.value});
    dirty.value = true;
    await refresh();
  } catch (e) { error.value = String(e); input.value = p.expression; }
  finally { busy.value = false; }
}
async function backup() {
  busy.value = true;
  error.value='';
  try {
    if(props.viewer){await request('downloadAssembly');return;}
    const doc=await request('export');
    if(props.desktopBase) {
      try { await downloadDesktop(props.name,doc.text,props.desktopBase); }
      catch { downloadJson(doc.text,'working-copy');error.value='Could not package the .sc file. Downloaded the editable JSON instead. Keep it with the original geometry.'; }
    } else downloadJson(doc.text,'working-copy');
  }
  catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}
async function save() {
  if (!ready.value || busy.value || outside.value || props.mode === 'preview') return;
  busy.value = true; error.value = '';
  try {
    const doc = await request('export');
    parseDesign(doc.text);
    const unchanged=props.assembly ? doc.changed!==true :
      props.mode==='edit' && !doc.dirty && !dirty.value && doc.revision===revision;
    if (unchanged || (props.desktopBase && doc.text===props.text))
      throw Error('No finished changes yet. Finish your sketch or feature first.');
    if(doc.errors)throw Error('Resolve the feature errors before reviewing this design.');
    if(linked.value && !linked.value.confirm(doc.text))return;
    await capture(doc.text,doc);
    await props.save(doc.text, message.value.trim());
    dirty.value = false;
    await request('saved', { revision: doc.revision }).catch(() => {});
    emit('close');
  } catch (e) { error.value = String(e) + ' Your work is still here. Download a copy before leaving.'; }
  finally { busy.value = false; }
}
const editable = computed(() => props.mode !== 'preview');
// Internal airframes can be modified from the first click. A close can race
// the revision poll, so protect them even before the next check.
const protect = () => ready.value && (internal.value || editable.value || !!props.canCopy || dirty.value);
const leave = () => !busy.value && (!protect() || confirm('Close without saving? Edits in this window will be lost. Cancel to keep working.'));
function close() { if (leave()) emit('close'); }
function warn(e: BeforeUnloadEvent) {
  if (protect()) { e.preventDefault(); e.returnValue = true; }
}
onBeforeRouteLeave(leave);
onBeforeRouteUpdate(leave);
onMounted(() => {
  window.addEventListener('message', connect);
  window.addEventListener('beforeunload', warn);
  dialog.value?.showModal();
  void startEditor();
});
onBeforeUnmount(() => {
  disposed = true; clearTimeout(startup); clearTimeout(poll);
  window.removeEventListener('message', connect);
  window.removeEventListener('beforeunload', warn);
  port?.close();
  for (const receipt of pending.values()) receipt.fail(Error('Editor closed'));
  pending.clear();
});
</script>

<template>
  <dialog ref="dialog" aria-label="SolidCraft workspace" @cancel.prevent="close">
    <header>
      <strong>{{ label || name }}</strong>
      <span class="muted" role="status">{{ status }}</span>
      <div class="switch" v-if="pair">
        <button :disabled="busy || !ready" :aria-pressed="side==='before'" @click="compare('before')">Before</button>
        <button :disabled="busy || !ready" :aria-pressed="side==='after'" @click="compare('after')">After</button>
      </div>
      <small v-if="internal">{{ dirty ? 'Unsaved edits · download before closing' : 'Editable airframe · download to keep edits' }}</small>
      <small v-else-if="viewer && ready">Linked view · use Edit a copy to change a section</small>
      <small v-else-if="!viewer && !editable">{{ canCopy ? (dirty ? 'Edits detected · keep them in a copy' : 'Viewing · edit a copy to save changes') : 'Preview · changes are temporary' }}</small>
      <small v-else-if="ready && !outside">{{ dirty ? 'Uncommitted changes' : 'Manual save' }}</small>
      <button v-if="!editable && canCopy" class="primary" :disabled="!ready || busy" @click="emit('copy')">{{ dirty ? 'Keep my edits' : 'Edit a copy' }}</button>
      <button v-if="outside==='assembly'" class="primary" :disabled="busy" @click="resume">Return to {{label}}</button>
      <button v-if="viewer && ready" :disabled="busy || !!outside" @click="backup">{{ internal ? 'Download airframe .sc' : 'Download assembly JSON' }}</button>
      <button v-else-if="!viewer && (editable || stageOnly)" :disabled="!ready || busy || !!outside" @click="backup">{{ desktopBase ? 'Download .sc' : 'Download JSON' }}</button>
      <button :disabled="busy" @click="close">Close</button>
    </header>
    <small v-if="syncing && !error" role="status">SolidCraft is still working. Finish your sketch and wait for the model to rebuild.</small>
    <p v-if="error" role="alert">{{ error }}
      <button v-if="airframe && !ready" @click="fallback">Open section view</button>
      <button v-if="assembly && !ready" @click="emit('solo')">Open section only</button>
    </p>
    <div v-if="viewer && outside" class="exercise" role="status">Return to the assembly to download it.</div>
    <div v-else-if="outside" class="exercise" role="status">
      {{outside==='assembly'?'Return to '+label+' to review your changes.':'Finish the other edit and return to the assembly.'}}
      SolidCraft’s Finish Edit does not save an Arrow draft.
    </div>
    <div v-else-if="stepNote" class="exercise quiet">The ⚠ on the first timeline step is SolidCraft noting tolerances in the original STEP export. It doesn't change the model.</div>
    <LinkedScope v-if="editable && !practice && !viewer" ref="linked" :choice="choice" :text="text" :active="ready && !outside"
      :busy="busy" :origin="origin" :request="request" @busy="busy=$event" @proceed="save"/>
    <div v-if="practice" class="exercise">
      <b>Practice · 1 of 2</b> Set <strong>width</strong> to <strong>96 mm</strong>, press Enter and choose <strong>Review draft</strong>. The starting width is 80 mm.
    </div>
    <div v-if="editable && ready && !outside && params.length" class="parameters">
      <label v-for="p in params.slice(0, 8)" :key="p.name">{{ p.name }}
        <input :value="p.expression" :disabled="busy" @keydown.enter="($event.target as HTMLInputElement).blur()"
          @change="apply(p, $event.target as HTMLInputElement)" />
      </label>
      <span class="muted">Enter to apply</span>
    </div>
    <!-- SolidCraft reads 3D mice through the Gamepad API and detects pens through WebHID. -->
    <iframe v-if="started" :key="airframe" ref="frame" title="SolidCraft bridge" :inert="busy || !ready"
      allow="hid; gamepad" referrerpolicy="no-referrer" :src="origin + (production ? '/app-bridge.html' : '/bridge.html') + (airframe ? '?airframe='+airframe : sample ? '?sample' : '')" />
    <form v-if="editable" @submit.prevent="save">
      <span v-if="assembly">Draft: {{label}} only.</span>
      <span v-else-if="canCopy && mode==='edit'">Finish the sketch, then save a private draft.</span>
      <input v-if="mode === 'edit'" v-model="message" maxlength="160" aria-label="Commit message" placeholder="Describe your change" required />
      <span v-else-if="stageOnly">Local draft · nothing is sent to GitHub yet.</span>
      <span v-else>New public design · only publish files you can share.</span>
      <button class="primary" :disabled="busy || !ready || !!outside || (mode === 'edit' && !message.trim())">
        {{ stageOnly ? 'Review draft' : mode === 'edit' ? 'Commit to branch' : 'Publish design' }}
      </button>
    </form>
  </dialog>
</template>
<style scoped>
.exercise{padding:9px 14px;color:var(--fg);background:var(--indigo-a3);font-size:13px;line-height:1.45}.exercise b{margin-right:10px;color:var(--accent-text)}
.exercise.quiet {padding-block:6px;color:var(--fg-2);background:var(--surface-header);font-size:12px}
dialog { position:fixed; inset:0; height:100dvh; width:100vw; margin:0; max-width:none; max-height:none; padding:0; border:none; color:var(--fg); background:var(--surface); }
dialog[open] {display:flex;flex-direction:column}
header,form,.parameters,label {display:flex;align-items:center;gap:12px}
header,form,.parameters {padding:10px 16px;flex-wrap:wrap}
.switch { display:flex;gap:4px }
.switch button[aria-pressed=true] {background:#4055bd;color:white}
header > button:first-of-type,form button {margin-left:auto}
header strong {max-width:45vw;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
small {color:var(--accent-text);font-size:12px}
iframe {flex:1;min-height:0;width:100%;border:0}
.parameters {background:var(--surface-header);padding-block:6px;max-height:21vh;overflow:auto}
label {gap:6px}
input,button {border:1px solid var(--border);background:var(--surface);font:inherit;color:inherit;padding:7px 12px;border-radius:8px}
input {width:105px;font-family:var(--font-mono)}
form input {flex:1;min-width:160px;font:inherit}
button {cursor:pointer}button:disabled{opacity:.5;cursor:default}
.primary {background:var(--accent); color:var(--accent-fg);font-weight:600}
p {margin:0;padding:8px 16px;color:var(--red-11,#df6c54)}
</style>
