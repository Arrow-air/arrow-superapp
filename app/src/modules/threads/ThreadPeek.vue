<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import ThreadDetail from './ThreadDetail.vue';
import { deleteThread, state } from './store';
import type { Thread } from './data';
import { confirmingDelete as confirming } from './threadPeek';

// A thread in the peek panel: the delete confirmation (from the header's
// button), then the thread.
const props = defineProps<{ item: Thread; id: string }>();
const route = useRoute();
const router = useRouter();
const reason = ref('');
const isLead = computed(() => state.role === 'lead');
watch(() => props.id, () => { confirming.value = false; reason.value = ''; });
function remove() {
  deleteThread(props.item, reason.value.trim());
  confirming.value = false;
  reason.value = '';
  const { thread: _drop, ...rest } = route.query;
  router.replace({ query: rest });
}
</script>

<template>
  <form v-if="confirming" class="confirm" @submit.prevent="remove">
    <p>Delete {{ item.id }}? It disappears for everyone{{ isLead ? '' : '. You can do this until someone else joins in' }}.</p>
    <div class="c-row">
      <input v-model="reason" :placeholder="isLead ? 'Why: spam, duplicate, off-topic' : 'Why (optional)'" aria-label="Reason for deleting" autofocus />
      <button class="danger" type="submit">Delete thread</button>
      <button class="cancel" type="button" @click="confirming = false">Cancel</button>
    </div>
  </form>
  <ThreadDetail :thread="item" />
</template>

<style scoped>
.confirm { padding: 10px 20px 12px; border-bottom: 1px solid var(--red-a5, var(--slate-a4)); background: var(--red-a2, var(--slate-a2)); }
.confirm p { margin: 0 0 8px; font-size: var(--text-base); color: var(--fg-2); }
.c-row { display: flex; gap: 6px; }
.c-row input { flex: 1; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--surface); color: var(--fg); font: inherit; font-size: var(--text-base); outline: none; }
.danger { height: 30px; padding: 0 12px; border: 0; border-radius: 8px; background: var(--red-9); color: #fff; font: inherit; font-size: var(--text-base); font-weight: 500; cursor: pointer; }
.cancel { height: 30px; padding: 0 10px; border: 0; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); cursor: pointer; }
</style>
