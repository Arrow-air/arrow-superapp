<script setup lang="ts">
// A small grey label: a port, a signal, a kind. Never coloured.
</script>

<template>
  <span class="tag"><slot /></span>
</template>

<style scoped>
.tag { display: inline-block; height: 20px; padding: 0 7px; border-radius: 5px; background: var(--slate-a3); color: var(--fg-2); font-size: 11.5px; line-height: 20px; font-weight: 500; white-space: nowrap; }
</style>
