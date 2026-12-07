<script setup lang="ts">
import Icon from './Icon.vue';
import { computed } from 'vue';
import { quote, type Quote } from './account';
import { arrowLine, arrowNote, arrowRate, usd, usePrices } from '../lib/prices';
import { generatedAt, shortDate, tasks } from '../data/quiver';
import { lsGeneratedAt, lsOpenIssues } from '../projects/longshot/github';
import { isOpen, projectThreads } from '../modules/threads/store';
import { useWorkspace } from './useWorkspace';
import DemoMenu from './DemoMenu.vue';
import { useFreeze } from './freeze';
import SessionStatus from './SessionStatus.vue';
import { remote } from '../lib/backend';
import { socials } from './links';
import logomark from '../assets/arrow-logomark-white.svg';
import { theme, type Theme } from './theme';
const freeze = useFreeze();
import type { IconName } from './icons';
// Arrow's market price, with where it's from on hover (lib/prices.ts). When
// it isn't the current market price, a word beside it says so.
usePrices();

const themes: { id: Theme; label: string; icon: IconName }[] = [
  { id: 'system', label: 'System', icon: 'monitor' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
];

// The status bar pinned to the bottom, after OpenSea's footer: network and
// sync state and live DAO activity on the left; prices, support and the
// quote currency on the right. The currency switch shares state with the
// wallet toolbar.
const SITE = 'https://arrowair.com';
const { project } = useWorkspace();
const base = computed(() => `/${project.value?.id ?? 'quiver'}`);
const openThreads = computed(() => projectThreads.value.filter(isOpen).length);
// The GitHub line for the project on screen: Quiver's claimable tasks, Longshot's open issues.
// The DAO's votes aren't GitHub work, so it has no line.
const github = computed(() =>
  project.value?.id === 'dao'
    ? undefined
    : project.value?.id === 'longshot'
      ? { at: lsGeneratedAt, n: lsOpenIssues.length, label: 'open issues', to: '/longshot/work/github' }
      : { at: generatedAt, n: tasks.filter((t) => t.claimable).length, label: 'claimable tasks', to: '/quiver/work/tasks' },
);

</script>

<template>
  <footer class="footer" aria-label="Status">
    <div class="side">
      <SessionStatus v-if="remote" />
      <DemoMenu v-else />
      <span class="sep hide-sm" aria-hidden="true"></span>
      <template v-if="github">
        <span class="stat hide-sm"><Icon name="sync" :size="11" /> GitHub data from {{ shortDate(github.at) }}</span>
        <span class="sep hide-md" aria-hidden="true"></span>
      </template>
      <template v-if="freeze.active.value">
        <RouterLink class="stat freeze" :to="freeze.path" :data-level="freeze.level.value" :title="freeze.at.value ? `Design freeze for ${freeze.version}: ${freeze.when.value}` : `${freeze.version} design frozen`">
          <i aria-hidden="true"></i><span class="t">{{ freeze.frozen.value ? `${freeze.version} design frozen` : `${freeze.version} design freeze in ${freeze.label.value}` }}</span>
        </RouterLink>
        <span class="sep hide-md" aria-hidden="true"></span>
      </template>
      <RouterLink class="stat link hide-md" :to="`${base}/discussion/all`">
        <Icon name="vote" :size="11" /> {{ openThreads }} open threads
      </RouterLink>
      <RouterLink v-if="github" class="stat link hide-md" :to="github.to">
        <Icon name="coin" :size="11" /> {{ github.n }} {{ github.label }}
      </RouterLink>
      <span class="sep hide-md" aria-hidden="true"></span>
      <a class="stat link hide-md" :href="`${SITE}/docs/`" target="_blank" rel="noopener">Docs</a>
      <span class="socials hide-md">
        <a v-for="s in socials" :key="s.label" :href="s.href" target="_blank" rel="noopener" :aria-label="s.label" :title="s.label">
          <Icon :name="s.icon" :size="12" />
        </a>
      </span>
    </div>

    <div class="side">
      <span class="stat price hide-sm" :title="arrowLine()" :data-kind="arrowRate.kind" data-arrow-price>
        <span class="coin arrow" aria-hidden="true"><img :src="logomark" alt="" /></span>{{ usd(arrowRate.usd) }}
        <span v-if="arrowNote()" class="price-note">{{ arrowNote() }}</span>
      </span>
      <span class="sep hide-sm" aria-hidden="true"></span>
      <a class="stat link hide-sm" href="https://discord.com/invite/arrow" target="_blank" rel="noopener"><Icon name="discord" :size="12" /> Community Support</a>
      <div class="seg icons" role="radiogroup" aria-label="Theme">
        <button
          v-for="t in themes"
          :key="t.id"
          type="button"
          role="radio"
          :aria-checked="theme === t.id"
          :aria-label="t.label"
          :title="t.label"
          @click="theme = t.id"
        ><Icon :name="t.icon" :size="11" /></button>
      </div>
      <div class="seg hide-sm" role="radiogroup" aria-label="Show values in">
        <button
          v-for="q in (['USDC', 'ETH'] as Quote[])"
          :key="q"
          type="button"
          role="radio"
          :aria-checked="quote === q"
          @click="quote = q"
        >{{ q }}</button>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.footer {
  position: sticky;
  bottom: 0;
  z-index: 15;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  height: var(--footer-height);
  padding: 0 var(--frame-inset) 0 calc(var(--frame-inset) + 4px);
  border-top: 1px solid var(--slate-a4);
  background: var(--footer-bg);
  font-size: var(--text-sm);
  color: var(--fg-muted);
  white-space: nowrap;
}
.side { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }
.stat { display: inline-flex; align-items: center; gap: 5px; }
.stat :deep(svg) { color: var(--fg-faint); }
.link { color: inherit; text-decoration: none; transition: color 150ms; }
.link:hover { color: var(--fg); }
.link:hover :deep(svg) { color: var(--fg-2); }
.reset { padding: 0; border: 0; background: none; font: inherit; color: var(--amber-11); cursor: pointer; }
.sep { width: 1px; height: 12px; background: var(--slate-a5); }

/* Live dot: jade with a slow breathing halo, like OpenSea's. */
.live {
  position: relative;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--status-current);
}
.live::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 50%;
  background: var(--status-current);
  opacity: 0.35;
  animation: breathe 2.4s ease-in-out infinite;
}
.live.off { background: var(--status-unmaintained); }
.live.off::after { display: none; }
@keyframes breathe {
  0%, 100% { transform: scale(0.6); opacity: 0.35; }
  50% { transform: scale(1.2); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) { .live::after { animation: none; } }

.socials { display: inline-flex; gap: 2px; }
.socials a {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  color: var(--fg-faint);
  transition: color 150ms, background-color 150ms;
}
.socials a:hover { background: var(--surface-hover); color: var(--fg); }

.price { font-family: var(--font-mono); color: var(--fg-2); }
.price-note { font-family: var(--font-sans); color: var(--fg-muted); }
.price[data-kind='policy'] .price-note { color: var(--amber-11); }
.coin {
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  font-family: var(--font-sans);
  font-size: 8px;
  font-weight: 700;
}
.coin.arrow { background: var(--brand-fill); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25); }
/* Same centroid nudge as the other logomarks: ~2.6% of its height, downward. */
.coin.arrow img { width: 7px; height: auto; transform: translateY(0.2px); }
.coin.eth { background: var(--slate-a4); color: var(--fg-2); }

