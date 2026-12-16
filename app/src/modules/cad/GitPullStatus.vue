<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { gh, type Posted, type PullStatus, type Verdict } from './GitApi';
import { loadNote, saveNote } from './GitDraft';

// Status, checks and discussion for one PR. Anything posted is pinned to `head`, the
// commit this page compared; merging always happens on GitHub under the repo's rules.
const props = defineProps<{
  project: string; number: number; head: string;
  login: string | null; configured: boolean; inspected: boolean;
}>();
const emit = defineEmits<{ connect: []; reload: [] }>();
const s = ref<PullStatus>();
const error = ref(''), loading = ref(false), posting = ref(false);
const posted = ref<Posted>();
const note = ref(loadNote(props.project, props.number));
watch(note, text => saveNote(props.project, props.number, text));

const short = (sha: string) => sha.slice(0, 8);
const repo = computed(() => s.value?.url.replace('https://github.com/', '').replace(/\/pull\/\d+$/, '') ?? '');
const moved = computed(() => !!s.value && s.value.head_sha !== props.head);
const open = computed(() => s.value?.state === 'open');
const date = (iso: string | null) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
const stateLabel = computed(() => !s.value ? '' : s.value.state === 'open' ? (s.value.draft ? 'Draft' : 'Open') : s.value.state === 'merged' ? 'Merged' : 'Closed');

const runs = computed(() => [
  ...(s.value?.checks ?? []).map(c => ({ name: c.name, result: c.status === 'completed' ? c.conclusion || 'completed' : c.status, url: c.url })),
  ...(s.value?.statuses?.contexts ?? []).map(c => ({ name: c.context, result: c.state, url: c.url })),
]);
const tone = (r: string) => ['success', 'neutral', 'skipped'].includes(r) ? 'ok' :
  ['failure', 'error', 'cancelled', 'timed_out', 'action_required', 'startup_failure'].includes(r) ? 'bad' : 'wait';
const tally = computed(() => {
  const t = { ok: 0, bad: 0, wait: 0 };
  for (const r of runs.value) t[tone(r.result)]++;
  return [t.ok && t.ok + ' passed', t.bad && t.bad + ' failing', t.wait && t.wait + ' pending'].filter(Boolean).join(' · ');
});
const merge = computed(() => ({
  clean: 'GitHub reports it can be merged under the repository rules.',
  blocked: 'Blocked by repository rules: required reviews or checks are missing.',
  behind: 'Behind main. Update the branch on GitHub before merging.',
  dirty: 'Merge conflicts. Resolve them on GitHub.',
  unstable: 'Mergeable, but some checks are failing or pending.',
  draft: 'Draft pull request. The author marks it ready on GitHub.',
  has_hooks: 'Mergeable; repository hooks run on merge.',
} as Record<string, string>)[s.value?.mergeable_state ?? ''] || 'GitHub is still working out whether it can merge. Refresh shortly.');
const reviewers = computed(() => {
  const latest = new Map<string, NonNullable<PullStatus['reviews']>[number]>();
  for (const r of s.value?.reviews ?? []) if (r.state !== 'COMMENTED' || !latest.has(r.user)) latest.set(r.user, r);
  return [...latest.values()];
});
const reviewState = (r: string) => ({ APPROVED: 'approved', CHANGES_REQUESTED: 'requested changes', COMMENTED: 'commented', DISMISSED: 'dismissed' } as Record<string, string>)[r] || r.toLowerCase();
const own = computed(() => !!props.login && s.value?.author.toLowerCase() === props.login.toLowerCase());
const blocked = computed(() => !s.value ? 'Loading status…' : !open.value ? 'This pull request is closed.' :
  moved.value ? 'Load the latest head before posting.' : '');
const verdictWhy = computed(() => blocked.value || (own.value ? 'You opened this pull request, so GitHub only accepts comments from you.' :
  !props.inspected ? 'Open the 3D comparison of this head before approving or requesting changes.' : ''));

