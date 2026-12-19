<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Icon from './Icon.vue';
import { useWorkspace } from './useWorkspace';
import { sidebarCollapsed as collapsed, toggleSidebar, sidebarWidths, SIDEBAR_WIDTHS, closedGroups, toggleGroup } from './layout';
import { MOD } from './shortcuts';
import { backTo } from './back';
import { communitySidebar, type SideGroup } from '../modules/registry/community';
import { daoSidebar } from '../modules/governance/governance';
import { homeSidebar } from '../modules/home/dash';
import { useAppStats } from './appStatus';

const { project, tab, item, base, route } = useWorkspace();
// Full height, on every page (Contexting prototype). Inside a workspace it holds
// the project switcher and that project's sections; on Your Arrow and Join, a
// way back to the workspace you came from.
const inWorkspace = computed(() => !!project.value && !!tab.value);
const onDashboard = computed(() => route.path === '/you' || route.path === '/join');
// Arrow's home (#/) is the contributor dashboard: its sections are the sidebar (Gavin, Dec 11).
const onHome = computed(() => route.path === '/');

// A project's tabs list their pages; Community's sidebar is its saved views
// and the taxonomy, with counts from the registry.
const groups = computed<(SideGroup & { sortable?: boolean })[]>(() => {
  if (project.value?.id === 'community') return communitySidebar(route, typeof route.query.from === 'string' ? `view:${route.query.from}` : undefined);
  if (project.value?.id === 'dao') return daoSidebar(route);
  if (onHome.value) return homeSidebar(route);
  return (tab.value?.groups ?? []).map((g) => ({
    id: g.id, label: g.label, sortable: g.sortable,
    items: g.items.map((i) => ({ id: i.id, label: i.label, icon: i.icon, to: `${base.value}/${tab.value!.id}/${i.id}`, active: i.id === item.value?.id })),
  }));
});
const current = computed(() => groups.value.flatMap((g) => g.items).find((i) => i.active));

// Groups fold when there's more than one; the one holding the current page
// always stays open, and the icon rail shows everything.
const foldable = computed(() => groups.value.length > 1 && !collapsed.value);
const gkey = (id: string) => `${project.value?.id ?? ''}:${id}`;
const isOpen = (g: SideGroup) => !foldable.value || !closedGroups.value.has(gkey(g.id)) || g.items.some((i) => i.active);

// An app page with no sidebar groups gets the full width: no sidebar at all.
// Nor does the join wizard have one: one question at a time, nothing beside it.
const empty = computed(() => route.path === '/join' || (inWorkspace.value && groups.value.length === 0));

