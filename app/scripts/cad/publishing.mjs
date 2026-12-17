// The only repositories the hosted publisher accepts. IDs, owners and destinations
// are not supplied by a draft. This module is not imported by the browser or MCP.
//
// Who may propose a change (decisions d-90416 and d-86f23; README.md, "Publishing rollout"):
// - "Submit through Arrow" (mode 'managed'): a signed-in Arrow member who has accepted Arrow's
//   CLA in the app. Arrow's GitHub App opens the pull request from Arrow-air/cad-submissions-<project>
//   and credits the member by their Arrow display name, or as "Arrow member <tag>" if they choose.
// - "Use my GitHub account" (mode 'personal'): a connected GitHub account on Arrow's CLA list, with
//   a public fork of the project and Arrow's GitHub App installed on that fork.
// CAD_PUBLISHING picks who: 'pilot' (only CAD_PILOT_ACTORS), 'open' (everyone these rules allow) or
// unset (read-only). CAD_BLOCKED_ACTORS refuses accounts in every mode.
//
// Pictures of the change (review-images.mjs): on either path, the PR description can show Before,
// After and Overlay pictures the browser rendered. This server re-encodes them and stores them with
// Arrow's installation on the submissions fork's review-images branch, never in the person's fork or
// on a proposal branch. The same host stores images attached to review comments (publish.images).
import {createHash, createHmac, createPrivateKey, sign} from 'node:crypto';
import {githubCad} from './github.mjs';
import {rebuildGate} from './rebuild.mjs';
import {CLA_SHA256, claList} from './cla.mjs';
import {GITHUB_REPOS} from './lib.mjs';
import {imageHost, preparePictures} from './review-images.mjs';

const app=6240131, org=95196043, installation=193428694;
const APP_SLUG='arrow-shared-cad';
const projects=new Map([
  ['caribou',{source:1196226257,fork:1498818175}],
  ['quiver',{source:899092559,fork:1498783466}],
  ['longshot',{source:1205681800,fork:1498783591}],
]);
const fail=(error,status=403)=>{throw Object.assign(new Error(error),{status})};
const digest=x=>createHash('sha256').update(x).digest('hex');
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const url='https://api.github.com';
const options=(token,method='GET')=>({method,redirect:'error',signal:AbortSignal.timeout(16000),
  headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'Arrow-Shared-CAD','X-GitHub-Api-Version':'2022-11-28'}});

async function json(fetchImpl,path,opts,missing=false){
  let r;
  try{r=await fetchImpl(url+path,opts);}catch{fail('GitHub did not respond. Check your connection.',503)}
  if(missing&&r.status===404)return null;
  if(!r.ok)fail('Cannot verify GitHub access. Check the installation and reconnect.',r.status===429?429:403);
  try{return await r.json()}catch{fail('Unexpected GitHub response.',502)}
}

// Issue separate, short-lived grants. No contents write permission on upstream,
// no access to other projects or personal installations. Revoke on completion.
export function installationGrants(key,fetchImpl=globalThis.fetch){
  const pem=createPrivateKey(key);
  if(pem.asymmetricKeyType!=='rsa')throw Error('Expected a GitHub App signing key.');
  return async (project,side,work)=>{
    const ids=projects.get(project);
    if(!ids||!['source','fork'].includes(side))fail('Unknown project or role.');
    const permissions=side==='fork'?{contents:'write'}:{contents:'read',pull_requests:'write'};
    const now=Math.floor(Date.now()/1000);
    const payload=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iat:now-60,exp:now+300,iss:String(app)});
    const jwt=payload+'.'+sign('RSA-SHA256',Buffer.from(payload),pem).toString('base64url');
    const req=options(jwt,'POST');req.headers['Content-Type']='application/json';
    req.body=JSON.stringify({repository_ids:[ids[side]],permissions});
    const grant=await json(fetchImpl,'/app/installations/'+installation+'/access_tokens',req);
    if(!grant?.token)fail('Arrow publishing is unavailable.');
    try{
      if(!Array.isArray(grant.repositories)||grant.repositories.length!==1||
          grant.repositories[0].id!==ids[side]||grant.repositories[0].private!==false||
          !Object.entries(permissions).every(([k,v])=>grant.permissions?.[k]===v)||
          !Object.entries(grant.permissions).every(([k,v])=>permissions[k]===v||(k==='metadata'&&v==='read')))
        fail('Unexpected repository grant. Publishing stopped.');
      return await work(grant.token);
    }finally{
      await fetchImpl(url+'/installation/token',options(grant.token,'DELETE')).catch(()=>{});
    }
  };
}


