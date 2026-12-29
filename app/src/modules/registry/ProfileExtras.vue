<script setup lang="ts">
// The optional parts of a profile, on the dashboard rather than at the end of
// Join (Gavin, Dec 29). Only what's still missing, and gone once they hide it.
import { computed } from 'vue';
import Icon from '../../frame/Icon.vue';
import type { Person } from '../../lib/registry';
import type { StepId } from './join';
import { useTick } from './you';

const props = defineProps<{ me: Person | null }>();
const hidden = useTick('extras-hidden');
const missing = computed<{ step: StepId; label: string; hint: string }[]>(() => {
  const m = props.me, pr = m?.profile;
  if (!m || !pr?.finished_at) return [];
  return [
    { step: 'story' as const, label: 'Something you\'ve built', hint: 'The part the team reads closest', has: !!pr.story?.trim() },
    { step: 'links' as const, label: 'Links to your work', hint: 'So we can see what you\'ve done', has: !!pr.links?.length },
    { step: 'place' as const, label: 'Place and tools', hint: 'Finds builds near you', has: !!(m.country || pr.tools?.length) },
    { step: 'time' as const, label: 'Time', hint: 'So we only suggest work that fits', has: !!(pr.hours || pr.availability) },
    { step: 'visibility' as const, label: 'Map and privacy', hint: 'You\'re off the map until you turn it on', has: m.map !== 'off' },
  ].filter((x) => !x.has);
});
</script>

<template>
  <section v-if="missing.length && !hidden" class="more" aria-labelledby="more-h" data-extras>
    <div class="top"><h3 id="more-h">Add more to your profile</h3><span>Optional. It helps us match you with work.</span><button type="button" data-extras-hide @click="hidden = true">Hide</button></div>
    <div class="set">
      <RouterLink v-for="x in missing" :key="x.step" :to="{ path: '/join', query: { step: x.step } }" :title="x.hint" :data-extra="x.step">{{ x.label }}<Icon name="chevron-right" :size="12" /></RouterLink>
    </div>
  </section>
</template>

<style scoped>
.more { display: flex; flex-direction: column; }
.top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; }
h3 { margin: 0; color: var(--fg); font-size: var(--text-md); font-weight: 600; }
.top span { flex: 1; min-width: 0; color: var(--fg-muted); font-size: var(--text-base); }
button { padding: 2px 0; border: 0; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); cursor: pointer; }
button:hover { color: var(--fg); text-decoration: underline; }
.pane > .more.more[aria-labelledby] { gap: 10px; }
.set { display: flex; flex-wrap: wrap; gap: 8px; }
a { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 10px 0 13px; border-radius: 999px; background: color-mix(in srgb, var(--fg) 9%, transparent); color: var(--fg); font-size: var(--text-base); font-weight: 500; text-decoration: none; }
a:hover { background: color-mix(in srgb, var(--fg) 16%, transparent); }
:is(a, button):focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style>
