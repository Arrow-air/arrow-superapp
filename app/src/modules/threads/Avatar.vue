<script setup lang="ts">
import { computed } from 'vue';
import { person } from './store';
import { myLook } from '../../frame/me';
import { session } from '../../lib/session';
import LookAvatar from '../registry/LookAvatar.vue';
const props = withDefaults(defineProps<{ id: string; size?: number }>(), { size: 18 });
const p = computed(() => person(props.id));
const look = computed(() => (props.id === 'me' || props.id === session.userId ? myLook.value : null));
</script>

<template>
  <LookAvatar v-if="look" :look="look" :size="size" :title="p?.name" />
  <span
    v-else
    class="av"
    :data-hue="p?.hue"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px` }"
    :title="p?.name"
  ><img v-if="p?.avatar" :src="p.avatar" alt="" /><template v-else>{{ p?.initials }}</template></span>
</template>

<style scoped>
.av {
  display: inline-grid;
  place-items: center;
  flex: none;
  border-radius: 50%;
  font-weight: 600;
  letter-spacing: -0.02em;
  box-shadow: 0 0 0 1.5px var(--slate-1);
}
.av[data-hue='indigo'] { background: var(--indigo-4); color: var(--indigo-11); }
.av[data-hue='jade'] { background: var(--jade-4); color: var(--jade-11); }
.av[data-hue='plum'] { background: var(--plum-4); color: var(--plum-11); }
.av[data-hue='amber'] { background: var(--amber-4); color: var(--amber-11); }
.av[data-hue='sky'] { background: var(--sky-4); color: var(--sky-11); }
.av[data-hue='red'] { background: var(--red-4); color: var(--red-11); }
.av img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
</style>
