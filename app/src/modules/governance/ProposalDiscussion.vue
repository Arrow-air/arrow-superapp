<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import MarkdownEditor from '../../lib/MarkdownEditor.vue';
import { useDraft } from '../../lib/drafts';
import { remote } from '../../lib/backend';
import { requireSignIn, session } from '../../lib/session';
import DiscussionComment from './DiscussionComment.vue';
import { MAX_COMMENT, commentsOn, countOn, discussionMarkdown, loadDiscussion, postComment, talk } from './discussion';
import { nameOf, type Proposal } from './governance';

// The discussion under a proposal: every comment, oldest first, replies under
// what they answer, and a box to add one. ?c=<id> points at one comment.
const props = defineProps<{ p: Proposal }>();
const route = useRoute();
onMounted(() => { void loadDiscussion(); });
const all = computed(() => commentsOn(props.p));
const tops = computed(() => all.value.filter((c) => !c.parentId));
const count = computed(() => countOn(props.p));
const signedIn = computed(() => !remote || !!session.userId);

const draft = useDraft(() => `dao-comment:${props.p.id}`);
const sending = ref(false);
const error = ref('');
async function send() {
  if (!draft.text.value.trim() || sending.value) return;
  sending.value = true; error.value = '';
  try { await postComment(props.p, draft.text.value, null, draft.sendKey()); draft.done(); } catch (e) { error.value = (e as Error).message; } finally { sending.value = false; }
}

// A link to one comment brings it into view and marks it for a moment.
const highlight = computed(() => String(route.query.c ?? ''));
watch([highlight, () => talk.phase], async ([id, phase]) => {
  if (!id || phase !== 'ready') return;
  await nextTick();
  document.querySelector(`[data-comment-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}, { immediate: true });

function download() {
  const link = `${location.origin}/#/dao/proposals/${encodeURIComponent(props.p.id)}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([discussionMarkdown(props.p, (id) => (id === null ? 'Someone' : nameOf(id)), link)], { type: 'text/markdown' }));
  a.download = `${props.p.id}-discussion.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}
</script>

<template>
  <section class="view-section disc" aria-labelledby="d-h" data-discussion>
    <h2 id="d-h">Discussion <span class="n" data-comment-count>{{ count }}</span></h2>
    <p v-if="p.discussion" class="forum" data-forum-link>
      Also on the forum:
      <a v-if="/^https?:/.test(p.discussion)" :href="p.discussion" target="_blank" rel="noopener">{{ p.discussion }}</a>
      <RouterLink v-else :to="{ query: { thread: p.discussion } }">{{ p.discussion }}</RouterLink>
    </p>
    <p v-if="talk.unavailable" class="muted" data-discussion-off>Comments here aren't switched on yet.</p>
    <template v-else>
      <p v-if="(talk.phase === 'loading' || talk.phase === 'idle') && !all.length" class="muted" role="status">Loading the discussion…</p>
      <p v-else-if="talk.phase === 'error' && !all.length" class="err">Couldn't load the discussion: {{ talk.error }}</p>
      <div v-else-if="tops.length" class="clist" data-comments>
        <DiscussionComment v-for="c in tops" :key="c.id" :p="p" :c="c" :all="all" :depth="0" :highlight="highlight" />
      </div>
      <p v-else class="muted" data-no-comments>No comments yet. Ask a question, or say how you'll vote and why.</p>

      <form v-if="signedIn" class="compose" @submit.prevent="send">
        <MarkdownEditor v-model="draft.text.value" label="Comment" :rows="4" :maxlength="MAX_COMMENT" :shift="2" placeholder="Add to the discussion" compact @submit="send">
          <template #actions>
            <button class="btn sm primary" type="submit" :disabled="sending || !draft.text.value.trim()" data-comment-send>{{ sending ? 'Posting…' : 'Comment' }}</button>
          </template>
        </MarkdownEditor>
        <p v-if="error" class="err" role="alert" data-comment-error>{{ error }}</p>
      </form>
      <p v-else class="muted signin"><button class="link" type="button" data-discussion-sign-in @click="requireSignIn()">Sign in</button> to join the discussion.</p>
      <button v-if="all.length" class="btn sm ghost dl" type="button" data-download-discussion @click="download">Download the discussion (Markdown)</button>
    </template>
  </section>
</template>

<style scoped>
.n { margin-left: 4px; color: var(--fg-muted); }
.forum { margin: 0 0 6px; color: var(--fg-muted); font-size: var(--text-sm); overflow-wrap: anywhere; }
.forum a { color: var(--indigo-11); }
.clist { margin-bottom: 4px; }
.clist > .pc + .pc { margin-top: 4px; border-top: 1px solid var(--slate-a3); border-radius: 0; }
.compose { margin-top: 14px; }
.muted { color: var(--fg-muted); font-size: var(--text-base); }
.err { margin: 8px 0 0; color: var(--red-11); font-size: var(--text-sm); }
.link { padding: 0; border: 0; background: none; color: var(--indigo-11); font: inherit; cursor: pointer; }
.signin { margin-top: 12px; }
.dl { margin-top: 10px; }
</style>