// Identities in CAD_PILOT_ACTORS and CAD_BLOCKED_ACTORS: "github:<numeric GitHub ID>" or
// "member:<16 hex tag>" (the tag in "Arrow member <tag>"), comma-separated. Anything else is ignored.
const ACTOR = /^(?:github:[1-9]\d*|member:[0-9a-f]{16})$/;
export function actorList(value) {
  return new Set(String(value || '').split(',').map((entry) => entry.trim()).filter((entry) => ACTOR.test(entry)));
}

// CAD_PUBLISHING: 'open', 'pilot', or anything else for read-only. 'dual', the earlier name for
// both paths without an allowlist, now means 'open'.
export function publishingMode(value) {
  if (value === 'open' || value === 'dual') return 'open';
  if (value === 'pilot') return 'pilot';
  return null;
}

const BLOCKED = 'This account can’t propose changes to Arrow’s CAD.';
// The label every proposal gets on the upstream repository.
export const PROPOSAL_LABEL = 'cad';

// The name a pull request credits: the member's Arrow display name (sa_members holds proven names
// only: supabase/migrations/20261211000000_sa_join_proven_names.sql), as plain text that can't
// mention, link or format anything on GitHub. Null when it can't be used: a name that is still the
// account's email address default (never published), or nothing left after cleaning.
export function creditName(displayName, email) {
  if (typeof displayName !== 'string') return null;
  const local = typeof email === 'string' ? email.split('@')[0].toLowerCase() : '';
  const lower = displayName.trim().toLowerCase();
  const suffix = lower.slice(local.length + 1);
  if (local && (lower === local || (lower.startsWith(local + '-') && /^\d+$/.test(suffix)))) return null;
  const name = displayName
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N} .'’-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  if (!/[\p{L}\p{N}]/u.test(name) || /www\./i.test(name)) return null;
  return name;
}

// The signed-in Arrow account, read with the person's own access token through GoTrue and RLS.
// No service role and no cookies. The account's id and email never leave this function.
export function arrowAccount(origin, anon, fetchImpl = globalThis.fetch) {
  if (!origin || !anon || new URL(origin).origin !== origin || !origin.startsWith('https://')) {
    throw Error('Expected Arrow auth origin and publishable key.');
  }

  function request(auth, path, body) {
    const headers = { apikey: anon, Authorization: auth };
    if (body) headers['Content-Type'] = 'application/json';
    return fetchImpl(origin + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
  }

  async function read(auth, path) {
    let response;
    try {
      response = await request(auth, path);
    } catch {
      fail('Arrow did not respond. Try again shortly.', 503);
    }
    if (!response.ok) fail('Sign in to Arrow again.');
    return response.json();
  }

  async function signedIn(auth) {
    if (!/^Bearer [a-zA-Z0-9._-]{40,8192}$/.test(auth)) fail('Sign in to Arrow again.');
    const user = await read(auth, '/auth/v1/user');
    if (!/^[a-f0-9-]{36}$/.test(user?.id) || user.is_anonymous || user.role !== 'authenticated') {
      fail('Sign in to Arrow again.');
    }
    return user;
  }

  // 'accepted', 'missing' or 'unavailable' (for example before the CLA migration is applied).
  async function acceptance(auth, userId) {
    try {
      const response = await request(auth, '/rest/v1/sa_cad_cla_acceptances?select=cla_sha256' +
        '&user_id=eq.' + userId + '&cla_sha256=eq.' + CLA_SHA256 + '&limit=1');
      if (!response.ok) return 'unavailable';
      const rows = await response.json();
      if (!Array.isArray(rows)) return 'unavailable';
      return rows[0]?.cla_sha256 === CLA_SHA256 ? 'accepted' : 'missing';
    } catch {
      return 'unavailable';
    }
  }

  // Who is asking, or null without an Arrow sign-in. The tag is the one Arrow has always credited
  // anonymous members with; the name is what a named credit says.
  async function identify(auth) {
    if (!auth) return null;
    const user = await signedIn(auth);
    const tag = digest('arrow-cad/member/' + user.id).slice(0, 16);
    const who = { id: 'member:' + tag, anonymous: 'Arrow member ' + tag, name: null, member: false, cla: 'missing' };
    const rows = await read(auth, '/rest/v1/sa_members?select=user_id,display_name&user_id=eq.' + user.id + '&limit=1');
    if (rows?.[0]?.user_id !== user.id) return who;
    who.member = true;
    who.name = creditName(rows[0].display_name, user.email);
    who.cla = await acceptance(auth, user.id);
    return who;
  }

  // Records the person's acceptance of the pinned CLA text through sa_cad_accept_cla.
  async function acceptCla(auth, { fullName, entity }) {
    await signedIn(auth);
    let response;
    try {
      response = await request(auth, '/rest/v1/rpc/sa_cad_accept_cla', {
        p_sha256: CLA_SHA256,
        p_full_name: fullName,
        p_entity: entity || null,
      });
    } catch {
      fail('Arrow did not respond. Your acceptance was not recorded.', 503);
    }
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      // The function's own messages (out-of-date text, name too long) say what to fix.
      if (error?.code === '22023' && typeof error.message === 'string') fail(error.message.slice(0, 200), 400);
      fail('Arrow could not record your acceptance. Sign in again and retry.', response.status === 401 ? 401 : 400);
    }
    const row = await response.json().catch(() => null);
    if (row?.cla_sha256 !== CLA_SHA256) fail('Arrow could not record your acceptance. Try again.', 502);
    return { accepted: true, accepted_at: typeof row.accepted_at === 'string' ? row.accepted_at : null };
  }

  return { identify, acceptCla };
}

