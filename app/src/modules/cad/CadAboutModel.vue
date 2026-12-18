<script setup lang="ts">
// "About this model": what the published Caribou model is, and what it isn't yet.
import { computed } from 'vue';
import { releaseOfSections, sections } from './assembly';

const props = defineProps<{ sha: string; candidate: boolean; published: string[] }>();
// The complete release with exactly the published sections (labels): nine since Longshot was taken
// out on 18 Dec, ten before.
const release = computed(() => releaseOfSections(props.published.map(l => sections.find(s => s.label === l)?.key ?? l)));
const bounds = computed(() => Math.round(Object.values(release.value?.details ?? {})
  .reduce((n, d) => n + (d?.markers ?? 0), 0) / 10) * 10);
// The imported sections with parts that need repair before direct modeling (all but Harness).
const repairs = computed(() => {
  const names = ['propulsion', 'power', 'avionics', 'sensors', 'fasteners']
    .concat(release.value && 'longshot' in release.value.details ? ['Longshot'] : []);
  return names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
});
</script>

<template>
  <details class="about">
    <summary>About this model</summary>
    <ul>
      <li>Caribou PT1.5 as on GitHub ({{ candidate ? 'baseline under review' : 'main' }} · {{ sha.slice(0, 8) }}).
        Published sections: {{ published.join(', ') }}.</li>
      <li>Imported from Fusion 360 (Julius's STEP export of the build site's state, 17 Dec), without Fusion's
        feature history. Edits add features, new parts and moves on top of the import, which itself stays as it is.</li>
      <li v-if="release">The preview uses bounds for about {{ bounds }} small parts. The full download is the
        original {{ release.parts.toLocaleString('en-US') }}-body aircraft, including sheet geometry. It does not
        include later section edits or private drafts.</li>
      <li>Materials aren't verified.</li>
      <li>Not a manufacturing release.</li>
      <li>Frame and mounts have STEP tolerance warnings.</li>
      <li v-if="release">Some imported parts in {{ repairs }}
        need repair before direct modeling. Inspect the ⚠ in the timeline. A successful rebuild does not certify these parts.</li>
    </ul>
  </details>
</template>

<style scoped>
.about { border: 1px solid var(--border); border-radius: 14px; margin-bottom: 12px; font-size: 13px; }
summary { cursor: pointer; padding: 12px 16px; font-weight: 600; }
summary:focus-visible { outline: 2px solid var(--accent); border-radius: 14px; }
ul { margin: 0; padding: 0 16px 14px 34px; color: var(--fg-2); line-height: 1.55; font-size: 12px; }
li + li { margin-top: 4px; }
</style>
