<script setup lang="ts">
// The open draft: where it is saved, its title and description, and what to do with it. Pictures of
// the change first (slot "pictures", DraftPictures). Review the 3D comparison and the change summary
// below it, then propose it (PublishChoice, under those).
import { computed, ref } from 'vue';
import { short } from './repository';
import type { Where } from './GitDraft';

interface Draft { repo: string; name: string; before: string | null; document: string; title: string; body: string; base_sha: string; summary: boolean }
interface Auth { configured: boolean; login: string | null; personalFork?: boolean; dual?: boolean }

const props = defineProps<{
  draft: Draft; label: string; where: Where; location: string;
  saved: 'saved' | 'memory' | ''; savedAt: number; restored: boolean; conflict: boolean; storeNote: string;
  busy: boolean; transfer: string; desktopHint: string; desktopError: string;
  base?: { state: 'movable' | 'conflict'; main: string; reason: string };
  draftOnly: boolean; auth?: Auth; notice: string; descriptionLength: number; publishable: boolean;
  caribou: boolean; editingHere: boolean;
}>();
const emit = defineEmits<{
  update: [change: Partial<Draft>]; rebase: []; reopen: []; keepEditing: []; intent: [];
  downloadSc: []; downloadJson: []; publish: []; connect: []; close: []; discard: [];
}>();

const heading = ref<HTMLHeadingElement>();
defineExpose({ focusHeading: () => heading.value?.focus() });

const title = computed({ get: () => props.draft.title, set: value => emit('update', { title: value }) });
const body = computed({ get: () => props.draft.body, set: value => emit('update', { body: value }) });
const summary = computed({ get: () => props.draft.summary, set: value => emit('update', { summary: value }) });
const kept = computed(() => props.where === 'account' ? 'Saved to your account' : 'Saved in this browser');
// The older GitHub path (no choice of Arrow or GitHub): publish straight from this form.
const directPublish = computed(() => !props.draftOnly && !!props.auth?.login && !props.auth.personalFork && !props.auth.dual);
const connectToPublish = computed(() => !props.draftOnly && !!props.auth?.configured && !props.auth.login && !props.auth.dual);
</script>

<template>
  <article class="box draft">
    <div class="row">
      <span class="state">{{ where === 'account' ? 'Private draft' : 'Local draft' }} · not published</span>
      <small v-if="saved === 'saved'">{{ restored ? 'Restored · ' : '' }}{{ kept }}{{ savedAt ? ' ' + new Date(savedAt).toLocaleTimeString() : '' }}</small>
      <small v-else-if="!saved">Saving…</small>
      <small v-else-if="conflict" class="warn" role="alert">Another tab {{ where === 'account' ? 'or device ' : '' }}changed or removed the saved draft.
        This copy is not saved. Download it before reopening. <button type="button" @click="emit('reopen')">Reopen saved draft</button></small>
      <small v-else-if="saved === 'memory'" class="warn">{{ storeNote || 'Not saved: this browser blocks local storage. Download a copy.' }}</small>
      <small v-if="saved === 'saved' && storeNote" class="warn" role="status">{{ storeNote }}</small>
    </div>
    <h2 ref="heading" tabindex="-1">{{ label }}</h2>
    <slot name="pictures" />
    <p v-if="!draftOnly && auth?.dual" class="next">Check both revisions and the change summary below, then propose the change.</p>
    <p v-if="transfer || desktopHint" role="status">{{ transfer || desktopHint }}</p>
    <p v-if="desktopError" class="error" role="alert">{{ desktopError }}</p>
    <code>{{ location }}</code>
    <p v-if="base?.state === 'movable'" class="warning">Main moved to {{ short(base.main) }}; this design is unchanged there.
      <button type="button" :disabled="busy" @click="emit('rebase')">Move draft to {{ short(base.main) }}</button></p>
    <p v-else-if="base" class="warning" role="alert">Main moved to {{ short(base.main) }}. {{ base.reason }}
      Download your draft, open the latest version and reapply your change.</p>
    <form class="compose" @submit.prevent="emit('publish')">
      <label>{{ draftOnly ? 'Draft title' : 'PR title' }}<input v-model.trim="title" :disabled="busy" required maxlength="160" /></label>
      <label>Description<textarea v-model="body" :disabled="busy" rows="3" maxlength="20000" placeholder="Why this change? How did you check it?"></textarea></label>
      <label class="check"><input v-model="summary" type="checkbox" :disabled="busy" /> Add the engineering change summary to the description</label>
      <details v-if="draft.summary && notice"><summary>Preview the generated summary</summary><pre>{{ notice }}</pre></details>
      <p v-if="descriptionLength > 20000" class="warn">The description is over 20,000 characters. Shorten it or leave out the summary.</p>
      <p v-if="draftOnly">{{ where === 'account' ? 'Saved drafts stay private on your Arrow account. Download a copy to share.' :
        'Saved drafts stay in this browser. Download a copy to share or move to another computer.' }} Publishing is off; no branch or PR has been created.</p>
      <p v-else-if="!auth?.login && !auth?.dual">Publishing needs a connected GitHub account. Your draft stays {{ where === 'account' ? 'on your Arrow account' : 'in this browser' }} while you sign in.</p>
      <p v-else-if="!auth?.personalFork && !auth?.dual">This will create a public branch on your fork and propose the change to Arrow. It won’t merge anything.
        <a :href="'https://github.com/' + draft.repo + '/fork'" target="_blank" rel="noopener">Set up your fork on GitHub ↗</a></p>
      <div class="row buttons">
        <button v-if="editingHere" type="button" :disabled="busy || conflict" @click="emit('keepEditing')"
          @pointerenter="emit('intent')" @focus="emit('intent')">Keep editing</button>
        <span v-else class="computer">Editing works on a computer</span>
        <button v-if="caribou" type="button" :class="{ primary: draftOnly }" :disabled="busy" @click="emit('downloadSc')">Download draft .sc</button>
        <button type="button" @click="emit('downloadJson')">Download JSON</button>
        <button v-if="directPublish" class="primary" :disabled="busy || !publishable">Open public PR</button>
        <button v-else-if="connectToPublish" type="button" class="primary" :disabled="busy" @click="emit('connect')">Connect GitHub to publish</button>
        <span class="spacer"></span>
        <button type="button" :disabled="busy" @click="emit('close')">Close draft</button>
        <button type="button" :disabled="busy || conflict" @click="emit('discard')">Discard</button>
      </div>
    </form>
  </article>
</template>

<style scoped src="./cad.css"></style>
<style scoped>
.draft h2 { margin-top: 10px; }
.next { color: var(--fg-2); font-size: 13px; }
.warning { padding: 10px 14px; border-radius: 10px; background: var(--surface-hover); margin: 10px 0 0; }
.warn { color: var(--amber-11, #c69026); }
.check { display: flex; align-items: center; gap: 8px; }
.check input { width: auto; margin: 0; }
.buttons { margin-top: 4px; }
.spacer { flex: 1; }
.computer { font-size: 12px; color: var(--fg-muted); }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 12px var(--font-mono); background: var(--surface-hover); padding: 10px; border-radius: 8px; max-height: 40vh; overflow: auto; }
details summary { cursor: pointer; font-size: 12px; }
@media (max-width: 560px) { .spacer { display: none; } }
</style>
