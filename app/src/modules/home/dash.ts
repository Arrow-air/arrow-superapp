// The home dashboard's data (Gavin, Dec 11), shared by its sidebar
// (homeSidebar, drawn by the frame's SectionSidebar) and its views
// (DashOverview, DashSection). Work is matched to what you said you can do in
// your Community profile; the Senate also gets the treasury. Feeds from
// outside the superapp (X, YouTube, LinkedIn, the treasury) are samples until
// they're connected (samples.ts).
import { toSign } from '../growth/payouts';
import { sourceOf, type Source } from '../../frame/sources';
import { computed, ref } from 'vue';
import type { RouteLocationNormalizedLoaded } from 'vue-router';
import { myProfile, type Person } from '../../lib/registry';
import { remote } from '../../lib/backend';
import { claimOf, loadClaims } from './claims';
import { DEMO_PROJECTS, DEMO_SKILLS } from '../../frame/account';
import { session } from '../../lib/session';
import { tasks } from '../../data/quiver';
import activity from '../../data/generated/activity.json';
import { zones } from '../../data/zones';
import { calls } from '../../data/calls';
import { people } from '../../data/people';
import { attachments } from '../../data/attachments';
import { findProject, projectOfZone, projects, zoneLabel, zonePath } from '../../frame/nav';
import type { SideGroup } from '../registry/community';
import { state as threadState, isOpen, liveComments, byActivity, person } from '../threads/store';
import { gov, loadGovernance, phaseOf, ballotsOf, me as govMe, arrow } from '../governance/governance';
import { arrowRate, usd as usdExact } from '../../lib/prices';
import { ZONE_TAGS } from '../registry/matching';
import { inSenate } from '../senate';
import { entryFor, work as growthWork, loadWork } from '../growth/work';
import { SUPPORT, TREASURY, type SupportLane } from './samples';
import { changelog, daysSince, STALE_DAYS, type ChangeEntry } from '../../data/changelog';

// Loading ---------------------------------------------------------------------------
export const profile = ref<Person | null>(null);
let started = false;
/** Loads what the dashboard reads; safe to call from every view. */
export function loadDash() {
  if (started) return;
  started = true;
  void loadGovernance();
  void loadWork();
  void loadClaims();
  if (!remote || session.userId) void myProfile().then((p) => { profile.value = p; }).catch(() => { /* works without it */ });
}
/** After a profile edit, so the matches follow it. */
export const reloadProfile = () => myProfile().then((p) => { profile.value = p; }).catch(() => {});

// Helpers ---------------------------------------------------------------------------
export const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
// ARROW first (Gavin, Dec 11: "We want to promote our native token first").
// Amounts set in dollars show as ARROW at the market price (the AIP-010
// policy rate when no price has loaded), with the dollars beside them.
/** "$4.0M", "$217K" for big dollar figures beside ARROW. */
export const usdShort = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e5 ? `$${Math.round(n / 1e3)}K` : usd(n));
/** Dollars as ARROW at the current rate. */
export const toArrow = (dollars: number) => dollars / arrowRate.value.usd;
/** "9.5K", "38.2M": an ARROW figure, short. */
export const arrowShort = (n: number) => (n >= 1e4 ? arrow(n) : Math.round(n).toLocaleString('en-US'));
/** Where the conversion comes from, for a hover. */
export const rateNote = computed(() => `At ${usdExact(arrowRate.value.usd)} per ARROW${arrowRate.value.kind === 'policy' ? ' (AIP-010 policy rate, no market price yet)' : ''}`);
export const projectOf = (zone: string) => findProject(projectOfZone(zone) ?? '');
export const projectName = (zone: string) => { const p = projectOf(zone); return p?.short ?? p?.label ?? ''; };
/** A project's accent as a CSS colour, for chips and dots. */
export const accentOf = (projectId: string | undefined) => `var(--${findProject(projectId ?? '')?.accent ?? 'slate'}-9)`;

// You -------------------------------------------------------------------------------
// In the demo, Sleety's sample skills stand in until they pick their own,
// also when a profile was started but has none yet.
export const can = computed(() => {
  const mine = profile.value?.profile?.can ?? [];
  return remote || mine.length ? mine : DEMO_SKILLS;
});
export const myZones = computed(() => new Set(Object.entries(ZONE_TAGS).filter(([, t]) => t.d.some((d) => can.value.includes(d))).map(([z]) => z)));
export const whyOf = (zone: string) => (ZONE_TAGS[zone]?.d ?? []).filter((d) => can.value.includes(d)).slice(0, 3);

