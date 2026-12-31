<script setup lang="ts">
import { computed, onErrorCaptured, ref, watch } from 'vue';
import AccountBar from './frame/AccountBar.vue';
import ArrowLockup from './frame/ArrowLockup.vue';
import SideHead from './frame/SideHead.vue';
import AppTabs from './frame/AppTabs.vue';
import SectionSidebar from './frame/SectionSidebar.vue';
import PageHeader from './frame/PageHeader.vue';
import SlotState from './frame/SlotState.vue';
import AppFooter from './frame/AppFooter.vue';
import PeekPanel from './frame/PeekPanel.vue';
import './frame/peeks';
import SignInDialog from './frame/SignInDialog.vue';
import LinkWallet from './modules/wallet/LinkWallet.vue';
import { session } from './lib/session';
import { useWorkspace } from './frame/useWorkspace';
import { findProject } from './frame/nav';
import { joining } from './frame/quiet';

const { route, project, tab, item } = useWorkspace();
const inWorkspace = computed(() => !!project.value && !!tab.value);
// Joining: the lockup, the avatar and a way out, no navigation (frame/quiet.ts).
const quiet = computed(() => route.path === '/join' && joining.value);
// A project's dashboard on Arrow's home (#/?project=quiver) wears that
// project's colour too (Gavin, Dec 11).
const inked = computed(() => project.value ?? (route.path === '/' && typeof route.query.project === 'string' ? findProject(route.query.project) : undefined));
// The app you're in (Quiver, Longshot, Community, Arrow DAO) tints the frame:
// its app tab, the active tab, the selected item.
const accent = computed(() => {
  const a = inked.value?.accent ?? 'indigo';
  const mark = inked.value?.quietNav ? { '--nav-mark': 'var(--fg)', '--nav-mark-icon': 'var(--fg)' } : {};
  return { '--app-9': `var(--${a}-9)`, '--app-11': `var(--${a}-11)`, ...mark };
});
// Inside an app, Arrow's indigo becomes the app's colour across the sidebar
// and the page: primary buttons, links, focus rings, selections. The top bar
// stays Arrow indigo (lockup, wallet, sign in). The tokens built on indigo are
// declared again here so they pick up the swapped scale.
const appInk = computed(() => {
  const a = inked.value?.accent;
  if (!a || a === 'indigo') return {};
  const v: Record<string, string> = {};
  for (let n = 1; n <= 12; n++) {
    v[`--indigo-${n}`] = `var(--${a}-${n})`;
    v[`--indigo-a${n}`] = `var(--${a}-a${n})`;
  }
  return {
    ...v,
    '--accent': 'var(--indigo-9)',
    '--accent-text': 'var(--indigo-11)',
    '--link': 'var(--indigo-11)',
    '--focus-ring': 'var(--indigo-a8)',
    '--surface-active': 'var(--indigo-a3)',
    '--tabs-indicator': 'linear-gradient(180deg, var(--indigo-a6), var(--indigo-a4))',
    '--tabs-fg-active': 'var(--indigo-11)',
  };
});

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
  <div class="frame" :class="{ quiet }">
    <!-- Navigation (Gavin, Dec 9): the top bar has the lockup, the app
         dropdown and its version ("Quiver Dev Kit"), the ⌘K search field,
         then the dashboard and the wallet, compact, on the right. Under it
         the app's tabs on a full-width bar with Comment and Share, then the
         sidebar's sections beside the page.
         After Gavin's Contexting prototype. -->
    <div class="app" :style="accent">
      <div class="top">
        <div class="brand"><ArrowLockup /></div>
        <AppTabs v-if="!quiet" class="appsel" />
        <SideHead v-if="!quiet" class="search" />
        <div class="band">
          <span class="spacer"></span>
          <div id="join-actions"></div>
          <AccountBar :quiet="quiet" />
        </div>
      </div>
      <div class="body" :style="appInk" :data-app-ink="inked?.accent">
        <!-- The app's tabs run the full width above the sidebar: they pick the
             section, the sidebar the page in it (Thomas via Gavin, Dec 14). -->
        <PageHeader v-if="inWorkspace" class="wide" />
        <div class="under">
        <SectionSidebar />
        <div class="column">
          <main ref="slot" class="slot">
            <SlotState v-if="pageError" kind="error" :detail="pageError.message" />
            <RouterView v-else v-slot="{ Component }">
              <Suspense>
                <component :is="Component" :key="(route.meta.slotKey as string | undefined) ?? route.path" />
                <template #fallback><SlotState kind="loading" /></template>
              </Suspense>
            </RouterView>
          </main>
          <PeekPanel v-if="inWorkspace || route.path === '/'" />
        </div>
        </div>
      </div>
    </div>
    <AppFooter v-if="!quiet" />
  </div>
  <SignInDialog />
  <LinkWallet />
  <div v-if="session.notice" class="notice" role="status" @click="session.notice = ''">{{ session.notice }}</div>
  </div>
