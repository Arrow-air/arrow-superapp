<script setup lang="ts">
// Which sections of the complete aircraft show in SolidCraft (aircraftView.ts, bridge 'sections').
// The heavy ones start hidden: zoomed in with everything shown, the browser editor stalls for
// seconds at a time. The desktop download has every part.
import { computed } from 'vue';
import { aircraftDownload, aircraftMegabytes, sections, type Section } from './assembly';
import { aircraftParts, aircraftView, shownParts } from './aircraftView';

// release: the complete release open in the editor (its SHA-256, releases.ts).
const props = defineProps<{ shown: Section[]; disabled: boolean; release: string }>();
const emit = defineEmits<{ change: [shown: Section[]] }>();
const label = (key: Section) => sections.find(s => s.key === key)?.label ?? key;
const count = (n: number) => n.toLocaleString('en-US');
const showing = computed(() => shownParts(props.shown, props.release));
const listed = computed(() => aircraftView(props.release).sections);

function toggle(key: Section, on: boolean) {
  const next = listed.value.map(s => s.key).filter(k => k === key ? on : props.shown.includes(k));
  emit('change', next);
}
</script>

<template>
  <div class="aircraft" role="group" aria-label="Sections shown in SolidCraft">
    <p>
      Showing {{ count(showing) }} of {{ count(aircraftParts(release)) }} parts. Heavy sections slow zooming here; show them one at a
      time, or <a :href="aircraftDownload(release)" referrerpolicy="no-referrer">download the aircraft for SolidCraft desktop</a>
      ({{ aircraftMegabytes(release) }} MB, every part).
    </p>
    <ul>
      <li v-for="s in listed" :key="s.key">
        <label :class="{ heavy: !s.light }">
          <input type="checkbox" :checked="shown.includes(s.key)" :disabled="disabled"
            @change="toggle(s.key, ($event.target as HTMLInputElement).checked)" />
          <span>{{ label(s.key) }}</span>
          <small>{{ count(s.parts) }} {{ s.parts === 1 ? 'part' : 'parts' }}<template v-if="!s.light"> · may slow zooming</template></small>
        </label>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.aircraft { padding: 6px 14px 8px; background: var(--surface-header); font-size: 12px; color: var(--fg-2); }
p { margin: 0 0 6px; line-height: 1.45; }
ul { display: flex; flex-wrap: wrap; gap: 4px 6px; margin: 0; padding: 0; list-style: none; }
label { display: flex; align-items: center; gap: 5px; padding: 3px 8px; border: 1px solid var(--border); border-radius: 999px;
  background: var(--surface); color: var(--fg); cursor: pointer; }
label.heavy small { color: var(--accent-text); }
label:has(input:disabled) { opacity: .6; cursor: default; }
input { margin: 0; }
small { color: var(--fg-2); font-size: 11px; }
</style>
