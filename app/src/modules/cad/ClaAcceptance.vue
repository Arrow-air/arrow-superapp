<script setup lang="ts">
// Arrow's Contributor License Agreement, accepted in the app before someone submits through Arrow
// (decision d-90416). The text is pinned in cla/arrow-cla.md and named by its SHA-256 in cla/cla.json.
// The app server records the acceptance on the person's Arrow account (sa_cad_accept_cla), signed
// with their full name and, if they sign for a company, its name and their title.
import { computed, ref } from 'vue';
import Markdown from '../../lib/Markdown.vue';
import agreement from './cla/arrow-cla.md?raw';
import pin from './cla/cla.json' with { type: 'json' };
import { gh } from './GitApi';

const props = defineProps<{ project: string; busy: boolean }>();
const emit = defineEmits<{ accepted: [] }>();

const agree = ref(false);
const fullName = ref('');
const entity = ref('');
const saving = ref(false);
const error = ref('');
const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
const complete = computed(() => agree.value && fullName.value.trim().length > 0);

async function accept() {
  if (!complete.value || saving.value || props.busy) return;
  saving.value = true;
  error.value = '';
  try {
    await gh(props.project, 'accept-cla', {
      sha256: pin.sha256,
      agree: true,
      full_name: fullName.value.trim(),
      entity: entity.value.trim(),
    });
    emit('accepted');
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section class="cla" aria-labelledby="cla-heading">
    <h4 id="cla-heading">Accept Arrow’s contributor agreement</h4>
    <p>Arrow asks every contributor to accept this once. It is saved on your Arrow account.</p>
    <div class="text" tabindex="0" role="region" aria-label="Arrow Air Contributor License Agreement">
      <Markdown :text="agreement" :shift="3" />
    </div>
    <p class="source">The same agreement as <a :href="pin.signing_page" target="_blank" rel="noopener noreferrer">arrowair.com/docs/contributing/cla ↗</a></p>
    <form @submit.prevent="accept">
      <label class="agree"><input v-model="agree" type="checkbox" required :disabled="saving || busy"> I agree</label>
      <label>Full name
        <input v-model="fullName" type="text" required maxlength="200" autocomplete="name" :disabled="saving || busy">
      </label>
      <label>Company name and your title <small>(only if you sign for a company)</small>
        <input v-model="entity" type="text" maxlength="200" autocomplete="organization-title" :disabled="saving || busy">
      </label>
      <p>Date: {{ today }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <button type="submit" class="primary" :disabled="!complete || saving || busy">{{ saving ? 'Saving…' : 'Accept and continue' }}</button>
    </form>
  </section>
</template>

<style scoped src="./propose.css"></style>
<style scoped>
.cla { border-top: 1px solid var(--border); padding-top: 14px; margin-top: 10px; }
.text {
  max-height: min(46vh, 420px); overflow: auto; padding: 4px 14px; margin: 10px 0 4px;
  border: 1px solid var(--border); border-radius: 10px; background: var(--surface);
}
.text:focus-visible { outline: 2px solid var(--accent); }
.text :deep(p), .text :deep(li) { font-size: 13px; color: var(--fg-2); }
.text :deep(h4), .text :deep(h5), .text :deep(h6) { font-size: 14px; margin: 12px 0 6px; }
.source { font-size: 12px; }
form { display: grid; gap: 10px; margin-top: 12px; }
label { display: block; font-size: 13px; }
label small { color: var(--fg-muted); }
.agree { display: flex; align-items: center; gap: 8px; font-weight: 550; }
form button { justify-self: start; }
</style>
