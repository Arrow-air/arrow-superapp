import { computed } from 'vue';
import { isOpen, projectThreads, statusOf } from '../modules/threads/store';
import { tasks } from '../data/quiver';
import { lsOpenIssues } from '../projects/longshot/github';
import { currentProject } from './nav';
import { gov, phaseOf } from '../modules/governance/governance';

// What's waiting behind each of the app's shared views, for the counts on its
// tabs (Gavin, Dec 9): open threads in Discussion, threads close to a
// decision in Decisions, and the work you could pick up (Quiver's claimable
// tasks, Longshot's open GitHub issues) in Work. The same numbers the footer
// shows. The DAO's Proposals counts the proposals open for voting now.
// A tab with nothing waiting shows no count.
export const tabCounts = computed<Record<string, { n: number; title: string }>>(() => {
  const open = projectThreads.value.filter(isOpen);
  const close = open.filter((t) => statusOf(t) === 'converging').length;
  const work =
    currentProject.value === 'longshot'
      ? { n: lsOpenIssues.length, title: `${lsOpenIssues.length} open GitHub issues` }
      : currentProject.value === 'quiver'
        ? { n: tasks.filter((t) => t.claimable).length, title: `${tasks.filter((t) => t.claimable).length} claimable tasks` }
        : { n: 0, title: '' };
  return {
    discussion: { n: open.length, title: `${open.length} open threads` },
    decisions: { n: close, title: `${close} close to a decision` },
    work,
    proposals: (() => { const n = gov.proposals.filter((p) => phaseOf(p) === 'active').length; return { n, title: `${n} voting now` }; })(),
  };
});
