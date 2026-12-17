<script setup lang="ts">
// The part picked in the inline assembly: its part number and, for a shared definition, how
// many places use it. Read from the section's JSON at this revision (LinkedParts.ts); the
// assembly view highlights every placement and offers Edit all or Make this one independent.
import { computed, shallowRef, watch } from 'vue';
import { isLinked, locate, namesOf, readSection } from './LinkedParts';
import type { ReadSection, Section } from './assembly';

export interface LinkedInfo {
  component: number; path: number[]; placements: number;
  part: string; title: string; instance: string;
  names: string[]; // every shown body of every placement, to highlight
}
const props = defineProps<{ section: Section; sha: string; read: ReadSection; picked: string; names: string[] }>();
const emit = defineEmits<{ found: [info?: LinkedInfo] }>();
// Plain objects: namesOf() compares definitions by identity, so never a reactive proxy.
const at = shallowRef<ReturnType<typeof locate>>();
const linked = computed(() => isLinked(at.value?.definition));

let ticket = 0;
watch(() => [props.section, props.sha, props.picked, props.names] as const, async () => {
  const mine = ++ticket;
  let info: LinkedInfo | undefined;
  try {
    const section = readSection(await props.read(props.section, props.sha));
    if (mine !== ticket) return;
    const found = section && locate(section, props.picked, props.names);
    at.value = found;
    const d = found?.definition;
    if (section && found && d && isLinked(d))
      info = { component: d.component, path: found.placement.path, placements: d.placements.length,
        part: d.part, title: d.title, instance: found.placement.instance, names: namesOf(section, d, props.names) };
  } catch { if (mine === ticket) at.value = undefined; }
  if (mine === ticket) emit('found', info);
}, { immediate: true });
</script>

<template>
  <span v-if="at" class="part" :title="picked">
    <b>{{ at.definition.part || at.definition.title }}</b>
    <span v-if="at.definition.part" class="name">{{ at.definition.title }}</span>
    <span v-if="linked" class="used" role="status">Used in {{ at.definition.placements.length }} places</span>
  </span>
</template>

<style scoped>
.part {display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 8px;min-width:0}
b {color:#7af8dd;font-weight:600}
.name {color:#d6e0ef;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px}
.used {color:#ffd38a;font-weight:600;white-space:nowrap}
</style>
