<script setup lang="ts">
// One next step under the model. A first visit: practice on a sample plate. A part or section
// selected: Edit a copy (on the model card), with the editor already opening it in the background.
// On a phone: say that editing works on a computer, and what works here.
import { computed, onBeforeUnmount, ref, watchEffect } from 'vue';
import type { EditorEngine } from './editorEngine';
import { megabytes, waitText } from './waits';

const props = defineProps<{
  editingHere: boolean;
  selection: { section: string; part: string } | null;
  labels: Record<string, string>;
  practised: boolean;
  ready: boolean;
  engine: EditorEngine;
}>();
const emit = defineEmits<{ practice: []; intent: [] }>();

const label = computed(() => props.selection ? props.labels[props.selection.section] || props.selection.section : '');

// What the editor is doing in the background, with time so far (updated every second).
const clock = ref(Date.now());
let timer = 0;
const editorLine = computed(() => {
  const { phase, loaded, total, loadingSince, background } = props.engine.state;
  if (!props.selection) return '';
  if (background && background.label === label.value) {
    if (background.ready) return background.label + ' is open in SolidCraft and ready to edit.';
    return 'Opening ' + background.label + ' in SolidCraft in the background' + waitText((clock.value - background.since) / 1000, background.usual);
  }
  if (phase === 'loading') {
    if (total > 0 && loaded < total) return 'Downloading SolidCraft in the background · ' + megabytes(loaded) + ' of ' + megabytes(total);
    return 'Starting SolidCraft in the background' + waitText((clock.value - loadingSince) / 1000);
  }
  return '';
});
watchEffect(() => {
  window.clearInterval(timer);
  if (editorLine.value && !editorLine.value.endsWith('ready to edit.')) timer = window.setInterval(() => { clock.value = Date.now(); }, 1000);
});
onBeforeUnmount(() => window.clearInterval(timer));
</script>

<template>
  <section class="next" aria-label="Next step">
    <template v-if="!editingHere">
      <p><strong>Editing works on a computer.</strong> Here you can explore the model, select parts to see what they are,
        and review drafts and pull requests.</p>
    </template>
    <template v-else-if="selection">
      <p><strong>{{ label }} selected.</strong> Edit a copy opens it in SolidCraft on this page. You review your change
        before anything is proposed, and the original stays as it is.</p>
      <p v-if="editorLine" class="editor" role="status">{{ editorLine }}</p>
      <button type="button" class="link" :disabled="!ready" @click="emit('practice')"
        @pointerenter="emit('intent')" @focus="emit('intent')">Practice on a sample plate →</button>
    </template>
    <template v-else-if="!practised">
      <h2>New to SolidCraft? Start with a practice plate</h2>
      <p>Change one dimension of a sample plate, then compare before and after. About 2 minutes. Nothing is posted.</p>
      <div class="row">
        <button type="button" class="primary" :disabled="!ready" @click="emit('practice')"
          @pointerenter="emit('intent')" @focus="emit('intent')">Practice on a sample plate →</button>
        <span>Then select a part in the model to edit it.</span>
      </div>
    </template>
    <template v-else>
      <p><strong>Select a part or section in the model to edit it.</strong> Edit a copy opens it in SolidCraft on this page.</p>
      <button type="button" :disabled="!ready" @click="emit('practice')"
        @pointerenter="emit('intent')" @focus="emit('intent')">Practice on a sample plate →</button>
    </template>
  </section>
</template>

<style scoped>
.next { border: 1px solid var(--border); border-radius: 14px; padding: 14px 18px; margin-bottom: 16px; font-size: 13px; line-height: 1.5;
  background: linear-gradient(115deg, var(--indigo-a3), transparent 80%); }
h2 { font-size: 16px; font-weight: 600; letter-spacing: -.01em; margin: 0 0 4px; }
p { margin: 0 0 8px; color: var(--fg-2); }
strong { color: var(--fg); font-weight: 600; }
.row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; margin-top: 10px; }
.row span { color: var(--fg-muted); font-size: 12px; }
.editor { color: var(--accent-text); font-size: 12px; }
button { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 7px 12px; cursor: pointer; }
button:hover { border-color: var(--border-strong); background: var(--surface-hover); }
button.primary { color: white; background: #4055bd; border-color: #5169cd; font-weight: 600; padding: 9px 14px; }
button.primary:hover { background: #354cab; }
button.link { border: 0; background: none; padding: 0; color: var(--accent-text); text-decoration: underline; font-size: 12px; }
button:disabled { opacity: .55; cursor: wait; }
@media (max-width: 560px) { .next { padding: 12px 14px; } button.primary { width: 100%; } }
</style>