// Width per app, dragged from the edge. A click on the edge (no drag) still
// collapses to the rail; dragging far left collapses too.
const width = computed(() => sidebarWidths.value[project.value?.id ?? ''] ?? 272);
const style = computed(() => (collapsed.value ? {} : { '--sidebar-width': `${width.value}px` }));
const dragging = ref(false);
function startDrag(e: PointerEvent) {
  const aside = (e.currentTarget as HTMLElement).parentElement!;
  const left = aside.getBoundingClientRect().left;
  const x0 = e.clientX;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (Math.abs(ev.clientX - x0) > 3) moved = true;
    if (!moved || collapsed.value) return;
    dragging.value = true;
    const w = ev.clientX - left;
    const snap = SIDEBAR_WIDTHS.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
    sidebarWidths.value = { ...sidebarWidths.value, [project.value?.id ?? '']: snap };
    if (w < 150) { collapsed.value = true; up(); }
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    dragging.value = false;
    if (!moved) toggleSidebar();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// The app foot: the app's counts and its own links (guide, source, report a
// problem), above Collapse. Collapsed, the links stay as icons.
const stats = useAppStats();
const links = computed(() => (inWorkspace.value ? project.value?.links ?? [] : []));
const showStats = computed(() => inWorkspace.value && !collapsed.value && stats.value.length > 0);

// On phones the sidebar collapses behind a toggle showing the current page.
const open = ref(false);
watch(() => route.fullPath, () => (open.value = false));
</script>

<template>
  <aside v-show="!empty" class="sidebar" :class="{ open, collapsed, dragging }" :style="style" aria-label="Section">
    <button v-if="inWorkspace || onHome" class="toggle control" type="button" :aria-expanded="open" @click="open = !open">
      <Icon v-if="current?.icon" :name="current.icon" :size="16" set="streamline" class="toggle-icon" />
      <span v-else-if="current?.dot" class="dot" :style="{ '--c': current.dot }"></span>
      <span>{{ current?.label ?? tab?.label }}</span>
      <Icon name="chevrons-v" :size="14" class="muted" />
    </button>

    <!-- The side card: a raised panel on the sidebar's darker ground, after Gavin's Contexting prototype. -->
    <div class="sidecard">
      <div v-if="onDashboard" class="project">
        <RouterLink class="item back" :to="backTo.path" data-back-to-workspace :title="`Back to ${backTo.label}`">
          <Icon name="chevron-right" :size="16" class="flip" /><span class="label">Back to {{ backTo.label }}</span>
        </RouterLink>
      </div>
      <div class="groups">
        <section v-for="g in groups" :key="g.id" class="group">
          <h2 class="group-label caps">
            <button v-if="foldable" class="fold" type="button" :aria-expanded="isOpen(g)" @click="toggleGroup(gkey(g.id))">
              {{ g.label }}
              <svg class="fchev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </button>
            <template v-else>{{ g.label }}</template>
            <button v-if="g.sortable" class="sort" type="button" aria-label="Sort"><Icon name="sort" :size="12" /></button>
          </h2>
          <template v-if="isOpen(g)">
          <RouterLink
            v-for="i in g.items"
            :key="i.id"
            :to="i.to"
            class="item"
            :class="{ active: i.active }"
            :aria-current="i.active ? 'page' : undefined"
            :title="collapsed ? i.label : i.title"
            :aria-label="collapsed ? i.label : undefined"
            :data-side="i.id"
          >
            <Icon v-if="i.icon" :name="i.icon" :size="16" set="streamline" />
            <span v-else class="dot" :style="{ '--c': i.dot }" aria-hidden="true"></span>
            <span class="label">{{ i.label }}</span>
            <span v-if="i.count !== undefined" class="n">{{ i.count }}</span>
          </RouterLink>
          </template>
        </section>
      </div>
      <div class="sfoot">
        <div v-if="showStats" class="stats" data-app-stats>
          <RouterLink v-for="st in stats" :key="st.label" class="stat" :to="st.to">
            <b>{{ st.n }}</b> {{ st.label }}
          </RouterLink>
        </div>
        <template v-for="l in links" :key="l.label">
          <RouterLink v-if="l.to" class="railb flink" :to="l.to" :title="collapsed ? l.label : undefined" :aria-label="collapsed ? l.label : undefined" data-app-link>
            <Icon :name="l.icon" :size="14" set="streamline" /><span class="label">{{ l.label }}</span>
          </RouterLink>
          <a v-else class="railb flink" :href="l.href" target="_blank" rel="noopener" :title="collapsed ? l.label : undefined" :aria-label="collapsed ? l.label : undefined" data-app-link>
            <Icon :name="l.icon" :size="14" set="streamline" /><span class="label">{{ l.label }}</span>
            <svg class="ext" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
          </a>
        </template>
        <button
          class="railb"
          type="button"
          :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          :title="`${collapsed ? 'Expand sidebar' : 'Icons only'} (${MOD}B)`"
          @click="toggleSidebar"
        >
          <Icon name="panel-left" :size="16" set="streamline" />
          <span class="label">Collapse</span>
        </button>
      </div>
    </div>

    <!-- Phones: the dimmed page behind the sections sheet; a tap closes it. -->
    <div v-if="open" class="scrim" aria-hidden="true" @click="open = false"></div>

    <!-- The rail: a thin hit area on the edge that also toggles, as in shadcn's Sidebar. -->
    <button
      class="rail"
      type="button"
      tabindex="-1"
      :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
      :title="collapsed ? 'Expand sidebar' : 'Drag to resize, click to collapse'"
      @pointerdown.prevent="startDrag"
    ></button>
  </aside>
</template>

<style scoped>
/* After Gavin's Contexting prototype: the sidebar is a darker ground holding a
   raised side card with rounded top corners; an engraved groove separates it
   from the content. Selection is quiet: a neutral wash and heavier type. */
.sidebar {
  position: relative;
  width: var(--sidebar-width);
  flex: none;
  display: flex;
  flex-direction: column;
  padding: 10px 6px 0;
  background: var(--side-ground);
  transition: width 200ms cubic-bezier(0.32, 0.72, 0, 1);
}
/* The groove on the right edge. */
.sidebar::after {
  content: '';
  position: absolute;
  inset: 0 0 0 auto;
  width: 2px;
  background: var(--groove-y);
  pointer-events: none;
}
.sidecard {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin-right: 2px;
  border-radius: 18px 18px 0 0;
  background: var(--side-card);
  box-shadow: var(--side-card-shadow);
  overflow: hidden;
}
.groups { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 8px 16px; }

/* An inset well at the top of the side card (the prototype's vault button):
   on Your Arrow and Join, the way back. */
.project { flex: none; padding: 10px 8px 6px; }
.project :deep(.toolbar) {
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  height: auto;
  padding: 4px;
  border: 0;
  border-radius: 0;
  background: var(--field);
  box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.25), 0 1px 0 var(--groove-light);
}
.project :deep(.toolbar > .tsep) { display: none; }
.project :deep(.menu-root) { display: flex; }
.project :deep(.menu-root > .tbtn) { flex: 1; min-width: 0; height: 30px; }
.project :deep(.menu-root > .tbtn .chev-v) { margin-left: auto; }
.project :deep(.name) { font-size: var(--text-nav); font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.back .flip { transform: rotate(180deg); }
.toggle { display: none; }
.scrim { display: none; }
.group + .group { margin-top: var(--space-5); }
.group-label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0 0 4px;
  padding: 0 8px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--fg-faint);
}
.sort {
  display: grid;
  padding: 2px;
  border: 0;
  background: none;
  color: var(--fg-2);
  cursor: pointer;
}
.item {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 28px;
  padding: 0 8px;
  border-radius: 8px;
  color: color-mix(in oklab, var(--fg) 78%, transparent);
  font-size: var(--text-nav);
  font-weight: 500;
  text-decoration: none;
  transition: background-color 120ms;
}
.item :deep(svg) { color: var(--fg-muted); flex: none; }
.item:hover { background: var(--nav-hover); color: var(--fg); }
.item:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.item { position: relative; }
.item.active { background: var(--nav-on); color: var(--fg); font-weight: 650; }
/* The selected item carries the app's accent (App.vue sets --app-9). */
.item.active::before { content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 3px; border-radius: 0 3px 3px 0; background: var(--nav-mark, var(--app-9, var(--accent))); }
.item.active :deep(svg) { color: var(--nav-mark-icon, var(--app-11, var(--fg))); }
/* A taxonomy group: its colour where an icon would be. */
.dot { display: grid; place-items: center; width: 16px; height: 16px; flex: none; }
.dot::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--c); }
.n { margin-left: auto; padding-left: var(--space-2); color: var(--fg-faint); font-size: 12px; font-weight: 400; font-variant-numeric: tabular-nums; }
.item.active .n { color: var(--fg-muted); }
.collapsed .n { display: none; }

