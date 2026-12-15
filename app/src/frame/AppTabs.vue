<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from './AppIcon.vue';
import Menu from './Menu.vue';
import ProjectSwitcher from './ProjectSwitcher.vue';
import { findProject, projects } from './nav';
import { useWorkspace } from './useWorkspace';
import { projectPath } from './switchProject';

// The app you're in (Quiver, Longshot, Community, DAO Voting), filled in its
// accent, opening a dropdown of them all; then its version as one explicit
// text button ("Quiver Dev Kit"). In the top bar, between the lockup and
// search (Gavin, Dec 9).
// Switching lands on the same page when the other app has it.
const router = useRouter();
const route = useRoute();
const { project, tab, item } = useWorkspace();
// All, first (Gavin, Dec 14): the home Overview, a little of every project.
const ALL = 'all';
const items = computed(() => [{ id: ALL, label: 'All', note: 'Overview', sep: true }, ...projects.map((p) => ({ id: p.id, label: short(p.id), note: p.kind }))]);
const current = computed(() => shown.value?.id ?? (route.path === '/' ? ALL : undefined));
const byId = (id: string) => projects.find((p) => p.id === id)!;
// On a project's dashboard (#/?project=quiver) the button names that project.
const shown = computed(() => project.value ?? (route.path === '/' && typeof route.query.project === 'string' ? findProject(route.query.project) : undefined));
const accent = computed(() => shown.value?.accent ?? 'indigo');
const short = (id?: string) => { const p = projects.find((x) => x.id === id); return p ? p.short ?? p.label.replace('Arrow ', '') : ''; };

function go(id: string) {
  if (id === ALL) { router.push('/'); return; }
  if (id === project.value?.id) return;
  const to = projectPath(id, tab.value, item.value);
  if (to) router.push(to);
}
</script>

<template>
  <nav class="apps" :class="{ split: !!(project && tab && project.versions.length > 0) }" aria-label="Projects">
    <!-- The app you're in, opening the list of apps. -->
    <Menu :items="items" :current="current" @select="go">
      <template #trigger="{ open, toggle }">
        <button
          class="app on"
          type="button"
          aria-haspopup="menu"
          :aria-expanded="open"
          :aria-label="shown ? `Project: ${shown.label}. Switch project` : 'All projects. Switch project'"
          :data-app="shown?.id"
          data-app-menu
          :style="{ '--a9': `var(--${accent}-9)`, '--a11': `var(--${accent}-11)` }"
          @click="toggle"
        >
          <span class="tile"><AppIcon :app="shown?.id ?? ''" :icon="shown?.icon ?? 'grid'" active :size="13" /></span>
          <span>{{ shown ? short(shown.id) : 'All projects' }}</span>
          <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
        </button>
      </template>
      <!-- Each app's tile: grey, lit in its colour on hover and for the app you're in. -->
      <template #lead="{ item: o }">
        <span v-if="o.id === ALL" class="tile mi" data-app="all" style="--a9: var(--indigo-9)" aria-hidden="true">
          <AppIcon app="" icon="grid" active :size="13" />
        </span>
        <span v-else class="tile mi" :data-app="o.id" :style="{ '--a9': `var(--${byId(o.id).accent}-9)` }" aria-hidden="true">
          <AppIcon :app="o.id" :icon="byId(o.id).icon" active :size="13" />
        </span>
      </template>
      <!-- One line per app: icon, name, then what it is, quieter. -->
      <template #text="{ item: o }">
        <span class="mline"><span class="mname">{{ o.label }}</span><span class="mkind">{{ o.note }}</span></span>
      </template>
    </Menu>
    <!-- The version, as one explicit text button in the app's accent ("Quiver Dev Kit"). -->
    <template v-if="project && tab && project.versions.length > 0">
      <ProjectSwitcher show="version" named class="vpick" data-version />
    </template>
  </nav>
</template>

<style scoped>
/* App and version as one split pill (Gavin, Dec 10): two halves, each its own
   surface, square where they meet and parted by a 1px gap of the bar showing
   through, so no hairline is needed. Each half's hover fills it to its edges. */
