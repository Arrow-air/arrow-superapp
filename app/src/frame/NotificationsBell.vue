<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import Menu from './Menu.vue';
import Icon from './Icon.vue';
import { loadNotices, markAllSeen, notices, unread } from './notifications';
import { canPost } from '../modules/growth/work';

// The bell: what's new across every app. Opening it marks everything seen.
const items = computed(() =>
  notices.value.length
    ? notices.value.map((n) => ({ id: n.id, label: n.text, note: `${n.app} · ${n.when}`, dot: n.accent, to: n.to }))
    : [{ id: 'none', label: 'Nothing new', note: 'Senate decisions on your work and claims about to lapse show up here' }],
);
onMounted(loadNotices);
watch(canPost, (t) => { if (t) loadNotices(); });
</script>

<template>
  <Menu class="bell" :items="items" align="end">
    <template #trigger="{ open, toggle }">
      <button
        class="tbtn bellbtn"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="open"
        :aria-label="unread ? `Notifications, ${unread} new` : 'Notifications'"
        :title="unread ? `${unread} new` : 'Notifications'"
        data-bell
        @click="toggle(); markAllSeen()"
      >
        <Icon name="bell" :size="14" />
        <span v-if="unread" class="badge" aria-hidden="true">{{ unread }}</span>
      </button>
    </template>
  </Menu>
</template>

<style scoped>
.bellbtn { position: relative; width: 30px; height: 30px; padding: 0; justify-content: center; }
.badge {
  position: absolute;
  top: 3px;
  right: 2px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 7px;
  background: var(--red-9);
  color: #fff;
  font-size: 9.5px;
  font-weight: 650;
  line-height: 14px;
  text-align: center;
  box-shadow: 0 0 0 2px var(--toolbar-bg, var(--surface-header));
  pointer-events: none;
}
.bell :deep(.menu) { width: 320px; white-space: normal; }
.bell :deep(.menu-item) { white-space: normal; }
.bell :deep(.dot) { align-self: flex-start; margin-top: 6px; }
</style>
