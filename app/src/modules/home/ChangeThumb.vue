<script setup lang="ts">
// A changelog entry's picture. Without one, or if it fails to load, the
// project's glass icon on a wash of its colour stands in.
import { ref, watch } from 'vue';
import AppIcon from '../../frame/AppIcon.vue';
import type { IconName } from '../../frame/icons';

const props = defineProps<{ src?: string; app: string; icon: string; accent: string; alt?: string; small?: boolean }>();
const failed = ref(false);
watch(() => props.src, () => (failed.value = false));
</script>

<template>
  <span class="cthumb" :class="{ small }" :style="{ '--a9': `var(--${accent}-9)` }">
    <img v-if="src && !failed" :src="src" :alt="alt ?? ''" loading="lazy" decoding="async" @error="failed = true" />
    <span v-else class="fallback"><span class="glass"><AppIcon :app="app" :icon="icon as IconName" :size="small ? 14 : 22" /></span></span>
  </span>
</template>

<style scoped>
.cthumb { position: relative; display: block; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 10px; background: var(--slate-a3); }
img { display: block; width: 100%; height: 100%; object-fit: cover; }
.fallback { display: grid; place-items: center; width: 100%; height: 100%;
  background: radial-gradient(120% 100% at 30% 0%, color-mix(in oklab, var(--a9) 30%, transparent), color-mix(in oklab, var(--a9) 8%, transparent) 70%); }
.glass {
  display: grid; place-items: center; width: 44px; height: 44px; border-radius: 27%;
  color: rgba(255, 255, 255, 0.96);
  background:
    radial-gradient(120% 70% at 50% 0%, rgba(255, 255, 255, 0.38), rgba(255, 255, 255, 0) 60%),
    linear-gradient(165deg, color-mix(in oklab, var(--a9) 82%, white), var(--a9) 50%, color-mix(in oklab, var(--a9) 78%, black));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--a9) 55%, black), inset 0 2px 0 -1px rgba(255, 255, 255, 0.5), 0 1px 2px rgba(0, 0, 0, 0.25);
}
.small { border-radius: 9px; }
.small .glass { width: 26px; height: 26px; }
</style>
