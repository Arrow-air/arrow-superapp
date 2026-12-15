<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { remote } from '../../lib/backend';
import { requireSignIn, session } from '../../lib/session';
import { SAMPLE_PEOPLE } from '../../data/registry-sample';
import { wallets } from '../../modules/wallet/wallet';
import MarkdownEditor from '../../lib/MarkdownEditor.vue';
import { BASIC, KINDS, RULES, arrow, capWords, loadGovernance, myArrowNow, myCompanies, propose, setCompany, type Kind } from '../../modules/governance/governance';
import '../../modules/registry/registry.css';

// A new proposal: what it asks (in Markdown, with a preview of the page),
// what kind it is, its choices, and whom it pays (they sit out its vote).
// Voting opens a day after it's published.
const router = useRouter();
onMounted(() => { document.title = 'New proposal · Arrow DAO'; void loadGovernance(); });
const title = ref('');
const body = ref('');
const kind = ref<Kind>('governance');
const named = ref(false);
const choices = ref<string[]>(['', '']);
const discussion = ref('');
const payees = ref<string[]>([]);
const orgs = ref('');
const busy = ref(false);
const error = ref('');
const key = `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const people = computed(() => (remote
  ? Object.values(session.members).map((m) => ({ id: m.user_id, name: m.display_name }))
  : SAMPLE_PEOPLE.filter((p) => p.joined).map((p) => ({ id: p.id, name: p.name }))).sort((a, b) => a.name.localeCompare(b.name)));
const pick = ref('');
function addPayee() { if (pick.value && !payees.value.includes(pick.value)) payees.value.push(pick.value); pick.value = ''; }
const nameOf = (id: string) => people.value.find((p) => p.id === id)?.name ?? id;
const enough = computed(() => myArrowNow.value >= RULES.proposeMin);
const isLead = computed(() => (remote ? session.member?.role === 'lead' : true));
const words = capWords(RULES.cap);
async function publish() {
  if (!requireSignIn()) return;
  busy.value = true; error.value = '';
  try {
    const id = await propose({
      title: title.value, body: body.value, kind: kind.value, choices: named.value ? choices.value : BASIC,
      discussion: discussion.value, payees: payees.value, payeeOrgs: orgs.value.split(',').map((o) => o.trim()).filter(Boolean), key,
    });
    void router.push(`/dao/proposals/${id}`);
  } catch (e) { error.value = (e as Error).message; } finally { busy.value = false; }
}
const company = ref('');
const companyError = ref('');
async function addCompany() { companyError.value = ''; try { await setCompany(company.value, true); company.value = ''; } catch (e) { companyError.value = (e as Error).message; } }
</script>

<template>
  <div class="view read newp rg" data-new-proposal-page>
    <RouterLink class="back" to="/dao/proposals">All proposals</RouterLink>
    <h1 class="view-title">New proposal</h1>
    <p class="view-lede" data-new-rules>
      Proposing takes {{ RULES.proposeMin.toLocaleString('en-US') }} ARROW in your linked wallets. Voting opens a day after you publish and runs 7 days; it needs {{ arrow(RULES.quorum) }} ARROW counted, Abstain included.
      No account counts for more than {{ words.share }} of the ARROW counted, so it needs at least {{ words.accounts }} accounts voting.
    </p>
    <p class="have" :class="{ short: !enough }" data-propose-weight>
      Your linked wallets: {{ Math.round(myArrowNow).toLocaleString('en-US') }} ARROW{{ enough ? '.' : `, short of ${RULES.proposeMin.toLocaleString('en-US')}.` }}
      <button v-if="!enough" class="link" type="button" @click="wallets.linkOpen = true">Link a wallet</button>
    </p>

    <form class="form" @submit.prevent="publish">
      <label class="f"><span>Title</span><input v-model="title" type="text" maxlength="200" required placeholder="What it decides, in one line" /></label>
      <fieldset class="f kinds">
        <legend>Kind</legend>
        <label v-for="(k, id) in KINDS" :key="id" class="opt" :class="{ on: kind === id }"><input v-model="kind" type="radio" :value="id" /> <b>{{ k.label }}</b> <span class="muted">{{ k.hint }}</span></label>
      </fieldset>
      <div class="f">
        <span id="np-body">The proposal <span class="muted">(Markdown: headings, lists, links, tables; Preview shows the page)</span></span>
        <MarkdownEditor v-model="body" label="The proposal" :rows="12" :shift="1" placeholder="What changes, why, what it costs, and what happens if it passes" aria-describedby="np-body" />
      </div>
      <fieldset class="f">
        <legend>Choices</legend>
        <label class="inline"><input v-model="named" type="checkbox" /> Named choices instead of For, Against, Abstain</label>
        <div v-if="named" class="choices">
          <input v-for="(c, i) in choices" :key="i" v-model="choices[i]" type="text" maxlength="80" :placeholder="`Choice ${i + 1}`" :aria-label="`Choice ${i + 1}`" />
          <button v-if="choices.length < 20" class="btn sm ghost" type="button" @click="choices.push('')">Add a choice</button>
        </div>
      </fieldset>
      <label class="f"><span>Discussion <span class="muted">(a forum link or a thread id, optional)</span></span><input v-model="discussion" type="text" maxlength="300" /></label>
      <fieldset class="f">
        <legend>Whom it pays <span class="muted">(they sit out its vote)</span></legend>
        <template v-if="isLead">
          <div class="row">
            <select v-model="pick" aria-label="A member it pays" @change="addPayee"><option value="">A member…</option><option v-for="m in people" :key="m.id" :value="m.id">{{ m.name }}</option></select>
          </div>
          <p v-if="payees.length" class="chips"><span v-for="id in payees" :key="id" class="chip">{{ nameOf(id) }} <button type="button" aria-label="Remove" @click="payees = payees.filter((x) => x !== id)">✕</button></span></p>
          <input v-model="orgs" type="text" maxlength="200" placeholder="Companies it pays, comma between (JPL, JW…)" aria-label="Companies it pays" />
        </template>
        <template v-else>
          <input v-model="orgs" type="text" maxlength="200" placeholder="A company you're part of that this pays" aria-label="Companies it pays" />
          <p class="muted small">Only a lead can name other members, or a company you're not part of, as payees.</p>
        </template>
      </fieldset>
      <button class="btn primary lg" type="submit" :disabled="busy || !title.trim() || !enough" data-publish>{{ busy ? 'Reading the chains…' : 'Publish' }}</button>
      <p v-if="error" class="err" role="alert" data-propose-error>{{ error }}</p>
    </form>

    <section class="view-section mine" aria-labelledby="c-h">
      <h2 id="c-h">Your companies</h2>
      <p class="muted small">So a vote that pays one of them knows you sit out. Anyone can see this list.</p>
      <p v-if="myCompanies.length" class="chips" data-my-companies><span v-for="o in myCompanies" :key="o" class="chip">{{ o }} <button type="button" :aria-label="`Remove ${o}`" @click="setCompany(o, false)">✕</button></span></p>
      <form class="row" @submit.prevent="addCompany"><input v-model="company" type="text" maxlength="40" placeholder="JPL" aria-label="A company you're part of" /><button class="btn sm" type="submit" :disabled="!company.trim()">Add</button></form>
      <p v-if="companyError" class="err">{{ companyError }}</p>
    </section>
  </div>
</template>

<style scoped>
/* A form people write in (Gavin, Dec 11): reading-size text in the fields,
   labels you can see, more room, and white for what's chosen and the main
   button instead of the app's purple. */
.newp { max-width: 760px; }
.back { display: inline-block; margin-bottom: 12px; color: var(--fg-muted); font-size: var(--text-sm); text-decoration: none; }
.have { margin: 10px 0 28px; color: var(--fg-2); font-size: var(--text-base); }
.have.short { color: var(--amber-11, var(--fg-2)); }
.link { padding: 0; border: 0; background: none; color: var(--fg); font: inherit; font-weight: 500; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.form { display: grid; gap: 24px; }
.f { display: grid; gap: 8px; margin: 0; padding: 0; border: 0; font-size: var(--text-nav); color: var(--fg); font-weight: 500; }
.f .muted { font-weight: var(--weight-text); }
.f legend { margin-bottom: 8px; padding: 0; color: var(--fg); }
input[type='text'], textarea, select { box-sizing: border-box; width: 100%; height: 42px; padding: 0 14px; border: 1px solid var(--slate-a5); border-radius: 10px; background: var(--slate-a2); color: var(--fg); font: inherit; font-weight: var(--weight-text); font-size: var(--text-read); letter-spacing: var(--tracking-read); transition: border-color 120ms; }
input[type='text']::placeholder { color: var(--fg-faint); }
input[type='text']:hover, select:hover { border-color: var(--slate-a7); }
input[type='text']:focus, select:focus { outline: none; border-color: var(--fg-2); }
textarea { height: auto; padding: 10px 14px; resize: vertical; line-height: var(--leading-read); }
.f :deep(textarea), .f :deep(.mde-preview) { font-size: var(--text-read); line-height: var(--leading-read); letter-spacing: var(--tracking-read); padding: 14px 16px; }
.kinds { gap: 8px; }
.opt { display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 0 14px; border: 1px solid var(--slate-a4); border-radius: 10px; font-size: var(--text-md); font-weight: var(--weight-text); cursor: pointer; transition: border-color 120ms, background 120ms; }
.opt:hover { border-color: var(--slate-a7); }
.opt b { font-weight: 600; }
.opt input { width: 16px; height: 16px; margin: 0; accent-color: var(--fg); }
.opt.on { border-color: var(--fg-2); background: var(--slate-a3); }
input[type='checkbox'] { width: 16px; height: 16px; margin: 0; accent-color: var(--fg); }
/* The main button: white, like the Vote button. */
.newp .btn.primary { height: 44px; background: var(--fg); color: var(--bg); font-size: var(--text-md); font-weight: 600; }
.newp .btn.primary:hover:not(:disabled) { background: color-mix(in oklab, var(--fg) 85%, var(--bg)); }
.newp .btn.primary:disabled { background: var(--slate-a4); color: var(--fg-muted); }
.inline { display: flex; align-items: center; gap: 10px; font-size: var(--text-md); font-weight: var(--weight-text); }
.choices { display: grid; gap: 6px; margin-top: 6px; }
.row { display: flex; gap: 6px; align-items: center; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0; }
.chip { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 4px 0 8px; border-radius: 6px; background: var(--slate-a3); color: var(--fg-2); font-size: var(--text-sm); }
.chip button { border: 0; background: none; color: var(--fg-muted); cursor: pointer; }
.muted { color: var(--fg-muted); }
.small { font-size: var(--text-sm); }
.err { color: var(--red-11); font-size: var(--text-sm); }
.mine { margin-top: 30px; }
</style>
