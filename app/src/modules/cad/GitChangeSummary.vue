<script setup lang="ts">
import { computed } from 'vue';
import { headline, moveText, partLabel, partText, placementCounts, summarize } from './GitSummary';

const props = defineProps<{ before: string | null; after: string }>();
const summary = computed(() => { try { return summarize(props.before, props.after); } catch { return null; } });
const feature = (f: { name: string; type: string; id: string }) => f.name + ' · ' + f.type + ' · id ' + f.id;
const lines = computed(() => {
  const p = summary.value?.placements;
  return p ? p.shared.length + p.independent.length + p.parts.length + p.moved.length + p.placed.length +
    p.unlocked.length + p.joints.length : 0;
});
</script>

<template>
  <article class="box summary" v-if="summary" aria-label="Engineering change summary">
    <h3>Engineering change summary</h3>
    <p class="headline">{{ headline(summary) }}</p>
    <template v-if="summary.placements">
      <p class="placements"><strong>Placements:</strong> {{ placementCounts(summary.placements) }}
        <span class="muted">({{ summary.placements.total }} placed bodies)</span></p>
      <ul v-if="lines" class="features">
        <li v-for="d in summary.placements.shared" :key="'s' + d.component"><span class="tag mod">Shared</span>This edit changes all
          {{ d.placements }} placements of {{ partLabel(d) }}.</li>
        <li v-for="d in summary.placements.independent" :key="'i' + d.component"><span class="tag add">Independent</span>{{ partLabel(d) }}
          at {{ d.instance }} now has its own definition. The other placements keep the shared one.</li>
        <li v-for="d in summary.placements.parts" :key="'n' + d.component"><span class="tag add">New part</span>{{ partLabel(d) || d.name }}
          <span class="muted"> · {{ partText(d) }}</span></li>
        <li v-for="m in summary.placements.moved" :key="'v' + m.occurrence"><span class="tag mod">Moved</span>{{ partLabel(m) }}<template
          v-if="m.instance"> at {{ m.instance }}</template><span class="muted"> · {{ moveText(m) }}</span></li>
        <li v-for="d in summary.placements.placed" :key="'p' + d.occurrence"><span class="tag add">Placed</span>{{ partLabel(d) }}
          at {{ d.instance }}<span class="muted"> · now in {{ d.placements }} places</span></li>
        <li v-for="g in summary.placements.unlocked" :key="'u' + g.id"><span class="tag mod">Unlocked</span>{{ g.name }}: its parts are
          no longer held together (Unlock Contents).</li>
        <li v-for="j in summary.placements.joints" :key="'j' + j.id"><span class="tag add">Joint</span>{{ j.name }}
          <span class="muted"> · {{ j.kind }}</span></li>
      </ul>
    </template>
    <p class="muted">Parameters {{ summary.counts.params[0] }} → {{ summary.counts.params[1] }} · features
      {{ summary.counts.features[0] }} → {{ summary.counts.features[1] }} ·
      {{ Math.round(summary.counts.bytes[0] / 1024) }} → {{ Math.round(summary.counts.bytes[1] / 1024) }} KiB of JSON</p>
    <template v-if="summary.kind !== 'new'">
      <div v-if="summary.params.length" class="delta head"><span>Parameter</span><span>Before</span><span>After</span></div>
      <div v-for="p in summary.params.slice(0, 100)" :key="'p' + p.name" class="delta">
        <strong>{{ p.name }}</strong><code class="before">{{ p.before ?? '—' }}</code><code class="after">{{ p.after ?? '—' }}</code>
      </div>
      <ul class="features">
        <li v-for="f in summary.added" :key="'a' + f.id"><span class="tag add">Added</span>{{ feature(f) }}</li>
        <li v-for="f in summary.removed" :key="'r' + f.id"><span class="tag del">Removed</span>{{ feature(f) }}</li>
        <li v-for="f in summary.modified" :key="'m' + f.id"><span class="tag mod">Modified</span>{{ feature(f) }}
          <span class="muted" v-if="f.renamed !== undefined"> · was “{{ f.renamed }}”</span>
          <span class="muted" v-if="f.fields.length"> · {{ f.fields.slice(0, 8).join(', ') }}</span></li>
        <li v-if="summary.reordered"><span class="tag mod">Order</span>The feature timeline order changed.</li>
        <li v-for="m in summary.meta" :key="'s' + m.label"><span class="tag mod">Setting</span>{{ m.label }}: {{ m.before }} → {{ m.after }}</li>
      </ul>
    </template>
    <p class="muted">From the JSON only: it does not check geometry. Compare the models before approving.</p>
  </article>
</template>

<style scoped>
.summary { display:grid; gap:8px; padding:clamp(14px,2vw,24px) }
h3,p { margin:0 }
.headline { font-weight:600 }
.muted { color:var(--fg-muted, #8a8f98); font-size:13px }
.delta { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; padding:8px 0; border-top:1px solid var(--border); align-items:center; overflow-wrap:anywhere }
.delta.head { font-size:12px; color:var(--fg-muted, #8a8f98); border-top:0; padding-bottom:0 }
.before { color:var(--red-11,#d56457) } .after { color:var(--green-11,#3e9b4f) }
.features { list-style:none; margin:0; padding:0; display:grid; gap:6px; overflow-wrap:anywhere }
.tag { font-size:11px; font-weight:600; border-radius:10px; padding:2px 7px; margin-right:8px; background:var(--surface-hover) }
.add { color:var(--green-11,#3e9b4f) } .del { color:var(--red-11,#d56457) } .mod { color:var(--accent-text) }
</style>
