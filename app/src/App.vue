<script setup lang="ts">
import { computed, onErrorCaptured, ref, watch } from 'vue';
import AppBar from './frame/AppBar.vue';
import WorkspaceHeader from './frame/WorkspaceHeader.vue';
import SectionSidebar from './frame/SectionSidebar.vue';
import PageHeader from './frame/PageHeader.vue';
import SlotState from './frame/SlotState.vue';
import AppFooter from './frame/AppFooter.vue';
import GlobalDrawer from './frame/GlobalDrawer.vue';
import ThreadPanel from './modules/threads/ThreadPanel.vue';
import SignInDialog from './frame/SignInDialog.vue';
import LinkWallet from './modules/wallet/LinkWallet.vue';
import { session } from './lib/session';
import { useWorkspace } from './frame/useWorkspace';
import Icon from './frame/Icon.vue';
import { backTo } from './frame/back';

const { route, project, tab, item } = useWorkspace();
const inWorkspace = computed(() => !!project.value && !!tab.value);
// Your Arrow and Join sit outside the workspaces: a bar on top leads back to the one you came from.
const onDashboard = computed(() => route.path === '/you' || route.path === '/join');

// A page that throws is contained to the content slot; the frame stays usable.
const pageError = ref<Error | null>(null);
onErrorCaptured((err) => {
  pageError.value = err instanceof Error ? err : new Error(String(err));
  return false;
});
watch(() => route.fullPath, () => (pageError.value = null));

// Each page starts at the top; opening a thread (a query change) does not scroll.
const slot = ref<HTMLElement>();
watch(() => route.path, () => slot.value?.scrollTo(0, 0));

watch(
  () => [item.value?.label, project.value?.label].filter(Boolean).join(' · '),
  (t) => (document.title = t ? `${t} · Arrow` : 'Arrow'),
  { immediate: true },
);
</script>

<template>
  <div class="shell">
  <GlobalDrawer />
  <div class="frame">
    <AppBar />

    <div class="card">
      <WorkspaceHeader v-if="inWorkspace" />
      <nav v-else-if="onDashboard" class="backbar" aria-label="Back">
        <RouterLink class="back" :to="backTo.path" data-back-to-workspace><Icon name="chevron-right" :size="14" class="flip" />Back to {{ backTo.label }}</RouterLink>
      </nav>
      <div class="body">
        <SectionSidebar v-if="inWorkspace" />
        <div class="column">
          <PageHeader v-if="inWorkspace && item" />
          <main ref="slot" class="slot">
            <SlotState v-if="pageError" kind="error" :detail="pageError.message" />
            <RouterView v-else v-slot="{ Component }">
              <Suspense>
                <component :is="Component" :key="route.path" />
                <template #fallback><SlotState kind="loading" /></template>
              </Suspense>
            </RouterView>
          </main>
          <ThreadPanel v-if="inWorkspace" />
        </div>
      </div>
    </div>
    <AppFooter />
  </div>
  <SignInDialog />
  <LinkWallet />
  <div v-if="session.notice" class="notice" role="status" @click="session.notice = ''">{{ session.notice }}</div>
  </div>
</template>

<style scoped>
.notice { position: fixed; left: 50%; bottom: 48px; z-index: 90; transform: translateX(-50%); max-width: min(560px, calc(100vw - 32px)); padding: 9px 14px; border: 1px solid var(--red-a6, var(--slate-a6)); border-radius: 10px; background: var(--surface); color: var(--fg); font-size: var(--text-base); box-shadow: 0 12px 32px -8px rgb(0 0 0 / 0.4); cursor: pointer; }
/* Shell: the Arrow panel and the app side by side, so opening the panel
   pushes the whole app right. */
.shell { display: flex; height: 100dvh; overflow: hidden; }
.frame {
  flex: 1;
  min-width: 0;
  height: 100dvh;
  display: flex;
  flex-direction: column;
}
.card {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin: 0 var(--frame-inset) var(--frame-inset);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  overflow: hidden;
}
.body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.column {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
/* The slot is the only thing that scrolls; bar, header and sidebar stay put. */
.slot {
  flex: 1;
  min-height: 0;
  margin: var(--space-2) var(--space-4) var(--space-4);
  background: var(--slot-bg);
  border: 1px solid var(--border-soft);
  border-radius: var(--radius-lg);
  overflow: auto;
}

@media (max-width: 767px) {
  .shell { height: auto; overflow: visible; }
  .frame { height: auto; min-height: 100dvh; }
  .card { border-radius: 0; border-inline: 0; border-bottom: 0; }
  .body { flex-direction: column; }
  .slot { margin: var(--space-3); min-height: 60dvh; }
}
.backbar {
  display: flex;
  align-items: center;
  min-height: 48px;
  padding: var(--space-2) var(--space-3);
  background: var(--surface-header);
  border-bottom: 1px solid var(--border);
}
.back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px 6px 6px;
  border-radius: 8px;
  color: var(--fg-2);
  font-size: var(--text-sm);
  font-weight: 500;
  text-decoration: none;
}
.back:hover { background: var(--slate-a3); color: var(--fg); }
.back:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.back .flip { transform: rotate(180deg); }
@media (max-width: 767px) { .backbar { padding-inline: var(--gutter); } }
</style>
