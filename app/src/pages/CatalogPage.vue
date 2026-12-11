<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Avatar from '../modules/threads/Avatar.vue';
import StepViewer from '../lib/StepViewer.vue';
import { ActionList, KitCard, KitSection, Tag } from '../frame/kit';
import { attachments, statusLabel, type AttachmentStatus } from '../data/attachments';
import { stageTone } from '../data/attachmentStage';
import { personById } from '../data/people';
import { isOpen, state } from '../modules/threads/store';
import { zonePath } from '../frame/nav';

// Every attachment Quiver has, in two tiers (Gavin, Dec 10): what's been built
// (flown, prototyped, or designed as a reference), as cards with a picture and
// proof; then what's specified and waiting for someone to build it, as a list
// with a way to take it on. Each opens in the peek panel (?attachment=).
const route = useRoute();
const router = useRouter();
const built: AttachmentStatus[] = ['flown', 'prototype', 'designed', 'reference'];
const proven = computed(() => built.flatMap((s) => attachments.filter((a) => a.status === s)));
const open = computed(() => attachments.filter((a) => a.status === 'defined'));
const openThreads = (zone?: string) => (zone ? state.threads.filter((t) => t.zone === zone && isOpen(t)).length : 0);
const peek = (id: string) => router.replace({ query: { ...route.query, attachment: id } });
const grabs = computed(() => open.value.map((a) => ({ id: a.id, title: a.name, desc: a.what, icon: a.icon, link: a.links[0] ? { label: 'Requirements', url: a.links[0].url } : undefined })));
const takeOn = (id: string) => router.push(zonePath(open.value.find((a) => a.id === id)?.zone ?? 'concepts'));
</script>

<template>
  <div class="view">
    <div class="view-head">
      <div>
        <h1 class="view-title">Attachments</h1>
        <p class="view-lede">
          Quiver carries payloads on three quick-release ports: bottom and two sides, each with power, Ethernet, CAN and a PWM channel. Everything here builds against
          <RouterLink :to="zonePath('interface')">the attachment interface</RouterLink>. Have an idea?
          <RouterLink :to="zonePath('attachment-ideas')">Propose it</RouterLink>.
        </p>
      </div>
    </div>

    <KitSection title="Built for Quiver" :count="proven.length">
      <div class="grid">
        <KitCard
          v-for="a in proven"
          :key="a.id"
          :data-attachment="a.id"
          :title="a.name"
          :icon="a.icon"
          :stage="{ tone: stageTone[a.status], label: statusLabel[a.status] }"
          :current="route.query.attachment === a.id"
          @open="peek(a.id)"
        >
          <template v-if="a.step" #pic><StepViewer :src="a.step" :label="a.name" still /></template>
          {{ a.what }}
          <template v-if="a.tags?.length" #tags><Tag v-for="t in a.tags" :key="t">{{ t }}</Tag></template>
          <template v-if="a.champion || openThreads(a.zone)" #foot>
            <span v-if="a.champion" class="champ"><Avatar v-for="c in a.champion" :key="c" :id="c" :size="16" /> {{ a.champion.map((c) => personById(c)?.name).join(', ') }}</span>
            <span v-if="openThreads(a.zone)" class="threads">{{ openThreads(a.zone) }} open {{ openThreads(a.zone) === 1 ? 'thread' : 'threads' }}</span>
          </template>
        </KitCard>
      </div>
    </KitSection>

    <KitSection title="Up for grabs" hint="requirements written, waiting for a builder" :count="open.length">
      <ActionList :items="grabs" action="Take this on" @open="peek" @act="takeOn" />
    </KitSection>
  </div>
</template>

<style scoped>
/* Two across, so the four built today sit as an even 2 × 2 (STYLE.md). */
.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.champ { display: inline-flex; align-items: center; gap: 4px; }
.threads { color: var(--accent-text); }
@media (max-width: 767px) { .grid { grid-template-columns: minmax(0, 1fr); } }
</style>
