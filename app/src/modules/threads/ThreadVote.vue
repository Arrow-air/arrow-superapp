<script setup lang="ts">
import { computed } from 'vue';
import type { Thread } from './data';
import { isOpen, myThreadVote, threadScore, voteThread } from './store';

// Up and down on the thread itself, Reddit style: the same arrows as the
// comments, weighted the same way. Locked once the thread is decided or declined.
const props = defineProps<{ thread: Thread; size?: 'sm' | 'md' }>();
const open = computed(() => isOpen(props.thread));
const n = computed(() => props.thread.threadVotes?.length ?? 0);
</script>

<template>
  <div class="tv" :class="size ?? 'md'" role="group" aria-label="Vote on this thread" @click.stop>
    <button class="v up" type="button" :aria-pressed="myThreadVote(thread) === 1" :disabled="!open" aria-label="Upvote thread" @click="voteThread(thread, 1)">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M15.79 11.84a.71.71 0 0 1-.66.44H.87a.71.71 0 0 1-.5-1.22l7.13-7.13a.71.71 0 0 1 1 0l7.13 7.13a.71.71 0 0 1 .16.78Z" /></svg>
    </button>
    <span class="n mono" :title="`Weighted score of the thread, from ${n} ${n === 1 ? 'vote' : 'votes'}`">{{ threadScore(thread) }}</span>
    <button class="v down" type="button" :aria-pressed="myThreadVote(thread) === -1" :disabled="!open" aria-label="Downvote thread" @click="voteThread(thread, -1)">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M15.63 4.94 8.5 12.07a.71.71 0 0 1-1 0L.37 4.94A.71.71 0 0 1 .87 3.72h14.26a.71.71 0 0 1 .5 1.22Z" /></svg>
    </button>
  </div>
</template>

<style scoped>
.tv { display: flex; flex-direction: column; align-items: center; flex: none; }
.md { width: 32px; }
.sm { width: 26px; }
.v { display: grid; place-items: center; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--fg-faint); cursor: pointer; transition: background-color 120ms, color 120ms; }
.md .v { width: 28px; height: 22px; }
.sm .v { width: 24px; height: 18px; }
.v svg { fill: currentColor; }
.md .v svg { width: 14px; height: 14px; }
.sm .v svg { width: 12px; height: 12px; }
.v:hover:not(:disabled) { background: var(--slate-a3); color: var(--fg); }
/* Voted: the caret and the score take the colour, no tile (Gavin, Dec 11). */
.v.up[aria-pressed='true'] { color: var(--indigo-11); }
.v.down[aria-pressed='true'] { color: var(--red-11); }
.tv:has(.up[aria-pressed='true']) .n { color: var(--indigo-11); }
.tv:has(.down[aria-pressed='true']) .n { color: var(--red-11); }
.v:disabled { cursor: default; opacity: 0.45; }
.v:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.n { padding: 0; font-weight: 500; line-height: 1.2; color: var(--fg-2); }
.md .n { font-size: var(--text-nav); }
.sm .n { font-size: var(--text-sm); }
.mono { font-family: var(--font-mono); }
</style>