// Work for you ----------------------------------------------------------------------
const zoneOfTask = (id: string) => zones.find((z) => z.tasks?.includes(id))?.id;
const openTasks = tasks.filter((t) => !/closed/i.test(t.state));
export const forMe = computed(() => openTasks
  .map((t) => ({ t, zone: zoneOfTask(t.id) }))
  .filter((x): x is { t: typeof x.t; zone: string } => !!x.zone && myZones.value.has(x.zone)));
export const bounties = computed(() => openTasks.filter((t) => t.claimable && t.priceUsd).sort((a, b) => (b.priceUsd ?? 0) - (a.priceUsd ?? 0)));
export const bountyTotal = computed(() => bounties.value.reduce((s, t) => s + (t.priceUsd ?? 0), 0));
export const upForGrabs = attachments.filter((a) => a.status === 'defined');

// Votes ----------------------------------------------------------------------------
export const votes = computed(() => gov.proposals
  .filter((p) => ['active', 'pending'].includes(phaseOf(p)))
  .map((p) => ({ p, phase: phaseOf(p), voted: ballotsOf(p).some((b) => b.userId === govMe()) }))
  .sort((a, b) => (a.phase === b.phase ? a.p.endsAt.localeCompare(b.p.endsAt) : a.phase === 'active' ? -1 : 1)));
export const toVote = computed(() => votes.value.filter((v) => v.phase === 'active' && !v.voted));

// Inbox: open threads nobody has replied to, in your zones (or anywhere, without a profile), and LinkedIn.
export const unanswered = computed(() => threadState.threads
  .filter((t) => isOpen(t) && liveComments(t).length === 0 && (!can.value.length || myZones.value.has(t.zone)))
  .sort(byActivity));
export const inboxCount = computed(() => unanswered.value.length + SUPPORT.length);

// Support: everything waiting for someone from Arrow, by lane. The superapp's
// own unanswered threads are real; DMs, Discord and social are samples.
export interface SupportRow { id: string; source: string; who: string; text: string; at: string; url?: string; to?: { path: string; query: Record<string, string> } }
export interface Lane { id: SupportLane | 'comments'; title: string; desc: string; icon: Source; sample: boolean; rows: SupportRow[] }
const LANES: Omit<Lane, 'rows'>[] = [
  { id: 'support', title: 'Support DMs', desc: 'People stuck on a build, a kit or an order', icon: 'support', sample: true },
  { id: 'discord', title: 'Discord support', desc: 'Unanswered in the help channels', icon: 'discord', sample: true },
  { id: 'collab', title: 'Collab DMs', desc: 'Groups that want to work with Arrow', icon: 'collab', sample: true },
  { id: 'social', title: 'Questions on social', desc: 'Asked of Arrow on X, LinkedIn and YouTube', icon: 'social', sample: true },
  { id: 'comments', title: 'Unanswered comments', desc: 'Threads in the superapp with no reply yet', icon: 'comments', sample: false },
];
export const supportLanes = computed<Lane[]>(() => LANES.map((l) => ({
  ...l,
  rows: l.id === 'comments'
    ? unanswered.value.map((t) => ({ id: t.id, source: person(t.authorId)?.name ?? 'Thread', who: `${projectName(t.zone)} · ${zoneLabel(t.zone)}`, text: t.title, at: t.activeAt, to: { path: zonePath(t.zone), query: { thread: t.id } } }))
    : SUPPORT.filter((m) => m.lane === l.id).sort((a, b) => b.at.localeCompare(a.at)),
})));

/** Where one message came from, for its icon: the service, or a superapp thread. */
export const rowSource = (l: Lane, r: SupportRow): Source => (l.id === 'comments' ? 'comments' : sourceOf(r.source, l.icon));

// What changed: pull requests and settled threads, newest first.
export interface Change { key: string; at: string; project: string; where: string; text: string; href?: string; to?: { path: string; query: Record<string, string> } }
export const changes = computed<Change[]>(() => [
  // Pull requests across the project repos (scripts/build-activity.mjs).
  ...activity.prs.map((p) => ({ key: `${p.repo}#${p.number}`, at: p.at, project: p.project, where: p.state === 'merged' ? 'Merged' : 'Open pull request', text: p.title, href: p.url })),
  ...threadState.threads.filter((t) => t.settled).map((t) => ({ key: t.id, at: t.activeAt, project: projectOfZone(t.zone) ?? '', where: 'Decided', text: t.title, to: { path: zonePath(t.zone), query: { thread: t.id } } })),
].sort((a, b) => b.at.localeCompare(a.at)));

