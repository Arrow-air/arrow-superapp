<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PeekCrumb } from './peek';

// The peek panel's sheet (STYLE.md): the raised panel, the header bar in the
// app's colour with its breadcrumb, expand and close. PeekPanel draws it for
// every registered kind; a page with its own route for the item (a person in
// Community) draws it too, so every slide-out looks and behaves the same.
const props = defineProps<{ crumbs: PeekCrumb[]; label: string; width?: number; scrollKey?: string }>();
const emit = defineEmits<{ close: [] }>();
const route = useRoute();
const expanded = ref(false);
const body = ref<HTMLElement>();
watch(() => props.scrollKey, () => body.value?.scrollTo(0, 0));
// Leaving a page closes the expanded view, so the next page is visible.
watch(() => route.path, () => (expanded.value = false));
// A crumb that points at the page you're on is plain text, not a link.
// A click outside the sheet closes it (Gavin, Dec 14: "just good UX"). Not a
// link, which navigates (opening another item, or leaving), nor a menu or its
// button, a dialog, or the demo menu; and only when the press began outside
// too, so a text selection dragged out of the sheet keeps it open.
const root = ref<HTMLElement>();
const SPARE = 'a[href], [role="menu"], [aria-haspopup], [role="dialog"], .menu, .demo';
const outside = (t: EventTarget | null) => t instanceof Element && t.isConnected && !root.value?.contains(t) && !t.closest(SPARE);
let downOut = false;
const onDown = (e: PointerEvent) => { downOut = outside(e.target); };
const onClick = (e: MouseEvent) => { if (downOut && outside(e.target)) emit('close'); downOut = false; };
onMounted(() => { document.addEventListener('pointerdown', onDown, true); document.addEventListener('click', onClick); });
onBeforeUnmount(() => { document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('click', onClick); });
const here = (to: unknown) => typeof to === 'object' && to !== null && (to as { path?: string }).path === route.path;
</script>

<template>
  <aside ref="root" class="panel peek" :class="{ expanded }" :style="{ '--peek-w': `${width ?? 580}px` }" :aria-label="label">
    <header class="bar">
      <span class="where">
        <template v-for="(c, i) in crumbs" :key="i">
          <span v-if="i" class="sep">›</span>
          <RouterLink v-if="c.to && !here(c.to)" :to="c.to" class="crumb" :class="{ mono: c.mono, home: !i }">{{ c.label }}</RouterLink>
          <span v-else class="crumb plain" :class="{ mono: c.mono, last: i === crumbs.length - 1, home: !i, here: !i }">{{ c.label }}</span>
        </template>
      </span>
      <span class="acts">
        <slot name="actions" />
        <button class="ic" type="button" :aria-pressed="expanded" :title="expanded ? 'Back to side panel' : 'Expand'" @click="expanded = !expanded">
          <svg v-if="!expanded" viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" /></svg>
          <svg v-else viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5 14 2M6.5 9.5 2 14" /></svg>
        </button>
        <button class="ic" type="button" title="Close (Esc)" :aria-label="`Close ${label.toLowerCase()}`" @click="$emit('close')">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
        </button>
      </span>
    </header>
    <div ref="body" class="scroll"><slot /></div>
  </aside>
</template>

<style scoped>
/* A raised sheet: lighter than the page, so it reads as on top (STYLE.md). */
.panel {
  position: absolute; z-index: 20; top: 0; right: 0; bottom: 0;
  width: min(var(--peek-w, 580px), 100%);
  display: flex; flex-direction: column;
  background: var(--thread-bg);
  border-left: 1px solid var(--slate-a4);
  box-shadow: -18px 0 40px -18px rgb(0 0 0 / 0.45);
}
.panel.expanded { width: 100%; border-left: 0; }
.panel.expanded :deep(.detail) { margin: 0 auto; }
.bar {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  height: 44px; padding: 0 10px 0 20px;
  /* A shade off the sheet, so the pane's top reads as its own (Gavin, Dec 11). */
  --on: var(--fg);
  background: var(--peek-bar-bg); border-bottom: 1px solid var(--slate-a3); color: var(--on);
}
.where { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: var(--text-sm); color: color-mix(in srgb, var(--on) 70%, transparent); }
.crumb { color: color-mix(in srgb, var(--on) 82%, transparent); text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
a.crumb:hover { color: var(--on); text-decoration: underline; }
.crumb.plain { color: color-mix(in srgb, var(--on) 70%, transparent); }
.crumb.plain.last { color: var(--on); font-weight: 500; }
.sep { color: color-mix(in srgb, var(--on) 50%, transparent); }
.mono { font-family: var(--font-mono); }
.acts { display: inline-flex; gap: 2px; }
.ic, .acts :deep(.ic) {
  display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px;
  background: none; color: color-mix(in srgb, var(--on) 80%, transparent); cursor: pointer;
}
.ic:hover, .acts :deep(.ic:hover) { background: color-mix(in srgb, var(--on) 16%, transparent); color: var(--on); }
.ic svg, .acts :deep(.ic svg) { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.ic:focus-visible, .acts :deep(.ic:focus-visible) { outline: none; box-shadow: 0 0 0 2px var(--on); }
.scroll { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; }

@media (max-width: 767px) {
  .panel { position: fixed; inset: 0; width: 100%; z-index: 60; border-left: 0; }
}
</style>
