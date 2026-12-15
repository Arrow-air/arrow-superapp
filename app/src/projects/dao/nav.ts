// Arrow DAO: the binding votes, here since Snapshot stopped taking the
// arrowair.eth space's proposals (Thomas, Dec 3 2026). Not a product, so no
// versions; one page tab with its own sidebar (modules/governance), routes in
// router.ts.
import type { Project } from '../../frame/navkit';

export const dao: Project = {
  id: 'dao',
  label: 'Arrow DAO',
  short: 'DAO Voting',
  kind: 'Governance',
  icon: 'ballot',  // the hand over the ballot box (Gavin, Dec 11)
  // Arrow's main brand colour: the DAO is Arrow itself (Gavin, Dec 11).
  accent: 'indigo',
  quietNav: true,
  versions: [],
  // Leaderboard: who votes, ranked by turnout, its own tab (Gavin, Dec 11).
  tabs: [{ id: 'proposals', icon: 'vote', label: 'Proposals', groups: [] }, { id: 'leaderboard', icon: 'people', label: 'Leaderboard', groups: [] }],
  links: [
    { label: 'Proposals on GitHub', icon: 'github', href: 'https://github.com/Arrow-air/dao-aips' },
    { label: 'Vote records', icon: 'log', href: 'https://github.com/Arrow-air/dao-votes' },
    { label: 'Report a problem', icon: 'alert', href: 'https://github.com/Arrow-air/arrow-superapp/issues/new' },
  ],
  home: 'proposals',
};
