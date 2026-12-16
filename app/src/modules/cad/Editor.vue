<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { downloadJson, parseDesign } from './repository';

const props = defineProps<{
  stageOnly?: boolean;
  practice?: boolean;
  pair?: {before:string;after:string};
  name: string; text: string; mode: 'preview' | 'edit' | 'create'; sample?: boolean;
  save: (text: string, message: string) => Promise<void>;
}>();
const emit = defineEmits<{ close: []; baseline: [text: string]; inspected: [] }>();
const production = location.origin === 'https://app.arrowair.com';
const origin = new URL(import.meta.env.VITE_CAD_ORIGIN || 'https://cad-preview-editor.arrowair.com').origin;
const dialog = ref<HTMLDialogElement>();
const frame = ref<HTMLIFrameElement>();
const status = ref('Starting SolidCraft · large first download');
const error = ref('');
const message = ref('');
const ready = ref(false), busy = ref(false), dirty = ref(false);
const started = ref(false);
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
    }, method==='import' ? 180000 : 45000);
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
      if (info.revision !== revision) {
        dirty.value = true;
        await refresh();
        revision = info.revision;
      }
    }
  } catch (e) { error.value = String(e); }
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
    pending.delete(data.id);
    if (data.error) receipt.fail(Error(data.error));
    else receipt.ok(data.result);
  };
  try {
    error.value = '';
    status.value = 'Rebuilding the model…';
    if (props.text) {
      const r = await request('import', {text:props.text, name:documentTitle(props.text)});
      if (r.errors) error.value = 'Model opened with ' + r.errors + ' feature errors. Check the timeline.';
    }
    revision = (await request('revision')).revision;
    await refresh();
    if (props.practice && !props.text) {
      const baseline = (await request('export')).text;
      const sample = JSON.parse(baseline);
      if (!sample.features?.length || !sample.params?.some((p: any) => p.name==='width' && /^80(?:\.0+)?\s*mm$/i.test(p.expr)))
        throw Error('The practice plate did not finish loading. Close and try again.');
      emit('baseline',baseline);
    }
    ready.value = true;
    if(props.mode==='preview' && !error.value) emit('inspected');
    void check();
  } catch (e) { status.value = 'Could not open this revision'; error.value = String(e); }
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
  try { downloadJson((await request('export')).text,'working-copy'); }
  catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}
async function save() {
  if (!ready.value || busy.value || props.mode === 'preview') return;
  busy.value = true; error.value = '';
  try {
    const doc = await request('export');
    parseDesign(doc.text);
    if (props.mode === 'edit' && !doc.dirty && !dirty.value && doc.revision === revision) throw Error('Make a change before committing.');
    await props.save(doc.text, message.value.trim());
    dirty.value = false;
    await request('saved', { revision: doc.revision }).catch(() => {});
    emit('close');
  } catch (e) { error.value = String(e) + ' Your work is still here. Download a copy before leaving.'; }
  finally { busy.value = false; }
}
const editable = props.mode !== 'preview';
const leave = () => !busy.value && (!editable || !ready.value || confirm('Discard uncommitted work and close the editor?'));
function close() { if (leave()) emit('close'); }
function warn(e: BeforeUnloadEvent) {
  if (editable && ready.value) { e.preventDefault(); e.returnValue = true; }
}
onBeforeRouteLeave(leave);
onBeforeRouteUpdate(leave);
onMounted(() => {
  window.addEventListener('message', connect);
  window.addEventListener('beforeunload', warn);
  dialog.value?.showModal();
  started.value = true;
  startup = window.setTimeout(() => { status.value = 'Still loading · leave this window open while the download progresses'; }, 60000);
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
      <strong>{{ name }}</strong>
      <span class="muted">{{ status }}</span>
      <div class="switch" v-if="pair">
        <button :disabled="busy || !ready" :aria-pressed="side==='before'" @click="compare('before')">Before</button>
        <button :disabled="busy || !ready" :aria-pressed="side==='after'" @click="compare('after')">After</button>
      </div>
      <small v-if="!editable">Preview · changes are temporary</small>
      <small v-else>{{ dirty ? 'Uncommitted changes' : 'Manual save' }}</small>
      <button v-if="editable" :disabled="!ready || busy" @click="backup">Download copy</button>
      <button :disabled="busy" @click="close">Close</button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="practice" class="exercise">
      <b>Practice · 1 of 2</b> Set <strong>width</strong> to <strong>96 mm</strong>, press Enter and choose <strong>Review draft</strong>. The starting width is 80 mm.
    </div>
    <div v-if="editable && ready && params.length" class="parameters">
      <label v-for="p in params.slice(0, 8)" :key="p.name">{{ p.name }}
        <input :value="p.expression" :disabled="busy" @keydown.enter="($event.target as HTMLInputElement).blur()"
          @change="apply(p, $event.target as HTMLInputElement)" />
      </label>
      <span class="muted">Enter to apply</span>
    </div>
    <iframe v-if="started" ref="frame" title="SolidCraft bridge" :inert="busy || !ready"
      referrerpolicy="no-referrer" :src="origin + (production ? '/app-bridge.html' : '/bridge.html') + (sample ? '?sample' : '')" />
    <form v-if="editable" @submit.prevent="save">
      <input v-if="mode === 'edit'" v-model="message" maxlength="160" aria-label="Commit message" placeholder="Describe your change" required />
      <span v-else-if="stageOnly">Local draft · nothing is sent to GitHub yet.</span>
      <span v-else>New public design · only publish files you can share.</span>
      <button class="primary" :disabled="busy || !ready || (mode === 'edit' && !message.trim())">
        {{ stageOnly ? 'Review draft' : mode === 'edit' ? 'Commit to branch' : 'Publish design' }}
      </button>
    </form>
  </dialog>
</template>
<style scoped>
.exercise{padding:9px 14px;color:var(--fg);background:var(--indigo-a3);font-size:13px;line-height:1.45}.exercise b{margin-right:10px;color:var(--accent-text)}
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
