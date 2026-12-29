<script setup lang="ts">
import { computed } from 'vue';
import { lookIcon, type Look } from '../../lib/look';

// Someone's picture (lib/look.ts): their icon in a deeper shade of
// their colour, or their photo set in a ring of it.
// `flip` is the dark version, for sitting on a surface that already has their colour.
const props = withDefaults(defineProps<{ look: Look; size?: number; flip?: boolean }>(), { size: 28 });
const icon = computed(() => (props.look.kind === 'icon' ? lookIcon(props.look.icon) : undefined));
const photo = computed(() => (props.look.kind === 'photo' ? props.look.photo : ''));
</script>

<template>
  <span class="look" :class="{ flip, unpicked: !look.color, framed: !!photo }" :style="{ '--c': look.color || undefined, '--s': `${size}px` }" aria-hidden="true">
    <span v-if="photo" class="pic" :class="{ wash: look.wash && look.color }"><img :src="photo" alt="" /></span>
    <svg v-else-if="icon" viewBox="0 0 24 24"><path :d="icon.d" fill-rule="evenodd" /></svg>
  </span>
</template>

<style scoped>
.look { --on: oklch(from var(--c) 0.4 calc(c * 0.85) calc(h - 6)); display: inline-grid; place-items: center; flex: none; box-sizing: border-box; width: var(--s); height: var(--s); border-radius: 50%; background: linear-gradient(160deg, oklch(from var(--c) calc(l + 0.06) c calc(h + 6)), oklch(from var(--c) calc(l - 0.12) c calc(h - 10))); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.22); }
.look.flip { background: linear-gradient(160deg, oklch(from var(--c) 0.42 calc(c * 0.75) h), oklch(from var(--c) 0.27 calc(c * 0.6) calc(h - 10))); --on: var(--c); }
.look.unpicked { background: var(--slate-4); --on: var(--slate-11); }
.look.unpicked:not(:has(svg, img)) { border: 2px dashed var(--slate-7); background: none; box-shadow: none; }
.look svg { width: 64%; height: 64%; }
/* Set here, so a toolbar's own icon colour doesn't reach it. */
.look path { fill: var(--on); }
.look.framed { padding: max(1.5px, calc(var(--s) * 0.07)); }
.pic { position: relative; display: block; width: 100%; height: 100%; overflow: hidden; border-radius: 50%; isolation: isolate; }
.pic img { display: block; width: 100%; height: 100%; object-fit: cover; }
.pic.wash img { filter: grayscale(1); }
.pic.wash::after { content: ''; position: absolute; inset: 0; background: var(--c); mix-blend-mode: color; }
</style>
