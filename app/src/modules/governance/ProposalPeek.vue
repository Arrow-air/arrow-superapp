<script setup lang="ts">
import ProposalPage from '../../pages/dao/ProposalPage.vue';
import type { Proposal } from './governance';

// A proposal in the side pane: the same page, without its back link, so the
// list stays where it was (Gavin, Dec 11). The crumb's id opens the full page.
defineProps<{ item: Proposal; id: string }>();
</script>

<template>
  <ProposalPage :pid="id" peek />
</template>
