<script setup lang="ts">
import { ref } from 'vue';
import CommandPalette from './CommandPalette.vue';
import Kbd from './Kbd.vue';
import { MOD, useShortcut } from './shortcuts';

// Search as a field right after the lockup and "Superapp" (Gavin, Dec 8):
// clicking it or ⌘K opens the palette; on phones it's just its icon.
const paletteOpen = ref(false);

useShortcut('k', () => (paletteOpen.value = !paletteOpen.value));
</script>

<template>
  <div class="sidehead">
    <button class="search-field" type="button" aria-haspopup="dialog" aria-label="Search Arrow" :title="`Search Arrow (${MOD}K)`" @click="paletteOpen = true">
      <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <span class="search-text">Search Arrow…</span>
      <Kbd :keys="[MOD, 'K']" />
    </button>
    <CommandPalette v-model:open="paletteOpen" />
  </div>
</template>

<style scoped>
.sidehead { display: flex; align-items: center; min-width: 0; }
.sidehead > .search-field { flex: 1; min-width: 0; }
.search-field {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 6px 0 10px;
  border: 0;
  border-radius: 9px;
  background: var(--field);
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.25), 0 1px 0 var(--groove-light);
  color: var(--fg-muted);
  font-size: var(--text-base);
  text-align: left;
  cursor: pointer;
}
.search-field:hover { color: var(--fg-2); }
.search-field:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.search-icon { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
.search-icon { flex: none; }
.search-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 767px) {
  .search-field { width: 32px; flex: none; justify-content: center; padding: 0; background: none; box-shadow: none; }
  .search-text, .search-field :deep(.kbd-group) { display: none; }
}
</style>
