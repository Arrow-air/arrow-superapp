<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { remote } from '../../lib/backend';
import { ARCHIVE, KINDS, RULES, arrow, capWords, gov, loadGovernance, outcomeLabel, phaseOf, tally, until, type Proposal } from '../../modules/governance/governance';
import { countOn, loadDiscussion } from '../../modules/governance/discussion';
import '../../modules/registry/registry.css';

// Arrow's proposals: voting now, opening soon, closed. The rules sit at the
// top: Snapshot's, plus the one-account cap (Dec 6 2026), and where closed
// votes are copied (Arrow-air/dao-votes, Dec 7 2026).
const route = useRoute();
onMounted(() => { document.title = 'Proposals · Arrow DAO'; void loadGovernance(); void loadDiscussion(); });
const talkLine = (p: Proposal) => { const n = countOn(p); return n ? ` · ${n} ${n === 1 ? 'comment' : 'comments'}` : ''; };
const view = computed(() => String(route.query.view ?? 'all'));
const groups = computed(() => {
  const by = (ph: string) => gov.proposals.filter((p) => phaseOf(p) === ph || (ph === 'closed' && phaseOf(p) === 'withdrawn'));
  const all = [
    { id: 'active', label: 'Voting now', list: by('active') },
    { id: 'pending', label: 'Opening soon', list: by('pending') },
    { id: 'closed', label: 'Closed', list: by('closed') },
  ];
  return view.value === 'all' ? all : all.filter((g) => g.id === view.value);
});
function line(p: Proposal) {
  const t = tally(p);
  const ph = phaseOf(p);
  if (ph === 'pending') return `Voting opens ${until(p.startsAt)}`;
  if (ph === 'active') return `Closes ${until(p.endsAt)} · ${arrow(t.total)} of ${arrow(p.quorum)} quorum · ${t.voters} ${t.voters === 1 ? 'voter' : 'voters'}`;
  if (ph === 'withdrawn') return `Withdrawn${p.cancelReason ? `: ${p.cancelReason}` : ''}`;
  const lead = t.winner ? `${p.choices[t.winner - 1]} ${arrow(t.scores[t.winner - 1])}` : '';
  return `${outcomeLabel[t.outcome]}${lead && t.outcome !== 'no quorum' ? ` · ${lead}` : ''} · ${arrow(t.total)} counted`;
}
const words = capWords(RULES.cap);
const bars = (p: Proposal) => { const t = tally(p); return t.scores.map((s, i) => ({ label: p.choices[i], share: t.total ? s / t.total : 0 })).filter((b) => b.share > 0); };
</script>

<template>
  <div class="view dao rg" data-proposals>
    <div class="view-head">
      <div>
        <h1 class="view-title">Proposals</h1>
        <p class="view-lede">
          Arrow's binding votes, here since Snapshot stopped taking the space's proposals. Snapshot's rules carry over: {{ RULES.proposeMin.toLocaleString('en-US') }} ARROW to propose,
          voting opens a day later and runs 7 days, a {{ arrow(RULES.quorum) }} quorum, and your ARROW on Ethereum and Optimism plus vesting, in the wallets you linked.
          One rule is new: no account counts for more than {{ words.share }} of the ARROW counted, so a vote needs at least {{ words.accounts }} accounts.
          Every closed vote is copied to a <a :href="ARCHIVE.url" target="_blank" rel="noopener" data-archive-link>public record</a>.
        </p>
        <p v-if="!remote" class="sample" data-sample-note>Sample proposals and voters, not real.</p>
      </div>
      <RouterLink class="btn primary" to="/dao/proposals/new" data-new-proposal>New proposal</RouterLink>
    </div>

    <p v-if="gov.phase === 'loading' || gov.phase === 'idle'" class="muted" role="status">Loading proposals…</p>
    <p v-else-if="gov.phase === 'error'" class="err">Couldn't load proposals: {{ gov.error }}</p>
    <p v-else-if="gov.unavailable" class="muted" data-governance-off>Voting here isn't switched on yet.</p>
    <template v-else>
      <section v-for="g in groups" :key="g.id" class="view-section">
        <h2>{{ g.label }} <span v-if="g.list.length" class="n">{{ g.list.length }}</span></h2>
        <ul v-if="g.list.length" class="plist">
          <li v-for="p in g.list" :key="p.id">
            <RouterLink :to="`/dao/proposals/${p.id}`" class="prow" :data-proposal="p.id">
              <span class="pid mono">{{ p.id }}</span>
              <span class="pmain">
                <span class="ptitle">{{ p.title }}</span>
                <span class="pline">{{ line(p) }}<span data-comment-count>{{ talkLine(p) }}</span></span>
                <span v-if="bars(p).length" class="pbars" aria-hidden="true">
                  <span v-for="b in bars(p)" :key="b.label" class="pbar" :style="{ width: `${Math.max(2, b.share * 100)}%` }" :title="`${b.label} ${Math.round(b.share * 100)}%`"></span>
                </span>
              </span>
              <span class="kind" :data-kind="p.kind">{{ KINDS[p.kind].label }}</span>
            </RouterLink>
          </li>
        </ul>
        <p v-else class="muted">None.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.dao { max-width: 980px; }
.view-head { align-items: flex-start; }
.sample { margin: 8px 0 0; color: var(--amber-11, var(--fg-muted)); font-size: var(--text-sm); }
.view-lede a { color: var(--indigo-11); }
.n { margin-left: 4px; color: var(--fg-muted); }
.plist { margin: 0; padding: 0; list-style: none; border: 1px solid var(--slate-a4); border-radius: 12px; overflow: hidden; }
.plist li + li { border-top: 1px solid var(--slate-a3); }
.prow { display: flex; align-items: flex-start; gap: 12px; padding: 12px 14px; color: inherit; text-decoration: none; }
.prow:hover { background: var(--slate-a2); }
.pid { flex: none; width: 34px; padding-top: 1px; color: var(--fg-muted); font-size: var(--text-sm); }
.mono { font-family: var(--font-mono); }
.pmain { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 0; }
.ptitle { color: var(--fg); font-weight: 500; font-size: var(--text-nav); line-height: 1.4; }
.pline { color: var(--fg-muted); font-size: var(--text-sm); }
.pbars { display: flex; gap: 2px; height: 4px; margin-top: 2px; max-width: 320px; }
.pbar { height: 4px; border-radius: 2px; background: var(--indigo-9); opacity: 0.85; }
.pbar + .pbar { background: var(--slate-8); }
.kind { flex: none; height: 20px; padding: 0 8px; border-radius: 6px; background: var(--slate-a3); color: var(--fg-muted); font-size: var(--text-xs); line-height: 20px; }
.kind[data-kind='funding'] { background: var(--amber-a3, var(--slate-a3)); color: var(--amber-11, var(--fg-muted)); }
.kind[data-kind='engineering'] { background: var(--indigo-a3, var(--slate-a3)); color: var(--indigo-11); }
.muted { color: var(--fg-muted); }
.err { color: var(--red-11); }
@media (max-width: 640px) { .view-head { flex-direction: column; } }
</style>
