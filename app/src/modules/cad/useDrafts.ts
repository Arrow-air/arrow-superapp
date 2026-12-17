// Shared CAD drafts on one page (the stores and their rules are in GitDraft.ts): who's signed in
// to Arrow, so their drafts go to their account, and the project's drafts from the account and
// this browser, for the draft list (DraftList.vue) and the page.
import { reactive, shallowReactive, watch } from 'vue';
import { sb } from '../../lib/backend';
import { session } from '../../lib/session';
import { CadDrafts, accountStore, browserStore, type Clash, type Listed, type Where } from './GitDraft';
import { downloadJson } from './repository';

const count = (n: number) => n + (n === 1 ? ' draft' : ' drafts');

export function useDrafts(project: string) {
  // Reactive where the page shows it: which draft is open and where it's kept.
  const desk = shallowReactive(new CadDrafts(browserStore()));
  const state = reactive({
    /** The signed-in Arrow account: undefined until known, null when signed out. */
    user: (sb ? undefined : null) as string | null | undefined,
    listed: [] as Listed[],
    accountError: '',
    browserError: '',
    /** Sections with a different draft on the account and in this browser, from the last move. */
    clashes: [] as Clash[],
    /** What the last move did. */
    moved: '',
  });

  let known = () => {};
  const userKnown = new Promise<void>(resolve => { known = resolve; });
  function setUser(id: string | null) {
    known();
    if (state.user === id) return;
    state.user = id;
    desk.account = id && sb ? accountStore(sb) : null;
  }
  if (!sb) known();
  else {
    // Who's signed in now, without waiting for the workspace to load (lib/session.ts), then every
    // sign-in, sign-out or switch the app sees, including one made in another tab or on flights.
    sb.auth.getSession().then(({ data }) => { if (state.user === undefined) setUser(data.session?.user?.id ?? null); },
      () => { if (state.user === undefined) setUser(null); });
    watch(() => session.userId, id => setUser(id));
  }

  async function refresh() {
    const { drafts, accountError, browserError } = await desk.list(project);
    state.listed = drafts;
    state.accountError = accountError;
    state.browserError = browserError;
    // A clash lasts while both copies do, and follows each copy's latest revision: the choice is
    // between the two copies, whatever was saved in them since.
    state.clashes = state.clashes.flatMap(c => {
      const browser = drafts.find(d => d.where === 'browser' && d.key === c.browser.key);
      const account = drafts.find(d => d.where === 'account' && d.name === c.name);
      return browser && account ? [{ ...c, browser, account }] : [];
    });
  }
  return {
    desk, state, refresh,
    /** Once it knows who's signed in (or after 4 s without an answer: this browser's drafts for
     * now; the account's follow when the answer comes) and has listed the drafts. */
    async ready() {
      await Promise.race([userKnown, new Promise(resolve => setTimeout(resolve, 4000))]);
      await refresh();
    },
    async move() {
      const result = await desk.move(project);
      state.clashes = result.clashes;
      state.moved = [result.moved ? 'Moved ' + count(result.moved) + ' to your account.' : '',
        result.left ? count(result.left) + ' stayed in this browser. ' + result.note : ''].filter(Boolean).join(' ');
      await refresh();
    },
    /** Keeps one copy of a clashed section. The other is downloaded first, so choosing loses nothing. */
    async keep(clash: Clash, keep: Where) {
      const other = await desk.otherOf(clash, keep);
      if (other) downloadJson(other.document, other.name + (keep === 'browser' ? '-from-account' : '-from-browser'));
      await desk.keep(clash, keep);
      state.clashes = state.clashes.filter(c => c.name !== clash.name);
      await refresh();
    },
  };
}
