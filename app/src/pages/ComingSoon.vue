<script setup lang="ts">
// The one page of an app that isn't built yet (projects/later/nav.ts).
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { findProject } from '../frame/nav';
import Icon from '../frame/Icon.vue';

const route = useRoute();
const p = computed(() => findProject(String(route.params.project)));
</script>

<template>
  <div v-if="p" class="view soon" data-coming-soon>
    <span class="tile"><Icon :name="p.icon" :size="22" /></span>
    <h1 class="view-title">{{ p.label }}</h1>
    <p class="muted">{{ p.label }} is on its way into the superapp. Its pages will show here when they're ready.</p>
    <a class="link" href="https://github.com/Arrow-air/arrow-superapp/issues/new" target="_blank" rel="noopener">Suggest what it should have</a>
  </div>
</template>

<style scoped>
.soon { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; max-width: 520px; padding-top: 48px; }
.tile { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--indigo-a3); color: var(--indigo-11); }
.soon p { margin: 0; line-height: 1.6; }
.link { color: var(--link); font-size: var(--text-base); }
</style>
