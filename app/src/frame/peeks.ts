// Every kind of thing the peek panel can show, registered once (STYLE.md).
// Earlier kinds win when two are open: a thread opened from an attachment
// shows first, and closing it goes back to the attachment.
import { registerPeek } from './peek';
import ThreadPeek from '../modules/threads/ThreadPeek.vue';
import ThreadPeekActions from '../modules/threads/ThreadPeekActions.vue';
import AttachmentPeek from '../modules/zone/AttachmentPeek.vue';
import { state } from '../modules/threads/store';
import type { Thread } from '../modules/threads/data';
import { attachmentById, type Attachment } from '../data/attachments';
import { zoneLabel, zonePath } from './nav';
import ProposalPeek from '../modules/governance/ProposalPeek.vue';
import { gov, type Proposal } from '../modules/governance/governance';
import TaskPeek from '../modules/home/TaskPeek.vue';
import { tasks, type Task } from '../data/quiver';
import WorkPeek from '../modules/growth/WorkPeek.vue';
import { work, type WorkItem } from '../modules/growth/work';

registerPeek<Thread>({
  key: 'thread',
  find: (id) => state.threads.find((t) => t.id === id),
  crumbs: (t) => [{ label: zoneLabel(t.zone), to: { path: zonePath(t.zone), query: { thread: t.id } } }, { label: t.id, mono: true }],
  body: ThreadPeek,
  actions: ThreadPeekActions,
});

registerPeek<Attachment>({
  key: 'attachment',
  find: (id) => attachmentById(id),
  crumbs: (a) => [{ label: 'Attachments', to: { path: '/quiver/attachments/catalog', query: { attachment: a.id } } }, { label: a.name }],
  body: AttachmentPeek,
});

// A DAO proposal, opened from the list; its id in the crumb opens the full page.
registerPeek<Proposal>({
  key: 'proposal',
  find: (id) => gov.proposals.find((p) => p.id === id),
  crumbs: (p) => [{ label: 'Proposals', to: { path: '/dao/proposals', query: { proposal: p.id } } }, { label: p.id, mono: true, to: `/dao/proposals/${p.id}` }],
  body: ProposalPeek,
  // Wider than a thread: it carries the count chart and the ballots (Gavin, Dec 11).
  width: 760,
});

// A task or bounty, opened from the dashboard (Gavin, Dec 14): its facts and
// a preview of its GitHub issue; the id in the crumb opens the issue.
registerPeek<Task>({
  key: 'task',
  find: (id) => tasks.find((t) => t.id === id),
  crumbs: (t) => [{ label: 'Quiver tasks', to: '/quiver/work' }, { label: t.id, mono: true }],
  body: TaskPeek,
  width: 640,
});

// A Work board entry (Gavin, Dec 14): its worth, what it is, its history, and
// the person's update and the Senate review, in the pane rather than inline.
registerPeek<WorkItem>({
  key: 'work',
  find: (id) => work.items.find((w) => w.id === id),
  crumbs: (w) => [{ label: 'Work board', to: { path: '/', query: { s: 'work' } } }, { label: w.id, mono: true }],
  body: WorkPeek,
  width: 640,
});
