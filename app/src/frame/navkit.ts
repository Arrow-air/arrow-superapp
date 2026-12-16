// The shapes the frame navigates: projects, their versions, the workspace
// tabs, and the sidebar under each tab. Shared by every project's nav file,
// so nav.ts can list the projects without an import cycle.
import type { IconName } from './icons';

/** What renders in the content slot. Zones get the zone page with its threads. */
export type PageKind =
  | 'zone' | 'gate' | 'release' | 'model' | 'cad' | 'pcbs' | 'grants' | 'summary' | 'catalog' | 'bom' | 'work' | 'prs' | 'people' | 'sources' | 'threads' | 'suggested' | 'decisions'
  // Longshot's own views
  | 'ls-summary' | 'ls-bom' | 'ls-github' | 'ls-guide';

export interface NavItem { id: string; label: string; icon: IconName; page?: PageKind }
export interface NavGroup { id: string; label: string; sortable?: boolean; items: NavItem[] }
export interface Tab {
  id: string;
  label: string;
  /** An icon for the tab (Streamline Bold). Not shown in the tab bar, which
   *  stays text only (Gavin, Dec 10); kept for a later use. */
  icon?: IconName;
  /** Empty for a tab that is one page with its own sidebar (Community's). */
  groups: NavGroup[];
  /** A view across places, shown after the divider. */
  view?: boolean;
  /** Shown to core and leads only. */
  team?: boolean;
}
/** A link in the app foot, at the bottom of the sidebar: the app's guide, its
 *  source, where to report a problem. `to` stays in the app, `href` leaves it. */
export interface AppLink { label: string; icon: IconName; to?: string; href?: string }
export type VersionStatus = 'upcoming' | 'current' | 'previous' | 'unmaintained';
export interface Version { id: string; code: string; status: VersionStatus }
export interface Project {
  id: string;
  label: string;
  /** The app's name on its button and in the app list, when it isn't the label without "Arrow ". */
  short?: string;
  /** What it is, for the switcher: an aircraft, a battery pack. */
  kind: string;
  thumb?: string;
  /** Its tile in the app rail. */
  icon: IconName;
  /** Its accent: a Radix scale in tokens.css. It tints the rail tile, the
   *  app's name, the active tab and the selected sidebar item. */
  // One per app, fixed (Gavin, Dec 11): DAO Voting indigo (Arrow's own), Quiver
  // blue, Longshot amber, Community jade, Spearhead orange, Caribou brown,
  // Growth and Ops plum. STYLE.md has the table.
  accent: 'indigo' | 'blue' | 'amber' | 'jade' | 'orange' | 'crimson' | 'brown' | 'plum';
  /** The selected sidebar item in white, not the accent: for an app whose
   *  colour could read as a side (DAO Voting, Gavin, Dec 11). */
  quietNav?: boolean;
  /** Empty for a workspace that isn't a product (Community). */
  versions: Version[];
  tabs: Tab[];
  /** The app foot's links (SectionSidebar). */
  links?: AppLink[];
  /** Where the project opens: tab/item. */
  home: string;
}

export const statusLabel: Record<VersionStatus, string> = {
  upcoming: 'Upcoming',
  current: 'Current',
  previous: 'Previous',
  unmaintained: 'Unmaintained',
};
export const statusNote: Record<VersionStatus, string> = {
  upcoming: 'Next version, improvements under discussion',
  current: 'Latest release',
  previous: 'Older, still supported',
  unmaintained: 'No longer maintained',
};

export const item = (id: string, label: string, icon: IconName, page?: PageKind): NavItem => ({ id, label, icon, page });

/** Pages that hold threads: a working zone, or the road-to-selling gate. */
export const isZone = (i: NavItem) => !i.page || i.page === 'zone' || i.page === 'gate';
