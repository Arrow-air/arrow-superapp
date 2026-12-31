<script setup lang="ts">
// The end of Join (Gavin, Dec 29: the first one was "a little underwhelming"):
// their card where the sentence was, and on the raised panel one thing to do,
// say hello, then the projects they picked. The optional questions wait on the
// dashboard (ProfileExtras.vue).
import { computed, ref, watch } from 'vue';
import Icon from '../../frame/Icon.vue';
import { findProject, homePath } from '../../frame/nav';
import { myLook } from '../../frame/me';
import { useDraft } from '../../lib/drafts';
import type { Person } from '../../lib/registry';
import MemberCard from './MemberCard.vue';
import { ART, accentOf, type ProjectOpt } from './sentence';
import { DISCORD_INVITE, WELCOME_CALL, firstName, refreshHello } from './you';

const props = defineProps<{ me: Person; hardware: ProjectOpt[]; across: ProjectOpt[] }>();
const first = computed(() => firstName(props.me.name));
const follows = (p: ProjectOpt) => !!props.me.profile?.projects?.includes(p.id);
const crafts = computed(() => props.hardware.filter(follows));
const others = computed(() => props.across.filter(follows));
const homeOf = (p: ProjectOpt) => homePath(findProject(p.id)!);

// The same draft as Your Arrow's, so an edit here is there too.
const { text: hello } = useDraft(() => 'registry-hello');
watch(() => props.me, (m) => { hello.value = refreshHello(hello.value, m); }, { immediate: true });
const box = ref<HTMLTextAreaElement>();
const copied = ref<'' | 'yes' | 'no'>('');
async function copy() {
  try { await navigator.clipboard.writeText(hello.value); copied.value = 'yes'; }
  catch {
    // Plain-http previews have no clipboard API.
    box.value?.select();
    copied.value = document.execCommand('copy') ? 'yes' : 'no';
  }
}
</script>

<template>
  <section class="done" data-step="done">
    <div class="mine">
      <h1 class="wizq" tabindex="-1">You're in{{ first ? `, ${first}` : '' }}</h1>
      <p class="lead">Welcome to Arrow. Someone on the core team will read your profile and say hello.</p>
      <MemberCard v-if="me.profile" :name="me.name" :joined="me.joined" :profile="me.profile" :look="myLook" :hardware="hardware" :across="across" />
    </div>
    <div class="go">
      <RouterLink class="btn lg" to="/" data-dashboard>Go to your dashboard</RouterLink>
      <p>You can add more to your profile there any time.</p>
    </div>
    <div class="panel">
      <section aria-labelledby="hello-h" data-hello>
        <h2 id="hello-h">Say hello</h2>
        <p class="note">We wrote a hello from your answers. Make it yours, then post it in #introductions on Arrow's Discord.</p>
        <textarea ref="box" v-model="hello" rows="4" aria-label="Your hello for #introductions"></textarea>
        <div class="act">
          <a class="btn lg primary" :href="DISCORD_INVITE" target="_blank" rel="noopener" data-copy-open @click="copy"><Icon name="discord" :size="16" /> Copy and open Discord</a>
          <span role="status">{{ copied === 'yes' ? 'Copied. Paste it in #introductions.' : copied === 'no' ? 'Couldn\'t copy it. Select the text and copy it yourself.' : '' }}</span>
        </div>
      </section>
      <section v-if="WELCOME_CALL" aria-labelledby="call-h">
        <h2 id="call-h">{{ WELCOME_CALL.label }}</h2>
        <p class="note">{{ WELCOME_CALL.detail }} <a v-if="WELCOME_CALL.url" :href="WELCOME_CALL.url" target="_blank" rel="noopener">Add to calendar</a></p>
      </section>
      <section v-if="crafts.length || others.length" aria-labelledby="proj-h" data-done-projects>
        <h2 id="proj-h">{{ crafts.length + others.length === 1 ? 'Your project' : 'Your projects' }}</h2>
        <p class="note">Have a look around. Each one is on your dashboard too.</p>
        <div v-if="crafts.length" class="crafts" :data-n="crafts.length">
          <RouterLink v-for="p in crafts" :key="p.id" class="craft" :to="homeOf(p)" :data-project="p.id">
            <span class="shot"><img :src="ART[p.id]" alt="" /></span>
            <span class="cap"><b>{{ p.name }}</b><span>{{ p.hint }}</span></span><Icon name="chevron-right" :size="14" />
          </RouterLink>
        </div>
        <div v-if="others.length" class="others">
          <RouterLink v-for="p in others" :key="p.id" class="other" :to="homeOf(p)" :data-project="p.id" :style="{ '--c': accentOf(p) }">
            <Icon :name="p.icon" :size="16" class="ic" /><b>{{ p.name }}</b><Icon name="chevron-right" :size="14" />
          </RouterLink>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.done { display: grid; gap: 22px; padding-top: 8px; }
