<script setup lang="ts">
// Instant Before / After / Overlay for a Caribou review. Meshes come from SolidCraft
// once per revision (hidden reader frames); the scene and camera stay put on toggles.
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch, watchEffect } from 'vue';
import { readMeshes, type ModelMeshes } from './CompareLoader';
import { COLORS, CompareScene, FINE, type CompareMode, type Diff, type Side } from './CompareScene';

const props = defineProps<{ documents?:Record<Side,string>; origin: string; part: string; base: string; draft: string; bodies: [number, number]; mode: CompareMode }>();
const emit = defineEmits<{ 'update:mode': [CompareMode]; state: [{ text: string; failed: boolean; ready: boolean; complete: boolean }] }>();
interface Summary { count: number; drawn: number; hidden: number; missing: string[]; coarse: number; coarsest: number }
const names: Record<Side, string> = { before: 'Before', after: 'After' };
const sides = reactive<Record<Side, { phase: 'waiting' | 'loading' | 'ready' | 'failed'; text: string; summary?: Summary }>>({
  before: { phase: 'waiting', text: '' }, after: { phase: 'waiting', text: '' },
});
const host = ref<HTMLElement>(), stage = ref<HTMLElement>(), readers = ref<HTMLElement>();
const diff = ref<Diff>();
const abort = new AbortController();
let scene: CompareScene | undefined;

function summarize(m: ModelMeshes): Summary {
  const drawn = m.bodies.filter(b => b.visible && b.positions), coarse = drawn.filter(b => b.tolerance > FINE);
  return {
    count: m.count, drawn: drawn.length, hidden: m.bodies.filter(b => !b.visible).length,
    missing: m.bodies.filter(b => b.visible && !b.positions).map(b => b.name),
    coarse: coarse.length, coarsest: Math.max(FINE, ...coarse.map(b => b.tolerance)),
  };
}
async function load(side: Side) {
  const s = sides[side];
  Object.assign(s, { phase: 'loading', text: 'waiting…', summary: undefined });
  try {
    const model = await readMeshes({
      document:props.documents?.[side], origin: props.origin, part: props.part, base: props.base, label: names[side],
      draft: side === 'after' ? props.draft : '', expected: props.bodies[side === 'before' ? 0 : 1],
      host: readers.value!, signal: abort.signal, progress: text => { s.text = text; },
    });
    if (abort.signal.aborted || !scene) return;
    scene.setModel(side, model);
    diff.value = scene.diff;
    Object.assign(s, { phase: 'ready', text: '', summary: summarize(model) });
  } catch (e) {
    if (!abort.signal.aborted) Object.assign(s, { phase: 'failed', text: (e as Error).message });
  }
}
const shown = computed<Side[]>(() => props.mode === 'overlay' ? ['before', 'after'] : [props.mode]);
const failed = computed(() => shown.value.some(s => sides[s].phase === 'failed'));
const waiting = computed(() => shown.value.find(s => sides[s].phase === 'loading') ?? shown.value.find(s => sides[s].phase !== 'ready'));
const status = computed(() => {
  const bad = shown.value.find(s => sides[s].phase === 'failed');
  if (bad) return sides[bad].text;
  if (waiting.value) return names[waiting.value] + ' · ' + sides[waiting.value].text;
  const [b, a] = [sides.before.summary, sides.after.summary];
  const missing = shown.value.reduce((n, s) => n + sides[s].summary!.missing.length, 0);
  const counts = props.mode === 'overlay' ? 'Overlay · ' + b!.count.toLocaleString() + ' → ' + a!.count.toLocaleString()
    : names[props.mode] + ' · ' + sides[props.mode].summary!.count.toLocaleString();
  return counts + ' bodies' + (missing ? ' · ' + missing + ' not drawn' : '');
});
const notes = computed(() => {
  const each = shown.value.filter(s => sides[s].summary).map(s => {
    const x = sides[s].summary!, out: string[] = [];
    if (x.coarse) out.push(x.coarse + ' large ' + (x.coarse === 1 ? 'body uses' : 'bodies use') +
      ' a coarser display mesh (up to ' + +x.coarsest.toFixed(2) + ' mm chord; others ' + FINE + ' mm).');
    if (x.hidden) out.push(x.hidden + ' hidden ' + (x.hidden === 1 ? 'body is' : 'bodies are') + ' not drawn, as in SolidCraft.');
    return [s, out] as const;
  });
  // Overlay: one line when Before and After say the same thing.
  if (each.length === 2 && each[0][1].join() === each[1][1].join()) return each[0][1];
  return each.flatMap(([s, out]) => out.map(n => (each.length > 1 ? names[s] + ': ' : '') + n));
});
const missing = computed(() => shown.value.flatMap(s => (sides[s].summary?.missing || []).map(n => names[s] + ': ' + n)));
const swatch = (c: number) => ({ background: '#' + c.toString(16).padStart(6, '0') });

