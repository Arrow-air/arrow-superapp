<script setup lang="ts">
import { computed } from 'vue';
import { ICON_GRID, icons, type IconName } from './icons';
import { streamline } from './streamline';
// set="streamline" draws the Streamline Bold match when there is one (the
// sidebar, Gavin Dec 9); otherwise the placeholder set.
const props = withDefaults(defineProps<{ name: IconName; size?: number; set?: 'streamline' }>(), { size: 18 });
const sl = computed(() => (props.set === 'streamline' ? streamline[props.name] : undefined));
const grid = computed(() => (sl.value ? 24 : ICON_GRID[props.name] ?? 24));
</script>

<template>
  <svg :width="size" :height="size" :viewBox="`0 0 ${grid} ${grid}`" fill="currentColor" aria-hidden="true">
    <template v-if="sl"><path v-for="(d, i) in sl.p" :key="i" :d="d" :fill-rule="sl.e ? 'evenodd' : undefined" /></template>
    <path v-else :d="icons[name]" fill-rule="evenodd" />
  </svg>
</template>