.done > * { min-width: 0; }
.wizq { margin: 0; color: var(--fg); font-size: 30px; font-weight: 600; line-height: 1.2; letter-spacing: -0.025em; outline: none; text-wrap: balance; }
.lead { margin: 8px 0 22px; color: var(--fg-muted); font-size: 15px; line-height: 1.5; }
.go { display: grid; gap: 10px; text-align: center; }
.go p { margin: 0; color: var(--fg-muted); font-size: var(--text-base); }
/* The steps' raised panel: a dark edge with a light one inside it. */
.panel { display: grid; align-content: start; gap: 30px; box-sizing: border-box; padding: 20px 18px; border-radius: 18px; background: var(--slate-2); box-shadow: inset 0 0 0 1px var(--groove-light), inset 0 1px 0 var(--groove-light), 0 0 0 1px var(--groove-dark), 0 2px 6px rgb(0 0 0 / 0.18); }
.panel > section { min-width: 0; }
h2 { margin: 0; color: var(--fg); font-size: 18px; font-weight: 600; }
.note { margin: 2px 0 14px; color: var(--fg-muted); font-size: var(--text-base); line-height: 1.5; }
textarea { display: block; box-sizing: border-box; width: 100%; padding: 12px 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: 15px; line-height: 1.55; resize: vertical; outline: none; field-sizing: content; min-height: 118px; }
textarea:focus { border-color: var(--indigo-8); }
.act { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 12px; color: var(--fg-2); font-size: var(--text-base); }
.crafts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.crafts[data-n='1'] { grid-template-columns: minmax(0, 1fr); }
.craft, .other { display: flex; align-items: center; border: 1px solid; border-color: var(--groove-light) transparent transparent; border-radius: 14px; background: var(--slate-4); color: var(--fg-muted); text-decoration: none; transition: background 0.12s; }
:is(.craft, .other):hover { background: var(--slate-5); color: var(--fg); }
:is(.craft, .other):focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.craft { flex-wrap: wrap; align-content: flex-start; padding: 7px 14px 12px 7px; }
.shot { flex: none; width: calc(100% + 7px); height: 116px; overflow: hidden; border-radius: 8px; background: #14171c; }
.shot img { display: block; width: 100%; height: 100%; object-fit: cover; }
.crafts[data-n='1'] .shot { height: 190px; }
.crafts[data-n='1'] .shot img { box-sizing: border-box; padding: 10px; object-fit: contain; }
.cap { flex: 1; min-width: 0; padding: 10px 5px 0; }
.craft > :deep(svg) { margin-top: 10px; }
.craft b, .other b { color: var(--fg); font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
.cap span { display: block; color: var(--slate-11); font-size: 13px; }
.others { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
.crafts + .others { margin-top: 12px; }
.other { gap: 10px; padding: 12px 14px; }
.other b { flex: 1; min-width: 0; font-size: 14px; }
.other .ic { color: var(--c); }
@media (min-width: 1024px) {
  /* The card where the sentence was, the panel where the choices were. */
  .done { grid-template: 'mine panel' auto 'go panel' 1fr / 46vw minmax(0, 1fr); gap: 18px 0; min-height: calc(100dvh - 84px); padding: 0; }
  .mine { grid-area: mine; padding-top: clamp(16px, 5vh, 52px); }
  .go { grid-area: go; align-content: start; padding-bottom: 24px; }
  .mine, .go { box-sizing: border-box; width: min(500px, 46vw - 40px); margin-inline: auto; }
  .panel { grid-area: panel; margin: 12px 12px 12px 0; padding: 26px max(28px, calc((100% - 704px) / 2)); }
}
</style>
