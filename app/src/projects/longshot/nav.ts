// Longshot's workspace: Arrow's own battery pack. Places first (the pack, its
// electronics, the aircraft it flies in, building it), then the same views
// across them that Quiver has. Zone ids are unique across projects, so a
// thread's zone says which project it belongs to.
import { item, type Project, type Tab } from '../../frame/navkit';

export const longshotTabs: Tab[] = [
  {
    id: 'overview',
    icon: 'grid',
    label: 'Overview',
    groups: [
      {
        id: 'longshot',
        label: 'Longshot',
        items: [
          item('summary', 'At a glance', 'grid', 'ls-summary'),
          item('model', '3D model', 'hexagon', 'model'),
          item('pcbs', 'Boards', 'chip', 'pcbs'),
          item('people', 'People', 'people', 'people'),
          item('calls', 'Call notes', 'log', 'sources'),
        ],
      },
      {
        id: 'next',
        label: 'Next build',
        items: [item('next', 'PT2 improvements', 'flag', 'release')],
      },
    ],
  },
  {
    id: 'pack',
    icon: 'battery',
    label: 'Pack',
    groups: [
      {
        id: 'cells',
        label: 'Cells',
        items: [
          item('cells', 'Cells & cell holders', 'battery'),
          item('busbars', 'Busbars & welding', 'bolt'),
        ],
      },
      {
        id: 'housing',
        label: 'Housing',
        items: [
          item('enclosure', 'Enclosure', 'box'),
          item('mounting', 'Mounting & clip', 'layers'),
        ],
      },
    ],
  },
  {
    id: 'electronics',
    icon: 'chip',
    label: 'Electronics',
    groups: [
      {
        id: 'management',
        label: 'Battery management',
        items: [
          item('bms', 'BMS', 'chip'),
          item('can', 'Telemetry & CAN', 'gauge'),
        ],
      },
      {
        id: 'power-path',
        label: 'Power path',
        items: [
          item('charging', 'Charging', 'bolt'),
          item('connector', 'Connector & sense boards', 'harness'),
        ],
      },
    ],
  },
  {
    id: 'aircraft',
    icon: 'airframe',
    label: 'Aircraft',
    groups: [
      {
        id: 'flies-in',
        label: 'Flies in',
        items: [
          item('on-quiver', 'Quiver', 'plane'),
          item('on-spearhead', 'Spearhead', 'airframe'),
        ],
      },
      { id: 'proving', label: 'Proving it', items: [item('testing', 'Testing', 'flask')] },
    ],
  },
  {
    id: 'build',
    icon: 'wrench',
    label: 'Build',
    groups: [
      {
        id: 'make',
        label: 'Build it',
        items: [
          item('guide', 'Manufacturing guide', 'book', 'ls-guide'),
          item('bom', 'Bill of materials', 'list', 'ls-bom'),
          item('builds', 'Building packs', 'wrench'),
          item('sourcing', 'Suppliers & cost', 'truck'),
          item('safety', 'Safety & shipping', 'alert'),
        ],
      },
      { id: 'funding', label: 'Funding', items: [item('budget', 'Budget & proposal', 'coin')] },
    ],
  },
  {
    id: 'discussion',
    icon: 'comment',
    label: 'Discussion',
    view: true,
    groups: [
      {
        id: 'threads',
        label: 'Threads',
        items: [
          item('all', 'All threads', 'comment', 'threads'),
          item('suggested', 'Suggested from calls', 'bulb', 'suggested'),
        ],
      },
      {
        id: 'by-area',
        label: 'By area',
        items: [
          item('area-pack', 'Pack', 'battery', 'threads'),
          item('area-electronics', 'Electronics', 'chip', 'threads'),
          item('area-aircraft', 'Aircraft', 'plane', 'threads'),
          item('area-build', 'Build', 'wrench', 'threads'),
        ],
      },
    ],
  },
  {
    id: 'decisions',
    icon: 'check-circle',
    label: 'Decisions',
    view: true,
    groups: [{ id: 'register', label: 'Register', items: [item('register', 'Decision register', 'check-circle', 'decisions')] }],
  },
  {
    id: 'work',
    icon: 'target',
    label: 'Work',
    view: true,
    groups: [
      { id: 'funded', label: 'From decisions', items: [item('grants', 'Grants & bounties', 'coin', 'grants')] },
      { id: 'board', label: 'From GitHub', items: [item('github', 'Issues & pull requests', 'branch', 'ls-github')] },
    ],
  },
];

export const longshot: Project = {
  id: 'longshot',
  label: 'Longshot',
  kind: 'Battery pack',
  icon: 'car-battery',
  accent: 'amber',
  versions: [
    { id: 'pt2', code: 'PT2', status: 'upcoming' },
    { id: 'pt1', code: 'PT1', status: 'current' },
  ],
  tabs: longshotTabs,
  links: [
    { label: 'Manufacturing guide', icon: 'book', to: '/longshot/build/guide' },
    { label: 'Source on GitHub', icon: 'github', href: 'https://github.com/Arrow-air/project-longshot' },
    { label: 'Report a problem', icon: 'alert', href: 'https://github.com/Arrow-air/arrow-superapp/issues/new' },
  ],
  home: 'overview/summary',
};
