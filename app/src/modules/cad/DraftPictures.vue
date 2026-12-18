<script setup lang="ts">
// Pictures of the change at the top of a draft (ChangePictures.ts). They appear by themselves when
// both revisions' display meshes are on the page: the editor leaves the draft's after Review draft,
// and the published revision's comes ready-made, without SolidCraft. After a reload or a desktop
// import the draft's meshes need SolidCraft: one button reads them, as the 3D comparison would (and
// loading the comparison makes the pictures too). Emits the set for proposing (PublishChoice).
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { cachedDisplay, displays, publicDisplay, readMeshes } from './CompareLoader';
import { releasePictures, renderPictures, type PictureSet } from './ChangePictures';
import PictureStrip from './PictureStrip.vue';

const props = defineProps<{ before: string; after: string; origin: string }>();
const emit = defineEmits<{ ready: [set: PictureSet | null] }>();
type Phase = 'checking' | 'needs' | 'reading' | 'rendering' | 'ready' | 'none' | 'failed';
const phase = ref<Phase>('checking');
const set = shallowRef<PictureSet | null>(null);
const progress = ref(''), problem = ref('');
const readers = ref<HTMLElement>();
const abort = new AbortController();
let ticket = 0;

const caption = computed(() => {
  const s = set.value;
  if (!s) return '';
  const parts = [s.linked ? s.linked.part + ': 1 of ' + s.linked.of + ' placements shown.' : '',
    'Framed on what changed. From display meshes, not a drawing.'];
  return parts.filter(Boolean).join(' ');
});

async function render(before: Parameters<typeof renderPictures>[0], after: Parameters<typeof renderPictures>[1]) {
  const mine = ++ticket;
  phase.value = 'rendering';
  try {
    const made = await renderPictures(before, after, props.after);
    if (mine !== ticket || abort.signal.aborted) return releasePictures(made);
    releasePictures(set.value);
    set.value = made;
    phase.value = made ? 'ready' : 'none';
    emit('ready', made);
  } catch (e) {
    if (mine !== ticket) return;
    phase.value = 'failed';
    problem.value = 'This browser couldn’t make the pictures (' + ((e as Error).message || 'no 3D') + ').';
    emit('ready', null);
  }
}

// Both revisions' meshes, if the page has them (or the published revision's ready-made ones).
async function look() {
  const after = cachedDisplay(props.origin, props.after);
  if (!after) {
    phase.value = 'needs';
    emit('ready', null);
    return;
  }
  const before = cachedDisplay(props.origin, props.before) ?? await publicDisplay(props.origin, props.before, abort.signal);
  if (abort.signal.aborted || phase.value === 'reading') return;
  if (!before) {
    phase.value = 'needs';
    emit('ready', null);
    return;
  }
  await render(before, after);
}

// Reads the draft's (and if needed the published) meshes in hidden SolidCraft frames.
async function make() {
  if (phase.value === 'reading' || phase.value === 'rendering') return;
  phase.value = 'reading';
  progress.value = '';
  try {
    for (const [label, document] of [['After', props.after], ['Before', props.before]] as const) {
      await readMeshes({ document, origin: props.origin, part: 'inline', base: '', draft: '', expected: -1, label,
        host: readers.value!, signal: abort.signal, progress: text => { progress.value = label + ' · ' + text; } });
    }
  } catch (e) {
    if (abort.signal.aborted) return;
    phase.value = 'failed';
    problem.value = (e as Error).message || 'SolidCraft could not read the draft.';
    return;
  }
  phase.value = 'checking';
  await look();
}

// The 3D comparison (or the editor) brought meshes: try again.
watch(displays, () => {
  if (phase.value === 'needs' || phase.value === 'checking') void look();
});
onMounted(look);
onBeforeUnmount(() => {
  abort.abort();
  ticket++;
  releasePictures(set.value);
});
</script>

<template>
  <section class="pictures" aria-labelledby="draft-pictures">
    <h3 id="draft-pictures">Pictures of the change</h3>
    <template v-if="phase === 'ready' && set">
      <PictureStrip :pictures="set.pictures" label="Pictures of the change in this draft" />
      <p class="muted">{{ caption }}</p>
    </template>
    <p v-else-if="phase === 'checking' || phase === 'rendering'" class="muted" role="status">Making pictures of the change…</p>
    <p v-else-if="phase === 'needs'" class="muted">They need this draft’s 3D shapes, which SolidCraft builds.
      <button type="button" @click="make">Make pictures</button> Reading them can pause this tab for a moment.</p>
    <p v-else-if="phase === 'reading'" class="muted" role="status">{{ progress || 'Starting SolidCraft…' }}</p>
    <p v-else-if="phase === 'none'" class="muted">No drawn body looks different, so there’s nothing to picture. Compare in 3D to check.</p>
    <p v-else-if="phase === 'failed'" role="alert">{{ problem }} <button type="button" @click="make">Try again</button></p>
    <div ref="readers" class="readers" aria-hidden="true" />
  </section>
</template>

<style scoped>
.pictures { display: grid; gap: 8px; margin: 12px 0 4px; }
h3 { margin: 0; font-size: 14px; }
p { margin: 0; font-size: 13px; }
.muted { color: var(--fg-muted); }
button { font: inherit; font-size: 12px; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 7px; padding: 4px 9px; cursor: pointer; margin: 0 4px; }
/* Chrome keeps cross-origin reader frames running only inside the viewport (as in CompareView). */
.readers { position: fixed; left: 0; top: 0; width: 320px; height: 200px; opacity: 0; pointer-events: none; overflow: hidden; }
.readers :deep(iframe) { border: 0; width: 100%; height: 100%; }
</style>
