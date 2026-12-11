<script setup lang="ts">
// A page section: heading (a link when it has a page), its count, and
// "+ Add" at the right; then its content. Empty sections don't use this:
// they fold into an EmptyLine.
defineProps<{ title: string; to?: string; count?: string | number; hint?: string; addLabel?: string; addTitle?: string }>();
defineEmits<{ add: [] }>();
</script>

<template>
  <section class="ksec">
    <div class="khead">
      <RouterLink v-if="to" :to="to" class="kname">{{ title }}</RouterLink>
      <h2 v-else class="kname">{{ title }}</h2>
      <span v-if="hint" class="khint">{{ hint }}</span>
      <span v-if="count !== undefined && count !== ''" class="kcount">{{ count }}</span>
      <span class="krule" aria-hidden="true"></span>
      <button v-if="addLabel" class="kadd" type="button" :title="addTitle" @click="$emit('add')">+ {{ addLabel }}</button>
    </div>
    <slot />
  </section>
</template>

<style scoped>
/* Same heading as .sec-title in views.css: larger than the section's
   content, with a hairline to the right edge or to "+ Add". */
.ksec { margin-top: 40px; }
.khead { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.kname { margin: 0; color: var(--fg); font-size: var(--text-lg); font-weight: 600; text-decoration: none; }
.krule { flex: 1; min-width: 24px; height: 1px; background: var(--slate-a4); }
a.kname:hover { text-decoration: underline; }
.khint, .kcount { font-size: var(--text-sm); color: var(--fg-muted); }
.kadd { padding: 0; border: 0; background: none; color: var(--accent-text); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.kadd:hover { text-decoration: underline; }
.kadd:focus-visible { outline: none; border-radius: 4px; box-shadow: 0 0 0 2px var(--focus-ring); }
</style>