.apps { --seg: color-mix(in oklab, var(--raise-bg) 92%, var(--fg) 8%); flex: none; display: flex; align-items: center; gap: 1px; min-width: 0; height: 30px; }
.apps .app.on, .vpick :deep(.tbtn) { background-color: var(--seg); box-shadow: var(--raise); }
.apps.split .app.on { border-radius: 8px 0 0 8px; }
.vpick :deep(.tbtn) { border-radius: 0 8px 8px 0 !important; }
/* The version: one text button in the app's accent, app and version together. */
.vpick { flex: 0 1 auto; min-width: 0; height: auto; padding: 0; border: 0; background: none; }
.vpick :deep(.menu-root) { min-width: 0; }
/* The version in grey, with a dot in its status colour before it (Gavin,
   Dec 10): upcoming sky, current jade, previous orange, unmaintained red. */
.vpick :deep(.tbtn) { min-width: 0; height: 30px; gap: 6px; padding-inline: 10px 6px; overflow: hidden; color: var(--fg-2); font-size: var(--text-nav); font-weight: 600; white-space: nowrap; }
.vpick :deep(.tbtn:hover) { background-color: color-mix(in oklab, var(--raise-bg) 85%, var(--fg) 15%); color: var(--fg); }
.vpick :deep(.pname) { color: inherit; }
.vpick :deep(.version-label), .vpick :deep(.chev-v) { display: none; }
.vpick :deep(.status-dot) { width: 7px; height: 7px; flex: none; box-shadow: none; }
.vpick :deep(.code) { overflow: hidden; text-overflow: ellipsis; color: inherit; font-family: var(--font-sans); font-size: var(--text-nav); }
.vpick :deep(.tbtn)::after { content: ''; flex: none; width: 6px; height: 6px; margin: -3px 4px 0 5px; border-right: 1.75px solid currentColor; border-bottom: 1.75px solid currentColor; transform: rotate(45deg); opacity: 0.85; }
@media (max-width: 767px) {
  /* The app button is right beside it; the version alone is enough here. */
  .vpick :deep(.pname) { display: none; }
}
/* Each app: icon and name, quiet until hovered. */
.app {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 8px 0 10px;
  border: 0;
  border-radius: 9px;
  background: none;
  color: var(--fg-muted);
  font-size: var(--text-nav);
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 150ms, color 150ms;
}
.app :deep(svg) { color: color-mix(in oklab, var(--a11) 70%, var(--fg-muted)); }
.app:hover { background: color-mix(in oklab, var(--a9) 16%, transparent); color: var(--fg); }
.app:hover :deep(svg) { color: var(--a11); }
/* The one you're in (Gavin, Dec 9): a neutral grey chip like the bar's other
   controls; only the square around its icon carries the app's colour. */
.app.on { height: 30px; padding-left: 5px; border-radius: 8px; color: var(--fg); }
.app.on:hover { background-color: color-mix(in oklab, var(--raise-bg) 85%, var(--fg) 15%); color: var(--fg); }
.app.on .chev { color: var(--fg-muted); }
.tile { display: grid; place-items: center; width: 20px; height: 20px; flex: none; border-radius: 5px; background: var(--a9); color: #fff; }
.tile :deep(svg), .app.on:hover .tile :deep(svg) { color: inherit; }
/* A light accent (Longshot's amber) needs dark ink on its tile. */
.app[data-app='longshot'] .tile { color: #2a1d00; }
.app:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.chev { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; opacity: 0.75; }
/* The app list: wide enough for each app's line. */
.apps :deep(.menu) { min-width: 240px; }
.mline { display: inline-flex; align-items: baseline; gap: 8px; line-height: 20px; }
.mname { color: var(--fg); }
.mkind { color: var(--fg-muted); font-size: var(--text-sm); }
/* In the list the tiles are grey until hovered (Gavin, Dec 10); then, and for
   the app you're in, they light up as the button's own tile. */
.mi { background: var(--slate-a4); color: var(--fg-muted); transition: background-color 120ms, color 120ms; }
.apps :deep(.menu-item:hover) .mi, .apps :deep(.menu-item[aria-checked='true']) .mi { background: var(--a9); color: #fff; }
.apps :deep(.menu-item:hover) .mi[data-app='longshot'], .apps :deep(.menu-item[aria-checked='true']) .mi[data-app='longshot'] { color: #2a1d00; }
</style>
