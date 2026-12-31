<script setup lang="ts">
// The join wizard's skills (after Gavin's mockup, Dec 18): each one a row with
// Can do and Want to learn, the ones that fit their interests first, then the
// whole list by group, with a search over all of it.
import { computed, ref } from 'vue';
import Icon from '../../frame/Icon.vue';
import { DISCIPLINES, TAXONOMY, type Lane } from '../../lib/registry';
import { suggestedSkills } from './join';

const props = defineProps<{ lanes: Lane[] }>();
const can = defineModel<string[]>('can', { required: true });
const learn = defineModel<string[]>('learn', { required: true });

const q = ref('');
const found = computed(() => {
  const t = q.value.trim().toLowerCase();
  if (!t) return null;
  // A group's name finds everything in it.
  return TAXONOMY.flatMap(([group, , , tags]) => tags.filter((x) => x.toLowerCase().includes(t) || group.toLowerCase().includes(t)));
});
const suggested = computed(() => suggestedSkills(props.lanes));
const picked = (tags: string[]) => tags.filter((x) => can.value.includes(x) || learn.value.includes(x)).length;
const groups = computed(() => TAXONOMY.map(([name, hint, , tags]) => ({ name, hint, tags, n: picked(tags) })));
// The lists to draw: search results, or the suggestions and then every group.
const top = computed(() => found.value ?? suggested.value);

/** One or the other, never both; the same one again clears it. */
function set(skill: string, kind: 'can' | 'learn') {
  const [mine, other] = kind === 'can' ? [can, learn] : [learn, can];
  if (mine.value.includes(skill)) { mine.value = mine.value.filter((x) => x !== skill); return; }
  mine.value = [...mine.value, skill];
  if (other.value.includes(skill)) other.value = other.value.filter((x) => x !== skill);
}
</script>

<template>
  <div class="skills">
    <label class="find"><Icon name="search" :size="14" /><input v-model="q" type="search" :placeholder="`Search all ${DISCIPLINES.length} skills`" aria-label="Search skills" autocomplete="off" data-skill-search @keydown.enter.prevent /></label>

    <section v-if="top.length">
      <h2 v-if="!found">Based on your interests</h2>
      <ul class="rows" :data-skill-rows="found ? 'found' : 'suggested'">
        <li v-for="x in top" :key="x" :data-skill="x">
          <span>{{ x }}</span>
          <button type="button" class="pick" :aria-pressed="can.includes(x)" :aria-label="`${x}: can do`" @click="set(x, 'can')">Can do</button>
          <button type="button" class="pick" :aria-pressed="learn.includes(x)" :aria-label="`${x}: want to learn`" @click="set(x, 'learn')">Want to learn</button>
        </li>
      </ul>
    </section>
    <p v-else-if="found" class="none" role="status">No skill on Arrow's list matches “{{ q.trim() }}”.</p>

    <section v-if="!found">
      <h2>All {{ DISCIPLINES.length }} skills</h2>
      <details v-for="g in groups" :key="g.name" :data-skill-group="g.name">
        <summary><Icon name="chevron-right" :size="14" class="chev" /><b>{{ g.name }}</b><span class="hint">{{ g.hint }}</span><span class="n" :class="{ some: g.n }">{{ g.n ? `${g.n} of ${g.tags.length}` : g.tags.length }}</span></summary>
        <ul class="rows">
          <li v-for="x in g.tags" :key="x">
            <span>{{ x }}</span>
            <button type="button" class="pick" :aria-pressed="can.includes(x)" :aria-label="`${x}: can do`" @click="set(x, 'can')">Can do</button>
            <button type="button" class="pick" :aria-pressed="learn.includes(x)" :aria-label="`${x}: want to learn`" @click="set(x, 'learn')">Want to learn</button>
          </li>
        </ul>
      </details>
    </section>
  </div>
</template>

<style scoped>
.skills { display: grid; gap: 22px; }
h2 { margin: 0 0 4px; color: var(--fg); font-size: var(--text-md); font-weight: 600; }
.find { display: flex; align-items: center; gap: 9px; height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--slate-a2); color: var(--fg-muted); }
.find:focus-within { border-color: var(--indigo-8); box-shadow: 0 0 0 2px var(--indigo-a4); }
.find input { flex: 1; min-width: 0; height: 100%; border: 0; background: none; color: var(--fg); font: inherit; font-size: 14px; outline: none; }
.rows { margin: 0; padding: 0; list-style: none; }
.rows li { display: flex; align-items: center; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--slate-a3); }
.rows li > span { flex: 1; min-width: 0; color: var(--fg); font-size: 14px; }
details { margin-top: 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--slate-a2); }
summary { display: flex; align-items: center; gap: 8px; padding: 11px 14px; border-radius: 10px; color: var(--fg); font-size: 14px; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary:hover { background: var(--slate-a2); }
summary:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }
summary b { font-weight: 500; }
.hint { flex: 1; min-width: 0; color: var(--fg-muted); font-size: var(--text-sm); }
.chev { flex: none; color: var(--fg-muted); transition: transform 0.15s; }
details[open] .chev { transform: rotate(90deg); }
.n { color: var(--fg-faint); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
.n.some { color: var(--indigo-11); }
details .rows { padding: 0 14px 4px 36px; }
details .rows li:last-child { border-bottom: 0; }
.none { margin: 0; color: var(--fg-muted); }
@media (max-width: 600px) {
  .hint { visibility: hidden; }
  details .rows { padding-left: 14px; }
  .rows li .pick { padding-inline: 9px; }
}
</style>
