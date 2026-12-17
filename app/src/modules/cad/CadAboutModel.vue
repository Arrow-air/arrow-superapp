<script setup lang="ts">
// "About this model": what the published Caribou model is, and what it isn't yet.
defineProps<{ sha: string; candidate: boolean; published: string[] }>();
</script>

<template>
  <details class="about">
    <summary>About this model</summary>
    <ul>
      <li>Caribou PT1.5 as on GitHub ({{ candidate ? 'baseline under review' : 'main' }} · {{ sha.slice(0, 8) }}).
        Published sections: {{ published.join(', ') }}.</li>
      <li>Imported from Fusion 360 (since 17 Dec, Julius's STEP export of the build site's state), without Fusion's
        feature history. Edits add features, new parts and moves on top of the import, which itself stays as it is.</li>
      <li v-if="published.length===10">The preview uses bounds for about 730 small parts. The full download is the
        original aircraft of that release (22,678 bodies from 17 Dec, 22,742 before), including sheet geometry. It does
        not include later section edits or private drafts.</li>
      <li>Materials aren't verified.</li>
      <li>Not a manufacturing release.</li>
      <li>Frame and mounts have STEP tolerance warnings.</li>
      <li v-if="published.length===10">Some imported parts in propulsion, power, avionics, sensors, fasteners and Longshot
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