/* The footer row, under its own groove. */
.sfoot { position: relative; flex: none; padding: 8px 8px 10px; }
.sfoot::before { content: ''; position: absolute; left: 10px; right: 10px; top: 0; height: 2px; background: var(--groove-x); }
.railb {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  min-height: 30px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: none;
  color: var(--fg-muted);
  font-size: var(--text-base);
  font-weight: 500;
  cursor: pointer;
}
.railb:hover { background: var(--nav-hover); color: var(--fg); }
.railb:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }

/* The app foot: quiet counts, then the app's links, smaller than the nav. */
.stats { display: flex; flex-wrap: wrap; gap: 2px 12px; padding: 2px 8px 8px; font-size: 12px; color: var(--fg-faint); }
.stat { color: inherit; text-decoration: none; white-space: nowrap; transition: color 120ms; }
.stat b { font-weight: 600; color: var(--fg-muted); font-variant-numeric: tabular-nums; }
.stat:hover, .stat:hover b { color: var(--fg); }
.stat:focus-visible { outline: none; border-radius: 4px; box-shadow: 0 0 0 2px var(--focus-ring); }
.flink { min-height: 26px; font-size: 12.5px; text-decoration: none; }
.flink :deep(svg) { color: var(--fg-faint); flex: none; }
.flink:hover :deep(svg) { color: var(--fg-muted); }
.ext { width: 11px; height: 11px; margin-left: auto; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; opacity: 0; transition: opacity 120ms; }
.flink:hover .ext { opacity: 1; }
.collapsed .ext { display: none; }

