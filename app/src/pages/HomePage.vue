<script setup lang="ts">
// #/: Arrow's home, the contributor dashboard (Gavin, Dec 11): the starting
// point for work that fits you and an overview of your circle. Its sections
// are the frame's sidebar (modules/home/dash.ts, ?s=votes and so on); the
// Overview leads with what's waiting on you and the apps as glass icons.
// "Profile and record" is Your Arrow: getting started, your card, your
// record. Signed out, the Overview ends with the way to join.
import { computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import Icon from '../frame/Icon.vue';
import YouPage from './YouPage.vue';
import DashOverview from '../modules/home/DashOverview.vue';
import DashSection from '../modules/home/DashSection.vue';
import WorkPage from './growth/WorkPage.vue';
import DashProject from '../modules/home/DashProject.vue';
import { dashProjectOf, loadDash, reloadProfile, viewOf } from '../modules/home/dash';
import { findProject, lastWorkspace } from '../frame/nav';
import { remote } from '../lib/backend';
import { session } from '../lib/session';

const route = useRoute();
const view = computed(() => viewOf(route));
const dashProject = computed(() => dashProjectOf(route));
// Back from editing your profile, the dashboard follows what you changed
// (the projects you follow, your skills).
onMounted(() => { document.title = 'Arrow'; loadDash(); if (!remote || session.userId) void reloadProfile(); });
watch(view, () => document.querySelector('.slot')?.scrollTo(0, 0));

// Where they were last, to pick up from.
const resume = computed(() => {
  const path = lastWorkspace.value;
  const p = path ? findProject(path.split('/')[1]?.split('?')[0]) : undefined;
  return path && p ? { path, name: p.short ?? p.label.replace('Arrow ', '') } : null;
});
const signedOut = computed(() => remote && !session.userId);
</script>

<template>
  <div class="view home" :class="{ flush: view === 'overview' || view === 'project' }" :data-home-view="view">
    <RouterLink v-if="resume && view === 'overview'" class="resume" :to="resume.path" data-home-resume>
      Continue in {{ resume.name }} <Icon name="chevron-right" :size="12" />
    </RouterLink>
    <template v-if="view === 'overview'">
      <DashOverview />
      <section v-if="signedOut" class="dash join" aria-label="Join Arrow"><YouPage embedded /></section>
    </template>
    <DashProject v-else-if="view === 'project' && dashProject" :key="dashProject.id" :project="dashProject" />
    <YouPage v-else-if="view === 'you'" embedded />
    <WorkPage v-else-if="view === 'work'" embedded />
    <DashSection v-else :view="view" />
  </div>
</template>

<style scoped>
.home { position: relative; padding: 26px 32px 48px; max-width: 1240px; }
.home.flush { padding: 0 0 32px; max-width: none; }
.join { margin: 0 32px; }
/* Inside the corner of the Overview's colour card. */
.resume { position: absolute; z-index: 1; top: 24px; right: 32px; display: inline-flex; align-items: center; gap: 4px; color: var(--fg-2); font-size: var(--text-sm); text-decoration: none; }
.resume:hover { color: var(--fg); }
.dash { margin-top: 32px; padding-top: 24px; border-top: 1px solid var(--border-soft); }
@media (max-width: 767px) { .home { padding: 16px var(--gutter) 32px; } .resume { position: static; margin-bottom: 8px; } .flush .resume { margin: 12px var(--gutter) 0; } }
</style>
