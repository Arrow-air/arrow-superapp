<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import Markdown from '../../lib/Markdown.vue';
import MarkdownEditor from '../../lib/MarkdownEditor.vue';
import { useDraft } from '../../lib/drafts';
import { remote } from '../../lib/backend';
import { session } from '../../lib/session';
import { MAX_COMMENT, canDelete, canEdit, deleteComment, editComment, isMine, postComment, type PComment } from './discussion';
import { nameOf, until, when, type Proposal } from './governance';

// One comment and the replies under it, oldest first. A deleted one stays
// only as a placeholder for replies still standing under it.
const props = defineProps<{ p: Proposal; c: PComment; all: PComment[]; depth: number; highlight: string }>();
const route = useRoute();

const kids = computed(() => props.all.filter((x) => x.parentId === props.c.id));
const standsUnder = (id: string): boolean => props.all.some((k) => k.parentId === id && (!k.deletedAt || standsUnder(k.id)));
const visible = computed(() => !props.c.deletedAt || standsUnder(props.c.id));
const countAll = (id: string): number => props.all.filter((k) => k.parentId === id).reduce((n, k) => n + 1 + countAll(k.id), 0);
const signedIn = computed(() => !remote || !!session.userId);

// Who wrote it: their picture or initials, and what they are here.
const HUES = ['indigo', 'jade', 'plum', 'amber', 'sky', 'red'];
const who = computed(() => {
  const id = props.c.authorId;
  const m = remote && id ? session.members[id] : undefined;
  const name = nameOf(id);
  const initials = (m?.display_name ?? name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
  const hue = HUES[[...(id ?? name)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % HUES.length];
  return { name, avatar: m?.avatar_url ?? null, initials, hue, lead: m?.role === 'lead', proposer: !!id && id === props.p.authorId };
});
// Said after the vote was over: readers know it couldn't have moved anyone's vote.
const late = computed(() => {
  const at = Date.parse(props.c.createdAt);
  if (props.p.cancelledAt && at > Date.parse(props.p.cancelledAt)) return 'after it was withdrawn';
  if (at > Date.parse(props.p.endsAt)) return 'after voting closed';
  return '';
});

const collapsed = ref(false);
const error = ref('');
const busy = ref(false);

// Replying: the draft stays in this browser until the server has it.
const reply = useDraft(() => `dao-reply:${props.c.id}`);
const replying = ref(!!reply.text.value.trim());
async function sendReply() {
  if (!reply.text.value.trim() || busy.value) return;
  busy.value = true; error.value = '';
  try { await postComment(props.p, reply.text.value, props.c.id, reply.sendKey()); reply.done(); replying.value = false; collapsed.value = false; } catch (e) { error.value = (e as Error).message; } finally { busy.value = false; }
}

// Editing your own, in place.
const editing = ref(false);
const editText = ref('');
function startEdit() { editText.value = props.c.body; editing.value = true; replying.value = false; confirming.value = false; error.value = ''; }
async function saveEdit() {
  if (!editText.value.trim() || busy.value) return;
  busy.value = true; error.value = '';
  try { await editComment(props.c, editText.value); editing.value = false; } catch (e) { error.value = (e as Error).message; } finally { busy.value = false; }
}

// Deleting your own; a lead removing someone else's says why.
const confirming = ref(false);
const why = ref('');
const removing = computed(() => !isMine(props.c));
async function remove() {
  if (busy.value) return;
  if (removing.value && !why.value.trim()) { error.value = 'Say why you\'re removing it'; return; }
  busy.value = true; error.value = '';
  try { await deleteComment(props.c, why.value); confirming.value = false; replying.value = false; } catch (e) { error.value = (e as Error).message; } finally { busy.value = false; }
}
</script>

<template>
  <div v-if="visible" class="pc" :class="{ gone: !!c.deletedAt, hl: highlight === c.id }" :data-comment-id="c.id">
    <div class="pc-head">
      <template v-if="c.deletedAt">
        <span class="gone-note" data-comment-gone>{{ c.removed ? `Removed by a lead${c.removeReason ? `: ${c.removeReason}` : ''}` : 'Deleted' }}</span>
      </template>
      <template v-else>
        <span class="av" :data-hue="who.hue" aria-hidden="true"><img v-if="who.avatar" :src="who.avatar" alt="" referrerpolicy="no-referrer" /><template v-else>{{ who.initials }}</template></span>
        <span class="who" data-comment-author>{{ who.name }}</span>
        <span v-if="who.proposer" class="tag" data-proposer-tag>Proposer</span>
        <span v-if="who.lead" class="tag">Lead</span>
      </template>
      <RouterLink class="when" :to="{ query: { ...route.query, c: c.id } }" :title="when(c.createdAt)">{{ until(c.createdAt) }}</RouterLink>
      <span v-if="c.editedAt && !c.deletedAt" class="edited" :title="`Edited ${when(c.editedAt)}`" data-edited>· edited</span>
      <span v-if="late && !c.deletedAt" class="tag late">{{ late }}</span>
    </div>

    <template v-if="!collapsed">
      <form v-if="editing" class="pc-form" @submit.prevent="saveEdit">
        <MarkdownEditor v-model="editText" label="Edit comment" :rows="4" :maxlength="MAX_COMMENT" :shift="2" compact autofocus @submit="saveEdit" @cancel="editing = false">
          <template #actions>
            <button class="btn sm ghost" type="button" @click="editing = false">Cancel</button>
            <button class="btn sm primary" type="submit" :disabled="busy || !editText.trim() || editText === c.body" data-comment-save>{{ busy ? 'Saving…' : 'Save' }}</button>
          </template>
        </MarkdownEditor>
      </form>
      <Markdown v-else-if="!c.deletedAt" class="pc-body" :text="c.body" :shift="2" :collapse="420" more="Read the whole comment" />

      <div v-if="!c.deletedAt || kids.length" class="pc-acts">
        <button v-if="!c.deletedAt && !editing && signedIn" class="act" type="button" data-comment-reply @click="replying = !replying">Reply</button>
        <button v-if="canEdit(c) && !editing" class="act" type="button" data-comment-edit @click="startEdit">Edit</button>
        <template v-if="canDelete(c) && !editing">
          <button v-if="!confirming" class="act" type="button" :data-comment-delete="removing ? 'remove' : 'own'" @click="confirming = true; error = ''">{{ removing ? 'Remove' : 'Delete' }}</button>
          <span v-else class="confirm" role="group" :aria-label="removing ? 'Remove this comment' : 'Delete this comment'">
            <template v-if="removing">
              <input v-model="why" type="text" maxlength="200" placeholder="Why (shown in its place)" aria-label="Why remove it" data-remove-why />
            </template>
            <template v-else>Delete this comment?<template v-if="kids.length"> Its replies stay.</template></template>
            <button class="act danger" type="button" :disabled="busy" data-comment-delete-confirm @click="remove">{{ removing ? 'Remove it' : 'Yes, delete' }}</button>
            <button class="act" type="button" @click="confirming = false">Cancel</button>
          </span>
        </template>
        <button v-if="kids.length" class="act muted" type="button" :aria-expanded="!collapsed" @click="collapsed = true">Collapse</button>
      </div>
      <p v-if="error" class="err" role="alert" data-comment-error>{{ error }}</p>

      <form v-if="replying" class="pc-form" @submit.prevent="sendReply">
        <MarkdownEditor v-model="reply.text.value" :label="`Reply to ${who.name}`" :rows="3" :maxlength="MAX_COMMENT" :shift="2" compact autofocus :placeholder="`Reply to ${c.deletedAt ? 'this' : who.name}…`" @submit="sendReply" @cancel="replying = false">
          <template #actions>
            <button class="btn sm ghost" type="button" @click="replying = false">Cancel</button>
            <button class="btn sm primary" type="submit" :disabled="busy || !reply.text.value.trim()" data-reply-send>{{ busy ? 'Posting…' : 'Reply' }}</button>
          </template>
        </MarkdownEditor>
      </form>

      <div v-if="kids.length" class="pc-kids" :class="{ flat: depth >= 4 }">
        <DiscussionComment v-for="k in kids" :key="k.id" :p="p" :c="k" :all="all" :depth="depth + 1" :highlight="highlight" />
      </div>
    </template>
    <button v-else class="act muted show" type="button" :aria-expanded="false" @click="collapsed = false">Show ({{ countAll(c.id) + 1 }})</button>
  </div>
</template>

<style scoped>
.pc { padding-top: 12px; border-radius: 8px; }
.pc.hl > .pc-head, .pc.hl > .pc-body { animation: hl 2.4s ease-out; }
@keyframes hl { 0%, 40% { background: var(--indigo-a3); } 100% { background: transparent; } }
.pc-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; color: var(--fg-muted); font-size: var(--text-sm); }
.av { display: inline-grid; place-items: center; flex: none; width: 20px; height: 20px; border-radius: 50%; font-size: 9px; font-weight: 600; letter-spacing: -0.02em; overflow: hidden; }
.av img { width: 100%; height: 100%; object-fit: cover; }
.av[data-hue='indigo'] { background: var(--indigo-4); color: var(--indigo-11); }
.av[data-hue='jade'] { background: var(--jade-4); color: var(--jade-11); }
.av[data-hue='plum'] { background: var(--plum-4); color: var(--plum-11); }
.av[data-hue='amber'] { background: var(--amber-4); color: var(--amber-11); }
.av[data-hue='sky'] { background: var(--sky-4); color: var(--sky-11); }
.av[data-hue='red'] { background: var(--red-4); color: var(--red-11); }
.who { color: var(--fg); font-weight: 500; }
.tag { height: 18px; padding: 0 6px; border-radius: 5px; background: var(--slate-a3); color: var(--fg-2); font-size: var(--text-xs); line-height: 18px; font-weight: 500; }
.tag.late { background: var(--amber-a3, var(--slate-a3)); color: var(--amber-11, var(--fg-2)); }
.when { color: var(--fg-muted); text-decoration: none; }
.when:hover { color: var(--fg); text-decoration: underline; }
.edited { font-style: italic; cursor: default; }
.gone-note { color: var(--fg-faint); font-style: italic; }
.pc-body { margin: 4px 0 0 26px; }
.pc-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; margin: 4px 0 0 26px; }
.pc.gone .pc-acts { margin-top: 2px; }
.act { padding: 0; border: 0; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); font-weight: 500; cursor: pointer; }
.act:hover { color: var(--fg); }
.act:disabled { opacity: 0.5; cursor: default; }
.act.danger { color: var(--red-11); }
.act.show { margin: 4px 0 0 26px; }
.confirm { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; color: var(--fg-2); font-size: var(--text-sm); }
.confirm input { height: 26px; min-width: 200px; padding: 0 8px; border: 1px solid var(--slate-a5); border-radius: 7px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: var(--text-sm); }
.err { margin: 6px 0 0 26px; padding: 6px 10px; border-radius: 8px; background: var(--red-a3); color: var(--red-11); font-size: var(--text-sm); }
.pc-form { margin: 8px 0 0 26px; }
.pc-kids { margin: 2px 0 0 9px; padding-left: 16px; border-left: 2px solid var(--slate-a3); }
.pc-kids:hover { border-left-color: var(--slate-a5); }
.pc-kids.flat { margin-left: 0; padding-left: 0; border-left: 0; }
@media (max-width: 560px) {
  .pc-body, .pc-acts, .pc-form, .err, .act.show { margin-left: 0; }
  .pc-kids { margin-left: 4px; padding-left: 10px; }
}
</style>
