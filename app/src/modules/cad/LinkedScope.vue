<script setup lang="ts">
// Linked parts in the editor: which scope this edit has (every placement of a shared part, or
// one placement made independent), Make this one independent and Undo when the deployed bridge
// has them, and a stop before Review draft finishes when an edit changes a shared part that
// nobody chose. Never changes linked copies silently.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { placementChanges } from './LinkedParts';
import { learnBridge, type LinkedChoice } from './linkedChoice';

const props = defineProps<{
  choice?: LinkedChoice; text: string; active: boolean; busy: boolean; origin: string;
  request: (method: string, args?: unknown) => Promise<any>;
}>();
const emit = defineEmits<{ busy: [on: boolean]; proceed: [] }>();
const supported = ref<boolean>();
const state = ref<'all' | 'working' | 'one'>('all');
const undoable = ref(false), error = ref('');
const warning = ref<{ component: number; part: string; placements: number }[]>([]);
// Shared parts the person chose to edit everywhere: no second question for those.
const acknowledged = new Set<number>(props.choice?.scope === 'all' ? [props.choice.component] : []);
const label = (p: { part: string; title: string }) => [p.part, p.title].filter(Boolean).join(' ');
const others = computed(() => (props.choice?.placements ?? 1) - 1);
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error: /, '');
let made = -1, timer = 0;

async function ask() {
  try {
    const operations = (await props.request('capabilities'))?.operations;
    supported.value = Array.isArray(operations) && operations.includes('independent');
    learnBridge(props.origin, operations);
  } catch (e) {
    supported.value = false;
    // An older bridge: remember that it has no Make this one independent.
    if (reason(e) === 'Unknown CAD operation.') learnBridge(props.origin, []);
  }
  if (props.choice?.scope === 'one') await split();
}
watch(() => props.active, on => { if (on && supported.value === undefined) void ask(); }, { immediate: true });

async function split() {
  const c = props.choice;
  if (!c || !supported.value || state.value !== 'all' || props.busy || !props.active) return;
  state.value = 'working'; error.value = '';
  emit('busy', true);
  try {
    // Plain numbers only: a message port cannot clone reactive proxies.
    const r = await props.request('independent', { component: c.component, path: [...c.path] });
    made = r.revision; state.value = 'one'; undoable.value = true;
    follow();
  } catch (e) { state.value = 'all'; error.value = reason(e); }
  finally { emit('busy', false); }
}
// Undo is offered right after, until the next change to the section.
function follow() {
  clearTimeout(timer);
  timer = window.setTimeout(async () => {
    if (!undoable.value) return;
    try { if ((await props.request('revision'))?.revision !== made) undoable.value = false; }
    catch { /* the editor reports connection problems */ }
    if (undoable.value) follow();
  }, 1500);
}
async function undo() {
  if (!undoable.value || props.busy) return;
  undoable.value = false; error.value = '';
  emit('busy', true);
  try { await props.request('undoIndependent'); state.value = 'all'; }
  catch (e) { error.value = reason(e); }
  finally { emit('busy', false); }
}
// Before Review draft: false (and say why) when the edit changes a shared part nobody chose.
function confirm(text: string) {
  const shared = (placementChanges(props.text, text)?.shared ?? []).filter(d => !acknowledged.has(d.component));
  warning.value = shared.map(d => ({ component: d.component, part: label(d), placements: d.placements }));
  return !shared.length;
}
function proceed() {
  for (const w of warning.value) acknowledged.add(w.component);
  warning.value = [];
  emit('proceed');
}
defineExpose({ confirm });
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div v-if="warning.length" class="linked warn" role="alert">
    <span><b v-for="w in warning" :key="w.component">This edit changes all {{ w.placements }} placements of {{ w.part }}. </b>
      Review it as an edit to every placement, or keep editing.</span>
    <button class="primary" :disabled="busy" @click="proceed">Review draft anyway</button>
    <button :disabled="busy" @click="warning = []">Keep editing</button>
  </div>
  <div v-else-if="choice" class="linked" role="status">
    <span v-if="state === 'working'">Making {{ choice.instance }} independent…</span>
    <span v-else-if="state === 'one'"><b>{{ choice.instance }} is now its own part.</b> Your edits change this placement only;
      the other {{ others }} stay linked as {{ label(choice) }}.</span>
    <span v-else>Editing <b>{{ label(choice) }}</b> changes all {{ choice.placements }} placements.
      <template v-if="choice.scope === 'one' && supported === false">Make this one independent needs the next editor update.</template></span>
    <button v-if="state === 'all' && supported" :disabled="busy || !active" @click="split">Make this one independent</button>
    <button v-if="state === 'one' && undoable" :disabled="busy" @click="undo">Undo</button>
    <span v-if="error" class="error">{{ error }}</span>
  </div>
</template>

<style scoped>
.linked {display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;padding:8px 16px;font-size:13px;line-height:1.45;
  color:var(--fg);background:var(--surface-header)}
.linked.warn {background:var(--amber-a3,#f5a52433)}
.linked b {font-weight:600}
button {border:1px solid var(--border);background:var(--surface);font:inherit;color:inherit;padding:5px 11px;border-radius:8px;cursor:pointer}
button:disabled {opacity:.5;cursor:default}
.primary {background:var(--accent);color:var(--accent-fg);font-weight:600}
.error {color:var(--red-11,#df6c54)}
</style>
