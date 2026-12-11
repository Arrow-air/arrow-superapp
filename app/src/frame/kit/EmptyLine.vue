<script setup lang="ts">
// Empty sections, folded into one line (STYLE.md): "Nothing proposed yet in
// A, B and C. Pick one to propose the first." Each name is a way to add.
defineProps<{ items: { id: string; label: string }[]; lead?: string; tail?: string }>();
defineEmits<{ pick: [id: string] }>();
</script>

<template>
  <p v-if="items.length" class="empties">
    {{ lead ?? 'Nothing here yet in' }}
    <template v-for="(z, i) in items" :key="z.id"><button class="ez" type="button" @click="$emit('pick', z.id)">{{ z.label }}</button><template v-if="i < items.length - 2">, </template><template v-else-if="i === items.length - 2"> and </template></template>.
    <template v-if="tail">{{ tail }}</template>
  </p>
</template>

<style scoped>
.empties { margin: 22px 0 0; color: var(--fg-faint); font-size: var(--text-base); line-height: 1.6; }
.ez { padding: 0; border: 0; background: none; color: var(--accent-text); font: inherit; cursor: pointer; }
.ez:hover { text-decoration: underline; }
.ez:focus-visible { outline: none; border-radius: 4px; box-shadow: 0 0 0 2px var(--focus-ring); }
</style>
