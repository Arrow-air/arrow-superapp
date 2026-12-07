<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { pendingForumRequest } from '../lib/forum';
import { sendPasswordReset, session, setNewPassword, signInWithGitHub, signInWithPassword, signUpWithPassword } from '../lib/session';
import WalletChoices from '../modules/wallet/WalletChoices.vue';
import { useWallets } from '../modules/wallet/useWallets';
import {
  cancelWalletConnect, signInWithWallet, signInWithWalletConnect, walletConnectOn, walletError, walletSignInOn, type FoundWallet,
} from '../modules/wallet/wallet';

// Sign in with the same account as flights.arrowair.com: GitHub, or the email
// and password you use there. New people can make an account here too; the
// forum (dao.arrowair.com) sends its visitors to this box.
const email = ref('');
const password = ref('');
const error = ref('');
const sent = ref('');
const busy = ref(false);
const showEmail = ref(false);
const mode = ref<'signin' | 'signup' | 'reset'>('signin');
/** Showing the ways to reach a wallet; which one is waiting on its wallet. */
const choosing = ref(false);
const walletBusy = ref('');
const router = useRouter();
// Each opening starts clean: no message left from the last time.
watch(() => session.signInOpen, (o) => { if (o) { error.value = ''; sent.value = ''; choosing.value = false; } });
function to(m: typeof mode.value) {
  mode.value = m;
  error.value = '';
  sent.value = '';
}
function close() {
  if (walletBusy.value === 'walletconnect') cancelWalletConnect();
  session.signInOpen = false;
  session.signInFor = '';
  session.newPassword = false;
}
async function choosePassword() {
  busy.value = true;
  error.value = (await setNewPassword(password.value)) ?? '';
  busy.value = false;
  if (error.value) return;
  password.value = '';
  // Reset from the forum's sign-in: carry on to the forum.
  if (pendingForumRequest()) void router.replace('/forum/sign-in');
}
async function withPassword() {
  busy.value = true;
  error.value = '';
  const address = email.value.trim();
  if (mode.value === 'signin') {
    error.value = (await signInWithPassword(address, password.value)) ?? '';
    if (!error.value) session.signInFor = '';
  } else if (mode.value === 'signup') {
    error.value = (await signUpWithPassword(address, password.value)) ?? '';
    if (!error.value) sent.value = `Check ${address}: open the link we sent to confirm it, and you're signed in.`;
  } else {
    error.value = (await sendPasswordReset(address)) ?? '';
    if (!error.value) sent.value = `If ${address} has an Arrow account, a reset link is on its way. Open it in this browser to choose a new password.`;
  }
  busy.value = false;
}
// A wallet linked to an Arrow account signs in to that account (Sign in with
// Ethereum). On once the auth service has it switched on (VITE_WALLET_SIGN_IN).
// With one way to reach a wallet the button takes it; with several (wallets
// in this browser, WalletConnect) or none, it shows the choices.
const { found, looked, again, settled } = useWallets(() => session.signInOpen && walletSignInOn);
async function withWallet() {
  error.value = '';
  busy.value = true;
  await settled();
  busy.value = false;
  const ways = found.value.length + (walletConnectOn ? 1 : 0);
  if (ways !== 1) choosing.value = true;
  else if (found.value.length) await signWith(found.value[0]);
  else await signWithWalletConnect();
}
async function signIn(what: string, fn: () => Promise<void>) {
  busy.value = true;
  walletBusy.value = what;
  error.value = '';
  try {
    await fn();
    session.signInOpen = false;
  } catch (e) {
    if (session.signInOpen) error.value = walletError(e, true);
  } finally {
    busy.value = false;
    walletBusy.value = '';
  }
}
const signWith = (w: FoundWallet) => signIn(w.id, () => signInWithWallet(w));
const signWithWalletConnect = () => signIn('walletconnect', () => signInWithWalletConnect());
async function withGitHub() {
  busy.value = true;
  const { error: e } = await signInWithGitHub();
  if (e) { error.value = e.message; busy.value = false; }
}
</script>

