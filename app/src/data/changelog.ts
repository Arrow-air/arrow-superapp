// Each project's changelog (Gavin, Dec 11): a dated entry per change worth
// knowing about, with a picture, so anyone can get up to speed quickly. Every
// project is expected to add to it regularly; the dashboard says when one
// hasn't for a while (STALE_DAYS). Entries are written from each repository's
// history; pictures are files in those repositories.
//
// To add one: newest first within the project, a date (YYYY-MM-DD), a title
// that says what changed, a line on why it matters, and a picture if there
// is one (a path in the repo, or leave it out for the project's icon).

export interface ChangeEntry {
  project: string;
  date: string;
  title: string;
  summary: string;
  /** A picture: a raw image URL. Without one the project's icon stands in. */
  thumb?: string;
  /** Where to read more: the commit, PR, document or page. */
  href?: string;
  to?: string;
}

/** Days without an entry before a project's changelog counts as behind. */
export const STALE_DAYS = 30;

const raw = (repo: string, path: string, ref = 'main') => `https://raw.githubusercontent.com/Arrow-air/${repo}/${ref}/${path.split('/').map(encodeURIComponent).join('/')}`;
const gh = (repo: string, path = '') => `https://github.com/Arrow-air/${repo}${path}`;

export const changelog: ChangeEntry[] = [
  // Quiver (project-quiver, and its attachments in payload-systems)
  { project: 'quiver', date: '2026-11-07', title: 'Pilot\'s Handbook and First Flight Checklist reviewed',
    summary: 'T-20 review edits, with a guard on the kill switch. Read these before flying a Dev Kit.',
    thumb: raw('project-quiver', 'docs/Engineering-Reports/PT3/images/PT3_Drone_SideBySide_Transparent.png'), href: gh('project-quiver', '/tree/main/docs') },
  { project: 'quiver', date: '2026-11-07', title: 'Firmware: the SSR engages itself, stick arming off',
    summary: 'A Lua script engages the SSR, the low-battery voltage ships at 46.2 V, and arming from the sticks is disabled.',
    thumb: raw('project-quiver', 'docs/Develop-Attachments-Software/Images/Quiver Payload Network.png'), href: gh('project-quiver', '/commits/main') },
  { project: 'quiver', date: '2026-11-06', title: 'How the flight test campaign pays',
    summary: 'Payment mechanics V1 for T-17, with the T-13 flight as a one-time exception.',
    href: gh('project-quiver', '/commits/main') },
  { project: 'quiver', date: '2026-10-30', title: 'Payload latch and multispectral camera, final review',
    summary: 'The first two attachments built for Quiver are documented with photos and CAD.',
    thumb: raw('payload-systems', 'payloads/Payload-latch/Images/IMG_3880.jpg'), href: gh('payload-systems', '/tree/main/payloads'), to: '/quiver/attachments/catalog' },
  { project: 'quiver', date: '2026-08-11', title: 'A RAM ball adapter for the attachment interface',
    summary: 'Printed RAM size-C ball, with Ø3.2 mm through-holes after Thomas\'s review.',
    thumb: raw('payload-systems', 'payloads/ram-ball-c/cad/renders/iso_ball.png'), href: gh('payload-systems', '/tree/main/payloads/ram-ball-c') },

  // Longshot
  { project: 'longshot', date: '2026-12-07', title: 'A bench test setup for the BMS',
    summary: 'Wiring and logic for testing the battery management system on the bench before it goes in a pack.',
    thumb: raw('project-longshot', 'engineering/electronics/bms-bench/wiring/overview.png'), href: gh('project-longshot', '/tree/main/engineering/electronics/bms-bench') },
  { project: 'longshot', date: '2026-12-02', title: 'SL PCB carries all its 3D models',
    summary: 'The KiCad project bundles every model, so the board renders complete on any machine.',
    thumb: raw('project-longshot', 'engineering/electronics/pcbs/SL_PCB/images/SL_PCB_Front.png'), href: gh('project-longshot', '/tree/main/engineering/electronics/pcbs/SL_PCB') },
  { project: 'longshot', date: '2026-10-15', title: 'PT1 built and weighed',
    summary: 'Photos of the first pack beside the Tattu it replaces, and the build123d render.',
    thumb: raw('project-longshot', 'engineering/builds/PT1/images/pt1-next-to-tattu-pack.jpg'), href: gh('project-longshot', '/tree/main/engineering/builds/PT1') },

  // Spearhead
  { project: 'spearhead', date: '2026-11-05', title: 'Flight dynamics notes 0002 and 0003',
    summary: 'The flight dynamics work written up in the information-note format.',
    thumb: raw('project-spearhead', 'docs/information-note/phase-1/Aerodynamics/0003-Updated-Aerodynamic-Database/assets/images/control_elevator_sweep.png'), href: gh('project-spearhead', '/tree/main/docs/information-note') },
  { project: 'spearhead', date: '2026-10-29', title: 'Updated aerodynamic database',
    summary: 'Information note 0003: control surface deflections and an updated database for the flight mechanics review.',
    thumb: raw('project-spearhead', 'docs/information-note/phase-1/Aerodynamics/0003-Updated-Aerodynamic-Database/assets/images/mesh_defl_aileron.png'), href: gh('project-spearhead', '/tree/main/docs/information-note/phase-1/Aerodynamics') },

  // Caribou
  { project: 'caribou', date: '2026-12-08', title: 'The repo is organised by prototype',
    summary: 'PT1, PT1.5 and PT2 each have their own folder; PT1\'s steel tube frame and PT1.5\'s carbon fibre and CNC adapters are described.',
    thumb: raw('project-caribou', 'docs/images/caribou_photo.jpg'), href: gh('project-caribou') },
  { project: 'caribou', date: '2026-11-24', title: 'CBC board passes ERC',
    summary: 'Pin-type warnings on the CBC PCB cleaned up, from 48 to none.',
    thumb: raw('project-caribou', 'pt1.5/electronics/pcbs/CBC_PCB/images/cbc-pcb-front-render.png'), href: gh('project-caribou', '/tree/main/pt1.5/electronics/pcbs/CBC_PCB') },
  { project: 'caribou', date: '2026-10-21', title: 'PT1.5 CBC PCB for the US build',
    summary: 'The updated board for the US build is in the repo.',
    thumb: raw('project-caribou', 'pt1.5/electronics/pcbs/CBC_PCB/images/cbc-pcb-battery-render.png'), href: gh('project-caribou', '/tree/main/pt1.5') },

  // DAO Voting (this app)
  { project: 'dao', date: '2026-12-07', title: 'Proposals in Markdown, with a discussion under each',
    summary: 'Proposals show in full with formatting, and anyone can comment below them.', to: '/dao/proposals' },
  { project: 'dao', date: '2026-12-06', title: 'No account counts for more than a third',
    summary: 'The biggest holder is still the biggest voice, never the only one. Quorum is checked after the cap.', to: '/dao/proposals' },
  { project: 'dao', date: '2026-12-03', title: 'Binding votes in the app',
    summary: 'Same rules as Snapshot: 15,000 ARROW to propose, 7 days of voting, a 2M quorum. Ratified by AIP.', to: '/dao/proposals' },

  // Community (this app)
  { project: 'community', date: '2026-11-11', title: 'Registry: only proven handles on cards',
    summary: 'Discord typed by hand is marked "said, not checked"; you can delete your own profile.', to: '/community/people' },
];

const DAY = 86_400_000;
export const daysSince = (date: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(`${date}T12:00:00Z`)) / DAY));
export const ago = (date: string, now = Date.now()) => {
  const d = daysSince(date, now);
  return d === 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`;
};
export const longDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
