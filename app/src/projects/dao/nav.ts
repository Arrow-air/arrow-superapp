// Arrow DAO: the binding votes, here since Snapshot stopped taking the
// arrowair.eth space's proposals (Thomas, Dec 3 2026). Not a product, so no
// versions; one page tab with its own sidebar (modules/governance), routes in
// router.ts.
import type { Project } from '../../frame/navkit';

export const dao: Project = {
  id: 'dao',
  label: 'Arrow DAO',
  kind: 'Governance',
  versions: [],
  tabs: [{ id: 'proposals', label: 'Proposals', groups: [] }],
  home: 'proposals',
};
