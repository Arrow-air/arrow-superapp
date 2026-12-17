<script setup lang="ts">
// Practice, step 2 of 2: the two sample plates compared. Nothing here is saved or posted.
import DesignCompare from './DesignCompare.vue';
import GitChangeSummary from './GitChangeSummary.vue';

defineProps<{ exercise: { before: string; after: string }; draftOnly: boolean }>();
const emit = defineEmits<{ finish: []; again: [] }>();
</script>

<template>
  <div class="stack">
    <article class="box">
      <span class="state">Practice · 2 of 2</span>
      <h2>Compare the two plates</h2>
      <p>Toggle Before and After, then use Overlay to see what moved.
        {{ draftOnly ? 'For a real edit, select a part in the model; your draft is saved for you to download and share.'
          : 'For a real edit, select a part in the model, then describe your change and propose it.' }}</p>
      <div class="row actions">
        <button class="primary" @click="emit('finish')">Finish practice</button>
        <button @click="emit('again')">Try another width</button>
        <small>Practice only · closing this page clears the sample. No fork or PR.</small>
      </div>
    </article>
    <DesignCompare :before="exercise.before" :after="exercise.after" />
    <GitChangeSummary :before="exercise.before" :after="exercise.after" />
  </div>
</template>

<style scoped src="./cad.css"></style>
<style scoped>
.stack { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
</style>
