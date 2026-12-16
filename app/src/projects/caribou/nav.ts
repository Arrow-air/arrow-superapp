import { item, type Project } from '../../frame/navkit';

export const caribou: Project = {
  id: 'caribou', label: 'Caribou', kind: 'Aircraft', icon: 'airframe', accent: 'brown',
  versions: [{ id: 'pt15', code: 'PT1.5', status: 'current' }],
  tabs: [{ id: 'overview', label: 'Overview', groups: [
    { id: 'pt15', label: 'PT1.5', items: [item('cad', 'Shared CAD', 'hexagon', 'cad')] },
  ] }],
  links: [
    { label: 'Project on GitHub', icon: 'branch', href: 'https://github.com/Arrow-air/project-caribou' },
    { label: 'Report a problem', icon: 'alert', href: 'https://github.com/Arrow-air/arrow-superapp/issues/new' },
  ],
  home: 'overview/cad',
};
