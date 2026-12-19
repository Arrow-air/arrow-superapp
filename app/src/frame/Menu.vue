<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';

// A popover list anchored to its trigger. Items with `to` are router links,
// the rest emit `select`. Shared by the pickers and the breadcrumb.
export interface MenuItem { id: string; label: string; hint?: string; to?: string; note?: string; dot?: string; tag?: string; sep?: boolean }
defineProps<{ items: MenuItem[]; current?: string; align?: 'start' | 'end' }>();
const emit = defineEmits<{ select: [id: string] }>();

const open = ref(false);
const root = ref<HTMLElement>();
const onDoc = (e: MouseEvent) => {
  if (!root.value?.contains(e.target as Node)) open.value = false;
};
// Escape closes an open menu only: it runs first (capture) and marks the key as
// used, so a pane behind the menu stays open.
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !open.value) return;
  open.value = false;
  e.preventDefault();
};
document.addEventListener('click', onDoc);
document.addEventListener('keydown', onKey, true);
onBeforeUnmount(() => {
  document.removeEventListener('click', onDoc);
  document.removeEventListener('keydown', onKey, true);
});

function choose(id: string) {
  emit('select', id);
  open.value = false;
}
</script>

<template>
  <div ref="root" class="menu-root">
    <slot name="trigger" :open="open" :toggle="() => (open = !open)" />
    <ul v-if="open" class="menu" :class="align" role="menu">
      <li v-for="o in items" :key="o.id" role="none" :class="{ sep: o.sep }">
        <RouterLink
          v-if="o.to"
          :to="o.to"
          class="menu-item"
          role="menuitem"
          :aria-current="o.id === current ? 'page' : undefined"
          @click="open = false"
        >
          <span class="main">
            <span class="lead"><slot name="lead" :item="o"><span v-if="o.dot" class="dot" :style="{ '--dot': o.dot }" aria-hidden="true"></span></slot></span>
            <slot name="text" :item="o">
              <span class="text">
                <span>{{ o.label }}<span v-if="o.tag" class="tag">{{ o.tag }}</span></span>
                <span v-if="o.note" class="note">{{ o.note }}</span>
              </span>
            </slot>
          </span>
          <span v-if="o.hint || o.id === current" class="end">
            <span v-if="o.hint" class="hint">{{ o.hint }}</span>
            <svg v-if="o.id === current" class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </span>
        </RouterLink>
        <button
          v-else
          type="button"
          class="menu-item"
          role="menuitemradio"
          :aria-checked="o.id === current"
          @click="choose(o.id)"
        >
          <span class="main">
            <span class="lead"><slot name="lead" :item="o"><span v-if="o.dot" class="dot" :style="{ '--dot': o.dot }" aria-hidden="true"></span></slot></span>
            <slot name="text" :item="o">
              <span class="text">
                <span>{{ o.label }}<span v-if="o.tag" class="tag">{{ o.tag }}</span></span>
                <span v-if="o.note" class="note">{{ o.note }}</span>
              </span>
            </slot>
          </span>
          <span v-if="o.hint || o.id === current" class="end">
            <span v-if="o.hint" class="hint">{{ o.hint }}</span>
            <svg v-if="o.id === current" class="check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </span>
        </button>
      </li>
      <li v-if="$slots.footer" role="none" class="menu-foot"><slot name="footer" /></li>
    </ul>
  </div>
</template>

<style scoped>
.menu-root { position: relative; display: inline-flex; }
.menu {
  position: absolute;
  top: calc(100% + var(--space-1));
  left: 0;
  z-index: 30;
  min-width: max(100%, 160px);
  margin: 0;
  padding: var(--space-1);
  list-style: none;
  background: var(--surface-raised);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}
.menu.end { left: auto; right: 0; }
/* A line under an item that heads the rest (the Apps menu's All). */
.menu > li.sep { margin-bottom: var(--space-1); padding-bottom: var(--space-1); border-bottom: 1px solid var(--border-soft); }
/* Extra controls under the items (the balance menu's Show switch). */
.menu-foot { margin: var(--space-1) calc(-1 * var(--space-1)) 0; padding: var(--space-2) var(--space-2) var(--space-1); border-top: 1px solid var(--border-soft); }
.menu-item {
  display: flex;
  width: 100%;
  justify-content: space-between;
  gap: var(--space-4);
  padding: 6px var(--space-2);
  border: 0;
  border-radius: var(--radius-sm);
  background: none;
  color: var(--fg-2);
  font-size: var(--text-base);
  text-align: left;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
}
.menu-item:hover { background: var(--surface-hover); color: var(--fg); }
/* The current one: a lit row and a check at the end (Gavin, Dec 10). */
.menu-item[aria-current='page'],
.menu-item[aria-checked='true'] { background: var(--slate-a3); color: var(--fg); }
.menu-item > .end { display: inline-flex; align-items: center; gap: var(--space-2); align-self: center; }
.check { width: 14px; height: 14px; flex: none; fill: none; stroke: var(--fg-2); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.hint { font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg-faint); }
.main { display: inline-flex; align-items: center; gap: 10px; }
.text { display: inline-flex; flex-direction: column; }
.note { font-size: var(--text-sm); color: var(--fg-muted); }
/* A short word after the label, on its line (a version's status). */
.tag { margin-left: 8px; color: var(--fg-muted); font-size: var(--text-sm); }
.menu-item:has(.note) { padding-block: 7px; align-items: center; }
/* The lead (a dot, an icon) sits in a box as tall as the title's line, so
   it's centred on the title, not the whole row; the details go under it. */
.lead { display: grid; place-items: center; height: 20px; flex: none; }
.lead:empty { display: none; }
.menu-item:has(.note) .main { align-items: flex-start; }
.text > span:first-child { line-height: 20px; }
.note { line-height: 18px; }
.dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
  background: var(--dot);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dot) 22%, transparent);
}
</style>
