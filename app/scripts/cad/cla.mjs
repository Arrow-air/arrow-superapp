// Arrow's Contributor License Agreement, checked before anything is proposed (decision d-90416).
//
// - "Use my GitHub account": Arrow's CLA list, the one cla-bot reads on every pull request,
//   looked up by GitHub login from this server (never from the browser).
// - "Submit through Arrow": an acceptance, recorded on the person's Arrow account, of the exact
//   text the app shows (src/modules/cad/cla/arrow-cla.md). publishing.mjs reads it.

// SHA-256 of src/modules/cad/cla/arrow-cla.md. cla.json next to it and the acceptance function in
// supabase/migrations/20261217003000_sa_cad_cla.sql hold the same value; test/cla.test.mjs keeps
// all three in step. A new CLA text needs a new migration as well as a new value here.
export const CLA_SHA256 = '301c134bbc45ceb60c870ff83367b1a84922193e2b753eae96ccf54adb64f31f';

// Answers {"isContributor": true|false} for ?checkContributor=<GitHub login>. Logins are
// compared exactly, as GitHub spells them (the API is case-sensitive, like cla-bot).
export const CLA_LIST = 'https://www.arrowair.com/api/v1/cla';

const SIGNED_FOR_MS = 10 * 60 * 1000; // a signature doesn't go away: reuse it for 10 minutes
const UNSIGNED_FOR_MS = 10 * 1000; // someone may be signing right now: ask again soon
const TIMEOUT_MS = 5000;
const MAX_ENTRIES = 5000;
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

// Returns status(login): 'signed', 'unsigned' or 'unavailable' (the list didn't answer clearly).
// Never throws. Concurrent questions about one login share a single request.
export function claList({ fetchImpl = globalThis.fetch, now = Date.now, url = CLA_LIST } = {}) {
  const answers = new Map(); // login -> { status, until }
  const pending = new Map(); // login -> Promise<status>

  async function ask(login) {
    let response;
    try {
      response = await fetchImpl(url + '?checkContributor=' + encodeURIComponent(login), {
        headers: { Accept: 'application/json', 'User-Agent': 'Arrow-Shared-CAD' },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return 'unavailable';
    }
    if (!response.ok) return 'unavailable';
    const body = await response.json().catch(() => null);
    // The list answers its own errors with 200 and no isContributor: never read that as "no".
    if (typeof body?.isContributor !== 'boolean') return 'unavailable';
    return body.isContributor ? 'signed' : 'unsigned';
  }

  function remember(login, status) {
    if (status === 'unavailable') return;
    const time = now();
    for (const [key, entry] of answers) if (entry.until <= time) answers.delete(key);
    if (answers.size >= MAX_ENTRIES) return;
    answers.set(login, { status, until: time + (status === 'signed' ? SIGNED_FOR_MS : UNSIGNED_FOR_MS) });
  }

  return async function status(login) {
    if (typeof login !== 'string' || !GITHUB_LOGIN.test(login)) return 'unavailable';
    const known = answers.get(login);
    if (known && known.until > now()) return known.status;
    if (!pending.has(login)) {
      const request = ask(login)
        .then((result) => {
          remember(login, result);
          return result;
        })
        .finally(() => pending.delete(login));
      pending.set(login, request);
    }
    return pending.get(login);
  };
}
