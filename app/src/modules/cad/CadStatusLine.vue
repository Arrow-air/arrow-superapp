<script setup lang="ts">
// The page header and one status line under it: what kind of page this is (the publishing pilot, a
// team preview, drafts only), and whether GitHub is answering. One line, not a stack of banners.
// GitHub sign-in itself lives in the GitHub path of Propose this change; here only Disconnect.
import Icon from '../../frame/Icon.vue';

export interface StatusItem {
  text: string;
  link?: { href: string; text: string };
  // Offer Refresh beside it (GitHub unavailable).
  refresh?: boolean;
}

defineProps<{ project: string; login: string | null; busy: boolean; loading: boolean; items: StatusItem[] }>();
const emit = defineEmits<{ disconnect: []; refresh: [] }>();
</script>

<template>
  <header class="top">
    <div class="identity">
      <RouterLink class="brand" :to="{ path: $route.path }"><Icon name="branch" />Shared CAD</RouterLink>
      <a :href="'https://github.com/Arrow-air/project-' + project" target="_blank" rel="noopener">Arrow-air/project-{{ project }} ↗</a>
    </div>
    <div class="tools">
      <span v-if="loading" class="quiet" role="status">Contacting GitHub…</span>
      <template v-if="login">
        <span class="quiet">GitHub: @{{ login }}</span>
        <button type="button" class="link" :disabled="busy" @click="emit('disconnect')">Disconnect</button>
      </template>
      <button type="button" :disabled="busy" @click="emit('refresh')">Refresh</button>
    </div>
  </header>
  <p v-if="items.length" class="status-line" role="status">
    <template v-for="(item, i) in items" :key="i">
      <span v-if="i" aria-hidden="true"> · </span>
      <a v-if="item.link" :href="item.link.href" target="_blank" rel="noopener">{{ item.link.text }}</a>
      <template v-if="item.link"> </template>{{ item.text }}
      <button v-if="item.refresh" type="button" class="link" :disabled="busy" @click="emit('refresh')">Refresh</button>
    </template>
  </p>
</template>

<style scoped>
.top { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 16px; margin-bottom: 12px; }
.identity, .tools { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.brand { display: flex; align-items: center; gap: 9px; font-size: 17px; font-weight: 600; letter-spacing: -.02em; color: var(--accent-text); text-decoration: none; }
a { color: var(--fg); text-decoration: none; }
a:hover, a:focus-visible { color: var(--accent-text); }
.quiet { color: var(--fg-muted); font-size: 12px; }
button { font: inherit; font-size: 12px; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 6px 11px; cursor: pointer; }
button:hover { border-color: var(--border-strong); background: var(--surface-hover); }
button:disabled { opacity: .55; cursor: not-allowed; }
button.link { border: 0; background: none; padding: 0; color: var(--accent-text); text-decoration: underline; }
.status-line { margin: 0 0 14px; padding: 8px 12px; border-radius: 10px; background: var(--surface-hover); color: var(--fg-2); font-size: 12px; line-height: 1.5; }
.status-line a { color: var(--accent-text); }
.status-line button.link { margin-left: 4px; }
</style>
