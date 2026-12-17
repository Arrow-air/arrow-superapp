<script setup lang="ts">
// "More ways to contribute", folded away under the model: working in SolidCraft on your own
// computer (download a section's .sc, bring the edited file back), working with an AI agent, and
// reviewing pull requests (open CAD pull requests, or any by number).
import { ref, watch } from 'vue';
import type { Pull } from './GitApi';
import { droppedDesign, type DesktopInput } from './DesktopTransfer';

const props = defineProps<{
  project: string; pulls: Pull[]; desktop: boolean; busy: boolean;
  transfer: string; desktopHint: string; desktopError: string;
}>();
const emit = defineEmits<{ import: [input: DesktopInput | Promise<DesktopInput>] }>();

const open = ref(false);
const over = ref(false);
const file = ref<HTMLInputElement>();
const number = ref('');
// After Download .sc on the model, the next step is in here: bring the edited file back.
watch(() => props.desktopHint, hint => { if (hint && props.desktop) open.value = true; });

// Any file can be chosen: a .sc renamed or zipped on its way back is judged by its content.
function chosen(event: Event) {
  const input = event.target as HTMLInputElement;
  const picked = input.files?.[0];
  input.value = '';
  if (picked) emit('import', picked);
}

// Files dragged onto this card open it and show where they go. dragover repeats while they are
// over it; when it stops, the highlight goes.
let overTimer = 0;
const carriesFiles = (event: DragEvent) => props.desktop && !!event.dataTransfer?.types.includes('Files');
function dragging(event: DragEvent) {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  event.dataTransfer!.dropEffect = props.busy ? 'none' : 'copy';
  open.value = true;
  over.value = true;
  clearTimeout(overTimer);
  overTimer = window.setTimeout(() => { over.value = false; }, 300);
}
function dropped(event: DragEvent) {
  if (!carriesFiles(event)) return;
  event.preventDefault();
  over.value = false;
  if (props.busy) return;
  // Its errors show where the import runs; if no import runs (a draft is open), they go nowhere.
  const files = droppedDesign(event.dataTransfer!);
  files.catch(() => {});
  emit('import', files);
}
</script>

<template>
  <p v-if="transfer || desktopHint" class="feedback" role="status">{{ transfer || desktopHint }}</p>
  <p v-if="desktopError" class="feedback error" role="alert">{{ desktopError }}</p>
  <details class="more" :open="open" @toggle="open = ($event.target as HTMLDetailsElement).open"
    @dragenter="dragging" @dragover="dragging" @drop="dropped">
    <summary>More ways to contribute <span v-if="pulls.length" class="count">{{ pulls.length }} open pull request{{ pulls.length === 1 ? '' : 's' }}</span></summary>
    <div class="ways">
      <section v-if="desktop" class="desktop" :class="{ over }">
        <h3>Work in SolidCraft on your computer</h3>
        <p>Select a section in the model and choose Download .sc. Open it in SolidCraft, add a feature and save.
          Bring the file back here to compare it in 3D and keep it as a draft. No Git setup.</p>
        <input ref="file" hidden type="file" @change="chosen" />
        <button type="button" :disabled="busy" @click="file?.click()">Import desktop changes</button>
        <p class="drop">{{ over ? 'Drop it to import.' : 'You can also drop it here: the file (renamed or zipped is fine) or its unzipped folder.' }}</p>
      </section>
      <section>
        <h3>Work with an AI agent</h3>
        <p>Arrow's CAD MCP server lists the designs, reads them at a commit and reviews pull requests
          (<code>app/scripts/cad/mcp.mjs</code> in Arrow-air/arrow-superapp). SolidCraft's own MCP server
          (<code>solidcraft-cli mcp</code>) changes geometry.</p>
        <p>Try: “List the designs, read the current revision and show me one proposed edit. Wait for my approval before
          publishing.” Review an agent's pull request here like anyone's. Never paste a token into a prompt.</p>
      </section>
      <section>
        <h3>Review a pull request</h3>
        <RouterLink v-for="pull of pulls" :key="pull.number" class="pull" :to="{ path: $route.path, query: { pr: pull.number } }">#{{ pull.number }} · {{ pull.title }}</RouterLink>
        <p v-if="!pulls.length">No open CAD pull requests.</p>
        <div class="by-number">
          <label>Review by PR number<input v-model="number" type="number" min="1" placeholder="123" /></label>
          <RouterLink v-if="Number(number) > 0" :to="{ path: $route.path, query: { pr: Number(number) } }">Open #{{ number }} →</RouterLink>
        </div>
      </section>
    </div>
  </details>
</template>

<style scoped>
.more { border: 1px solid var(--border); border-radius: 14px; margin-bottom: 12px; font-size: 13px; }
summary { cursor: pointer; padding: 12px 16px; font-weight: 600; }
summary:focus-visible { outline: 2px solid var(--accent); border-radius: 14px; }
.count { margin-left: 8px; font-weight: 500; font-size: 12px; color: var(--accent-text); }
.ways { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; padding: 4px 16px 16px; }
h3 { font-size: 13px; font-weight: 600; margin: 0 0 6px; }
p { margin: 0 0 8px; color: var(--fg-2); line-height: 1.5; font-size: 12px; }
code { font: 11px var(--font-mono); color: var(--fg-2); }
.pull { display: block; padding: 6px 8px; margin: 0 -8px; border-radius: 8px; color: var(--fg); text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pull:hover, .pull:focus-visible { background: var(--surface-hover); color: var(--accent-text); }
.by-number { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.by-number a { color: var(--accent-text); text-decoration: none; }
label { display: grid; gap: 4px; font-size: 12px; color: var(--fg-2); }
input { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; width: 120px; }
button { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 7px 12px; cursor: pointer; }
button:hover { border-color: var(--border-strong); background: var(--surface-hover); }
button:disabled { opacity: .55; cursor: not-allowed; }
.feedback { margin: 0 0 10px; padding: 8px 12px; border-radius: 10px; background: var(--surface-hover); color: var(--fg-2); font-size: 12px; }
.feedback.error { color: var(--red-11, #c43c3c); }
.desktop { border-radius: 10px; outline: 1px dashed transparent; outline-offset: 6px; }
.desktop.over { outline-color: var(--accent); background: var(--surface-hover); }
.drop { margin: 8px 0 0; font-size: 11px; }
@media (max-width: 860px) { .ways { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { button { min-height: 40px; } }
</style>
