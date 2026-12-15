<script setup lang="ts">
import Icon from '../Icon.vue';
import StageDot, { type Tone } from './StageDot.vue';
import type { IconName } from '../icons';

// A showcase card (STYLE.md): picture area (the #pic slot, such as a STEP
// still; a photo; or the kind's icon until there is one), name, stage dot, description, tags, footer. It opens its
// item: in the peek panel (click) or on its page (to).
defineProps<{ title: string; icon?: IconName; image?: string; stage?: { tone: Tone; label: string }; to?: string | Record<string, unknown>; current?: boolean }>();
defineEmits<{ open: [] }>();
</script>

<template>
  <component :is="to ? 'RouterLink' : 'button'" :to="to" :type="to ? undefined : 'button'" class="kcard" :aria-current="current ? 'true' : undefined" @click="!to && $emit('open')">
    <span class="pic" aria-hidden="true">
      <slot v-if="$slots.pic" name="pic" />
      <img v-else-if="image" :src="image" alt="" />
      <Icon v-else-if="icon" :name="icon" :size="28" set="streamline" />
    </span>
    <span class="body">
      <span class="name">{{ title }}</span>
      <StageDot v-if="stage" :tone="stage.tone" :label="stage.label" />
      <span v-if="$slots.default" class="what"><slot /></span>
      <span v-if="$slots.tags" class="tags"><slot name="tags" /></span>
      <span v-if="$slots.foot" class="foot"><slot name="foot" /></span>
    </span>
  </component>
</template>

<style scoped>
.kcard { display: flex; flex-direction: column; overflow: hidden; padding: 0; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); color: inherit; font: inherit; text-align: left; text-decoration: none; cursor: pointer; transition: border-color 120ms; }
.kcard:hover { border-color: var(--slate-a7); }
.kcard[aria-current='true'] { border-color: var(--slate-a8); }
.kcard:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.pic { display: grid; place-items: center; height: 96px; border-bottom: 1px solid var(--slate-a3); background: var(--slate-a2); color: var(--fg-faint); overflow: hidden; }
.pic img { width: 100%; height: 100%; object-fit: cover; }
.kcard:hover .pic { color: var(--fg-muted); }
.body { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px 14px; flex: 1; }
.name { color: var(--fg); font-weight: 600; font-size: var(--text-nav); }
.what { color: var(--fg-2); font-size: var(--text-base); line-height: 1.5; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; }
.foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 4px; font-size: var(--text-sm); color: var(--fg-muted); }
</style>
