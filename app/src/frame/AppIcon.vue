<script setup lang="ts">
import Icon from './Icon.vue';
import type { IconName } from './icons';

// An app's icon. Quiver's is the drone from Arrow's docs site (arrowair.com
// sub-nav): outlined when it's not the app you're in, rotors filled when it
// is (Gavin, Dec 8). Spearhead's is from there too. The other apps use their icon from the set.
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
  <!-- Spearhead's, from the same sub-nav (Gavin, Dec 14): outlined, filled when it's the app you're in. -->
  <svg v-else-if="app === 'spearhead'" class="app-icon" :width="size" :height="size" viewBox="0 0 17 16.75" aria-hidden="true">
    <g :fill="active ? 'currentColor' : 'none'" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1">
      <path d="M6.75,9.36l-6,.89v-1.57c0-.41.25-.78.63-.93l5.37-2.15" />
      <path d="M10.25,9.36l6,.89v-1.57c0-.41-.25-.78-.63-.93l-5.37-2.15" />
      <path d="M6.75,2.5v3.71c0,.52.04,1.04.12,1.56l.47,2.64c.09.57.58.99,1.16.99h0c.58,0,1.07-.42,1.16-.99l.47-2.64c.08-.52.12-1.04.12-1.56v-3.71c0-.97-.78-1.75-1.75-1.75h0c-.97,0-1.75.78-1.75,1.75Z" />
      <path d="M4.66 13.64H12.35V16H4.66z" fill="currentColor" />
      <path d="M4.66 13.64L4.66 9.75" />
      <path d="M12.34 13.64L12.34 9.75" />
    </g>
  </svg>
  <!-- Caribou's (Gavin, Dec 14): Streamline's Miraheze mark, seven hexagons. -->
  <svg v-else-if="app === 'caribou'" class="app-icon" :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="m2.677 12.923 3.768 0.011 1.949 3.369 -1.926 3.323H2.666L0.727 16.292l1.95 -3.369Zm-0.004 -8.6 3.761 0.011 1.944 3.367 -1.922 3.326H2.662L0.727 7.69l1.946 -3.367Zm14.882 0 3.768 0.011 1.95 3.367 -1.928 3.326h-3.801L15.606 7.69l1.949 -3.367Zm0 8.6 3.768 0.011 1.95 3.369 -1.928 3.323h-3.802l-1.937 -3.334 1.949 -3.369Zm-7.456 4.373 3.767 0.011 1.951 3.368L13.889 24h-3.801l-1.939 -3.336 1.95 -3.368Zm0 -17.296 3.767 0.011 1.951 3.369 -1.928 3.324h-3.801L8.149 3.368 10.099 0Zm0 8.628 3.767 0.011 1.951 3.368 -1.928 3.325h-3.801l-1.939 -3.336 1.95 -3.368Z" />
  </svg>
  <Icon v-else :name="icon" :size="size" />
</template>
