<script setup lang="ts">
import lockup from '../assets/arrow-lockup-white.svg';

// The Arrow lockup (mark and wordmark) at the left of the top bar: a link to
// the superapp's home (Gavin, Dec 10; it used to slide out the Arrow panel).
// Drawn as a mask so it takes the theme's text colour in light and dark.
// Quoted: Vite inlines small SVGs as data URIs, which an unquoted url() breaks on.
const mask = `url(${JSON.stringify(lockup)})`;
</script>

<template>
  <RouterLink class="lockup" to="/" aria-label="Arrow home" title="Arrow home" :style="{ '--lockup': mask }" data-lockup>
    <span class="mark" aria-hidden="true"></span>
  </RouterLink>
</template>

<style scoped>
.lockup {
  display: grid;
  place-items: center;
  height: 32px;
  padding: 0 8px;
  margin-left: -8px;
  border-radius: 8px;
}
.lockup:hover { background: var(--nav-hover); }
.lockup:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
/* 648 × 200 artwork, cropped to the mark and wordmark. */
.mark {
  display: block;
  width: 81px;
  height: 25px;
  background: var(--fg);
  -webkit-mask: var(--lockup) center / contain no-repeat;
  mask: var(--lockup) center / contain no-repeat;
}
</style>
