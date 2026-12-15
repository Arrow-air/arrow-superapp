<script setup lang="ts">
// Only operators place files here. Storage RLS authorizes both the list and
// each signature; neither account identifiers nor object URLs are bundled.
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { sb } from '../../lib/backend';
import { session } from '../../lib/session';

const props = defineProps<{ recipient: string; requested: boolean }>();
const bucket = sb?.storage.from('sa-downloads');
const files = ref<{ name: string; size: string }[]>([]);
const loading = ref(true);
const failed = ref(false);
const pending = ref('');
const message = ref('');
let active = true;
onBeforeUnmount(() => { active = false; });
const current = () => active && session.userId === props.recipient;

function size(bytes: unknown) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  if (bytes < 1000) return bytes + ' B';
  return bytes < 1e6 ? Math.ceil(bytes / 1000) + ' kB' : (bytes / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' MB';
}

async function list() {
  if (!bucket || !current()) return;
  loading.value = true;
  failed.value = false;
  try {
    const { data, error } = await bucket.list(props.recipient, { limit: 100, sortBy: { column: 'name', order: 'asc' } });
    if (error || !Array.isArray(data)) throw new Error();
    if (current()) files.value = data
      .filter(f => f.id && /^[a-z0-9][a-z0-9._-]*$/i.test(f.name))
      .map(f => ({ name: f.name, size: size(f.metadata?.size) }));
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
onMounted(list);

async function download(name: string) {
  if (!bucket || pending.value || !current()) return;
  pending.value = name;
  message.value = '';
  try {
    const { data, error } = await bucket.createSignedUrl(props.recipient + '/' + name, 300, { download: name });
    if (error || !data?.signedUrl) throw new Error();
    // Stream from Storage; do not buffer a large model in the browser tab.
    if (current()) window.location.assign(data.signedUrl);
  } catch {
    message.value = 'Could not start the download. Try again or sign back in.';
  } finally {
    pending.value = '';
  }
}
</script>

<template>
  <section v-if="requested || files.length" class="downloads" aria-labelledby="downloads-title">
    <div class="heading"><h2 id="downloads-title">Your downloads</h2><span>Private</span></div>
    <p v-if="loading" role="status">Looking for files…</p>
    <p v-else-if="failed" role="alert">Could not load files. <button class="btn sm" type="button" @click="list">Try again</button></p>
    <p v-else-if="!files.length">No files have been shared with this account.</p>
    <ul v-else>
      <li v-for="file in files" :key="file.name">
        <div><strong>{{ file.name }}</strong><span>{{ file.size }}</span></div>
        <button class="btn" type="button" :aria-label="'Download ' + file.name" :disabled="!!pending" @click="download(file.name)">
          {{ pending === file.name ? 'Preparing…' : 'Download' }}
        </button>
      </li>
    </ul>
    <p v-if="message" role="alert">{{ message }}</p>
  </section>
</template>

<style scoped>
.downloads { max-width: 740px; margin: 20px 0; text-align: left; }
.heading, li { display: flex; align-items: center; gap: 12px; }
h2 { font-size: var(--text-nav); margin: 0; font-weight: 600; }
span, p { color: var(--fg-muted); font-size: var(--text-sm); }
.heading span { padding: 2px 7px; border-radius: 5px; background: var(--slate-a3); }
ul { margin: 10px 0 0; padding: 0; border: 1px solid var(--border); border-radius: 10px; }
li { padding: 10px 14px; justify-content: space-between; }
li + li { border-top: 1px solid var(--border); }
li > div { min-width: 0; overflow-wrap: anywhere; }
li strong { font-weight: 500; }
li span { display: block; font-variant-numeric: tabular-nums; margin-top: 2px; }
p[role="alert"] { color: var(--red-11); }
</style>
