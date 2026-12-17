<script setup lang="ts">
// Projects other than Caribou: the SolidCraft designs on main, and a new design (from the sample
// plate, blank, or an imported JSON file). Both open in the SolidCraft editor.
import { computed, ref } from 'vue';
import { isPhone } from './device';
import { cadFile, cadFolder, short } from './repository';
import type { Index } from './GitApi';

const props = defineProps<{ project: string; index: Index; taken: string[]; busy: boolean; ready: boolean }>();
const emit = defineEmits<{ view: [name: string]; edit: [name: string]; create: [name: string, sample: boolean]; upload: [name: string, file: File] }>();

const editingHere = !isPhone();
const name = ref('');
const valid = computed(() => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name.value) &&
  !props.index.designs.some(d => d.name === name.value) && !props.taken.includes(name.value));

function chosen(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file && valid.value) emit('upload', name.value, file);
}
</script>

<template>
  <div class="content">
    <article class="box">
      <code>main / {{ short(index.base_sha) }}</code>
      <h2>SolidCraft designs</h2>
      <p v-if="!index.designs.length">No designs under <code>{{ cadFolder(project) }}</code> yet. Existing build123d sources stay in place.</p>
      <p v-if="!editingHere">Viewing and editing designs work on a computer.</p>
      <div v-for="design of index.designs" :key="design.name" class="row design">
        <strong class="grow">{{ design.name }}</strong>
        <div v-if="editingHere" class="row section-actions">
          <button :disabled="busy || !ready" @click="emit('view', design.name)">View 3D</button>
          <button :disabled="busy || !ready" @click="emit('edit', design.name)">Edit a copy</button>
        </div>
      </div>
    </article>
    <article v-if="editingHere" class="box">
      <h3>New design</h3>
      <label>File name<input v-model.trim="name" maxlength="80" placeholder="sample-plate" /></label>
      <p v-if="name && !valid">Choose an unused name with lowercase letters, numbers and single hyphens.</p>
      <p v-else>{{ cadFile(project, name || '…') }} · local until you publish</p>
      <div class="row actions">
        <button class="primary" :disabled="!valid || busy" @click="emit('create', name, true)">Try sample plate</button>
        <button :disabled="!valid || busy" @click="emit('create', name, false)">Blank design</button>
        <label v-if="valid" class="upload">Import JSON<input type="file" accept=".json" @change="chosen" /></label>
      </div>
    </article>
  </div>
</template>

<style scoped src="./cad.css"></style>
<style scoped>
.content { margin-bottom: 16px; }
.design .grow { flex-basis: 115px; }
.section-actions { gap: 7px; }
@media (max-width: 620px) { .section-actions { width: 100%; } .section-actions button { padding: 9px 8px; } }
</style>
