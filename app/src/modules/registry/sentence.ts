// The sentence someone fills in to join, as words and colours: shared by the
// steps (JoinSentence.vue) and the card it ends up on (MemberCard.vue).
import type { IconName } from '../../frame/icons';
import { TAXONOMY, type Lane } from '../../lib/registry';
import designArt from '../../assets/join/design.webp';
import buildArt from '../../assets/join/build.webp';
import codeArt from '../../assets/join/code.webp';
import flyArt from '../../assets/join/fly.webp';
import createArt from '../../assets/join/create.webp';
import governArt from '../../assets/join/govern.webp';
import quiverArt from '../../assets/join/quiver.webp';
import longshotArt from '../../assets/join/longshot.webp';
import spearheadArt from '../../assets/join/spearhead.webp';
import caribouArt from '../../assets/join/caribou.webp';

/** `accent`: the project's own colour in the app, a scale in tokens.css. It shows once they tick it. */
export type ProjectOpt = { id: string; name: string; hint: string; icon: IconName; accent: string };

// One studio for all four: rendered from their engineering models in Blender with the same light, angle and finish.
export const ART: Record<string, string> = { quiver: quiverArt, longshot: longshotArt, spearhead: spearheadArt, caribou: caribouArt };
// Black and white pictures (Gavin's; most from Midjourney); the tile adds the colour.
export const LANE_ART: Partial<Record<Lane, string>> = { engineer: designArt, hardware: buildArt, code: codeArt, fly: flyArt, story: createArt, dao: governArt };
const groupColour = Object.fromEntries(TAXONOMY.map(([name, , colour]) => [name, colour]));
// Each interest wears the colour of the skills that go with it.
export const LANE_COLOUR: Record<Lane, string> = {
  engineer: groupColour.Engineering, hardware: groupColour.Manufacturing, code: groupColour['Flight Systems'], fly: groupColour['Flight Ops'],
  story: groupColour.Content, dao: groupColour.Growth, follow: groupColour.Operations,
};
// They follow on from "I'd like to contribute to" (Gavin, Dec 29); following along doesn't, so it stands alone.
export const LANE_WORDS: Record<Lane, string> = {
  engineer: 'design and engineering', hardware: 'building hardware', code: 'writing software', fly: 'flying and testing', story: 'creating and sharing', dao: 'governance and funding', follow: 'just follow along',
};
const colourOf = Object.fromEntries(TAXONOMY.flatMap(([, , colour, tags]) => tags.map((t) => [t, colour])));

type Word = { text: string; colour?: string };
export type Said = (Word & { sep: string })[];
/** The first few, then "2 more", with commas and an "and" between them. */
function words(all: Word[], max: number): Said {
  const shown: Word[] = all.length > max ? [...all.slice(0, max - 1), { text: `${all.length - max + 1} more` }] : all;
  return shown.map((w, i) => ({ ...w, sep: i === shown.length - 1 ? '' : i === shown.length - 2 ? ' and ' : ', ' }));
}
export const laneWordsOf = (lanes: Lane[]) => words(lanes.map((l) => ({ text: LANE_WORDS[l], colour: LANE_COLOUR[l] })), 3);
export const skillWordsOf = (can: string[]) => words(can.map((s) => ({ text: s, colour: colourOf[s] })), 3);
/** Softened, to sit with the colours of the interests and skills. */
export const accentOf = (p: ProjectOpt) => `color-mix(in srgb, var(--${p.accent}-11) 66%, var(--slate-11))`;
const inColour = (p: ProjectOpt): Word => ({ text: p.name, colour: accentOf(p) });
export function projectWordsOf(ids: string[], hardware: ProjectOpt[], across: ProjectOpt[]) {
  const has = (p: ProjectOpt) => ids.includes(p.id);
  if ([...hardware, ...across].every(has)) return words([{ text: 'all of it' }], 1);
  const first = hardware.every(has) ? [{ text: 'all the engineering projects' }] : hardware.filter(has).map(inColour);
  return words([...first, ...across.filter(has).map(inColour)], 3);
}