/* Collapsed: an icon rail. Labels fade, group headings become grooves. */
.label { white-space: nowrap; transition: opacity 150ms; }
.collapsed { width: var(--sidebar-rail); }
.collapsed .groups { padding-inline: 6px; overflow-x: hidden; }
.collapsed .label { opacity: 0; }
.collapsed .group-label {
  height: 2px;
  margin: 0 4px var(--space-2);
  padding: 0;
  overflow: hidden;
  color: transparent;
  background: var(--groove-x);
}
.collapsed .group:first-child .group-label { display: none; }
.collapsed .item, .collapsed .railb { justify-content: center; padding-inline: 0; gap: 0; }
.collapsed .item .label, .collapsed .railb .label { width: 0; overflow: hidden; }
.collapsed .sfoot { padding-inline: 6px; }
/* On the rail the switcher shrinks to the project's thumbnail. */
.collapsed .project { padding-inline: 6px; }
.collapsed .project :deep(.toolbar) { padding: 3px; }
.collapsed .project :deep(.menu-root ~ *), .collapsed .project :deep(.name), .collapsed .project :deep(.chev-v) { display: none; }
.collapsed .project :deep(.menu-root > .tbtn) { justify-content: center; padding: 0; }
.collapsed .project :deep(.thumb) { width: 40px; }
.collapsed .back { justify-content: center; padding-inline: 0; gap: 0; }

.rail {
  position: absolute;
  inset: 0 -4px 0 auto;
  width: 8px;
  padding: 0;
  border: 0;
  background: none;
  cursor: ew-resize;
  z-index: 1;
}
.rail::after {
  content: '';
  position: absolute;
  inset: 0 3px 0 auto;
  width: 2px;
  background: transparent;
  transition: background-color 150ms;
}
.rail:hover::after, .dragging .rail::after { background: var(--indigo-a7); }
.rail { cursor: col-resize; }
.collapsed .rail { cursor: pointer; }
.dragging { user-select: none; }
/* A folding group label: the label itself is the button, its chevron
   turning when folded. */
.fold { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; cursor: pointer; }
.fold:hover { color: var(--fg-muted); }
.fold:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); border-radius: 3px; }
.fchev { width: 11px; height: 11px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; opacity: 0; transition: rotate 150ms, opacity 150ms; }
.group:hover .fchev, .fold[aria-expanded='false'] .fchev { opacity: 1; }
.fold[aria-expanded='false'] .fchev { rotate: -90deg; }

/* Phones: the sidebar becomes a strip at the top: logo and search, the
   project, then the current page as a toggle that opens the sections. */
@media (max-width: 767px) {
  .rail, .sfoot, .sidebar::after { display: none; }
  .sidebar {
    width: auto;
    height: auto;
    gap: var(--space-3);
    padding: var(--space-3) var(--gutter);
    background: var(--side-ground);
    border-bottom: 1px solid var(--border);
  }
  .sidecard { display: contents; }
  .project { padding: 0; order: 1; }
  .toggle { display: inline-flex; width: 100%; order: 2; }
  .toggle span { flex: 1; text-align: left; }
  .toggle-icon { color: var(--accent-text); }
  /* The sections open as a sheet from the bottom of the screen, over a
     dimmed page, with a grab handle; a tap outside or a pick closes it. */
  .groups { display: none; order: 3; padding: 0; }
  .open .groups {
    display: block;
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 61;
    max-height: 72dvh;
    overflow-y: auto;
    padding: 22px 10px calc(16px + env(safe-area-inset-bottom));
    border-radius: 16px 16px 0 0;
    background: var(--surface-raised);
    box-shadow: 0 -12px 40px -10px rgb(0 0 0 / 0.55), 0 0 0 1px var(--slate-a4);
    animation: sheet-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .open .groups::before { content: ''; position: absolute; top: 8px; left: 50%; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: var(--slate-a6); }
  .scrim { display: block; position: fixed; inset: 0; z-index: 60; background: rgb(0 0 0 / 0.5); }
  @keyframes sheet-in { from { transform: translateY(24px); opacity: 0.6; } }
  @media (prefers-reduced-motion: reduce) { .open .groups { animation: none; } }
}
</style>
