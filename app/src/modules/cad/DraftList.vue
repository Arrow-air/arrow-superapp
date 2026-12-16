<script setup lang="ts">
// "Your drafts": the project's drafts, one per section, and where each is kept: privately on the
// person's Arrow account (any device) or in this browser. Opens or discards one, moves this
// browser's drafts to the account, and settles a section with a different draft in each place.
import { computed } from 'vue';
import type { Clash, Listed, Where } from './GitDraft';

const props = defineProps<{
  drafts: Listed[];
  /** The draft open on the page, with its latest title and save time. */
  open: { key: string; where: Where; name: string; title: string; saved_at: number } | null;
  labels: Record<string, string>;
  signedIn: boolean;
  canSignIn: boolean;
  accountError: string;
  browserError: string;
  clashes: Clash[];
  moved: string;
  busy: boolean;
  /** Beside an open draft: shown only with other drafts or something to do. */
  compact?: boolean;
}>();
const emit = defineEmits<{ open: [Listed]; discard: [Listed]; move: []; keep: [Clash, Where]; retry: []; signIn: [] }>();

const isOpen = (d: { key: string; where: Where }) => !!props.open && props.open.key === d.key && props.open.where === d.where;
const rows = computed<Listed[]>(() => {
  const open = props.open;
  const rows = props.drafts.map(d => open && isOpen(d) ? { ...d, title: open.title, saved_at: open.saved_at || d.saved_at } : d);
  // Saved since the list was read (a new draft): on top.
  if (open && !rows.some(isOpen)) rows.unshift({ ...open, project: '', revision: '' });
  return rows;
});
const movable = computed(() => props.drafts.filter(d => d.where === 'browser' && !props.clashes.some(c => c.browser.key === d.key)).length);
const canMove = computed(() => props.signedIn && !props.accountError && movable.value > 0);
const show = computed(() => props.clashes.length > 0 || !!props.accountError || !!props.moved || canMove.value ||
  rows.value.length > (props.compact ? 1 : 0));
const label = (name: string) => props.labels[name] || name;
const kept = (where: Where) => where === 'account' ? 'Saved to your account' : 'Saved in this browser';
const when = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
</script>

<template>
  <section v-if="show" class="drafts" aria-labelledby="cad-drafts-title">
    <div class="head">
      <h3 id="cad-drafts-title">Your drafts</h3>
      <small>{{ signedIn ? 'Only you can see these. Nothing is public until you open a pull request.' : 'Not shared with anyone.' }}</small>
    </div>
    <ul>
      <li v-for="d of rows" :key="d.where+':'+d.key">
        <div class="what">
          <strong>{{ label(d.name) }}</strong>
          <span v-if="d.title" class="title">{{ d.title }}</span>
          <small>{{ kept(d.where) }}<template v-if="d.saved_at"> · {{ when(d.saved_at) }}</template></small>
        </div>
        <span v-if="isOpen(d)" class="state">Open</span>
        <div v-else class="buttons">
          <button type="button" :disabled="busy" :aria-label="'Open '+label(d.name)+' draft'" @click="emit('open', d)">Open</button>
          <button type="button" :disabled="busy" :aria-label="'Discard '+label(d.name)+' draft'" @click="emit('discard', d)">Discard</button>
        </div>
      </li>
    </ul>
    <div v-for="c of clashes" :key="c.browser.key" class="clash" role="group" :aria-label="label(c.name)+': two drafts'">
      <p><strong>{{ label(c.name) }}</strong> has one draft on your account and a different one in this browser.
        Which do you keep? The other downloads as a file first.</p>
      <div class="buttons">
        <button type="button" :disabled="busy" @click="emit('keep', c, 'account')">Keep your account's</button>
        <button type="button" :disabled="busy" @click="emit('keep', c, 'browser')">Keep this browser's</button>
      </div>
    </div>
    <p v-if="moved" role="status">{{ moved }}</p>
    <p v-if="accountError" class="warn" role="status">{{ accountError }} Drafts are saved in this browser for now.
      <button type="button" :disabled="busy" @click="emit('retry')">Try again</button></p>
    <div v-if="canMove" class="move">
      <button type="button" class="primary" :disabled="busy" @click="emit('move')">Move {{ movable }} {{ movable === 1 ? 'draft' : 'drafts' }} to your account</button>
      <small>Until then, {{ movable === 1 ? 'it stays' : 'they stay' }} in this browser only.</small>
    </div>
    <p v-else-if="canSignIn" class="hint">Sign in to keep your drafts on your Arrow account and open them on any device.
      <button type="button" @click="emit('signIn')">Sign in</button></p>
    <p v-if="browserError" class="warn">{{ browserError }} Drafts in this browser can't be read.</p>
  </section>
</template>

<style scoped>
.drafts { border:1px solid var(--border); border-radius:14px; padding:clamp(14px,2vw,20px); margin-bottom:16px; font-size:13px; overflow-wrap:anywhere }
.head { display:flex; align-items:baseline; justify-content:space-between; flex-wrap:wrap; gap:2px 12px; margin-bottom:4px }
h3 { font-size:14px; font-weight:600; margin:0 }
p,small { color:var(--fg-muted); font-size:12px; margin:0 }
p { margin-top:10px }
ul { list-style:none; margin:0; padding:0 }
li { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; padding:10px 0 }
li + li { border-top:1px solid var(--border) }
.what { flex:1 1 240px; min-width:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 10px }
.title { color:var(--fg-2); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100% }
.what small { flex-basis:100% }
.buttons,.move { display:flex; align-items:center; flex-wrap:wrap; gap:7px 9px }
.move { margin-top:10px }
.clash { margin-top:10px; padding:12px; border-radius:10px; background:var(--surface-hover) }
.clash p { margin:0 0 8px; color:var(--fg) }
.warn { color:var(--amber-11,#c69026) }
.state { font-size:11px; font-weight:600; line-height:1; border-radius:16px; padding:6px 9px; color:var(--accent-text); background:var(--indigo-a3) }
button { font:inherit; color:inherit; background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:6px 11px; cursor:pointer }
button:hover { border-color:var(--border-strong); background:var(--surface-hover) }
button.primary { color:white; background:#4055bd; border-color:#5169cd; font-weight:550 }
button.primary:hover { background:#354cab }
button:disabled { opacity:.55; cursor:not-allowed }
p button { margin-left:6px; padding:3px 9px }
@media(max-width:560px) { .buttons { width:100% } .buttons button { flex:1; min-height:38px } }
</style>
