<script setup lang="ts">
// A pull request under review (?pr=N): the revisions fetched from GitHub at its head, the 3D
// comparison on request, the change summary, and checks, reviews and comments (GitPullStatus).
import { isDetail } from './assembly';
import DesignCompare from './DesignCompare.vue';
import GitChangeSummary from './GitChangeSummary.vue';
import GitPullStatus from './GitPullStatus.vue';
import { short } from './repository';
import type { Review } from './GitApi';

defineProps<{
  review: Review; project: string; caribou: boolean; path: string; compare: boolean; inspected: boolean;
  login: string | null; configured: boolean;
}>();
const emit = defineEmits<{ compare: []; view: []; before: []; inspected: []; connect: []; reload: [] }>();
</script>

<template>
  <div class="stack">
    <article class="box">
      <a :href="review.url" target="_blank" rel="noopener">GitHub #{{ review.number }} ↗</a>
      <h2>{{ review.title }}</h2>
      <code>{{ path }} · {{ short(review.base_sha) }} → {{ short(review.head_sha) }}</code>
      <p class="guide">Check the title, the changed parameters and features, and both design revisions. The summary isn't a fit or
        safety check, and an approval isn't a merge.</p>
      <div class="row actions">
        <template v-if="caribou && isDetail(review.name)">
          <button v-if="review.before" @click="emit('before')">Before in SolidCraft</button>
          <button class="primary" @click="emit('view')">After in SolidCraft</button>
        </template>
        <button v-else class="primary" @click="review.before ? emit('compare') : emit('view')">{{ review.before ? 'Compare in 3D' : 'View new design' }}</button>
        <a :href="review.url" target="_blank" rel="noopener">Discuss and merge on GitHub ↗</a>
      </div>
      <p>Showing the revisions fetched from GitHub at head {{ short(review.head_sha) }}. Refresh to check for later commits.</p>
      <p v-if="caribou && !isDetail(review.name) && review.before && !compare">Large comparisons can take a minute to load the first time. You can read the summary without loading 3D.</p>
    </article>
    <DesignCompare v-if="compare && review.before" :key="review.head_sha" :before="review.before" :after="review.after" @inspected="emit('inspected')" />
    <GitChangeSummary :before="review.before" :after="review.after" />
    <GitPullStatus :key="review.head_sha + ':' + review.number" :project="project" :number="review.number" :head="review.head_sha"
      :login="login" :configured="configured" :inspected="inspected" @connect="emit('connect')" @reload="emit('reload')" />
  </div>
</template>

<style scoped src="./cad.css"></style>
<style scoped>
.stack { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
.guide { color: var(--fg-2); font-size: 13px; margin-top: 8px; }
</style>
