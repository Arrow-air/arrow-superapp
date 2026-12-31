<script setup lang="ts">
// What joining gets them (Gavin, Dec 29): the sentence they filled in, their
// colour and their picture, on a card with something they follow. It turns a
// little towards the pointer, like a card in the hand.
import { computed, ref } from 'vue';
import type { Profile } from '../../lib/registry';
import type { Look } from '../../lib/look';
import LookAvatar from './LookAvatar.vue';
import { ART, LANE_ART, laneWordsOf, projectWordsOf, skillWordsOf, type ProjectOpt } from './sentence';

const props = defineProps<{ name: string; joined?: string; profile: Profile; look: Look | null; hardware: ProjectOpt[]; across: ProjectOpt[] }>();
const lanes = computed(() => laneWordsOf(props.profile.lanes));
const projects = computed(() => projectWordsOf(props.profile.projects ?? [], props.hardware, props.across));
const skills = computed(() => skillWordsOf(props.profile.can));
const follower = computed(() => props.profile.lanes.includes('follow'));
/** An aircraft they follow; else what they'd like to do; else Quiver. */
const picture = computed(() => {
  const craft = props.hardware.find((p) => props.profile.projects?.includes(p.id) && ART[p.id]);
  const lane = props.profile.lanes.find((l) => LANE_ART[l]);
  return craft ? { src: ART[craft.id]!, craft: true } : lane ? { src: LANE_ART[lane]!, craft: false } : { src: ART.quiver!, craft: true };
});
const since = computed(() => {
  const t = new Date(`${props.joined ?? ''}-15T12:00:00`);
  return (Number.isNaN(+t) ? new Date() : t).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
});

const turn = ref<Record<string, string>>({});
const still = window.matchMedia('(prefers-reduced-motion: reduce)');
function lean(e: PointerEvent) {
  if (e.pointerType !== 'mouse' || still.matches) return;
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
  turn.value = { '--ry': `${(x * 8).toFixed(2)}deg`, '--rx': `${(-y * 6).toFixed(2)}deg` };
}
</script>

<template>
  <div class="hold" :style="turn" @pointermove="lean" @pointerleave="turn = {}">
    <article class="mcard" :style="{ '--c': look?.color || undefined }" aria-label="Your member card" data-member-card>
      <div class="scene" :class="{ craft: picture.craft }"><img :src="picture.src" alt="" /></div>
      <LookAvatar v-if="look" :look="look" :size="76" flip class="face" />
      <div class="words">
        <p class="mname">{{ name }}</p>
        <p class="said">I'd like to {{ follower ? '' : 'contribute to ' }}<template v-for="w in lanes" :key="w.text"><b>{{ w.text }}</b>{{ w.sep }}</template><template v-if="projects.length">, and I'm interested in <template v-for="w in projects" :key="w.text"><b>{{ w.text }}</b>{{ w.sep }}</template></template>.<template v-if="skills.length && !follower"> I can do <template v-for="w in skills" :key="w.text"><b>{{ w.text }}</b>{{ w.sep }}</template>.</template></p>
      </div>
      <footer><span>Arrow member</span><span>Joined {{ since }}</span></footer>
    </article>
  </div>
</template>

<style scoped>
.hold { perspective: 1100px; }
/* The dashboard's first pane in miniature: a light tint of their colour, and text in a deep shade of it. */
.mcard { --c: #8b8d98; --face: oklch(from var(--c) 0.77 min(c, 0.12) h); --ink: oklch(from var(--c) 0.24 min(c, 0.06) h); display: flex; flex-direction: column; padding: 8px; border-radius: 20px; background: linear-gradient(165deg, oklch(from var(--face) calc(l + 0.05) c h), var(--face) 55%, oklch(from var(--face) calc(l - 0.05) c h)); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.4), inset 0 0 0 1px rgb(255 255 255 / 0.1), 0 0 0 1px rgb(0 0 0 / 0.5), 0 2px 4px rgb(0 0 0 / 0.3), 0 18px 36px -18px rgb(0 0 0 / 0.7); color: var(--ink); transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform 0.25s ease-out; }
.scene { height: 196px; overflow: hidden; border-radius: 13px; isolation: isolate; background: var(--face); box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.2); }
.scene img { display: block; width: 100%; height: 100%; object-fit: cover; mix-blend-mode: multiply; filter: grayscale(1) brightness(1.35); }
.scene:not(.craft) img { object-position: 50% 25%; }
/* The aircraft are cut-outs, so they stand on the card itself: their own light and dark, in the card's hue. */
.scene.craft { overflow: visible; background: none; box-shadow: none; }
.scene.craft img { box-sizing: border-box; padding: 8px 12px 0 72px; object-fit: contain; mix-blend-mode: normal; filter: grayscale(1) contrast(1.05) drop-shadow(0 10px 10px oklch(from var(--c) 0.3 min(c, 0.08) h / 0.35)); }
.face { position: relative; z-index: 1; margin: -42px 0 0 16px; outline: 4px solid var(--face); }
.words { padding: 12px 16px 18px; }
.mname { margin: 0; font-size: 26px; font-weight: 650; line-height: 1.2; letter-spacing: -0.025em; overflow-wrap: anywhere; }
.said { margin: 6px 0 0; color: color-mix(in srgb, var(--ink) 82%, var(--face)); font-size: 16px; line-height: 1.5; }
.said b { color: var(--ink); font-weight: 600; }
footer { display: flex; justify-content: space-between; gap: 12px; margin: auto 16px 0; padding: 12px 0 8px; border-top: 1px solid color-mix(in srgb, var(--ink) 20%, transparent); color: color-mix(in srgb, var(--ink) 80%, var(--face)); font-size: var(--text-base); font-weight: 500; }
@media (max-width: 767px) { .scene { height: 160px; } .mname { font-size: 23px; } .said { font-size: 15px; } }
@media (prefers-reduced-motion: reduce) { .mcard { transform: none; transition: none; } }
</style>
