// A complete Caribou PT1.5 release (releases.ts) in the browser editor: which of its sections show
// (ten in the 17 Dec release, nine in the 18 Dec one without Longshot). SolidCraft's browser build draws and refines every shown part on one thread, inside
// a 4 GB memory: zoomed in on the whole aircraft it stalls for seconds at a time. So the editor opens
// with the light sections and the person shows the others one by one (bridge.html 'sections').
// The placements are this exact file's: the bridge holds the same ones and checks every key.
import { fullHash, type Section } from './assembly.ts';

export interface AircraftSection {
  key: Section;
  /** The section's placement in the release file (an occurrence id under the root). */
  occurrence: number;
  /** Parts drawn when the section shows (its PCB component detail stays hidden). */
  parts: number;
  /** Placements inside it that stay hidden in the browser: PCB components, desktop only. */
  detail?: number[][];
  /** Shown when the editor opens: zoomed in, the others' parts stall SolidCraft while it refines
   * them (Avionics, Power and Sensors' small detailed parts as much as the rest together). */
  light: boolean;
}

const pcb = (...paths: number[][]) => paths;
const avionics = pcb(
  [2522, 3686, 3687, 3688, 3689], [2522, 3686, 3687, 3688, 3693], [2522, 3686, 3687, 3688, 4477],
  [2522, 3686, 3687, 3688, 4950, 4951]);
// The nine sections both releases have, placed the same in each (the 18 Dec release only took
// Longshot out: every other id is unchanged). 17 Dec (Julius's STEP): since 18 Dec all six CBC
// systems are one definition, with the updated plate and heatsink.
const nine: AircraftSection[] = [
  { key: 'frame', occurrence: 2, parts: 63, light: true },
  { key: 'mounts-and-guides', occurrence: 117, parts: 20, light: true },
  { key: 'landing-gear', occurrence: 161, parts: 43, light: true },
  { key: 'propulsion', occurrence: 497, parts: 1092, light: false },
  { key: 'power', occurrence: 591, parts: 30, light: false, detail: pcb(
    [591, 670, 671, 672, 673, 674], [591, 670, 671, 672, 673, 685],
    [591, 670, 671, 672, 974, 674], [591, 670, 671, 672, 974, 685], [591, 670, 671, 672, 975, 674],
    [591, 670, 671, 672, 975, 685], [591, 670, 671, 672, 976, 674], [591, 670, 671, 672, 976, 685],
    [591, 670, 671, 672, 977, 674], [591, 670, 671, 672, 977, 685], [591, 670, 671, 672, 978, 674],
    [591, 670, 671, 672, 978, 685]) },
  { key: 'avionics', occurrence: 2522, parts: 260, light: false, detail: avionics },
  { key: 'sensors', occurrence: 5929, parts: 20, light: false },
  { key: 'harness', occurrence: 6241, parts: 1940, light: false },
  { key: 'fasteners', occurrence: 6627, parts: 1270, light: false },
];
// Each complete release (releases.ts) by its SHA-256: its sections, as placed in that exact file.
const views: Record<string, { sections: AircraftSection[]; parts: number }> = {
  // 17 Dec: section 10, the Longshot test pack, as well.
  '7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d': { parts: 22678, sections: [
    ...nine, { key: 'longshot', occurrence: 7977, parts: 856, light: false }] },
  // 18 Dec: Longshot taken out (Julius; decision d-2f6ca).
  '59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa': { parts: 21822, sections: nine },
};
const newest = fullHash;
/** A release's sections (its SHA-256, assembly.ts isFullRelease), else the newest release's. */
export const aircraftView = (release: string = newest) => views[release] ?? views[newest];
/** Every section some release has, each once, in file order (Longshot, 17 Dec only, last). */
export const aircraftSections: AircraftSection[] =
  [...new Map(Object.values(views).flatMap(v => v.sections).map(s => [s.key, s])).values()];
export const aircraftParts = (release?: string) => aircraftView(release).parts;
const keys = new Set<string>(aircraftSections.map(s => s.key));
const has = (release: string | undefined, key: string) => aircraftView(release).sections.some(s => s.key === key);

export const defaultShown = (release?: string): Section[] =>
  aircraftView(release).sections.filter(s => s.light).map(s => s.key);

/** A list of section keys, each once, in file order; anything else is refused. Without a release,
 * any release's sections; with one, only its own. */
export function validShown(value: unknown, release?: string): Section[] {
  if (!Array.isArray(value) || value.length > keys.size || new Set(value).size !== value.length ||
      !value.every(k => typeof k === 'string' && keys.has(k) && (release === undefined || has(release, k))))
    throw Error('Choose sections of the aircraft.');
  return aircraftSections.filter(s => value.includes(s.key)).map(s => s.key);
}

/** The sections of `shown` this release has: a choice made on the 17 Dec release keeps Longshot,
 * which the 18 Dec one doesn't have. */
export const inRelease = (shown: readonly Section[], release?: string): Section[] =>
  shown.filter(k => has(release, k));

/** The working copy's hidden placements: every section not shown, and the PCB detail of those shown. */
export function hiddenOccurrences(shown: readonly Section[], release?: string): number[][] {
  return aircraftView(release).sections.flatMap(s => shown.includes(s.key) ? s.detail ?? [] : [[s.occurrence]]);
}

export const shownParts = (shown: readonly Section[], release?: string) =>
  aircraftView(release).sections.reduce((n, s) => n + (shown.includes(s.key) ? s.parts : 0), 0);

// The choice lasts for this browser tab's session: reopening the aircraft shows the same sections.
const storageKey = 'arrow-cad:aircraft-sections';
export function sessionShown(): Section[] {
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (saved) return validShown(JSON.parse(saved));
  } catch { /* No storage, or something else wrote there: the default. */ }
  return defaultShown();
}
export function rememberShown(shown: readonly Section[]) {
  try { sessionStorage.setItem(storageKey, JSON.stringify(shown)); } catch { /* Still applies to this editor. */ }
}
