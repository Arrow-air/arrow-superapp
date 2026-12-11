<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { renderMarkdown } from './markdown';

// Written Markdown, shown formatted and sanitized (lib/markdown.ts). With
// collapse set (in px), text much taller than that opens folded, with a
// button to read it all.
const props = withDefaults(defineProps<{ text: string; shift?: number; collapse?: number; more?: string }>(), {
  shift: 1, collapse: 0, more: 'Read it all',
});
const html = computed(() => renderMarkdown(props.text, props.shift));
const el = ref<HTMLElement | null>(null);
const tall = ref(false);
const open = ref(false);
// Fold only when it saves real room: well past the limit, not a line or two.
function measure() { if (el.value && props.collapse) tall.value = el.value.scrollHeight > props.collapse + 160; }
let ro: ResizeObserver | null = null;
onMounted(() => {
  measure();
  if (props.collapse && typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(el.value!); }
});
onBeforeUnmount(() => ro?.disconnect());
watch(html, () => nextTick(measure));
const folded = computed(() => tall.value && !open.value);
</script>

<template>
  <div class="md-wrap" :class="{ folded }">
    <!-- eslint-disable-next-line vue/no-v-html -- sanitized by renderMarkdown (markdown-it without HTML, then DOMPurify) -->
    <div ref="el" class="md" :style="folded ? { maxHeight: `${collapse}px` } : undefined" data-md v-html="html"></div>
    <button v-if="tall" class="md-more" type="button" :aria-expanded="open" data-md-more @click="open = !open">{{ open ? 'Show less' : more }}</button>
  </div>
</template>

<style>
/* Not scoped: the HTML comes from v-html. Everything is under .md. */
.md { color: var(--fg-2); font-size: var(--text-nav); line-height: 1.6; overflow-wrap: anywhere; }
.md > :first-child { margin-top: 0; }
.md > :last-child { margin-bottom: 0; }
.md p { margin: 0 0 0.8em; }
.md h2, .md h3, .md h4, .md h5, .md h6 { margin: 1.6em 0 0.4em; color: var(--fg); font-weight: 600; line-height: 1.35; letter-spacing: 0.1px; }
.md h2 { font-size: 1.3em; }
.md h3 { font-size: 1.15em; }
.md h4 { font-size: 1.02em; }
.md h5, .md h6 { font-size: 0.95em; color: var(--fg-2); }
.md strong { color: var(--fg); font-weight: 600; }
.md a { color: var(--indigo-11); text-decoration: underline; text-decoration-color: var(--indigo-a6, currentColor); text-underline-offset: 2px; }
.md a:hover { text-decoration-color: currentColor; }
.md .md-host { color: var(--fg-muted); font-size: 0.88em; }
.md ul, .md ol { margin: 0 0 0.8em; padding-left: 1.5em; }
.md li > p { margin: 0 0 0.4em; }
.md li + li { margin-top: 0.2em; }
.md li > ul, .md li > ol { margin: 0.2em 0 0; }
.md blockquote { margin: 0 0 0.8em; padding: 0.1em 0 0.1em 0.9em; border-left: 3px solid var(--slate-a5); color: var(--fg-muted); }
.md code { padding: 0.1em 0.35em; border-radius: 4px; background: var(--slate-a3); color: var(--fg); font-family: var(--font-mono); font-size: 0.88em; }
.md pre { margin: 0 0 0.8em; padding: 10px 12px; border: 1px solid var(--slate-a3); border-radius: 8px; background: var(--slate-a2); overflow-x: auto; }
.md pre code { padding: 0; background: none; white-space: pre; overflow-wrap: normal; }
.md hr { margin: 1.4em 0; border: 0; border-top: 1px solid var(--slate-a4); }
.md img { max-width: 100%; height: auto; border-radius: 6px; vertical-align: middle; }
.md .md-table { margin: 0 0 0.8em; max-width: 100%; overflow-x: auto; }
.md table { border-collapse: collapse; font-size: 0.95em; line-height: 1.45; }
.md th, .md td { padding: 5px 10px; border: 1px solid var(--slate-a4); text-align: left; vertical-align: top; overflow-wrap: normal; }
.md th { background: var(--slate-a2); color: var(--fg); font-weight: 600; }
.md .al-c { text-align: center; }
.md .al-r { text-align: right; }
.md del, .md s { color: var(--fg-muted); }
.md-wrap.folded .md { overflow: hidden; -webkit-mask-image: linear-gradient(to bottom, #000 75%, transparent); mask-image: linear-gradient(to bottom, #000 75%, transparent); }
.md-more { margin-top: 6px; padding: 0; border: 0; background: none; color: var(--indigo-11); font: inherit; font-size: var(--text-sm); font-weight: 500; cursor: pointer; }
.md-more:hover { text-decoration: underline; }
</style>
