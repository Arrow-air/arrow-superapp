<script setup lang="ts">
// The block that needs someone, at the top of a page so the eye has somewhere
// to land (STYLE.md): a lit dot, the title, where it lives, a count tag and
// how recent. Items lifted in here leave their section below.
export interface LaneItem { id: string; title: string; where?: string; count?: string; time?: string; current?: boolean }
defineProps<{ title?: string; hint?: string; items: LaneItem[] }>();
defineEmits<{ open: [id: string] }>();
</script>

<template>
  <section v-if="items.length" class="lane" data-needs-input>
    <div class="lhead">
      <h2 class="lh">{{ title ?? 'Needs input' }}</h2>
      <span v-if="hint" class="lhint">{{ hint }}</span>
      <span class="lrule" aria-hidden="true"></span>
    </div>
    <ul class="llist">
      <li v-for="t in items" :key="t.id">
        <button type="button" class="lrow" :data-thread="t.id" :aria-current="t.current ? 'true' : undefined" @click="$emit('open', t.id)">
          <span class="ldot" aria-hidden="true"></span>
          <span class="lt">{{ t.title }}</span>
          <span v-if="t.where" class="lwhere">{{ t.where }}</span>
          <span v-if="t.count" class="lchip">{{ t.count }}</span>
          <span v-if="t.time" class="ltime">{{ t.time }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.lane { margin-top: 32px; }
.lhead { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.lh { margin: 0; color: var(--fg); font-size: var(--text-lg); font-weight: 600; }
.lrule { flex: 1; min-width: 24px; height: 1px; background: var(--slate-a4); }
.lhint { font-size: var(--text-sm); color: var(--fg-muted); }
.llist { margin: 0; padding: 0; list-style: none; border: 1px solid var(--slate-a5); border-radius: 12px; background: var(--slate-a2); overflow: hidden; }
.llist li + li { border-top: 1px solid var(--slate-a3); }
.lrow { display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px 14px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background-color 120ms; }
.lrow:hover { background: var(--slate-a2); }
.lrow[aria-current='true'] { background: var(--slate-a3); }
.lrow:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--focus-ring); }
.ldot { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--accent); }
.lt { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg); font-size: var(--text-nav); font-weight: 500; }
.lwhere { flex: none; color: var(--fg-muted); font-size: var(--text-sm); }
.lchip { flex: none; height: 20px; padding: 0 7px; border-radius: 6px; background: var(--indigo-a3); color: var(--accent-text); font-size: var(--text-sm); line-height: 20px; font-weight: 500; }
.ltime { flex: none; width: 52px; text-align: right; color: var(--fg-faint); font-size: var(--text-sm); }
@media (max-width: 767px) { .lwhere { display: none; } }
</style>