async function load() {
  if (loading.value) return;
  loading.value = true; error.value = '';
  try { s.value = await gh<PullStatus>(props.project, 'status', { number: props.number }); }
  catch (e) { error.value = e instanceof Error ? e.message : String(e); }
  finally { loading.value = false; }
}
async function post(event: Verdict) {
  const login = props.login;
  if (!login || !s.value || posting.value || blocked.value) return;
  const verb = { comment: 'Comment on', review: 'Review', approve: 'Approve', request_changes: 'Request changes on' }[event];
  if (!confirm(verb + ' ' + repo.value + ' #' + props.number + ' as @' + login + '?\n\nPinned to head ' + short(props.head) +
      '. It is public on GitHub and cannot be removed from Arrow. Merging stays on GitHub.')) return;
  posting.value = true; error.value = ''; posted.value = undefined;
  try {
    posted.value = await gh<Posted>(props.project, 'discuss', { number: props.number, head_sha: props.head,
      body: note.value, event, confirmLogin: login });
    note.value = '';
  } catch (e) { error.value = e instanceof Error ? e.message : String(e); }
  finally { posting.value = false; }
  void load();
}
watch(() => [props.number, props.head], () => { posted.value = undefined; void load(); }, { immediate: true });
</script>

<template>
  <article class="box pull" aria-label="Pull request status and discussion">
    <div class="row top">
      <h3>Checks and discussion</h3>
      <span v-if="s" class="pill" :data-state="s.state">{{ stateLabel }}</span>
      <button type="button" :disabled="loading" @click="load">{{ loading ? 'Checking…' : 'Refresh status' }}</button>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template v-if="s">
      <p class="muted">@{{ s.author }} · {{ s.head_label }} → {{ s.base_ref }} · {{ s.commits }} commit{{ s.commits === 1 ? '' : 's' }}
        · {{ s.changed_files }} file{{ s.changed_files === 1 ? '' : 's' }}<template v-if="s.updated_at"> · updated {{ date(s.updated_at) }}</template></p>
      <p v-if="moved" class="warning" role="alert">New commits since this comparison was loaded: head {{ short(s.head_sha) }}
        (you compared {{ short(head) }}). <button type="button" @click="emit('reload')">Load latest head</button></p>

      <section>
        <h4>Checks <span class="muted">{{ tally }}</span></h4>
        <ul v-if="runs.length" class="list">
          <li v-for="(r, i) in runs" :key="i" :data-tone="tone(r.result)"><span class="dot" />{{ r.name }}
            <span class="muted">{{ r.result.replace(/_/g, ' ') }}</span>
            <a v-if="r.url" :href="r.url" target="_blank" rel="noopener noreferrer">Details ↗</a></li>
        </ul>
        <p v-else-if="s.checks === null && s.statuses === null">Arrow’s GitHub access cannot read checks here.
          <a :href="s.links.checks" target="_blank" rel="noopener">See checks on GitHub ↗</a></p>
        <p v-else class="muted">No checks reported for head {{ short(s.head_sha) }}.
          <a :href="s.links.checks" target="_blank" rel="noopener">Checks on GitHub ↗</a></p>
      </section>

      <section>
        <h4>Merge</h4>
        <p v-if="s.state === 'merged'">Merged on GitHub.</p>
        <p v-else-if="s.state === 'closed'">Closed without merging.</p>
        <p v-else>{{ merge }}</p>
        <div class="row">
          <a :href="s.links.conversation" target="_blank" rel="noopener">{{ open ? 'Merge or close on GitHub ↗' : 'Open on GitHub ↗' }}</a>
          <a :href="s.links.files" target="_blank" rel="noopener">Files ↗</a>
        </div>
        <p class="muted">Arrow never merges. GitHub applies the repository’s branch protection, required reviews and checks.</p>
      </section>

      <section>
        <h4>Reviews</h4>
        <ul v-if="reviewers.length" class="list">
          <li v-for="r in reviewers" :key="r.user">@{{ r.user }} {{ reviewState(r.state) }}
            <span class="muted">{{ r.current ? '· this head' : r.commit_id ? '· older head ' + short(r.commit_id) : '' }}</span>
            <a v-if="r.url" :href="r.url" target="_blank" rel="noopener">↗</a></li>
        </ul>
        <p v-else-if="s.reviews === null">Reviews are not readable here. <a :href="s.links.conversation" target="_blank" rel="noopener">See them on GitHub ↗</a></p>
        <p v-else class="muted">No reviews yet.</p>
      </section>

      <section>
        <h4>Discussion <span class="muted">{{ s.comments_total }}</span></h4>
        <ol v-if="s.comments?.length" class="comments">
          <li v-for="(c, i) in s.comments" :key="i">
            <div class="row"><strong>@{{ c.user }}</strong><span class="muted">{{ date(c.created_at) }}</span>
              <a v-if="c.url" :href="c.url" target="_blank" rel="noopener">↗</a></div>
            <p class="body">{{ c.body }}</p>
          </li>
        </ol>
        <p v-if="s.comments === null">Comments are not readable here. <a :href="s.links.conversation" target="_blank" rel="noopener">Read them on GitHub ↗</a></p>
        <p v-else-if="s.comments_total > s.comments.length" class="muted">Showing {{ s.comments.length }} of {{ s.comments_total }}.
          <a :href="s.links.conversation" target="_blank" rel="noopener">The rest is on GitHub ↗</a></p>
        <p v-else-if="!s.comments.length" class="muted">No comments yet.</p>
      </section>

      <form class="compose" @submit.prevent>
        <label>Comment or review note
          <textarea v-model="note" rows="3" maxlength="20000" placeholder="What did you check? What should change?" /></label>
        <template v-if="login">
          <p class="muted">Posts publicly as @{{ login }}, pinned to head {{ short(head) }}. You confirm each post.
            Unsent text stays in this tab.</p>
          <div class="row">
            <button type="button" class="primary" :disabled="posting || !!blocked || !note.trim()" @click="post('comment')">Comment</button>
            <button type="button" :disabled="posting || !!verdictWhy" @click="post('approve')">Approve</button>
            <button type="button" :disabled="posting || !!verdictWhy || !note.trim()" @click="post('request_changes')">Request changes</button>
          </div>
          <p v-if="verdictWhy" class="muted">{{ verdictWhy }}</p>
        </template>
        <div v-else-if="configured" class="row">
          <button type="button" class="primary" @click="emit('connect')">Connect GitHub to comment</button>
          <span class="muted">Your note is kept while you sign in.</span>
        </div>
        <p v-else class="muted">GitHub sign-in is off on this site.
          <a :href="s.links.conversation" target="_blank" rel="noopener">Comment on GitHub ↗</a></p>
        <p v-if="posted" role="status">Posted. <a :href="posted.url" target="_blank" rel="noopener">View on GitHub ↗</a>
          <template v-if="posted.moved"> New commits arrived meanwhile; your post names head {{ short(posted.head_sha) }}.</template></p>
      </form>
    </template>
  </article>
