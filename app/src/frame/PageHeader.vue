<script setup lang="ts">
import Icon from './Icon.vue';
import WorkspaceHeader from './WorkspaceHeader.vue';
import { useWorkspace } from './useWorkspace';
import { toggleSidebar } from './layout';
import { useShortcut } from './shortcuts';

// The bar under the top bar, full width above the sidebar (Gavin, Dec 9; moved
// above the sidebar Dec 14): the app's tabs
// (Overview, Attachments, ...) and the page's own actions, on a neutral bar,
// the tab names in the app's accent (Quiver blue, DAO Voting purple) so you
// can tell which app you're in at a glance. The tabs start at the window's
// edge, in line with the lockup. The app and its version are in the top
// bar (App.vue); ⌘B still toggles the sidebar.
const { project, tab, item } = useWorkspace();
// Every app shows its tab bar, even with one tab (DAO Voting's Proposals):
// it names where you are and holds the page's actions (Gavin, Dec 10).
useShortcut('b', toggleSidebar);
</script>

<template>
  <div class="page-header" data-header-main>
    <WorkspaceHeader v-if="project && tab" class="lead" />
    <span v-else class="lead"></span>
    <div class="actions">
      <!-- The page's main action, always here: pages teleport it in
           (<Teleport defer to="#page-action">). -->
      <span id="page-action" class="page-action"></span>
      <template v-if="item && item.page !== 'cad'">
      <button class="tbtn" type="button"><Icon name="comment" :size="12" /> <span class="hide-sm">Comment</span></button>
      <button class="tbtn" type="button"><Icon name="share" :size="12" /> <span class="hide-sm">Share</span></button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.page-header {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 52px;
  padding: 0 var(--space-4) 0 var(--page-x);
  /* A step lighter than the page, neutral dark grey. */
  background: color-mix(in oklab, var(--surface) 50%, var(--surface-header));
  /* The active tab carries the app's colour (Quiver blue, DAO Voting
     purple) on its underline; the rest stay neutral grey until hovered. */
  --tabs-fg: var(--fg-muted);
  --tabs-fg-hover: var(--app-11);
  --tabs-fg-active: var(--app-11);
  --tabs-underline: var(--app-9);
}
.page-header::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--groove-x); }
/* The tabs fill the bar's height, so their underline rides its bottom edge. */
.lead { position: relative; z-index: 1; flex: 1 1 0; align-self: stretch; min-width: 0; margin-right: auto; }
.actions { flex: none; display: flex; align-items: center; gap: 6px; }
.page-action { display: contents; }
.actions :deep(:is(.new-btn, .btn)) { height: 26px; margin: 0 4px 0 0; }
.actions .tbtn {
  height: 26px;
  padding-inline: 10px;
  border: 0;
  background: var(--raise-bg);
  box-shadow: var(--raise);
  color: var(--fg);
}
.actions .tbtn:hover { background: var(--raise-bg); color: var(--fg); filter: brightness(1.08); }
@media (max-width: 767px) {
  .page-header { min-height: 44px; padding-right: var(--page-x); }
  .hide-sm { display: none; }
}
</style>
