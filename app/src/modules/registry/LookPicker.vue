<script setup lang="ts">
// Their colour and picture (Gavin, Dec 29): two taps for a colour and an icon,
// or a photo of their own, in a ring of the colour or washed with it.
import { ref, watch } from 'vue';
import LookAvatar from './LookAvatar.vue';
import { LOOK_COLORS, lookColor, squarePhoto, type Look } from '../../lib/look';
import { LOOK_ICONS } from '../../lib/lookIcons';
import { pictureColor } from '../../lib/avatarColor';

const look = defineModel<Look>({ required: true });
/** `account`: the picture that came with their sign-in, if there is one. */
const props = defineProps<{ error?: string; account?: string | null }>();

const file = ref<HTMLInputElement>();
const failed = ref('');
const reading = ref(false);
watch(() => [look.value.kind, look.value.icon], () => { failed.value = ''; });
/** The photo's own colour, offered beside the others. */
const own = ref<string | null>(null);
watch(() => look.value.photo, async (p) => {
  own.value = null;
  if (!p) return;
  const c = lookColor(await pictureColor(p));
  if (look.value.photo !== p) return;
  own.value = c;
  if (c && !look.value.color) look.value.color = c;
}, { immediate: true });

async function take(src: string) {
  failed.value = '';
  reading.value = true;
  try {
    look.value.photo = await squarePhoto(src);
    look.value.kind = 'photo';
  } catch { failed.value = 'That picture couldn\'t be opened. Try a JPG or PNG.'; }
  reading.value = false;
}
async function chosen(e: Event) {
  const el = e.target as HTMLInputElement, f = el.files?.[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  await take(url);
  URL.revokeObjectURL(url);
  el.value = '';
}
</script>

<template>
  <div class="lookpick" data-look>
    <fieldset>
      <legend>Your color <span>It's on your avatar and your dashboard.</span></legend>
      <div class="colors">
        <label v-if="look.kind === 'photo' && own" class="sw" :style="{ '--c': own }" title="From your photo"><input v-model="look.color" type="radio" name="look-color" :value="own" aria-label="From your photo" data-look-color="photo" /><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l2-2h6l2 2h3v12H4Zm8 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" fill-rule="evenodd" /></svg></label>
        <label v-for="c in LOOK_COLORS" :key="c.id" class="sw" :style="{ '--c': c.color }" :title="c.label"><input v-model="look.color" type="radio" name="look-color" :value="c.color" :aria-label="c.label" :data-look-color="c.id" /></label>
      </div>
    </fieldset>
    <fieldset v-if="look.kind === 'icon'">
      <legend>Your icon</legend>
      <div class="icons" :style="{ '--c': look.color || undefined }">
        <label v-for="i in LOOK_ICONS" :key="i.id" class="ic" :title="i.label"><input v-model="look.icon" type="radio" name="look-icon" :value="i.id" :aria-label="i.label" :data-look-icon="i.id" /><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path :d="i.d" fill-rule="evenodd" /></svg></label>
      </div>
    </fieldset>
    <fieldset v-else>
      <legend>Your photo</legend>
      <div class="ways">
        <label v-for="w in [{ on: false, t: 'Color ring' }, { on: true, t: 'Color wash' }]" :key="w.t" class="way"><input v-model="look.wash" type="radio" name="look-wash" :value="w.on" :data-look-wash="w.on" /><LookAvatar :look="{ ...look, wash: w.on }" :size="40" />{{ w.t }}</label>
      </div>
    </fieldset>
    <p class="swaps">
      <button type="button" class="lnk" :disabled="reading" data-look-upload @click="file?.click()">{{ reading ? 'Opening…' : look.kind === 'photo' ? 'Change photo' : 'Or upload a photo' }}</button>
      <button v-if="look.kind === 'icon' && look.photo" type="button" class="lnk" data-look-photo @click="look.kind = 'photo'">Back to my photo</button>
      <button v-else-if="look.kind === 'icon' && props.account" type="button" class="lnk" data-look-account @click="take(props.account)">Use my GitHub picture</button>
      <button v-if="look.kind === 'photo'" type="button" class="lnk" data-look-icons @click="look.kind = 'icon'">Use an icon instead</button>
    </p>
    <input ref="file" type="file" accept="image/*" hidden data-look-file @change="chosen" />
    <p v-if="failed || error" class="err" role="alert">{{ failed || error }}</p>
  </div>
</template>

<style scoped>
.lookpick { display: grid; gap: 18px; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
legend { margin-bottom: 8px; padding: 0; color: var(--fg-2); font-size: var(--text-base); }
legend span { margin-left: 6px; color: var(--fg-muted); }
input[type='radio'] { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.colors { display: flex; gap: 8px; }
.sw { position: relative; display: grid; place-items: center; flex: 0 1 38px; aspect-ratio: 1; border-radius: 50%; background: linear-gradient(160deg, oklch(from var(--c) calc(l + 0.06) c calc(h + 6)), oklch(from var(--c) calc(l - 0.12) c calc(h - 10))); color: oklch(from var(--c) 0.4 calc(c * 0.85) calc(h - 6)); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.22); }
.sw svg { width: 50%; fill: currentColor; }
.sw:hover { filter: brightness(1.08); }
.sw:has(:checked) { outline: 2px solid var(--c); outline-offset: 3px; }
.icons { display: grid; grid-template-columns: repeat(9, 1fr); gap: 6px; }
.ic { position: relative; display: grid; place-items: center; aspect-ratio: 1; border-radius: 10px; background: var(--slate-3); color: var(--slate-11); }
.ic svg { width: 60%; }
.ic:hover { background: var(--slate-5); color: var(--fg); }
.ic:has(:checked) { background: var(--c, var(--slate-7)); color: var(--slate-12); }
.icons[style*='--c'] .ic:has(:checked) { background: linear-gradient(160deg, oklch(from var(--c) calc(l + 0.06) c calc(h + 6)), oklch(from var(--c) calc(l - 0.12) c calc(h - 10))); color: oklch(from var(--c) 0.4 calc(c * 0.85) calc(h - 6)); }
.ways { display: flex; gap: 10px; }
.way { position: relative; display: flex; flex: 1; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid transparent; border-radius: 12px; background: var(--slate-3); color: var(--fg-2); font-size: var(--text-base); }
.way:hover { background: var(--slate-4); }
.way:has(:checked) { border-color: var(--slate-9); color: var(--fg); }
:is(.sw, .ic, .way):has(:focus-visible) { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.swaps { display: flex; gap: 18px; margin: -6px 0 0; }
.lnk { padding: 4px 0; border: 0; background: none; color: var(--link); font: inherit; font-size: var(--text-base); cursor: pointer; }
.lnk:hover { text-decoration: underline; }
.lnk:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 4px; }
.err { margin: -6px 0 0; }
@media (max-width: 767px) {
  .colors { gap: 6px; }
  .icons { grid-template-columns: repeat(7, 1fr); }
}
</style>