function key(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const next = e.key === ' ' ? (props.mode === 'before' ? 'after' : 'before')
    : ({ b: 'before', a: 'after', o: 'overlay' } as Record<string, CompareMode>)[e.key.toLowerCase()];
  if (!next) return;
  e.preventDefault();
  emit('update:mode', next);
}
watch(() => props.mode, m => scene?.setMode(m));
watchEffect(() => emit('state', { text: status.value, failed: failed.value, ready: sides.after.phase === 'ready',
  complete: [sides.after,sides.before].every(s=>s.phase==='ready' && s.summary?.drawn && !s.summary.missing.length) }));
onMounted(async () => {
  try { scene = new CompareScene(stage.value!); }
  catch {
    for (const side of [sides.before, sides.after])
      Object.assign(side,{phase:'failed',text:'3D is unavailable in this browser. Check WebGL and retry.'});
    return;
  }
  scene.setMode(props.mode);
  // One SolidCraft at a time, After first (the default view). Reader frames share the page's
  // main thread, so reading both at once is no faster and doubles memory.
  await load('after');
  if (!abort.signal.aborted) await load('before');
});
onBeforeUnmount(() => { abort.abort(); scene?.dispose(); scene = undefined; });
</script>

<template>
  <div ref="host" class="compare" tabindex="0" role="group" @keydown="key"
    aria-label="3D comparison. Drag to orbit, scroll or pinch to zoom. Space flips Before and After; B, A and O pick a view.">
    <div ref="readers" class="readers" aria-hidden="true" />
    <div ref="stage" class="stage" />
    <p v-if="waiting && !failed" class="wait">Loading {{ names[waiting] }} · {{ sides[waiting].text }}</p>
    <p v-else-if="failed" class="wait failed">{{ status }}</p>
    <div class="legend">
      <template v-if="mode === 'overlay' && diff && !waiting">
        <span><i :style="swatch(COLORS.ghost)" class="ghost" />{{ diff.unchanged }} unchanged</span>
        <span><i :style="swatch(COLORS.added)" />{{ diff.added }} added</span>
        <span><i :style="swatch(COLORS.removed)" class="ghost" />{{ diff.removed }} removed</span>
        <span><i :style="swatch(COLORS.changed)" />{{ diff.changed }} changed{{ diff.changed ? ' (before in red)' : '' }}</span>
      </template>
      <small v-for="(n, i) in notes" :key="i">{{ n }}</small>
      <small v-if="missing.length" role="alert" class="failed">{{ missing.length }} {{ missing.length === 1 ? 'body' : 'bodies' }} could not be drawn: {{ missing.slice(0, 4).join(', ') }}{{ missing.length > 4 ? '…' : '' }}</small>
    </div>
    <button class="fit" type="button" :disabled="sides.after.phase !== 'ready' && sides.before.phase !== 'ready'" @click="scene?.fit()">Fit</button>
  </div>
</template>

<style scoped>
.compare{position:relative;flex:1;min-height:0;overflow:hidden;background:#262b34;outline:none}
.compare:focus-visible{box-shadow:inset 0 0 0 2px var(--accent,#3854be)}
.stage{position:absolute;inset:0;z-index:1;background:#262b34}
.stage :deep(canvas){display:block;width:100%;height:100%;touch-action:none}
/* Readers stay inside the viewport so the browser keeps them running, under the canvas. */
/* Chrome can pause cross-origin frames below the fold; keep the inert reader
   inside the viewport while rendering, including for a restored draft. */
.readers{position:fixed;left:0;top:0;width:320px;height:200px;opacity:0;pointer-events:none;overflow:hidden}
.readers :deep(iframe){border:0;width:100%;height:100%}
.wait{position:absolute;z-index:2;left:50%;top:45%;transform:translate(-50%,-50%);margin:0;padding:10px 14px;border-radius:8px;
  background:rgba(20,23,29,.82);color:#e6e9ef;font-size:13px;max-width:min(86%,420px);text-align:center;pointer-events:none}
.legend{position:absolute;z-index:2;left:10px;bottom:10px;right:64px;display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:#dde2ea;pointer-events:none;text-shadow:0 1px 2px #000}
.legend span{display:inline-flex;align-items:center;gap:5px}
.legend small{flex-basis:100%;font-size:11.5px;color:#b9c0cb}
.legend i{width:11px;height:11px;border-radius:3px;display:inline-block}
.legend i.ghost{opacity:.55;outline:1px solid #ffffff55}
.failed{color:#ff9592 !important}
.fit{position:absolute;z-index:2;right:10px;bottom:10px;font:inherit;font-size:12px;background:rgba(20,23,29,.8);color:#e6e9ef;border:1px solid #ffffff33;border-radius:7px;padding:5px 10px;cursor:pointer}
.fit:disabled{opacity:.45;cursor:default}
@media(max-width:767px){.legend{font-size:11px;gap:2px 8px}.legend small{font-size:10.5px}}
</style>
