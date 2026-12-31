import { computed } from 'vue';
import { remote } from '../lib/backend';
import { lookFor } from '../lib/look';
import { session } from '../lib/session';

/** The visitor's own colour and picture, once they've picked them (lib/look.ts). */
export const myLook = computed(() => lookFor(remote ? session.userId : 'me'));
