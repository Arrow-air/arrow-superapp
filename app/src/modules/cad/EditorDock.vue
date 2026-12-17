<script setup lang="ts">
// The SolidCraft dialog and its editor iframe, for the whole page (EditorEngine keeps the editor
// running between edits). The iframe never moves in the page, since moving an iframe reloads it.
// Between edits the dialog closes and parks the editor as a one-pixel strip at the bottom edge,
// nearly transparent: Chrome throttles a hidden or covered frame to about one SolidCraft request a
// second, a visible one runs at full speed. Parked, it takes no input and screen readers skip it.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { EditorEngine } from './editorEngine';

const props = defineProps<{ engine: EditorEngine; open: boolean }>();
const emit = defineEmits<{ cancel: [] }>();
const dialog = ref<HTMLDialogElement>();
const frame = ref<HTMLIFrameElement>();

// Only the current editor iframe speaks to the engine.
function receive(event: MessageEvent) {
  if (event.origin !== props.engine.origin || !frame.value || event.source !== frame.value.contentWindow) return;
  props.engine.receive(event.data, event.ports);
}

function show(open: boolean) {
  const element = dialog.value;
  if (!element) return;
  if (open && !element.open) element.showModal();
  if (!open && element.open) element.close();
}
watch(() => props.open, show, { flush: 'post' });

// Escape asks the session first (it may have unsaved edits). If the browser closes the dialog anyway,
// ask the same way and show it again while the session is still open.
async function closedByBrowser() {
  if (!props.open) return;
  emit('cancel');
  await nextTick();
  show(props.open);
}

onMounted(() => {
  window.addEventListener('message', receive);
  show(props.open);
});
onBeforeUnmount(() => window.removeEventListener('message', receive));
</script>

<template>
  <dialog ref="dialog" class="workspace" :class="{ parked: !open }" aria-label="SolidCraft workspace"
    :inert="!open" :aria-hidden="open ? undefined : 'true'" @cancel.prevent="emit('cancel')" @close="closedByBrowser">
    <div class="session"><slot /></div>
    <!-- SolidCraft reads 3D mice through the Gamepad API and detects pens through WebHID. -->
    <iframe v-if="engine.state.src" :key="engine.state.frameKey" ref="frame" title="SolidCraft bridge"
      :inert="!open || engine.state.frameInert" allow="hid; gamepad" referrerpolicy="no-referrer" :src="engine.state.src" />
  </dialog>
</template>

<style scoped>
dialog {
  position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none;
  margin: 0; padding: 0; border: none; color: var(--fg); background: var(--surface);
}
dialog[open] { display: flex; flex-direction: column; }
/* The session's header and notes come first, the editor next, the session's form last. */
.session { display: contents; }
iframe { order: 2; flex: 1; min-height: 0; width: 100%; border: 0; }
dialog.parked {
  display: block; inset: auto; left: 0; top: calc(100vh - 1px); width: 1280px; height: 800px;
  opacity: .01; pointer-events: none; z-index: 2147483647; overflow: hidden;
}
dialog.parked .session { display: none; }
dialog.parked iframe { height: 100%; }
</style>
