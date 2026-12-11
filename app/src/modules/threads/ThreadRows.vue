<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import StatusIcon from './StatusIcon.vue';
import ThreadVote from './ThreadVote.vue';
import Icon from '../../frame/Icon.vue';
import { threadTypes, typeStyle } from './types';
import type { Thread } from './data';
import { ago, liveComments, standing, threadScore, myThreadVote } from './store';
import { zoneIcon, zoneLabel } from '../../frame/nav';
import type { IconName } from '../../frame/icons';
import { partLabel } from '../../projects/parts';
import { boardById } from '../../data/pcbs';

// Threads as full-width rows: status, title, where it stands, activity.
// Clicking a row opens the thread panel over the current page (?thread=),
// the same panel everywhere, so you never leave where you are.
// `quiet` (the next-version page, Gavin Dec 10): no status ring while a thread
// still needs input, the vote arrows faded until it has votes or you hover, and
// the kind named only when it's about a part.
defineProps<{ threads: Thread[]; showZone?: boolean; quiet?: boolean }>();
// A thread nobody has answered yet shows the opening of its question, so the
// row has something to read, and an invitation in place of "No comments yet"
// (Gavin, Dec 11: "so ignorable right now").
const unanswered = (t: Thread) => !t.settled && liveComments(t).length === 0;
const excerpt = (t: Thread) => (t.body ?? '').replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim();
// A thread about a part is named by the part, with the part's own icon in
// grey: a chip for a board, else its area's icon. The type icon (a green "?"
// for a question) next to a part's name read as "something's unknown about
// the battery" (Gavin, Dec 11).
const isBoard = (t: Thread) => !!t.pcb || /\bPCB$/.test(partLabel(t.part ?? '') ?? '');
const partIcon = (t: Thread): IconName => (isBoard(t) ? 'chip' : (zoneIcon(t.zone) as IconName | undefined) ?? 'box');
const untouched = (t: Thread) => threadScore(t) === 0 && !myThreadVote(t) && !(t.threadVotes?.length);
const route = useRoute();
const router = useRouter();
const open = (id: string) => router.replace({ query: { ...route.query, thread: id } });
</script>

<template>
  <ul class="rows" :class="{ quiet }">
    <li v-for="t in threads" :key="t.id" class="li" :class="{ untouched: untouched(t), talked: liveComments(t).length > 0, 'trend-up': threadScore(t) > 0, 'trend-down': threadScore(t) < 0 }">
      <ThreadVote :thread="t" size="sm" class="rv" />
      <button
        type="button"
        class="row"
        :data-thread="t.id"
        :aria-current="route.query.thread === t.id ? 'true' : undefined"
        @click="open(t.id)"
      >
        <StatusIcon v-if="!quiet || standing(t).status !== 'needs'" :status="standing(t).status" :override="t.settled?.override" :size="14" />
        <span class="main">
          <span class="title">{{ t.title }}</span>
          <span v-if="unanswered(t) && excerpt(t)" class="ex">{{ excerpt(t) }}</span>
          <span class="meta">
            <!-- What kind of thread, in its colour; named by its part when it is about one. -->
            <template v-if="t.pcb || t.part"><span class="tp part"><Icon :name="partIcon(t)" :size="11" />
              <template v-if="t.pcb">{{ boardById(t.pcb.board)?.short }} {{ t.pcb.ref }}</template>
              <template v-else>{{ partLabel(t.part!) ?? t.part }}</template>
            </span><span class="dot">·</span></template>
            <template v-else-if="!quiet || t.type !== 'question'"><span class="tp" :style="typeStyle(t.type)" :title="threadTypes[t.type].label"><Icon :name="threadTypes[t.type].icon" :size="11" />{{ threadTypes[t.type].label }}</span><span class="dot">·</span></template>
            <template v-if="showZone"><span class="zone">{{ zoneLabel(t.zone) }}</span><span class="dot">·</span></template>
            <span v-if="unanswered(t)" class="invite">Be the first to weigh in →</span>
            <span v-else :class="{ decided: t.settled }">{{ standing(t).text }}</span>
          </span>
        </span>
        <span class="time">{{ ago(t.activeAt) }}</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.rows { margin: 0; padding: 0; list-style: none; }
.li { display: flex; align-items: stretch; }
.rows li + li { border-top: 1px solid var(--slate-a3); }
/* The vote sits in its own gutter: a faint full-height column with a
   hairline edge, so it doesn't run into the title (Gavin, Dec 11). */
.li .rv { width: 40px; align-self: stretch; justify-content: flex-start; padding-top: 11px; background: var(--slate-a2); border-right: 1px solid var(--slate-a3); }
.row {
  display: flex; align-items: flex-start; gap: 12px; flex: 1; min-width: 0; padding: 11px 12px 11px 14px;
  border: 0; border-radius: 0; background: none;
  text-align: left; color: inherit; font: inherit; cursor: pointer; transition: background-color 120ms;
}
.li:hover { background: var(--slate-a2); }
.li:has(.row[aria-current='true']) { background: var(--slate-a3); }
.row:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--focus-ring); }
.row :deep(.st) { margin-top: 3px; flex: none; }
.main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.title { color: var(--fg); font-size: var(--text-nav); font-weight: 500; line-height: 1.4; }
.meta { display: flex; flex-wrap: wrap; align-items: center; font-size: var(--text-sm); line-height: 18px; color: var(--fg-muted); }
.zone { color: var(--fg-2); }
.tp { display: inline-flex; align-items: center; gap: 5px; color: var(--fg-2); }
.tp :deep(svg) { flex: none; color: var(--tfg); }
.tp.part :deep(svg) { color: var(--fg-muted); }
.decided { color: var(--jade-11); }
.dot { margin: 0 6px; color: var(--fg-faint); }
/* Quiet: untouched threads step back; the arrows show on hover. */
.quiet .untouched .rv > * { opacity: 0.3; transition: opacity 120ms; }
.quiet .li:hover .rv > *, .quiet .rv:focus-within > * { opacity: 1; }
/* Which way the thread is going, by the sign of its score: a faint wash on
   the gutter. Your own vote shows on the caret and number (Gavin, Dec 11). */
.li.trend-up .rv { background-image: linear-gradient(color-mix(in srgb, var(--indigo-9) 6%, transparent), color-mix(in srgb, var(--indigo-9) 6%, transparent)); }
.li.trend-down .rv { background-image: linear-gradient(color-mix(in srgb, var(--red-9) 6%, transparent), color-mix(in srgb, var(--red-9) 6%, transparent)); }
/* Unanswered: the question's opening line, then the invitation. */
.ex { font-size: var(--text-sm); line-height: 1.45; color: var(--fg-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.invite { color: var(--accent-text, var(--accent)); }
.li:hover .invite { text-decoration: underline; text-underline-offset: 2px; }
.quiet .talked .meta { color: var(--fg-2); }
.time { flex: none; margin-top: 2px; font-size: var(--text-sm); color: var(--fg-faint); }
</style>
