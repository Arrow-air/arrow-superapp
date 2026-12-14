<script setup lang="ts">
import { computed } from 'vue';
import Markdown from '../../lib/Markdown.vue';
import Icon from '../../frame/Icon.vue';
import { shortDate, type Task } from '../../data/quiver';
import { arrowShort, toArrow, usd, rateNote } from './dash';
import { usePrices } from '../../lib/prices';

// A bounty or task in the peek panel (Gavin, Dec 14: "the right-hand slide-in
// pane should appear showing at least a preview of the GitHub content it's
// linking to"). The facts first (reward in ARROW, due, done when), then the
// issue's own text from the build-time GitHub snapshot, then the issue itself.
const props = defineProps<{ item: Task; id: string }>();
usePrices();
const t = computed(() => props.item);

// The issue opens with the task board's row as a table; the facts above say
// the same, so the text starts after it.
const text = computed(() => (t.value.body ?? '').replace(/^\*\*Task board row[^\n]*\n+(\|[^\n]*\n?)+\n*/, '').trim());
const due = computed(() => t.value.deadline?.split(/\. | \(/)[0] ?? null);
const dueMore = computed(() => {
  const d = t.value.deadline ?? '';
  const rest = d.slice((due.value ?? '').length).replace(/^[.\s(]+/, '').replace(/\)$/, '').trim();
  return rest || null;
});
</script>

<template>
  <div class="detail tp" :data-task-peek="t.id">
    <h2 class="t">{{ t.title }}</h2>
    <p class="meta">
      <span v-if="t.claimable" class="claim">Claimable</span>
      <span>Issue #{{ t.number }}</span>
      <span v-if="t.comments">{{ t.comments }} {{ t.comments === 1 ? 'comment' : 'comments' }}</span>
      <span>Updated {{ shortDate(t.updatedAt) }}</span>
    </p>

    <div v-if="t.priceUsd" class="reward" :title="rateNote">
      <b>{{ arrowShort(toArrow(t.priceUsd)) }}</b><small>ARROW</small>
      <span>≈ {{ usd(t.priceUsd) }}</span>
    </div>

    <dl class="spec">
      <template v-if="due"><dt>Due</dt><dd>{{ due }}<span v-if="dueMore" class="sub">{{ dueMore }}</span></dd></template>
      <template v-if="t.doneWhen"><dt>Done when</dt><dd>{{ t.doneWhen }}</dd></template>
      <template v-if="t.owner"><dt>Who</dt><dd>{{ t.owner }}</dd></template>
      <template v-if="t.fundingText"><dt>Funded by</dt><dd>{{ t.fundingText }}</dd></template>
    </dl>

    <section v-if="text" class="gh" aria-label="On GitHub">
      <header class="ghh"><Icon name="github" :size="13" /> From the issue on GitHub</header>
      <Markdown :text="text" :shift="2" :collapse="520" more="Read the whole issue" />
    </section>

    <a class="open" :href="t.url" target="_blank" rel="noopener" data-task-github>
      <Icon name="github" :size="14" /> Open issue #{{ t.number }} on GitHub<template v-if="t.comments"> · {{ t.comments }} {{ t.comments === 1 ? 'comment' : 'comments' }}</template>
    </a>
  </div>
</template>

<style scoped>
.detail { padding: 22px 32px 48px; max-width: 720px; }
.t { margin: 0 0 8px; color: var(--fg); font-size: var(--page-title); font-weight: 600; line-height: 1.3; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.claim { padding: 1px 7px; border-radius: 6px; background: color-mix(in oklab, var(--jade-9) 16%, transparent); color: var(--jade-11); font-weight: 500; }
.reward { display: flex; align-items: baseline; gap: 6px; margin: 18px 0 0; }
.reward b { color: var(--fg); font-size: 28px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.reward small { color: var(--fg-muted); font-size: var(--text-sm); font-weight: 600; letter-spacing: 0.02em; }
.reward span { margin-left: 4px; color: var(--fg-muted); font-size: var(--text-base); }
.spec { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 16px 0 0; padding: 12px 14px; border: 1px solid var(--slate-a4); border-radius: 10px; background: var(--slate-a2); font-size: var(--text-base); }
.spec dt { color: var(--fg-muted); }
.spec dd { margin: 0; color: var(--fg-2); line-height: 1.45; }
.sub { display: block; margin-top: 2px; color: var(--fg-muted); font-size: var(--text-sm); }
.gh { margin: 22px 0 0; padding-top: 16px; border-top: 1px solid var(--slate-a4); }
.ghh { display: flex; align-items: center; gap: 6px; margin: 0 0 10px; color: var(--fg-muted); font-size: var(--text-sm); font-weight: 500; }
.open { display: inline-flex; align-items: center; gap: 7px; height: 32px; margin-top: 18px; padding: 0 12px; border: 1px solid var(--slate-a5); border-radius: 8px; color: var(--fg-2); font-size: var(--text-base); font-weight: 500; text-decoration: none; }
.open:hover { border-color: var(--slate-a7); background: var(--slate-a2); color: var(--fg); }
</style>