export function publisher({
  grants, // Arrow's GitHub App installation (installationGrants); without it, no Arrow path or labels
  account, // the signed-in Arrow account (arrowAccount)
  gate, // Caribou's geometry check (rebuild.mjs)
  pilot = null, // only these actors may publish; null: everyone the rules allow
  blocked = new Set(), // never these actors
  preview = false,
  fetchImpl = globalThis.fetch,
  cla = claList({ fetchImpl }), // Arrow's CLA list for the GitHub path
  markerKey, // secret for the hidden submitter marker on Arrow-path PRs
  appOrigin = 'https://app.arrowair.com',
  openLimit = 3, // open CAD PRs per person on the upstream repository
} = {}) {
  if (grants && !markerKey) throw Error('Arrow submissions need a submitter marker key.');
  const limits = new Map();
  const active = new Set();
  // Pictures of the change and comment images, stored with Arrow's installation (none without it).
  const images = grants ? imageHost({ grants, fetchImpl }) : null;

  // At most 10 checks and submissions per identity an hour (in memory, single replica).
  function limit(id) {
    const now = Date.now();
    for (const [key, slot] of limits) if (slot.until <= now) limits.delete(key);
    const slot = limits.get(id) || { n: 0, until: now + 3600000 };
    if (++slot.n > 10 || (!limits.has(id) && limits.size >= 5000)) fail('Submission limit reached. Try later.', 429);
    limits.set(id, slot);
  }

  const reviewUrl = (project, number) => appOrigin + '/#/' + project + '/overview/cad?pr=' + number;

  // A hidden marker on every Arrow-path PR. Only this server can tell whose it is, so the open-PR
  // limit can count a member's proposals without linking their named and anonymous ones in public.
  function submitterMarker(actor, branch) {
    const mark = createHmac('sha256', markerKey).update(actor + '\n' + branch).digest('hex').slice(0, 32);
    return '<!-- arrow-shared-cad submitter ' + mark + ' -->';
  }

  // "Submit through Arrow": who is asking, and the next thing they need.
  async function arrowPath(current, auth) {
    if (!grants) return { state: 'disabled' };
    let who = null;
    if (preview) {
      // The private preview has no Arrow accounts: its invited GitHub users submit through Arrow.
      if (current?.login && Number.isSafeInteger(current.id)) {
        who = { id: 'github:' + current.id, anonymous: 'GitHub @' + current.login, name: null, member: true, cla: 'accepted' };
      }
    } else if (account) {
      who = await account.identify(auth);
    }
    if (!who) return { state: 'sign-in' };
    if (blocked.has(who.id)) fail(BLOCKED);
    const credit = { name: who.name, anonymous: who.anonymous };
    if (pilot && !pilot.has(who.id)) return { state: 'restricted', who };
    if (!who.member) return { state: 'join', who };
    if (who.cla === 'unavailable') return { state: 'unavailable', who, credit };
    if (who.cla !== 'accepted') return { state: 'cla', who, credit };
    return { state: 'ready', who, credit };
  }

  // The person's fork of the project and Arrow's app on it, as GitHub reports them now.
  async function forkSetup(current, project) {
    const { login, id, token } = current;
    const gh = (path) => json(fetchImpl, path, options(token), true);
    const repo = login + '/project-' + project;
    const fork = await gh('/repos/' + repo);
    if (!fork) return { fork: 'missing', app: 'unknown' };
    if (!fork.fork || fork.private !== false || fork.parent?.id !== projects.get(project).source ||
        fork.full_name !== repo || fork.owner?.id !== id || fork.owner?.login !== login || !Number.isSafeInteger(fork.id)) {
      return { fork: 'conflict', app: 'unknown' };
    }
    // GitHub's install page with the account and this fork already selected.
    const install = 'https://github.com/apps/' + APP_SLUG + '/installations/new/permissions' +
      '?suggested_target_id=' + id + '&repository_ids%5B%5D=' + fork.id;
    const installs = await gh('/user/installations?per_page=100');
    const match = installs?.installations?.find((i) => i.app_id === app && i.account?.id === id && i.account?.type === 'User');
    if (!match || !Number.isSafeInteger(match.id)) return { fork: 'ok', id: fork.id, app: 'missing', install };
    // Installed already: the fork is added on the installation's own settings page.
    const link = 'https://github.com/settings/installations/' + match.id;
    if (match.suspended_at || match.permissions?.contents !== 'write') {
      return { fork: 'ok', id: fork.id, app: 'missing', install, link };
    }
    if (match.repository_selection !== 'all') {
      const selected = await gh('/user/installations/' + match.id + '/repositories?per_page=100');
      if (!selected?.repositories?.some((r) => r.id === fork.id && r.full_name === repo)) {
        return { fork: 'ok', id: fork.id, app: 'missing', install, link };
      }
    }
    return { fork: 'ok', id: fork.id, app: 'ok' };
  }

  // "Use my GitHub account": where each step stands (connect, CLA, fork, app) and the next one.
  async function githubPath(current, project) {
    if (!current?.token || !current.login || !Number.isSafeInteger(current.id)) return { state: 'connect', cla: null };
    const id = 'github:' + current.id;
    const repo = current.login + '/project-' + project;
    if (blocked.has(id)) fail(BLOCKED);
    if (pilot && !pilot.has(id)) return { state: 'restricted', cla: null, repo };
    const [signed, setup] = await Promise.all([
      cla(current.login),
      forkSetup(current, project).catch(() => ({ fork: 'unknown', app: 'unknown' })),
    ]);
    const { fork, app: installed, install, link } = setup;
    return { state: nextStep(signed, setup), cla: signed, fork, app: installed, repo, install, link };
  }

  function nextStep(signed, setup) {
    if (signed !== 'signed') return 'cla';
    if (setup.fork === 'missing') return 'create';
    if (setup.fork === 'conflict') return 'conflict';
    if (setup.fork !== 'ok' || setup.app === 'unknown') return 'unavailable';
    if (setup.app !== 'ok') return 'install';
    return 'ready';
  }

  // A managed check or publish needs every step done; say which one isn't.
  function requireArrowReady(arrow) {
    const reasons = {
      disabled: 'Submitting through Arrow is not available here.',
      'sign-in': 'Sign in to Arrow to submit.',
      restricted: 'This Arrow account is not in the pilot.',
      join: 'Join Arrow before publishing.',
      unavailable: 'Arrow can’t check your CLA acceptance right now. Nothing was submitted.',
      cla: 'Accept Arrow’s contributor agreement (CLA) first. Nothing was submitted.',
    };
    if (arrow.state === 'ready') return;
    fail(reasons[arrow.state] || 'Reconnect to Arrow and review the publishing identity.', arrow.state === 'unavailable' ? 503 : 403);
  }

  // The "cad" label on the upstream PR, set by Arrow's installation there (its pull_requests: write
  // permission covers labels). Best effort: the proposal stands without it.
  async function labelPull(project, number) {
    if (!grants || !Number.isSafeInteger(number) || number < 1) return [];
    try {
      await grants(project, 'source', async (token) => {
        const request = options(token, 'POST');
        request.headers['Content-Type'] = 'application/json';
        request.body = JSON.stringify({ labels: [PROPOSAL_LABEL] });
        const response = await fetchImpl(url + '/repos/' + GITHUB_REPOS.get(project) + '/issues/' + number + '/labels', request);
        if (!response.ok) throw Error('Label refused');
      });
      return [PROPOSAL_LABEL];
    } catch {
      return [];
    }
  }

  async function acceptCla(args, auth) {
    if (preview || !account) fail('Accepting the agreement needs an Arrow account.', 400);
    const who = await account.identify(auth);
    if (!who) fail('Sign in to Arrow first.', 401);
    if (blocked.has(who.id)) fail(BLOCKED);
    if (args.sha256 !== CLA_SHA256) fail('This agreement text is out of date. Reload the page.', 409);
    if (args.agree !== true) fail('Tick “I agree” to accept the agreement.', 400);
    const fullName = typeof args.full_name === 'string' ? args.full_name.trim() : '';
    const entity = typeof args.entity === 'string' ? args.entity.trim() : '';
    if (!fullName || fullName.length > 200 || /\p{Cc}/u.test(fullName)) fail('Enter your full name (up to 200 characters).', 400);
    if (entity.length > 200 || /\p{Cc}/u.test(entity)) fail('Shorten the entity name and title to 200 characters.', 400);
    return account.acceptCla(auth, { fullName, entity });
  }

  async function publish({ route, args, current, auth }) {
    const project = args.project;
    const ids = projects.get(project);
    if (!ids) fail('Shared publishing is not enabled for this project.');
    const managed = 'Arrow-air/cad-submissions-' + project;

    if (route === 'publish-options') {
      const arrow = await arrowPath(current, auth).catch((error) => {
        if (error.message === BLOCKED) throw error;
        return { state: error.status === 503 ? 'unavailable' : 'sign-in' };
      });
      const personal = await githubPath(current, project);
      return {
        managed: arrow.state, credit: arrow.credit || null, pilot: !!pilot, checkRequired: project === 'caribou',
        repo: managed, personal, login: current?.login || null, openLimit, pictures: !!images,
      };
    }
    if (route === 'accept-cla') return acceptCla(args, auth);

    const { mode, name, base_sha, document, title, body = '', confirm, pictures: offered = null } = args;
    if (!['publish', 'check'].includes(route) || !['managed', 'personal'].includes(mode) ||
        confirm?.public !== (route === 'publish') || confirm.mode !== mode || confirm.project !== project ||
        confirm.base !== base_sha || confirm.name !== name ||
        typeof document !== 'string' || typeof title !== 'string' || typeof body !== 'string') {
      fail('Review and confirm this public proposal first.');
    }
    const bot = mode === 'managed';
    const login = current?.login;
    let id;
    let credit;
    if (bot) {
      const arrow = await arrowPath(current, auth);
      requireArrowReady(arrow);
      // The member picked their credit on the page: their name, or "Arrow member <tag>".
      credit = [arrow.credit.name, arrow.credit.anonymous].find((option) => option && option === confirm.credit);
      if (!credit || confirm.repo !== managed) fail('Reconnect to Arrow and review the publishing identity.');
      id = arrow.who.id;
    } else {
      if (!current?.token || !Number.isSafeInteger(current.id) || confirm.credit !== login ||
          confirm.repo !== login + '/project-' + project) {
        fail('Reconnect GitHub and confirm your fork.');
      }
      id = 'github:' + current.id;
      if (blocked.has(id)) fail(BLOCKED);
      if (pilot && !pilot.has(id)) fail('Reconnect GitHub and confirm your fork.');
      const signed = await cla(login);
      if (signed === 'unavailable') fail('Arrow’s CLA list isn’t responding, so nothing was submitted. Try again in a minute.', 503);
      if (signed !== 'signed') fail('Sign Arrow’s contributor agreement (CLA) first. Nothing was submitted.');
      credit = '@' + login;
    }

    if (route === 'publish' && offered !== null && !images) fail('Pictures can’t be added on this site. Propose without them.', 400);
    const lock = project + ':' + id;
    if (active.has(lock)) fail('Submission in progress. Check the PR list.', 409);
    limit(id);
    active.add(lock);
    try {
      if (project === 'caribou') {
        if (!gate) fail('Geometry checks are not configured. Nothing was published.', 503);
        if (route === 'check') {
          if (!bot) {
            const own = await forkSetup(current, project);
            if (own.fork !== 'ok' || own.app !== 'ok') fail('Check access to your selected fork.');
          }
          return await gate.check(id, args);
        }
        gate.receipt(id, args);
      } else if (route !== 'publish') {
        fail('Unsupported check.');
      }

      // Pictures are decoded and re-encoded before anything is written; a bad one stops the proposal.
      const pictures = offered === null ? null : await preparePictures(offered);
      const proposal = { project, name, base_sha, document, title, body, confirmLogin: bot ? undefined : login };
      const shared = { source: ids.source, credit, reviewUrl: (number) => reviewUrl(project, number),
        pictures: pictures ? (head) => images.pictures(project, head, pictures) : undefined };
      let pull;
      if (bot) {
        // Arrow-path PRs all come from one fork; the hidden marker says which are this member's.
        const mine = (p) => p.head?.repo?.id === ids.fork && typeof p.head.ref === 'string' &&
          typeof p.body === 'string' && p.body.includes(submitterMarker(id, p.head.ref));
        pull = await grants(project, 'source', (source) => grants(project, 'fork', (forkToken) =>
          githubCad({ token: source, fetchImpl, publication: {
            ...shared, owner: 'Arrow-air', repo: managed, id: ids.fork, ownerId: org, forkToken, actor: id,
            marker: (branch) => submitterMarker(id, branch),
            note: 'Arrow’s CLA was accepted in the app (agreement ' + CLA_SHA256.slice(0, 12) + ').',
            openLimit: { max: openLimit, mine },
          } }).call('propose', proposal)));
      } else {
        const own = await forkSetup(current, project);
        if (own.fork !== 'ok' || own.app !== 'ok' || login + '/project-' + project !== confirm.repo) {
          fail('Grant access to your selected fork and check again.');
        }
        const mine = (p) => p.user?.id === current.id && typeof p.head?.ref === 'string' && p.head.ref.startsWith('cad/');
        pull = await githubCad({ token: current.token, fetchImpl, publication: {
          ...shared, owner: login, repo: confirm.repo, id: own.id, ownerId: current.id,
          openLimit: { max: openLimit, mine },
        } }).call('propose', proposal);
      }
      return { ...pull, mode, labels: await labelPull(project, pull.number) };
    } finally {
      active.delete(lock);
    }
  }
  // For the gateway: images attached to review comments go through the same installation.
  publish.images = images;
  return publish;
}

