// The Senate: the six members who look after Arrow's treasury and review paid
// work (Gavin, Dec 11). The workspace has no Senate role yet, so live a lead
// stands in; the demo menu has a checkbox for it.
import { computed } from 'vue';
import { remote } from '../lib/backend';
import { session } from '../lib/session';
import { state } from './threads/store';

export const inSenate = computed(() => (remote ? session.member?.role === 'lead' : !!state.senate));
