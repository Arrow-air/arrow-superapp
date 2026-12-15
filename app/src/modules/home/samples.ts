// What the home dashboard shows from outside the superapp, as samples until
// each feed is connected (Gavin, Dec 11): Arrow's posts on X, its YouTube
// videos, LinkedIn comments waiting for a reply, and the treasury the Senate
// looks after. The dashboard labels every one of these "Sample".
// Connecting them: X and YouTube need their APIs (or the channel's RSS for
// YouTube), LinkedIn its Community Management API on Arrow's page, and the
// treasury the Safe's balances on L1 and Optimism.

export interface Post { id: string; text: string; at: string; url: string; likes: number }
export interface Video { id: string; title: string; at: string; url: string; length: string; views: number }
export interface LinkedInComment { id: string; who: string; on: string; text: string; at: string; url: string }
export interface Holding { asset: string; amount: string; usd: number; chain: string }
export interface Outflow { id: string; what: string; usd: number; when: string; state: 'scheduled' | 'awaiting signatures' }

export const POSTS: Post[] = [
  { id: 'x1', text: 'Quiver Dev Kit flew a 1 kg drop at the August meetup. Clip and notes in the thread.', at: '2026-12-09', url: 'https://x.com/ArrowAir_', likes: 142 },
  { id: 'x2', text: 'Longshot PT2 cells are in. Build log from the spot-welding bench this week.', at: '2026-12-06', url: 'https://x.com/ArrowAir_', likes: 88 },
  { id: 'x3', text: 'DAO vote open: ratify moving Arrow\'s votes to app.arrowair.com. Have your say.', at: '2026-12-03', url: 'https://x.com/ArrowAir_', likes: 61 },
];
export const VIDEOS: Video[] = [
  { id: 'y1', title: 'Quiver payload latch: 1 kg drop test', at: '2026-12-08', url: 'https://www.youtube.com/@arrowair', length: '3:12', views: 1840 },
  { id: 'y2', title: 'Building a Longshot pack, start to finish', at: '2026-11-27', url: 'https://www.youtube.com/@arrowair', length: '18:45', views: 3205 },
  { id: 'y3', title: 'Arrow community call, November', at: '2026-11-20', url: 'https://www.youtube.com/@arrowair', length: '52:10', views: 410 },
];
export const LINKEDIN: LinkedInComment[] = [
  { id: 'li1', who: 'A grower in West Texas', on: 'Quiver for targeted brush control', text: 'What does a Quiver cost with the dispenser, and is there a dealer near Abilene?', at: '2026-12-10', url: 'https://www.linkedin.com/' },
  { id: 'li2', who: 'A drone services company', on: 'Longshot PT2 cells are in', text: 'Do you sell Longshot packs to operators, or is it build-your-own only?', at: '2026-12-07', url: 'https://www.linkedin.com/' },
];
/** Messages waiting for someone from Arrow, by lane (Gavin, Dec 11). Unanswered comments in the superapp are real (dash.ts). */
export type SupportLane = 'collab' | 'support' | 'discord' | 'social';
export interface SupportMsg { id: string; lane: SupportLane; source: string; who: string; text: string; at: string; url: string }
export const SUPPORT: SupportMsg[] = [
  { id: 'c1', lane: 'collab', source: 'X DM', who: 'An ag-drone startup in Kenya', text: 'We\'d like to pilot Quiver for locust spraying next season. Who should we talk to about a joint grant?', at: '2026-12-10', url: 'https://x.com/messages' },
  { id: 'c2', lane: 'collab', source: 'Email', who: 'A university UAS lab', text: 'Our students want to build a Longshot pack as a capstone. Can we use the repo and get a mentor?', at: '2026-12-08', url: 'mailto:' },
  { id: 'c3', lane: 'collab', source: 'LinkedIn DM', who: 'A payload maker', text: 'Our gimbal already speaks DroneCAN. Interested in listing it as a Quiver attachment?', at: '2026-12-04', url: 'https://www.linkedin.com/messaging/' },
  { id: 's1', lane: 'support', source: 'Discord DM', who: 'A Dev Kit builder', text: 'Flight controller won\'t arm after flashing the 4.5 params. BATT_LOW_VOLT is 46.2. What did I miss?', at: '2026-12-11', url: 'https://discord.com/channels/@me' },
  { id: 's2', lane: 'support', source: 'Email', who: 'A customer in Ohio', text: 'My kit arrived without the J31 harness. Who do I contact for a replacement?', at: '2026-12-09', url: 'mailto:' },
  { id: 'd1', lane: 'discord', source: '#quiver-support', who: 'new member', text: 'Is the payload latch servo the same as the one in the BOM, or the newer metal-gear one?', at: '2026-12-11', url: 'https://discord.gg/arrow' },
  { id: 'd2', lane: 'discord', source: '#longshot-help', who: 'pack builder', text: 'Spot welder keeps blowing through the nickel strip at 0.15 mm. Settings anyone?', at: '2026-12-10', url: 'https://discord.gg/arrow' },
  { id: 'd3', lane: 'discord', source: '#general-help', who: 'first-timer', text: 'Where do I start if I want to contribute but I only know Python?', at: '2026-12-07', url: 'https://discord.gg/arrow' },
  { id: 'x1q', lane: 'social', source: 'X', who: 'A drone hobbyist', text: '@ArrowAir_ is the Quiver frame open source too, or just the electronics?', at: '2026-12-10', url: 'https://x.com/ArrowAir_' },
  { id: 'li1', lane: 'social', source: 'LinkedIn', who: 'A grower in West Texas', text: 'What does a Quiver cost with the dispenser, and is there a dealer near Abilene?', at: '2026-12-10', url: 'https://www.linkedin.com/' },
  { id: 'li2', lane: 'social', source: 'LinkedIn', who: 'A drone services company', text: 'Do you sell Longshot packs to operators, or is it build-your-own only?', at: '2026-12-07', url: 'https://www.linkedin.com/' },
  { id: 'yt1', lane: 'social', source: 'YouTube', who: 'A viewer', text: 'What servo is that on the latch? Link to the part please.', at: '2026-12-09', url: 'https://www.youtube.com/@arrowair' },
];
export const TREASURY: { holdings: Holding[]; outflows: Outflow[]; asOf: string; monthlyBurnUsd: number } = {
  asOf: '2026-12-11',
  monthlyBurnUsd: 18_500,
  holdings: [
    { asset: 'USDC', amount: '142,300', usd: 142_300, chain: 'Optimism' },
    { asset: 'ETH', amount: '21.4', usd: 74_900, chain: 'Ethereum' },
    { asset: 'ARROW', amount: '38,200,000', usd: 0, chain: 'Optimism' },
  ],
  outflows: [
    { id: 'o1', what: 'Longshot PT2 build grant, milestone 2', usd: 4_000, when: 'Dec 15', state: 'awaiting signatures' },
    { id: 'o2', what: 'Quiver task board payouts, November', usd: 6_250, when: 'Dec 18', state: 'scheduled' },
  ],
};
