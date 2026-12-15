<script setup lang="ts">
import Icon from '../Icon.vue';
import type { IconName } from '../icons';

// Rows with an action at the end (STYLE.md): what's waiting for someone to
// pick it up. Icon, name, one line, an optional link, then the action.
export interface ActionItem { id: string; title: string; desc?: string; icon?: IconName; link?: { label: string; url: string } }
defineProps<{ items: ActionItem[]; action: string }>();
defineEmits<{ act: [id: string]; open: [id: string] }>();
</script>

<template>
  <ul class="alist">
    <li v-for="a in items" :key="a.id" class="arow" :data-item="a.id">
      <span v-if="a.icon" class="ai" aria-hidden="true"><Icon :name="a.icon" :size="16" set="streamline" /></span>
      <button class="at" type="button" @click="$emit('open', a.id)">
        <span class="name">{{ a.title }}</span>
        <span v-if="a.desc" class="desc">{{ a.desc }}</span>
      </button>
      <a v-if="a.link" class="alink" :href="a.link.url" target="_blank" rel="noopener">{{ a.link.label }}</a>
      <button class="act" type="button" @click="$emit('act', a.id)">{{ action }} <Icon name="chevron-right" :size="12" /></button>
    </li>
  </ul>
</template>

<style scoped>
.alist { margin: 0; padding: 0; list-style: none; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); }
.arow { display: flex; align-items: center; gap: 12px; padding: 11px 14px; }
.arow + .arow { border-top: 1px solid var(--slate-a3); }
.ai { display: grid; place-items: center; width: 30px; height: 30px; flex: none; border-radius: 8px; background: var(--slate-a3); color: var(--fg-muted); }
.at { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.at:hover .name { text-decoration: underline; }
.name { color: var(--fg); font-weight: 600; font-size: var(--text-nav); }
.desc { color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.45; }
.alink { flex: none; color: var(--fg-muted); font-size: var(--text-sm); text-decoration: none; }
.alink:hover { color: var(--fg); }
.act { flex: none; display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 10px; border: 1px solid var(--slate-a5); border-radius: 8px; background: none; color: var(--fg); font: inherit; font-size: var(--text-sm); font-weight: 500; cursor: pointer; transition: background-color 120ms, border-color 120ms; }
.act:hover { background: var(--slate-a3); border-color: var(--slate-a7); }
.act:focus-visible, .alink:focus-visible, .at:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); border-radius: 6px; }
@media (max-width: 767px) { .arow { flex-wrap: wrap; } .alink { margin-left: 42px; } }
</style>
