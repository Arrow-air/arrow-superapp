<script setup lang="ts">
// A pull request under review (?pr=N): pictures of the change from its description first (no
// SolidCraft needed), then the revisions fetched from GitHub at its head, the 3D comparison on
// request, the change summary, and checks, reviews and comments (GitPullStatus).
import { computed } from 'vue';
import { isDetail } from './assembly';
import DesignCompare from './DesignCompare.vue';
import GitChangeSummary from './GitChangeSummary.vue';
import GitPullStatus from './GitPullStatus.vue';
import PictureStrip from './PictureStrip.vue';
import { summarize } from './GitSummary';
import { short } from './repository';
import { hostedImage } from '../../../scripts/cad/review-pictures.mjs';
import type { Review } from './GitApi';

const props = defineProps<{
  review: Review; project: string; caribou: boolean; path: string; compare: boolean; inspected: boolean;
  login: string | null; configured: boolean; pilot?: boolean; images?: boolean;
}>();
const emit = defineEmits<{ compare: []; view: []; before: []; inspected: []; connect: []; reload: [] }>();

// Only pictures Arrow stored for this project's proposals (the server reads the same rule).
const pictures = computed(() => {
  const found = props.review.pictures;
  if (!found || !/^[0-9a-f]{40}$/.test(found.head)) return [];
  return found.images.filter(p => {
    const image = hostedImage(p.url, props.project);
    return image?.kind === 'picture' && image.head === found.head && image.view === p.view && image.state === p.state;
  });
});
const older = computed(() => !!pictures.value.length && props.review.pictures!.head !== props.review.head_sha);
// One placement of a linked part is framed when the change is to all of them (ChangePictures.ts).
const linked = computed(() => {
  try {
    const shared = summarize(props.review.before, props.review.after).placements?.shared ?? [];
    return shared.length === 1 ? shared[0] : null;
  } catch { return null; }
});
</script>

<template>
  <div class="stack">
    <article class="box">
      <a :href="review.url" target="_blank" rel="noopener">GitHub #{{ review.number }} ↗</a>
      <h2>{{ review.title }}</h2>
      <code>{{ path }} · {{ short(review.base_sha) }} → {{ short(review.head_sha) }}</code>
      <section v-if="pictures.length" class="pictures" aria-labelledby="review-pictures">
        <h3 id="review-pictures">Pictures of the change</h3>
        <PictureStrip :pictures="pictures" label="Pictures of the change from the pull request" />
        <p class="muted">From the pull request’s description: Arrow made them when it was proposed, from display meshes.
          <template v-if="linked">{{ [linked.part, linked.title].filter(Boolean).join(' ') }}: 1 of {{ linked.placements }} placements shown.</template>
          Not a drawing: compare in 3D before approving.</p>
        <p v-if="older" class="warning" role="status">These show commit {{ short(review.pictures!.head) }}; the pull request is now at
          {{ short(review.head_sha) }}. Compare in 3D to see the latest.</p>
      </section>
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
      :login="login" :configured="configured" :pilot="pilot" :images="images" :inspected="inspected"
      @connect="emit('connect')" @reload="emit('reload')" />
  </div>
</template>

<style scoped src="./cad.css"></style>
<style scoped>
.stack { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
.guide { color: var(--fg-2); font-size: 13px; margin-top: 8px; }
.pictures { display: grid; gap: 8px; margin: 12px 0 4px; }
.pictures h3 { margin: 0; font-size: 14px; }
.pictures p { margin: 0; font-size: 13px; }
.muted { color: var(--fg-muted); }
.warning { padding: 8px 12px; border-radius: 10px; background: var(--surface-hover); }
</style>
