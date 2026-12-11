<script setup lang="ts">
import Icon from './Icon.vue';
import type { IconName } from './icons';

// An app's icon. Quiver's is the drone from Arrow's docs site (arrowair.com
// sub-nav): outlined when it's not the app you're in, rotors filled when it
// is (Gavin, Dec 8). The other apps use their icon from the set.
withDefaults(defineProps<{ app: string; icon: IconName; active?: boolean; size?: number }>(), { size: 14 });
</script>

<template>
  <svg v-if="app === 'quiver' && active" class="app-icon" :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="white" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 8h8v8h-8zm0 0L6.5 6.5M16 8L17.5 6.5M16 16L17.5 17.5M8 16L6.5 17.5" />
    <circle fill="currentColor" stroke="currentColor" stroke-width="2" cx="6.5" cy="6.5" r="3" />
    <circle fill="currentColor" stroke="currentColor" stroke-width="2" cx="17.5" cy="6.5" r="3" />
    <circle fill="currentColor" stroke="currentColor" stroke-width="2" cx="17.5" cy="17.5" r="3" />
    <circle fill="currentColor" stroke="currentColor" stroke-width="2" cx="6.5" cy="17.5" r="3" />
  </svg>
  <svg v-else-if="app === 'quiver'" class="app-icon" :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 10h4v4h-4zm0 0L6.5 6.5M9.96 6A3.5 3.5 0 1 0 6 9.96m8 .04l3.5-3.5m.5 3.46A3.5 3.5 0 1 0 14.04 6M14 14l3.5 3.5m-3.46.5A3.5 3.5 0 1 0 18 14.04M10 14l-3.5 3.5M6 14.04A3.5 3.5 0 1 0 9.96 18" />
  </svg>
  <Icon v-else :name="icon" :size="size" />
</template>