</template>

<style scoped>
.pull { display:grid; gap:14px; padding:clamp(14px,2vw,24px) }
h3,h4,p { margin:0 } h4 { margin-bottom:6px; font-size:14px }
.top h3 { flex:1 }
.muted { color:var(--fg-muted, #8a8f98); font-size:13px; font-weight:400 }
.pill { font-size:11px; font-weight:600; border-radius:16px; padding:5px 9px; background:var(--indigo-a3); color:var(--accent-text) }
.pill[data-state=merged] { background:#8250df22; color:#a371f7 } .pill[data-state=closed] { background:var(--surface-hover); color:var(--red-11,#d56457) }
.list,.comments { list-style:none; margin:0; padding:0; display:grid; gap:6px; overflow-wrap:anywhere }
.list li { display:flex; gap:8px; align-items:center; flex-wrap:wrap }
.dot { width:8px; height:8px; border-radius:50%; background:#c69026; flex:none }
[data-tone=ok] .dot { background:#3e9b4f } [data-tone=bad] .dot { background:#d56457 }
.comments li { border-top:1px solid var(--border); padding-top:8px }
.body { white-space:pre-wrap; overflow-wrap:anywhere; margin-top:4px }
.warning { padding:10px; border-radius:10px; background:var(--surface-hover) }
.compose { display:grid; gap:8px }
.compose label { display:grid; gap:6px }
textarea { font:inherit; color:inherit; background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:8px; width:100%; box-sizing:border-box }
.row { display:flex; gap:9px; align-items:center; flex-wrap:wrap }
a { color:var(--accent-text); text-decoration:none }
a:hover { text-decoration:underline }
button { font:inherit; color:inherit; background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:7px 12px; cursor:pointer }
button:hover { border-color:var(--border-strong); background:var(--surface-hover) }
button.primary { color:white; background:#4055bd; border-color:#5169cd; font-weight:550 }
button:disabled { opacity:.55; cursor:not-allowed }
</style>