export function configuredPublisher(env, { preview = false, read } = {}) {
  const mode = publishingMode(env.CAD_PUBLISHING);
  if (!mode) return;
  const pilot = mode === 'pilot' ? actorList(env.CAD_PILOT_ACTORS) : null;
  if (pilot && !pilot.size) return;
  const key = env.CAD_APP_KEY_B64 ? Buffer.from(env.CAD_APP_KEY_B64, 'base64') : null;
  const grants = key ? installationGrants(key) : undefined;
  // Derived from the app's key, so the hidden PR markers need no extra secret.
  const markerKey = key ? createHash('sha256').update('arrow-cad/submitter-marker/v1\n').update(key).digest() : undefined;
  const account = !preview && env.CAD_ARROW_AUTH_URL ? arrowAccount(env.CAD_ARROW_AUTH_URL, env.CAD_ARROW_ANON_KEY) : undefined;
  if (grants && !preview && !account) throw Error('Arrow authentication required for managed publishing.');
  const gate = env.CAD_CHECK_TOKEN && read ? rebuildGate({ token: env.CAD_CHECK_TOKEN, read }) : null;
  if (!preview && !gate) return;
  return publisher({ grants, account, preview, gate, pilot, blocked: actorList(env.CAD_BLOCKED_ACTORS), markerKey });
}
