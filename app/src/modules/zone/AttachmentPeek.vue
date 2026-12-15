<script setup lang="ts">
import { computed } from 'vue';
import Avatar from '../threads/Avatar.vue';
import StepViewer from '../../lib/StepViewer.vue';
import { rawUrl } from '../../lib/step';
import ThreadRows from '../threads/ThreadRows.vue';
import { StageDot, Tag } from '../../frame/kit';
import { statusLabel, type Attachment } from '../../data/attachments';
import { personById } from '../../data/people';
import { byActivity, isOpen, state } from '../threads/store';
import { zonePath } from '../../frame/nav';
import { stageTone } from '../../data/attachmentStage';

// An attachment in the peek panel: what it is and how far along, its spec,
// who champions it, where the design lives, and the threads about it.
const props = defineProps<{ item: Attachment; id: string }>();
const a = computed(() => props.item);
const threads = computed(() => (a.value.zone && a.value.zone !== 'concepts' ? state.threads.filter((t) => t.zone === a.value.zone && isOpen(t)).sort(byActivity) : []));
</script>

<template>
  <div class="detail ap" :data-attachment-peek="a.id">
    <h2 class="t">{{ a.name }}</h2>
    <StageDot :tone="stageTone[a.status]" :label="statusLabel[a.status]" />
    <p class="what">{{ a.what }}</p>
    <div v-if="a.tags?.length" class="tags"><Tag v-for="t in a.tags" :key="t">{{ t }}</Tag></div>

    <dl v-if="a.port || a.power || a.data" class="spec">
      <template v-if="a.port"><dt>Port</dt><dd>{{ a.port }}</dd></template>
      <template v-if="a.power"><dt>Power</dt><dd>{{ a.power }}</dd></template>
      <template v-if="a.data"><dt>Data</dt><dd>{{ a.data }}</dd></template>
    </dl>

    <p v-if="a.champion" class="champ">
      <Avatar v-for="c in a.champion" :key="c" :id="c" :size="18" />
      {{ a.champion.map((c) => personById(c)?.name).join(' and ') }}
    </p>

    <figure v-if="a.step" class="cad" data-attachment-cad>
      <StepViewer :src="a.step" :label="a.name" />
      <figcaption><span>{{ a.step.split('/').pop() }}</span><a :href="rawUrl(a.step)" download>Download STEP</a><a :href="a.step" target="_blank" rel="noopener">On GitHub ↗</a></figcaption>
    </figure>

    <div class="links">
      <a v-for="l in a.links" :key="l.url" :href="l.url" target="_blank" rel="noopener">{{ l.label }} ↗</a>
      <RouterLink v-if="a.zone && a.zone !== 'concepts'" :to="zonePath(a.zone)">Open its page</RouterLink>
    </div>

    <template v-if="threads.length">
      <h3 class="sh">Open threads <span>{{ threads.length }}</span></h3>
      <div class="list"><ThreadRows :threads="threads" /></div>
    </template>
  </div>
</template>

<style scoped>
.detail { padding: 22px 32px 48px; max-width: 720px; }
.t { margin: 0 0 6px; color: var(--fg); font-size: var(--page-title); font-weight: 600; }
.what { margin: 12px 0 0; color: var(--fg-2); font-size: var(--text-nav); line-height: 1.55; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 12px; }
.spec { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 18px 0 0; padding: 12px 14px; border: 1px solid var(--slate-a4); border-radius: 10px; background: var(--slate-a2); font-size: var(--text-base); }
.spec dt { color: var(--fg-muted); }
.spec dd { margin: 0; color: var(--fg-2); }
.champ { display: flex; align-items: center; gap: 5px; margin: 16px 0 0; color: var(--fg-muted); font-size: var(--text-base); }
.cad { margin: 18px 0 0; border: 1px solid var(--slate-a4); border-radius: 12px; background: var(--slate-a2); overflow: hidden; }
.cad :deep(.step) { height: 300px; }
.cad figcaption { display: flex; align-items: center; gap: 14px; padding: 8px 12px; border-top: 1px solid var(--slate-a3); color: var(--fg-muted); font-size: var(--text-sm); }
.cad figcaption span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); }
.cad figcaption a { color: var(--accent-text); text-decoration: none; }
.cad figcaption a:hover { text-decoration: underline; }
.links { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 14px; font-size: var(--text-base); }
.links a { color: var(--accent-text); text-decoration: none; }
.links a:hover { text-decoration: underline; }
.sh { display: flex; gap: 8px; align-items: baseline; margin: 28px 0 8px; color: var(--fg); font-size: var(--text-nav); font-weight: 600; }
.sh span { color: var(--fg-muted); font-size: var(--text-sm); font-weight: 400; }
.list { border: 1px solid var(--slate-a4); border-radius: 12px; overflow: hidden; }
</style>
