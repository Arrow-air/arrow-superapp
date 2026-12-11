<script setup lang="ts">
import { canDelete } from './store';
import type { Thread } from './data';
import { confirmingDelete } from './threadPeek';

// The thread peek's own header button: delete, for its author or a lead.
defineProps<{ item: Thread; id: string }>();
</script>

<template>
  <button v-if="canDelete(item)" class="ic" type="button" title="Delete thread" aria-label="Delete thread" :aria-pressed="confirmingDelete" @click="confirmingDelete = !confirmingDelete">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4" /></svg>
  </button>
</template>