/* Small segmented switch, same family as the tabs, flat. */
.seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 7px; background: var(--slate-a3); }
.seg button {
  height: 20px;
  padding: 0 7px;
  border: 0;
  border-radius: 5px;
  background: none;
  color: var(--fg-muted);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}
.seg button:hover { color: var(--fg-2); }
.seg button[aria-checked='true'] { background: var(--slate-a5); color: var(--fg); }
.seg.icons button { width: 24px; padding: 0; display: grid; place-items: center; }
.seg.icons button :deep(svg) { color: inherit; }
.link:focus-visible, .socials a:focus-visible, .seg button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); border-radius: 5px; }

@media (max-width: 1279px) { .hide-md { display: none; } }
@media (max-width: 767px) {
  .hide-sm { display: none; }
  /* On a phone the right side keeps its size and the left side gives way: the
     build clock shortens with an ellipsis. Nothing is clipped, so menus that open
     from the footer still show. The USDC/ETH switch hides with the price. */
  .footer > .side:first-child { flex: 1 1 auto; }
  .footer > .side:last-child { flex: none; }
  .freeze { min-width: 0; }
  .freeze .t { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .footer { padding-inline: var(--gutter); }
}
/* Design freeze countdown: calm grey, amber inside 14 days, red inside 48 hours. */
.freeze { display: inline-flex; align-items: center; gap: 6px; font-variant-numeric: tabular-nums; color: inherit; text-decoration: none; }
.freeze:hover { color: var(--fg-2); }
.freeze i { width: 6px; height: 6px; border-radius: 50%; background: var(--fg-faint); }
.freeze[data-level='soon'] { color: var(--amber-11); }
.freeze[data-level='soon'] i { background: var(--amber-9); }
.freeze[data-level='urgent'], .freeze[data-level='frozen'] { color: var(--red-11); }
.freeze[data-level='urgent'] i { background: var(--red-9); box-shadow: 0 0 0 3px var(--red-a4); }
</style>
