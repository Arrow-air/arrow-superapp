import { ref, watch } from 'vue';

// Whether the section sidebar is collapsed to its icon rail. A per-viewer
// preference, so it lives in localStorage.
const KEY = 'arrow.sidebar-collapsed';
const read = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
};
export const sidebarCollapsed = ref(read());
watch(sidebarCollapsed, (v) => { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* storage unavailable */ } });
export const toggleSidebar = () => (sidebarCollapsed.value = !sidebarCollapsed.value);


// The sidebar's width, per app: dragged from its edge, snapped to a few
// widths, remembered in this browser. Collapsing to the rail is separate.
export const SIDEBAR_WIDTHS = [232, 272, 320] as const;
const WKEY = 'arrow.sidebar-widths';
const readWidths = (): Record<string, number> => {
  try { return JSON.parse(localStorage.getItem(WKEY) ?? '{}'); } catch { return {}; }
};
export const sidebarWidths = ref(readWidths());
watch(sidebarWidths, (v) => { try { localStorage.setItem(WKEY, JSON.stringify(v)); } catch { /* storage unavailable */ } }, { deep: true });

// Sidebar groups you folded, as "app:group". Remembered in this browser.
const GKEY = 'arrow.sidebar-closed';
const readClosed = (): string[] => {
  try { return JSON.parse(localStorage.getItem(GKEY) ?? '[]'); } catch { return []; }
};
export const closedGroups = ref(new Set(readClosed()));
export function toggleGroup(key: string) {
  const s = new Set(closedGroups.value);
  if (s.has(key)) s.delete(key); else s.add(key);
  closedGroups.value = s;
  try { localStorage.setItem(GKEY, JSON.stringify([...s])); } catch { /* storage unavailable */ }
}