<template>
  <div v-if="session.signInOpen" class="scrim" @click.self="close">
    <div v-if="session.newPassword" class="dlg" role="dialog" aria-modal="true" aria-labelledby="signin-title">
      <h2 id="signin-title">Choose a new password</h2>
      <p class="sub">The reset link signed you in. Pick the password you'll use from now on, here and on flights.arrowair.com.</p>
      <form class="pw" @submit.prevent="choosePassword">
        <input v-model="password" type="password" autocomplete="new-password" placeholder="New password" aria-label="New password" required />
        <button class="primary" type="submit" :disabled="busy || !password">Save password</button>
      </form>
      <p v-if="error" class="err">{{ error }}</p>
      <button class="close" type="button" aria-label="Close" @click="close">✕</button>
    </div>
    <div v-else class="dlg" role="dialog" aria-modal="true" aria-labelledby="signin-title">
      <template v-if="session.signInFor === 'forum'">
        <h2 id="signin-title">Sign in to the Arrow forum</h2>
        <p class="sub">Use your Arrow account, the same one as <a href="https://flights.arrowair.com" target="_blank" rel="noopener">flights.arrowair.com</a>. Already on the forum? Use the email address you use there and you keep your forum account.</p>
      </template>
      <template v-else-if="session.signInFor === 'join'">
        <h2 id="signin-title">Join Arrow</h2>
        <p class="sub">One Arrow account for this app, <a href="https://flights.arrowair.com" target="_blank" rel="noopener">flights.arrowair.com</a> and the forum. New here? Create an account; the link we email you brings you back to your profile.</p>
      </template>
      <template v-else>
        <h2 id="signin-title">Sign in to take part</h2>
        <p class="sub">Reading is open to everyone. To vote, propose and reply, sign in with the same account you use on <a href="https://flights.arrowair.com" target="_blank" rel="noopener">flights.arrowair.com</a>.</p>
      </template>
      <button class="gh" type="button" :disabled="busy" @click="withGitHub">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
        Continue with GitHub
      </button>
      <template v-if="walletSignInOn">
        <button v-if="!choosing" class="wallet" type="button" :disabled="busy" data-wallet-sign-in @click="withWallet">{{ walletBusy ? 'Waiting for the wallet…' : 'Sign in with a linked wallet' }}</button>
        <div v-else class="choices" data-wallet-choices>
          <WalletChoices :found="found" :looked="looked" :busy="walletBusy" verb="Sign in with" @pick="signWith" @walletconnect="signWithWalletConnect" @again="again" />
        </div>
      </template>
      <button v-if="!showEmail" class="link" type="button" @click="showEmail = true">Use email and password instead</button>
      <form v-else class="pw" @submit.prevent="withPassword">
        <input v-model="email" type="email" autocomplete="email" placeholder="Email" aria-label="Email" required />
        <input v-if="mode !== 'reset'" v-model="password" type="password" :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'" :placeholder="mode === 'signup' ? 'Choose a password' : 'Password'" aria-label="Password" required />
        <button class="primary" type="submit" :disabled="busy || !email || (mode !== 'reset' && !password)">
          {{ mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link' }}
        </button>
        <div class="modes">
          <button v-if="mode !== 'signin'" class="link inline" type="button" @click="to('signin')">I have an account</button>
          <button v-if="mode !== 'signup'" class="link inline" type="button" @click="to('signup')">Create an account</button>
          <button v-if="mode === 'signin'" class="link inline" type="button" @click="to('reset')">Forgot password?</button>
        </div>
      </form>
      <p v-if="sent" class="ok">{{ sent }}</p>
      <p v-if="error" class="err">{{ error }}</p>
      <button class="close" type="button" aria-label="Close" @click="close">✕</button>
    </div>
  </div>
</template>

<style scoped>
.scrim { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; background: rgb(0 0 0 / 0.45); backdrop-filter: blur(2px); }
.dlg { position: relative; width: min(380px, calc(100vw - 32px)); padding: 22px; border: 1px solid var(--slate-a5); border-radius: 14px; background: var(--surface); box-shadow: 0 24px 60px -12px rgb(0 0 0 / 0.5); }
h2 { margin: 0; font-size: 16px; font-weight: 600; color: var(--fg); }
.sub { margin: 8px 0 16px; color: var(--fg-2); font-size: var(--text-base); line-height: 1.55; }
.sub a { color: var(--indigo-11); }
.gh { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 36px; border: 0; border-radius: 9px; background: var(--fg); color: var(--surface); font: inherit; font-size: var(--text-nav); font-weight: 500; cursor: pointer; }
.gh svg { width: 16px; height: 16px; fill: currentColor; }
.gh:disabled { opacity: 0.6; }
.wallet { width: 100%; height: 34px; margin-top: 8px; border: 1px solid var(--slate-a5); border-radius: 9px; background: none; color: var(--fg); font: inherit; font-size: var(--text-nav); cursor: pointer; }
.wallet:disabled { opacity: 0.6; }
.choices { margin-top: 10px; }
.link { display: block; margin: 12px auto 0; padding: 0; border: 0; background: none; color: var(--fg-muted); font: inherit; font-size: var(--text-sm); cursor: pointer; }
.link:hover { color: var(--fg); }
.pw { display: grid; gap: 8px; margin-top: 14px; }
.pw input { height: 34px; padding: 0 10px; border: 1px solid var(--slate-a5); border-radius: 8px; background: var(--slate-a2); color: var(--fg); font: inherit; font-size: var(--text-base); outline: none; }
.primary { height: 34px; border: 0; border-radius: 8px; background: var(--indigo-9); color: #fff; font: inherit; font-size: var(--text-base); font-weight: 500; cursor: pointer; }
.primary:disabled { opacity: 0.4; }
.modes { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 14px; margin-top: 4px; }
.link.inline { display: inline; margin: 0; }
.ok { margin: 10px 0 0; color: var(--fg-2); font-size: var(--text-sm); line-height: 1.5; }
.err { margin: 10px 0 0; color: var(--red-11); font-size: var(--text-sm); }
.close { position: absolute; top: 12px; right: 12px; padding: 4px; border: 0; background: none; color: var(--fg-muted); cursor: pointer; }
</style>
