<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import Menu from './Menu.vue';
import WalletDrawer from './WalletDrawer.vue';
import logomark from '../assets/arrow-logomark-white.svg';
import { contributor, formatMoney, quote, quoteValue, type Quote } from './account';
import { arrowLine, arrowRate, ethLine, usePrices } from '../lib/prices';
import { arrowAmount, myArrow, myLinks } from '../modules/wallet/wallet';
import Avatar from '../modules/threads/Avatar.vue';
import { remote } from '../lib/backend';
import { session } from '../lib/session';
import { backTo } from './back';

// Top right: the dashboard button on its own, then a toolbar (after coss ui
// Toolbar) holding the balance with its quote select, and the contributor,
// which opens the wallet drawer.
// The demo's balance: the ARROW in the wallets linked in this browser.
// It's worth what the market says (lib/prices.ts); each currency in the menu
// names the price it uses, with its source and age.
usePrices();
const arrow = computed(() => arrowAmount(myArrow.value));
const money = (q: Quote) => formatMoney(quoteValue(myArrow.value, 'ARROW', q), q);
const value = computed(() => money(quote.value));
const quotes = computed(() => [
  { id: 'USDC', label: 'USDC', hint: money('USDC'), note: arrowLine() },
  { id: 'ETH', label: 'ETH', hint: money('ETH'), note: ethLine() },
]);
const walletOpen = ref(false);
// Live, signed in: the balance shows once a wallet is linked (the demo visitor
// always has one), and your name opens the same wallet drawer.
const showBalance = computed(() => !remote || myLinks.value.length > 0);
const whoName = computed(() => (remote ? session.member?.display_name ?? '' : contributor.name));
// Your Arrow when signed in (the demo visitor always is); the join wizard otherwise.
const route = useRoute();
const dashboard = computed(() => (!remote || session.userId ? '/you' : '/join'));
const onDashboard = computed(() => route.path === '/you' || route.path === '/join');
// On the dashboard the same button leads back to the workspace page you came from.
const dashTo = computed(() => (onDashboard.value ? backTo.value.path : dashboard.value));
const dashLabel = computed(() => (onDashboard.value ? `Back to ${backTo.value.label}` : 'Contributor Dashboard'));
</script>

<template>
  <div class="account">
    <RouterLink class="tbtn dash" :to="dashTo" :aria-current="onDashboard ? 'page' : undefined" :aria-label="dashLabel" :title="dashLabel" data-dashboard-button>
      <Icon name="grid" :size="12" class="icon" />
      <span class="hide-md">Contributor Dashboard</span>
      <span class="show-md">Dashboard</span>
    </RouterLink>

    <button v-if="remote && !session.member" class="tbtn signin" type="button" @click="session.signInOpen = true">Sign in</button>
    <div v-else class="toolbar" role="toolbar" aria-label="Wallet">
      <Menu v-if="showBalance" class="hide-sm" :items="quotes" :current="quote" align="end" @select="quote = $event as Quote">
        <template #trigger="{ open, toggle }">
          <button
            class="tbtn balance"
            type="button"
            aria-haspopup="menu"
            :aria-expanded="open"
            :aria-label="`${arrow} Arrow, worth about ${value}. ${arrowLine()}. Change currency`"
            :title="arrowLine()"
            @click="toggle"
          >
            <span class="token" aria-hidden="true"><img :src="logomark" alt="" /></span>
            <span class="amount"><span class="num">{{ arrow }}</span> Arrow</span>
            <span class="approx">≈ <span class="num">{{ value }}</span></span>
            <span v-if="arrowRate.kind === 'policy'" class="policy">policy rate</span>
            <svg class="chev-v" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 15 5 5 5-5M7 9l5-5 5 5" /></svg>
          </button>
        </template>
      </Menu>

      <span v-if="showBalance" class="tsep hide-sm" aria-hidden="true"></span>

      <button
        class="tbtn who"
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="walletOpen"
        :aria-label="`Open wallet for ${whoName}`"
        data-wallet-button
        @click="walletOpen = true"
      >
        <template v-if="remote">
          <Avatar id="me" :size="22" />
          <span class="hide-sm">{{ whoName }}</span>
          <span v-if="session.member && session.member.role !== 'member'" class="rolechip">{{ session.member.role }}</span>
        </template>
        <template v-else>
          <span class="avatar" aria-hidden="true">
            {{ contributor.name.slice(0, 1) }}
            <span class="status" title="Wallet connected"></span>
          </span>
          <span class="hide-sm">{{ contributor.name }}</span>
        </template>
      </button>
    </div>

    <WalletDrawer v-if="!remote || session.member" v-model:open="walletOpen" />
  </div>
</template>

<style scoped>
.account { display: flex; align-items: center; gap: var(--space-2); }
.dash { height: var(--control-height); padding-inline: 12px; border-radius: 10px; text-decoration: none; }
.dash[aria-current='page'] { background: var(--toolbar-active); color: var(--fg); }

/* Balance: token badge, then amount and value on one line. */
.balance { height: 28px; padding: 0 8px 0 4px; gap: 7px; }
.token {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--brand-fill);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25), 0 0 0 1px rgb(0 0 0 / 0.3);
}
/* The mark's centroid sits ~2.6% above its canvas centre, so it moves down
   by that much of its height to look centred in the circle. */
.token img { width: 10px; height: auto; transform: translateY(0.3px); }
.amount { color: var(--fg-2); font-weight: 500; }
.num { font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg); }
.approx { color: var(--fg-muted); font-weight: 400; }
.approx .num { color: var(--fg-2); }
.policy { color: var(--amber-11); font-weight: 400; }

/* Profile: avatar with initial and a connected dot. */
.who { padding-left: 3px; gap: 8px; color: var(--fg); }
.avatar {
  position: relative;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--avatar);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.3), inset 0 -1px 0 rgb(0 0 0 / 0.2), 0 0 0 1px rgb(0 0 0 / 0.3);
  color: var(--plum-1);
  font-size: var(--text-sm);
  font-weight: 700;
  text-shadow: 0 1px 0 rgb(255 255 255 / 0.2);
}
.status {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--jade-9);
  box-shadow: 0 0 0 2px var(--toolbar-bg);
}

.signin { height: 30px; padding: 0 14px; border-radius: 9px; background: var(--indigo-9); color: #fff; font-weight: 500; }
.signin:hover { background: var(--indigo-10); }
.rolechip { height: 18px; padding: 0 6px; border-radius: 5px; background: var(--indigo-a3); color: var(--indigo-11); font-size: 11px; line-height: 18px; font-weight: 500; }
.show-md { display: none; }
@media (max-width: 1279px) {
  .hide-md { display: none; }
  .show-md { display: inline; }
}
@media (max-width: 767px) {
  .hide-sm { display: none; }
  .show-md { display: none; }
  .who { padding-right: 3px; }
}
</style>
