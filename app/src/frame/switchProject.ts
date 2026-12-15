import { findItem, findTab, homePath, projects } from './nav';
import type { Tab } from './navkit';

// Where switching to another project lands: the same page when that project
// has it (Decisions, All threads), else where the project opens. Shared by the
// app rail and the project switcher.
export function projectPath(id: string, tab?: Tab, item?: { id: string }): string | undefined {
  const p = projects.find((x) => x.id === id);
  if (!p) return undefined;
  const sameTab = findTab(tab?.id, p.id);
  const sameItem = sameTab && findItem(sameTab, item?.id);
  return sameTab && sameItem && tab?.view ? `/${p.id}/${sameTab.id}/${sameItem.id}` : homePath(p);
}
