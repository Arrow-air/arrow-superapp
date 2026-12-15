<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { icons } from './icons';
import Menu from './Menu.vue';

// The app's tabs as plain text with a sliding underline (Gavin, Dec 9): the
// active tab in full white over a 2px line (white on the app-tinted bar), on
// the bar's bottom edge; the rest quiet. No track or pill, so the app button
// stays the one strong thing in the bar.
// Items are router links, so each tab is a real, shareable URL.
// An item with `divider` starts a new group: places first, then the views across them.
// `lock` marks a tab only core and leads see. `count` is what's waiting there
// (open threads, threads close to a decision, claimable work), named by `countTitle`.
const props = defineProps<{
  items: { id: string; label: string; to: string; divider?: boolean; lock?: boolean; count?: number; countTitle?: string }[];
  active?: string;
  label: string;
}>();

const list = ref<HTMLElement>();
const indicator = ref({ left: 0, width: 0, visible: false });
// No slide on first paint; the underline should appear in place, then animate.
const animate = ref(false);

// Tabs that don't fit go into a "More" menu at the end, instead of a scroll
// you might not notice. Overflowed tabs stay in the DOM, hidden, so they can
// still be measured. `cut` is the index of the first tab in the menu.
const cut = ref(Infinity);
const GAP = 22;
const MORE = 76;
const overflow = computed(() => props.items.slice(cut.value));
const activeInMore = computed(() => overflow.value.some((t) => t.id === props.active));
const moreItems = computed(() => overflow.value.map((t) => ({ id: t.id, label: t.label, to: t.to, hint: t.count ? String(t.count) : undefined })));

function fit() {
  const nav = list.value;
  if (!nav) return;
  const tabs = [...nav.querySelectorAll<HTMLElement>('[data-tab]')];
  const room = nav.clientWidth;
  let used = 0;
  let next = Infinity;
  for (let i = 0; i < tabs.length; i++) {
    const divider = props.items[i].divider ? 1 + GAP : 0;
    used += (i ? GAP : 0) + divider + tabs[i].offsetWidth;
    const needsMore = i < tabs.length - 1;
    if (used + (needsMore ? GAP + MORE : 0) > room && next === Infinity) next = i;
  }
  // Everything fits once the More button is no longer needed.
  if (used <= room) next = Infinity;
  cut.value = next;
}

function measure() {
  fit();
  const el = activeInMore.value
    ? list.value?.querySelector<HTMLElement>('[data-more]')
    : list.value?.querySelector<HTMLElement>('[data-tab][aria-current="page"]');
  const nav = list.value;
  indicator.value = el && nav
    ? { left: el.getBoundingClientRect().left - nav.getBoundingClientRect().left, width: el.offsetWidth, visible: true }
    : { ...indicator.value, visible: false };
}

let ro: ResizeObserver | undefined;
onMounted(async () => {
  await nextTick();
  measure();
  requestAnimationFrame(() => (animate.value = true));
  ro = new ResizeObserver(measure);
  ro.observe(list.value!);
});
onBeforeUnmount(() => ro?.disconnect());
watch(() => props.active, () => nextTick(measure));
watch(() => props.items.map((t) => t.count), () => nextTick(measure));
</script>

<template>
  <nav ref="list" class="tabs" :class="{ animate }" :aria-label="label">
    <template v-for="(t, i) in items" :key="t.id">
      <span v-if="t.divider" class="divider" :class="{ off: i >= cut }" aria-hidden="true"></span>
      <RouterLink
        :to="t.to"
        class="tab"
        :class="{ off: i >= cut }"
        :tabindex="i >= cut ? -1 : undefined"
        :aria-hidden="i >= cut ? 'true' : undefined"
        :aria-current="t.id === active ? 'page' : undefined"
        :title="t.lock ? 'Core and leads only' : undefined"
        :data-tab="t.id"
      >
        {{ t.label }}
        <svg v-if="t.lock" class="lk" viewBox="0 0 24 24" aria-hidden="true"><path :d="icons.lock" fill-rule="evenodd" /></svg>
        <span v-if="t.count" class="count" :title="t.countTitle" :aria-label="t.countTitle" data-tab-count>{{ t.count }}</span>
      </RouterLink>
    </template>
    <Menu v-if="overflow.length" class="more-root" :items="moreItems" :current="active" align="end">
      <template #trigger="{ open, toggle }">
        <button class="tab more" type="button" :class="{ on: activeInMore }" aria-haspopup="menu" :aria-expanded="open" data-more @click="toggle">
          {{ activeInMore ? overflow.find((t) => t.id === active)?.label : 'More' }}
          <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
      </template>
    </Menu>
    <span
      v-show="indicator.visible"
      class="indicator"
      aria-hidden="true"
      :style="{ width: `${indicator.width}px`, translate: `${indicator.left}px 0` }"
    ></span>
  </nav>
</template>

<style scoped>
.lk { width: 11px; height: 11px; margin-left: 5px; fill: var(--amber-11); opacity: 0.85; }
.divider { flex: none; align-self: center; width: 1px; height: 16px; background: var(--slate-a6); }
/* Full height of the bar, so the underline sits on its bottom edge. The first
   tab's text starts at the left edge, in line with the page heading below. */
.tabs {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 22px;
  height: 100%;
  width: 100%;
}
.tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
  padding: 0;
  color: var(--tabs-fg);
  font-size: var(--text-base);
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  outline: none;
  transition: color 150ms cubic-bezier(0.4, 0, 0.2, 1);
}
.tab:hover { color: var(--tabs-fg-hover); }
.off { position: absolute; visibility: hidden; pointer-events: none; }
.more-root { flex: none; }
.more { gap: 4px; border: 0; background: none; font: inherit; font-size: var(--text-base); font-weight: 500; cursor: pointer; }
.more.on { color: var(--tabs-fg-active, var(--fg)); }
.chev { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; opacity: 0.7; }
.tab[aria-current='page'] { color: var(--tabs-fg-active, var(--fg)); }
.tab:focus-visible { border-radius: 4px; box-shadow: inset 0 0 0 2px var(--focus-ring); }
/* What's waiting: a small muted number after the name. */
.count {
  display: inline-grid;
  place-items: center;
  min-width: 18px;
  height: 17px;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--slate-a3);
  color: var(--fg-muted);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.tab[aria-current='page'] .count { background: var(--slate-a4); color: var(--fg-2); }

.indicator {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--tabs-underline, var(--app-9, var(--accent)));
  pointer-events: none;
}
.animate .indicator {
  transition: width 200ms cubic-bezier(0.4, 0, 0.2, 1), translate 200ms cubic-bezier(0.4, 0, 0.2, 1);
}
@media (prefers-reduced-motion: reduce) {
  .animate .indicator { transition: none; }
}
</style>