</template>

<style scoped>
.notice { position: fixed; left: 50%; bottom: 48px; z-index: 90; transform: translateX(-50%); max-width: min(560px, calc(100vw - 32px)); padding: 9px 14px; border: 1px solid var(--red-a6, var(--slate-a6)); border-radius: 10px; background: var(--surface); color: var(--fg); font-size: var(--text-base); box-shadow: 0 12px 32px -8px rgb(0 0 0 / 0.4); cursor: pointer; }
/* Shell: the whole viewport, the frame inside it. */
.shell { display: flex; height: 100dvh; overflow: hidden; }
.frame {
  flex: 1;
  min-width: 0;
  height: 100dvh;
  display: flex;
  flex-direction: column;
}
/* The app's accent's tints, for everything in it. */
.app {
  --app-tint: color-mix(in oklab, var(--app-9) 22%, transparent);
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--surface);
}
/* The top bar: lockup, the app and its version, the search field, then dashboard and account, compact. */
.top {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 56px;
  padding: 10px var(--space-3) 10px 20px;
  background: var(--surface-header);
}
.top::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--groove-x); }
.brand { flex: none; display: flex; align-items: center; gap: 10px; margin-right: 14px; }
.appsel { margin-right: 10px; }
.search { flex: 0 1 260px; min-width: 0; }
.band {
  flex: 1 0 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
}
.band > :first-child { flex: 1; min-width: 0; }
.spacer { flex: 1; }
/* Under the top bar: the sidebar's card beside the main pane. */
.body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
/* The tab bar starts at the window's edge, in line with the lockup above. */
.body > .wide { padding-left: 20px; }
.under { flex: 1; min-height: 0; display: flex; }
.column {
  position: relative;
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
/* Flat, straight under the header band: no card inside the card (Contexting prototype).
   The slot is the only thing that scrolls; band, header and sidebar stay put. */
.slot {
  flex: 1;
  min-height: 0;
  background: var(--slot-bg);
  overflow: auto;
}

@media (max-width: 1023px) {
  .band { flex-wrap: wrap; }
}
/* Phones: the top bar wraps: lockup and the app first, then search and account; then the sidebar strip, the breadcrumb and the page. */
@media (max-width: 767px) {
  .shell { height: auto; overflow: visible; }
  .frame { height: auto; min-height: 100dvh; }
  .top { flex-wrap: wrap; row-gap: 10px; padding-inline: var(--gutter); }
  .band { flex: none; flex-wrap: nowrap; margin-left: auto; }
  .band > .spacer { display: none; }
  /* Search sits with the account on the right, the app's line above them. */
  .search { flex: none; order: 1; margin-left: auto; }
  .band { order: 2; margin-left: 0 !important; }
  .under { flex-direction: column; }
  /* Joining: the way out and the avatar on the right, and the page scrolls with
     the window, so its bar of buttons stays at the bottom of the screen. */
  .quiet .band { margin-left: auto !important; }
  .quiet .slot { overflow: visible; }
  .body > .wide { padding-left: var(--gutter); }
  .slot { min-height: 60dvh; }
}
</style>
