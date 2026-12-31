<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { peekKinds } from './peek';
import PeekSheet from './PeekSheet.vue';

// The one panel every app opens details in (STYLE.md, peek panel). It reads
// the query for a registered kind and finds the item; PeekSheet draws the
// frame's part (the raised sheet, breadcrumb header, expand, close) and the
// kind draws the body. Esc closes it, and so does a click outside it (PeekSheet). On phones it's a full-screen sheet.
const route = useRoute();
const router = useRouter();
const active = computed(() => {
  for (const kind of peekKinds) {
    const id = route.query[kind.key];
    if (typeof id !== 'string') continue;
    const item = kind.find(id);
    if (item) return { kind, id, item };
  }
  return null;
});
const crumbs = computed(() => (active.value ? active.value.kind.crumbs(active.value.item, active.value.id) : []));

function close() {
  if (!active.value) return;
  const { [active.value.kind.key]: _drop, ...rest } = route.query;
  router.replace({ query: rest });
}
const onKey = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  if (e.key === 'Escape' && !e.defaultPrevented && active.value && !el?.closest?.('input, textarea')) close();
};
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
const name = computed(() => active.value?.kind.key ?? '');
</script>

<template>
  <Transition name="panel">
    <PeekSheet
      v-if="active"
      :crumbs="crumbs"
      :label="name.charAt(0).toUpperCase() + name.slice(1)"
      :width="active.kind.width"
      :scroll-key="`${active.kind.key}:${active.id}`"
      :data-peek="name"
      @close="close"
    >
      <template v-if="active.kind.actions" #actions><component :is="active.kind.actions" :item="active.item" :id="active.id" /></template>
      <component :is="active.kind.body" :item="active.item" :id="active.id" />
    </PeekSheet>
  </Transition>
</template>

<style>
/* Shared by every PeekSheet (here and pages that draw their own). */
.panel-enter-active, .panel-leave-active { transition: transform 200ms cubic-bezier(0.32, 0.72, 0, 1), opacity 160ms; }
.panel-enter-from, .panel-leave-to { transform: translateX(24px); opacity: 0; }
@media (prefers-reduced-motion: reduce) { .panel-enter-active, .panel-leave-active { transition: none; } }
</style>
