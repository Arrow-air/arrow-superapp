<script setup lang="ts">
// A card after coss ui (Gavin, Dec 11; no outer frame, and the two shades
// close together): the header (title, a line under it, something on the right) is
// a shade lighter; and the content on an inset panel of the page's ground.
//
// `to` makes the whole card one link (keep links out of its content then);
// `head-to` links only the header, for cards whose rows are links themselves.
import type { RouteLocationRaw } from 'vue-router';
import Icon from './Icon.vue';

defineProps<{
  title: string;
  desc?: string;
  /** A colour for the dot before the title, e.g. var(--amber-9). */
  dot?: string;
  to?: RouteLocationRaw;
  headTo?: RouteLocationRaw;
  /** The header link's words on the right, e.g. "All 5". */
  more?: string;
  /** The content panel's padding. */
  pad?: string;
}>();
</script>

<template>
  <component :is="to ? 'RouterLink' : 'div'" :to="to" class="fr" :class="{ link: !!to }">
    <div class="fcard">
      <component :is="headTo ? 'RouterLink' : 'div'" :to="headTo" class="fh" :class="{ link: !!headTo }">
        <slot name="icon" />
        <span class="fht">
          <span class="ft"><i v-if="dot" :style="{ background: dot }"></i><span class="ftt">{{ title }}</span><slot name="badge" /></span>
          <span v-if="desc || $slots.desc" class="fd"><slot name="desc">{{ desc }}</slot></span>
        </span>
        <span v-if="$slots.aside || more" class="fa">
          <slot name="aside">{{ more }} <Icon name="chevron-right" :size="11" /></slot>
        </span>
      </component>
      <div class="fb" :style="pad ? { padding: pad } : undefined"><slot /></div>
    </div>
  </component>
</template>

<style scoped>
.fr { display: flex; color: inherit; text-decoration: none; }
.fcard { display: flex; flex-direction: column; flex: 1; min-width: 0; overflow: hidden; border: 1px solid var(--slate-a4); border-radius: 16px; background: var(--slate-a2); transition: border-color 120ms; }
.fr.link:hover .fcard { border-color: var(--slate-a7); }
.fh { display: flex; align-items: flex-start; gap: 10px; padding: 13px 16px 12px; color: inherit; text-decoration: none; }
.fht { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 0; }
.ft { display: flex; align-items: center; gap: 7px; color: var(--fg); font-size: var(--text-md); font-weight: 600; line-height: 1.3; }
.ft i { width: 9px; height: 9px; flex: none; border-radius: 3px; }
.ftt { min-width: 0; }
.fd { color: var(--fg-muted); font-size: var(--text-sm); line-height: 1.4; }
.fa { display: inline-flex; align-items: center; gap: 4px; flex: none; color: var(--fg-muted); font-size: var(--text-sm); }
.fh.link:hover .fa { color: var(--fg); }
.fb { display: flex; flex-direction: column; gap: 8px; flex: 1; margin: 0 -1px -1px; padding: 12px; border: 1px solid var(--slate-a4); border-radius: 16px;
  background: linear-gradient(var(--slate-a1), var(--slate-a1)), var(--pane, var(--slot-bg)); }
</style>
