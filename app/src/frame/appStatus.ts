// The app's own counts, shown in the app foot at the bottom of the sidebar
// (Gavin, Dec 10): open threads, then its GitHub work (Quiver's claimable
// tasks, Longshot's open issues). The footer keeps only the frame's status.
import { computed } from 'vue';
import type { IconName } from './icons';
import { tasks } from '../data/quiver';
import { lsOpenIssues } from '../projects/longshot/github';
import { isOpen, projectThreads } from '../modules/threads/store';
import { useWorkspace } from './useWorkspace';

export interface AppStat { n: number; label: string; icon: IconName; to: string }

export function useAppStats() {
  const { project } = useWorkspace();
  return computed<AppStat[]>(() => {
    const p = project.value;
    // Only apps with a Discussion tab hold threads; the DAO and Community don't.
    if (!p || !p.tabs.some((t) => t.id === 'discussion')) return [];
    const out: AppStat[] = [
      { n: projectThreads.value.filter(isOpen).length, label: 'open threads', icon: 'comment', to: `/${p.id}/discussion/all` },
    ];
    if (p.id === 'longshot') out.push({ n: lsOpenIssues.length, label: 'open issues', icon: 'branch', to: '/longshot/work/github' });
    else if (p.id === 'quiver') out.push({ n: tasks.filter((t) => t.claimable).length, label: 'claimable tasks', icon: 'coin', to: '/quiver/work/tasks' });
    return out;
  });
}
