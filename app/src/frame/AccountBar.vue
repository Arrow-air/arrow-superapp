<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import Icon from './Icon.vue';
import Menu from './Menu.vue';
import WalletDrawer from './WalletDrawer.vue';
import NotificationsBell from './NotificationsBell.vue';
import logomark from '../assets/arrow-logomark-white.svg';
import { DEMO_AVATAR, balanceShow, contributor, formatMoney, quote, quoteValue, type BalanceShow, type Quote } from './account';
import { arrowLine, arrowRate, ethLine, ethRate, since, usd, usePrices, type Rate } from '../lib/prices';
import { arrowAmount, myArrow, myLinks } from '../modules/wallet/wallet';
import Avatar from '../modules/threads/Avatar.vue';
import LookAvatar from '../modules/registry/LookAvatar.vue';
import { myLook } from './me';
import { remote } from '../lib/backend';
import { session } from '../lib/session';
import { backTo } from './back';

// Top right: the bell and the dashboard button on their own, then a toolbar
// (after coss ui Toolbar) holding the balance with its quote select, and the
// contributor, which opens the wallet drawer.
// Quiet (joining, frame/quiet.ts): just the avatar.
const props = defineProps<{ quiet?: boolean }>();
// The demo's balance: the ARROW in the wallets linked in this browser.
// It's worth what the market says (lib/prices.ts); each currency in the menu
// names the price it uses, with its source and age.
usePrices();
const arrow = computed(() => arrowAmount(myArrow.value));
const money = (q: Quote) => formatMoney(quoteValue(myArrow.value, 'ARROW', q), q);
const value = computed(() => money(quote.value));
// With the value hidden, the menu doesn't show it either.
const showValue = computed(() => balanceShow.value === 'value' || balanceShow.value === 'both');
const showArrow = computed(() => balanceShow.value === 'arrow' || balanceShow.value === 'both');
const quotes = computed(() => [
  { id: 'USDC', label: 'USDC', hint: showValue.value ? money('USDC') : undefined, note: arrowLine() },
  { id: 'ETH', label: 'ETH', hint: showValue.value ? money('ETH') : undefined, note: ethLine() },
]);
// Each currency's price, split so the number can stand out from its source:
// "$0.106 per Arrow" then "DefiLlama · 26 min ago". A rate that isn't the
// current market price says so in amber.
function priceOf(r: Rate | null, unit: string) {
  if (!r) return { px: 'No price yet', src: '', warn: false };
  if (r.kind === 'policy') return { px: `${usd(r.usd)} per ${unit}`, src: 'AIP-010 policy rate', warn: true };
  return { px: `${usd(r.usd)} per ${unit}`, src: `${r.source} · ${r.kind === 'last' ? 'last known, ' : ''}${since(r.at)}`, warn: r.kind === 'last' };
}
const priceLines = computed<Record<string, ReturnType<typeof priceOf>>>(() => ({
  USDC: priceOf(arrowRate.value, 'Arrow'),
  ETH: priceOf(ethRate.value, 'ETH'),
}));

const shows = computed<{ id: BalanceShow; label: string }[]>(() => [
  { id: 'arrow', label: 'ARROW' },
  { id: 'value', label: quote.value },
  { id: 'both', label: 'Both' },
  { id: 'none', label: 'None' },
]);
const balanceLabel = computed(() => {
  const parts = [showArrow.value ? `${arrow.value} Arrow` : '', showValue.value ? `worth about ${value.value}` : ''].filter(Boolean);
  return `${parts.length ? `${parts.join(', ')}. ` : 'Balance hidden. '}Change currency or what shows`;
});
const walletOpen = ref(false);
// Live, signed in: the balance shows once a wallet is linked (the demo visitor
// always has one), and your name opens the same wallet drawer.
const showBalance = computed(() => !props.quiet && (!remote || myLinks.value.length > 0));
const whoName = computed(() => (remote ? session.member?.display_name ?? '' : contributor.name));
// Your Arrow when signed in (the demo visitor always is); the join wizard otherwise.
const route = useRoute();
const dashboard = computed(() => (!remote || session.userId ? '/you' : '/join'));
const onDashboard = computed(() => route.path === '/' || route.path === '/you' || route.path === '/join');
// On the dashboard the same button leads back to the workspace page you came from.
const dashTo = computed(() => (onDashboard.value ? backTo.value.path : dashboard.value));
const dashLabel = computed(() => (onDashboard.value ? `Back to ${backTo.value.label}` : 'Contributor Dashboard'));
</script>

