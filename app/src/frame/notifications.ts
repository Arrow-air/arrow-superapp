import { computed, ref } from 'vue';
import { remote } from '../lib/backend';

// What's new for you across every app, in one place (the bell in the top bar).
// The demo shows sample activity; live, this is empty until the backend sends
// notifications. Each one links to where it happened and carries its app's
// accent, so the list reads by app at a glance.
export interface Notice { id: string; app: string; accent: string; text: string; when: string; to: string }

const sample: Notice[] = [
  { id: 'n1', app: 'DAO Voting', accent: 'var(--indigo-9)', text: 'Voting opened on “Ratify moving Arrow’s votes”', when: '2h', to: '/dao/proposals' },
  { id: 'n2', app: 'Longshot', accent: 'var(--amber-9)', text: '3 replies on “Cells for the next packs”', when: '5h', to: '/longshot/discussion' },
  { id: 'n3', app: 'Quiver', accent: 'var(--blue-9)', text: 'Your improvement is converging', when: '1d', to: '/quiver/overview' },
  { id: 'n4', app: 'Quiver', accent: 'var(--blue-9)', text: 'A bounty you follow was claimed', when: '2d', to: '/quiver/work' },
];

export const notices = computed<Notice[]>(() => (remote ? [] : sample));
const seen = ref(new Set<string>(JSON.parse(localStorage.getItem('arrow.seen') ?? '[]')));
export const unread = computed(() => notices.value.filter((n) => !seen.value.has(n.id)).length);
export function markAllSeen() {
  seen.value = new Set(notices.value.map((n) => n.id));
  localStorage.setItem('arrow.seen', JSON.stringify([...seen.value]));
}
