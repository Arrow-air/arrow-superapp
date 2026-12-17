<script setup lang="ts">
// Linked sketches, found before Review draft saves. A sketch made on a face gets the face's edges
// projected into it, saved as links, and Arrow's checker can't accept those yet: the draft would
// save, then fail Check geometry. design-links.mjs is the checker's own rule. One button converts
// them to plain lines through the editor bridge ('unlinkSketches'), which keeps every body as it was
// or undoes itself. An older bridge, a failed conversion or a link outside a sketch get the steps
// to do it in SolidCraft instead. Keep editing leaves everything as it is.
import { computed, ref } from 'vue';
import { linkedSketches } from '../../../scripts/cad/design-links.mjs';

const props = defineProps<{
  busy: boolean; active: boolean;
  // Whether the connected editor bridge has 'unlinkSketches' (an older one answers without it).
  canConvert: () => boolean;
  request: (method: string, args?: unknown) => Promise<any>;
}>();
const emit = defineEmits<{ busy: [on: boolean]; proceed: [] }>();
const found = ref<ReturnType<typeof linkedSketches> | null>(null);
const working = ref(false), failed = ref(''), converted = ref(false), convertible = ref(false);
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^Error: /, '');

// Before Review draft: false (and say why) while the draft has links.
function confirm(text: string) {
  const links = linkedSketches(text);
  found.value = links.sketches.length || links.other ? links : null;
  convertible.value = props.canConvert();
  if (!found.value) { converted.value = false; failed.value = ''; }
  return !found.value;
}
// convert: the bridge can do it. manual: SolidCraft's Break Link by hand. other: not a sketch link.
const mode = computed(() => !found.value ? '' : found.value.other ? 'other'
  : convertible.value && !converted.value && !failed.value ? 'convert' : 'manual');
const many = computed(() => (found.value?.sketches.length ?? 0) > 1);

async function convert() {
  const links = found.value;
  if (!links || props.busy || !props.active) return;
  working.value = true;
  failed.value = '';
  emit('busy', true);
  let done = false;
  try {
    // Plain numbers only: a message port cannot clone reactive proxies.
    await props.request('unlinkSketches', { sketches: links.sketches.map(s => s.id) });
    done = true;
  } catch (e) { failed.value = reason(e); }
  finally { working.value = false; emit('busy', false); }
  if (done) {
    converted.value = true;
    found.value = null;
    emit('proceed');
  }
}
function keepEditing() {
  found.value = null;
  failed.value = '';
}
defineExpose({ confirm });
</script>

<template>
  <div v-if="found" class="sketch-links" role="alert">
    <span v-if="mode === 'other'">This design links to geometry outside its sketches, and Arrow can't check links yet.
      Remove them in SolidCraft, then choose Review draft again.</span>
    <span v-else>{{ many ? 'These sketches are' : 'This sketch is' }} linked to edges of the model.
      <template v-if="mode === 'convert'">Arrow can't check linked sketches yet, so they'll be converted to plain lines; the shape doesn't change.</template>
      <template v-else>Arrow can't check linked sketches yet. In SolidCraft, edit {{ many ? 'each sketch' : 'the sketch' }},
        right-click one of its projected (purple) edges, choose Break Link and finish the sketch; the shape doesn't change.</template>
    </span>
    <span v-if="failed" class="error">{{ failed }}</span>
    <button v-if="mode === 'convert'" class="primary" :disabled="busy || !active" @click="convert">
      {{ working ? 'Converting…' : 'Convert to plain lines' }}</button>
    <button :disabled="busy" @click="keepEditing">Keep editing</button>
  </div>
</template>

<style scoped>
.sketch-links {display:flex;align-items:center;flex-wrap:wrap;gap:6px 12px;padding:8px 16px;font-size:13px;line-height:1.45;
  color:var(--fg);background:var(--amber-a3,#f5a52433)}
button {border:1px solid var(--border);background:var(--surface);font:inherit;color:inherit;padding:5px 11px;border-radius:8px;cursor:pointer}
button:disabled {opacity:.5;cursor:default}
.primary {background:var(--accent);color:var(--accent-fg);font-weight:600}
.error {color:var(--red-11,#df6c54)}
</style>
