<script setup lang="ts">
import SegmentedTabs from './SegmentedTabs.vue';
import { computed } from 'vue';
import { useWorkspace } from './useWorkspace';
import { onTeam } from '../modules/registry/community';
import { tabCounts } from './tabCounts';

// The project's own tabs: each project has its places, then the shared views.
// Team tabs (Community's Reach out) show to core and leads only. They sit in
// the bar atop the main pane, in place of a breadcrumb (PageHeader.vue).
const { project, tab, base } = useWorkspace();
const tabs = computed(() => (project.value?.tabs ?? []).filter((t) => !t.team || onTeam.value));
</script>

<template>
  <div class="header">
    <SegmentedTabs
      label="Workspace"
      :items="tabs.map((t, i) => ({ id: t.id, label: t.label, to: `${base}/${t.id}`, divider: !!t.view && !tabs[i - 1]?.view, lock: !!t.team, count: tabCounts[t.id]?.n, countTitle: tabCounts[t.id]?.title }))"
      :active="tab?.id"
    />
  </div>
</template>

<style scoped>
.header {
  display: flex;
  align-items: stretch;
  height: 100%;
  min-width: 0;
}
/* No scroll: tabs that don't fit go into the More menu (SegmentedTabs). */
</style>