// The changelog: each project's latest entry, most recent project first, and
// whether the project has gone quiet (data/changelog.ts).
export interface ProjectLog { id: string; name: string; accent: string; icon: string; latest: ChangeEntry; recent: ChangeEntry[]; count: number; stale: boolean }
export const projectLogs: ProjectLog[] = [...new Set(changelog.map((e) => e.project))]
  .map((id) => {
    const mine = changelog.filter((e) => e.project === id).sort((a, b) => b.date.localeCompare(a.date));
    const p = findProject(id);
    return { id, name: p?.short ?? p?.label.replace('Arrow ', '') ?? id, accent: p?.accent ?? 'slate', icon: p?.icon ?? 'grid', latest: mine[0]!, recent: mine.slice(0, 3), count: mine.length, stale: daysSince(mine[0]!.date) > STALE_DAYS };
  })
  .sort((a, b) => b.latest.date.localeCompare(a.latest.date));
export const recentChanges = changelog.filter((e) => daysSince(e.date) <= 14).length;

// Meetings: the latest calls, newest first.
export const meetings = computed(() => calls.slice().sort((a, b) => b.date.localeCompare(a.date)));

// Arrow at a glance.
export const glance = computed(() => [
  { label: 'Contributors', value: String(people.length) },
  { label: 'Open threads', value: String(threadState.threads.filter(isOpen).length) },
  { label: 'ARROW in open bounties', value: arrowShort(toArrow(bountyTotal.value)) },
  { label: 'Votes open', value: String(votes.value.filter((v) => v.phase === 'active').length) },
]);

// The Senate.
/** USDC and ETH, in dollars: what runway is counted from. */
export const treasuryHeld = TREASURY.holdings.reduce((s, h) => s + h.usd, 0);
/** The ARROW the DAO holds, and its value at the market price. */
export const treasuryArrow = TREASURY.holdings.filter((h) => h.asset === 'ARROW').reduce((s, h) => s + Number(h.amount.replace(/,/g, '')), 0);
export const treasuryArrowUsd = computed(() => treasuryArrow * arrowRate.value.usd);
/** Each holding's value in dollars, ARROW at the market price. */
export const holdingUsd = (h: { asset: string; amount: string; usd: number }) => (h.asset === 'ARROW' ? Number(h.amount.replace(/,/g, '')) * arrowRate.value.usd : h.usd);
export const toReview = computed(() => growthWork.items.filter((w) => w.review === 'waiting').length);

// The sidebar -----------------------------------------------------------------------
export type DashView = 'project' | 'overview' | 'tasks' | 'votes' | 'inbox' | 'reviews' | 'work' | 'bounties' | 'changelog' | 'changes' | 'meetings' | 'media' | 'treasury' | 'you';
export const viewOf = (route: RouteLocationNormalizedLoaded): DashView => (typeof route.query.project === 'string' ? 'project' : typeof route.query.s === 'string' ? route.query.s as DashView : 'overview');
/** The project whose dashboard is open (#/?project=quiver), if any. */
export const dashProjectOf = (route: RouteLocationNormalizedLoaded) => (typeof route.query.project === 'string' ? findProject(route.query.project) : undefined);
export function homeSidebar(route: RouteLocationNormalizedLoaded): SideGroup[] {
  loadDash();
  const on = viewOf(route);
  const item = (id: DashView, label: string, icon: SideGroup['items'][number]['icon'], count?: number) => ({
    id: `dash:${id}`, label, icon, to: id === 'overview' ? '/' : { path: '/', query: { s: id } }, active: on === id, count: count || undefined,
  });
  const groups: SideGroup[] = [
    { id: 'dash', label: 'Dashboard', items: [
      item('overview', 'Overview', 'grid'),
      item('tasks', 'For you', 'wrench', forMe.value.length),
      item('votes', 'Votes', 'ballot', toVote.value.length),
      item('inbox', 'Support', 'help', inboxCount.value),
      // The Work board (Gavin, Dec 14): retroactive pay, ahead of bounties.
      item('work', 'Work board', 'check-square', toReview.value),
      item('reviews', 'Reviews', 'branch', reviewsWaiting.value.length),
      item('bounties', 'Bounties', 'coin', bounties.value.length),
    ] },
    { id: 'arrow', label: 'Across Arrow', items: [
      item('changelog', 'Changelog', 'log', recentChanges),
      item('changes', 'Activity', 'history'),
      item('meetings', 'Meetings', 'note'),
      item('media', 'Posts and videos', 'video'),
    ] },
    // Each project's own dashboard, in its colour (Gavin, Dec 11): the apps
    // moved here from the Overview's top right.
    { id: 'projects', label: 'Projects', items: projects.map((p) => ({
      id: `project:${p.id}`, label: p.short ?? p.label.replace('Arrow ', ''), dot: `var(--${p.accent}-9)`,
      to: { path: '/', query: { project: p.id } }, active: route.query.project === p.id,
    })) },
  ];
  if (inSenate.value) groups.push({ id: 'senate', label: 'Senate', items: [
    item('treasury', 'Treasury', 'chart', toSign.value.length),
  ] });
  groups.push({ id: 'you', label: 'You', items: [item('you', 'Profile and record', 'spark')] });
  return groups;
}

