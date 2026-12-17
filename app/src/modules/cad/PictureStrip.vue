<script setup lang="ts">
// Pictures of a change as a small table: Before, After and Overlay across, one row per view (iso,
// facing the change). Each opens full size in a new tab. The draft panel shows the ones this page
// rendered; the review page shows the ones in the pull request's description.
import { computed } from 'vue';
import { PICTURE_STATES, PICTURE_VIEWS, stateLabel, viewLabel, type PictureState, type PictureView } from '../../../scripts/cad/review-pictures.mjs';

const props = defineProps<{ pictures: { url: string; view: PictureView; state: PictureState }[]; label?: string }>();
const rows = computed(() => PICTURE_VIEWS.map(view => ({
  view, cells: PICTURE_STATES.map(state => ({ state, picture: props.pictures.find(p => p.view === view && p.state === state) })),
})).filter(row => row.cells.some(c => c.picture)));
</script>

<template>
  <div class="strip" role="group" :aria-label="label || 'Pictures of the change'">
    <span v-for="state in PICTURE_STATES" :key="state" class="head">{{ stateLabel(state) }}</span>
    <template v-for="row in rows" :key="row.view">
      <template v-for="cell in row.cells" :key="row.view + cell.state">
        <a v-if="cell.picture" :href="cell.picture.url" target="_blank" rel="noopener noreferrer"
          :title="stateLabel(cell.state) + ', ' + viewLabel(row.view) + ' (opens full size)'">
          <img :src="cell.picture.url" :alt="stateLabel(cell.state) + ', ' + viewLabel(row.view)" loading="lazy" decoding="async"
            referrerpolicy="no-referrer" width="800" height="560" /></a>
        <span v-else class="missing" />
      </template>
    </template>
  </div>
</template>

<style scoped>
.strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; max-width: 960px; }
.head { font-size: 12px; color: var(--fg-muted); }
a { display: block; border-radius: 8px; overflow: hidden; border: 1px solid var(--border); background: #262b34; line-height: 0; }
a:hover, a:focus-visible { border-color: var(--border-strong, #6571cb); }
img { width: 100%; height: auto; aspect-ratio: 10 / 7; object-fit: cover; }
.missing { border-radius: 8px; background: var(--surface-hover); aspect-ratio: 10 / 7; }
</style>
