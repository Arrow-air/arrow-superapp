<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import Markdown from './Markdown.vue';

// A Markdown box: Write and Preview, a few formatting buttons (and ⌘B, ⌘I,
// ⌘K), and a short guide. The preview is exactly what the page will show
// (lib/markdown.ts). ⌘/Ctrl+Enter submits, Esc cancels; the buttons that send
// or cancel go in the actions slot.
const props = withDefaults(defineProps<{
  modelValue: string; label: string; rows?: number; placeholder?: string; maxlength?: number; shift?: number; autofocus?: boolean; compact?: boolean;
}>(), { rows: 8, placeholder: '', maxlength: undefined, shift: 1, autofocus: false, compact: false });
const emit = defineEmits<{ 'update:modelValue': [v: string]; submit: []; cancel: [] }>();
const tab = ref<'write' | 'preview'>('write');
const ta = ref<HTMLTextAreaElement | null>(null);

// Replace [a, b) with text and select [s, e) after: through the browser's own
// editing when it can, so undo still works; by hand otherwise.
function replace(a: number, b: number, text: string, s: number, e: number) {
  const el = ta.value;
  if (!el) return;
  el.focus();
  el.setSelectionRange(a, b);
  let done = false;
  try { done = document.execCommand('insertText', false, text); } catch { done = false; }
  if (!done || el.value !== props.modelValue.slice(0, a) + text + props.modelValue.slice(b)) {
    const v = props.modelValue.slice(0, a) + text + props.modelValue.slice(b);
    el.value = v;
    emit('update:modelValue', v);
  }
  void nextTick(() => { el.focus(); el.setSelectionRange(s, e); });
}
function sel() { const el = ta.value!; return { a: el.selectionStart, b: el.selectionEnd, v: props.modelValue }; }
function wrap(before: string, after: string, filler: string) {
  const { a, b, v } = sel();
  const inner = v.slice(a, b) || filler;
  replace(a, b, before + inner + after, a + before.length, a + before.length + inner.length);
}
function link() {
  const { a, b, v } = sel();
  const words = v.slice(a, b) || 'words';
  const out = `[${words}](https://)`;
  const at = a + words.length + 3;
  replace(a, b, out, at, at + 8);
}
function code() {
  const { a, b, v } = sel();
  const inner = v.slice(a, b);
  if (inner.includes('\n')) {
    const lead = a > 0 && v[a - 1] !== '\n' ? '\n' : '';
    replace(a, b, `${lead}\`\`\`\n${inner}\n\`\`\`\n`, a + lead.length + 4, a + lead.length + 4 + inner.length);
  } else wrap('`', '`', 'code');
}
// Each selected line gets the prefix (a numbered list counts up); if every line has it, it comes off.
function lines(prefix: (i: number) => string, match: RegExp) {
  const { a, b, v } = sel();
  const start = v.lastIndexOf('\n', a - 1) + 1;
  let end = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b);
  if (end < 0) end = v.length;
  const block = v.slice(start, end).split('\n');
  const on = block.every((l) => match.test(l));
  const out = block.map((l, i) => (on ? l.replace(match, '') : prefix(i) + l)).join('\n');
  replace(start, end, out, start, start + out.length);
}
const tools = [
  { id: 'bold', label: 'Bold (⌘B)', run: () => wrap('**', '**', 'bold') },
  { id: 'italic', label: 'Italic (⌘I)', run: () => wrap('_', '_', 'italic') },
  { id: 'heading', label: 'Heading', run: () => lines(() => '## ', /^#{1,6} /) },
  { id: 'list', label: 'List', run: () => lines(() => '- ', /^[-*+] /) },
  { id: 'numbered', label: 'Numbered list', run: () => lines((i) => `${i + 1}. `, /^\d+\. /) },
  { id: 'quote', label: 'Quote', run: () => lines(() => '> ', /^> ?/) },
  { id: 'code', label: 'Code', run: code },
  { id: 'link', label: 'Link (⌘K)', run: link },
] as const;
function keys(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key === 'Enter') { e.preventDefault(); emit('submit'); return; }
  if (e.key === 'Escape') { emit('cancel'); return; }
  if (!mod || e.altKey || e.shiftKey) return;
  const k = e.key.toLowerCase();
  if (k === 'b') { e.preventDefault(); tools[0].run(); } else if (k === 'i') { e.preventDefault(); tools[1].run(); } else if (k === 'k') { e.preventDefault(); link(); }
}
function show(t: 'write' | 'preview') {
  tab.value = t;
  if (t === 'write') void nextTick(() => ta.value?.focus());
}
defineExpose({ focus: () => show('write') });
// A box that opens on a click (Reply, Edit) takes the cursor; the autofocus attribute only works on page load.
onMounted(() => { if (props.autofocus) ta.value?.focus(); });
</script>

<template>
  <div class="mde" :class="{ compact }" data-md-editor>
    <div class="mde-head">
      <div class="mde-tabs" role="tablist" :aria-label="label">
        <button type="button" role="tab" :aria-selected="tab === 'write'" data-md-write @click="show('write')">Write</button>
        <button type="button" role="tab" :aria-selected="tab === 'preview'" data-md-preview @click="show('preview')">Preview</button>
      </div>
      <div v-show="tab === 'write'" class="mde-tools" role="toolbar" aria-label="Formatting">
        <button v-for="t in tools" :key="t.id" type="button" class="mde-tool" :title="t.label" :aria-label="t.label" :data-md-tool="t.id" @mousedown.prevent @click="t.run()">
          <b v-if="t.id === 'bold'">B</b>
          <i v-else-if="t.id === 'italic'" class="it">I</i>
          <span v-else-if="t.id === 'heading'" class="h">H</span>
          <svg v-else viewBox="0 0 16 16" aria-hidden="true">
            <template v-if="t.id === 'list'"><circle cx="3" cy="4.5" r="1" /><circle cx="3" cy="8" r="1" /><circle cx="3" cy="11.5" r="1" /><path d="M6 4.5h7M6 8h7M6 11.5h7" /></template>
            <template v-else-if="t.id === 'numbered'"><path d="M2.5 3.5h1v3M2.5 6.5h2M6 4.5h7M6 8h7M6 11.5h7M2.4 9.6c.3-.5 1.8-.6 1.8.3 0 .8-1.9 1.4-1.9 2.4h2" /></template>
            <template v-else-if="t.id === 'quote'"><path d="M3 4v8M6 5h7M6 8h7M6 11h5" /></template>
            <template v-else-if="t.id === 'code'"><path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5" /></template>
            <template v-else><path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.7.7M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.7-.7" /></template>
          </svg>
        </button>
      </div>
    </div>
    <textarea
      v-show="tab === 'write'"
      ref="ta"
      :value="modelValue"
      :rows="rows"
      :placeholder="placeholder"
      :maxlength="maxlength"
      :aria-label="label"
      :autofocus="autofocus"
      data-md-input
      @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      @keydown="keys"
    ></textarea>
    <div v-if="tab === 'preview'" class="mde-preview" data-md-preview-pane>
      <Markdown v-if="modelValue.trim()" :text="modelValue" :shift="shift" />
      <p v-else class="mde-empty">Nothing to preview yet.</p>
    </div>
    <div class="mde-foot">
      <details class="mde-help">
        <summary>Markdown works here</summary>
        <div class="mde-guide">
          <code>**bold**</code> <code>_italic_</code> <code>~~struck~~</code> <code>`code`</code>
          <code># Heading</code> <code>- list</code> <code>1. list</code> <code>&gt; quote</code>
          <code>[words](https://…)</code> <code>| a | b |</code> (a table: a header row, then <code>|---|---|</code>)
          <span>Images show from GitHub and arrowair.com; any other is a link.</span>
        </div>
      </details>
      <span v-if="maxlength && modelValue.length > maxlength * 0.8" class="mde-count" :class="{ over: modelValue.length >= maxlength }">{{ modelValue.length.toLocaleString('en-US') }} / {{ maxlength.toLocaleString('en-US') }}</span>
      <span class="mde-actions"><slot name="actions" /></span>
    </div>
  </div>
</template>

<style scoped>
.mde { display: flex; flex-direction: column; overflow: clip; border: 1px solid var(--slate-a5); border-radius: 10px; background: var(--slate-a2); }
.mde:focus-within { border-color: var(--slate-a7); }
.mde-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; padding: 4px 6px; border-bottom: 1px solid var(--slate-a3); }
.mde-tabs { display: flex; gap: 2px; }
.mde-tabs button { height: 24px; padding: 0 9px; border: 0; border-radius: 6px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); font-weight: 500; cursor: pointer; }
.mde-tabs button[aria-selected='true'] { background: var(--slate-a4); color: var(--fg); }
.mde-tabs button:hover { color: var(--fg); }
.mde-tools { display: flex; flex-wrap: wrap; gap: 1px; }
.mde-tool { display: grid; place-items: center; width: 26px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-base); cursor: pointer; }
.mde-tool:hover { background: var(--slate-a3); color: var(--fg); }
.mde-tool:focus-visible, .mde-tabs button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
.mde-tool svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.mde-tool circle { fill: currentColor; stroke: none; }
.mde-tool .it { font-family: Georgia, serif; font-style: italic; }
.mde-tool .h { font-weight: 700; }
textarea { box-sizing: border-box; width: 100%; min-height: 72px; padding: 10px 12px; border: 0; background: none; resize: vertical; color: var(--fg); font: inherit; font-size: var(--text-base); line-height: 1.55; outline: none; }
textarea::placeholder { color: var(--fg-faint); }
.mde-preview { min-height: 72px; padding: 10px 12px; }
.mde-empty { margin: 0; color: var(--fg-faint); font-size: var(--text-sm); }
.mde-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 5px 6px 5px 10px; border-top: 1px solid var(--slate-a3); background: var(--composer-bar); }
.mde-help { min-width: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.mde-help summary { cursor: pointer; }
.mde-help summary:hover { color: var(--fg); }
.mde-guide { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; padding: 6px 0 2px; line-height: 1.6; }
.mde-guide code { padding: 0 4px; border-radius: 4px; background: var(--slate-a3); color: var(--fg-2); font-family: var(--font-mono); font-size: var(--text-sm); }
.mde-count { color: var(--fg-muted); font-size: var(--text-sm); font-family: var(--font-mono); }
.mde-count.over { color: var(--red-11); }
.mde-actions { display: flex; align-items: center; gap: 10px; margin-left: auto; }
.mde-actions:empty { display: none; }
.compact textarea, .compact .mde-preview { min-height: 56px; font-size: var(--text-nav); }
</style>