// One project's dashboard ----------------------------------------------------------
/** Everything the dashboard knows about one project, for its own view. */
// The projects you follow (Gavin, Dec 14), a pane each on the Overview, as
// picked when joining or editing your profile. In the demo, Sleety follows
// Quiver until they pick for themselves.
export const myProjects = computed(() => {
  const picked = profile.value?.profile?.projects;
  const ids = picked ?? (remote ? [] : DEMO_PROJECTS);
  return projects.filter((p) => ids.includes(p.id));
});

// The review queue (Gavin, Dec 14): open pull requests across the project
// repos, longest waiting first, sized so a reviewer can pick one that fits
// their time; drafts apart, as they aren't ready. Claim one to review it.
export interface ReviewPr {
  key: string; repo: string; project: string; number: number; title: string; author: string | null; url: string;
  openedAt: string; draft: boolean; decision: string | null; additions: number; deletions: number; files: number;
  labels: string[]; reviewers: string[]; comments: number;
  waited: number; size: 'Small' | 'Medium' | 'Large';
}
const sizeOf = (lines: number, files: number): ReviewPr['size'] => (lines <= 150 && files <= 5 ? 'Small' : lines > 1500 || files > 25 ? 'Large' : 'Medium');
export const reviewQueue = computed<ReviewPr[]>(() => ((activity as { reviews?: Omit<ReviewPr, 'key' | 'waited' | 'size'>[] }).reviews ?? [])
  .map((r) => ({ ...r, key: `${r.repo}#${r.number}`, waited: daysSince(r.openedAt.slice(0, 10)), size: sizeOf(r.additions + r.deletions, r.files) }))
  .sort((a, b) => a.openedAt.localeCompare(b.openedAt)));
/** Ready, not yet approved, and nobody has claimed it. */
// Nobody on it: not claimed, and not already logged on the Work board.
export const reviewsWaiting = computed(() => reviewQueue.value.filter((r) => !r.draft && r.decision !== 'APPROVED' && !claimOf('review', r.key) && !entryFor('review', r.key)));
/** "3 days", "5 weeks", "7 months". */
export function waitedFor(days: number) {
  if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'}`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  return `${Math.round(days / 30)} months`;
}

export function projectDash(id: string) {
  const inProject = (zone: string) => projectOfZone(zone) === id;
  const threads = threadState.threads.filter((t) => inProject(t.zone));
  const log = changelog.filter((e) => e.project === id).sort((a, b) => b.date.localeCompare(a.date));
  const prsOpen = activity.prs.filter((p) => p.project === id && p.state === 'open');
  const name = findProject(id)?.short ?? findProject(id)?.label.replace('Arrow ', '') ?? id;
  const mentions = (text: string) => new RegExp(`\\b${name}\\b`, 'i').test(text);
  return {
    name,
    tasks: forMe.value.filter((x) => inProject(x.zone)),
    bounties: id === 'quiver' ? bounties.value : [],
    open: threads.filter(isOpen),
    unanswered: unanswered.value.filter((t) => inProject(t.zone)),
    decided: threads.filter((t) => t.settled).sort((a, b) => b.activeAt.localeCompare(a.activeAt)),
    log,
    stale: log[0] ? daysSince(log[0].date) > STALE_DAYS : false,
    activity: changes.value.filter((c) => c.project === id),
    prsOpen,
    meetings: meetings.value.filter((c) => c.project === id),
    votes: id === 'dao' ? votes.value : [],
    support: SUPPORT.filter((m) => mentions(m.text)),
  };
}
