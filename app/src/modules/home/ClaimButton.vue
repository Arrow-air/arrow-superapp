<script setup lang="ts">
import { computed, onMounted } from 'vue';
import Avatar from '../threads/Avatar.vue';
import { person } from '../threads/store';
import { remote } from '../../lib/backend';
import { DEMO_AVATAR } from '../../frame/account';
import { myLook } from '../../frame/me';
import { claim, claimOf, mine, release, timeLeft, type ClaimKind } from './claims';

// "I'll take this" on one piece of shared upkeep (modules/home/claims.ts).
// Free: a quiet button. Yours: your picture, the time left, and Let go.
// Someone else's: their picture and name, so nobody doubles up.
// `compact` shows only who's on it, for the Overview's cards.
const props = defineProps<{ kind: ClaimKind; refId: string; compact?: boolean; title?: string; project?: string; url?: string }>();
// Done it? Log it on the Work board (Gavin, Dec 14), as upkeep, already titled.
const VERB: Record<ClaimKind, string> = { thread: 'Answered', support: 'Answered', review: 'Reviewed' };
// The entry carries where it came from (ref, url, from), so this button links to it and it isn't logged twice (Gavin, Dec 15).
const logTo = computed(() => ({ path: '/', query: {
  s: 'work', log: props.kind, title: `${VERB[props.kind]} ${props.title ?? props.refId}`, ref: props.refId,
  ...(props.title ? { from: props.title } : {}), ...(props.url ? { url: props.url } : {}), ...(props.project ? { in: props.project } : {}),
} }));
// Logged already: the entry, whoever logged it, in place of the claim.
const entry = computed(() => entryFor(props.kind, props.refId));
onMounted(() => { if (canPost.value) void loadWork(); });
const c = computed(() => claimOf(props.kind, props.refId));
const isMine = computed(() => mine(c.value));
const who = computed(() => (c.value ? person(c.value.by)?.name ?? 'Someone' : ''));
import { entryFor, loadWork, canPost } from '../growth/work';
</script>

<template>
  <span v-if="entry" class="clm on logged" :data-claim="`${kind}:${refId}`" data-claim-state="logged" :title="`Logged on the Work board as ${entry.id}: ${entry.title}`">
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
    <RouterLink v-if="canPost" :to="{ path: '/', query: { s: 'work', work: entry.id } }" data-claim-entry>{{ compact ? entry.id : `Logged as ${entry.id}` }}</RouterLink>
    <span v-else>Logged</span>
  </span>
  <span v-else-if="isMine" class="clm on mine" :data-claim="`${kind}:${refId}`" data-claim-state="mine">
    <img v-if="!remote && !myLook" class="pic" :src="DEMO_AVATAR" alt="" /><Avatar v-else id="me" :size="16" />
    <span>You're on it<template v-if="!compact"> · {{ timeLeft(c!) }}</template></span>
    <RouterLink v-if="!compact && canPost" class="let" :to="logTo" data-claim-log>Log it</RouterLink>
    <button v-if="!compact" type="button" class="let" @click="release(kind, refId)">Let go</button>
  </span>
  <span v-else-if="c" class="clm on" :data-claim="`${kind}:${refId}`" data-claim-state="taken" :title="`${who} claimed this; ${timeLeft(c)}`">
    <Avatar :id="c.by" :size="16" />
    <span>{{ who }} is on it<template v-if="!compact"> · {{ timeLeft(c) }}</template></span>
  </span>
  <button v-else-if="!compact" type="button" class="clm take" :data-claim="`${kind}:${refId}`" data-claim-state="free" title="Claim it for three days so nobody doubles up" @click="claim(kind, refId)">
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
    I'll take this
  </button>
</template>

<style scoped>
.clm { display: inline-flex; align-items: center; gap: 6px; flex: none; height: 26px; padding: 0 9px; border-radius: 8px; font: inherit; font-size: var(--text-sm); font-weight: 500; white-space: nowrap; }
.take { border: 1px solid var(--slate-a5); background: none; color: var(--fg-2); cursor: pointer; }
.take:hover { border-color: var(--slate-a7); background: var(--slate-a3); color: var(--fg); }
.take:focus-visible, .let:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.on { padding-left: 4px; background: var(--slate-a3); color: var(--fg-2); }
.mine { background: color-mix(in oklab, var(--jade-9) 16%, transparent); color: var(--jade-11); }
.logged { padding-left: 8px; background: color-mix(in oklab, var(--indigo-9) 16%, transparent); color: var(--indigo-11); }
.logged a { color: inherit; text-decoration: none; }
.logged a:hover { text-decoration: underline; }
.pic { width: 16px; height: 16px; border-radius: 50%; object-fit: cover; }
.let { margin-left: 2px; padding: 0 0 0 8px; border: 0; border-left: 1px solid color-mix(in oklab, var(--jade-9) 35%, transparent); background: none; color: inherit; font: inherit; cursor: pointer; opacity: 0.85; }
.let:hover { opacity: 1; text-decoration: underline; }
a.let { text-decoration: none; }
</style>
