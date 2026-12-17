<script setup lang="ts">
// "About this model": what the published Caribou model is, and what it isn't yet.
defineProps<{ sha: string; candidate: boolean; published: string[] }>();
</script>

<template>
  <details class="about">
    <summary>About this model</summary>
    <ul>
      <li>Caribou PT1.5 as on GitHub ({{ candidate ? 'baseline under review' : 'main' }} · {{ sha.slice(0, 8) }}).
        Published sections: {{ published.join(', ') }}. The other sections are still being checked before they are published.</li>
      <li>Imported from Fusion 360 as STEP files, without Fusion's feature history. Edits add features on top of the import.</li>
      <li>Materials aren't verified.</li>
      <li>Not a manufacturing release.</li>
      <li>SolidCraft marks the first step of each section's timeline with ⚠: tolerances in the original STEP export.
        It doesn't change the model.</li>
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
