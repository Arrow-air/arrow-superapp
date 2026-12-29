// Joining has a quiet frame: the lockup, your avatar and a way out, with none of
// the app's navigation. JoinPage sets this false to bring the whole frame back:
// once someone's in, and when they're editing a finished profile.
import { ref } from 'vue';
export const joining = ref(true);