<template>
  <div class="account">
    <NotificationsBell v-if="!quiet" />
    <RouterLink v-if="!quiet" class="tbtn dash" :to="dashTo" :aria-current="onDashboard ? 'page' : undefined" :aria-label="dashLabel" :title="dashLabel" data-dashboard-button>
      <Icon name="grid" :size="12" class="icon" />
      <span class="hide-md">Contributor Dashboard</span>
      <span class="show-md">Dashboard</span>
    </RouterLink>

    <button v-if="remote && !session.member && !quiet" class="tbtn signin" type="button" @click="session.signInOpen = true">Sign in</button>
    <div v-else-if="!remote || session.member" class="toolbar" role="toolbar" aria-label="Wallet">
      <Menu v-if="showBalance" class="hide-sm" :items="quotes" :current="quote" align="end" @select="quote = $event as Quote">
        <template #trigger="{ open, toggle }">
          <button
            class="tbtn balance"
            type="button"
            aria-haspopup="menu"
            :aria-expanded="open"
            :aria-label="balanceLabel"
            :title="balanceShow === 'none' ? 'Balance hidden' : arrowLine()"
            :data-show="balanceShow"
            @click="toggle"
          >
            <span class="token" aria-hidden="true"><img :src="logomark" alt="" /></span>
            <span v-if="showArrow" class="amount"><span class="num">{{ arrow }}</span> Arrow</span>
            <span v-if="showValue" class="approx"><template v-if="showArrow">≈ </template><span class="num">{{ value }}</span></span>
            <span v-if="arrowRate.kind === 'policy'" class="policy">policy rate</span>
            <svg class="chev-v" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 15 5 5 5-5M7 9l5-5 5 5" /></svg>
          </button>
        </template>
        <template #lead="{ item }">
          <span class="coin" :data-coin="item.id" aria-hidden="true">
            <template v-if="item.id === 'USDC'">$</template>
            <svg v-else viewBox="0 0 24 24"><path d="M12 2 5 12.2 12 16l7-3.8L12 2Zm0 15.4-7-3.8L12 22l7-8.4-7 3.8Z" /></svg>
          </span>
        </template>
        <template #text="{ item }">
          <span class="qtext">
            <span class="qname">{{ item.label }}</span>
            <span class="qline" :title="item.note">
              <span class="px">{{ priceLines[item.id].px }}</span>
              <span v-if="priceLines[item.id].src" class="src" :class="{ warn: priceLines[item.id].warn }">{{ priceLines[item.id].src }}</span>
            </span>
          </span>
        </template>
        <template #footer>
          <div class="show">
            <span class="show-l" id="show-l">Show</span>
            <div class="seg" role="radiogroup" aria-labelledby="show-l" data-balance-show>
              <button
                v-for="o in shows"
                :key="o.id"
                type="button"
                role="radio"
                :aria-checked="balanceShow === o.id"
                @click="balanceShow = o.id"
              >{{ o.label }}</button>
            </div>
          </div>
        </template>
      </Menu>

      <span v-if="showBalance" class="tsep hide-sm" aria-hidden="true"></span>

      <button
        class="tbtn who"
        type="button"
        aria-haspopup="dialog"
        :aria-expanded="walletOpen"
        :aria-label="`Open wallet for ${whoName}`"
        :title="`Open wallet for ${whoName}`"
        data-wallet-button
        @click="walletOpen = true"
      >
        <template v-if="remote">
          <Avatar id="me" :size="22" />
          <span class="hide-sm">{{ whoName }}</span>
          <span v-if="session.member && session.member.role !== 'member'" class="rolechip">{{ session.member.role }}</span>
        </template>
        <template v-else>
          <span class="avatar" :class="{ mine: myLook }" aria-hidden="true">
            <LookAvatar v-if="myLook" :look="myLook" :size="22" />
            <img v-else :src="DEMO_AVATAR" alt="" />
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
/* Top right (Gavin, Dec 10): the bell and the dashboard loose, as quiet ghost
   icons, then one capsule for you: the balance and the profile. It's an
   outline, not filled, so it doesn't read as another app capsule like the
   one on the left (Gavin, Dec 10). */
.account { display: flex; align-items: center; gap: 4px; }
.account > :deep(.menu-root > .tbtn), .account > .tbtn { height: 30px; border-radius: 8px; }
.account > .toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  margin-left: 4px;
  padding: 0 2px;
  border: 1px solid var(--slate-a5);
  border-radius: 8px;
  background: none;
  --toolbar-bg: var(--surface-header);
}
.account > .toolbar :deep(.tbtn) { height: 26px; border-radius: 6px; }
.account > .toolbar .tsep { height: 16px; margin-inline: 2px; }
/* The dashboard is its icon, named on hover. */
.dash { width: 30px; padding: 0; justify-content: center; text-decoration: none; }
.dash .icon { width: 14px; height: 14px; }
.dash .hide-md, .dash .show-md { display: none !important; }
.dash[aria-current='page'] { background: var(--toolbar-active); color: var(--fg); }

/* Balance: token badge, then amount and value on one line. The chevron's
   drawing has ~3.5px of air inside its box, so the right padding is smaller
   to leave the same visible space at each end. */
.balance { padding: 0 2px 0 4px; gap: 7px; }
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

/* The currency menu: a coin for each, the price, its source quieter. */
.coin {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 50%;
  font: 700 13px var(--font-sans);
  color: #fff;
}
.coin[data-coin='USDC'] { background: #2775ca; box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25); }
.coin[data-coin='ETH'] { background: var(--slate-4); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08), 0 0 0 1px var(--slate-a5); color: var(--fg); }
.coin svg { width: 14px; height: 14px; fill: currentColor; }
.qtext { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.qname { color: var(--fg); font-weight: 600; }
.qline { display: flex; align-items: baseline; gap: 8px; white-space: nowrap; font-size: var(--text-sm); }
.px { color: var(--fg-2); font-variant-numeric: tabular-nums; }
.src { color: var(--fg-faint); }
.src.warn { color: var(--amber-11); }
:deep(.menu-item) .main { gap: 10px; }

/* The Show switch under the currencies. */
.show { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.show-l { color: var(--fg-muted); font-size: var(--text-sm); }
.seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 7px; background: var(--slate-a3); }
.seg button { height: 22px; padding: 0 8px; border: 0; border-radius: 5px; background: none; color: var(--fg-muted); font-size: var(--text-sm); font-weight: 500; cursor: pointer; }
.seg button:hover { color: var(--fg-2); }
.seg button[aria-checked='true'] { background: var(--slate-a5); color: var(--fg); }
.seg button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--focus-ring); }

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
.avatar.mine { border-radius: 50%; background: none; box-shadow: none; }
.avatar > img { width: 100%; height: 100%; border-radius: inherit; object-fit: cover; }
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
