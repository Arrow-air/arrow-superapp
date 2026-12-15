// Apps on their way into the superapp (Gavin, Dec 11): Spearhead and Caribou,
// Arrow's other aircraft, and Growth and Ops. Each has its colour from the
// palette in STYLE.md and one Overview page that says it's coming
// (pages/ComingSoon.vue). Give one real tabs and pages by moving it into
// its own folder, like projects/longshot.
import type { Project } from '../../frame/navkit';

const report = { label: 'Report a problem', icon: 'alert' as const, href: 'https://github.com/Arrow-air/arrow-superapp/issues/new' };
const later = (id: string, label: string, kind: string, icon: Project['icon'], accent: Project['accent']): Project => ({
  id, label, kind, icon, accent,
  versions: [],
  tabs: [{ id: 'overview', label: 'Overview', groups: [] }],
  links: [report],
  home: 'overview',
});

export const spearhead = later('spearhead', 'Spearhead', 'Aircraft', 'wing', 'orange');
export const caribou = later('caribou', 'Caribou', 'Aircraft', 'airframe', 'brown');
// Growth and Ops has its Work board (pages/growth/WorkPage.vue), for the trusted circle for now.
export const growth: Project = {
  ...later('growth', 'Growth and Ops', 'Team', 'chart', 'plum'),
  tabs: [{ id: 'overview', label: 'Overview', groups: [] }, { id: 'work', label: 'Work', groups: [] }],
};
export const LATER = ['spearhead', 'caribou', 'growth'];
