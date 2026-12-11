<script setup lang="ts">
// A status as a 7 px dot and its label (STYLE.md: status is a dot, not
// coloured text). Tones: versions (upcoming, current, previous,
// unmaintained), stages (flown, prototype, reference, specified) or neutral.
export type Tone = 'upcoming' | 'current' | 'previous' | 'unmaintained' | 'flown' | 'prototype' | 'reference' | 'specified' | 'neutral';
defineProps<{ tone: Tone; label?: string }>();
</script>

<template>
  <span class="stage" :data-tone="tone"><i aria-hidden="true"></i><template v-if="label">{{ label }}</template><slot /></span>
</template>

<style scoped>
.stage { display: inline-flex; align-items: center; gap: 6px; color: var(--fg-muted); font-size: var(--text-sm); white-space: nowrap; }
i { width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--fg-faint); }
[data-tone='upcoming'] i { background: var(--status-upcoming); }
[data-tone='current'] i, [data-tone='flown'] i { background: var(--status-current); }
[data-tone='previous'] i { background: var(--status-previous); }
[data-tone='unmaintained'] i { background: var(--status-unmaintained); }
[data-tone='prototype'] i { background: var(--indigo-9); }
[data-tone='reference'] i { background: var(--amber-9); }
</style>
