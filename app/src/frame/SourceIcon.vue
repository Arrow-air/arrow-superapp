<script setup lang="ts">
import { computed } from 'vue';
import { SOURCES, type Source } from './sources';

// A message's source as a small tile in that service's colour (frame/sources.ts).
const props = withDefaults(defineProps<{ source: Source; size?: number; bare?: boolean }>(), { size: 15 });
const s = computed(() => SOURCES[props.source]);
</script>

<template>
  <span class="src" :class="{ bare }" :style="{ '--sc': s.color }" :title="s.label" :data-source="source">
    <svg :width="size" :height="size" :viewBox="s.vb" fill="currentColor" aria-hidden="true"><path :d="s.d" /></svg>
  </span>
</template>

<style scoped>
.src { display: grid; place-items: center; width: 30px; height: 30px; flex: none; border-radius: 9px; background: color-mix(in oklab, var(--sc) 18%, transparent); color: color-mix(in oklab, var(--sc) 85%, var(--fg)); }
.src.bare { width: auto; height: auto; background: none; border-radius: 0; }
</style>
